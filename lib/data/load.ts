import "server-only";
import { computeCapSheet } from "@/engine/capsheet";
import { LEAGUE_YEAR } from "@/engine/constants";
import type { Player, TeamCapSheet, TeamCode, TeamPicks } from "@/engine/types";
import {
  MetaSchema,
  PicksFileSchema,
  RosterFileSchema,
  StatsFileSchema,
  type Meta,
  type RosterFile,
  type StatsFile,
} from "./schemas";

// Static imports: the seeded league is a fixed, auditable set of files.
// Everything is Zod-validated at first access; a malformed file throws.
import ATL from "@/data/rosters/ATL.json";
import BOS from "@/data/rosters/BOS.json";
import BKN from "@/data/rosters/BKN.json";
import CHA from "@/data/rosters/CHA.json";
import CHI from "@/data/rosters/CHI.json";
import CLE from "@/data/rosters/CLE.json";
import DAL from "@/data/rosters/DAL.json";
import DEN from "@/data/rosters/DEN.json";
import DET from "@/data/rosters/DET.json";
import GSW from "@/data/rosters/GSW.json";
import HOU from "@/data/rosters/HOU.json";
import IND from "@/data/rosters/IND.json";
import LAC from "@/data/rosters/LAC.json";
import LAL from "@/data/rosters/LAL.json";
import MEM from "@/data/rosters/MEM.json";
import MIA from "@/data/rosters/MIA.json";
import MIL from "@/data/rosters/MIL.json";
import MIN from "@/data/rosters/MIN.json";
import NOP from "@/data/rosters/NOP.json";
import NYK from "@/data/rosters/NYK.json";
import OKC from "@/data/rosters/OKC.json";
import ORL from "@/data/rosters/ORL.json";
import PHI from "@/data/rosters/PHI.json";
import PHX from "@/data/rosters/PHX.json";
import POR from "@/data/rosters/POR.json";
import SAC from "@/data/rosters/SAC.json";
import SAS from "@/data/rosters/SAS.json";
import TOR from "@/data/rosters/TOR.json";
import UTA from "@/data/rosters/UTA.json";
import WAS from "@/data/rosters/WAS.json";
import SAC_PICKS from "@/data/picks/SAC.json";
import META from "@/data/meta.json";
import STATS from "@/data/stats/players-2025-26.json";

const RAW_ROSTERS = [
  ATL, BOS, BKN, CHA, CHI, CLE, DAL, DEN, DET, GSW,
  HOU, IND, LAC, LAL, MEM, MIA, MIL, MIN, NOP, NYK,
  OKC, ORL, PHI, PHX, POR, SAC, SAS, TOR, UTA, WAS,
];

let rostersCache: Map<TeamCode, RosterFile> | null = null;

function rosters(): Map<TeamCode, RosterFile> {
  if (!rostersCache) {
    rostersCache = new Map(
      RAW_ROSTERS.map((raw) => {
        const file = RosterFileSchema.parse(raw);
        return [file.team, file] as const;
      }),
    );
  }
  return rostersCache;
}

export function listTeams(): { team: TeamCode; teamName: string; asOf: string }[] {
  return [...rosters().values()].map((r) => ({
    team: r.team,
    teamName: r.teamName,
    asOf: r.asOf,
  }));
}

export function loadRoster(team: TeamCode): RosterFile | null {
  return rosters().get(team.toUpperCase()) ?? null;
}

/** scripts/validate-data.ts must build its sheets with the same arguments. */
function sheetFor(file: RosterFile): TeamCapSheet {
  return computeCapSheet(file.team, file.players as Player[], LEAGUE_YEAR, file.exceptionsLeft, file.capCharges);
}

export function loadCapSheet(team: TeamCode): TeamCapSheet | null {
  const file = loadRoster(team);
  if (!file) return null;
  return sheetFor(file);
}

export function loadAllCapSheets(): Record<TeamCode, TeamCapSheet> {
  const out: Record<TeamCode, TeamCapSheet> = {};
  for (const file of rosters().values()) {
    out[file.team] = sheetFor(file);
  }
  return out;
}

let picksCache: Record<TeamCode, TeamPicks> | null = null;

/** Only SAC's pick ledger is seeded in v1. The engine reports the other teams as not checked. */
export function loadPicks(): Record<TeamCode, TeamPicks> {
  if (!picksCache) {
    const sac = PicksFileSchema.parse(SAC_PICKS);
    picksCache = {
      [sac.team]: { team: sac.team, firstRound: sac.firstRound },
    };
  }
  return picksCache;
}

let metaCache: Meta | null = null;
export function loadMeta(): Meta {
  if (!metaCache) metaCache = MetaSchema.parse(META);
  return metaCache;
}

let statsCache: StatsFile | null = null;
export function loadStats(): StatsFile {
  if (!statsCache) statsCache = StatsFileSchema.parse(STATS);
  return statsCache;
}
