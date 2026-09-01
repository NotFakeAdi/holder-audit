"use client";

const HOT = ["team", "bundle", "sniper", "insider_linked"];

// Where the mint date came from. Neither is the chain, so say which index it is.
const SOURCE_NOTE = {
  jupiter: "first pool, via Jupiter",
  "dexscreener-pair": "earliest pool, via DexScreener",
};

const SEGMENTS = [
  { name: "Insider or bundled", col: "var(--flag)", labels: HOT },
  { name: "Fresh or dormant", col: "var(--cool)", labels: ["fresh", "dormant_7d", "dormant_10d"] },
  { name: "Whales", col: "var(--clean)", labels: ["ultra_whale", "whale"] },
  { name: "Everything else", col: "var(--raise)", labels: ["normal", "exchange", "dolphin", "fish", "shrimp"] },
];

export function Verdict({ data }) {
  const f = data.stats.flaggedPct;
  const nClusters = data.clusters.length;

  let tone = "ok";
  let line;

  if (f >= 20) {
    tone = "bad";
    line = <>Insiders and bundled wallets hold <b>{f}%</b> of circulating supply.</>;
  } else if (f >= 7) {
    tone = "mid";
    line = <>Flagged wallets hold <b>{f}%</b> of circulating supply.</>;
  } else if (f > 0) {
    line = <>Only <b>{f}%</b> of circulating supply sits in flagged wallets.</>;
  } else {
    line = <>No wallets in the top {data.holders.length} matched your flags.</>;
  }

  return (
    <p className={`verdict ${tone}`}>
      {line}
      {nClusters > 0 && (
        <>
          {" "}
          {nClusters} {nClusters === 1 ? "cluster" : "clusters"} of linked wallets found,
          holding {data.clusters.reduce((s, c) => s + c.pct, 0).toFixed(1)}% between them.
        </>
      )}
    </p>
  );
}

export function SupplyBar({ data }) {
  const seen = new Set();
  const segs = [];

  for (const seg of SEGMENTS) {
    let pct = 0;
    for (const h of data.holders) {
      if (seen.has(h.owner) || !seg.labels.includes(h.label)) continue;
      pct += h.pct;
      seen.add(h.owner);
    }
    if (pct > 0) segs.push({ ...seg, pct });
  }

  const rest = Math.max(0, 100 - data.stats.topNPct);
  if (rest > 0.5) {
    segs.push({ name: `Outside the top ${data.holders.length}`, col: "#161b24", pct: rest });
  }

  return (
    <div>
      <div className="bar">
        {segs.map((s) => (
          <span key={s.name} style={{ width: `${s.pct}%`, background: s.col }} title={`${s.name} ${s.pct.toFixed(1)}%`} />
        ))}
      </div>
      <div className="barkey">
        {segs.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.col }} />
            {s.name} {s.pct.toFixed(1)}%
          </span>
        ))}
      </div>
    </div>
  );
}

export function TokenFacts({ data }) {
  const { token, market, stats } = data;

  const facts = [
    { k: "Token", v: token.symbol || "unknown" },
    { k: "Holders", v: stats.uniqueOwners.toLocaleString() },
    { k: "Supply", v: compact(token.uiSupply) },
    { k: "In pools or burned", v: `${stats.pooledPct.toFixed(1)}%` },
    { k: `Top ${data.holders.length} hold`, v: `${stats.topNPct.toFixed(1)}%` },
    {
      k: "Mint authority",
      v: token.mintAuthority ? "still live" : "revoked",
      tone: token.mintAuthority ? "live" : "safe",
    },
    {
      k: "Freeze authority",
      v: token.freezeAuthority ? "still live" : "revoked",
      tone: token.freezeAuthority ? "live" : "safe",
    },
    {
      k: "Minted",
      v: token.mintedTs ? stamp(token.mintedTs * 1000) : "unknown",
      sub: token.mintedTs ? SOURCE_NOTE[token.mintedSource] ?? token.mintedSource : null,
    },
    { k: "Age", v: token.mintedTs ? since(token.mintedTs * 1000) : "unknown" },
  ];

  if (market) {
    facts.push(
      { k: "Price", v: market.priceUsd ? `$${sig(market.priceUsd)}` : "—" },
      { k: "Liquidity", v: market.liquidityUsd ? `$${compact(market.liquidityUsd)}` : "—" },
      { k: "Market cap", v: market.marketCap ? `$${compact(market.marketCap)}` : "—" },
      { k: "24h volume", v: market.volume24h ? `$${compact(market.volume24h)}` : "—" }
    );
  }

  return (
    <div className="facts">
      {facts.map((f) => (
        <div className="fact" key={f.k}>
          <div className="k">{f.k}</div>
          <div className={`v ${f.tone ?? ""}`}>{f.v}</div>
          {f.sub && <div className="sub">{f.sub}</div>}
        </div>
      ))}
    </div>
  );
}

function compact(n) {
  if (n === null || n === undefined) return "—";
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function sig(n) {
  const num = Number(n);
  if (num >= 1) return num.toFixed(4);
  return num.toPrecision(3);
}

// UTC rather than the viewer's locale. Everything else on this page is a chain
// timestamp, and a local-time reading invites people to compare it against block
// explorers that are all showing UTC.
function stamp(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "unknown";
  const p = (n) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}` +
    ` ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`
  );
}

function since(ms) {
  const secs = Math.max(0, (Date.now() - ms) / 1000);
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  if (days >= 1) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours >= 1) return `${hours}h`;
  return `${Math.floor(secs / 60)}m`;
}
