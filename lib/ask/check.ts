/**
 * Checks on the answer text. Claude writes the explanation, so code reads each
 * sentence before the visitor does: every dollar figure and date must occur in
 * a tool result of the same answer, a distance must belong to the cap line and
 * the side of it that a tool gave, and a verdict must be one the engine returned.
 */

const UNIT: Record<string, number> = { dollars: 1, k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };

/** "$48,967,380", "$49.0M", "49.5 million", "49.5M", "12,345,678". Not "125%", "2027" or "15 players". */
const MONEY =
  /\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s?(thousand|million|billion|k|m|b)\b)?|\b(\d{1,3}(?:,\d{3})+)\b|\b(\d+(?:\.\d+)?)\s?(thousand|million|billion|dollars|k|m|b)\b/gi;

/** "fifty million". Code can't compare it, so the answer must use digits. */
const MONEY_IN_WORDS =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\s(?:thousand|million|billion)\b/gi;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH = `(${MONTHS.join("|")}|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)`;
/** "January 15", "Jan. 15th". */
const MONTH_DAY = new RegExp(String.raw`\b${MONTH}\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b`, "gi");
/** "15 January". The capital letter keeps "15 may not" out. */
const DAY_MONTH = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}\b`, "g");
/** "2026-01-15", "1/15", "1/15/2026". */
const DIGIT_DATE = /\b(?:20\d\d-(\d\d)-(\d\d)|(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?)\b/g;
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

/** Dates in a text, as written and as "month-day". */
function datesIn(text: string): { text: string; day: string }[] {
  const month = (name: string) => MONTHS.findIndex((m) => m.slice(0, 3).toLowerCase() === name.slice(0, 3).toLowerCase()) + 1;
  return [
    ...[...text.matchAll(MONTH_DAY)].map((m) => ({ text: m[0], day: `${month(m[1]!)}-${Number(m[2])}` })),
    ...[...text.matchAll(DAY_MONTH)].map((m) => ({ text: m[0], day: `${month(m[2]!)}-${Number(m[1])}` })),
    ...[...text.matchAll(DIGIT_DATE)].map((m) => ({ text: m[0], day: `${Number(m[1] ?? m[3])}-${Number(m[2] ?? m[4])}` })),
  ];
}

function yearsIn(text: string): string[] {
  return [...text.matchAll(YEAR)].flatMap((m) => (m[2] ? [m[1]!, `${m[1]!.slice(0, 2)}${m[2]}`] : [m[1]!]));
}

const FIGURE = String.raw`\$\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:thousand|million|billion|k|m|b)\b)?`;
const SIDE = String.raw`(?:over|above|past|exceeds?|under|below|short of)`;
/** "over the second apron by $5.2M" or "$64,480 under the line". */
const GAP = new RegExp(String.raw`\b(${SIDE}\b(?:[^.;]|\.\d){0,60}?)\bby\s(${FIGURE})|(${FIGURE})\s(?=(${SIDE}\b.{0,30}))`, "gi");
/**
 * A cap line, named as in the tool results, or the limit of the matching rule.
 * The one closest to a gap tells what the gap is measured from.
 */
const MEASURED_FROM = new RegExp(
  [
    String.raw`(?<first_apron>first[- ]apron)`,
    String.raw`(?<second_apron>second[- ]apron)`,
    String.raw`(?<salary_cap>salary cap|the cap\b(?! sheet))`,
    String.raw`(?<luxury_tax>luxury tax|tax line)`,
    String.raw`(?<salary_floor>salary floor)`,
    String.raw`(?<some_line>aprons?|the line)`,
    String.raw`limit|match\w*|allow\w*|outgoing|incoming|sen[dt]s?|maximum`,
  ].join("|"),
  "gi",
);

interface Gap extends Money {
  side: "over" | "under";
  /** Missing when the text says only "the line" or "the apron". */
  line?: string;
}

/** Figures a text gives as the distance to a cap line, with the line and the side of it that the text names. */
export function gapsToLines(text: string): Gap[] {
  return [...text.matchAll(GAP)].flatMap((m) => {
    const words = (m[1] ?? m[4])!;
    const near = [...words.matchAll(MEASURED_FROM)];
    // The engine's headline "Salary matching (second apron) is over by $X" is about the matching limit.
    const before = [...text.slice(0, m.index).replace(/\([^)]*\)/g, "").matchAll(MEASURED_FROM)];
    // The words next to the figure count: "not over the apron, but under it by $5.2M" is a figure under the line.
    const next = m[4] !== undefined ? 0 : -1;
    const names = (near.at(next) ?? before.at(-1))?.groups ?? {};
    const line = Object.keys(names).find((k) => names[k]);
    if (!line) return [];
    const side = [...words.matchAll(new RegExp(SIDE, "gi"))].at(next)![0];
    return [{ ...moneyIn((m[2] ?? m[3])!)[0]!, side: /under|below|short/i.test(side) ? "under" : "over", ...(line === "some_line" ? {} : { line }) }];
  });
}

/** Everything the tools returned for this answer. */
export class Sources {
  private money: number[] = [];
  /** Values the tools give as "$X over" or "$X under" a cap line. */
  private gaps: { line: string; value: number; side: string }[] = [];
  private days = new Set<string>();
  private years: Set<string>;
  readonly verdicts: boolean[] = [];

  /** Years in the question may be repeated. Its dollar figures may not: only the tools supply those. */
  constructor(question: string) {
    this.years = new Set(yearsIn(question));
  }

  add(toolResult: string, verdict?: boolean): void {
    this.money.push(...moneyIn(toolResult).map((m) => m.value));
    for (const [, line, amount, side] of toolResult.matchAll(/"(\w+)":"(\$[\d,]+) (over|under)"/g)) {
      this.gaps.push({ line: line!, value: moneyIn(amount!)[0]!.value, side: side! });
    }
    for (const d of datesIn(toolResult)) this.days.add(d.day);
    for (const y of yearsIn(toolResult)) this.years.add(y);
    if (verdict !== undefined) this.verdicts.push(verdict);
  }

  /** Real figures that the text gives as the distance to a cap line, though they belong to something else, another line or the other side. */
  misplaced(text: string): string[] {
    return gapsToLines(text)
      .filter((g) => !this.gaps.some((v) => covers(g, v.value) && g.side === v.side && (!g.line || g.line === v.line)))
      .map((g) => `${g.text} ${g.side}`);
  }

  /** Figures, dates and years in the text that no tool returned. */
  unsupported(text: string): string[] {
    const money = moneyIn(text)
      .filter((m) => !this.money.some((v) => covers(m, v)))
      .map((m) => m.text);
    const days = datesIn(text)
      .filter((d) => !this.days.has(d.day))
      .map((d) => d.text);
    const years = yearsIn(text).filter((y) => !this.years.has(y));
    const inWords = [...text.matchAll(MONEY_IN_WORDS)].map((m) => m[0]);
    return [...new Set([...money, ...inWords, ...days, ...years])];
  }
}

/** The verdict an answer opens with, or null when it opens with something else. */
export function openingVerdict(answer: string): boolean | null {
  const m = /^\W*(not legal|illegal|legal)\b/i.exec(answer);
  return m ? m[1]!.toLowerCase() === "legal" : null;
}

/** "This trade is legal" or "the engine passes it", anywhere in a sentence. */
const TRADE = "(?:this|that|the) (?:trade|deal|swap|move)";
const CLAIM = new RegExp(
  String.raw`\b${TRADE} (?:is|would be) (?:\w+ly )?(?:(?<yes>legal)|not legal|illegal)\b|\bengine (?:(?<passes>passes|approves|allows)|rejects|blocks) (?:it|${TRADE})\b`,
  "i",
);
/** Words of a sentence about another version of the trade, or about what the question says. */
const NOT_THIS_TRADE = /\b(if|when|once|with|without|unless|whether|after|version|change|instead|question|premise|claim|sa(?:y|ys|id)|ask(?:s|ed)?|call(?:s|ed)?)\b/i;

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
  const claim = CLAIM.exec(sentence);
  if (claim && !NOT_THIS_TRADE.test(sentence) && !sources.verdicts.includes(!!(claim.groups!.yes ?? claim.groups!.passes))) {
    return `The answer says "${claim[0]}", but the engine did not return that verdict.`;
  }
  const bad = sources.unsupported(sentence);
  if (bad.length) return `These figures or dates are not in the tool results: ${bad.join(", ")}.`;
  const misplaced = sources.misplaced(sentence);
  return misplaced.length
    ? `The tool results do not give ${misplaced.join(", ")} as the distance to that cap line. Copy each distance with its own line and its "over" or "under".`
    : null;
}

/** Splits streamed text into sentences, so each one is checked before it is shown. */
export class Sentences {
  private buffer = "";

  push(delta: string): string[] {
    this.buffer += delta;
    const out: string[] = [];
    for (;;) {
      // "Jan. 15" and "to the second apron: $5 over" stay whole, so that the checks see both halves.
      const end = /(?<!\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec))[.!?]["')]?\s+|\n+/i.exec(this.buffer);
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
