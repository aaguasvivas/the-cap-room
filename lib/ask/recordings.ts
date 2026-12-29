import "server-only";
import recorded from "@/evals/recorded.json";
import { parseTradeUrl } from "@/lib/tradeUrl";
import { judge } from "./trade";
import type { League, Recording } from "./types";

/**
 * Recorded answers that still hold: written on the data the site uses now, with
 * the verdicts the engine gives now. The page drops any other one, so a recording
 * never contradicts the trade machine. After a data update, `npm run evals:record`
 * writes new ones.
 */
export function usableRecordings(league: League): Recording[] {
  return (recorded as unknown as Recording[]).filter((r) =>
    r.events.every((e) => {
      if (e.type === "done") return e.dataDate === league.dataDate;
      if (e.type !== "tool" || e.call.view.kind !== "trade") return true;
      const { url, verdict } = e.call.view.trade;
      const now = judge(parseTradeUrl(new URLSearchParams(url.split("?")[1])), league);
      return now.legal === verdict.legal;
    }),
  );
}
