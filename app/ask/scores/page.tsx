import Link from "next/link";
import { Card, PageHeader } from "@/components/ui/bits";
import { ArrowUpRightIcon } from "@/components/ui/icons";
import goldJson from "@/evals/gold.json";
import questionsJson from "@/evals/questions.json";
import haikuFirst from "@/evals/results/first-run/claude-haiku-5-5-medium.json";
import opusFirst from "@/evals/results/first-run/claude-opus-5-6-medium.json";
import sonnetFirst from "@/evals/results/first-run/claude-sonnet-5-6-medium.json";
import haiku from "@/evals/results/claude-haiku-5-5-medium.json";
import opus from "@/evals/results/claude-opus-5-6-medium.json";
import sonnet from "@/evals/results/claude-sonnet-5-6-medium.json";
import { summarize } from "@/evals/summary";
import type { GoldFile, Question, ResultFile, ResultRow } from "@/evals/types";
import { SITE_MODEL } from "@/lib/ask/models";
import { sourceUrl } from "@/lib/site";

export const dynamic = "force-static";
export const metadata = {
  title: "Test scores",
  description: "How often the assistant is right on held-out questions, what an answer costs, and every answer it got wrong.",
};

const QUESTIONS = questionsJson as unknown as Question[];
const FILES = [sonnet, opus, haiku] as unknown as ResultFile[];
const FIRST_RUN = [sonnetFirst, opusFirst, haikuFirst] as unknown as ResultFile[];
const { gold } = goldJson as unknown as GoldFile;

const percent = (x: number) => `${Math.round(x * 100)}%`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const cents = (usd: number) => `$${usd.toFixed(usd < 0.001 ? 4 : 3)}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const shortName = (name: string) => name.replace("Claude ", "");

function Answer({ row }: { row: ResultRow }) {
  return <p className="whitespace-pre-line text-[13px] leading-relaxed text-silver">{row.answer || "No text was shown."}</p>;
}

export default function ScoresPage() {
  const runs = FILES.map((file) => ({ file, ...summarize(file) }));
  const site = runs.find((r) => r.model === SITE_MODEL)!;
  const heldOut = QUESTIONS.filter((q) => q.split === "held-out");
  const tuning = QUESTIONS.length - heldOut.length;
  const question = (id: string) => QUESTIONS.find((q) => q.id === id)!;
  const kinds = [...new Set(heldOut.map((q) => q.kind))];
  const misses = runs.flatMap((r) => r.file.rows.filter((row) => !row.passed).map((row) => ({ name: r.name, row })));
  const errors = runs.reduce((sum, r) => sum + r.file.errors.length, 0);
  const notes = runs.flatMap((r) => r.file.notes ?? []);
  const byHand = heldOut.filter((q) => !Object.keys(gold[q.id]!).length).length;
  const first = FIRST_RUN.map((file) => `${shortName(summarize(file).name)} ${summarize(file).right}`).join(", ");

  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-3">
        <Link href="/ask" className="link mb-1 inline-block text-[13px]">
          Back to Ask
        </Link>
        <PageHeader title="Test scores" />
        <p className="text-[17px] leading-relaxed text-bone">
          {site.name}, the model this site uses, answered <strong className="font-semibold">{site.right} of {site.total}</strong> test
          questions right.
        </p>
        <p className="text-[14px] leading-relaxed text-silver">
          {site.total} questions is a small test. On many more questions like these, the share of right answers is likely
          between {percent(site.interval[0])} and {percent(site.interval[1])} (95% interval).
        </p>
      </div>

      <section aria-labelledby="models" className="space-y-3">
        <h2 id="models" className="font-display text-xl font-semibold uppercase tracking-wide text-bone">
          Three models, the same questions
        </h2>
        <div className="rounded-md border border-graphite-line bg-graphite-raised">
          <table className="w-full table-fixed text-left text-[13px]">
            <colgroup>
              <col className="w-[27%] sm:w-[30%]" />
              <col className="w-[27%] sm:w-[30%]" />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr className="border-b border-graphite-line align-bottom text-[12px] text-silver">
                <th scope="col" className="px-3 py-2.5 font-medium sm:px-4">Model</th>
                <th scope="col" className="px-2 py-2.5 font-medium">Right</th>
                <th scope="col" className="px-2 py-2.5 text-right font-medium">Cost of an answer</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium sm:px-4">Median time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-line/60">
              {runs.map((r) => (
                <tr key={r.model} className="align-top">
                  <th scope="row" className="px-3 py-3 font-medium text-bone sm:px-4">
                    {shortName(r.name)}
                    {r.model === SITE_MODEL && <span className="block text-[12px] font-normal text-silver">used here</span>}
                  </th>
                  <td className="px-2 py-3">
                    <span className="tnum text-bone">
                      {r.right} of {r.total}
                    </span>
                    <span aria-hidden className="mt-1.5 block h-1.5 w-full max-w-32 rounded-r-sm bg-graphite-line">
                      <span className="block h-full rounded-r-sm bg-royal-soft" style={{ width: percent(r.right / r.total) }} />
                    </span>
                  </td>
                  <td className="tnum px-2 py-3 text-right text-bone">{cents(r.costPerQuestion)}</td>
                  <td className="tnum px-3 py-3 text-right text-bone sm:px-4">{seconds(r.medianMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[14px] leading-relaxed text-silver">
          The site uses the cheapest model among those with the best score. The gap between {site.right} and{" "}
          {Math.min(...runs.map((r) => r.right))} right answers is small enough that chance could explain it.
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-silver marker:text-dim">
          <li>
            Costs are for a warm prompt cache. The first question after five quiet minutes costs about {cents(site.coldStart)} more
            on {shortName(site.name)}.
          </li>
          <li>
            Times run from the question to the end of the answer, on one computer, one model after the other, with{" "}
            {site.file.parallel} questions at a time. One answer in ten took longer than {seconds(site.slowMs)} on {shortName(site.name)}. The live site can be slower or faster.
          </li>
          <li>
            Each model answered each question once, on {day(site.file.startedAt)}, at {site.file.effort} effort, with the code of commit{" "}
            <code className="font-mono text-[12px]">{site.file.commit}</code> and the data of {site.file.dataDate}.{" "}
            {errors ? `${errors} requests failed and are not scored.` : "No request failed."}
          </li>
        </ul>
      </section>

      <section aria-labelledby="meaning" className="space-y-3">
        <h2 id="meaning" className="font-display text-xl font-semibold uppercase tracking-wide text-bone">
          What the score measures
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-silver marker:text-dim">
          <li>
            The expected verdicts, teams and figures come from the trade engine and its data. The score shows whether the assistant
            checks the right trade and reports the result. It does not show whether the engine models the CBA correctly. {byHand} of
            the {site.total} questions have no such value, for example a player on no roster. Their expected words were written by hand.
          </li>
          <li>
            Code grades each answer. It checks the trade that ran, the verdict the answer opens with, the rule that failed, and the
            teams or figures the question asks for. It also looks for known faults, such as a rule called checked when it was not. One
            missing part makes the whole answer wrong. A wrong remark beside a right answer can pass.
          </li>
          <li>
            Claude Opus 5.6 helped to write the assistant, the questions and the grader, and it is also one of the three models in the
            test. The questions were written before the prompt was tuned. Tuning used {tuning} other questions, which are not in the
            score. The questions are not a sample of what visitors ask.
          </li>
          <li>
            Code can miss a wrong claim, so a separate Claude session that did not build the assistant read all{" "}
            {runs.length * site.total} answers beside the tool results. {notes.join(" ")}
          </li>
          <li>
            This is the second full run. The first one gave {first}. Its grader had marked seven right answers wrong, because it knew
            the roster rule by one name only, and that was corrected. Then two reviewers found wrong answers that the grader or the
            site&apos;s own check still passed, and faults in two of the assistant&apos;s tools. Those were fixed, and all three models
            ran again. The first answers had been read by then, so the second run is not a blind test.
          </li>
        </ul>
      </section>

      <section aria-labelledby="misses" className="space-y-3">
        <h2 id="misses" className="font-display text-xl font-semibold uppercase tracking-wide text-bone">
          Every wrong answer
        </h2>
        {misses.length === 0 && <p className="text-[14px] text-silver">None in this run.</p>}
        {misses.map(({ name, row }) => (
          <article key={`${name}${row.id}`} className="space-y-2 rounded-md border border-illegal/50 bg-graphite-raised p-4">
            <p className="text-[12px] text-silver">{name}</p>
            <h3 className="text-[15px] font-medium leading-snug text-bone">{question(row.id).question}</h3>
            <Answer row={row} />
            <p className="text-[12px] leading-relaxed text-warn">
              Failed checks:{" "}
              {row.checks
                .filter((c) => !c.ok)
                .map((c) => c.name.toLowerCase())
                .join(", ")}
            </p>
          </article>
        ))}
      </section>

      <Card title="Right answers by kind of question">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="text-[12px] text-silver">
              <th scope="col" className="pb-2 pr-2 font-medium">Kind</th>
              {runs.map((r) => (
                <th key={r.model} scope="col" className="pb-2 pl-2 text-right font-medium">
                  {shortName(r.name).split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-graphite-line/60">
            {kinds.map((kind) => {
              const ids = heldOut.filter((q) => q.kind === kind).map((q) => q.id);
              return (
                <tr key={kind}>
                  <th scope="row" className="py-2 pr-2 font-normal text-bone first-letter:uppercase">{kind}</th>
                  {runs.map((r) => {
                    const right = r.file.rows.filter((row) => ids.includes(row.id) && row.passed).length;
                    return (
                      <td key={r.model} className={`tnum whitespace-nowrap py-2 pl-2 text-right ${right < ids.length ? "text-warn" : "text-silver"}`}>
                        {right} of {ids.length}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <section aria-labelledby="all" className="space-y-3">
        <h2 id="all" className="font-display text-xl font-semibold uppercase tracking-wide text-bone">
          All {site.total} questions and answers
        </h2>
        <p className="text-[14px] leading-relaxed text-silver">Answers by {site.name}, as the test saved them.</p>
        <div className="divide-y divide-graphite-line/60 rounded-md border border-graphite-line bg-graphite-raised">
          {site.file.rows.map((row) => (
            <details key={row.id} className="group">
              <summary className="flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5 text-[13px] leading-snug text-bone hover:bg-graphite-panel/60">
                <span className={`shrink-0 font-mono text-[12px] ${row.passed ? "text-legal" : "text-illegal"}`}>{row.passed ? "✓ right" : "✕ wrong"}</span>
                <span className="min-w-0 flex-1">{question(row.id).question}</span>
              </summary>
              <div className="space-y-2 px-4 pb-4">
                <Answer row={row} />
                <p className="font-mono text-[11px] leading-relaxed text-dim">
                  {row.calls.length ? row.calls.map((c) => c.label).join(" · ") : "Answered without a tool"} · {seconds(row.ms)} · {cents(row.costUsd)}
                </p>
              </div>
            </details>
          ))}
        </div>
        <p className="text-[13px] leading-relaxed text-silver">
          The questions, the grader and the raw results are in{" "}
          <a href={sourceUrl("evals/")} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
            evals/ <ArrowUpRightIcon className="h-3 w-3" />
          </a>
          .
        </p>
      </section>
    </div>
  );
}
