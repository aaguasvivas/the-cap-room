import type { Player, TeamCode } from "@/engine/types";
import { foldForSearch, normalizeName } from "@/lib/names";
import type { League } from "./types";

export interface Match {
  team: TeamCode;
  player: Player;
}

/**
 * Names fans use for one player that a search can't settle: "Luka" also fits
 * Luka Garza, and "SGA" fits nobody. A full name is never replaced.
 */
const KNOWN_AS = new Map([
  ["luka", "Luka Dončić"],
  ["sga", "Shai Gilgeous-Alexander"],
  ["kat", "Karl-Anthony Towns"],
  ["wemby", "Victor Wembanyama"],
  ["kd", "Kevin Durant"],
  ["ad", "Anthony Davis"],
  ["ant", "Anthony Edwards"],
  ["dame", "Damian Lillard"],
]);

const words = (text: string): string[] => foldForSearch(text).split(/[\s-]+/).filter(Boolean);

function everyone(league: League): Match[] {
  return Object.values(league.capSheets).flatMap((sheet) => sheet.players.map((player) => ({ team: sheet.team, player })));
}

const isDead = (m: Match): boolean => m.player.contractType === "dead";

/**
 * Players a name can mean. A full name wins over a partial one, so "Jaylin
 * Williams" is one player and "Williams" is all of them. "Steph" matches
 * "Stephen": each word of the query must start a word of the name.
 */
function search(asked: string, pool: Match[]): Match[] {
  const name = KNOWN_AS.get(foldForSearch(asked)) ?? asked;
  const full = pool.filter((m) => normalizeName(m.player.name) === normalizeName(name));
  if (full.length) return full;
  const query = words(name);
  if (!query.length) return [];
  return pool.filter((m) => {
    const parts = words(m.player.name);
    return query.every((q) => parts.some((p) => p.startsWith(q)));
  });
}

export interface NameLookup {
  /** On a roster, so a team can trade them. */
  active: Match[];
  /** Still on a team's books after leaving it. Counts toward payroll and can't be traded. */
  dead: Match[];
  /** With no match at all: players who share a word with the name. */
  similar: Match[];
}

export function lookUp(name: string, league: League): NameLookup {
  const pool = everyone(league);
  const active = search(name, pool.filter((m) => !isDead(m)));
  const dead = search(name, pool.filter(isDead));
  const query = words(name).filter((w) => w.length > 2);
  const similar =
    active.length || dead.length
      ? []
      : pool.filter((m) => !isDead(m) && words(m.player.name).some((p) => query.includes(p))).slice(0, 5);
  return { active, dead, similar };
}

const where = (m: Match, league: League): string => `${m.player.name} (${m.team}, ${league.teamNames[m.team]})`;

/** One player for one name, or a message that says why not and who it could be. */
export function resolvePlayer(name: string, team: TeamCode | undefined, league: League): Match | { error: string } {
  const { active, dead, similar } = lookUp(name, league);
  const here = team ? active.filter((m) => m.team === team) : active;
  if (here.length === 1) return here[0]!;
  if (here.length > 1) {
    return { error: `"${name}" fits ${here.length} players: ${here.map((m) => where(m, league)).join("; ")}. Ask which one.` };
  }
  if (active.length === 1) {
    return { error: `${where(active[0]!, league)} is not on ${team}. In the loaded data they are on ${active[0]!.team}.` };
  }
  if (active.length > 1) {
    return { error: `"${name}" fits nobody on ${team}. Elsewhere it fits: ${active.map((m) => where(m, league)).join("; ")}.` };
  }
  if (dead.length) {
    return {
      error: `${dead[0]!.player.name} is on no roster in the loaded data and can't be traded. ${dead.map((m) => m.team).join(" and ")} still carries dead money for them.`,
    };
  }
  return {
    error: `No player named "${name}" in the loaded rosters.${similar.length ? ` Similar names: ${similar.map((m) => where(m, league)).join("; ")}.` : ""}`,
  };
}
