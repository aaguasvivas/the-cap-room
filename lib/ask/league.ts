import "server-only";
import { listTeams, loadAllCapSheets, loadMeta, loadPicks } from "@/lib/data/load";
import type { League } from "./types";

/** The same loaded data the rest of the site uses, in the shape the assistant's tools need. */
export function loadLeague(): League {
  return {
    capSheets: loadAllCapSheets(),
    picks: loadPicks(),
    teamNames: Object.fromEntries(listTeams().map((t) => [t.team, t.teamName])),
    dataDate: loadMeta().seedDate,
  };
}
