"use client";

import { Fragment, useState } from "react";
import { labelName, NOISE_TAGS } from "@/lib/classify";

const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const money = (usd) => {
  const n = Number(usd) || 0;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return `$${Math.round(n)}`;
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

// How long a wallet sat still before it bought. Reads down to minutes: the old
// version floored to whole days, so anything under twenty-four hours rendered
// as nothing at all.
function idleFor(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const d = Math.floor(s / 86400);
  if (d >= 1) return `${d} day${d === 1 ? "" : "s"}`;
  const h = Math.floor(s / 3600);
  if (h >= 1) return `${h} hour${h === 1 ? "" : "s"}`;
  return `${Math.max(1, Math.floor(s / 60))} min`;
}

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
// ladder runs shrimp to whale, then the timing labels, then the ones that
// are actually accusations, so the table reads bottom-up by how much a holder
// warrants a second look. Anything unlisted sorts last.
const TIER_ORDER = [
  "shrimp",
  "fish",
  "rich",
  "whale",
  "fresh",
  "dormant_7d",
  "dormant_10d",
  "exchange",
  "smart_money",
  "kol",
  "bot",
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
// Compact date, for a trade list where the year is almost always this one.
const day = (ts) => {
  const d = new Date(ts * 1000);
  const m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${m[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

const qty = (n) => {
  const v = Math.abs(n);
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return v.toFixed(v < 10 ? 2 : 0);
};

const signed = (usd) => `${usd >= 0 ? "+" : "−"}${money(Math.abs(usd))}`;

// "55 times", not "55×". The multiplication sign is already how this page
// writes a return — a wallet up ninety-fold reads "90.8x" one column over — so
// using it for a count made "Sold 23×" look like a 23-fold gain.
const times = (n) => `${n} time${n === 1 ? "" : "s"}`;

// Three bands, not a score out of a hundred. The inputs are heuristics tuned by
// whoever set the parameters, and "68/100" off that is a precision the data
// cannot support — it would be read as measurement rather than as opinion.
// GMGN returns which trading terminal a wallet uses in the same list as its
// behavioural tags. "padre, axiom" next to a holding reads as a finding and is
// not one, so the frontends are dropped and the underscores knocked out.
const shownTags = (g) =>
  (g.tags ?? []).filter((t) => !NOISE_TAGS.has(String(t).toLowerCase())).map((t) => t.replace(/_/g, " "));

// Average holding period, which GMGN reports in seconds and which is the
// single clearest tell of what kind of trader this is: minutes means a bot or
// a scalper, weeks means someone with a thesis.
function holdFor(sec) {
  if (sec >= 86400) return `${Math.round(sec / 86400)}d`;
  if (sec >= 3600) return `${Math.round(sec / 3600)}h`;
  return `${Math.max(1, Math.round(sec / 60))}m`;
}

// Why the trader record is absent. Never a shrug, and never another number
// wearing its heading.
const MISSING = {
  "no key":
    "No GMGN key on the server running this scan, so there is no cross-token record. " +
    "Set GMGN_API_KEY in .env.local locally, or under Settings, Environment Variables if this " +
    "is deployed — and redeploy, since existing deployments do not pick up new variables.",
  "rate-limited": "GMGN rate-limited this scan. The record is cached for six hours once it lands, so a re-scan in a minute should fill this in.",
  unreachable: "GMGN could not be reached for this scan.",
  "no record": "GMGN has no record of this wallet.",
  default: "No cross-token record for this wallet.",
};

const BAND = {
  solid: "Worth weighing",
  mixed: "Read with care",
  thin: "Do not lean on it",
};

// One sentence saying what the day rows below add up to, because a list of
// dates is data and this is the reading of it.
function story(h) {
  const buys = h.buys ?? 0;
  const sells = h.sells ?? 0;
  const first = h.firstTradeTs;
  const last = h.lastTradeTs;
  const span = first && last && day(first) !== day(last) ? `${day(first)} to ${day(last)}` : day(last ?? first);

  if (buys && sells) {
    return `Bought ${times(buys)} and sold ${times(sells)}, ${span}.`;
  }
  if (buys > 1) return `Bought ${times(buys)} and has never sold, ${span}.`;
  if (buys === 1) return `One buy on ${day(first)}, never sold since.`;
  return `Received without buying, ${span}.`;
}

// One wallet, in three columns: what the position is, what it cost and what it
// made, and what they actually did to get there.
//
// The previous version had four blocks, and one of them ("why it is here")
// restated the label and the reason already sitting on the row two lines above.
// The holdings list ran down to a dollar. Both are gone: what is left is the
// part the row cannot say.
function Breakdown({ h, status }) {
  // A holding worth less than a thousandth of the wallet is not a holding, it
  // is an airdrop. The old cutoff was a flat dollar, which on a $625k wallet
  // still left five rows of $1-to-$143 dust under the one position that
  // mattered.
  const all = h.positions ?? [];
  const floor = Math.max(50, (h.usdTotal ?? 0) * 0.001);
  const positions = all.filter((p) => p.usd >= floor);
  const hidden = (h.positionCount ?? all.length) - positions.length;
  const top = positions[0]?.usd ?? 0;

  const p = h.pnl;
  const days = h.tradeDays ?? [];
  const record = h.record;
  const rating = h.rating;
  const g = h.gmgn;

  return (
    <tr className="detail">
      <td />
      <td colSpan={9}>
        <div className="detailgrid">
          <div className="dcol">
            <div className="dhead">Position</div>
            <dl>
              <div>
                <dt>Holding</dt>
                <dd>
                  {h.positionUsd === null ? "—" : money(h.positionUsd)}
                  {h.usdTotal > 0 && h.positionUsd !== null && (
                    <span className="dsub">
                      {" "}
                      {/* Capped at 100. The numerator is the balance at the
                          DexScreener price and the denominator is Helius
                          pricing the same position, so on a thin token the two
                          disagree enough to print "104% of wallet". */}
                      {Math.min(100, (h.positionUsd / h.usdTotal) * 100).toFixed(0)}% of wallet
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>{p ? "Avg entry" : "Entered at"}</dt>
                <dd>
                  {p?.avgMcap ? `${money(p.avgMcap)} mc` : h.entryMcap ? `${money(h.entryMcap)} mc` : "—"}
                </dd>
              </div>
              <div>
                <dt>Buys</dt>
                <dd>{h.buys === null ? "—" : times(h.buys)}</dd>
              </div>
              <div>
                <dt>Sells</dt>
                <dd className={h.sells > 0 ? "down" : undefined}>
                  {h.sells === null ? "—" : h.sells === 0 ? "none" : times(h.sells)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="dcol">
            <div className="dhead">
              Profit and loss
              {h.historyPartial && <span className="dnote"> history too long to read</span>}
            </div>
            {p ? (
              <dl>
                <div>
                  <dt>Net</dt>
                  <dd className={p.netUsd >= 0 ? "up" : "down"}>
                    {signed(p.netUsd)}
                    <span className="dsub"> {moved(p.netPct)}</span>
                  </dd>
                </div>
                <div><dt>Cost</dt><dd>{money(p.costUsd)}</dd></div>
                <div>
                  <dt>Realised</dt>
                  <dd className={p.realisedUsd > 0 ? "up" : undefined}>
                    {p.hasSold ? money(p.realisedUsd) : "nothing out"}
                  </dd>
                </div>
                <div><dt>Still in</dt><dd>{money(p.holdingUsd)}</dd></div>
                {record?.closes > 0 && (
                  <div>
                    <dt>Win rate here</dt>
                    <dd className={record.winRate >= 50 ? "up" : "down"}>
                      {Math.round(record.winRate)}%
                      <span className="dsub"> {record.wins} of {record.closes} sells</span>
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="empty">
                {h.historyPartial
                  ? "Too many transactions on this account to price a cost basis."
                  : "Not enough priced history for a cost basis. The move since entry on the row is price change, not their profit."}
              </p>
            )}
          </div>

          <div className="dcol wide">
            <div className="dhead">What they did</div>
            {days.length ? (
              <>
                <p className="dlede">{story(h)}</p>
                <div className="trades">
                  {days.map((d) => (
                    <div className="trade" key={d.day}>
                      <span className="tday">{day(d.day)}</span>
                      <span className="tin">
                        {d.boughtUsd > 0 ? `bought ${money(d.boughtUsd)}` : ""}
                      </span>
                      <span className="tout">
                        {d.soldUsd > 0 ? `sold ${money(d.soldUsd)}` : ""}
                      </span>
                      <span className="tmc">{d.mcap ? `${money(d.mcap)} mc` : ""}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="empty">Could not read this account&rsquo;s history.</p>
            )}
          </div>

          <div className="dcol">
            {/* Always the wallet's whole book over the period, never the token
                being scanned. It used to fall back to the this-token record
                under this same heading when GMGN had nothing, which is the one
                thing this block must not do: a reader who came for "how does
                this trader do generally" got "how have they done here" with no
                way to tell the difference. The this-token numbers live in the
                Profit and loss block, and a missing record now says so. */}
            <div className="dhead">
              Trader record
              <span className="dnote"> across all tokens, last 30d</span>
            </div>
            {g ? (
              <dl>
                <div>
                  <dt>Win rate</dt>
                  <dd className={g.winRate === null ? undefined : g.winRate >= 40 ? "up" : "down"}>
                    {g.winRate !== null
                      ? `${Math.round(g.winRate)}%`
                      : g.statsKnown
                        ? "too few trades"
                        : "not looked up"}
                    {g.winRate !== null && <span className="dsub"> over {g.tokens} tokens</span>}
                  </dd>
                </div>
                <div>
                  <dt>Realised</dt>
                  <dd className={g.realisedUsd === null ? undefined : g.realisedUsd >= 0 ? "up" : "down"}>
                    {g.realisedUsd === null ? "—" : signed(g.realisedUsd)}
                  </dd>
                </div>
                <div>
                  <dt>Unrealised</dt>
                  <dd className={g.unrealisedUsd === null ? undefined : g.unrealisedUsd >= 0 ? "up" : "down"}>
                    {g.unrealisedUsd === null ? "—" : signed(g.unrealisedUsd)}
                  </dd>
                </div>
                <div>
                  <dt>Net</dt>
                  <dd className={g.netUsd === null ? undefined : g.netUsd >= 0 ? "up" : "down"}>
                    {g.netUsd === null ? "—" : signed(g.netUsd)}
                    {g.costUsd > 0 && g.netUsd !== null && (
                      <span className="dsub"> {moved((g.netUsd / g.costUsd) * 100)}</span>
                    )}
                  </dd>
                </div>
                {g.allTimeRealisedUsd !== null && (
                  <div>
                    <dt>All time</dt>
                    <dd className={g.allTimeRealisedUsd >= 0 ? "up" : "down"}>
                      {signed(g.allTimeRealisedUsd)}
                      <span className="dsub"> realised</span>
                    </dd>
                  </div>
                )}
                {g.statsKnown && (
                  <>
                    <div>
                      <dt>Outcomes</dt>
                      <dd>
                        {g.moon + g.good > 0 ? `${g.moon + g.good} over 2x` : "no 2x"}
                        <span className="dsub"> {g.rugged} under −50%</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Avg hold</dt>
                      <dd>{g.avgHoldSec ? holdFor(g.avgHoldSec) : "—"}</dd>
                    </div>
                  </>
                )}
                {shownTags(g).length > 0 && (
                  <div>
                    <dt>Tagged</dt>
                    <dd className="down">{shownTags(g).join(", ")}</dd>
                  </div>
                )}
                {g.twitter && (
                  <div>
                    <dt>Account</dt>
                    <dd>
                      <a
                        className="addr"
                        href={`https://x.com/${g.twitter}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        @{g.twitter}
                      </a>
                      {g.followers > 0 && (
                        <span className="dsub"> {g.followers.toLocaleString()} followers</span>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="empty">{MISSING[status] ?? MISSING.default}</p>
            )}
          </div>

          <div className="dcol">
            <div className="dhead">How much to trust it</div>
            {rating ? (
              <>
                <div className={`verdictchip v-${rating.band}`}>{BAND[rating.band]}</div>
                <ul className="ratingwhy">
                  {rating.notes.slice(0, 5).map((n, i) => (
                    <li key={i} className={n.points >= 0 ? "up" : "down"}>
                      <span className="rmark">{n.points >= 0 ? "+" : "−"}</span> {n.text}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="empty">Not enough about this wallet to judge.</p>
            )}
          </div>

          <div className="dcol wide">
            <div className="dhead">
              Rest of the wallet
              {hidden > 0 && <span className="dnote"> {hidden} smaller hidden</span>}
            </div>
            {positions.length ? (
              <div className="posbars">
                {positions.map((z, i) => (
                  <div className="posbar" key={`${z.symbol}-${i}`}>
                    <span className="psym">{z.symbol}</span>
                    <span className="ptrack">
                      <span style={{ width: `${top > 0 ? Math.max(2, (z.usd / top) * 100) : 0}%` }} />
                    </span>
                    <span className="pusd">{money(z.usd)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty">Nothing else worth listing.</p>
            )}
            <p className="dmeta">
              {h.usdKnown ? money(h.usdTotal) : "unpriced"} total
              {h.usdKnown && h.stableUsd > 0 && ` · ${money(h.stableUsd)} in stables`}
              {h.firstTxTs ? ` · wallet first seen ${stamp(h.firstTxTs).slice(0, 10)}` : ""}
              {/* Only where timing is the point. Every wallet has a gap before
                  it buys; on an ordinary holder that is not a finding. */}
              {!h.labels.some((l) => ["fresh", "dormant_7d", "dormant_10d"].includes(l))
                ? ""
                : h.dormantGapSec > 0
                  ? ` · idle ${idleFor(h.dormantGapSec)} before buying, last active ${stamp(h.lastActiveBeforeTs).slice(0, 10)}`
                  : h.firstEverAction
                    ? " · this token was the wallet's first ever action"
                    : ""}
            </p>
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

export function HolderTable({ holders, status }) {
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
            {labelName(l)} ({shown.filter((h) => h.label === l).length})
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
                        {labelName(l)}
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
              <Breakdown h={h} status={status} />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
