import { salaryFor } from "@/engine/capsheet";
import { CAP_LINES, LEAGUE_YEAR, type CapLineKey } from "@/engine/constants";
import type { TeamCapSheet } from "@/engine/types";
import { serializeTradeUrl } from "@/lib/tradeUrl";
import { findFixes } from "@/lib/ask/fixes";
import { resolvePlayer } from "@/lib/ask/players";
import { judge, toTradeState } from "@/lib/ask/trade";
import type { League } from "@/lib/ask/types";
import type { FigureSpec, Gold, GoldFigure, Question, TradeSideSpec } from "./types";

function sheet(league: League, team: string): TeamCapSheet {
  const s = league.capSheets[team];
  if (!s) throw new Error(`No team ${team}`);
  return s;
}

const distance = (league: League, team: string, line: CapLineKey): number =>
  sheet(league, team).distances.find((d) => d.key === line)!.distance;

function figure(spec: FigureSpec, league: League): GoldFigure[] {
  if ("anyOf" in spec) return spec.anyOf.flatMap((s) => figure(s, league));
  if ("payroll" in spec) return [{ value: sheet(league, spec.payroll).totalSalary }];
  if ("distance" in spec) {
    const room = distance(league, spec.distance, spec.line);
    return [{ value: Math.abs(room), side: room < 0 ? "over" : "under" }];
  }
  if ("deadMoneyTotal" in spec) return [{ value: sheet(league, spec.deadMoneyTotal).deadMoney }];
  if ("deadMoney" in spec) {
    const p = sheet(league, spec.team).players.find((x) => x.contractType === "dead" && x.name === spec.deadMoney);
    if (!p) throw new Error(`No dead money for ${spec.deadMoney} on ${spec.team}`);
    return [{ value: salaryFor(p, LEAGUE_YEAR) }];
  }
  if ("exception" in spec) {
    const e = sheet(league, spec.team).exceptions.find((x) => x.id === spec.exception);
    if (!e) throw new Error(`${spec.team} has no ${spec.exception}`);
    return [{ value: e.amount }];
  }
  if ("salary" in spec) {
    const m = resolvePlayer(spec.salary, undefined, league);
    if ("error" in m) throw new Error(m.error);
    const amount = m.player.salary[spec.year ?? LEAGUE_YEAR];
    if (amount === undefined) throw new Error(`No ${spec.year ?? LEAGUE_YEAR} salary for ${spec.salary}`);
    return [{ value: amount }];
  }
  return [{ value: CAP_LINES.find((l) => l.key === spec.line)!.amount }];
}

const request = (s: TradeSideSpec) => ({
  team: s.team,
  players: s.players,
  first_round_picks: s.picks ?? [],
  cash: s.cash ?? 0,
});

/** Expected values for one question, from the engine and the loaded data. No model is involved. */
export function goldFor(q: Question, league: League): Gold {
  const { trade, fixes, teamsOver, teamsUnder, figures } = q.expect;
  const gold: Gold = {};
  if (trade) {
    const state = toTradeState(request(trade[0]), request(trade[1]), league);
    if ("errors" in state) throw new Error(`${q.id}: ${state.errors.join(" ")}`);
    const verdict = judge(state, league);
    gold.trade = {
      url: serializeTradeUrl(state),
      legal: verdict.legal,
      failed: [...new Set(verdict.checks.filter((c) => c.status === "fail").map((c) => c.id))],
    };
    if (fixes) {
      if (verdict.legal) throw new Error(`${q.id}: asks for fixes, but the trade is legal`);
      gold.fixes = findFixes(state, league).fixes.map((f) => {
        const added = [...f.state.give.filter((id) => !state.give.includes(id)), ...f.state.get.filter((id) => !state.get.includes(id))];
        const dropped = [...state.give.filter((id) => !f.state.give.includes(id)), ...state.get.filter((id) => !f.state.get.includes(id))];
        const names = [...added, ...dropped].map(
          (id) => Object.values(league.capSheets).flatMap((s) => s.players).find((p) => p.playerId === id)!.name,
        );
        const before = [...state.picksA, ...state.picksB];
        const after = [...f.state.picksA, ...f.state.picksB];
        const moved = after.filter((y) => !before.includes(y));
        return [...names, ...(moved.length ? moved.map(String) : before.filter((y) => !after.includes(y)).map((y) => `keep ${y}`))];
      });
    }
  }
  if (teamsOver) gold.teams = Object.keys(league.capSheets).filter((t) => distance(league, t, teamsOver) < 0).sort();
  if (teamsUnder) gold.teams = Object.keys(league.capSheets).filter((t) => distance(league, t, teamsUnder) > 0).sort();
  if (figures) gold.figures = figures.map((f) => figure(f, league));
  return gold;
}
