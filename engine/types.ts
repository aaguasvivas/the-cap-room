/**
 * Core domain types. This module (and everything in /engine) is pure
 * TypeScript: no React, no Next.js, no I/O. The engine can be read and
 * audited on its own.
 */

export type LeagueYear = "2026-27" | "2027-28" | "2028-29";
export type TeamCode = string;
export type Position = "PG" | "SG" | "SF" | "PF" | "C";

export type ContractType = "standard" | "two-way" | "rookie-scale" | "min" | "dead";

export type TradeRestriction = "no-trade" | "recently-signed" | "cannot-aggregate";

export interface ContractOption {
  year: string;
  type: "player" | "team" | "ETO";
}

export interface Player {
  /** nba.com person id; dead-money rows add "-dead" so one player can hold both. */
  playerId: string;
  name: string;
  /** Missing when the source lists none. */
  pos?: Position;
  age: number;
  /** Cap hit per league year. Missing year = no money owed, unless the year is in `unpricedYears`. */
  salary: { "2026-27": number; "2027-28"?: number; "2028-29"?: number };
  /**
   * Years under contract whose salary is not settled: a max tied to a future
   * cap, or two sources that disagree. Shown as TBD, never as a guess.
   */
  unpricedYears?: LeagueYear[];
  contractType: ContractType;
  options?: ContractOption[];
  tradeRestrictions?: TradeRestriction[];
  /** For "recently-signed": the date the player becomes trade-eligible, if known. */
  returnEligibleDate?: string;
  /** Bonus money for 2026-27 that counts toward the aprons but not the cap. It moves with him in a trade. */
  unlikelyBonus?: number;
  guaranteed: boolean;
}

// ---------------------------------------------------------------------------
// Cap sheet
// ---------------------------------------------------------------------------

/**
 * Where a team's total salary sits relative to the five lines.
 * Boundary semantics are strict-greater: a team exactly AT a line is not
 * above it (e.g. exactly $209,015,000 is NOT a first-apron team).
 */
export type ApronStatus =
  | "under-cap"
  | "over-cap" // over the cap, at or under the tax line (non-taxpayer)
  | "taxpayer" // over the tax line, at or under the first apron
  | "first-apron" // over the first apron, at or under the second
  | "second-apron"; // over the second apron

export interface CapLineDistance {
  key: "floor" | "cap" | "tax" | "apron1" | "apron2";
  label: string;
  amount: number;
  /** amount - totalSalary; positive = room below the line. */
  distance: number;
}

export type ExceptionId = "room-mle" | "nt-mle" | "tp-mle" | "bae";

/** Dollars left of each exception the source lists for a team; 0 = used up. */
export type ExceptionsLeft = Partial<Record<ExceptionId, number>>;

/**
 * What counts besides salaries. Cap holds and trade exceptions use up cap room;
 * apronOnly counts toward the two aprons and nowhere else.
 */
export interface CapCharges {
  capHolds: number;
  /** All unused trade exceptions added together. */
  tradeExceptions: number;
  /** Two trade exceptions cannot be combined, so this one decides what a team could take in. */
  largestTradeException: number;
  /** The printed apron total minus salaries. Unlikely bonuses are the part that is known per player. */
  apronOnly: number;
}

export interface ExceptionInfo {
  id: ExceptionId;
  name: string;
  /** What the team can still spend; the full exception when none of it is left or allowed. */
  amount: number;
  available: boolean;
  /** Why it is / isn't available, in plain English. */
  reason: string;
  /** What using it triggers (hard-cap preview), when available. */
  hardCapNote?: string;
}

export interface TeamCapSheet {
  team: TeamCode;
  leagueYear: LeagueYear;
  players: Player[];
  /** Cap total for the league year: standard + rookie-scale + min + dead. Two-ways excluded. */
  totalSalary: number;
  /** Standard roster spots used (excludes dead money and two-ways). */
  standardCount: number;
  twoWayCount: number;
  deadMoney: number;
  status: ApronStatus;
  belowFloor: boolean;
  distances: CapLineDistance[];
  exceptions: ExceptionInfo[];
  /** Missing = not loaded, which is not the same as zero. */
  capCharges?: CapCharges;
  /** Committed salary per league year (counting players only, incl. dead); `unpriced` names who is not in it yet. */
  multiYear: { year: LeagueYear; committed: number; countedPlayers: number; unpriced: string[] }[];
}

// ---------------------------------------------------------------------------
// Picks
// ---------------------------------------------------------------------------

/**
 * First-round pick ownership. In a loaded ledger, a year with no record means
 * the team owns its own first. A team with no ledger is not checked at all.
 * A swap-encumbered pick still counts as "having a first" for Stepien purposes.
 */
export type PickStatus = "owned" | "traded" | "swap";

export interface FirstRoundPick {
  year: number;
  status: PickStatus;
  /** For "traded": the team the pick is owed to. For "swap": the counterparty. */
  counterparty?: TeamCode;
  protections?: string;
  note?: string;
}

export interface TeamPicks {
  team: TeamCode;
  firstRound: FirstRoundPick[];
}

// ---------------------------------------------------------------------------
// Trade proposal + verdict
// ---------------------------------------------------------------------------

export interface TradeSide {
  team: TeamCode;
  /** Players leaving this team. */
  playerIds: string[];
  /** Cash this team sends, in dollars. */
  cash?: number;
  /** First-round picks this team sends, as "TEAM-YYYY-1st" ids. */
  pickIds?: string[];
}

export interface TradeProposal {
  leagueYear: LeagueYear;
  sides: [TradeSide, TradeSide];
}

export type CheckStatus = "pass" | "fail" | "warning" | "n/a";

export interface RuleCheck {
  /** Stable machine id, e.g. "salary-matching", "apron2-aggregation". */
  id: string;
  team: TeamCode;
  status: CheckStatus;
  /** One line with the numbers, e.g. "Salary matching: OK ($18.2M in vs $22.4M cap)". */
  headline: string;
  /** Plain-English rule explanation with the specific figures. */
  detail: string;
}

export interface Verdict {
  legal: boolean;
  /** EVERY rule evaluated, pass or fail: the full ledger. */
  checks: RuleCheck[];
}

/** Everything validateTrade needs to know about the league state. */
export interface TradeContext {
  capSheets: Record<TeamCode, TeamCapSheet>;
  /** Pick ledgers by team. A team that is not here has no pick data loaded. */
  picks?: Record<TeamCode, TeamPicks>;
  /** Cash already sent/received in trades this league year. A team that is not here has none loaded. */
  cashLedger?: Record<TeamCode, { sent: number; received: number }>;
}
