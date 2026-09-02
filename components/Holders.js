"use client";

import { Fragment, useState } from "react";

const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const money = (usd) => {
  const n = Number(usd) || 0;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
};

// Threshold amounts, where a trailing .0 is noise: money(50000) reads "$50.0k"
// and a band written "$50.0k–$100k" looks like it means something by the
// decimal. These are round numbers and should render as round numbers.
const dollars = (n) => {
  const v = Number(n) || 0;
  if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${+(v / 1e3).toFixed(1)}k`;
  return `$${v}`;
};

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

// One wallet's other holdings, biggest first, plus every label it earned and
// why. searchAssets prices every fungible position it can, so the holdings are
// the wallet as the oracle sees it — not a trade history, and not proof of
// anything the wallet did earlier.
//
// This used to be reserved for the whale and dormant tier views, on the theory
// that fifty expanded rows would bury the ranking. The table no longer carries
// fifty rows: it carries the notable ones, and on a list that short the
// breakdown is the point rather than an interruption.
function Breakdown({ h }) {
  const positions = h.positions ?? [];
  const top = positions[0]?.usd ?? 0;
  const stablePct = h.usdTotal > 0 ? (h.stableUsd / h.usdTotal) * 100 : 0;

  return (
    <tr className="detail">
      <td />
      <td colSpan={9}>
        <div className="detailgrid">
          <div className="dcol">
            <div className="dhead">This token</div>
            <dl>
              <div><dt>Position now</dt><dd>{h.positionUsd === null ? "—" : money(h.positionUsd)}</dd></div>
              <div><dt>Entered at</dt><dd>{h.entryMcap === null ? "—" : `${money(h.entryMcap)} mc`}</dd></div>
              <div>
                <dt>Move since</dt>
                <dd className={h.pnlPct === null ? "" : h.pnlPct >= 0 ? "up" : "down"}>
                  {h.pnlPct === null ? "—" : moved(h.pnlPct)}
                </dd>
              </div>
              <div>
                <dt>Share of wallet</dt>
                <dd>
                  {h.positionUsd !== null && h.usdTotal > 0
                    ? `${((h.positionUsd / h.usdTotal) * 100).toFixed(1)}%`
                    : "—"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="dcol">
            <div className="dhead">Wallet</div>
            <dl>
              <div><dt>Total value</dt><dd>{h.usdKnown ? money(h.usdTotal) : "unpriced"}</dd></div>
              <div>
                <dt>In stables</dt>
                <dd>
                  {h.usdKnown ? `${money(h.stableUsd)} (${stablePct.toFixed(0)}%)` : "—"}
                </dd>
              </div>
              <div><dt>Priced holdings</dt><dd>{h.positionCount || "—"}</dd></div>
              <div>
                <dt>First seen</dt>
                <dd>{h.firstTxTs ? stamp(h.firstTxTs).slice(0, 10) : "—"}</dd>
              </div>
              {h.dormantGapDays !== null && h.dormantGapDays !== undefined && (
                <div><dt>Silent before</dt><dd>{h.dormantGapDays} days</dd></div>
              )}
            </dl>
          </div>

          <div className="dcol wide">
            <div className="dhead">
              Biggest holdings
              {h.positionCount > positions.length && (
                <span className="dnote"> top {positions.length} of {h.positionCount}</span>
              )}
            </div>
            {positions.length ? (
              <div className="posbars">
                {positions.map((p, i) => (
                  <div className="posbar" key={`${p.symbol}-${i}`}>
                    <span className="psym">{p.symbol}</span>
                    <span className="ptrack">
                      <span style={{ width: `${top > 0 ? Math.max(2, (p.usd / top) * 100) : 0}%` }} />
                    </span>
                    <span className="pusd">{money(p.usd)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty">Nothing here could be priced.</p>
            )}
          </div>

          {/* The row's own Why cell is clamped to 34ch and joins the reasons
              with dots, which is right for scanning and useless for reading.
              Here each label gets its own line and its full sentence. */}
          <div className="dfull">
            <div className="dhead">Why it is here</div>
            <div className="tags">
              {h.labels.map((l) => (
                <span className={`tag tag-${l}`} key={l}>
                  {l.replace("_", " ")}
                </span>
              ))}
            </div>
            <ul className="dwhy">
              {h.reasons.map((r, i) => (
                <li key={`${r.label}-${i}`}>
                  <b>{r.label.replace("_", " ")}</b> {r.text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </td>
    </tr>
  );
}

// The two entry columns for one row. Every holder gets them: the market cap a
// wallet walked in at is the cheapest way to read a holder list top to bottom,
// and restricting it to the notable tiers meant the one thing you want to
// compare across rows was missing from most of them.
function EntryCells({ h }) {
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

// Every wallet is a lead row plus a breakdown panel, so by the third one a
// single header at the top of the table is off screen and the columns are
// unlabelled. The header repeats above each wallet instead — cheap, and it
// turns a long table into a stack of readable cards.
const COLUMNS = [
  ["", false],
  ["Wallet", false],
  ["Share", true],
  ["Wallet value", true],
  ["Entry MC", true],
  ["Since entry", true],
  ["Labels", false],
  ["Txs", true],
  ["SOL", true],
  ["Why", false],
];

function ColumnHead() {
  return (
    <tr className="colhead">
      {COLUMNS.map(([label, num], i) => (
        <td key={i} className={num ? "num" : undefined}>
          {label}
        </td>
      ))}
    </tr>
  );
}

// The dollar band a size tier covers, read off the live parameters rather than
// hardcoded, so a retuned floor and the chip that describes it cannot disagree.
// Only the tiers that are defined by money get one; fresh and dormant are not.
function tierRange(label, p) {
  if (!p) return null;
  switch (label) {
    case "shrimp":
      return `under ${dollars(p.fishUsd)}`;
    case "fish":
      return `${dollars(p.fishUsd)}–${dollars(p.dolphinUsd)}`;
    case "dolphin":
      return `${dollars(p.dolphinUsd)}–${dollars(p.whaleUsd)}`;
    case "whale":
      return `${dollars(p.whaleUsd)}–${dollars(p.ultraWhaleUsd)}`;
    case "ultra_whale":
      return `${dollars(p.ultraWhaleUsd)}+`;
    case "exchange":
      return `${dollars(p.exchangeMinUsd)}+`;
    default:
      return null;
  }
}

export function HolderTable({ holders, params }) {
  const [filter, setFilter] = useState(null);

  // The table is the notable wallets, not the top fifty. Everything scanned is
  // still in `holders` and still drives the supply bar and the percentages —
  // this is only what is worth reading row by row.
  const shown = holders.filter((h) => h.notable);

  // Filter chips follow the same ladder, so the legend and the table agree.
  const labels = [...new Set(shown.map((h) => h.label))].sort(
    (a, b) => tierRank(a) - tierRank(b)
  );

  // Unfiltered this keeps scan order, so the ranks stay the holder's real
  // position in the token and the gaps between them show how much was skipped.
  // Filtered views sort by share within the tier.
  const rows = filter
    ? shown
        .filter((h) => h.label === filter)
        .slice()
        .sort((a, b) => b.pct - a.pct)
    : shown.slice().sort((a, b) => a.rank - b.rank);

  if (!shown.length) {
    return (
      <p className="empty">
        Nothing in the scanned holders clears the reporting floor, and none of
        them are fresh, dormant or flagged. Lower the floor in Parameters to see
        the smaller holders.
      </p>
    );
  }

  return (
    <>
      <div className="barkey" style={{ marginBottom: 16 }}>
        {/* Not "all" — there is no all any more. This is the unfiltered view of
            the notable wallets, and calling it "all" invited the reading that a
            wider list was hiding behind it. It doubles as the way back out of a
            tier filter. */}
        <button
          className="linkish"
          onClick={() => setFilter(null)}
          style={{ color: filter ? undefined : "var(--text)" }}
        >
          notable ({shown.length})
        </button>
        {labels.map((l) => (
          <button
            key={l}
            className="linkish"
            onClick={() => setFilter(filter === l ? null : l)}
            style={{ color: filter === l ? "var(--text)" : undefined }}
          >
            {l.replace("_", " ")} ({shown.filter((h) => h.label === l).length})
            {tierRange(l, params) && (
              <span className="chiprange"> {tierRange(l, params)}</span>
            )}
          </button>
        ))}
      </div>

      <div className="tablewrap">
        <table>
          <tbody>
            {rows.map((h) => (
              <Fragment key={h.owner}>
              <ColumnHead />
              <tr className="lead">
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
              <Breakdown h={h} />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
