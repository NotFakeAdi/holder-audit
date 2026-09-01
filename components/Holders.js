"use client";

import { useState } from "react";

const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const spine = (n) => `c${((n - 1) % 6) + 1}`;

const money = (usd) => {
  const n = Number(usd) || 0;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
};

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

// Base58, the Solana alphabet: no 0, O, I or l. Evidence strings embed full
// addresses, so anything matching this is one and becomes a link.
const ADDR_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

// Renders a sentence like "both funded by <address>" with the address linked
// and shortened, and the rest left as plain text.
function Why({ text }) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(ADDR_RE)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<Addr key={m.index} owner={m[0]} />);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function Clusters({ clusters, hubsPruned }) {
  if (!clusters.length) {
    return (
      <p className="empty">
        No linked groups. Every holder was funded from a different place and none
        entered together, which is what an organic holder base looks like.
        {hubsPruned > 0 && ` ${hubsPruned} exchange-like hub ${hubsPruned === 1 ? "address was" : "addresses were"} excluded from the graph.`}
      </p>
    );
  }

  return (
    <div className="clusters">
      {clusters.map((c) => (
        <div className={`cl b${((c.id - 1) % 6) + 1}`} key={c.id}>
          <div className="cl-head">
            <span className="n">
              Cluster {c.id} · {c.size} wallets
            </span>
            <span className="p">{c.pct.toFixed(2)}%</span>
          </div>
          <ul>
            {c.why.map((w) => (
              <li key={w}>
                <Why text={w} />
              </li>
            ))}
          </ul>
          <div className="members">
            {c.members.map((m) => (
              <Addr key={m} owner={m} className="chip" />
            ))}
          </div>
        </div>
      ))}
    </div>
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
              <th>Labels</th>
              <th className="num">Txs</th>
              <th className="num">SOL</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.owner}>
                <td className={`spine ${h.cluster ? spine(h.cluster) : ""}`}>{h.rank}</td>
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
