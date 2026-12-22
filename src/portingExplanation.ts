/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Customer message for Porting Assist, ready to paste into WhatsApp.
//
// Built only from the calculated results (src/portingAssistEngine.ts): no
// amount, waiting period or remaining time is worked out here. Each part of
// the message is chosen from what the result actually contains (bonus or
// not, extra cover or not, one plan or two, one member or several, PEDs or
// none), then written as whole sentences. WhatsApp bold uses single
// asterisks (*text*).

import { formatInr, groupByRemaining, type PortingResult, type WaitingItemResult } from "./portingAssistEngine";

export interface ExplanationMember {
  /** Display name, e.g. "Self", "Son 1". */
  label: string;
  result: PortingResult;
}

/** Owner's disclaimer + note wording (22 Dec 2026), shared by the image and the WhatsApp message. */
export const PORTING_DISCLAIMER_TEXT = "Policy issuance is subject to the insurer's underwriting assessment and applicable terms.";
export const PORTING_BONUS_NOTE_TEXT = "Consideration of bonus supported by a renewal notice is subject to the insurer's underwriting discretion.";
export const UNDERWRITING_DISCLAIMER = `*Disclaimer:* ${PORTING_DISCLAIMER_TEXT}\n*Note:* ${PORTING_BONUS_NOTE_TEXT}`;

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const numWord = (n: number) => (Number.isInteger(n) && n >= 0 && n <= 10 ? NUMBER_WORDS[n] : String(n));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const bold = (s: string) => `*${s}*`;

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  const n = names.filter((x) => x.trim()).map((x) => x.trim());
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** "a fresh 3-year waiting period". */
const freshPeriod = (years: number) => `a fresh ${years}-year waiting period`;

/** "One more year of waiting period applies" / "Two more years of waiting period apply". */
const moreYears = (years: number) => (years === 1 ? "one more year of waiting period applies" : `${numWord(years)} more years of waiting period apply`);

/**
 * What one waiting period means for one member, as one or two sentences.
 * The eligible (existing) cover is described first, then the additional cover.
 */
export function itemOutcome(item: WaitingItemResult): string {
  const w = item.waitingYears;
  const carried = item.rows.filter((r) => r.portionKind !== "enhanced" && r.amount > 0);
  const extra = item.rows.filter((r) => r.portionKind === "enhanced" && r.amount > 0);
  const allFresh = item.rows.length > 0 && item.rows.every((r) => r.creditYears === 0 && r.remainingYears > 0);

  if (allFresh && carried.length > 0) {
    const total = item.rows.reduce((s, r) => s + r.amount, 0);
    return `${cap(freshPeriod(w))} applies to the full cover of ${formatInr(total)}.`;
  }

  const parts: string[] = [];
  if (carried.length > 0) {
    const groups = groupByRemaining(carried);
    if (groups.length === 1) {
      const r = groups[0].remainingYears;
      if (r === 0) parts.push("The waiting period is completed for the existing eligible cover.");
      else if (r >= w) parts.push(`${cap(freshPeriod(w))} applies to the existing eligible cover.`);
      else parts.push(`${cap(moreYears(r))} to the existing eligible cover.`);
    } else {
      // The eligible cover is made of amounts held for different lengths of time.
      const bits = groups.map((g) =>
        g.remainingYears === 0
          ? `the waiting period is completed for ${formatInr(g.amount)}`
          : g.remainingYears >= w
            ? `${freshPeriod(w)} applies to ${formatInr(g.amount)}`
            : `${moreYears(g.remainingYears)} to ${formatInr(g.amount)}`,
      );
      parts.push(`On the existing eligible cover, ${joinNames(bits)}.`);
    }
  }
  if (extra.length > 0 && extra.some((r) => r.remainingYears > 0)) {
    parts.push(`A new ${w}-year waiting period will apply to the additional cover.`);
  }
  return parts.join(" ");
}

/** Members with the same text, in form order: [["Self", "Spouse"], text]. */
function groupSame(entries: { label: string; text: string }[]): { labels: string[]; text: string }[] {
  const out: { labels: string[]; text: string }[] = [];
  for (const e of entries) {
    const hit = out.find((g) => g.text === e.text);
    if (hit) hit.labels.push(e.label);
    else out.push({ labels: [e.label], text: e.text });
  }
  return out;
}

function coverParagraphs(r: PortingResult, planNames: string[]): string[] {
  const out: string[] = [];
  if (r.accruedBonus > 0) {
    out.push(
      `Your current policy has a base cover of ${formatInr(r.currentBaseSumInsured)} and an accumulated bonus of ${formatInr(r.accruedBonus)}, giving you a total eligible cover of ${formatInr(r.eligibleAmount)}.`,
    );
  } else {
    out.push(`Your current policy has a base cover of ${formatInr(r.currentBaseSumInsured)}, which is your eligible cover for porting.`);
  }

  const plans = planNames.filter((p) => p.trim());
  const under =
    plans.length === 0 ? "Under the new policy" : `Under the recommended ${joinNames(plans.map(bold))} ${plans.length === 1 ? "policy" : "policies"}`;
  const continuity = "eligible for continuity benefits based on the waiting periods already served under your existing policy";
  if (r.enhancedAmount > 0) {
    out.push(
      `${under}, with a sum insured of ${formatInr(r.newSumInsured)}, ${formatInr(r.carriedAmount)} will be ${continuity}. The remaining ${formatInr(r.enhancedAmount)} is additional cover, on which all waiting periods start again.`,
    );
  } else if (r.notCarriedAmount > 0) {
    out.push(
      `${under}, with a sum insured of ${formatInr(r.newSumInsured)}, the entire ${formatInr(r.newSumInsured)} will be ${continuity}. As you opted for a cover less than your eligible cover, the waiting periods for the remaining ${formatInr(r.notCarriedAmount)} will not carry over.`,
    );
  } else {
    out.push(`${under}, with a sum insured of ${formatInr(r.newSumInsured)}, the entire cover will be ${continuity}.`);
  }
  return out;
}

function initialSection(members: ExplanationMember[]): string[] {
  const r0 = members[0].result;
  const days = r0.initialWaitingDays;
  if (!(days > 0)) return [];
  const extra = r0.enhancedAmount > 0 ? r0.enhancedAmount : 0;
  const textFor = (r: PortingResult) => {
    const carried = r.initialRows.filter((x) => x.portionKind !== "enhanced");
    if (carried.length && carried.every((x) => x.status === "prior_cover")) {
      return extra > 0
        ? `It has already been served under your existing policy, so it will not apply again to the eligible cover. It will apply to the additional cover of ${formatInr(extra)}.`
        : "It has already been served under your existing policy, so it will not apply again.";
    }
    if (carried.some((x) => x.status === "fresh")) return "It will apply to the full cover.";
    return extra > 0
      ? `Cover started less than a year ago, so the insurer will confirm whether it applies to the eligible cover. It will apply to the additional cover of ${formatInr(extra)}.`
      : "Cover started less than a year ago, so the insurer will confirm whether it applies.";
  };
  const groups = groupSame(members.map((m) => ({ label: m.label, text: textFor(m.result) })));
  const lines = [bold(`Initial waiting period – ${days} days`)];
  if (groups.length === 1) lines.push(groups[0].text);
  else for (const g of groups) lines.push(`• ${bold(joinNames(g.labels))}: ${g.text}`);
  return lines;
}

function specificSection(members: ExplanationMember[]): string[] {
  const r0 = members[0].result;
  const w = r0.specificGeneral.waitingYears;
  const lines: string[] = [];
  if (w > 0) {
    lines.push(bold(`Specific illness waiting period – ${w} ${w === 1 ? "year" : "years"}`));
    const groups = groupSame(members.map((m) => ({ label: m.label, text: itemOutcome(m.result.specificGeneral) })));
    if (members.length === 1) lines.push(groups[0].text);
    else if (groups.length === 1) lines.push(`For all members: ${groups[0].text.charAt(0).toLowerCase()}${groups[0].text.slice(1)}`);
    else for (const g of groups) lines.push(`• ${bold(joinNames(g.labels))}: ${g.text}`);
  }
  // Illnesses with their own waiting period (when a plan lists any).
  for (const ill of r0.specificNamed) {
    if (!(ill.waitingYears > 0)) continue;
    const entries = members.map((m) => ({ label: m.label, text: itemOutcome(m.result.specificNamed.find((i) => i.key === ill.key) ?? ill) }));
    const groups = groupSame(entries);
    lines.push(bold(`${ill.name} – ${ill.waitingYears} ${ill.waitingYears === 1 ? "year" : "years"}`));
    if (members.length === 1 || groups.length === 1) lines.push(groups[0].text);
    else for (const g of groups) lines.push(`• ${bold(joinNames(g.labels))}: ${g.text}`);
  }
  return lines;
}

function pedSection(members: ExplanationMember[]): string[] {
  const anyPed = members.some((m) => m.result.peds.length > 0);
  if (!anyPed) return [bold("Pre-existing diseases"), members.length === 1 ? "No pre-existing diseases have been reported." : "No pre-existing diseases have been reported for any member."];
  const w = members.find((m) => m.result.peds.length)!.result.peds[0].waitingYears;
  const lines = [bold(`Pre-existing disease (PED) waiting period – ${w} ${w === 1 ? "year" : "years"}`)];
  // Condition names in WhatsApp bold so each PED stands out: "• *Diabetes:* …".
  const pedLine = (p: WaitingItemResult) => `• ${bold(`${p.name}:`)} ${p.waitingYears > 0 ? itemOutcome(p) : "No waiting period applies."}`;
  if (members.length === 1) {
    lines.push(...members[0].result.peds.map(pedLine));
    return lines;
  }
  members.forEach((m) => {
    lines.push(bold(m.label));
    if (m.result.peds.length) lines.push(...m.result.peds.map(pedLine));
    else lines.push("No pre-existing diseases have been reported.");
  });
  return lines;
}

/** The full WhatsApp message. Cover amounts are the same for every member, so they come from the first. */
export function buildWhatsAppExplanation(members: ExplanationMember[], opts: { planNames: string[] }): string {
  if (!members.length) return "";
  const blocks: string[][] = [];
  blocks.push([coverParagraphs(members[0].result, opts.planNames).join("\n\n")]);

  const sections = [initialSection(members), specificSection(members), pedSection(members)].filter((s) => s.length);
  // Number the waiting-period sections that are actually shown: "*1. Initial waiting period – 30 days*".
  sections.forEach((s, i) => {
    s[0] = s[0].replace(/^\*/, `*${i + 1}. `);
    blocks.push(s);
  });
  blocks.push([UNDERWRITING_DISCLAIMER]);
  // A blank line between sections (owner, 7 Dec 2026) so the message reads cleanly in WhatsApp.
  return blocks.map((b) => b.join("\n")).join("\n\n");
}
