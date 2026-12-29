# THE CAP ROOM

**The trade machine that shows its work.** A front-office console for NBA
roster construction under the 2023 CBA: cap sheets against the five lines, a
trade machine whose verdicts explain themselves rule by rule, and
league-percentile player evaluation.

**[Live demo](https://the-cap-room.vercel.app)** · designed and built by
**[Adelson Aguasvivas](https://adelsonaguasvivas.com)**

[![ci](https://github.com/aaguasvivas/the-cap-room/actions/workflows/ci.yml/badge.svg)](https://github.com/aaguasvivas/the-cap-room/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-111?logo=nextdotjs)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![axe-core: 0 violations](https://img.shields.io/badge/axe--core-0%20violations-3FA66A)

![The Dončić test: the pick package fails the Stepien rule, swap 2028 for 2029, and it stamps LEGAL](docs/media/demo.gif)

*The Dončić test: LaVine plus the 2027 and 2028 firsts fails on the Stepien
rule with the reason written out; swap the 2028 pick for 2029 and it stamps
LEGAL. Load it in one click from the home page or the Trade Machine's scenario
menu, or press ⌘K / Ctrl K anywhere to jump to a player.*

### At a glance

- **A pure rules engine**: `/engine` is framework-free TypeScript with 64
  golden-scenario tests, dollar-exact at every apron boundary.
- **All 30 teams, and data that can't drift**: every roster re-sums through the engine to its
  source's published total, to the dollar, or the build fails.
- **Explanations, not red X's**: each verdict itemizes every CBA check with the
  arithmetic in plain English. A rule that needs data the app does not have is
  shown as not checked, never as a pass.
- **An assistant with public test scores**: Claude explains trades, the engine
  decides them, and a held-out question set scores the result.
- **Shipped like a product**: CI runs typecheck, lint, tests, data validation
  and a production build; zero axe-core violations on every page and open
  panel, swept from 1440px down to 320px; works down to phone width; any trade
  is a shareable URL.

The app covers the whole league and favors no team: menus are in name order, and
a new trade starts from the first two teams in that order. First-round picks are
loaded for Sacramento only, as the worked example for the Stepien rule, so the
sample trades use the Kings. Unofficial demo, not affiliated with the NBA or any
team.

---

## Why it looks like this

Four modules over one pure rules engine:

- **Cap Sheet**: team salary as a level gauge against floor / cap / tax /
  first apron / second apron, dollar distances to each, three years of
  committed money, and which exceptions its salary level allows *including the
  hard cap each one would trigger*.
- **Trade Machine**: the flagship. Build a two-team deal (players, cash,
  first-round picks) and get the **Rule Ledger**: every CBA check the
  engine ran, pass or fail, with the arithmetic in plain English. A silent
  red X is a product failure here: illegal trades cite the rule and the
  numbers. Legal trades that create hard caps say so. Proposals live in the
  URL, so any trade is a shareable link.
- **Player Eval**: contract-aware cards with 2025-26 league percentiles
  (computed against all qualified players in the league) and a
  compare radar for 2 to 4 players.
- **Ask**: a question in plain words, answered by Claude with the rules engine
  as its tool, and [tested in public](#ask-the-assistant).

![The trade console: two rosters, cash sliders, pick chips, and the stamped verdict](docs/media/hero.png)

## Ask: the assistant

Ask "Why is LaVine plus the 2027 and 2028 firsts for Luka illegal, and what
fixes it?" at [`/ask`](https://the-cap-room.vercel.app/ask). Claude reads the
question and calls the rules engine as a tool. The page shows the engine's
verdict, its rule lines with the arithmetic, the date of the data and a link
that opens the same trade in the Trade Machine.

```mermaid
flowchart LR
    Q["Question"] --> C["Claude"]
    C -->|"tool call"| T["lib/ask/tools.ts"]
    T --> E["/engine + /data"]
    E -->|"verdict, rules, figures"| T
    T -->|"tool result"| C
    C -->|"sentence"| K["lib/ask/check.ts"]
    T -->|"verdict, rule lines, trade link"| P["Page"]
    K -->|"passed"| P
    K -->|"failed: write it again, once"| C
```

- **The engine decides.** The page draws the verdict and the rule lines from the
  tool result. Claude writes only the explanation.
- **Code checks each sentence before you see it.** Each dollar figure and date
  must occur in the tool results of that answer. A distance must belong to the cap
  line that the sentence names, and to the right side of it. The opening verdict
  must be one that the engine returned, and so must a plain phrase such as "this
  trade is legal" later in the text. After two failed texts the page shows the
  engine's result with no text.
- **Fixes come from a search in plain code.** `lib/ask/fixes.ts` tries small
  changes to an illegal trade and returns only versions that the engine passed.

### Scores

42 held-out questions, each asked once per model on 2026-12-29, at medium effort.
Costs are for a warm prompt cache. The first question after five quiet minutes
costs about one cent more on Sonnet.

| Model | Right | Cost of an answer | Median time |
|---|---|---|---|
| **Claude Sonnet 5.6** (used on the site) | 42 of 42 | $0.008 | 3.5 s |
| Claude Opus 5.6 | 42 of 42 | $0.015 | 3.9 s |
| Claude Haiku 5.5 | 41 of 42 | $0.0006 | 3.2 s |

The expected answers come from the engine, so the score measures the assistant:
the right trade checked, and the result reported correctly. It does not measure
whether the engine models the CBA correctly. 42 questions is a small test, and a
perfect score on it is consistent with a true rate as low as 92% (95% interval).

This is the second full run. After the first one (42, 42 and 39), reviewers found
faults in the grader, in the check on the text and in two tools. Those were fixed,
and all three models ran again. The first answers had been read by then, so the
second run is not a blind test. The first run is in `evals/results/first-run/`.
[`/ask/scores`](https://the-cap-room.vercel.app/ask/scores) shows every question
and each wrong answer.

### Limits

- One question at a time, 300 characters at most, with no memory of the question
  before it.
- Two-team trades only. No second-round picks, and none of the rules under
  [Known simplifications](#known-simplifications-named-on-purpose).
- Code checks figures, dates and the plain ways to state a verdict. It can miss a
  verdict in other words, and any other kind of wrong claim in the explanation.
- The monthly spend limit on the API key is the only hard limit on use. When it
  is reached, the page shows recorded answers to the example questions, with
  their date. It drops a recording that was made on older data.
- The site does not store questions. They go to Anthropic to be answered.

### Run the evals

These call the Claude API and cost money (about $0.32 for the held-out questions
on Sonnet), except where noted:

```bash
export ANTHROPIC_API_KEY=...
npm run ask -- claude-sonnet-5-6 medium "Which teams are over the second apron?"
npm run evals -- --model claude-sonnet-5-6 --effort medium --split dev
npm run evals:record    # new recorded answers for the example questions, after a data update
npm run evals:freeze    # expected answers from the engine, after a data update (free)
npm run evals:regrade   # grade the saved answers again (free)
```

## Architecture

```mermaid
flowchart LR
    subgraph offline["offline, run locally"]
        ETL["etl/pull_stats.py<br/>nba_api → league-wide stats"]
        SEED["etl/pull_contracts.py<br/>public cap sheets → 30 rosters"]
        PICKS["SAC picks<br/>entered by hand from the same sources"]
    end
    subgraph repo["/data · committed, Zod-gated JSON"]
        R["rosters/*.json"]
        P["picks/SAC.json"]
        S["stats/players-2025-26.json"]
    end
    subgraph app["Next.js 16 (single Vercel deploy)"]
        ENGINE["/engine · pure TS CBA rules<br/>constants · capsheet · tradeRules · picks<br/>zero UI imports, 64 unit tests"]
        API["/api REST routes"]
        ASK["Ask · Claude calls the engine as a tool"]
        UI["Cap Sheet · Trade Machine · Player Eval"]
    end
    ETL --> S
    SEED --> R
    PICKS --> P
    R & P & S -->|"validate-data (build fails on drift)"| API
    ENGINE --> API
    API --> UI
    ENGINE --> ASK
```

**The engine is the product.** `/engine` is pure TypeScript, with no React, no
Next.js, and no I/O, so the CBA logic can be read and audited in one sitting and
tested without ceremony. The UI consumes the app's own REST API.

### The stats.nba.com gotcha

stats.nba.com blocks cloud-provider IPs, so the deployed demo makes **zero
runtime calls** to it: `etl/pull_stats.py` runs locally (three rate-limited
league-wide requests), writes a versioned snapshot with a `pulledAt` stamp, and
the snapshot is committed. Contracts work the same way: `etl/pull_contracts.py`
reads the public team pages of [Capsheets.com](https://www.capsheets.com) and
[Fanspo](https://fanspo.com/nba/cap-sheets) and writes the 30 roster files. The
pages, the read date and every difference between the two sources are in
[`docs/sources.md`](docs/sources.md).

### Data honesty

- Every roster file carries the source's **published team total**, and
  `npm run validate:data` re-sums the seeded players through the engine;
  the build fails unless they match **to the dollar** (all 30 teams do).
- Unknown values are shown as unknown, never invented. A contract whose future
  salary is not settled shows "TBD" and stays out of that year's total. Cap
  holds are not in team salary, but they count against cap room (see
  `docs/sources.md`).
- The "data as of" date matters: these are figures of one day, and rosters change
  during the season.

## Run it

Node 22.12+ (CI runs Node 22).

```bash
npm install
npm test              # 64 engine tests (golden CBA scenarios), 7 for trade links and requests, 92 for the assistant and its evals
npm run validate:data # schema + published-total gate (also runs pre-build)
npm run lint          # ESLint (Next core-web-vitals + React hooks rules)
npm run dev           # http://localhost:3000
```

Refresh the rosters (standard-library Python and `curl`, about three minutes; the
run stops if a team does not add up to its printed total). Pages are cached in
`etl/.cache`, so delete that folder first to get new figures:

```bash
python3 etl/pull_contracts.py          # all 30 teams, or name some: SAC LAL
npm run validate:data
```

Then set `seedDate` in `data/meta.json`, and update `docs/sources.md` with the
differences the run prints. Run `npm run evals:freeze` and `npm run evals:record`,
so that the assistant's expected and recorded answers fit the new data.

Refresh the stats snapshot (from a residential connection):

```bash
cd etl && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pull_stats.py
```

## API

The UI consumes these routes; they're plain REST and curl-able:

```bash
# every team with its cap position
curl -s localhost:3000/api/teams | jq '.teams[0]'

# a full engine-computed cap sheet
curl -s localhost:3000/api/teams/SAC/capsheet | jq '{totalSalary, status, exceptions: [.exceptions[].name]}'

# player search
curl -s 'localhost:3000/api/players?team=SAC&q=mur' | jq '.players[].name'

# validate a trade → full rule ledger
curl -s -X POST localhost:3000/api/trade/validate \
  -H 'content-type: application/json' \
  -d '{
    "leagueYear": "2026-27",
    "sides": [
      {"team": "SAC", "playerIds": ["203897"], "pickIds": ["SAC-2027-1st", "SAC-2028-1st"]},
      {"team": "LAL", "playerIds": ["1629029"]}
    ]
  }' | jq '{legal, fails: [.checks[] | select(.status=="fail") | .headline]}'
# → { "legal": false, "fails": ["Stepien rule: no first in 2027 & 2028"] }
```

## Rules implemented (v1 = two-team trades)

| Rule | Behavior |
|---|---|
| Salary matching below the aprons | `max(125% + $250K, min(200% + $250K, out + $9,096,000))` |
| Cap-room absorption | a team skips percentage matching when salaries, cap holds, trade exceptions and unused mid-level and bi-annual money together finish under the cap; under the cap on salaries alone is a flag, not a pass |
| First-apron teams | take back ≤ 100% of outgoing; the aprons are compared with salaries plus unlikely bonuses |
| Second-apron teams | ≤ 100%, no aggregating two salaries, no sending cash |
| Hard-cap triggers | >100% take-back → capped at apron 1; aggregation or cash → apron 2 (surfaced as warnings with the exact copy an analyst would want) |
| Roster bounds | > 15 standard contracts fails; < 14 warns; ≤ 3 two-ways |
| Two-way contracts | tradeable, but excluded from matching and team salary; the ledger calls out when counting one would have made the math work |
| Cash | $8,495,000 annual send/receive limits, tracked separately; the app checks one trade at a time |
| Stepien rule | no consecutive future drafts without a first; swap-encumbered years still count as having a pick; not checked for a team with no pick ledger |
| Player restrictions | no-trade (consent warning), recently-signed (blocked until the seeded date), cannot-aggregate |
| Trade freezes | always shown as not checked, because signing and acquisition dates are not loaded |

Boundary semantics are strict-greater and tested at the dollar: a team at
exactly $209,015,000 is *not* a first-apron team; at $209,015,001 it is.

## Known simplifications (named on purpose)

Three-team trades · base-year compensation · using an existing trade exception ·
poison-pill provisions · aggregation waiting periods after acquisition ·
sign-and-trade construction · hard caps from earlier moves · trade freezes on
newly signed players · future-cap projections · first-round picks for teams
other than Sacramento.
The aggregation test in v1: a team aggregates when its return exceeds the
allowance generated by its largest single outgoing salary.

## Repo map

```
engine/            pure CBA engine + __tests__ (read this first)
data/              rosters · picks · stats · Zod-gated snapshots
lib/data/          schemas + loaders
app/api/           REST routes over the engine
lib/ask/           the assistant: tools, prompt, answer checks, fix search
evals/             questions, grader, runner and committed results
app/ components/   the four modules + shell
etl/               pull_contracts.py · pull_stats.py + requirements.txt
docs/ask.md        how the assistant is specified
docs/sources.md    every figure's URL + access date
docs/production-notes.md   Postgres schema + ingestion DAG sketch
```

---

Designed and built by [Adelson Aguasvivas](https://adelsonaguasvivas.com).
Unofficial demo, not affiliated with the NBA or any team. No team
or league marks; data as of 2026-12-29.
