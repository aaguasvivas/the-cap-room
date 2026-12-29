import type { AskEvent, FailReason, ToolCall, TradeCard } from "./types";

/** What the page has received for one question. */
export interface Answer {
  question: string;
  calls: ToolCall[];
  text: string;
  end: Extract<AskEvent, { type: "done" }> | { type: "failed"; reason: FailReason } | null;
}

export const emptyAnswer = (question: string): Answer => ({ question, calls: [], text: "", end: null });

export function addEvent(a: Answer, e: AskEvent): Answer {
  switch (e.type) {
    case "tool":
      return { ...a, calls: [...a.calls, e.call] };
    case "text":
      return { ...a, text: a.text + e.text };
    case "reset":
      return { ...a, text: "" };
    case "failed":
      // Half an answer must not pass for a whole one.
      return { ...a, text: "", end: e };
    case "done":
      return { ...a, end: e };
  }
}

/** Trades the engine judged for this answer, each one once. */
export function tradesIn(a: Answer): TradeCard[] {
  const all = a.calls.flatMap((c) => (c.view.kind === "trade" ? [c.view.trade] : []));
  return all.filter((t, i) => all.findIndex((x) => x.url === t.url) === i);
}

/** Splits a stream of newline-delimited JSON into events. A line can arrive in pieces. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) if (line) yield JSON.parse(line) as AskEvent;
    if (done) return;
  }
}
