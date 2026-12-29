import { salaryFor } from "@/engine/capsheet";
import { LEAGUE_YEAR } from "@/engine/constants";
import { usd } from "@/engine/format";
import { FIRST_FUTURE_DRAFT, ownsPick } from "@/engine/picks";
import type { Player, Verdict } from "@/engine/types";
import type { TradeUrlState } from "@/lib/tradeUrl";
import { LAST_DRAFT, judge, playersOf } from "./trade";
import type { League } from "./types";

/**
 * Small changes that turn an illegal trade into one the engine passes.
 * This is a search, not advice: it tries every single change below, then pairs
 * of them if no single change works, and keeps only what `validateTrade` calls legal.
 */

type Kind = "move a pick" | "drop a pick" | "drop cash" | "add a player" | "remove a player";

interface Edit {
  kind: Kind;
  text: string;
  /** Orders edits of one kind, smallest change first: years moved, or salary. */
  size: number;
  /** What the edit changes. Two edits of the same thing never form a pair. */
  target: string;
  apply: (s: TradeUrlState) => TradeUrlState;
}

export interface Fix {
  change: string;
  state: TradeUrlState;
  verdict: Verdict;
}

const KIND_ORDER: Kind[] = ["move a pick", "add a player", "remove a player", "drop a pick", "drop cash"];
const PER_KIND = 2;
const MAX_FIXES = 5;

/** Two-way and no-trade players are left out: adding one brings a new problem. */
const canAdd = (p: Player): boolean =>
  p.contractType !== "dead" && p.contractType !== "two-way" && !p.tradeRestrictions?.length;

function editsFor(state: TradeUrlState, which: "a" | "b", league: League): Edit[] {
  const team = state[which];
  const idsKey = which === "a" ? "give" : "get";
  const picksKey = which === "a" ? "picksA" : "picksB";
  const cashKey = which === "a" ? "cashA" : "cashB";
  const pay = (p: Player) => salaryFor(p, LEAGUE_YEAR);
  const edits: Edit[] = [];

  const ledger = league.picks[team];
  for (const year of state[picksKey]) {
    edits.push({
      kind: "drop a pick",
      text: `${team} keeps its ${year} first`,
      size: 0,
      target: `${team}-${year}`,
      apply: (s) => ({ ...s, [picksKey]: s[picksKey].filter((y) => y !== year) }),
    });
    // Without a pick ledger nobody knows which other years the team still owns.
    if (!ledger) continue;
    for (let to = FIRST_FUTURE_DRAFT; to <= LAST_DRAFT; to++) {
      if (state[picksKey].includes(to) || !ownsPick(ledger, to)) continue;
      edits.push({
        kind: "move a pick",
        text: `${team} sends its ${to} first instead of its ${year} first`,
        size: Math.abs(to - year),
        target: `${team}-${year}`,
        apply: (s) => ({ ...s, [picksKey]: s[picksKey].map((y) => (y === year ? to : y)).sort() }),
      });
    }
  }

  if (state[cashKey] > 0) {
    edits.push({ kind: "drop cash", text: `${team} sends no cash`, size: 0, target: `${team}-cash`, apply: (s) => ({ ...s, [cashKey]: 0 }) });
  }

  const sent = playersOf(state[idsKey], team, league);
  for (const p of league.capSheets[team]?.players ?? []) {
    if (!canAdd(p) || state[idsKey].includes(p.playerId) || state[idsKey].length >= 8) continue;
    edits.push({
      kind: "add a player",
      text: `${team} adds ${p.name} (${usd(pay(p))})`,
      size: pay(p),
      target: p.playerId,
      apply: (s) => ({ ...s, [idsKey]: [...s[idsKey], p.playerId] }),
    });
  }
  // The best-paid player on each side is what the trade is about, so that one stays.
  const main = [...sent].sort((x, y) => pay(y) - pay(x))[0];
  for (const p of sent) {
    if (p === main) continue;
    edits.push({
      kind: "remove a player",
      text: `${team} keeps ${p.name} (${usd(pay(p))})`,
      size: pay(p),
      target: p.playerId,
      apply: (s) => ({ ...s, [idsKey]: s[idsKey].filter((id) => id !== p.playerId) }),
    });
  }
  return edits;
}

/** Legal, and not on the condition that a team first clears cap room. */
const works = (v: Verdict): boolean => v.legal && !v.checks.some((c) => c.id === "salary-matching" && c.status === "warning");

export function findFixes(state: TradeUrlState, league: League): { fixes: Fix[]; tried: number } {
  const edits = [...editsFor(state, "a", league), ...editsFor(state, "b", league)].sort((x, y) => x.size - y.size);
  let tried = 0;
  const attempt = (next: TradeUrlState, change: string): Fix | null => {
    tried += 1;
    const verdict = judge(next, league);
    return works(verdict) ? { change, state: next, verdict } : null;
  };

  const single = KIND_ORDER.flatMap((kind) =>
    edits
      .filter((e) => e.kind === kind)
      .flatMap((e) => attempt(e.apply(state), e.text) ?? [])
      .slice(0, PER_KIND),
  );
  if (single.length) return { fixes: single.slice(0, MAX_FIXES), tried };

  const pairs = edits
    .flatMap((x, i) =>
      edits
        .slice(i + 1)
        .filter((y) => y.target !== x.target)
        .map((y) => ({ x, y, size: x.size + y.size })),
    )
    .sort((p, q) => p.size - q.size);
  const fixes: Fix[] = [];
  const used = new Map<string, number>();
  for (const { x, y } of pairs) {
    // Five versions of one idea help nobody, so each half appears in two fixes at most.
    if ([x, y].some((e) => (used.get(e.target) ?? 0) >= PER_KIND)) continue;
    const next = y.apply(x.apply(state));
    const picks = [...next.picksA.map((year) => `a${year}`), ...next.picksB.map((year) => `b${year}`)];
    if (new Set(picks).size < picks.length) continue; // both edits landed on one pick
    const fix = attempt(next, `${x.text}, and ${y.text}`);
    if (fix) {
      fixes.push(fix);
      for (const e of [x, y]) used.set(e.target, (used.get(e.target) ?? 0) + 1);
    }
    if (fixes.length === MAX_FIXES) break;
  }
  return { fixes, tried };
}
