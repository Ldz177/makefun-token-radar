[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Ldz177/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Ldz177/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar

make.fun bounty: https://make.fun/bounty/token-radar-01
$1,325 total · 10 places paid (1st $1,000, 2nd–5th $50, 6th–10th $25)
Deadline: Mon 14 Dec 2026, 10:00 UTC (= 18:00 Beijing).

A radar for the token launches that have not happened yet: every protocol
DefiLlama tracks that still records no token — and is not a wrapped or
staked product of one that trades — ranked by what its launch would be
worth, with a farm plan for each one.

## The board

Running `main.ts` writes `board.json` — 360 rows, the whole watchlist,
each with an implied value and a farm plan. The board is a generated
output, not a committed file: the entry carries its code, not tables of
answers worked out ahead. Top of the board (snapshot 2026-12-01):

| # | Protocol | Category | TVL | Implied value |
|---|----------|----------|-----|---------------|
| 1 | Sentora Curator | Risk Curators | $2,725M | $5,079M |
| 2 | Gauntlet | Risk Curators | $1,562M | $3,717M |
| 3 | Veda | Onchain Capital Allocator | $1,445M | $3,377M |
| 4 | Polymarket International | Prediction Market | $311M | $1,624M |
| 5 | Upshift | Onchain Capital Allocator | $518M | $1,307M |

44 rows are worth over $100M by the model, 173 over $10M. Combined
watchlist TVL is $16.5B; combined implied launch value is $31.5B.

## How the ranking works

- **Tokenless** = DefiLlama records no contract address, no CoinGecko id
  and no CoinMarketCap id for the protocol.
- **Excluded** = centralised exchanges, chains, bridges and canonical
  bridges, liquid (re)staking and staking pools, reserve-currency
  stablecoins, wrapped or staked products by name, stablecoins by ticker,
  children whose parent protocol already has a trading token, and anything
  under $1M TVL. 4,127 protocols were filtered out this way.
- **Implied value** = TVL × the median mcap/TVL of tokenised protocols in
  the same category (each comparable ratio winsorised to [0.1, 5];
  categories with fewer than 5 comparables use the global median of
  1.53×), × a multi-chain factor (1 + 0.05 per extra chain, capped at
  1.5), × a 7-day TVL momentum factor (clamped to [0.9, 1.15]), × 1.05
  when the protocol has an audit.
- **Confidence** (0.30–0.95) from audits, multi-chain reach, listing date,
  momentum data and a site URL, minus 0.10 when the category fell back to
  the global median.
- **Farm plan**: five steps per protocol, generated from its category, its
  top chain and its site — bridge in, use the flagship feature, use a
  second feature, stay active across weeks, watch only official channels.

The full method, the exclusion counts and the comparables table are in
the generated `dossier.json` (run `node main.ts --out .` to produce it).

## Files

- `main.ts` — the program (Node 22, TypeScript, stdlib only). Reads a
  DefiLlama protocols snapshot and writes `board.json`, `dossier.json`
  and `dashboard/index.html`. No network, no clock, no randomness: two
  runs on the same input write byte-identical outputs (verified).
- `data/protocols.json` — the snapshot the board was built from:
  api.llama.fi/protocols, fetched 2026-12-01, trimmed to the fields the
  program uses (9,135 protocols, 3.3 MB). At grade time `main.ts`
  prefers a mounted snapshot (`/input/snapshot.json`,
  `/input/protocols.json`, or the first `*.json` under `/input`) and
  falls back to this bundled file.
- `board.json` — the 360-row watchlist. Generated, not committed: run
  `node main.ts --out .` to produce it.
- `dossier.json` — method, totals, exclusion counts, comparables, top 10.
  Generated, not committed: run `node main.ts --out .` to produce it.
- `dashboard/index.html` — the static dashboard, committed as the page
  `main.ts` generates from the bundled snapshot, so it is exactly what a
  run produces. Renders with no network: the board data is embedded in
  the page. Board table with search / category / chain / TVL filters and
  sorting, a detail view for every protocol (hash `#/protocol/<slug>`),
  and a filtered view (`#/filter?...`).
- `screenshots/` — the board, a protocol detail view and a filtered view.
- `vendor/` — see below.

## About `vendor/makefun-board.ts`

The bounty brief asks for `vendor/makefun-board.ts` from the starter kit.
This entry was built clean-room, without the kit, so there is no kit file
to vendor. `vendor/makefun-board.ts` here is my own from-scratch module
with the same job: it holds the board's row type and the functions that
turn a snapshot row into a board row and a dossier, imported by `main.ts`.
Nothing in it is copied from any kit.

## Run

```sh
node main.ts --out .        # regenerate board.json, dossier.json, dashboard/
node main.ts --out /output  # grade-time layout (writes to /output)
```

`board.json` and `dossier.json` are generated outputs and are not
committed; `dashboard/index.html` is committed and regenerates
byte-identically from the bundled snapshot. Requires Node.js 22.18 or
later. No dependencies to install.

## Screenshots

Taken with headless Chromium from `dashboard/index.html`:

- `screenshots/board.png` — the board
- `screenshots/detail.png` — a protocol's detail view (Polymarket International)
- `screenshots/filtered.png` — a filtered view (category: Dexs)
