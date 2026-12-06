import { describe, it, expect } from "vitest";
import { calculatePorting, type PortingInput } from "../portingAssistEngine";
import { buildWhatsAppExplanation, joinNames, UNDERWRITING_DISCLAIMER } from "../portingExplanation";

const base = (over: Partial<PortingInput> = {}): PortingInput => ({
  currentPolicyYear: 5,
  joinedInPolicyYear: 1,
  sumInsuredSteps: [{ fromPolicyYear: 1, baseSumInsured: 1000000 }],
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
    expect(t).toContain("base cover of ₹10 lakh and an accrued bonus of ₹5 lakh, giving you a total eligible cover of ₹15 lakh");
    expect(t).toContain("Under the recommended *HDFC ERGO Optima Secure* and *Care Supreme* policies, with a sum insured of ₹25 lakh, ₹15 lakh will be eligible");
    expect(t).toContain("The remaining ₹10 lakh is additional cover");
    expect(t).toContain("*1. Initial waiting period – 30 days*");
    expect(t).toContain("*2. Specific illness waiting period – 2 years*");
    expect(t).toContain("*3. Pre-existing diseases*\nNo pre-existing diseases have been reported.");
    expect(t.trim().endsWith(UNDERWRITING_DISCLAIMER)).toBe(true);
    expect(t).not.toContain("**");
  });

  it("no bonus, one plan, no additional cover", () => {
    const t = msg([{ label: "Self", input: base({ accruedBonus: 0, newSumInsured: 1000000 }) }], ["Care Supreme"]);
    expect(t).not.toMatch(/bonus/i);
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
});

describe("WhatsApp explanation – earlier cover after a reduction", () => {
  it("describes the next ₹2L held earlier separately from the eligible and new cover", async () => {
    const { calculatePorting } = await import("../portingAssistEngine");
    const { buildWhatsAppExplanation } = await import("../portingExplanation");
    const L = 1_00_000;
    const r = calculatePorting({
      currentPolicyYear: 7,
      sumInsuredSteps: [
        { fromPolicyYear: 1, baseSumInsured: 5 * L },
        { fromPolicyYear: 3, baseSumInsured: 3 * L },
      ],
      accruedBonus: L,
      newSumInsured: 10 * L,
      newPlanWaiting: { initialDays: 30, specificIllnessYears: 2, pedYears: 3 },
      illnesses: [],
      peds: [{ id: "a", name: "Hashimoto's thyroiditis", declaredInPolicyYear: 1 }],
    });
    const text = buildWhatsAppExplanation([{ label: "Father", result: r }], { planNames: ["Care Supreme"] });
    expect(text).toContain("Of the remaining ₹6 lakh of additional cover, ₹2 lakh is cover you held earlier");
    expect(text).toContain("One more year of waiting period applies to the next ₹2 lakh, which you held earlier.");
    expect(text).toContain("A fresh 3-year waiting period will apply to the remaining ₹4 lakh of additional cover.");
    expect(text).not.toMatch(/credit/i);
  });
});
