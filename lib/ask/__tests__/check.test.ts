import { describe, expect, it } from "vitest";
import { Sentences, Sources, openingVerdict, problemWith } from "../check";

const sources = (tool: string, verdict?: boolean, question = "") => {
  const s = new Sources(question);
  s.add(tool, verdict);
  return s;
};

describe("figures in an answer", () => {
  const s = sources('{"data_as_of":"2026-12-29","salary":{"2026-27":"$48,967,380"},"cap":"$209.0M","note":"until December 15"}');

  it("accepts the exact figure and an honest rounding of it", () => {
    for (const ok of ["$48,967,380", "$49.0M", "$48.97 million", "$49M", "48,967,380", "$209.0M", "$209M"]) {
      expect(s.unsupported(`He earns ${ok} this season.`), ok).toEqual([]);
    }
  });

  it("rejects any other figure, however it is written", () => {
    for (const bad of ["$48,967,381", "$48.9M", "$50M", "$49.1 million", "48,000,000", "51 million", "$5", "77.7M", "77777777 dollars", "seventy-seven million dollars"]) {
      expect(s.unsupported(`He earns ${bad} this season.`), bad).not.toEqual([]);
    }
  });

  it("does not read percentages, counts or picks as money", () => {
    expect(s.unsupported("The limit is 125% of salary, for 15 players, with 3 two-way spots.")).toEqual([]);
  });

  it("checks dates and years, and lets an answer repeat a year from the question", () => {
    expect(s.unsupported("The data is from December 29, 2026.")).toEqual([]);
    expect(s.unsupported("Wait until December 15.")).toEqual([]);
    expect(s.unsupported("Wait until January 15.")).toEqual(["January 15"]);
    expect(s.unsupported("The 2029 first is gone.")).toEqual(["2029"]);
    expect(sources("{}", undefined, "Can they send a 2029 first?").unsupported("The 2029 first is gone.")).toEqual([]);
  });

  it("does not accept a dollar figure only because the question states it", () => {
    expect(sources("{}", undefined, "Does he earn $5,000,000?").unsupported("He earns $5,000,000.")).toEqual(["$5,000,000"]);
  });
});

describe("the opening verdict", () => {
  it("reads legal and not legal", () => {
    expect(openingVerdict("Legal. It works.")).toBe(true);
    expect(openingVerdict("Legal as asked: it works.")).toBe(true);
    expect(openingVerdict("**Not legal.** It fails.")).toBe(false);
    expect(openingVerdict("Illegal.")).toBe(false);
    expect(openingVerdict("The legal limit is high.")).toBe(null);
  });

  it("must match the engine", () => {
    expect(problemWith("Legal. ", true, sources("{}", true))).toBe(null);
    expect(problemWith("Legal. ", true, sources("{}", false))).toContain("opposite");
    expect(problemWith("Not legal. ", true, sources("{}", true))).toContain("opposite");
  });

  it("is required after check_trade and refused without it", () => {
    expect(problemWith("The Lakers can do this. ", true, sources("{}", true))).toContain("must open");
    expect(problemWith("Legal. ", true, sources("{}"))).toContain("check_trade returned none");
    expect(problemWith("The Lakers are a taxpayer. ", true, sources("{}"))).toBe(null);
  });
});

describe("sentence splitting", () => {
  it("never cuts a figure and loses no text", () => {
    const s = new Sentences();
    const text = "Legal. The Lakers send $41.2M and take $49.0M. That hard-caps them.\n- One\n- Two";
    const parts = (text.match(/[\s\S]{1,4}/g) ?? []).flatMap((p) => s.push(p));
    parts.push(s.rest());
    expect(parts.join("")).toBe(text);
    expect(parts).toContain("The Lakers send $41.2M and take $49.0M. ");
  });
});

describe("a distance to a cap line", () => {
  // Taken from real answers: Monk for McBride leaves the Knicks $16,233,512 over the matching limit and $15,424,165 over the second apron.
  const s = sources('{"over_by":"$16,233,512","after_the_trade":{"first_apron":"$28,095,165 over","second_apron":"$15,424,165 over"},"apron":"$221,686,000","allowed":"$3,956,523"}');

  it("must be one that a tool gave as such", () => {
    expect(s.misplaced("That puts NYK over the apron by $16,233,512.")).toEqual(["$16,233,512 over"]);
    expect(s.misplaced("It would finish against a second-apron line of $221,686,000, which is $16.2M over.")).toEqual(["$16.2M over"]);
    expect(s.misplaced("They end $16,233,512 above the second apron.")).toEqual(["$16,233,512 over"]);
    expect(s.misplaced("That puts NYK over the second apron by $15,424,165.")).toEqual([]);
    expect(s.misplaced("They end $15.4M above the second apron.")).toEqual([]);
  });

  it("must be on the side of the line that the tool gave", () => {
    const cle = sources('{"distance_to_lines":{"luxury_tax":"$8,541,955 over","first_apron":"$45,045 under"}}');
    expect(cle.misplaced("The Cavaliers are $45,045 over the first apron.")).toEqual(["$45,045 over"]);
    expect(cle.misplaced("They exceed the first apron by $45,045.")).toEqual(["$45,045 over"]);
    expect(cle.misplaced("They are $8.5M below the tax line.")).toEqual(["$8.5M under"]);
    expect(cle.misplaced("The Cavaliers are $45,045 under the first apron, and $8.5M over the luxury tax.")).toEqual([]);
    expect(cle.misplaced("They are not over the first apron, but under it by $45,045.")).toEqual([]);
    expect(cle.misplaced("That is $45,045 short of the first apron.")).toEqual([]);
  });

  it("is not confused with the amount over the matching limit", () => {
    expect(s.misplaced("That is over the salary-matching limit by $16.2M.")).toEqual([]);
    expect(s.misplaced("Teams above the second apron can take back 100% of outgoing salary, and this is over that limit by $16,233,512.")).toEqual([]);
    expect(s.misplaced("New York finishes at $221,686,000, over the second apron.")).toEqual([]);
    expect(s.misplaced("The hard cap at the first apron leaves $390,548 of headroom.")).toEqual([]);
  });
});
