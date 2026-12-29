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
    for (const bad of ["January 15", "Jan. 15", "January 15th", "15 January", "15th of January", "2026-01-15", "1/15"]) {
      expect(s.unsupported(`Wait until ${bad}.`), bad).toEqual([bad]);
    }
    expect(s.unsupported("The data is from Dec. 29th, 2026-12-29 or 12/29/2026.")).toEqual([]);
    expect(s.unsupported("A team with 15 may not add one.")).toEqual([]);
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

  it("holds for every sentence that states a verdict on the trade", () => {
    expect(problemWith("In fact this trade is legal and passes every rule. ", false, sources("{}", false))).toContain("did not return");
    expect(problemWith("Yes. ", true, sources("{}"))).toBe(null);
    expect(problemWith("That trade is legal and the engine passes it. ", false, sources("{}"))).toContain("did not return");
    expect(problemWith("The deal is not legal. ", false, sources("{}", true))).toContain("did not return");
    expect(problemWith("Yes, the engine passes it. ", true, sources("{}"))).toContain("did not return");
    expect(problemWith("Even so, the engine passes this trade. ", false, sources("{}", false))).toContain("did not return");
    expect(problemWith("The engine rejects it on salary matching. ", false, sources("{}", false))).toBe(null);
    for (const ok of [
      "The trade is illegal because of the Stepien rule. ",
      "If Sacramento keeps its 2027 first, the trade is legal. ",
      "The question says the trade is legal, but the engine rejects it. ",
      "No change of one or two items makes this trade legal. ",
    ]) {
      expect(problemWith(ok, false, sources('{"year":"2027"}', false)), ok).toBe(null);
    }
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

  it("keeps a date and a label with the figure they belong to", () => {
    const s = new Sentences();
    expect(s.push("Wait until Jan. 15 for that. The distance to the second apron: $5 over. Next")).toEqual([
      "Wait until Jan. 15 for that. ",
      "The distance to the second apron: $5 over. ",
    ]);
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

  it("must belong to the line that the text names", () => {
    const gsw = sources('{"distance_to_lines":{"salary_cap":"$56,723,432 over","first_apron":"$12,323,432 over","second_apron":"$347,568 under"}}');
    expect(gsw.misplaced("The Warriors are $347,568 under the first apron.")).toEqual(["$347,568 under"]);
    expect(gsw.misplaced("They are over the second apron by $12.3M.")).toEqual(["$12.3M over"]);
    expect(gsw.misplaced("They are $12,323,432 over the first apron and $347,568 under the first apron.")).toEqual(["$347,568 under"]);
    expect(gsw.misplaced("They are $12,323,432 over the first apron, $347,568 under the second apron and over the cap by $56.7M.")).toEqual([]);
    expect(s.misplaced("New York's distance to the second apron: $16,233,512 over.")).toEqual(["$16,233,512 over"]);
  });

  it("is not confused with the amount over the matching limit", () => {
    expect(s.misplaced("Salary matching (second apron) is over by $16,233,512.")).toEqual([]);
    expect(s.misplaced("That is over the salary-matching limit by $16.2M.")).toEqual([]);
    expect(s.misplaced("Teams above the second apron can take back 100% of outgoing salary, and this is over that limit by $16,233,512.")).toEqual([]);
    expect(s.misplaced("New York finishes at $221,686,000, over the second apron.")).toEqual([]);
    expect(s.misplaced("The hard cap at the first apron leaves $390,548 of headroom.")).toEqual([]);
  });
});
