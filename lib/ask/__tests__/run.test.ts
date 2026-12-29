import { describe, expect, it } from "vitest";
import { loadLeague } from "../league";
import { LIMITS, NoAnswer, ask } from "../run";
import type { AskEvent } from "../types";
import { fakeClient, type Turn } from "./fakeClient";

const league = loadLeague();
const legalTrade = { name: "check_trade", input: { side_1: { players: ["Zach LaVine"] }, side_2: { players: ["Luka Doncic"] } } };

async function play(turns: Turn[], question = "Can the Kings trade Zach LaVine for Luka Doncic?") {
  const { client, requests } = fakeClient(turns);
  const events: AskEvent[] = [];
  const run = await ask({ question, league, client, model: "claude-haiku-5-5", effort: "low", onEvent: (e) => events.push(e) });
  /** What the visitor sees at the end: a reset clears the text. */
  const seen = events.reduce((text, e) => (e.type === "text" ? text + e.text : e.type === "reset" ? "" : text), "");
  return { run, events, requests, seen };
}

describe("ask", () => {
  it("answers from a tool result and streams the same text it returns", async () => {
    const { run, seen, requests } = await play([{ tools: [legalTrade] }, { text: "Legal. The Kings send $48,967,380 and the engine passes it." }]);
    expect(run.status).toBe("answered");
    expect(seen).toBe(run.answer);
    expect(run.calls.map((c) => c.name)).toEqual(["check_trade"]);
    expect(run.tokens.input).toBe(200);
    expect(requests[1]!.messages).toHaveLength(3);
  });

  it("asks for a rewrite when a figure is not in the tool results, and never shows that figure", async () => {
    const { run, events, seen } = await play([
      { tools: [legalTrade] },
      { text: "Legal. The Kings save $7,777,777 here." },
      { text: "Legal. The Kings send $49.0M." },
    ]);
    expect(run.status).toBe("answered");
    expect(run.rejected[0]!.problem).toContain("$7,777,777");
    expect(events.some((e) => e.type === "text" && e.text.includes("7,777"))).toBe(false);
    expect(seen).toBe("Legal. The Kings send $49.0M.");
  });

  it("hides the text after a second failure and keeps the engine's result", async () => {
    const { run, seen, events } = await play([
      { tools: [legalTrade] },
      { text: "Not legal. The Kings can't do this." },
      { text: "Not legal. It still fails." },
    ]);
    expect(run.status).toBe("withheld");
    expect(run.answer).toBe("");
    expect(seen).toBe("");
    expect(events.find((e) => e.type === "tool")).toMatchObject({ call: { view: { kind: "trade", trade: { verdict: { legal: true } } } } });
    expect(events.at(-1)).toMatchObject({ type: "done", status: "withheld" });
  });

  it("ignores blank lines before the answer", async () => {
    const { run, seen } = await play([{ tools: [legalTrade] }, { text: "\n\nLegal. The engine passes it." }]);
    expect(run.rejected).toEqual([]);
    expect(seen).toBe("Legal. The engine passes it.");
  });

  it("clears text that came before another tool call", async () => {
    const { seen } = await play([{ text: "Let me check. ", tools: [legalTrade] }, { text: "Legal. Done." }]);
    expect(seen).toBe("Legal. Done.");
  });

  it("stops after a fixed number of requests and forbids tools in the last one", async () => {
    const turns: Turn[] = Array.from({ length: LIMITS.requests }, () => ({ tools: [legalTrade] }));
    const { run, requests } = await play(turns);
    expect(requests).toHaveLength(LIMITS.requests);
    expect(requests.at(-1)!.tool_choice).toEqual({ type: "none" });
    expect(run.status).toBe("withheld");
  });

  it("throws when Claude refuses or runs out of length, instead of showing half an answer as complete", async () => {
    await expect(play([{ text: "", stop: "refusal" }])).rejects.toBeInstanceOf(NoAnswer);
    await expect(play([{ text: "The Lakers", stop: "max_tokens" }])).rejects.toBeInstanceOf(NoAnswer);
  });
});
