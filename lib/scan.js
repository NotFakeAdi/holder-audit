// Scan orchestrator.
//
// Call budget for a 50-holder scan on a token with ~8k holders:
//   holder pages           ~8
//   batched owner lookups   1
//   entry tx per holder    50
//   wallet enrichment      50-150   (cached after the first time you see a wallet)
//   parsed txs              2-3
//   -----------------------------
//   roughly 110-210 calls. On the Helius free tier that is a few hundred scans a
//   month, provided the wallet cache is doing its job.

import { Helius } from "./helius";
import { SolanaAdapter } from "./solana";
import { classifyAll, normaliseParams, FLAGGED, isUnremarkable } from "./classify";
import { cluster, deployerHops } from "./cluster";
import { getWallet, putWallet, cacheSize } from "./store";
import { getMarket } from "./dexscreener";
import { getCreation } from "./creation";

const LAMPORTS = 1e9;
const NORMAL_SAMPLE = 8;

export async function runScan(mint, rawParams = {}, onProgress = () => {}) {
  const params = normaliseParams(rawParams);
  const started = Date.now();
  const h = new Helius();
  const sol = new SolanaAdapter(h);
  let cacheHits = 0;

  onProgress({ stage: "Reading the mint account" });
  const token = await sol.getToken(mint);

  onProgress({ stage: "Finding the deploy transaction" });
  Object.assign(token, await sol.getLaunch(mint));

  onProgress({ stage: "Paging every token account" });
  const { holders: raw, excluded, totals } = await sol.getHolders(mint, { topN: params.topN });
  if (!raw.length) throw new Error("No holders found. Check the mint address.");

  const circulating = positive(token.supply - totals.excludedAmount);

  const market = await getMarket(mint);

  // Creation time comes from an index, not from paging the mint's signatures.
  // Needs market for its fallback, so it has to run after getMarket.
  onProgress({ stage: "Resolving the mint date" });
  Object.assign(token, await getCreation(mint, market));

  onProgress({ stage: `Enriching ${raw.length} wallets`, total: raw.length, done: 0 });
  let done = 0;

  const built = await mapLimit(raw, 5, async (hd) => {
    // Entry first: enrichment needs entryTs to measure the dormancy gap.
    const entry = await sol.entryTx(hd.tokenAccount);

    let wallet = getWallet(hd.owner);
    if (wallet) cacheHits++;
    else {
      wallet = await sol.enrich(hd.owner);
      putWallet(wallet);
    }

    // Portfolio value rides in the same cache entry. It is the second call per
    // wallet, and the reason a cold scan costs about 50 more than it did before
    // whale tiers were priced in dollars. Backfilled separately so entries
    // cached before pricing existed are not all reported as unpriced.
    if (wallet.usdKnown === undefined) {
      Object.assign(wallet, await sol.portfolio(hd.owner));
      putWallet(wallet);
    }

    done++;
    if (done % 5 === 0 || done === raw.length) {
      onProgress({ stage: `Enriching ${raw.length} wallets`, total: raw.length, done });
    }

    return {
      owner: hd.owner,
      amount: hd.amount,
      pctSupply: pct(hd.amount, positive(token.supply)),
      pctCirculating: pct(hd.amount, circulating),
      nativeSol: Number(hd.nativeBalance ?? 0n) / LAMPORTS,
      nAccounts: hd.nAccounts,
      entrySlot: entry.entrySlot ?? 0,
      entryTs: entry.entryTs ?? 0,
      entryType: "unknown",
      firstTxTs: wallet.firstTxTs ?? 0,
      lastTxTs: wallet.lastTxTs ?? 0,
      txCount: wallet.txCount ?? 0,
      txCountExact: wallet.txCountExact !== false,
      funder: wallet.funder ?? null,
      recentTs: wallet.recentTs ?? [],
      usdKnown: wallet.usdKnown === true,
      usdTotal: wallet.usdTotal ?? 0,
      stableUsd: wallet.stableUsd ?? 0,
      positions: wallet.positions ?? [],
      positionCount: wallet.positionCount ?? 0,
      labels: [],
      reasons: [],
    };
  });

  onProgress({ stage: "Tracing funding graph" });
  const funderMap = Object.fromEntries(built.map((x) => [x.owner, x.funder]));
  const hops = token.deployer ? deployerHops(token.deployer, funderMap, params.insiderMaxHops) : {};

  onProgress({ stage: "Classifying and clustering" });
  classifyAll(built, token, params, hops);
  const { clusters, assignment, hubs } = cluster(built);
  for (const x of built) x.cluster = assignment.get(x.owner) ?? null;

  built.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));

  return serialise({
    token, market, holders: built, excluded, totals, circulating, clusters,
    hubs, params,
    apiCalls: h.calls,
    cacheHits,
    cacheSize: cacheSize(),
    elapsed: Math.round((Date.now() - started) / 1000),
  });
}

// BigInt does not survive JSON, so everything crossing the wire is converted
// here in one place rather than scattered through the UI.
function serialise(r) {
  const { token, holders, totals } = r;
  const dec = token.decimals || 0;

  const counts = {};
  for (const h of holders) counts[h.primaryLabel] = (counts[h.primaryLabel] ?? 0) + 1;

  const flaggedPct = holders
    .filter((h) => FLAGGED.has(h.primaryLabel))
    .reduce((s, h) => s + h.pctCirculating, 0);

  return {
    scannedAt: Date.now(),
    params: r.params,
    token: {
      mint: token.mint,
      name: token.name ?? null,
      symbol: token.symbol ?? null,
      decimals: dec,
      supply: token.supply.toString(),
      uiSupply: token.uiSupply,
      mintAuthority: token.mintAuthority,
      freezeAuthority: token.freezeAuthority,
      updateAuthority: token.updateAuthority ?? null,
      mutable: token.mutable ?? null,
      deployer: token.deployer ?? null,
      launchTs: token.launchTs ?? null,
      launchSlot: token.launchSlot ?? null,
      launchTruncated: token.launchTruncated ?? false,
      mintedTs: token.mintedTs ?? null,
      mintedSource: token.mintedSource ?? null,
      launchpad: token.launchpad ?? null,
    },
    market: r.market,
    stats: {
      uniqueOwners: totals.uniqueOwners,
      totalTokenAccounts: totals.totalTokenAccounts,
      pooledPct: pct(totals.excludedAmount, positive(token.supply)),
      circulating: r.circulating.toString(),
      topNPct: round(holders.reduce((s, h) => s + h.pctCirculating, 0)),
      flaggedPct: round(flaggedPct),
      counts,
      hubsPruned: r.hubs.length,
      apiCalls: r.apiCalls,
      cacheHits: r.cacheHits,
      cacheSize: r.cacheSize,
      elapsed: r.elapsed,
    },
    excluded: r.excluded.map((e) => ({
      owner: e.owner,
      kind: e.kind,
      pct: round(pct(BigInt(e.amount), positive(token.supply))),
    })),
    clusters: r.clusters.map((c) => ({ ...c, pct: round(c.pct) })),
    holders: holders.map((h, i) => ({
      rank: i + 1,
      owner: h.owner,
      uiAmount: Number(h.amount) / 10 ** dec,
      pct: round(h.pctCirculating, 3),
      pctSupply: round(h.pctSupply, 3),
      label: h.primaryLabel,
      labels: h.labels,
      reasons: h.reasons,
      cluster: h.cluster,
      txCount: h.txCount,
      txExact: h.txCountExact,
      nativeSol: round(h.nativeSol, 3),
      funder: h.funder,
      firstTxTs: h.firstTxTs,
      lastTxTs: h.lastTxTs,
      entryTs: h.entryTs,
      entrySlot: h.entrySlot,
      dormantGapDays: h.dormantGapDays ?? null,
      usdKnown: h.usdKnown === true,
      usdTotal: Math.round(h.usdTotal ?? 0),
      stableUsd: Math.round(h.stableUsd ?? 0),
      positionCount: h.positionCount ?? 0,
      positions: (h.positions ?? []).slice(0, 5).map((z) => ({
        symbol: z.symbol,
        usd: Math.round(z.usd),
      })),
    })),
    // A random handful of the holders that tripped nothing, so the boring
    // majority is visible rather than implied. Drawn server-side: sampling in
    // the component would reshuffle on every render and break hydration.
    normalSample: pickRandom(holders.filter(isUnremarkable), NORMAL_SAMPLE).map((h) => ({
      owner: h.owner,
      pct: round(h.pctCirculating, 3),
      usdKnown: h.usdKnown === true,
      usdTotal: Math.round(h.usdTotal ?? 0),
      txCount: h.txCount,
      txExact: h.txCountExact,
    })),
    normalTotal: holders.filter(isUnremarkable).length,
  };
}

// Fisher-Yates on a copy, stopped once n are drawn.
function pickRandom(items, n) {
  const pool = [...items];
  const out = [];
  while (pool.length && out.length < n) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

// Bounded concurrency. Promise.all over 50 wallets fires everything at once,
// trips the rate limiter into constant backoff, and finishes slower than this.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

// BigInt ratio to a float percentage, via basis points so nothing overflows.
const pct = (amount, total) => Number((amount * 1000000n) / total) / 10000;
const positive = (v) => (v > 0n ? v : 1n);
const round = (n, d = 2) => Number(n.toFixed(d));
