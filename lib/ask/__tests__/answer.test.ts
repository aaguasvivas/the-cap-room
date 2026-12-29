import { describe, expect, it } from "vitest";
import recordings from "@/evals/recorded.json";
import { addEvent, emptyAnswer, readEvents, tradesIn } from "../answer";
import { EXAMPLES } from "../examples";
import { loadLeague } from "../league";
import { usableRecordings } from "../recordings";
import type { AskEvent, League, Recording } from "../types";

const stream = (chunks: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(c) {
      const encoder = new TextEncoder();
      for (const x of chunks) c.enqueue(encoder.encode(x));
      c.close();
    },
  });

const collect = async (chunks: string[]): Promise<AskEvent[]> => {
  const out: AskEvent[] = [];
  for await (const e of readEvents(stream(chunks))) out.push(e);
  return out;
};

describe("reading the stream", () => {
  it("joins a line that arrives in pieces", async () => {
    expect(await collect(['{"type":"te', 'xt","text":"Legal. "}\n{"type":"reset"}', "\n"])).toEqual([
      { type: "text", text: "Legal. " },
      { type: "reset" },
    ]);
  });
});

describe("building the answer", () => {
  const add = (events: AskEvent[]) => events.reduce(addEvent, emptyAnswer("q"));

  it("drops rejected text and keeps the text that replaces it", () => {
    expect(add([{ type: "text", text: "Wrong." }, { type: "reset" }, { type: "text", text: "Right." }]).text).toBe("Right.");
  });

  it("shows no half answer after a failure", () => {
    const a = add([{ type: "text", text: "Legal. The" }, { type: "failed", reason: "timeout" }]);
    expect(a.text).toBe("");
    expect(a.end).toEqual({ type: "failed", reason: "timeout" });
  });
});

describe("recorded answers", () => {
  const league = loadLeague();
  const usable = usableRecordings(league);

  // After a data update, npm run evals:record writes new ones. Until then the page has none to show.
  const old = (recordings as unknown as Recording[]).some((r) => r.events.some((e) => e.type === "done" && e.dataDate !== league.dataDate));
  it.skipIf(old)("exist for every example question and hold text", () => {
    expect(usable.map((r) => r.question)).toEqual([...EXAMPLES]);
    for (const r of usable) {
      const answer = r.events.reduce(addEvent, emptyAnswer(r.question));
      expect(answer.text.length).toBeGreaterThan(40);
      expect(answer.end?.type).toBe("done");
    }
    expect(tradesIn(usable[0]!.events.reduce(addEvent, emptyAnswer("q")))).toHaveLength(1);
  });

  it("are dropped when the engine now gives another verdict", () => {
    // With $60M more on their books, the Lakers can no longer take back more than they send.
    const changed: League = {
      ...league,
      capSheets: { ...league.capSheets, LAL: { ...league.capSheets.LAL!, totalSalary: league.capSheets.LAL!.totalSalary + 60_000_000 }},
    };
    expect(usableRecordings(changed).map((r) => r.question)).not.toContain(EXAMPLES[0]);
  });

  it("are dropped after a data update, because their figures and fixes can be out of date", () => {
    expect(usableRecordings({ ...league, dataDate: "2099-01-01" })).toEqual([]);
  });
});
