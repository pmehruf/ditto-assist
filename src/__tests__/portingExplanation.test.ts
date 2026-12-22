import { describe, it, expect } from "vitest";
import { calculatePorting, type PortingInput } from "../portingAssistEngine";
import { buildWhatsAppExplanation, joinNames, UNDERWRITING_DISCLAIMER } from "../portingExplanation";

const base = (over: Partial<PortingInput> = {}): PortingInput => ({
  currentPolicyYear: 5,
  joinedInPolicyYear: 1,
  baseSumInsured: 1000000,
  accruedBonus: 500000,
  newSumInsured: 2500000,
  newPlanWaiting: { initialDays: 30, specificIllnessYears: 2, pedYears: 3 },
  illnesses: [],
  peds: [],
  ...over,
});
const msg = (members: { label: string; input: PortingInput }[], planNames = ["HDFC ERGO Optima Secure", "Care Supreme"]) =>
  buildWhatsAppExplanation(members.map((m) => ({ label: m.label, result: calculatePorting(m.input) })), { planNames });

describe("WhatsApp porting explanation", () => {
  it("covers bonus, two plans, additional cover, and ends with the disclaimer", () => {
    const t = msg([{ label: "Self", input: base() }]);
    expect(t.startsWith("Your current policy has a base cover")).toBe(true);
    expect(t).not.toContain("Portability Summary");
    expect(t).toContain("base cover of ₹10 lakh and an accumulated bonus of ₹5 lakh, giving you a total eligible cover of ₹15 lakh");
    expect(t).toContain("Under the recommended *HDFC ERGO Optima Secure* and *Care Supreme* policies, with a sum insured of ₹25 lakh, ₹15 lakh will be eligible");
    expect(t).toContain("The remaining ₹10 lakh is additional cover");
    expect(t).toContain("*1. Initial waiting period – 30 days*");
    expect(t).toContain("*2. Specific illness waiting period – 2 years*");
    expect(t).toContain("*3. Pre-existing diseases*\nNo pre-existing diseases have been reported.");
    expect(t.trim().endsWith(UNDERWRITING_DISCLAIMER)).toBe(true);
    // One blank line between paragraphs and between sections, none inside a section.
    expect(t).toContain("₹15 lakh.\n\nUnder the recommended");
    expect(t).toContain("will apply.\n\n*1. Initial waiting period");
    expect(t).toContain("\n\n*2. Specific illness waiting period");
    expect(t).toContain("\n\n" + UNDERWRITING_DISCLAIMER);
    expect(t).not.toContain("\n\n\n");
    expect(t).not.toContain("**");
  });

  it("no bonus, one plan, no additional cover", () => {
    const t = msg([{ label: "Self", input: base({ accruedBonus: 0, newSumInsured: 1000000 }) }], ["Care Supreme"]);
    expect(t.replace(UNDERWRITING_DISCLAIMER, "")).not.toMatch(/bonus/i); // the fixed disclaimer mentions bonus
    expect(t).toContain("Under the recommended *Care Supreme* policy,");
    expect(t).toContain("the entire cover will be eligible");
    expect(t).not.toMatch(/additional cover/);
  });

  it("groups members with the same specific-illness outcome and lists PEDs per member", () => {
    const t = msg([
      { label: "Self", input: base({ peds: [{ id: "a", name: "Diabetes", declaredInPolicyYear: 1 }, { id: "b", name: "hypertension", declaredInPolicyYear: null }] }) },
      { label: "Spouse", input: base({ joinedInPolicyYear: 4, peds: [{ id: "c", name: "Cataract", declaredInPolicyYear: 4 }] }) },
      { label: "Daughter", input: base() },
    ]);
    expect(t).toContain("• *Self and Daughter*: The waiting period is completed for the existing eligible cover.");
    expect(t).toContain("• *Spouse*: One more year of waiting period applies to the existing eligible cover.");
    expect(t).toContain("*Self*\n• *Diabetes:* The waiting period is completed for the existing eligible cover. A fresh 3-year waiting period will apply to the additional cover.");
    expect(t).toContain("• *hypertension:* A fresh 3-year waiting period applies to the full cover of ₹25 lakh.");
    expect(t).toContain("*Spouse*\n• *Cataract:* Two more years of waiting period apply to the existing eligible cover.");
    expect(t).toContain("*Daughter*\nNo pre-existing diseases have been reported.");
  });

  it("joins names naturally", () => {
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A and B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
  });
  it("lower new cover: waiting periods for the remaining amount don't carry over (trainer wording, 17 Dec 2026)", () => {
    const t = msg([{ label: "Self", input: base({ accruedBonus: 0, newSumInsured: 500000 }) }]);
    expect(t).toContain("As you opted for a cover less than your eligible cover, the waiting periods for the remaining ₹5 lakh will not carry over.");
    expect(t).not.toContain("is not carried over");
  });
});
