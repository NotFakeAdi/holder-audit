"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULTS, normaliseParams } from "@/lib/classify";
import Parameters from "@/components/Parameters";
import { Verdict, SupplyBar, TokenFacts } from "@/components/Overview";
import { HolderTable, NormalSample } from "@/components/Holders";

const STORAGE_KEY = "holder-audit-params";

const resolution = (sec) => {
  if (sec >= 86400) return `${sec / 86400} day`;
  if (sec >= 3600) return `${sec / 3600} hour`;
  return `${sec / 60} minute`;
};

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

  const busy = status !== null;

  return (
    <main className="wrap">
      <header className="masthead">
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
            <HolderTable holders={data.holders} />
          </section>

          <section className="section">
            <h2>A random look at ordinary holders</h2>
            <p className="lede">
              Holders that tripped no rule at all, sampled at random. Whale tiers
              are size, not suspicion, so they do not disqualify a wallet from
              appearing here.
            </p>
            <NormalSample sample={data.normalSample} total={data.normalTotal} />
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
