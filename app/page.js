"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULTS, normaliseParams, labelName } from "@/lib/classify";
import Parameters from "@/components/Parameters";
import { Verdict, SupplyBar, TokenFacts } from "@/components/Overview";
import { HolderTable } from "@/components/Holders";

const STORAGE_KEY = "holder-audit-params";

const resolution = (sec) => {
  if (sec >= 86400) return `${sec / 86400} day`;
  if (sec >= 3600) return `${sec / 3600} hour`;
  return `${sec / 60} minute`;
};

// What sits under the form before you have scanned anything. The page was
// otherwise a search box floating on an acre of empty background, and the
// three things below are exactly what someone needs to know before they trust
// a number the scan gives back.
const PRIMER = [
  {
    k: "Only the wallets worth reading",
    v: "A token with 8,000 holders has a top fifty made mostly of $4,000 positions. This lists the wallets worth $50k or more across everything they hold, plus anything fresh or dormant at any size. The rest is still scanned and still counted in the percentages — it just does not take up a row.",
  },
  {
    k: "Where each one got in",
    v: "Entry market cap per wallet, and how far the price has moved since. A wallet that woke up after three months of silence at $40k is not the wallet that woke up at $4M, and the entry timestamp alone cannot tell you which one you are looking at.",
  },
  {
    k: "Size is the wallet, not the token",
    v: "Holding 3% of a $40k launch is $1,200. Every holder's whole portfolio is priced, so the tiers say what a wallet is actually worth, and the breakdown under each row shows what it is holding it in.",
  },
];

// Written out rather than generated from LABELS, because the ladder is ordered
// for the table and this reads better grouped by what the label means.
const LEGEND = [
  ["team", "Deployed the token, or was funded directly by the deployer"],
  ["bundle", "Entered in the same slot window as several others, often sharing a funder"],
  ["sniper", "In within the first N slots of deploy, with no deployer link"],
  ["insider_linked", "Funding chain reaches the deployer within N hops"],
  ["fresh", "Wallet created just before it bought, barely used"],
  ["dormant_7d", "Silent for a week or more, then woke up for this token"],
  ["dormant_10d", "Silent for longer. Exclusive with the shorter tier"],
  ["exchange", "Worth more than the exchange floor. Possibly custodial, worth checking"],
  ["rich", "Between the rich holder floor and the whale floor"],
  ["whale", "At or above the whale floor, in any mix of tokens or stables"],
];

function Primer() {
  return (
    <div className="primer">
      <div className="primer-cards">
        {PRIMER.map((c) => (
          <div className="pcard" key={c.k}>
            <h3>{c.k}</h3>
            <p>{c.v}</p>
          </div>
        ))}
      </div>

      <div className="primer-legend">
        <div className="dhead">The labels</div>
        <dl>
          {LEGEND.map(([l, text]) => (
            <div key={l}>
              <dt>
                <span className={`tag tag-${l}`}>{labelName(l)}</span>
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <p className="lede">
          Every threshold behind these is a slider in Parameters, and none of
          them are facts about the chain — they are your definition of what
          counts. Calibrate against tokens whose outcome you already know before
          trading off the labels.
        </p>
      </div>
    </div>
  );
}

export default function Home() {
  const [mint, setMint] = useState("");
  const [params, setParams] = useState(DEFAULTS);
  const [showParams, setShowParams] = useState(false);
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const running = useRef(false);

  // Parameters persist between sessions: retuning them every time you open the
  // tab would make them useless.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setParams(normaliseParams(JSON.parse(saved)));
    } catch {
      // corrupt or unavailable storage just means defaults
    }
  }, []);

  const updateParams = useCallback((next) => {
    setParams(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // private mode, not worth surfacing
    }
  }, []);

  async function scan(e) {
    e?.preventDefault();
    const address = mint.trim();
    if (!address || running.current) return;

    running.current = true;
    setError(null);
    setData(null);
    setProgress(null);
    setStatus("Starting");

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mint: address, params }),
      });

      if (!res.ok && res.headers.get("content-type")?.includes("application/json")) {
        const body = await res.json();
        throw new Error(body.error ?? "Scan failed.");
      }
      if (!res.body) throw new Error("Your browser did not return a readable stream.");

      // The endpoint streams newline-delimited JSON, so progress arrives while
      // the scan is still running rather than all at the end.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line);
          if (msg.type === "progress") {
            setStatus(msg.stage);
            setProgress(msg.total ? { done: msg.done, total: msg.total } : null);
          } else if (msg.type === "result") {
            setData(msg.result);
          } else if (msg.type === "error") {
            throw new Error(msg.error);
          }
        }
      }
    } catch (err) {
      setError(err.message ?? "Something went wrong.");
    } finally {
      running.current = false;
      setStatus(null);
      setProgress(null);
    }
  }

  // Clears the scan without reloading, so the parameters you just tuned survive
  // into the next token. Deliberately also clears the address: the common case
  // is auditing a different token, not re-running the same one.
  function reset() {
    if (running.current) return;
    setMint("");
    setData(null);
    setError(null);
    setProgress(null);
  }

  const busy = status !== null;
  const idle = !data && !busy;

  return (
    <main className="wrap">
      <header className={`masthead ${idle ? "hero" : "compact"}`}>
        <h1>Holder audit</h1>
        <p>
          Paste a Solana mint address. Pools, burn addresses and program vaults are
          removed, and the real top holders are sized and labelled against rules
          you control.
        </p>

        <form className="scanbar" onSubmit={scan}>
          <input
            type="text"
            value={mint}
            onChange={(e) => setMint(e.target.value)}
            placeholder="mint address"
            autoComplete="off"
            spellCheck="false"
            aria-label="Solana mint address"
          />
          <button
            type="button"
            className="btn-ghost"
            aria-expanded={showParams}
            onClick={() => setShowParams((v) => !v)}
          >
            Parameters
          </button>
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "Scanning" : "Scan"}
          </button>
          {(mint || data || error) && (
            <button type="button" className="btn-ghost" onClick={reset} disabled={busy}>
              Reset
            </button>
          )}
        </form>

        <div className="statusline" role="status" aria-live="polite">
          {error && <span className="err">{error}</span>}
          {busy && (
            <>
              <span className="pulse" />
              <span>{status}</span>
              {progress && (
                <>
                  <span className="progress">
                    <span style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                  </span>
                  <span className="faint">
                    {progress.done}/{progress.total}
                  </span>
                </>
              )}
            </>
          )}
        </div>

        <Parameters
          open={showParams}
          params={params}
          onChange={updateParams}
          onReset={updateParams}
        />
      </header>

      {idle && !error && <Primer />}

      {data && (
        <div className="results">
          <Verdict data={data} />
          <SupplyBar data={data} />
          <TokenFacts data={data} />

          <section className="section">
            <h2>Notable wallets</h2>
            <p className="lede">
              {data.stats.notable} of the {data.stats.scanned} holders scanned,
              holding {data.stats.notablePct}% of circulating supply. A wallet
              is here if it is worth $
              {data.params.minNotableUsd.toLocaleString()} or more across
              everything it holds, or if it is fresh or dormant at any size.
              Ranks are the holder's real position in the token, so the gaps are
              the wallets that did not qualify.
              {data.stats.unpriced > 0 && (
                <>
                  {" "}
                  {data.stats.unpriced} more could not be priced at all and are
                  not shown.
                </>
              )}{" "}
              Entry market cap is the market cap when that wallet first received
              the token, and the move since is how far the price has travelled
              from there — a dash means no indexed pool covers that entry.
            </p>
            <HolderTable holders={data.holders} status={data.gmgnStatus} />
          </section>

          {data.excluded.length > 0 && (
            <section className="section">
              <h2>Excluded from the ranking</h2>
              <p className="lede">
                Program-owned accounts: liquidity pools, bonding curves, staking
                vaults and burn addresses. Counting these as holders is what makes
                most holder lists wrong.
              </p>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Address</th>
                      <th>Kind</th>
                      <th className="num">Share of supply</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.excluded.map((e) => (
                      <tr key={e.owner}>
                        <td>
                          <a
                            className="addr"
                            href={`https://solscan.io/account/${e.owner}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {e.owner.slice(0, 4)}…{e.owner.slice(-4)}
                          </a>
                        </td>
                        <td>{e.kind}</td>
                        <td className="num">{e.pct.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="foot">
            {data.stats.apiCalls} API calls in {data.stats.elapsed}s
            {data.stats.cacheHits > 0 && `, ${data.stats.cacheHits} wallets served from cache`}
            . {data.stats.cacheSize.toLocaleString()} wallets known so far.
            <br />
            {data.pricing ? (
              <>
                Entry prices for {data.pricing.priced} of {data.holders.length}{" "}
                holders, from GeckoTerminal candles {resolution(data.pricing.resolutionSec)}{" "}
                wide. A buy inside one of those candles is placed by
                interpolation, so treat the market cap as the right order of
                magnitude rather than the exact print.
              </>
            ) : (
              <>
                No indexed pool for this token, so entry market caps are
                unavailable.
              </>
            )}
            <br />
            Labels reflect the parameters you set, not the chain. Calibrate them
            against tokens whose outcome you already know before trading off them.
          </p>
        </div>
      )}
    </main>
  );
}
