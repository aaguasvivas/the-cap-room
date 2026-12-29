import type { TeamCapSheet, TeamCode, TeamPicks, Verdict } from "@/engine/types";

/** Everything the tools read. Passed in, so tests and evals run without a server. */
export interface League {
  capSheets: Record<TeamCode, TeamCapSheet>;
  picks: Record<TeamCode, TeamPicks>;
  teamNames: Record<TeamCode, string>;
  dataDate: string;
}

export interface TradeCard {
  /** Opens this exact trade in the trade machine. */
  url: string;
  sides: [TradeCardSide, TradeCardSide];
  verdict: Verdict;
}

export interface TradeCardSide {
  team: TeamCode;
  sends: string[];
}

export interface FixCard {
  change: string;
  url: string;
}

/** What the page draws for one tool call. Built by code from the engine's result, never by the model. */
export type ToolView =
  | { kind: "trade"; trade: TradeCard }
  | { kind: "fixes"; fixes: FixCard[]; tried: number }
  | { kind: "lookup" }
  | { kind: "error"; message: string };

export interface ToolCall {
  name: string;
  /** Short plain description, e.g. "Checked Austin Reaves for Zach LaVine". */
  label: string;
  view: ToolView;
}

/** One line of the /api/ask response, as newline-delimited JSON. */
export type AskEvent =
  | { type: "tool"; call: ToolCall }
  | { type: "text"; text: string }
  /** Drop the text shown so far: more tool calls or a rewrite follow. */
  | { type: "reset" }
  | { type: "done"; status: "answered" | "withheld"; model: string; dataDate: string; ms: number }
  | { type: "failed"; reason: FailReason };

/** "stopped": Claude ended without an answer, such as a refusal or an answer that was too long. */
export type FailReason = "limit" | "busy" | "timeout" | "stopped" | "unavailable";

/** An answer saved from a real run, shown when Claude is not available. */
export interface Recording {
  question: string;
  recordedOn: string;
  events: AskEvent[];
}
