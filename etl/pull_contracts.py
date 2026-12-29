#!/usr/bin/env python3
"""
Build data/rosters/*.json for all 30 teams from two public sources.

Source of record for money: Capsheets.com (2026-27 and 2027-28 cap hits, dead
money, the printed team total, exceptions left, cap holds, trade exceptions,
unlikely bonuses and the apron total). Fanspo supplies what Capsheets
does not print: nba.com player ids, position, age, how the contract was signed,
no-trade clauses, two-way players and 2028-29 salaries. The two are never mixed
inside one season's column, and every 2026-27 row is compared across both; the
differences are printed for docs/sources.md.

    python3 etl/pull_contracts.py            # every team
    python3 etl/pull_contracts.py SAC LAL    # some teams

Pages are fetched one at a time with a pause and kept in etl/.cache/, so a
re-run costs the sites nothing. Delete that folder to pull fresh figures.

The run stops on anything it cannot reconcile: a table that does not add up to
its own printed totals, a row count that disagrees with the page header, or a
player it cannot identify. Nothing is estimated: a future salary the source
marks as an estimate (a max tied to a cap that is not set yet) is written as
"unpriced", never as a number.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import time
import unicodedata
from datetime import date
from functools import cache
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(__file__).resolve().parent / ".cache"
OUT = ROOT / "data" / "rosters"
PAUSE_SECONDS = 1.5
TWO_WAY_SALARY = 678_882  # league constant, display only; two-ways never count
CROSS_CHECK_TOLERANCE = 1_000  # rounding between the two sources

# code: (team name, Capsheets slug, Fanspo path)
TEAMS = {
    "ATL": ("Atlanta Hawks", "atlanta-hawks", "hawks/1"),
    "BOS": ("Boston Celtics", "boston-celtics", "celtics/2"),
    "BKN": ("Brooklyn Nets", "brooklyn-nets", "nets/3"),
    "CHA": ("Charlotte Hornets", "charlotte-hornets", "hornets/4"),
    "CHI": ("Chicago Bulls", "chicago-bulls", "bulls/5"),
    "CLE": ("Cleveland Cavaliers", "cleveland-cavaliers", "cavaliers/6"),
    "DAL": ("Dallas Mavericks", "dallas-mavericks", "mavericks/7"),
    "DEN": ("Denver Nuggets", "denver-nuggets", "nuggets/8"),
    "DET": ("Detroit Pistons", "detroit-pistons", "pistons/9"),
    "GSW": ("Golden State Warriors", "golden-state-warriors", "warriors/10"),
    "HOU": ("Houston Rockets", "houston-rockets", "rockets/11"),
    "IND": ("Indiana Pacers", "indiana-pacers", "pacers/12"),
    "LAC": ("LA Clippers", "los-angeles-clippers", "clippers/13"),
    "LAL": ("Los Angeles Lakers", "los-angeles-lakers", "lakers/14"),
    "MEM": ("Memphis Grizzlies", "memphis-grizzlies", "grizzlies/15"),
    "MIA": ("Miami Heat", "miami-heat", "heat/16"),
    "MIL": ("Milwaukee Bucks", "milwaukee-bucks", "bucks/17"),
    "MIN": ("Minnesota Timberwolves", "minnesota-timberwolves", "timberwolves/18"),
    "NOP": ("New Orleans Pelicans", "new-orleans-pelicans", "pelicans/19"),
    "NYK": ("New York Knicks", "new-york-knicks", "knicks/20"),
    "OKC": ("Oklahoma City Thunder", "oklahoma-city-thunder", "thunder/21"),
    "ORL": ("Orlando Magic", "orlando-magic", "magic/22"),
    "PHI": ("Philadelphia 76ers", "philadelphia-76ers", "sixers/23"),
    "PHX": ("Phoenix Suns", "phoenix-suns", "suns/24"),
    "POR": ("Portland Trail Blazers", "portland-trail-blazers", "blazers/25"),
    "SAC": ("Sacramento Kings", "sacramento-kings", "kings/26"),
    "SAS": ("San Antonio Spurs", "san-antonio-spurs", "spurs/27"),
    "TOR": ("Toronto Raptors", "toronto-raptors", "raptors/28"),
    "UTA": ("Utah Jazz", "utah-jazz", "jazz/29"),
    "WAS": ("Washington Wizards", "washington-wizards", "wizards/30"),
}

# Page headers that disagree with their own table. Checked by hand against
# Fanspo, which also lists 14 standard contracts for the Clippers.
KNOWN_HEADER_COUNTS = {("LAC", "2026-2027"): 14, ("DEN", "2027-2028"): 6}

# Capsheets spelling -> Fanspo spelling (after fold()).
ALIASES = {
    "onyeka okungwu": "onyeka okongwu",
    "cameron christie": "cam christie",
    "ryan kalbrenner": "ryan kalkbrenner",
    "goga bitzade": "goga bitadze",
    "branden carlsen": "branden carlson",
    "daeqwan plowden": "daeqwon plowden",
    "moe wagner": "moritz wagner",
    "nicolas claxton": "nic claxton",
    "herb jones": "herbert jones",
    "ron holland": "ronald holland",
}

# Cell colours from the Capsheets legend.
RED = {"rgb(255,0,0)", "rgb(238,0,0)"}  # non-guaranteed
ESTIMATE = {"rgb(255,255,0)"}
PLAYER_OPTION = {"rgb(169,208,142)", "rgb(168,208,141)", "rgb(182,215,168)", "rgb(147,196,125)"}
TEAM_OPTION = {"rgb(142,169,219)", "rgb(142,170,219)"}
PLAIN = {"", "#ffffff", "rgb(255,255,255)", "rgb(243,243,243)", "rgb(238,238,238)", "rgb(246,178,107)"}

EXCEPTIONS = [
    (re.compile(r"^Non-?taxpayer Mid-Level$", re.I), "nt-mle"),
    (re.compile(r"^Taxpayer Mid-Level$", re.I), "tp-mle"),
    (re.compile(r"^Room Mid-Level$", re.I), "room-mle"),
    (re.compile(r"^Bi-Annual$", re.I), "bae"),
]


APRON_TOTAL = "Apron Total (Salaries + Unlikely Incentives)"
TAX_LINE = re.compile(r"Luxury Tax|Tax Variance$|Set Off$")


class Mismatch(RuntimeError):
    """The page does not agree with itself or with what we know."""


def fold(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    words = re.sub(r"[^a-z ]", "", plain.replace("-", " ")).split()
    key = " ".join(w for w in words if w not in ("jr", "sr", "ii", "iii", "iv"))
    return ALIASES.get(key, key)


# ---------------------------------------------------------------------------
# Fetch
# ---------------------------------------------------------------------------


def page(name: str, url: str) -> str:
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        # curl, with its own user agent: both hosts serve it, and it says what it is.
        done = subprocess.run(["curl", "-sSf", "-m", "40", "-o", str(path), url], capture_output=True, text=True)
        if done.returncode:
            path.unlink(missing_ok=True)
            raise RuntimeError(f"{url}: {done.stderr.strip()}")
        print(f"  fetched {url}")
        time.sleep(PAUSE_SECONDS)
    return path.read_text(encoding="utf8", errors="replace")


# ---------------------------------------------------------------------------
# Capsheets: HTML tables
# ---------------------------------------------------------------------------


class Tables(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tables: list[list[list[dict]]] = []
        self._cell: dict | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.tables.append([])
        elif tag == "tr" and self.tables:
            self.tables[-1].append([])
        elif tag == "td" and self.tables and self.tables[-1]:
            style = dict(attrs).get("style") or ""
            bg = re.findall(r"background-color:\s*([^;]+)", style)
            fg = re.findall(r"(?<![-\w])color:\s*([^;]+)", style)
            self._cell = {"text": "", "bg": bg[-1].strip() if bg else "", "fg": fg[-1].strip() if fg else ""}

    def handle_data(self, data):
        if self._cell is not None:
            self._cell["text"] += data

    def handle_endtag(self, tag):
        if tag == "td" and self._cell is not None:
            self._cell["text"] = " ".join(self._cell["text"].split())
            self.tables[-1][-1].append(self._cell)
            self._cell = None


def dollars(text: str) -> int:
    digits = re.sub(r"\D", "", text)
    return int(digits) if digits else 0  # the sheets print "$ -" for zero


def capsheet(code: str, season: str) -> dict:
    slug = TEAMS[code][1]
    parser = Tables()
    parser.feed(page(f"capsheets-{code}-{season}.html", f"https://www.capsheets.com/{slug}-cap-sheet-{season}-season/"))

    sheet = next(t for t in parser.tables if t and t[0] and t[0][-1]["text"] == "Salary")
    header = re.search(r"\((\d+)/15 \+ (\d+)/3\)", sheet[0][0]["text"])
    rows: dict[str, list[dict]] = {"roster": [], "dead": []}
    printed: dict[str, int] = {}
    beyond: list[tuple[str, int]] = []  # everything the sheet prints below the salary total
    section = "roster"
    for cells in sheet[1:]:
        texts = [c["text"] for c in cells]
        label = next((t for t in reversed(texts[:-1]) if t), "")
        if not label or not texts[-1]:
            continue
        if label == "Total Payroll":
            printed["payroll"], section = dollars(texts[-1]), "dead"
        elif label == "Dead Money":
            printed["dead"] = dollars(texts[-1])
        elif label == "Total Salaries":
            printed["total"], section = dollars(texts[-1]), "beyond"
        elif section == "beyond":
            beyond.append((label, dollars(texts[-1])))
        else:
            rows[section].append({"name": label, "amount": dollars(texts[-1]), "bg": cells[-1]["bg"], "red": cells[-1]["fg"] in RED})

    # Memphis has the end of this list in the next table.
    for table in parser.tables[parser.tables.index(sheet) + 1 :]:
        beyond += [(cells[0]["text"], dollars(cells[1]["text"])) for cells in table if len(cells) == 2]

    # The page must agree with itself before a single figure is used.
    where = f"{code} {season}"
    roster_sum = sum(r["amount"] for r in rows["roster"])
    dead_sum = sum(r["amount"] for r in rows["dead"])
    if roster_sum != printed["payroll"]:
        raise Mismatch(f"{where}: rows add up to {roster_sum:,}, page prints {printed['payroll']:,}")
    if dead_sum != printed.get("dead", 0):
        raise Mismatch(f"{where}: dead money adds up to {dead_sum:,}, page prints {printed.get('dead', 0):,}")
    if roster_sum + dead_sum != printed["total"]:
        raise Mismatch(f"{where}: total {roster_sum + dead_sum:,}, page prints {printed['total']:,}")
    expected = KNOWN_HEADER_COUNTS.get((code, season), int(header[1]))
    if len(rows["roster"]) != expected:
        raise Mismatch(f"{where}: {len(rows['roster'])} contracts, header says {expected}")

    exceptions: dict[str, int] = {}
    trade_exceptions = []
    for table in parser.tables:
        for cells in table:
            if len(cells) == 3:
                if cells[1]["text"].startswith("TPE"):
                    month, day, year = map(int, cells[0]["text"].split("/"))
                    if date(2000 + year, month, day) < date.fromisoformat(as_of()):
                        raise Mismatch(f"{where}: {cells[1]['text']} expired on {cells[0]['text']}")
                    trade_exceptions.append(dollars(cells[2]["text"]))
                for pattern, key in EXCEPTIONS:
                    if pattern.match(cells[1]["text"]):
                        exceptions[key] = dollars(cells[2]["text"])
    return {
        **rows,
        "total": printed["total"],
        "exceptions": exceptions,
        "tradeExceptions": trade_exceptions,
        "beyond": beyond,
    }


def beyond_salaries(sheet: dict, where: str) -> dict:
    """Cap holds, unlikely bonuses per player and the apron total, checked against the printed sums."""
    lines, total = sheet["beyond"], sheet["total"]
    named = dict(lines)
    for needed in ("Unlikely Bonuses", APRON_TOTAL, "Cap Holds", "Total Salaries + Cap Holds"):
        if needed not in named:
            raise Mismatch(f"{where}: no {needed!r} line")
    if total + named["Cap Holds"] != named["Total Salaries + Cap Holds"]:
        raise Mismatch(f"{where}: cap holds do not add up to the printed total")
    # The bonus rows sit between the luxury tax lines and their own sum.
    labels = [label for label, _ in lines]
    end = labels.index("Unlikely Bonuses")
    start = max(i for i, label in enumerate(labels[:end]) if TAX_LINE.search(label)) + 1
    bonuses: dict[str, int] = {}
    for label, amount in lines[start:end]:
        bonuses[fold(label)] = bonuses.get(fold(label), 0) + amount
    if sum(bonuses.values()) != named["Unlikely Bonuses"]:
        raise Mismatch(f"{where}: bonuses add up to {sum(bonuses.values()):,}, page prints {named['Unlikely Bonuses']:,}")
    apron_only = named[APRON_TOTAL] - total
    if apron_only < named["Unlikely Bonuses"]:
        raise Mismatch(f"{where}: the apron total is less than salaries plus unlikely bonuses")
    return {"capHolds": named["Cap Holds"], "bonuses": bonuses, "apronOnly": apron_only}


# ---------------------------------------------------------------------------
# Fanspo: the JSON records embedded in the page
# ---------------------------------------------------------------------------

DECODER = json.JSONDecoder()


@cache
def fanspo(code: str) -> dict:
    html = page(f"fanspo-{code}.html", f"https://fanspo.com/nba/cap-sheets/{TEAMS[code][2]}")

    def records(kind: str) -> list[dict]:
        return [DECODER.raw_decode(html, m.start())[0] for m in re.finditer(r'\{"__typename":"' + kind + '"', html)]

    names = {r["id"]: r["fullName"] for r in records("nba_Player") if r.get("fullName")}
    payroll = [{**r, "name": names.get(r["playerId"], r["name"])} for r in records("nba_TeamPayrollPlayer")]
    contracts: dict[tuple[str, str], dict] = {}
    for c in records("nba_TradeMachineContract"):
        contracts.setdefault((c["playerId"], c["contractType"]), c)
    if not payroll or not contracts:
        raise Mismatch(f"{code}: no payroll records in the Fanspo page")
    return {"payroll": payroll, "contracts": contracts}


def year_of(contract: dict | None, ends: int) -> dict | None:
    """The contract's season ending in `ends`, unless it is only a qualifying offer."""
    for y in (contract or {}).get("years", []):
        if y["toYear"] == ends and not y["qualifyingOffer"]:
            return y
    return None


# ---------------------------------------------------------------------------
# Join
# ---------------------------------------------------------------------------


def option_for(row: dict, where: str) -> str | None:
    if row["bg"] in PLAYER_OPTION:
        return "player"
    if row["bg"] in TEAM_OPTION:
        return "team"
    if row["bg"] not in PLAIN:
        raise Mismatch(f"{where}: unknown cell colour {row['bg']} on {row['name']}")
    return None


def third_year(player: dict, fp: dict, player_id: str, kinds: tuple[str, ...], notes: list[str], code: str) -> None:
    """Add 2028-29 from Fanspo, but only where its 2027-28 agrees with Capsheets."""
    contracts = [c for k in kinds if (c := fp["contracts"].get((player_id, k)))]
    second = next((y for c in contracts if (y := year_of(c, 2028))), None)
    third = next((y for c in contracts if (y := year_of(c, 2029))), None)
    ours = player["salary"].get("2027-28")
    if ours is None:
        if third and "unpricedYears" in player:
            player["unpricedYears"].append("2028-29")
        return
    if not second or abs(second["capHit"] - ours) > CROSS_CHECK_TOLERANCE:
        theirs = f"${second['capHit']:,}" if second else "nothing"
        player["unpricedYears"] = ["2028-29"]
        notes.append(f"{code}: {player['name']} 2027-28 is ${ours:,} on Capsheets, {theirs} on Fanspo; 2028-29 left unpriced")
        return
    source = next((c for c in contracts if year_of(c, 2029)), None)
    if third and any("projected cap" in n for n in source["notes"]):
        player["unpricedYears"] = ["2028-29"]
        notes.append(f"{code}: {player['name']} 2028-29 is priced on a projected cap (${third['capHit']:,}), left unpriced")
    elif third and third["capHit"]:
        player["salary"]["2028-29"] = third["capHit"]
        if third["playerOption"] or third["teamOption"]:
            player.setdefault("options", []).append({"year": "2028-29", "type": "player" if third["playerOption"] else "team"})


def build(code: str, people: dict[str, dict], notes: list[str]) -> dict:
    now, nxt, fp = capsheet(code, "2026-2027"), capsheet(code, "2027-2028"), fanspo(code)
    extra = beyond_salaries(now, code)

    def person(name: str) -> dict:
        found = people.get(fold(name))
        if not found:
            raise Mismatch(f"{code}: cannot identify {name!r}")
        return found

    next_roster = {fold(r["name"]): r for r in nxt["roster"]}
    next_dead = {fold(r["name"]): r for r in nxt["dead"]}
    here = {fold(p["name"]): p for p in fp["payroll"] if p["payrollType"] in ("activeRoster", "restOfSeason")}
    players = []

    for row in now["roster"]:
        key, who = fold(row["name"]), person(row["name"])
        other = here.pop(key, None)
        if not other:
            notes.append(f"{code}: {who['name']} (${row['amount']:,}) is on Capsheets only")
        elif other["capHit"] != row["amount"]:
            notes.append(f"{code}: {who['name']} ${row['amount']:,} on Capsheets, ${other['capHit']:,} on Fanspo")
        contract = fp["contracts"].get((who["playerId"], "current")) if other else None
        signed = (contract or {}).get("signedUsing")
        player = {
            "playerId": who["playerId"],
            "name": who["name"],
            "pos": who["pos"],
            "age": who["age"],
            "salary": {"2026-27": row["amount"]},
            "contractType": {"rookieScaleException": "rookie-scale", "minimum": "min"}.get(signed, "standard"),
        }
        later = next_roster.pop(key, None)
        if later and (later["bg"] in ESTIMATE or later["amount"] in MAX_AT_PROJECTED_CAP):
            player["unpricedYears"] = ["2027-28"]
            notes.append(f"{code}: {who['name']} 2027-28 is a max priced on a projected cap (${later['amount']:,}), left unpriced")
        elif later:
            player["salary"]["2027-28"] = later["amount"]
            if option := option_for(later, code):
                player["options"] = [{"year": "2027-28", "type": option}]
        elif (open_year := year_of(contract, 2028)) and not any("declined" in n for n in contract["notes"]):
            # Capsheets treats him as a free agent, Fanspo as an undecided option.
            player["unpricedYears"] = ["2027-28"]
            notes.append(f"{code}: {who['name']} 2027-28 is an open option on Fanspo (${open_year['capHit']:,}), not on Capsheets; left unpriced")
        third_year(player, fp, who["playerId"], ("upcoming", "current"), notes, code)
        this_year = year_of(contract, 2027)
        waived = any("Waived Implicit No-Trade" in n for n in (contract or {}).get("notes", []))
        if this_year and this_year["noTradeClause"] and not waived:
            player["tradeRestrictions"] = ["no-trade"]
        if bonus := extra["bonuses"].pop(key, 0):
            player["unlikelyBonus"] = bonus
        player["guaranteed"] = not row["red"]
        players.append(player)

    for row in now["dead"]:
        key, who = fold(row["name"]), person(row["name"])
        player = {
            "playerId": f"{who['playerId']}-dead",
            "name": who["name"],
            "pos": who["pos"],
            "age": who["age"],
            "salary": {"2026-27": row["amount"]},
            "contractType": "dead",
        }
        if later := next_dead.pop(key, None):
            player["salary"]["2027-28"] = later["amount"]
        third_year(player, fp, who["playerId"], ("dead",), notes, code)
        player["guaranteed"] = True
        players.append(player)

    for p in fp["payroll"]:
        if p["payrollType"] == "twoWay":
            who = person(p["name"])
            players.append({
                "playerId": who["playerId"],
                "name": who["name"],
                "pos": who["pos"],
                "age": who["age"],
                "salary": {"2026-27": TWO_WAY_SALARY},
                "contractType": "two-way",
                "guaranteed": False,
            })

    for p in here.values():
        notes.append(f"{code}: {p['name']} (${p['capHit']:,}) is an active contract on Fanspo only")
    for r in next_roster.values():
        if not re.match(r"2027 Pick", r["name"]):
            notes.append(f"{code}: {r['name']} (${r['amount']:,}) is on the 2027-28 sheet only, not seeded")
    if extra["bonuses"]:
        raise Mismatch(f"{code}: unlikely bonuses for players not on the roster: {list(extra['bonuses'])}")
    if next_dead:
        raise Mismatch(f"{code}: 2027-28 dead money with no 2026-27 row: {list(next_dead)}")

    for player in players:
        if not player["pos"]:
            del player["pos"]
            notes.append(f"{code}: {player['name']} has no listed position")

    return {
        "team": code,
        "teamName": TEAMS[code][0],
        "asOf": as_of(),
        "source": "docs/sources.md#rosters",
        "publishedTotal": {"2026-27": now["total"]},
        "exceptionsLeft": now["exceptions"],
        "capCharges": {
            "capHolds": extra["capHolds"],
            "tradeExceptions": sum(now["tradeExceptions"]),
            "largestTradeException": max(now["tradeExceptions"], default=0),
            "apronOnly": extra["apronOnly"],
        },
        "players": players,
    }


# 25%, 30% and 35% of the $176M that Capsheets projects for 2027-28. A salary
# that lands exactly there is a max contract, not a settled figure.
MAX_AT_PROJECTED_CAP = {44_000_000, 52_800_000, 61_600_000}


def as_of() -> str:
    """The day the pages were fetched, not the day the script was re-run."""
    return date.fromtimestamp(min(p.stat().st_mtime for p in CACHE.glob("*.html"))).isoformat()


def directory() -> dict[str, dict]:
    """Every player Fanspo lists, by folded name. Players change teams, so look league-wide."""
    people: dict[str, dict] = {}
    for code in TEAMS:
        for p in fanspo(code)["payroll"]:
            if p["payrollType"] == "capHold":
                continue
            contract = fanspo(code)["contracts"].get((p["playerId"], "current"))
            age = p["age"] or (year_of(contract, 2027) or {}).get("age")
            entry = {"playerId": p["playerId"], "name": p["name"], "pos": (p["position"] or "").split(",")[0].strip(), "age": int(age)}
            known = people.setdefault(fold(p["name"]), entry)
            if known["playerId"] != entry["playerId"]:
                raise Mismatch(f"two players share the name {p['name']}")
    return people


def main() -> None:
    codes = [c.upper() for c in sys.argv[1:]] or list(TEAMS)
    people, notes = directory(), []
    for code in codes:
        roster = build(code, people, notes)
        (OUT / f"{code}.json").write_text(json.dumps(roster, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
        print(f"{code}  ${roster['publishedTotal']['2026-27']:>11,}  {len(roster['players'])} rows")
    print(f"\n{len(codes)} teams written, as of {as_of()}. Differences and gaps for docs/sources.md:")
    for n in notes:
        print(f"  {n}")


if __name__ == "__main__":
    main()
