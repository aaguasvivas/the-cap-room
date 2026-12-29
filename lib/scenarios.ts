import type { CheckStatus } from "@/engine/types";

/**
 * Three pre-built proposals so a reviewer with 60 seconds sees the depth:
 * one legal (with a hard-cap flag), one apron-illegal, one Stepien-illegal.
 * Player ids reference the seeded rosters in /data. scripts/validate-data.ts runs
 * all three through the engine and fails the build if a verdict no longer holds.
 */
export interface Scenario {
  name: string;
  verdict: "legal" | "illegal";
  why: string;
  /** The ledger line that `why` describes. */
  rule: { team: string; id: string; status: CheckStatus };
  url: string;
}

export const SCENARIOS: readonly Scenario[] = [
  {
    name: "Monk for Vanderbilt + Hardy",
    verdict: "legal",
    why: "LAL takes back more than 100% of what it sends, which hard-caps the Lakers at the first apron.",
    rule: { team: "LAL", id: "hardcap-apron1", status: "warning" },
    url: "/trade?a=SAC&b=LAL&give=1628370&get=1629020.1630702",
  },
  {
    name: "Monk for McBride",
    verdict: "illegal",
    why: "NYK would finish above the second apron, where a team can take back no more salary than it sends.",
    rule: { team: "NYK", id: "salary-matching", status: "fail" },
    url: "/trade?a=SAC&b=NYK&give=1628370&get=1630540",
  },
  {
    name: "LaVine + 2027 and 2028 firsts for Dončić",
    verdict: "illegal",
    why: "Sending back-to-back firsts breaks the Stepien rule. Swap 2028 for 2029 and it stamps legal.",
    rule: { team: "SAC", id: "stepien", status: "fail" },
    url: "/trade?a=SAC&b=LAL&give=203897&get=1629029&picksA=2027.2028",
  },
];
