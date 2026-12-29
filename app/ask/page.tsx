import Link from "next/link";
import { AskClient } from "@/components/ask/AskClient";
import { PageHeader } from "@/components/ui/bits";
import { loadLeague } from "@/lib/ask/league";
import { usableRecordings } from "@/lib/ask/recordings";
import { LIMITS } from "@/lib/ask/run";

export const dynamic = "force-static";

export const metadata = {
  title: "Ask",
  description: "Ask about an NBA trade or a team's payroll. Claude explains, and the trade engine decides what is legal.",
};

export default function AskPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Ask" />
      <p className="text-[15px] leading-relaxed text-silver">
        Ask about a trade, a salary or a payroll. Claude reads the question and writes the explanation. The trade engine of
        this site decides what is legal, and the figures come from its data.
      </p>
      <AskClient maxLength={LIMITS.questionChars} recordings={usableRecordings(loadLeague())}>
        <section aria-label="Limits" className="space-y-1.5 border-t border-graphite-line pt-4 text-[12px] leading-relaxed text-dim">
          <p>
            Each question stands alone, so name the players again in a follow-up. Trades of three or more teams and
            second-round picks are not covered. Some rules can&apos;t be checked, and the rule lines say which.
          </p>
          <p>
            The assistant can be wrong. The{" "}
            <Link href="/ask/scores" className="link">
              test scores
            </Link>{" "}
            show how often. This site does not store your question. It goes to Anthropic, the company that runs Claude, to be
            answered.
          </p>
        </section>
      </AskClient>
    </div>
  );
}
