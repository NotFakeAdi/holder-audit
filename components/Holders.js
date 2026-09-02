"use client";

import { useState } from "react";

const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const money = (usd) => {
  const n = Number(usd) || 0;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
};

// Entry context is only shown for the holders it says something about. On a
// shrimp that bought last week it is noise; on a wallet that sat dormant for
// three months and woke up at $80k it is the whole point. Whales get it because
// size plus timing is what separates conviction from a lucky exit that has not
// happened yet.
const DETAIL_LABELS = new Set([
  "whale",
  "ultra_whale",
  "dormant_7d",
  "dormant_10d",
  "fresh",
]);

const wantsDetail = (h) => h.labels.some((l) => DETAIL_LABELS.has(l));

// Prices here run from six figures to eight decimal places, so a fixed number
// of decimals is unreadable at one end or the other.
const price = (n) => (n >= 1 ? `$${n.toFixed(4)}` : `$${Number(n).toPrecision(3)}`);

const stamp = (ts) => {
  const d = new Date(ts * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(
    d.getUTCHours()
  )}:${p(d.getUTCMinutes())} UTC`;
};

// Past 10x a percentage stops being readable: +48,000% is a number nobody
// parses at a glance, and 481x is.
function moved(pct) {
  const mult = 1 + pct / 100;
  if (mult >= 10) return `${mult >= 100 ? Math.round(mult) : mult.toFixed(1)}x`;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(pct > -10 && pct < 10 ? 1 : 0)}%`;
}

// One address, linked to Solscan, with the full string on hover and for copy.
function Addr({ owner, className = "addr" }) {
  return (
    <a
      className={className}
      href={`https://solscan.io/account/${owner}`}
      target="_blank"
      rel="noopener noreferrer"
      title={owner}
    >
      {short(owner)}
    </a>
  );
}

export function NormalSample({ sample, total }) {
  if (!sample?.length) {
    return (
      <p className="empty">
        Every holder in the top 50 tripped at least one rule, so there is no
        unremarkable group left to sample.
      </p>
    );
  }

  return (
    <div className="sample">
      {sample.map((h) => (
        <div className="srow" key={h.owner}>
          <Addr owner={h.owner} />
          <span className="spct">{h.pct.toFixed(2)}%</span>
          <span className="susd">{h.usdKnown ? money(h.usdTotal) : "—"}</span>
          <span className="stx">
            {h.txCount.toLocaleString()}
            {h.txExact ? "" : "+"} txs
          </span>
        </div>
      ))}
      <p className="lede" style={{ marginTop: 14 }}>
        {sample.length} drawn at random from {total} holders that tripped nothing.
        Re-scan for a different draw.
      </p>
    </div>
  );
}

// Rows are grouped by tier, smallest first, rather than by position size. The
// ladder runs shrimp to ultra whale, then the timing labels, then the ones that
// are actually accusations, so the table reads bottom-up by how much a holder
// warrants a second look. Anything unlisted sorts last.
const TIER_ORDER = [
  "shrimp",
  "fish",
  "dolphin",
  "whale",
  "ultra_whale",
  "fresh",
  "dormant_7d",
  "dormant_10d",
  "exchange",
  "insider_linked",
  "sniper",
  "bundle",
  "team",
  "normal",
];

const tierRank = (l) => {
  const i = TIER_ORDER.indexOf(l);
  return i === -1 ? TIER_ORDER.length : i;
};

// The two entry columns for one row. Blank rather than a dash on holders the
// detail is not for, so the eye runs straight down the whales and the wallets
// that woke up, which is the reason these columns exist.
function EntryCells({ h }) {
  if (!wantsDetail(h)) return <><td className="num quiet" /><td className="num quiet" /></>;
  if (h.entryMcap === null && h.pnlPct === null) {
    return (
      <>
        <td className="num quiet" title="No indexed pool covers this entry">—</td>
        <td className="num quiet">—</td>
      </>
    );
  }

  const when = h.entryTs ? stamp(h.entryTs) : "unknown";
  const at = h.entryPriceUsd ? price(h.entryPriceUsd) : "unknown";
  const up = h.pnlPct !== null && h.pnlPct >= 0;

  return (
    <>
      <td className="num" title={`Entered ${when} at ${at}`}>
        {h.entryMcap === null ? "—" : money(h.entryMcap)}
      </td>
      <td
        className={`num ${h.pnlPct === null ? "quiet" : up ? "up" : "down"}`}
        title={
          h.entryValueUsd !== null && h.positionUsd !== null
            ? `This balance was worth ${money(h.entryValueUsd)} at entry, ${money(
                h.positionUsd
              )} now. Price change only — it assumes they have not added or sold since.`
            : undefined
        }
      >
        {h.pnlPct === null ? "—" : moved(h.pnlPct)}
      </td>
    </>
  );
}

export function HolderTable({ holders }) {
  const [filter, setFilter] = useState(null);

  // Filter chips follow the same ladder, so the legend and the table agree.
  const labels = [...new Set(holders.map((h) => h.label))].sort(
    (a, b) => tierRank(a) - tierRank(b)
  );

  // Unfiltered, this is the top 50 and reads as a ranking: 1 to 50 by size,
  // tier ignored. Grouping only helps once you have picked a tier to look at,
  // and filtered views sort by share within that tier.
  const rows = filter
    ? holders
        .filter((h) => h.label === filter)
        .slice()
        .sort((a, b) => b.pct - a.pct)
    : holders.slice().sort((a, b) => a.rank - b.rank);

  return (
    <>
      <div className="barkey" style={{ marginBottom: 16 }}>
        <button
          className="linkish"
          onClick={() => setFilter(null)}
          style={{ color: filter ? undefined : "var(--text)" }}
        >
          all ({holders.length})
        </button>
        {labels.map((l) => (
          <button
            key={l}
            className="linkish"
            onClick={() => setFilter(filter === l ? null : l)}
            style={{ color: filter === l ? "var(--text)" : undefined }}
          >
            {l.replace("_", " ")} ({holders.filter((h) => h.label === l).length})
          </button>
        ))}
      </div>

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th />
              <th>Wallet</th>
              <th className="num">Share</th>
              <th className="num">Wallet value</th>
              <th className="num">Entry MC</th>
              <th className="num">Since entry</th>
              <th>Labels</th>
              <th className="num">Txs</th>
              <th className="num">SOL</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.owner}>
                <td className="spine">{h.rank}</td>
                <td>
                  <Addr owner={h.owner} />
                </td>
                <td className="num">{h.pct.toFixed(2)}%</td>
                <td
                  className="num"
                  title={
                    h.positions?.length
                      ? h.positions.map((z) => `${z.symbol} ${money(z.usd)}`).join("\n")
                      : undefined
                  }
                >
                  {h.usdKnown ? money(h.usdTotal) : "—"}
                </td>
                <EntryCells h={h} />
                <td>
                  <div className="tags">
                    {h.labels.map((l) => (
                      <span className={`tag tag-${l}`} key={l}>
                        {l.replace("_", " ")}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="num">
                  {h.txCount.toLocaleString()}
                  {h.txExact ? "" : "+"}
                </td>
                <td className="num">{h.nativeSol < 0.01 ? "0" : h.nativeSol.toFixed(2)}</td>
                <td className="why">{h.reasons.map((r) => r.text).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
