import "server-only";
import recorded from "@/evals/recorded.json";
import { parseTradeUrl } from "@/lib/tradeUrl";
import { judge } from "./trade";
import type { League, Recording } from "./types";

/**
 * Recorded answers that still agree with the engine. After a data update a
 * recorded trade can get another verdict. The page then drops that recording,
 * so it never contradicts the trade machine.
 */
export function usableRecordings(league: League): Recording[] {
  return (recorded as unknown as Recording[]).filter((r) =>
    r.events.every((e) => {
      if (e.type !== "tool" || e.call.view.kind !== "trade") return true;
      const { url, verdict } = e.call.view.trade;
      const now = judge(parseTradeUrl(new URLSearchParams(url.split("?")[1])), league);
      return now.legal === verdict.legal;
    }),
  );
}
