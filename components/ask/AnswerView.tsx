"use client";

import Link from "next/link";
import { RuleLedger } from "@/components/trade/RuleLedger";
import { ArrowUpRightIcon } from "@/components/ui/icons";
import { tradesIn, type Answer } from "@/lib/ask/answer";
import { MODELS, type ModelId } from "@/lib/ask/models";
import type { TradeCard } from "@/lib/ask/types";

const modelName = (id: string): string => (id in MODELS ? MODELS[id as ModelId].name : id);

function Verdict({ trade }: { trade: TradeCard }) {
  const { legal } = trade.verdict;
  return (
    <div
      className={`flex flex-col gap-3 rounded-md border bg-graphite-raised p-4 sm:flex-row sm:items-start sm:gap-5 ${
        legal ? "border-legal/60" : "border-illegal/60"
      }`}
    >
      <div className="shrink-0 sm:w-32">
        <p className={`font-display text-3xl font-bold uppercase leading-none tracking-wideish ${legal ? "text-legal" : "text-illegal"}`}>
          {legal ? "Legal" : "Illegal"}
        </p>
        <p className="mt-1.5 text-[12px] leading-snug text-silver">Verdict of the trade engine</p>
      </div>
      <div className="min-w-0 flex-1 space-y-3 text-[13px] leading-snug">
        <dl className="space-y-2">
          {trade.sides.map((s) => (
            <div key={s.team} className="flex gap-3">
              <dt className="w-20 shrink-0 text-silver">{s.team} sends</dt>
              <dd className="tnum min-w-0 flex-1 text-bone">{s.sends.length ? s.sends.join(", ") : "nothing"}</dd>
            </div>
          ))}
        </dl>
        <Link href={trade.url} className="link inline-flex items-center gap-1.5">
          Open this trade in the trade machine <ArrowUpRightIcon className="h-3 w-3 shrink-0" />
        </Link>
      </div>
    </div>
  );
}

/** Plain text from Claude: paragraphs, and lists whose lines start with "- ". */
function Prose({ text }: { text: string }) {
  const groups: { list: boolean; lines: string[] }[] = [];
  for (const raw of text.split(/\n+/)) {
    const item = /^\s*[-*•]\s+(.*)$/.exec(raw);
    const line = item ? item[1]! : raw.trim();
    if (!line) continue;
    const last = groups.at(-1);
    if (item && last?.list) last.lines.push(line);
    else groups.push({ list: !!item, lines: [line] });
  }
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-bone">
      {groups.map((g, i) =>
        g.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-dim">
            {g.lines.map((l, j) => (
              <li key={j}>{l}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{g.lines[0]}</p>
        ),
      )}
    </div>
  );
}

/** What ran, in order, with each verdict right below its step. */
function Steps({ answer }: { answer: Answer }) {
  const trades = tradesIn(answer);
  return (
    <ol aria-label="What ran" className="space-y-2 text-silver">
      {answer.calls.map((c, i) => {
        const failed = c.view.kind === "error";
        const trade = c.view.kind === "trade" ? c.view.trade : null;
        return (
          <li key={i} className="space-y-2.5">
            <div className="flex gap-2 font-mono text-[12px] leading-snug">
              <span aria-hidden className={failed ? "text-warn" : "text-legal"}>
                {failed ? "▲" : "✓"}
              </span>
              <span className="min-w-0 break-words">
                {c.label}
                {c.view.kind === "error" && <span className="mt-0.5 block text-dim">{c.view.message}</span>}
              </span>
            </div>
            {trade && trades.includes(trade) && <Verdict trade={trade} />}
          </li>
        );
      })}
      {/* The key makes this line turn into the next step in place, so it does not move down. */}
      <li key={answer.calls.length} className="flex gap-2 font-mono text-[12px] leading-snug">
        {answer.end ? (
          <>
            <span aria-hidden className="text-legal">✓</span>
            <span>{answer.end.type === "done" && answer.end.status === "withheld" ? "Checked the text and hid it" : "Checked the text against these results"}</span>
          </>
        ) : (
          <>
            <span aria-hidden className="animate-pulse text-royal-ink">●</span>
            <span>{answer.text ? "Writing the answer" : answer.calls.length ? "Reading the result" : "Reading the question"}</span>
          </>
        )}
      </li>
    </ol>
  );
}

function Fixes({ answer }: { answer: Answer }) {
  const all = answer.calls.flatMap((c) => (c.view.kind === "fixes" ? c.view.fixes : []));
  // Claude can search the same trade twice.
  const fixes = all.filter((f, i) => all.findIndex((x) => x.url === f.url) === i);
  if (!fixes.length) return null;
  return (
    <section aria-label="Changes the engine passes" className="rounded-md border border-graphite-line bg-graphite-raised">
      <h3 className="border-b border-graphite-line px-4 py-2.5 font-display text-base font-semibold uppercase tracking-wideish text-silver">
        Changes the engine passes
      </h3>
      <p className="border-b border-graphite-line/50 px-4 py-2.5 text-[13px] leading-relaxed text-silver">
        At most five are listed. Open one for its rule lines and for what was not checked.
      </p>
      <ul className="divide-y divide-graphite-line/50">
        {fixes.map((f) => (
          <li key={f.url}>
            <Link href={f.url} className="group flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 text-[13px] leading-snug text-bone hover:bg-graphite-panel/60">
              <span className="tnum min-w-0">{f.change}</span>
              <ArrowUpRightIcon className="h-3 w-3 shrink-0 text-dim group-hover:text-royal-ink" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One question with its answer and the work behind it. The verdict, rule lines
 * and links come from the engine's result. Only the prose comes from Claude.
 * Each part is added below what is already on screen, so nothing moves.
 */
export function AnswerView({ answer, recordedOn }: { answer: Answer; recordedOn?: string }) {
  const trades = tradesIn(answer);
  const done = answer.end?.type === "done" ? answer.end : null;
  return (
    // The minimum height keeps the footer of the site out of view on a phone, so it does not jump.
    <article aria-busy={!answer.end} className="min-h-60 space-y-5 md:min-h-0">
      <header className="space-y-3">
        <h2 className="font-display text-2xl font-semibold leading-tight text-bone [overflow-wrap:anywhere]">{answer.question}</h2>
        {recordedOn && (
          <p className="rounded-sm border border-warn/70 px-2.5 py-1.5 text-[12px] leading-snug text-warn">
            Recorded on {recordedOn}. This answer was not written just now.
          </p>
        )}
        <Steps answer={answer} />
      </header>
      {answer.text && <Prose text={answer.text} />}
      {done?.status === "withheld" && (
        <p className="rounded-md border border-warn/60 bg-graphite-raised p-4 text-[14px] leading-relaxed text-bone">
          Claude&apos;s text did not match the results it was given, so it is not shown.{" "}
          {trades.length ? "The engine's verdict and rule lines are here in full." : "Try the question again in other words."}
        </p>
      )}
      {done && (
        <>
          <Fixes answer={answer} />
          {trades.map((t) => (
            <RuleLedger key={t.url} verdict={t.verdict} />
          ))}
          <p className="text-[12px] leading-relaxed text-dim">
            Data as of {done.dataDate}. Text by {modelName(done.model)}, ready in {(done.ms / 1000).toFixed(1)} seconds.
          </p>
        </>
      )}
    </article>
  );
}
