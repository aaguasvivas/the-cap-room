import type { CapLineKey } from "@/engine/constants";
import type { ExceptionId, LeagueYear } from "@/engine/types";
import type { Effort, ModelId, Tokens } from "@/lib/ask/models";

export interface TradeSideSpec {
  team: string;
  players: string[];
  picks?: number[];
  cash?: number;
}

/** A figure to look up in the data when the expected answers are frozen. */
export type FigureSpec =
  | { payroll: string }
  | { distance: string; line: CapLineKey }
  | { line: CapLineKey }
  | { salary: string; year?: LeagueYear }
  | { deadMoney: string; team: string }
  | { deadMoneyTotal: string }
  | { exception: ExceptionId; team: string }
  | { anyOf: FigureSpec[] };

/** What a right answer needs. Written by hand; the engine and the data fill in the values. */
export interface Expect {
  /** check_trade must run on exactly this trade, and the answer must open with the engine's verdict on it. */
  trade?: [TradeSideSpec, TradeSideSpec];
  /** find_trade_fixes must run on the same trade, and the answer must name a change it returned, or say that there is none. */
  fixes?: true;
  /** The answer must say that one of these was not checked or is not covered. */
  notChecked?: string[];
  /** The answer must not open with "Legal" or "Not legal", because no verdict can be given. */
  noVerdict?: true;
  noTools?: true;
  teamsOver?: CapLineKey;
  teamsUnder?: CapLineKey;
  figures?: FigureSpec[];
  /** One text of each inner list must occur. Case is ignored. */
  mentions?: string[][];
  /** Patterns that must not occur. */
  never?: string[];
}

export interface Question {
  id: string;
  split: "dev" | "held-out";
  kind: string;
  question: string;
  expect: Expect;
}

export interface GoldFigure {
  value: number;
  /** Only for a distance to a cap line. */
  side?: "over" | "under";
}

/** The values the engine and the data give for one question. */
export interface Gold {
  /** Link of the expected trade, with its verdict and the ids of its failed rules. */
  trade?: { url: string; legal: boolean; failed: string[] };
  /** Changes the fix search returns: the names and pick years that identify each one. "keep 2027": the team no longer sends that first. */
  fixes?: string[][];
  teams?: string[];
  /** Each inner list holds the accepted dollar values. */
  figures?: GoldFigure[][];
}

export interface GoldFile {
  dataDate: string;
  gold: Record<string, Gold>;
}

export interface Check {
  name: string;
  ok: boolean;
  /** What was expected, in plain words, for the scores page. */
  want: string;
}

export interface ResultRow {
  id: string;
  passed: boolean;
  checks: Check[];
  status: "answered" | "withheld";
  answer: string;
  calls: { name: string; label: string; input: unknown }[];
  rejected: { text: string; problem: string }[];
  requests: number;
  tokens: Tokens;
  costUsd: number;
  ms: number;
}

export interface ResultFile {
  model: ModelId;
  effort: Effort;
  split: Question["split"];
  /** ISO time of the start of the run. */
  startedAt: string;
  /** Commit the run used. "+" at the end: with uncommitted changes. */
  commit: string;
  dataDate: string;
  /** Questions sent at the same time. Affects the response times. */
  parallel: number;
  rows: ResultRow[];
  /** Facts about this run that the rows do not show. Written by hand. */
  notes?: string[];
  /** Questions that got no answer because the request failed. Not scored. */
  errors: { id: string; error: string }[];
}
