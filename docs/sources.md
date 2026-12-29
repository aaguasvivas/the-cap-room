# Data sources

Every constant and contract figure in this repo traces to an entry here.
Nothing is invented or estimated. Where a value could not be sourced it is left
out, shown as "TBD" in the app, and listed under **Known gaps** below.
`scripts/validate-data.ts` re-sums every roster through the engine and fails the
build if the figures do not match the source's printed team total to the dollar.

**Read date for all roster figures: 2026-12-29** (the "data as of" date in the
app). Rosters change during the season. Check a figure at the source before you
rely on it.

## Rosters

All 30 files in `/data/rosters` are written by `etl/pull_contracts.py` from two
public sources, both read on 2026-12-29:

| Source | Used for | Page |
|---|---|---|
| [Capsheets.com](https://www.capsheets.com) (source of record) | 2026-27 and 2027-28 cap hits, dead money, the printed team totals, exceptions left, cap holds, trade exceptions, unlikely bonuses, the apron total | `https://www.capsheets.com/<team-slug>-cap-sheet-<season>-season/` |
| [Fanspo](https://fanspo.com/nba/cap-sheets) | nba.com player ids, position, age, contract type, no-trade clauses, two-way players, 2028-29 cap hits | `https://fanspo.com/nba/cap-sheets/<team>/<n>` |

The slugs are in the `TEAMS` table at the top of the script.

**Access.** On 2026-12-29 the robots.txt of both sites allowed these pages to
automated readers, and no terms page that forbids this use was found. The script
reads 90 pages in total, one at a time with a pause, says that it is `curl`, and
keeps a local copy so that a second run does not load the sites again. The
figures are facts credited to the two sites; none of their text, layout or
pictures is copied.

**Why not Spotrac any more.** The seeds of July and August 2026 came from
Basketball-Reference and Spotrac. By 2026-12-29 Spotrac answered automated
requests, its robots.txt included, with "402 Payment Required", and
the terms of Basketball-Reference do not permit this use. No figure in this
refresh comes from either one.

### Checks

1. **To the dollar.** For all 30 teams, the player rows add up to the payroll,
   the dead money and the team total that Capsheets prints, for 2026-27 and for
   2027-28. The script stops if one of them is off. The build repeats the
   2026-27 check through the engine.
2. **Row counts.** The number of player rows must equal the count in the page
   header. Two headers disagree with their own table and are listed in the
   script: LAC 2026-27 and DEN 2027-28. Both tables still add up to their
   printed totals.
3. **Second source.** Each cap hit is compared with Fanspo. The differences are
   listed below. The app shows the Capsheets figure, because that is the one
   that adds up to the printed total.

4. **What counts besides salaries.** Salaries plus cap holds must equal the sum
   that Capsheets prints. The unlikely bonuses per player must add up to the
   printed sum, and the apron total must be at least salaries plus those
   bonuses. The script also stops on a trade exception that has expired.

`publishedTotal` is the active payroll plus dead money. Cap holds and two-way
contracts are not in it, which matches the engine's counting rules.

| Team | Name | Active ($) | Dead ($) | Total, 2026-27 ($) |
|---|---|---:|---:|---:|
| ATL | Atlanta Hawks | 193,315,570 | 5,158,080 | 198,473,650 |
| BKN | Brooklyn Nets | 164,794,850 | 0 | 164,794,850 |
| BOS | Boston Celtics | 198,722,406 | 0 | 198,722,406 |
| CHA | Charlotte Hornets | 161,691,873 | 9,040,237 | 170,732,110 |
| CHI | Chicago Bulls | 164,694,624 | 1,490,885 | 166,185,509 |
| CLE | Cleveland Cavaliers | 206,725,846 | 2,244,109 | 208,969,955 |
| DAL | Dallas Mavericks | 177,194,562 | 11,871,533 | 189,066,095 |
| DEN | Denver Nuggets | 206,079,594 | 3,116,088 | 209,195,682 |
| DET | Detroit Pistons | 190,682,317 | 3,815,861 | 194,498,178 |
| GSW | Golden State Warriors | 220,838,432 | 0 | 220,838,432 |
| HOU | Houston Rockets | 200,413,923 | 0 | 200,413,923 |
| IND | Indiana Pacers | 207,890,648 | 0 | 207,890,648 |
| LAC | LA Clippers | 191,039,930 | 2,382,688 | 193,422,618 |
| LAL | Los Angeles Lakers | 196,696,242 | 4,201,080 | 200,897,322 |
| MEM | Memphis Grizzlies | 120,551,052 | 40,703,492 | 161,254,544 |
| MIA | Miami Heat | 206,189,256 | 0 | 206,189,256 |
| MIL | Milwaukee Bucks | 145,192,370 | 42,568,420 | 187,760,790 |
| MIN | Minnesota Timberwolves | 213,345,684 | 2,055,000 | 215,400,684 |
| NOP | New Orleans Pelicans | 194,948,652 | 148,828 | 195,097,480 |
| NYK | New York Knicks | 220,861,653 | 15,000 | 220,876,653 |
| OKC | Oklahoma City Thunder | 217,542,892 | 105,629 | 217,648,521 |
| ORL | Orlando Magic | 212,297,090 | 8,000,000 | 220,297,090 |
| PHI | Philadelphia 76ers | 207,186,472 | 0 | 207,186,472 |
| PHX | Phoenix Suns | 187,112,939 | 23,197,050 | 210,309,989 |
| POR | Portland Trail Blazers | 193,345,771 | 268,032 | 193,613,803 |
| SAC | Sacramento Kings | 192,654,103 | 3,979,422 | 196,633,525 |
| SAS | San Antonio Spurs | 198,279,967 | 0 | 198,279,967 |
| TOR | Toronto Raptors | 201,188,889 | 0 | 201,188,889 |
| UTA | Utah Jazz | 182,690,981 | 886,741 | 183,577,722 |
| WAS | Washington Wizards | 194,462,525 | 0 | 194,462,525 |

### Where the two sources differ

2026-27 cap hits. Every other player on both lists matches to the dollar.

| Player | Capsheets (used) | Fanspo |
|---|---:|---:|
| LaMelo Ball, MIN | 41,240,250 | 40,770,520 |
| Aaron Wiggins, ATL | 8,831,776 | 9,028,038 |
| Derrick Jones Jr., DEN | 10,828,407 | 10,825,396 |
| Asa Newell, ATL | 3,399,880 | 3,399,480 |
| Darius Acuff Jr., SAC | 8,021,520 | 8,021,640 |
| Jarace Walker and Ben Sheppard, IND; Gradey Dick, LAC; Maxime Raynaud, SAC; Alijah Martin, TOR | $1 apart | |

2027-28 cap hits that differ by more than $1,000:

| Player | Capsheets (used) | Fanspo |
|---|---:|---:|
| Karl-Anthony Towns, NYK | 49,107,145 | 61,015,192 |
| Ausar Thompson, DET | 27,724,138 | 26,724,138 |
| LaMelo Ball, MIN | 44,052,010 | 43,582,280 |
| Aaron Wiggins, ATL | 7,990,655 | 8,168,226 |
| AJ Dybantsa, WAS | 15,537,720 | 15,485,760 |
| Corey Kispert, ATL | 13,050,000 | 13,025,000 |

Towns signed a four-year extension worth $220M, [reported by
nba.com](https://www.nba.com/news/knicks-extend-karl-anthony-towns) on
2026-12-24. With 8% raises its first year is $49,107,143, so the Capsheets
figure is the current one.

Players that only one source lists as active:

- Fanspo only, so not in the app: Drew Peterson (CHI, $1,750,018) and DeMar
  DeRozan (DEN, $2,449,421).
- Capsheets only, so in the app: Blake Wesley (IND, $1,590,716).
- Gary Trent Jr.: Fanspo still has him active in Milwaukee at $15,200,000.
  Capsheets has him as dead money there and on a $1,520,330 contract in
  Portland. The app follows Capsheets.

## League constants (`engine/constants.ts`)

2026-27 league-year figures, set on 2026-07-01.

| Constant | Value | Status |
|---|---|---|
| Salary cap | $164,961,000 | matches Capsheets, 2026-12-29 |
| Minimum team salary (floor) | $148,465,000 | matches Capsheets, 2026-12-29; 90% of the cap |
| Luxury tax line | $200,428,000 | matches Capsheets, 2026-12-29 |
| First apron | $209,015,000 | matches Capsheets, 2026-12-29 |
| Second apron | $221,686,000 | matches Capsheets, 2026-12-29 |
| Non-taxpayer MLE | $15,044,000 | matches Capsheets, 2026-12-29 |
| Taxpayer MLE | $6,064,000 | matches Capsheets, 2026-12-29 |
| Room MLE | $9,366,000 | matches Capsheets (BKN and CHI), 2026-12-29. This settles the open question from August, when Spotrac listed $9,369,000 |
| Bi-annual exception | $5,477,000 | matches Capsheets, 2026-12-29 |
| Trade cash limit | $8,495,000 | matches Capsheets, 2026-12-29 |
| Expanded TPE adder | $9,096,000 | from the build spec, not checked again |
| TPE buffer | $250,000 | 2023 CBA, Art. VII |
| Two-way salary | $678,882 | from the build spec, not checked again. Display only, never in a total |
| MIN_ROOKIE / MIN_TWO_YR / MIN_VET | $1,350,000 / $2,440,000 / $3,870,000 | **approximate and not used in any engine math** |

## Exceptions left

`exceptionsLeft` in each roster file is what Capsheets shows as unused on
2026-12-29. The engine first decides which exceptions a team's salary level
allows, then shows the amount that is left. An exception the source does not
list for a team shows as unavailable.

## What counts besides salaries

`capCharges` in each roster file comes from the same Capsheets pages:

- `capHolds`: the printed cap hold total.
- `tradeExceptions`: all unused trade exceptions added together, and
  `largestTradeException`: the biggest one.
- `apronOnly`: the printed apron total minus the printed salary total. The page
  names unlikely bonuses per player. They are `unlikelyBonus` on the player's
  row, and they move with him in a trade.

The aprons are compared with salaries plus `apronOnly`. A team has cap room only
if its salaries, cap holds, trade exceptions and unused mid-level and bi-annual
money together fit under the cap. On 2026-12-29 the salaries of Memphis and
Brooklyn are under the cap. Brooklyn has no cap holds and only the Room MLE, so
its room is real. Memphis has $10,171,000 of mid-level and bi-annual money and
$31,036,092 of trade exceptions, so it operates over the cap.

## Sacramento Kings draft picks

`/data/picks/SAC.json`, read on 2026-12-29. Capsheets and Fanspo agree:

- Sacramento owns its 2027, 2028, 2029, 2030, 2032 and 2033 firsts.
- San Antonio can swap its own 2031 first for Sacramento's. The swap comes from
  the July 2024 trade between Chicago, Sacramento and San Antonio.
- Incoming firsts (San Antonio's 2027 first if it lands 17 to 30, and
  Minnesota's 2031 first) are not modeled. The pick chips cover a team's own
  firsts only.

Two notes in the August version were wrong and are fixed: the 2027 pick with
top-16 protection is San Antonio's, not Sacramento's, and the 2031 swap did not
come from the De'Aaron Fox trade.

## Stats (`/data/stats/players-2025-26.json`)

Written by `etl/pull_stats.py` from stats.nba.com (league-wide, 2025-26 regular
season), pulled 2026-07-12 and **not changed in this refresh**. The app reads
the committed file and makes no calls to stats.nba.com. A player who changed
teams keeps the stat row of 2025-26; the app joins by player name. On
2026-12-29, 438 of the 523 listed players have a row.

## Known gaps (shown as unknown, never invented)

- **Salaries shown as "TBD".** The player is under contract, but the figure is
  not settled:
  - The source prices a maximum contract on a projected cap: Brandon Miller
    (CHA), Donovan Mitchell (CLE), Shai Gilgeous-Alexander (OKC) and Victor
    Wembanyama (SAS) for 2027-28 and 2028-29; Devin Booker (PHX) for 2028-29.
  - The sources disagree on 2027-28, so Fanspo's 2028-29 figure is not used:
    Kispert, Wiggins, Ausar Thompson, Ball, Towns and Dybantsa.
  - An option that only Fanspo lists, for 2027-28: Justin Edwards (PHI) and
    Justin Champagnie (WAS).
  - Dead money that only Capsheets lists, for 2028-29: Jonas Valančiūnas (DEN),
    Gary Trent Jr. and Vasilije Micić (MIL), John Konchar (MIN), Didi Louzada
    (POR).
- **2028-29 has one source** (Fanspo), so it has no printed total to check
  against.
- **No listed position**: Alpha Diallo (DEN) and Karim Lopez (MEM).
- **Trade freezes** (newly signed players, and players acquired by trade in the
  last two months) need dates that are not in the data. The rule ledger shows
  them as not checked.
- **Pick ledgers** exist for Sacramento only. The Stepien rule is shown as not
  checked for every other team.
- **Hard caps from earlier moves** are not loaded. The ledger says so.
- **Cash already sent or received this season** is not loaded, so the cash check
  covers one trade at a time. The ledger says so.
- **Trade exceptions** count against cap room, but the engine does not use one to
  complete a trade. A failed match says so when the largest one could cover an
  incoming player.
- **The rest of `apronOnly`**, beyond unlikely bonuses, is $260,173 to $1,091,658
  for eight teams. It stays with its team in a trade, because the source does not
  print it per player for every team.
