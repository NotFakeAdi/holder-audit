# Holder audit

Paste a Solana mint address. Get the real top holders with pools and burn
addresses stripped out, each one sized and labelled against rules you control.

> Wallet clustering has been removed. `lib/cluster.js` is gone; the funding-graph
> trace it shared a file with now lives in `lib/funding.js` and still drives the
> `team` and `insider_linked` labels. Recover the clustering implementation from
> git history if it comes back.

## Running it

```bash
npm install
cp .env.example .env.local        # then paste your key from helius.dev
npm run dev                       # http://localhost:5000
```

Production build:

```bash
npm run build && npm start
```

### On Replit

Create a Node.js Repl, upload the project, add `HELIUS_API_KEY` under Secrets
rather than in a file, then run `npm install` in the Shell and press Run.

### On Vercel

Set `HELIUS_API_KEY` under Settings, Environment Variables, and `GMGN_API_KEY`
alongside it if you want the trader records. **Existing deployments do not pick
up new variables** — redeploy after adding either, or the app reports the key as
missing while the variable sits in the dashboard looking set. The route declares
`maxDuration = 300`, which Pro honours and Hobby caps at 60 seconds.

**Serverless barely fits any more, and Hobby does not fit at all.** Measured
against a production build with the cache cold, which is what every serverless
invocation sees:

| Holders scanned | Cold scan | Helius calls | Notes |
| --- | --- | --- | --- |
| 50 | 65s | 261 | before entry pricing |
| 50 | 95s | 301 | with trade histories |
| 50 | 150s | 301 | with GMGN trader records |

Hobby caps at 60 seconds, so it cannot complete a scan at any holder count worth
running. Pro honours the route's `maxDuration = 300` and fits, with less headroom
than it looks: GMGN is deliberately throttled to one request every two seconds,
so a token with thirty notable holders spends a full minute of that budget
waiting on trader records alone. The GMGN record cache in `lib/store.js` does not
survive between invocations either, so a serverless deploy pays that minute on
every single scan and never gets faster.

Both original figures were already at or over the 60-second ceiling. Smaller tokens finish sooner, since
paging the holder list is a fixed cost proportional to holder count rather than
to how many you scan, but a popular token will be cut off mid-scan.

Two things make this worse on serverless than it looks locally:

**The wallet cache does not survive.** `lib/store.js` holds it on `globalThis`,
which lives as long as one instance. Between invocations it is gone, so every
scan pays the full cold price above and never gets faster. Locally, a warm scan
of the same token takes 25 to 45 seconds. Pointing `lib/store.js` at Vercel KV,
Upstash or Postgres is the fix, and by design nothing else in the codebase
changes.

**The endpoint is unauthenticated.** `/api/scan` spends your Helius credits and
has no rate limit. That is fine on localhost and not fine on a public URL.

So: Vercel Pro works as-is, Hobby needs the holder count turned well down and
still only suits smaller tokens, and a host without a hard function timeout
(Railway, Render, Fly, a VPS) both removes the ceiling and keeps the cache warm
between scans, which is where the tool gets its value over time.

## What it actually does

**Exclusions are computed, not hardcoded.** Rather than maintaining a list of
Raydium, Meteora and pump.fun addresses that goes stale weekly, the adapter
checks whether each holder account is owned by a program instead of the System
Program. Pools, bonding curves, vaults, staking contracts and most bridges all
fail that test automatically. One batched RPC call covers the whole top 150, and
the same call returns the SOL balance shown on each row.

**Entry time comes from the token account, not the wallet.** A holder's
associated token account exists for one mint only, so its oldest signature is
their entry transaction. One call per holder, instead of walking a whale's entire
history looking for the buy.

**Dormancy uses cached timestamps.** Enrichment keeps up to 300 recent signature
timestamps per wallet, so the question "when was this wallet last active *before*
it bought this token" is answerable. Storing only first and last activity cannot
answer it, which is why most tools skip dormancy or get it wrong. The gap is
bucketed into two exclusive tiers, both sliders in the parameters panel.

**Mint date comes from an index, not the chain.** Walking `getSignaturesForAddress`
back to a mint's first transaction does not work on anything that trades: every
Token-2022 `transferChecked` and every swap puts the mint in the account keys, so
an active memecoin has hundreds of thousands of signatures. Paging back half a
million of them on the token this was built against still did not reach the
start. Creation time is read from Jupiter, falling back to the earliest DexScreener
pair — note *earliest*, not deepest, since a migrated token's biggest pool was
created at migration. The panel says which source answered.

## Labels

| Label | What it means |
| --- | --- |
| `team` | Deployed the token, or was funded directly by the deployer |
| `bundle` | Entered in the same slot window as several others, optionally sharing a funder |
| `sniper` | In within the first N slots of deploy, with no deployer link |
| `insider_linked` | Funding chain reaches the deployer within N hops |
| `fresh` | Wallet created just before it bought, barely used |
| `dormant_7d` | Silent for 7 to 10 days, then woke up for this token |
| `dormant_10d` | Silent for 10 days or more. Exclusive with `dormant_7d` |
| `exchange` | Worth more than the exchange floor across everything it holds. Possibly custodial |
| `shrimp` | Wallet worth less than the fish floor |
| `fish` | Between the fish and rich holder floors |
| `rich` | Between the rich holder floor and the whale floor. Shown as "Rich holders" |
| `whale` | At or above the whale floor, in any mix of tokens or stables. Shown as "Whale holders" |
| `normal` | Nothing fired, and the wallet could not be priced |

A wallet can hold several at once. The table shows all of them; the primary label
is only for grouping and filtering.

The size tiers are descriptive, not suspicion, and the bands are contiguous, so
every holder whose portfolio could be priced lands in exactly one of them. Only
`whale` is a whale — the bands below it exist to tell ordinary holders apart by
scale. Defaults:

```
shrimp   < $20k         below the reporting floor
fish     $20k  – $50k   below the reporting floor
rich     $50k  – $100k  shown as "Rich holders"
whale    >= $100k       shown as "Whale holders"
```

There is no tier above whale. An ultra tier at $500k existed briefly, along
with a stacked-position rule that was its second route in; both were merged
into whale. `LABEL_NAMES` in `lib/classify.js` maps the short keys the code and
the CSS use onto the names shown on screen.

**The table is the notable wallets, not the top fifty.** A wallet appears if it
is worth `minNotableUsd` — $50k by default — or more across everything it holds.
That leaves two size groups worth reading: $50k–$100k and $100k up. Shrimp and
fish sit below the floor and no longer appear on their own.

Fresh and dormant wallets stay in at any size, because timing is the one thing
worth as much as money here: a wallet created days before it bought, or one that
sat silent for months and woke up for this token, is worth a look at any
balance. `NOTABLE_REGARDLESS` in `lib/classify.js` is that list, and it is short
on purpose — the report is size-first, so a bundled or deployer-funded wallet
appears only if it clears the floor too.

A wallet whose portfolio could not be priced has an unknown net worth, so it
cannot be shown to clear the floor and is left out. That hides a holder for a
reason that says nothing about them, so the count is reported rather than
swallowed: `stats.unpriced`, and the line above the table says how many.

Everything scanned is still classified and still counted. The supply bar, the
percentages and the label counts describe the full scanned set, because leaving
the top holder out of the table does not make the rest of the token add up
differently. `notable` on each holder is what the table filters on, and the rank
stays the holder's real position, so the gaps in the numbering are the wallets
that did not qualify. Set the floor to 0 to get all of them back.

**Every row expands.** Under each wallet: its position in this token against its
whole portfolio, how much of the wallet is in stables, when it was first seen,
its biggest holdings as bars, and every label it earned with the full sentence
behind each one. The row's own Why column is clamped for scanning; this is the
readable version.

That means `normal` is now rare: it only appears when pricing failed, and such a
wallet is below the reporting floor anyway. To ask "did anything notable fire",
use `isUnremarkable` in `lib/classify.js` rather than testing for the `normal`
label — nothing calls it since the random-sample section came out, but it is
still the right test if you add one back.

**Exchange is a size test and nothing else.** A wallet worth more than
`exchangeMinUsd` — $5M by default — is tagged `exchange`. Transaction count is
not consulted, and deliberately so: enrichment stops walking at
`MAX_SIG_PAGES * SIG_PAGE` signatures, so `txCount` tops out at 3,000, and a
rule built on it is broken in both directions. Set the threshold above the cap
and the label is unreachable, which is how a MEXC hot wallet holding 32,783 SOL
once came back as the token's only ultra whale. Accept a saturated count as
"at least 3,000" instead and every busy trader qualifies. Neither is custody.
Portfolio value does not saturate, so that is the whole test now.

**It is a prompt, not a finding.** Size alone cannot tell a hot wallet from a
genuine eight-figure holder, and at $5M it will sometimes be wrong. So the size
tier is still assigned rather than withheld: an exchange-tagged wallet also
carries `whale`, and the row says how big it actually is.

Concentration is still not overstated by it. `exchange` outranks every size tier
in `LABELS`, so it stays the primary label, and everything that aggregates —
the supply bar, the counts, the verdict — reads the wallet as an exchange rather
than as a whale. Only the tag list on the row gained anything.

**Entry market cap, and the move since.** An entry timestamp on its own does not
say much. The same timestamp against the price at that moment does: a wallet
that sat dormant for three months and woke up at $40k is a different wallet from
one that woke up at $4M. The holder table fills in the market cap each holder
entered at and how far the price has moved since, for every wallet it can. The
market cap a wallet walked in at is the cheapest way to read a holder list top
to bottom.

The prices come from GeckoTerminal's OHLCV endpoint, which is free, keyless, and
returns up to 1000 candles per call. `lib/prices.js` picks the finest resolution
whose 1000 candles span every entry in the scan, so a token launched this
morning is priced to the minute and a three-month-old one to the hour, then adds
one minute-resolution pass over the earliest entries, where price moves fastest
and a wide candle says least. Two or three calls for the whole scan, none of
them Helius credits.

Three things to know before reading a number off it:

- **It is price change, not realised PnL.** We know when a holder entered, not
  what they paid, and anyone who has added or trimmed since has a cost basis
  this cannot see. The tooltip shows today's balance valued at the entry price
  and valued now, which is the true gain only for someone who has not touched
  the position.
- **A buy inside a candle is placed by interpolation.** On a launch candle that
  opened at $30k and closed at $900k, neither endpoint is the answer, so the
  price is interpolated across the candle by where in it the buy landed. Treat
  the market cap as the right order of magnitude, not the exact print. The
  footer says which resolution the scan actually got.
- **History stops at about six months.** Measured, not documented: the oldest
  BONK pool on DexScreener was created in December 2022 and its day candles
  still start 184 days ago. Entries older than that report as unknown, which is
  a dash in the table. For a memecoin audit this never comes up.

**Size is the wallet, not the token.** Share of one token says nothing
about who is holding it — 3% of a $40k launch is $1,200. One `searchAssets` call
per holder prices every fungible position plus native SOL, so the tiers reflect
what the wallet is actually worth. It costs one extra call per uncached holder
and is stored in the wallet cache alongside enrichment.

## The trader record

Everything else in this tool describes a wallet's behaviour in **the token you
scanned**. That is a real limit: a holder up 90x here might be up 90x on their
one lucky bet and down on everything else, and nothing on-chain distinguishes
those two wallets cheaply. Reconstructing a cross-token record from an RPC means
parsing thousands of signatures per wallet and pricing every token they touched,
which is hundreds of extra calls per scan.

With `GMGN_API_KEY` set, `lib/gmgn.js` fetches it instead — per wallet, across
every token they traded in the last 30 days:

- **win rate**, and how the outcomes were shaped: how many positions went over
  2x, how many went below −50%
- **realised**, **unrealised** and **net** profit for the period, plus all-time
  realised for context
- average holding period, tags, and how many tokens they deployed themselves

Read that block as what it says: `across all tokens, last 30d`. It is not about
the scanned token, and confusing the two turns a good trader having a bad month
into a red flag.

**Two endpoints, shaped differently.** `wallet_profits` is a POST that takes
every address at once, so the profit figures cost one call for the whole scan.
`wallet_stats` carries the win rate and takes one address per call, which is why
`gmgnStatsTop` exists to bound it.

**The free tier bans an IP rather than just refusing a call.** Twenty-two wallets
fired five at a time earned a `RATE_LIMIT_BANNED` that outlived the scan which
caused it. Requests are serialised at one every two seconds — measured, not
guessed: 1.3s got banned, 2s ran clean. Records are cached in `lib/store.js` for
six hours, which is what makes repeated scans of the same crowd free.

**A missing lookup is never reported as a finding.** `statsKnown` separates "GMGN
says this wallet traded two tokens" from "we did not get to ask", because
without it a rate-limited call renders as `only 0 tokens traded` — an accusation
invented out of our own failure.

## Parameters

Every threshold is a slider in the Parameters panel, persisted to localStorage
and clamped server-side so the UI cannot send something absurd. The values are
returned with each scan so a saved result always says what rules produced it.

Calibrate before you trust it. Pick ten tokens that turned out to be insider rugs
and ten that were clean, run all twenty, and adjust until the labels agree with
what you already know. Untuned heuristics produce confident, specific, wrong
numbers, which is worse than no tool at all.

## Layout

```
app/page.js              form, streaming client, result layout
app/api/scan/route.js    NDJSON streaming endpoint
components/              Parameters, Overview, Holders
lib/helius.js            API client, throttling, retries
lib/solana.js            chain adapter, exclusions, enrichment, dormancy
lib/classify.js          labels, thresholds, parameter spec
lib/funding.js           deployer ancestry over the funding graph
lib/scan.js              orchestration and serialisation
lib/store.js             in-memory wallet cache
lib/dexscreener.js       price and liquidity context
lib/prices.js            entry price and market cap, from GeckoTerminal candles
lib/activity.js          every buy and sell in this token, and the cost basis
lib/rating.js            closed-trade record here, and the trust verdict
lib/gmgn.js              cross-token trader record, optional
```

## Cost and scale

A 50-holder scan on a token with roughly 8,000 holders costs about 160 to 260 API
calls and takes 45 to 120 seconds. Portfolio pricing adds one call per uncached
holder, which is where the extra 50 went. On the Helius free tier that is a few hundred
scans a month, assuming the wallet cache is working.

The cache is the piece worth keeping. After a few hundred scans it is how you
recognise a serial bundler the instant they show up in a new launch. It currently
lives in memory and resets on restart. Swapping `lib/store.js` for Postgres is
the one upgrade that changes nothing else in the codebase.

## Adding other chains

`lib/solana.js` is the only chain-specific file. An EVM adapter exposing the same
`getToken`, `getHolders` and `enrich` methods drops in behind the rest unchanged.
The classifier makes no Solana assumptions beyond slot numbers, which map to
block numbers.
