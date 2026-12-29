import {
  BI_ANNUAL_EXC,
  CAP_LINES,
  FIRST_APRON,
  LEAGUE_YEAR,
  LUXURY_TAX,
  MIN_TEAM_SALARY,
  NON_TAXPAYER_MLE,
  ROOM_MLE,
  SALARY_CAP,
  SECOND_APRON,
  TAXPAYER_MLE,
} from "./constants";
import { usd } from "./format";
import type {
  ApronStatus,
  CapCharges,
  ExceptionInfo,
  ExceptionsLeft,
  LeagueYear,
  Player,
  TeamCapSheet,
  TeamCode,
} from "./types";

/** Two-way salaries do not count against team salary. Dead money does. */
export function countsTowardCap(p: Player): boolean {
  return p.contractType !== "two-way";
}

/** Standard roster spots: everything except dead money and two-ways. */
export function isStandardRosterSpot(p: Player): boolean {
  return p.contractType !== "dead" && p.contractType !== "two-way";
}

export function salaryFor(p: Player, year: LeagueYear): number {
  return p.salary[year] ?? 0;
}

/**
 * Classify a team total against the lines. Strict-greater semantics:
 * a team exactly AT a line has not crossed it. Exactly $209,015,000 is a
 * taxpayer; $209,015,001 is a first-apron team.
 */
export function classifyTotal(total: number): ApronStatus {
  if (total > SECOND_APRON) return "second-apron";
  if (total > FIRST_APRON) return "first-apron";
  if (total > LUXURY_TAX) return "taxpayer";
  if (total > SALARY_CAP) return "over-cap";
  return "under-cap";
}

export function statusLabel(status: ApronStatus): string {
  switch (status) {
    case "under-cap":
      return "Under the cap";
    case "over-cap":
      return "Over the cap, under the tax";
    case "taxpayer":
      return "Taxpayer";
    case "first-apron":
      return "Above the first apron";
    case "second-apron":
      return "Above the second apron";
  }
}

/** What the salary level alone allows, before anything the team has already used. */
function exceptionsByLevel(status: ApronStatus): ExceptionInfo[] {
  const roomTeam = status === "under-cap";
  const belowApron1 = status === "under-cap" || status === "over-cap" || status === "taxpayer";
  const belowApron2 = status !== "second-apron";

  return [
    {
      id: "room-mle",
      name: "Room MLE",
      amount: ROOM_MLE,
      available: roomTeam,
      reason: roomTeam
        ? "Available: team is operating under the cap (room teams get the Room MLE instead of the NT-MLE/BAE)."
        : "Unavailable: only teams that use cap room get the Room MLE.",
    },
    {
      id: "nt-mle",
      name: "Non-Taxpayer MLE",
      amount: NON_TAXPAYER_MLE,
      available: !roomTeam && belowApron1,
      reason: !roomTeam && belowApron1
        ? "Available by salary level while team salary stays at or below the first apron."
        : roomTeam
          ? "Unavailable: room teams renounce the NT-MLE when they use cap space."
          : `Unavailable: team salary is above the first apron (${usd(FIRST_APRON)}).`,
      hardCapNote: `Using the NT-MLE hard-caps the team at the first apron (${usd(FIRST_APRON)}) for the rest of ${LEAGUE_YEAR}.`,
    },
    {
      id: "bae",
      name: "Bi-Annual Exception",
      amount: BI_ANNUAL_EXC,
      available: !roomTeam && belowApron1,
      reason: !roomTeam && belowApron1
        ? "Available by salary level while team salary stays at or below the first apron."
        : roomTeam
          ? "Unavailable: room teams renounce the BAE when they use cap space."
          : `Unavailable: team salary is above the first apron (${usd(FIRST_APRON)}).`,
      hardCapNote: `Using the BAE hard-caps the team at the first apron (${usd(FIRST_APRON)}) for the rest of ${LEAGUE_YEAR}.`,
    },
    {
      id: "tp-mle",
      name: "Taxpayer MLE",
      amount: TAXPAYER_MLE,
      available: !roomTeam && !belowApron1 && belowApron2,
      reason: !roomTeam && !belowApron1 && belowApron2
        ? "Available: team is above the first apron but at or below the second."
        : belowApron1
          ? "Not needed: a team at or below the first apron uses the larger NT-MLE instead."
          : `Unavailable: team salary is above the second apron (${usd(SECOND_APRON)}); minimum contracts only.`,
      hardCapNote: `Using the Taxpayer MLE hard-caps the team at the second apron (${usd(SECOND_APRON)}) for the rest of ${LEAGUE_YEAR}.`,
    },
  ];
}

/**
 * Salary level says what a team may have; the season says what it has left.
 * Where the seed carries the amounts left, they win: a team that used cap room
 * in July keeps the Room MLE after it goes over the cap, for example.
 */
function buildExceptions(status: ApronStatus, left?: ExceptionsLeft): ExceptionInfo[] {
  const byLevel = exceptionsByLevel(status);
  if (!left) return byLevel;
  return byLevel.map((ex) => {
    const remaining = left[ex.id];
    if (remaining === undefined) {
      return ex.available
        ? { ...ex, available: false, reason: "Unavailable: the source lists none for this team (used last season, or given up for cap room)." }
        : ex;
    }
    if (remaining === 0) return { ...ex, available: false, reason: "Used: none of it is left this season." };
    return {
      ...ex,
      amount: remaining,
      available: true,
      reason: remaining === ex.amount ? "Available: none of it has been used." : `Available: what is left of ${usd(ex.amount)}.`,
    };
  });
}

const MULTI_YEARS: LeagueYear[] = ["2026-27", "2027-28", "2028-29"];

export function computeCapSheet(
  team: TeamCode,
  players: Player[],
  leagueYear: LeagueYear = LEAGUE_YEAR,
  exceptionsLeft?: ExceptionsLeft,
  capCharges?: CapCharges,
): TeamCapSheet {
  const counted = players.filter(countsTowardCap);
  const totalSalary = counted.reduce((sum, p) => sum + salaryFor(p, leagueYear), 0);
  const deadMoney = players
    .filter((p) => p.contractType === "dead")
    .reduce((sum, p) => sum + salaryFor(p, leagueYear), 0);
  const standardCount = players.filter(isStandardRosterSpot).length;
  const twoWayCount = players.filter((p) => p.contractType === "two-way").length;
  const apronOnly = capCharges?.apronOnly ?? 0;
  const apronTotal = totalSalary + apronOnly;
  const status = classifyTotal(apronTotal > FIRST_APRON ? apronTotal : totalSalary);

  return {
    team,
    leagueYear,
    players,
    totalSalary,
    standardCount,
    twoWayCount,
    deadMoney,
    status,
    belowFloor: totalSalary < MIN_TEAM_SALARY,
    distances: CAP_LINES.map((line) => ({
      key: line.key,
      label: line.label,
      amount: line.amount,
      distance: line.amount - (line.key === "apron1" || line.key === "apron2" ? apronTotal : totalSalary),
    })),
    exceptions: buildExceptions(status, exceptionsLeft),
    ...(capCharges ? { capCharges } : {}),
    multiYear: MULTI_YEARS.map((year) => ({
      year,
      committed: counted.reduce((sum, p) => sum + salaryFor(p, year), 0),
      countedPlayers: counted.filter((p) => salaryFor(p, year) > 0).length,
      unpriced: counted.filter((p) => p.unpricedYears?.includes(year)).map((p) => p.name),
    })),
  };
}
