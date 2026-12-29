import { z } from "zod/v4";
import { statusLabel } from "@/engine/capsheet";
import {
  CAP_LINES,
  EXPANDED_TPE_AMOUNT,
  LEAGUE_YEAR,
  ROSTER_MAX_STANDARD,
  ROSTER_MAX_TWO_WAY,
  ROSTER_MIN_SEASON,
  TPE_BUFFER,
  TRADE_CASH_LIMIT,
  TWO_WAY_SALARY,
} from "@/engine/constants";
import { usd } from "@/engine/format";
import type { LeagueYear, Player, TeamCapSheet, Verdict } from "@/engine/types";
import { serializeTradeUrl, type TradeUrlState } from "@/lib/tradeUrl";
import { findFixes } from "./fixes";
import { lookUp, type Match } from "./players";
import { MAX_CASH, gap, isNotChecked, judge, toTradeState, tradeCard, tradeReport } from "./trade";
import type { League, ToolCall, ToolView } from "./types";

const TEAM_CODES = [
  "ATL", "BKN", "BOS", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW", "HOU", "IND", "LAC", "LAL", "MEM",
  "MIA", "MIL", "MIN", "NOP", "NYK", "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS",
] as const;
const YEARS: LeagueYear[] = ["2026-27", "2027-28", "2028-29"];

const Team = z.enum(TEAM_CODES);
/** The results repeat these names, so a name with a figure or a date in it would count as a fact. */
const Name = z.string().min(1).max(60).regex(/^[^\d$]+$/, "A name has no digits.");
const Side = z
  .object({
    team: Team.optional().describe("The team that sends this side. Always pass it when the question names it: the tool then checks that the players are really there. Leave it out only when the question names no team."),
    players: z.array(Name).max(8).default([]).describe("Names of the players this team sends."),
    first_round_picks: z.array(z.number().int()).max(7).default([]).describe("Draft years of this team's own first-round picks it sends, such as 2027."),
    cash: z.number().int().min(0).max(MAX_CASH).default(0).describe("Cash this team sends, in dollars."),
  })
  .strict();
const Trade = z.object({ side_1: Side, side_2: Side }).strict();

interface Outcome {
  /** Sent to the model as JSON. */
  result: Record<string, unknown>;
  label: string;
  view: ToolView;
}

interface Tool<S extends z.ZodType> {
  description: string;
  input: S;
  run: (input: z.output<S>, league: League) => Outcome;
}

const tool = <S extends z.ZodType>(t: Tool<S>): Tool<S> => t;

const salaries = (p: Player) =>
  Object.fromEntries(
    YEARS.map((y) => {
      const amount = p.salary[y];
      return [y, amount !== undefined ? usd(amount) : p.unpricedYears?.includes(y) ? "under contract, salary not known" : "no contract"];
    }),
  );

const player = (m: Match, league: League) => ({
  name: m.player.name,
  team: `${m.team} (${league.teamNames[m.team]})`,
  position: m.player.pos ?? "not listed",
  contract: m.player.contractType,
  salary: salaries(m.player),
  ...(m.player.options?.length ? { options: m.player.options.map((o) => `${o.year} ${o.type} option`) } : {}),
  ...(m.player.tradeRestrictions?.length ? { restrictions: m.player.tradeRestrictions } : {}),
  ...(m.player.unlikelyBonus ? { unlikely_bonus_this_season: `${usd(m.player.unlikelyBonus)}, counts toward the aprons only` } : {}),
});

/** The aprons count some money that payroll does not, so both totals are given. */
const totals = (sheet: TeamCapSheet) => ({
  payroll: usd(sheet.totalSalary),
  ...(sheet.capCharges?.apronOnly ? { counted_toward_the_aprons: usd(sheet.totalSalary + sheet.capCharges.apronOnly) } : {}),
  status: statusLabel(sheet.status),
});

const lines = (sheet: TeamCapSheet) =>
  Object.fromEntries(sheet.distances.map((d) => [d.label.toLowerCase().replace(/ /g, "_"), gap(0, d.distance)]));

const sends = (state: TradeUrlState, league: League): string => {
  const short = (ids: string[], picks: number[], cash: number, team: string) =>
    [
      ...ids.map((id) => league.capSheets[team]?.players.find((p) => p.playerId === id)?.name ?? id),
      ...(picks.length ? [`${team} ${picks.join(" and ")} first${picks.length > 1 ? "s" : ""}`] : []),
      ...(cash > 0 ? [usd(cash)] : []),
    ].join(", ") || "nothing";
  return `${short(state.give, state.picksA, state.cashA, state.a)} for ${short(state.get, state.picksB, state.cashB, state.b)}`;
};

const refused = (errors: string[], label: string): Outcome => ({
  result: { error: errors.join(" ") },
  label,
  view: { kind: "error", message: errors.join(" ") },
});

export const TOOLS = {
  check_trade: tool({
    description:
      "Runs the trade engine on a two-team trade and returns its verdict with every rule line. Use it for any question about whether a trade works or why it does not. Finds each player's current team from the name.",
    input: Trade,
    run: ({ side_1, side_2 }, league) => {
      const state = toTradeState(side_1, side_2, league);
      if ("errors" in state) return refused(state.errors, "Could not set up the trade");
      const verdict = judge(state, league);
      return {
        result: tradeReport(state, verdict, league),
        label: `Checked ${sends(state, league)}`,
        view: { kind: "trade", trade: tradeCard(state, verdict, league) },
      };
    },
  }),
  find_trade_fixes: tool({
    description:
      "For a trade the engine rejects: tries small changes (another pick year, one more player, one player fewer, no cash) and returns up to five that the engine passes. Use it when the question asks what would fix the trade or make it work. Takes the same input as check_trade.",
    input: Trade,
    run: ({ side_1, side_2 }, league) => {
      const state = toTradeState(side_1, side_2, league);
      if ("errors" in state) return refused(state.errors, "Could not set up the trade");
      const asked = judge(state, league);
      if (asked.legal) {
        return {
          result: { fixes: [], note: "The engine already passes this trade, so there is nothing to fix." },
          label: `Looked for fixes to ${sends(state, league)}`,
          view: { kind: "lookup" },
        };
      }
      const { fixes, tried } = findFixes(state, league);
      const open = (verdict: Verdict) => verdict.checks.filter(isNotChecked).map((c) => `${c.team} ${c.headline}`);
      const known = open(asked);
      return {
        result: {
          changes_tried: tried,
          fixes: fixes.map((f) => {
            const report = tradeReport(f.state, f.verdict, league);
            const more = open(f.verdict).filter((line) => !known.includes(line));
            return {
              change: f.change,
              verdict: report.verdict,
              flagged: report.flagged.map((c) => `${c.team} ${c.headline}`),
              ...(more.length ? { also_not_checked: more } : {}),
            };
          }),
          ...(fixes.length ? {} : { note: "None of the changes tried makes this trade legal. The search keeps the best-paid player on each side." }),
        },
        label: `Tried ${tried} changes to ${sends(state, league)}`,
        view: { kind: "fixes", tried, fixes: fixes.map((f) => ({ change: f.change, url: serializeTradeUrl(f.state) })) },
      };
    },
  }),
  find_players: tool({
    description: "Looks up players by name: current team, position, contract type and salary for each season. Returns every player a name fits.",
    input: z.object({ names: z.array(Name).min(1).max(8) }).strict(),
    run: ({ names }, league) => ({
      result: {
        players: names.map((name) => {
          const { active, dead, similar } = lookUp(name, league);
          return {
            asked_for: name,
            matches: active.slice(0, 10).map((m) => player(m, league)),
            ...(active.length > 1 ? { note: `The name fits ${active.length} players. Ask which one.` } : {}),
            ...(active.length === 0 ? { note: "On no roster in the loaded data." } : {}),
            ...(dead.length
              ? { dead_money: dead.map((m) => `${m.team} still carries ${usd(m.player.salary[LEAGUE_YEAR])} this season for ${m.player.name}, who no longer plays there`) }
              : {}),
            ...(similar.length ? { similar_names: similar.map((m) => `${m.player.name} (${m.team})`) } : {}),
          };
        }),
      },
      label: `Looked up ${names.join(", ")}`,
      view: { kind: "lookup" },
    }),
  }),
  get_team: tool({
    description:
      "One team's cap sheet: payroll, status, distance to each cap line, exceptions left, first-round picks if loaded, and every player with this season's salary.",
    input: z.object({ team: Team }).strict(),
    run: ({ team }, league) => {
      const sheet = league.capSheets[team];
      if (!sheet) return refused([`No cap sheet for ${team}.`], `Looked up ${team}`);
      const paid = [...sheet.players].sort((x, y) => y.salary[LEAGUE_YEAR] - x.salary[LEAGUE_YEAR]);
      const row = (p: Player) => `${p.name}, ${p.pos ?? "position not listed"}, ${usd(p.salary[LEAGUE_YEAR])}`;
      const ledger = league.picks[team];
      return {
        result: {
          team: `${team} (${league.teamNames[team]})`,
          season: LEAGUE_YEAR,
          ...totals(sheet),
          distance_to_lines: lines(sheet),
          dead_money: usd(sheet.deadMoney),
          ...(sheet.capCharges
            ? {
                cap_holds: usd(sheet.capCharges.capHolds),
                unused_trade_exceptions: `${usd(sheet.capCharges.tradeExceptions)} in all, the largest ${usd(sheet.capCharges.largestTradeException)}`,
                notes: [
                  "Payroll holds salaries and dead money. The total counted toward the aprons adds charges such as unlikely bonuses.",
                  "Cap holds and trade exceptions are in neither total. They use up cap room only.",
                ],
              }
            : {}),
          standard_players: sheet.standardCount,
          two_way_players: sheet.twoWayCount,
          exceptions: sheet.exceptions.map((e) => ({ name: e.name, available: e.available, amount: usd(e.amount), reason: e.reason })),
          first_round_picks: ledger
            ? ledger.firstRound.map((p) => `${p.year}: ${p.status}${p.counterparty ? ` (${p.counterparty})` : ""}`)
            : "not loaded for this team",
          roster: paid.filter((p) => p.contractType !== "dead" && p.contractType !== "two-way").map(row),
          two_way: paid.filter((p) => p.contractType === "two-way").map((p) => p.name),
          dead_money_for: paid.filter((p) => p.contractType === "dead").map((p) => `${p.name}, ${usd(p.salary[LEAGUE_YEAR])}`),
        },
        label: `Read the ${league.teamNames[team]} cap sheet`,
        view: { kind: "lookup" },
      };
    },
  }),
  list_teams: tool({
    description:
      "All 30 teams from the highest payroll to the lowest, with status and distance to each cap line, plus how many teams are over each line. Use it for questions that compare teams or ask which teams are over or under a line.",
    input: z.object({}).strict(),
    run: (_input, league) => {
      const sheets = Object.values(league.capSheets).sort((x, y) => y.totalSalary - x.totalSalary);
      return {
        result: {
          season: LEAGUE_YEAR,
          teams_over_each_line: Object.fromEntries(
            CAP_LINES.map((l) => {
              const over = sheets.filter((s) => s.distances.some((d) => d.key === l.key && d.distance < 0)).map((s) => s.team);
              return [`${l.label.toLowerCase()} (${usd(l.amount)})`, { count: over.length, teams: over }];
            }),
          ),
          teams: sheets.map((s) => ({
            team: `${s.team} (${league.teamNames[s.team]})`,
            ...totals(s),
            ...lines(s),
          })),
        },
        label: "Read all 30 payrolls",
        view: { kind: "lookup" },
      };
    },
  }),
  get_rules: tool({
    description: "The cap lines and trade limits for this season, what the engine checks, and what it does not cover.",
    input: z.object({}).strict(),
    run: () => ({
      result: {
        season: LEAGUE_YEAR,
        cap_lines: Object.fromEntries(CAP_LINES.map((l) => [l.label, usd(l.amount)])),
        trade_limits: {
          cash_a_team_may_send_or_receive_per_season: usd(TRADE_CASH_LIMIT),
          matching_below_the_first_apron: `the larger of two limits: 125% of outgoing salary plus ${usd(TPE_BUFFER)}, or the smaller of 200% plus ${usd(TPE_BUFFER)} and outgoing salary plus ${usd(EXPANDED_TPE_AMOUNT)}. Taking back more than 100% hard-caps the team at the first apron`,
          matching_above_the_first_apron: "no more salary back than the team sends",
          above_the_second_apron: "no combining of salaries and no cash sent",
          stepien_rule: "a team can't be without a first-round pick in two drafts in a row",
          standard_roster: `${ROSTER_MIN_SEASON} to ${ROSTER_MAX_STANDARD} players`,
          two_way_players: `at most ${ROSTER_MAX_TWO_WAY}, at ${usd(TWO_WAY_SALARY)} each, outside the payroll`,
        },
        not_covered: NOT_COVERED,
      },
      label: "Read the cap lines and rules",
      view: { kind: "lookup" },
    }),
  }),
} as const;

export const NOT_COVERED = [
  "trades of three or more teams",
  "second-round picks, and first-round picks that came from another team",
  "pick ownership for any team other than Sacramento",
  "using a trade exception a team already holds",
  "sign-and-trade deals, base-year compensation and the poison pill",
  "dates when a newly signed or newly traded player can be moved",
  "hard caps from earlier moves this season, and cash a team already sent or received",
  "future cap projections",
];

export type ToolName = keyof typeof TOOLS;

/** Runs one tool call from the model. Bad input comes back as an error the model can read and correct. */
export function runTool(name: string, input: unknown, league: League): { call: ToolCall; content: string; isError: boolean } {
  const found = Object.hasOwn(TOOLS, name) ? (TOOLS[name as ToolName] as unknown as Tool<z.ZodType>) : undefined;
  const parsed = found?.input.safeParse(input);
  const outcome: Outcome = !found
    ? refused([`There is no tool named ${name}.`], "Asked for a tool that does not exist")
    : !parsed?.success
      ? refused([`Invalid input. ${parsed ? z.prettifyError(parsed.error) : ""}`], "Sent an input the tool could not read")
      : found.run(parsed.data, league);
  return {
    call: { name, label: outcome.label, view: outcome.view },
    content: JSON.stringify({ data_as_of: league.dataDate, ...outcome.result }),
    isError: outcome.view.kind === "error",
  };
}

/** Zod 4 writes a default before its description. The published scores were measured with the description first. */
const descriptionFirst = (_key: string, value: unknown) => {
  if (!value || typeof value !== "object" || !("description" in value)) return value;
  const { description, ...rest } = value;
  return { description, ...rest };
};

export const TOOL_DEFINITIONS = Object.entries(TOOLS).map(([name, t]) => {
  const schema = z.toJSONSchema(t.input, { io: "input" });
  const { properties, required, additionalProperties }: typeof schema = JSON.parse(JSON.stringify(schema, descriptionFirst));
  return { name, description: t.description, input_schema: { type: "object" as const, properties, required, additionalProperties } };
});
