import { describe, it, expect } from "vitest";
import {
  calculatePorting,
  validatePortingInput,
  buildCustomerExplanation,
  formatInr,
  groupByRemaining,
  type PortingInput,
} from "../portingAssistEngine";

const L = 1_00_000;

const base = (over: Partial<PortingInput> = {}): PortingInput => ({
  currentPolicyYear: 4,
  sumInsuredSteps: [{ fromPolicyYear: 1, baseSumInsured: 10 * L }],
  accruedBonus: 0,
  newSumInsured: 10 * L,
  newPlanWaiting: { initialDays: 30, specificIllnessYears: 2, pedYears: 3 },
  existingPlanWaiting: {},
  illnesses: [],
  peds: [],
  ...over,
});

const remainingByAmount = (rows: { amount: number; remainingYears: number }[]) =>
  groupByRemaining(rows as never).map((g) => [g.amount / L, g.remainingYears]);

describe("Porting Assist – concept note examples", () => {
  it("Example 1: same SI, no bonus — whole ₹10L carries credit", () => {
    const r = calculatePorting(base({ peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 1 }] }));
    expect(r.completedYears).toBe(3);
    expect(r.eligibleAmount).toBe(10 * L);
    expect(r.enhancedAmount).toBe(0);
    expect(remainingByAmount(r.peds[0].rows)).toEqual([[10, 0]]);
  });

  it("Example 2: ₹10L → ₹20L, no bonus — ₹10L completed, ₹10L fresh 3 years", () => {
    const r = calculatePorting(base({ newSumInsured: 20 * L, peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 1 }] }));
    expect(r.carriedAmount).toBe(10 * L);
    expect(r.enhancedAmount).toBe(10 * L);
    expect(remainingByAmount(r.peds[0].rows)).toEqual([[10, 0], [10, 3]]);
  });

  it("Example 3 / worked example 8: ₹10L + ₹5L bonus → ₹20L — ₹15L credit, ₹5L fresh", () => {
    const r = calculatePorting(base({ accruedBonus: 5 * L, newSumInsured: 20 * L, peds: [{ id: "a", name: "Asthma", declaredInPolicyYear: 1 }] }));
    expect(r.eligibleAmount).toBe(15 * L);
    expect(r.carriedAmount).toBe(15 * L);
    expect(r.enhancedAmount).toBe(5 * L);
    expect(remainingByAmount(r.peds[0].rows)).toEqual([[15, 0], [5, 3]]);
  });

  it("Section 4 table: 1/2/3 completed years leave 2/1/0 of a 3-year PED wait", () => {
    for (const [year, left] of [[2, 2], [3, 1], [4, 0]] as const) {
      const r = calculatePorting(base({ currentPolicyYear: year, peds: [{ id: "a", name: "BP", declaredInPolicyYear: 1 }] }));
      expect(r.peds[0].rows[0].remainingYears).toBe(left);
    }
  });

  it("Longer wait in new plan: 2 served against 3 required leaves 1 and is flagged", () => {
    const r = calculatePorting(
      base({ currentPolicyYear: 3, existingPlanWaiting: { pedYears: 2 }, peds: [{ id: "a", name: "Thyroid", declaredInPolicyYear: 1 }] }),
    );
    expect(r.peds[0].rows[0].remainingYears).toBe(1);
    expect(r.peds[0].longerByYears).toBe(1);
    expect(buildCustomerExplanation(r)).toMatch(/longer than your current plan's 2 years/);
  });
});

describe("Porting Assist – owner's calculation rules", () => {
  it("each PED uses its own declaration year, not the inception year", () => {
    const r = calculatePorting(
      base({
        currentPolicyYear: 5,
        peds: [
          { id: "a", name: "Diabetes", declaredInPolicyYear: 1 },
          { id: "b", name: "Hypertension", declaredInPolicyYear: 3 },
          { id: "c", name: "Asthma", declaredInPolicyYear: null },
        ],
      }),
    );
    expect(r.peds.map((p) => p.rows[0].remainingYears)).toEqual([0, 1, 3]);
    expect(r.peds.map((p) => p.yearsSinceDeclaration)).toEqual([4, 2, null]);
  });

  it("an SI increase only gets credit from the year it became effective", () => {
    const r = calculatePorting(
      base({
        currentPolicyYear: 4,
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 3, baseSumInsured: 10 * L },
        ],
        newSumInsured: 15 * L,
        peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 1 }],
      }),
    );
    expect(r.portions.map((p) => [p.kind, p.amount / L, p.completedYears])).toEqual([
      ["base", 5, 3],
      ["base", 5, 1],
      ["enhanced", 5, 0],
    ]);
    expect(remainingByAmount(r.peds[0].rows)).toEqual([[5, 0], [5, 2], [5, 3]]);
    expect(remainingByAmount(r.specificGeneral.rows)).toEqual([[5, 0], [5, 1], [5, 2]]);
  });

  it("a decrease gives up the newest money first", () => {
    const r = calculatePorting(
      base({
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 2, baseSumInsured: 10 * L },
          { fromPolicyYear: 3, baseSumInsured: 7 * L },
        ],
        newSumInsured: 7 * L,
      }),
    );
    expect(r.portions.map((p) => [p.amount / L, p.effectiveFromPolicyYear])).toEqual([
      [5, 1],
      [2, 2],
    ]);
  });

  it("bonus takes the credit of the newest base portion", () => {
    const r = calculatePorting(
      base({
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 3, baseSumInsured: 10 * L },
        ],
        accruedBonus: 2 * L,
        newSumInsured: 12 * L,
      }),
    );
    expect(r.portions.find((p) => p.kind === "bonus")?.completedYears).toBe(1);
  });

  it("a lower new SI carries the oldest money first", () => {
    const r = calculatePorting(
      base({
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 3, baseSumInsured: 10 * L },
        ],
        accruedBonus: 5 * L,
        newSumInsured: 8 * L,
      }),
    );
    expect(r.enhancedAmount).toBe(0);
    expect(r.notCarriedAmount).toBe(7 * L);
    expect(r.portions.map((p) => [p.amount / L, p.completedYears])).toEqual([
      [5, 3],
      [3, 1],
    ]);
  });

  it("PED override replaces years-since-declaration but stays capped by the portion", () => {
    const r = calculatePorting(
      base({
        currentPolicyYear: 4,
        newSumInsured: 15 * L,
        peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 3, override: { creditYears: 5, reason: "Insurer letter ABC/123" } }],
      }),
    );
    // Declared Year 3 would give 1 year; override says 5, capped at 3 held years.
    expect(remainingByAmount(r.peds[0].rows)).toEqual([[10, 0], [5, 3]]);
    expect(r.peds[0].override?.reason).toBe("Insurer letter ABC/123");
  });

  it("an override is refused and ignored for a PED disclosed at porting", () => {
    const input = base({ currentPolicyYear: 4, newSumInsured: 15 * L, peds: [{ id: "a", name: "Asthma", declaredInPolicyYear: null, override: { creditYears: 2, reason: "Letter" } }] });
    expect(validatePortingInput(input).some((e) => e.includes("can't be used for a PED disclosed at porting"))).toBe(true);
    expect(() => calculatePorting(input)).toThrow(/disclosed at porting/);
  });

  it("override can also reduce credit", () => {
    const r = calculatePorting(base({ peds: [{ id: "a", name: "X", declaredInPolicyYear: 1, override: { creditYears: 1, reason: "Insurer recognises 1 year" } }] }));
    expect(r.peds[0].rows[0].remainingYears).toBe(2);
  });

  it("named illnesses use their own waiting period", () => {
    const r = calculatePorting(
      base({ currentPolicyYear: 3, illnesses: [{ id: "c", name: "Cataract", waitingYears: 4, existingPlanWaitingYears: 2 }] }),
    );
    expect(r.specificGeneral.rows[0].remainingYears).toBe(0);
    expect(r.specificNamed[0].rows[0].remainingYears).toBe(2);
    expect(r.specificNamed[0].longerByYears).toBe(2);
  });

  it("initial waiting period stays in days and is never turned into years", () => {
    const r = calculatePorting(
      base({
        currentPolicyYear: 3,
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 3, baseSumInsured: 10 * L },
        ],
        newSumInsured: 12 * L,
      }),
    );
    expect(r.initialWaitingDays).toBe(30);
    expect(r.initialRows.map((x) => x.status)).toEqual(["prior_cover", "confirm", "fresh"]);
  });

  it("Year 1 means 0 completed years: everything is fresh", () => {
    const r = calculatePorting(base({ currentPolicyYear: 1, peds: [{ id: "a", name: "X", declaredInPolicyYear: 1 }] }));
    expect(r.completedYears).toBe(0);
    expect(r.peds[0].rows[0].status).toBe("fresh");
    expect(r.specificGeneral.rows[0].remainingYears).toBe(2);
  });
});

describe("Porting Assist – validation and text", () => {
  it("rejects bad input with plain messages", () => {
    const errs = validatePortingInput(
      base({
        currentPolicyYear: 3,
        sumInsuredSteps: [{ fromPolicyYear: 2, baseSumInsured: 0 }],
        newSumInsured: 0,
        peds: [
          { id: "a", name: "", declaredInPolicyYear: 5 },
          { id: "b", name: "Y", declaredInPolicyYear: 1, override: { creditYears: 2, reason: " " } },
        ],
      }),
    );
    expect(errs.join(" ")).toMatch(/start from Policy Year 1/);
    expect(errs.join(" ")).toMatch(/New plan sum insured/);
    expect(errs.join(" ")).toMatch(/PED 1 needs a name/);
    expect(errs.join(" ")).toMatch(/after the current policy year/);
    expect(errs.join(" ")).toMatch(/reason or reference/);
    expect(() => calculatePorting(base({ newSumInsured: 0 }))).toThrow();
  });

  it("formats rupees the Indian way", () => {
    expect(formatInr(15 * L)).toBe("₹15 lakh");
    expect(formatInr(150 * L)).toBe("₹1.5 crore");
    expect(formatInr(75000)).toBe("₹75,000");
  });

  it("explains the worked example in plain words", () => {
    const r = calculatePorting(base({ accruedBonus: 5 * L, newSumInsured: 20 * L, peds: [{ id: "a", name: "Asthma", declaredInPolicyYear: 1 }] }));
    const text = buildCustomerExplanation(r, { newPlanName: "Optima Secure" });
    expect(text).toContain("up to ₹15 lakh (₹10 lakh sum insured + ₹5 lakh accrued bonus)");
    expect(text).toContain("the extra ₹5 lakh is new (enhanced) cover");
    expect(text).toContain("Asthma – pre-existing condition (3 years): already served on ₹15 lakh; 3 years to serve on ₹5 lakh.");
  });
});

describe("Porting Assist – person added to the policy later", () => {
  it("counts credit only from the year the person joined", () => {
    const r = calculatePorting(
      base({ currentPolicyYear: 5, joinedInPolicyYear: 3, peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 3 }] }),
    );
    expect(r.completedYears).toBe(2);
    expect(r.portions[0].completedYears).toBe(2);
    expect(r.portions[0].label).toBe("Original sum insured (from Year 3)");
    expect(r.peds[0].rows[0].remainingYears).toBe(1);
    expect(buildCustomerExplanation(r)).toContain("By the porting renewal you will have served 2 years under your current policy");
  });

  it("an increase before joining is treated as from the join year", () => {
    const r = calculatePorting(
      base({
        currentPolicyYear: 5,
        joinedInPolicyYear: 3,
        sumInsuredSteps: [
          { fromPolicyYear: 1, baseSumInsured: 5 * L },
          { fromPolicyYear: 2, baseSumInsured: 10 * L },
          { fromPolicyYear: 4, baseSumInsured: 15 * L },
        ],
        newSumInsured: 15 * L,
      }),
    );
    expect(r.portions.map((p) => [p.amount / L, p.completedYears])).toEqual([
      [10, 2],
      [5, 1],
    ]);
  });

  it("rejects a PED declared before the person joined", () => {
    expect(validatePortingInput(base({ joinedInPolicyYear: 3, peds: [{ id: "a", name: "X", declaredInPolicyYear: 2 }] })).join(" ")).toMatch(/before this person joined/);
  });
});
