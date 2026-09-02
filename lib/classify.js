// Holder classification.
//
// Every threshold is a parameter the user sets in the UI. The defaults below are
// a starting point, not a recommendation: calibrate them against tokens where
// you already know the outcome before trusting the labels.
//
// Labels are not exclusive. A wallet can be fresh AND bundled AND
// insider-linked, which is the loudest signal there is. primaryLabel picks the
// most damning one for the table; the full set is shown on the row.

import { dormancyGap } from "./solana";

const DAY = 86400;

export const LABELS = [
  "team",
  "bundle",
  "sniper",
  "insider_linked",
  "fresh",
  // Two tiers, longest first so primaryLabel prefers the more notable one.
  "dormant_10d",
  "dormant_7d",
  "exchange",
  // Size tiers are descriptive, not accusations. They rank below the suspicion
  // labels so a bundled wallet still reads as bundled first. Only the top two
  // are whales; the rest exist to tell ordinary holders apart by scale.
  "ultra_whale",
  "whale",
  "dolphin",
  "fish",
  "shrimp",
  "normal",
];

export const FLAGGED = new Set(["team", "bundle", "sniper", "insider_linked"]);

export const SIZE_TIERS = new Set(["ultra_whale", "whale", "dolphin", "fish", "shrimp"]);

// Labels that keep a wallet in the table however small it is. Size is a proxy
// for "worth a look" and a decent one, but it is not the only reason a wallet
// is worth looking at, and these are the reasons that have nothing to do with
// how rich the holder is.
//
// Fresh and dormant are here because the request asked for them. The four
// flagged labels are here because a bundled or deployer-funded wallet is the
// single most damning thing this tool can find, and dropping one for holding
// $12k would quietly defeat the point of running the scan. Take them out of
// this set if you want a strictly size-based report.
export const NOTABLE_REGARDLESS = new Set([
  "fresh",
  "dormant_7d",
  "dormant_10d",
  "team",
  "bundle",
  "sniper",
  "insider_linked",
]);

// Does this holder belong in the table at all? Everything scanned is still
// classified and still counted in the totals — this only decides what is shown.
//
// An unpriced wallet is kept. Pricing fails often enough that dropping those
// would silently hide holders for a reason that says nothing about them, and a
// wallet whose value is unknown is exactly the sort you want to eyeball.
export function isNotable(h, params = DEFAULTS) {
  if (h.labels.some((l) => NOTABLE_REGARDLESS.has(l))) return true;
  if (!h.usdKnown) return true;
  return h.usdTotal >= params.minNotableUsd;
}

// "Nothing notable here." Every scanned holder now picks up a whale tier, so
// absence of the `normal` label no longer means a wallet is interesting — this
// is the test that does.
export function isUnremarkable(h) {
  return !h.labels.some(
    (l) => FLAGGED.has(l) || l === "fresh" || l === "exchange" || l.startsWith("dormant")
  );
}

export const DEFAULTS = {
  freshAgeDays: 7,
  freshMaxTx: 15,
  dormantShortDays: 7,
  dormantLongDays: 10,
  bundleSlotWindow: 2,
  bundleMinGroup: 3,
  bundleRequireShared: true,
  sniperMaxSlots: 60,
  insiderMaxHops: 3,
  // Size is measured in dollars held across the whole wallet, not in share of
  // this one token. Bands are contiguous and must ascend: shrimp below fishUsd,
  // then fish, dolphin, whale, with ultra taking over from either direction.
  //
  // The three bands that matter are dolphin ($50k–$100k), whale ($100k–$500k)
  // and ultra whale ($500k up, which folds what used to be a separate $1M tier
  // into one group). Shrimp and fish sit below the reporting floor, so they now
  // only ever appear on a wallet kept for some other reason — a fresh wallet
  // worth $3k still says shrimp rather than going untiered.
  fishUsd: 20000,
  dolphinUsd: 50000,
  whaleUsd: 100000,
  ultraWhaleUsd: 500000,
  // The stacked-position route into ultra whale has to agree with the floor
  // above it, or it undercuts the tier: at two positions over $100k a wallet
  // worth $327k came back ultra whale, which makes "$500k and up" untrue of
  // the group. Two over $250k cannot total less than the floor.
  ultraPositionUsd: 250000,
  ultraStackPositions: 2,
  // The reporting floor. A wallet under this is dropped from the table unless
  // it earned a label that has nothing to do with size — see NOTABLE_REGARDLESS.
  minNotableUsd: 50000,
  // Exchange is now a pure size test. The activity half of the old rule leaned
  // on txCount, which saturates at the enrichment ceiling and made the label
  // unreliable in both directions: unreachable when the threshold sat above the
  // cap, and indiscriminate once a saturated count was accepted as "at least
  // the cap". Portfolio value does not saturate.
  exchangeMinUsd: 5000000,
  topN: 50,
};

// Bounds are enforced server-side too. The UI cannot send a value that makes the
// scan absurd (a 400-slot bundle window would flag an entire launch).
export const PARAM_SPEC = [
  { key: "topN", label: "Holders to scan", min: 10, max: 100, step: 5,
    help: "More holders means a longer scan and more API calls." },
  { key: "freshAgeDays", label: "Fresh wallet age", min: 1, max: 90, step: 1, unit: "days",
    help: "Wallet created within this long before it bought." },
  { key: "freshMaxTx", label: "Fresh wallet max txs", min: 1, max: 500, step: 1,
    help: "And has done no more than this many transactions ever." },
  { key: "dormantShortDays", label: "Dormancy, short tier", min: 1, max: 730, step: 1, unit: "days",
    help: "Silent at least this long before waking up to buy. Tags dormant_7d." },
  { key: "dormantLongDays", label: "Dormancy, long tier", min: 1, max: 730, step: 1, unit: "days",
    help: "Silent at least this long instead tags dormant_10d. Must exceed the short tier." },
  { key: "bundleSlotWindow", label: "Bundle slot window", min: 1, max: 20, step: 1, unit: "slots",
    help: "Entries this close together count as simultaneous." },
  { key: "bundleMinGroup", label: "Bundle minimum size", min: 2, max: 20, step: 1, unit: "wallets",
    help: "How many wallets in one window before it counts as a bundle." },
  { key: "sniperMaxSlots", label: "Sniper window", min: 1, max: 1000, step: 1, unit: "slots",
    help: "Bought within this many slots of the deploy transaction." },
  { key: "insiderMaxHops", label: "Insider trace depth", min: 1, max: 5, step: 1, unit: "hops",
    help: "How far down the funding chain from the deployer still counts." },
  { key: "minNotableUsd", label: "Reporting floor", min: 0, max: 500000, step: 5000, unit: "USD",
    help: "Wallets worth less than this are left out of the table entirely, unless they are fresh, dormant, or carry an insider flag. Set it to 0 to get every scanned holder back." },
  { key: "fishUsd", label: "Fish floor", min: 1000, max: 200000, step: 1000, unit: "USD",
    help: "Below this a holder is a shrimp. At or above it, a fish. Both sit under the reporting floor by default." },
  { key: "dolphinUsd", label: "Dolphin floor", min: 1000, max: 500000, step: 1000, unit: "USD",
    help: "Wallet worth this much is a dolphin. Must sit above the fish floor." },
  { key: "whaleUsd", label: "Whale floor", min: 1000, max: 1000000, step: 5000, unit: "USD",
    help: "Wallet worth this much or more is a whale. Must sit above the dolphin floor." },
  { key: "ultraWhaleUsd", label: "Ultra whale floor", min: 100000, max: 10000000, step: 50000, unit: "USD",
    help: "Total wallet value that makes a holder an ultra whale on its own." },
  { key: "ultraPositionUsd", label: "Stacked position size", min: 10000, max: 1000000, step: 10000, unit: "USD",
    help: "A single holding this large counts as one stacked position." },
  { key: "ultraStackPositions", label: "Stacked positions for ultra", min: 2, max: 10, step: 1, unit: "positions",
    help: "This many stacked positions makes an ultra whale regardless of total." },
  { key: "exchangeMinUsd", label: "Exchange floor", min: 1000000, max: 50000000, step: 500000, unit: "USD",
    help: "A wallet worth this much is flagged as possibly custodial. Nothing else is tested, so treat it as a prompt to check an explorer, not a finding." },
];

export function normaliseParams(input = {}) {
  const p = { ...DEFAULTS };
  for (const spec of PARAM_SPEC) {
    const raw = Number(input[spec.key]);
    if (Number.isFinite(raw)) p[spec.key] = Math.min(spec.max, Math.max(spec.min, raw));
  }
  p.bundleRequireShared = input.bundleRequireShared !== false;
  // The long tier must sit above the short one, otherwise the two buckets
  // overlap and every dormant wallet lands in whichever is tested first.
  if (p.dormantLongDays <= p.dormantShortDays) p.dormantLongDays = p.dormantShortDays + 1;

  // Size bands must ascend, or a wallet matches a higher tier before a lower one
  // can ever be reached and whole categories go silently unused. Each floor is
  // pushed above the one below it, in order.
  if (p.dolphinUsd <= p.fishUsd) p.dolphinUsd = p.fishUsd + 1;
  if (p.whaleUsd <= p.dolphinUsd) p.whaleUsd = p.dolphinUsd + 1;
  if (p.ultraWhaleUsd <= p.whaleUsd) p.ultraWhaleUsd = p.whaleUsd + 1;

  return p;
}

export function classifyAll(holders, token, params = DEFAULTS, insiderHops = {}) {
  const p = params;
  const launchTs = token.launchTs ?? 0;
  const launchSlot = token.launchSlot ?? 0;
  const deployer = token.deployer;

  flagBundles(holders, p);

  for (const h of holders) {
    if (deployer && h.owner === deployer) {
      add(h, "team", "this wallet deployed the token");
    }

    // Exchange: portfolio value alone. Transaction count is deliberately not
    // consulted — enrichment stops walking at MAX_SIG_PAGES * SIG_PAGE, so
    // txCount saturates at 3,000, and a test built on it is either unreachable
    // (threshold above the cap) or fires on every busy trader (saturated count
    // read as "at least the cap"). Neither is a custody signal. Size is: a
    // wallet holding eight figures across everything is not somebody's
    // position, and the number does not saturate.
    //
    // This is a prompt to go look, not a finding. It carries real false
    // positives — a genuine eight-figure whale trips it — which is why the size
    // tier below is still assigned rather than suppressed.
    if (h.usdKnown && h.usdTotal >= p.exchangeMinUsd) {
      const spread = h.positionCount >= 100 ? `, ${fmt(h.positionCount)} distinct holdings` : "";
      add(
        h,
        "exchange",
        `${money(h.usdTotal)} across everything it holds${spread}` +
          " — could be custodial, confirm on an explorer"
      );
    }

    // Fresh: created just before the launch and barely used since.
    if (h.firstTxTs && (h.entryTs || launchTs)) {
      const ageAtEntry = (h.entryTs || launchTs) - h.firstTxTs;
      if (ageAtEntry >= 0 && ageAtEntry <= p.freshAgeDays * DAY && h.txCount < p.freshMaxTx) {
        add(h, "fresh", `wallet was ${days(ageAtEntry)} old when it bought, ${h.txCount} txs total`);
      }
    }

    // Dormant: silence, then it woke up for this specific token. Split into two
    // exclusive tiers so a wallet that sat out a week reads differently from one
    // that sat out longer. A gap below the short tier is not dormancy at all.
    const gap = dormancyGap(h.recentTs, h.entryTs);
    h.dormantGapDays = gap ? Math.floor(gap / DAY) : null;
    if (gap && gap >= p.dormantLongDays * DAY) {
      add(h, "dormant_10d", `inactive for ${days(gap)} before buying, over the ${p.dormantLongDays}d tier`);
    } else if (gap && gap >= p.dormantShortDays * DAY) {
      add(h, "dormant_7d", `inactive for ${days(gap)} before buying, over the ${p.dormantShortDays}d tier`);
    }

    // Sniper: in early, with no traceable link to the deployer.
    if (launchSlot && h.entrySlot) {
      const delta = h.entrySlot - launchSlot;
      if (delta >= 0 && delta <= p.sniperMaxSlots && !h.labels.includes("bundle")) {
        add(h, "sniper", `entered ${delta} slot${delta === 1 ? "" : "s"} after deploy`);
      }
    }

    // Insider: the funding graph reaches the deployer in a few hops.
    const hops = insiderHops[h.owner];
    if (hops !== undefined && hops > 0 && hops <= p.insiderMaxHops) {
      add(
        h,
        hops === 1 ? "team" : "insider_linked",
        hops === 1 ? "funded directly by the deployer" : `${hops} funding hops from the deployer`
      );
    }

    if (h.entryType === "transfer") {
      add(h, "insider_linked", "received tokens by transfer rather than buying");
    }

    // Size tier, by what the wallet is worth rather than by share of this one
    // token. Holding 3% of a $40k launch is $1,200 and means nothing. A wallet
    // whose portfolio could not be priced gets no tier at all, rather than a
    // small-fry tag that only reflects a failed lookup.
    // An exchange's float is customer money, not a holder's conviction, so
    // counting it as an ultra whale overstates concentration. That is handled
    // by rank, not by withholding the tier: `exchange` outranks every size tier
    // in LABELS, so it stays the primary label and every aggregate on the page
    // — the supply bar, the counts, the verdict — reads it as an exchange. The
    // tier is still assigned so the row itself says how big the wallet is,
    // which matters now that the exchange test is size alone and will sometimes
    // be wrong about a real whale.
    if (h.usdKnown) {
      const stacked = (h.positions ?? []).filter((z) => z.usd >= p.ultraPositionUsd).length;
      const worth = money(h.usdTotal);
      const inStables = h.stableUsd >= p.whaleUsd ? `, ${money(h.stableUsd)} of it in stables` : "";

      if (h.usdTotal >= p.ultraWhaleUsd) {
        add(h, "ultra_whale", `${worth} across all holdings${inStables}`);
      } else if (stacked >= p.ultraStackPositions) {
        add(h, "ultra_whale", `${stacked} positions over ${money(p.ultraPositionUsd)}, ${worth} in total`);
      } else if (h.usdTotal >= p.whaleUsd) {
        add(h, "whale", `${worth} across all holdings${inStables}`);
      } else if (h.usdTotal >= p.dolphinUsd) {
        add(h, "dolphin", `${worth} across all holdings`);
      } else if (h.usdTotal >= p.fishUsd) {
        add(h, "fish", `${worth} across all holdings`);
      } else {
        add(h, "shrimp", `${worth} across all holdings`);
      }
    }

    if (!h.labels.length) add(h, "normal", "nothing unusual");
  }

  for (const h of holders) {
    h.primaryLabel = h.labels.reduce((best, l) => (rank(l) < rank(best) ? l : best), h.labels[0]);
  }
  return holders;
}

// Wallets whose entries land in the same slot, or adjacent slots, as several
// others were almost certainly submitted together. With bundleRequireShared on,
// a shared funder is also required, which kills the false positives you get on a
// busy launch where unrelated buyers collide in one slot.
function flagBundles(holders, p) {
  const buckets = new Map();
  for (const h of holders) {
    if (!h.entrySlot) continue;
    const key = Math.floor(h.entrySlot / Math.max(p.bundleSlotWindow, 1));
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(h);
  }

  for (const group of buckets.values()) {
    if (group.length < p.bundleMinGroup) continue;

    const funders = group.map((h) => h.funder).filter(Boolean);
    const uniqueFunders = new Set(funders);
    const shared = funders.length > 0 && funders.length > uniqueFunders.size;

    if (p.bundleRequireShared && !shared) continue;

    for (const h of group) {
      let reason = `${group.length} wallets entered within ${p.bundleSlotWindow} slot${p.bundleSlotWindow === 1 ? "" : "s"}`;
      if (shared) reason += " sharing a funder";
      add(h, "bundle", reason);
    }
  }
}

function rank(l) {
  const i = LABELS.indexOf(l);
  return i === -1 ? 99 : i;
}

function add(h, label, reason) {
  if (!h.labels.includes(label)) h.labels.push(label);
  h.reasons.push({ label, text: reason });
}

const fmt = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 });

// Short dollar amounts. Reasons sit inline in a table cell, so $1.2M beats
// $1,203,847 even though it loses precision. Keeps a decimal below $100k so a
// wallet just under a threshold does not render as the threshold itself: $49.9k
// tagged mini whale reads as a contradiction when rounded to $50k.
function money(usd) {
  const n = Number(usd) || 0;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
}

function days(seconds) {
  const d = Math.floor(seconds / DAY);
  if (d >= 1) return `${d} day${d === 1 ? "" : "s"}`;
  const h = Math.floor(seconds / 3600);
  if (h >= 1) return `${h} hour${h === 1 ? "" : "s"}`;
  return `${Math.max(1, Math.floor(seconds / 60))} min`;
}
