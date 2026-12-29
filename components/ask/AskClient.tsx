"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { addEvent, emptyAnswer, readEvents, type Answer } from "@/lib/ask/answer";
import { EXAMPLES } from "@/lib/ask/examples";
import type { AskEvent, FailReason, Recording } from "@/lib/ask/types";
import { AnswerView } from "./AnswerView";

const FAILED: Record<FailReason, string> = {
  limit: "The assistant has reached its usage limit for now.",
  busy: "Claude is overloaded at the moment.",
  timeout: "This answer took too long, so it was stopped.",
  stopped: "Claude stopped before it finished an answer. Other words can help.",
  unavailable: "The assistant is not available at the moment.",
};

export function AskClient({ maxLength, recordings, children }: { maxLength: number; recordings: Recording[]; children: React.ReactNode }) {
  const [draft, setDraft] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const request = useRef<AbortController | null>(null);
  const busy = !!answer && !answer.end;

  // Leaving the page stops the answer, so that it costs nothing more.
  useEffect(() => () => request.current?.abort(), []);

  async function submit(text: string) {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    const abort = new AbortController();
    request.current = abort;
    setDraft(question);
    setRecording(null);
    let current = emptyAnswer(question);
    setAnswer(current);
    const add = (e: AskEvent) => {
      current = addEvent(current, e);
      if (request.current === abort) setAnswer(current);
    };
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      for await (const e of readEvents(res.body)) add(e);
    } catch {
      // Reported below: an answer with no end is a failed one.
    }
    if (!current.end) add({ type: "failed", reason: "unavailable" });
    if (current.end?.type === "failed") setRecording(recordings.find((r) => r.question === question) ?? null);
  }

  const failed = answer?.end?.type === "failed" ? answer.end : null;

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(draft);
        }}
        className="space-y-3"
      >
        <label htmlFor="question" className="eyebrow block">
          Your question
        </label>
        {/* aria-disabled, because a button that turns disabled under the finger loses the keyboard focus. */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="question"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={maxLength}
            autoComplete="off"
            enterKeyHint="send"
            placeholder="How close is Denver to the tax line?"
            className="h-12 min-w-0 rounded-sm border border-graphite-line bg-graphite-raised px-3.5 text-base text-bone placeholder:text-dim hover:border-royal-soft sm:flex-1"
          />
          <button
            type="submit"
            aria-disabled={busy || draft.trim().length < 3}
            className="btn btn-primary btn-lg h-12 aria-disabled:cursor-not-allowed aria-disabled:border-graphite-line aria-disabled:bg-graphite-panel aria-disabled:text-dim sm:w-28"
          >
            {busy ? "Asking" : "Ask"}
          </button>
        </div>
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap">
          {EXAMPLES.map((q) => (
            <button
              key={q}
              type="button"
              aria-disabled={busy}
              onClick={() => void submit(q)}
              className="min-h-11 rounded-sm border border-graphite-line bg-graphite-panel px-3 py-2 text-left text-[13px] leading-snug text-silver transition-colors hover:border-royal-soft hover:text-bone aria-disabled:cursor-not-allowed aria-disabled:text-dim"
            >
              {q}
            </button>
          ))}
        </div>
      </form>

      <p role="status" className="sr-only">
        {!answer ? "" : busy ? "Working on the answer" : failed ? FAILED[failed.reason] : "The answer is ready"}
      </p>

      {failed && (
        <div className="space-y-3 rounded-md border border-warn/60 bg-graphite-raised p-4 text-[14px] leading-relaxed text-bone">
          <p>
            {FAILED[failed.reason]} The{" "}
            <Link href="/trade" className="link">
              trade machine
            </Link>{" "}
            still checks any two-team trade.
          </p>
          {!recording && recordings.length > 0 && (
            <div>
              <p className="text-silver">Recorded answers to the example questions:</p>
              <ul className="mt-1">
                {recordings.map((r) => (
                  <li key={r.question}>
                    <button type="button" onClick={() => setRecording(r)} className="link min-h-11 py-1.5 text-left text-[13px] leading-snug">
                      {r.question}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {recording ? (
        <AnswerView answer={recording.events.reduce(addEvent, emptyAnswer(recording.question))} recordedOn={recording.recordedOn} />
      ) : (
        answer && !failed && <AnswerView answer={answer} />
      )}

      {/* Away while an answer grows above it, so that nothing on the page moves. */}
      {!busy && children}
    </div>
  );
}
