/**
 * Checks on the answer text. Claude writes the explanation, so code reads each
 * sentence before the visitor does: every dollar figure and date must occur in
 * a tool result of the same answer, a distance to a cap line must be one that a
 * tool gave as such, and the first word must match the engine.
 */

const UNIT: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };

/** "$48,967,380", "$49.0M", "49.5 million", "12,345,678". Not "125%", "2027" or "15 players". */
const MONEY =
  /\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s?(thousand|million|billion|k|m|b)\b)?|\b(\d{1,3}(?:,\d{3})+)\b|\b(\d+(?:\.\d+)?)\s?(million|billion)\b/gi;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAY = new RegExp(`\\b(${MONTHS.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?\\s+(\\d{1,2})\\b`, "gi");
const ISO_DAY = /\b20\d\d-(\d\d)-(\d\d)\b/g;
/** "2027", and both years of a season such as "2027-28". */
const YEAR = /\b(20[2-4]\d)(?:-(\d\d)(?!-?\d))?\b/g;

interface Money {
  text: string;
  value: number;
  /** Half of the last written digit: $49.0M covers 48.95M to 49.05M, an exact figure covers itself. */
  slack: number;
}

/** Dollar figures in a text, with how far each one is rounded. */
export function moneyIn(text: string): Money[] {
  return [...text.matchAll(MONEY)].map((m) => {
    const digits = (m[1] ?? m[3] ?? m[4] ?? "").replace(/,/g, "");
    const unit = UNIT[(m[2] ?? m[5] ?? "").toLowerCase()] ?? 1;
    const decimals = digits.split(".")[1]?.length ?? 0;
    return { text: m[0].trim(), value: Number(digits) * unit, slack: unit === 1 ? 0 : (unit / 10 ** decimals) * 0.5 };
  });
}

/** True when the written figure is the exact value or a correct rounding of it. */
export const covers = (m: Money, value: number): boolean => Math.abs(value - m.value) <= m.slack;

function daysIn(text: string): string[] {
  const written = [...text.matchAll(DAY)].map((m) => `${MONTHS.findIndex((name) => name.startsWith(m[1]!.toLowerCase().slice(0, 3))) + 1}-${Number(m[2])}`);
  const iso = [...text.matchAll(ISO_DAY)].map((m) => `${Number(m[1])}-${Number(m[2])}`);
  return [...written, ...iso];
}

function yearsIn(text: string): string[] {
  return [...text.matchAll(YEAR)].flatMap((m) => (m[2] ? [m[1]!, `${m[1]!.slice(0, 2)}${m[2]}`] : [m[1]!]));
}

const FIGURE = String.raw`\$\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:thousand|million|billion|k|m|b)\b)?`;
/** "over the second apron by $5.2M" or "$64,480 under the line". */
const GAP = new RegExp(
  String.raw`\b(?:over|above|under|below|past|exceeds?)\b((?:[^.;]|\.\d){0,60}?)\bby\s(${FIGURE})|(${FIGURE})\s(?:over|above|under|below|short of)\b(.{0,30})`,
  "gi",
);
/** A cap line, or the limit of the matching rule. The word closest to a gap tells which one it is measured from. */
const MEASURED_FROM = /(aprons?|salary cap|luxury tax|tax line|the line)|(limit|match\w*|allow\w*|outgoing|incoming|sen[dt]s?|maximum)/gi;

/** Figures a text gives as the distance to a cap line. */
function gapsToLines(text: string): string[] {
  return [...text.matchAll(GAP)].flatMap((m) => {
    const near = [...(m[1] ?? m[4] ?? "").matchAll(MEASURED_FROM)];
    const before = [...text.slice(0, m.index).matchAll(MEASURED_FROM)];
    const closest = (m[4] !== undefined ? near[0] : near.at(-1)) ?? before.at(-1);
    return closest?.[1] ? [(m[2] ?? m[3])!] : [];
  });
}

/** Everything the tools returned for this answer. */
export class Sources {
  private money: number[] = [];
  /** Values the tools give as "$X over" or "$X under" a cap line. */
  private gaps: number[] = [];
  private days = new Set<string>();
  private years: Set<string>;
  readonly verdicts: boolean[] = [];

  /** Years in the question may be repeated. Its dollar figures may not: only the tools supply those. */
  constructor(question: string) {
    this.years = new Set(yearsIn(question));
  }

  add(toolResult: string, verdict?: boolean): void {
    this.money.push(...moneyIn(toolResult).map((m) => m.value));
    this.gaps.push(...[...toolResult.matchAll(/"(\$[\d,]+) (?:over|under)"/g)].flatMap((m) => moneyIn(m[1]!)).map((m) => m.value));
    for (const d of daysIn(toolResult)) this.days.add(d);
    for (const y of yearsIn(toolResult)) this.years.add(y);
    if (verdict !== undefined) this.verdicts.push(verdict);
  }

  /** Real figures that the text gives as the distance to a cap line, though they measure something else. */
  misplaced(text: string): string[] {
    return gapsToLines(text).filter((g) => !this.gaps.some((v) => covers(moneyIn(g)[0]!, v)));
  }

  /** Figures, dates and years in the text that no tool returned. */
  unsupported(text: string): string[] {
    const money = moneyIn(text)
      .filter((m) => !this.money.some((v) => covers(m, v)))
      .map((m) => m.text);
    const days = daysIn(text).some((d) => !this.days.has(d)) ? [...text.matchAll(DAY)].map((m) => m[0]) : [];
    const years = yearsIn(text).filter((y) => !this.years.has(y));
    return [...new Set([...money, ...days, ...years])];
  }
}

/** The verdict an answer opens with, or null when it opens with something else. */
export function openingVerdict(answer: string): boolean | null {
  const m = /^\W*(not legal|illegal|legal)\b/i.exec(answer);
  return m ? m[1]!.toLowerCase() === "legal" : null;
}

/** Why a sentence can't be shown, or null when it can. */
export function problemWith(sentence: string, isFirst: boolean, sources: Sources): string | null {
  if (isFirst) {
    const said = openingVerdict(sentence);
    if (said === null && sources.verdicts.length) {
      return 'The answer must open with "Legal." or "Not legal." for the trade in the question.';
    }
    if (said !== null && !sources.verdicts.includes(said)) {
      return sources.verdicts.length
        ? `The answer opens with "${said ? "Legal" : "Not legal"}", but the engine returned the opposite verdict.`
        : "The answer opens with a verdict, but check_trade returned none.";
    }
  }
  const bad = sources.unsupported(sentence);
  if (bad.length) return `These figures or dates are not in the tool results: ${bad.join(", ")}.`;
  const misplaced = sources.misplaced(sentence);
  return misplaced.length
    ? `${misplaced.join(", ")} is not the distance to a cap line. The tool results give those distances as "over" or "under".`
    : null;
}

/** Splits streamed text into sentences, so each one is checked before it is shown. */
export class Sentences {
  private buffer = "";

  push(delta: string): string[] {
    this.buffer += delta;
    const out: string[] = [];
    for (;;) {
      const end = /[.!?:]["')]?\s+|\n+/.exec(this.buffer);
      if (!end) return out;
      const cut = end.index + end[0].length;
      out.push(this.buffer.slice(0, cut));
      this.buffer = this.buffer.slice(cut);
    }
  }

  rest(): string {
    const text = this.buffer;
    this.buffer = "";
    return text;
  }
}
