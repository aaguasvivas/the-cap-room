import { salaryFor } from "@/engine/capsheet";
import { FIRST_APRON, LEAGUE_YEAR, SECOND_APRON } from "@/engine/constants";
import { usd } from "@/engine/format";
import { FIRST_FUTURE_DRAFT, STEPIEN_HORIZON_YEARS } from "@/engine/picks";
import { validateTrade } from "@/engine/tradeRules";
import type { Player, RuleCheck, TeamCode, Verdict } from "@/engine/types";
import { serializeTradeUrl, toProposal, type TradeUrlState } from "@/lib/tradeUrl";
import { resolvePlayer } from "./players";
import type { League, TradeCard, TradeCardSide } from "./types";

export interface SideRequest {
  team?: TeamCode;
  players: string[];
  first_round_picks: number[];
  cash: number;
}

export const LAST_DRAFT = FIRST_FUTURE_DRAFT + STEPIEN_HORIZON_YEARS - 1;
export const MAX_CASH = 50_000_000;

interface Side {
  team: TeamCode;
  ids: string[];
}

function resolveSide(side: SideRequest, label: string, league: League): Side | { errors: string[] } {
  const errors: string[] = [];
  const matches = side.players.flatMap((name) => {
    const m = resolvePlayer(name, side.team, league);
    if ("error" in m) {
      errors.push(m.error);
      return [];
    }
    return [m];
  });
  const teams = [...new Set(matches.map((m) => m.team))];
  if (teams.length > 1) errors.push(`${label} mixes players of ${teams.join(" and ")}. One side is one team. Trades of three or more teams are not covered.`);
  const team = side.team ?? teams[0];
  if (!team && !errors.length) errors.push(`${label} names no team and no player, so there is no team to check.`);
  for (const year of side.first_round_picks) {
    if (year < FIRST_FUTURE_DRAFT || year > LAST_DRAFT) {
      errors.push(`The ${year} first is not covered. Only a team's own first-round picks from ${FIRST_FUTURE_DRAFT} to ${LAST_DRAFT} are.`);
    }
  }
  if (errors.length || !team) return { errors };
  return { team, ids: [...new Set(matches.map((m) => m.player.playerId))] };
}

/** Names and teams from the model to the same state the trade machine keeps in its URL. */
export function toTradeState(a: SideRequest, b: SideRequest, league: League): TradeUrlState | { errors: string[] } {
  const sideA = resolveSide(a, "side_1", league);
  const sideB = resolveSide(b, "side_2", league);
  const errors = [sideA, sideB].flatMap((s) => ("errors" in s ? s.errors : []));
  if ("errors" in sideA || "errors" in sideB) return { errors };
  if (sideA.team === sideB.team) return { errors: [`Both sides are ${sideA.team}. A trade needs two teams.`] };
  return {
    a: sideA.team,
    b: sideB.team,
    give: sideA.ids,
    get: sideB.ids,
    cashA: a.cash,
    cashB: b.cash,
    picksA: [...new Set(a.first_round_picks)].sort(),
    picksB: [...new Set(b.first_round_picks)].sort(),
  };
}

export function judge(state: TradeUrlState, league: League): Verdict {
  return validateTrade(toProposal(state), { capSheets: league.capSheets, picks: league.picks });
}

/** The engine writes "not checked" in the headline when the data for a rule is not loaded. "Not in play" is a different thing. */
export const isNotChecked = (c: RuleCheck): boolean => /not checked/i.test(c.headline);

export function playersOf(ids: string[], team: TeamCode, league: League): Player[] {
  const players = league.capSheets[team]?.players ?? [];
  return ids.flatMap((id) => players.find((p) => p.playerId === id) ?? []);
}

function sideOf(team: TeamCode, ids: string[], picks: number[], cash: number, league: League) {
  const players = playersOf(ids, team, league);
  const out = players.filter((p) => p.contractType !== "two-way").reduce((sum, p) => sum + salaryFor(p, LEAGUE_YEAR), 0);
  const sends = [
    ...players.map((p) => `${p.name} (${usd(salaryFor(p, LEAGUE_YEAR))})`),
    ...picks.map((y) => `${y} first-round pick`),
    ...(cash > 0 ? [`${usd(cash)} in cash`] : []),
  ];
  const sheet = league.capSheets[team];
  return {
    team,
    sends,
    out,
    payroll: sheet?.totalSalary ?? 0,
    apronOnly: sheet?.capCharges?.apronOnly ?? 0,
    bonuses: players.reduce((sum, p) => sum + (p.unlikelyBonus ?? 0), 0),
  };
}

/** "$2,100,000 under" or "$2,100,000 over", so the model never subtracts. */
export const gap = (total: number, line: number): string =>
  total === line ? "exactly at the line" : `${usd(Math.abs(line - total))} ${total < line ? "under" : "over"}`;

const aprons = (total: number) => ({ first_apron: gap(total, FIRST_APRON), second_apron: gap(total, SECOND_APRON) });

export function tradeCard(state: TradeUrlState, verdict: Verdict, league: League): TradeCard {
  const side = (s: ReturnType<typeof sideOf>): TradeCardSide => ({ team: s.team, sends: s.sends });
  return {
    url: serializeTradeUrl(state),
    sides: [
      side(sideOf(state.a, state.give, state.picksA, state.cashA, league)),
      side(sideOf(state.b, state.get, state.picksB, state.cashB, league)),
    ],
    verdict,
  };
}

/** What the model reads: the verdict, both sides in dollars, and the rule lines sorted by what they mean. */
export function tradeReport(state: TradeUrlState, verdict: Verdict, league: League) {
  const a = sideOf(state.a, state.give, state.picksA, state.cashA, league);
  const b = sideOf(state.b, state.get, state.picksB, state.cashB, league);
  const side = (s: typeof a, incoming: typeof a) => ({
    team: `${s.team} (${league.teamNames[s.team]})`,
    sends: s.sends,
    salary_out: usd(s.out),
    salary_in: usd(incoming.out),
    payroll_before: usd(s.payroll),
    payroll_after: usd(s.payroll - s.out + incoming.out),
    // The aprons also count bonuses, which move with the players.
    after_the_trade: aprons(s.payroll - s.out + incoming.out + s.apronOnly - s.bonuses + incoming.bonuses),
  });
  const full = (c: RuleCheck) => ({ team: c.team, rule: c.id, headline: c.headline, detail: c.detail });
  const short = (c: RuleCheck) => `${c.team} ${c.headline}`.trim();
  // Both teams get the same long explanation, so the second line of a rule drops it.
  const once = (c: RuleCheck, i: number, all: RuleCheck[]) =>
    all.findIndex((x) => x.id === c.id) === i ? full(c) : { team: c.team, rule: c.id, headline: c.headline };
  const rest = verdict.checks.filter((c) => !isNotChecked(c));
  return {
    verdict: verdict.legal ? "legal" : "not legal",
    side_1: side(a, b),
    side_2: side(b, a),
    failed: rest.filter((c) => c.status === "fail").map(full),
    flagged: rest.filter((c) => c.status === "warning").map(full),
    not_checked: verdict.checks.filter(isNotChecked).map(once),
    passed: rest.filter((c) => c.status === "pass").map((c) => (c.id === "salary-matching" ? full(c) : short(c))),
    other_lines: rest.filter((c) => c.status === "n/a").map(short),
  };
}
