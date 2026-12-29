import { NextResponse } from "next/server";
import { statusLabel } from "@/engine/capsheet";
import { loadAllCapSheets, loadMeta, loadRoster } from "@/lib/data/load";

/** The seeded league is fixed at build time, so this response is too. */
export const dynamic = "force-static";

/** GET /api/teams: every team with its cap position, in name order (the team menus use it as is). */
export async function GET() {
  const sheets = loadAllCapSheets();
  const meta = loadMeta();
  const teams = Object.values(sheets)
    .map((s) => ({
      team: s.team,
      teamName: loadRoster(s.team)?.teamName ?? s.team,
      totalSalary: s.totalSalary,
      status: s.status,
      statusLabel: statusLabel(s.status),
      standardCount: s.standardCount,
      twoWayCount: s.twoWayCount,
    }))
    .sort((a, b) => a.teamName.localeCompare(b.teamName));
  return NextResponse.json({ leagueYear: meta.leagueYear, seedDate: meta.seedDate, teams });
}
