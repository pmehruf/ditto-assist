/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist — waiting-period carry-forward calculator for ONE insured
// individual (rebuilt Dec 2026 from the owner's portability concept note).
//
// Plain, deterministic arithmetic. No AI, no medical classification, and no
// calendar dates: everything is counted in WHOLE POLICY YEARS. The advisor
// enters the policy year the customer is currently in; "Year 4" means 3
// completed policy years. The date the calculator is run never matters.
//
// THE MODEL
//  1. The sum insured history is turned into a year-by-year record of the
//     base cover held. Cover is then split into amount bands (e.g. the first
//     ₹3 lakh, the next ₹2 lakh) and each band is credited only for the
//     years it was actually held: an increase earns credit from the year it
//     took effect, and a reduction does NOT erase history. Cover held earlier
//     but given up by a reduction ("earlier cover") keeps the credit it
//     earned while held, and sits on top of the current eligible cover in
//     the new sum insured (owner rule, 7 Dec 2026).
//  2. Accrued bonus (cumulative, no-claim or any other bonus) also counts towards the amount eligible for
//     continuity credit. It carries the credit of the NEWEST base portion
//     (the conservative choice: it can never overstate the credit).
//  3. Eligible amount = existing base sum insured + accrued bonus. Anything
//     the new plan adds beyond that is ENHANCED cover: no prior history, so
//     every waiting period starts fresh on it.
//  4. If the new sum insured is lower than the eligible amount, the oldest
//     portions (most credit) are carried first.
//  5. Each waiting period is worked out separately on every portion:
//     remaining = new plan's waiting period − credit, never below 0.
//     - Specific illness credit = completed years that portion has been held.
//     - PED credit = completed years since THAT PED was declared (its own
//       declaration policy year), capped by the years the portion has been
//       held. An advisor override (with a reason) replaces the
//       years-since-declaration figure, still capped by the portion.
//     - A longer waiting period in the new plan simply leaves more to serve;
//       it is also flagged so it can be disclosed.
//  6. The initial waiting period (in days) is kept separate and never turned
//     into policy years. It is product-specific, so the result only says
//     whether prior cover exists and asks the advisor to confirm.

export const DEFAULT_INITIAL_WAITING_DAYS = 30;
export const DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS = 2;
export const DEFAULT_PED_WAITING_YEARS = 3;
export const MAX_POLICY_YEAR = 60;
export const MAX_WAITING_YEARS = 10;

// ─── Inputs ─────────────────────────────────────────────────────────────────

export interface SumInsuredStep {
  /** Policy year this base sum insured became effective (1 = inception). */
  fromPolicyYear: number;
  baseSumInsured: number;
}

export interface NamedIllnessInput {
  id: string;
  name: string;
  /** New plan's waiting period for this illness, in years. */
  waitingYears: number;
  /** Existing plan's waiting period for it, if known (only used to flag a longer new-plan wait). */
  existingPlanWaitingYears?: number | null;
}

export interface PedOverride {
  /** Years of PED waiting-period credit the insurer recognises. */
  creditYears: number;
  /** Why the default was overridden (insurer letter, reference number…). */
  reason: string;
}

export interface PedInput {
  id: string;
  name: string;
  /** Policy year the PED was declared in; null = first disclosed now, at porting. */
  declaredInPolicyYear: number | null;
  override?: PedOverride | null;
}

export interface PortingInput {
  /** Policy year the customer is currently in. Completed years = this − 1. */
  currentPolicyYear: number;
  /** Policy year this person was first covered under the policy (1 = from inception; later if added mid-way). */
  joinedInPolicyYear?: number;
  /** Base sum insured over time. One entry from Year 1 if it never changed. */
  sumInsuredSteps: SumInsuredStep[];
  accruedBonus: number;
  newSumInsured: number;
  newPlanWaiting: {
    initialDays: number;
    specificIllnessYears: number;
    pedYears: number;
  };
  existingPlanWaiting?: {
    specificIllnessYears?: number | null;
    pedYears?: number | null;
  };
  illnesses: NamedIllnessInput[];
  peds: PedInput[];
}

// ─── Results ────────────────────────────────────────────────────────────────

/** base/bonus = current eligible cover; earlier = cover held before a reduction; enhanced = new at porting. */
export type PortionKind = "base" | "bonus" | "earlier" | "enhanced";

export interface CoverPortion {
  key: string;
  kind: PortionKind;
  label: string;
  amount: number;
  /** Policy year this money became effective; null for bonus/enhanced. */
  effectiveFromPolicyYear: number | null;
  /** Whole policy years this money has been held (credit available on it). */
  completedYears: number;
  /** Earlier cover only: last policy year it was held (before the reduction). */
  heldUntilPolicyYear?: number | null;
}

export type WaitingStatus = "completed" | "partial" | "fresh";

export interface WaitingRow {
  portionKey: string;
  portionKind: PortionKind;
  portionLabel: string;
  amount: number;
  creditYears: number;
  remainingYears: number;
  status: WaitingStatus;
}

export interface WaitingItemResult {
  key: string;
  kind: "specific_general" | "specific_named" | "ped";
  name: string;
  waitingYears: number;
  existingPlanWaitingYears: number | null;
  /** Years by which the new plan's wait exceeds the existing plan's, when it does. */
  longerByYears: number | null;
  rows: WaitingRow[];
  /** PED only. */
  declaredInPolicyYear?: number | null;
  yearsSinceDeclaration?: number | null;
  override?: PedOverride | null;
}

export type InitialStatus = "prior_cover" | "confirm" | "fresh";

export interface InitialRow {
  portionKey: string;
  portionKind: PortionKind;
  portionLabel: string;
  amount: number;
  status: InitialStatus;
}

export interface PortingResult {
  currentPolicyYear: number;
  joinedInPolicyYear: number;
  /** Completed policy years this person has been covered. */
  completedYears: number;
  currentBaseSumInsured: number;
  accruedBonus: number;
  /** Existing base sum insured + accrued bonus. */
  eligibleAmount: number;
  /** Part of the new sum insured that carries continuity credit. */
  carriedAmount: number;
  /** Part of the new sum insured above the eligible cover (includes any earlier cover). */
  enhancedAmount: number;
  /** Part of the enhanced amount that was held earlier, before a reduction (keeps the credit earned while held). */
  earlierCoverAmount: number;
  /** Part of the new sum insured with no prior history at all (fresh waiting periods). */
  freshAmount: number;
  /** Eligible amount NOT carried because the new sum insured is lower. */
  notCarriedAmount: number;
  newSumInsured: number;
  /** Portions making up the NEW sum insured, oldest first, enhanced last. */
  portions: CoverPortion[];
  initialWaitingDays: number;
  initialRows: InitialRow[];
  specificGeneral: WaitingItemResult;
  specificNamed: WaitingItemResult[];
  peds: WaitingItemResult[];
}

// ─── Validation ─────────────────────────────────────────────────────────────

const isWhole = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Number.isInteger(n);
const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Returns plain-language problems with the input; empty when it can be calculated. */
export function validatePortingInput(input: PortingInput): string[] {
  const errors: string[] = [];
  const y = input.currentPolicyYear;
  if (!isWhole(y) || y < 1 || y > MAX_POLICY_YEAR) {
    errors.push(`Current policy year must be a whole number from 1 to ${MAX_POLICY_YEAR}.`);
  }
  const yearOk = isWhole(y) && y >= 1 && y <= MAX_POLICY_YEAR;

  const steps = input.sumInsuredSteps;
  const join = input.joinedInPolicyYear ?? 1;
  if (!isWhole(join) || join < 1 || (yearOk && join > y)) {
    errors.push("The year this person joined the policy must be between Year 1 and the current policy year.");
  }
  const joinOk = isWhole(join) && join >= 1 && (!yearOk || join <= y);

  if (!steps.length) {
    errors.push("Enter the current base sum insured.");
  } else {
    const sorted = [...steps].sort((a, b) => a.fromPolicyYear - b.fromPolicyYear);
    if (sorted[0].fromPolicyYear !== 1) errors.push("The sum insured history must start from Policy Year 1.");
    const seen = new Set<number>();
    for (const s of sorted) {
      if (!isWhole(s.fromPolicyYear) || s.fromPolicyYear < 1) {
        errors.push("Every sum insured change needs a policy year of 1 or more.");
        break;
      }
      if (yearOk && s.fromPolicyYear > y) {
        errors.push(`A sum insured change is dated Year ${s.fromPolicyYear}, after the current policy year (Year ${y}).`);
        break;
      }
      if (seen.has(s.fromPolicyYear)) {
        errors.push(`Policy Year ${s.fromPolicyYear} appears twice in the sum insured history.`);
        break;
      }
      seen.add(s.fromPolicyYear);
      if (!isAmount(s.baseSumInsured) || s.baseSumInsured <= 0) {
        errors.push("Every base sum insured must be more than ₹0.");
        break;
      }
    }
  }

  if (!isAmount(input.accruedBonus)) errors.push("Accrued bonus must be ₹0 or more.");
  if (!isAmount(input.newSumInsured) || input.newSumInsured <= 0) errors.push("New plan sum insured must be more than ₹0.");

  const w = input.newPlanWaiting;
  if (!isWhole(w.initialDays) || w.initialDays < 0 || w.initialDays > 365) errors.push("Initial waiting period must be 0 to 365 days.");
  if (!isWhole(w.specificIllnessYears) || w.specificIllnessYears < 0 || w.specificIllnessYears > MAX_WAITING_YEARS)
    errors.push(`Specific illness waiting period must be 0 to ${MAX_WAITING_YEARS} whole years.`);
  if (!isWhole(w.pedYears) || w.pedYears < 0 || w.pedYears > MAX_WAITING_YEARS)
    errors.push(`PED waiting period must be 0 to ${MAX_WAITING_YEARS} whole years.`);

  const ex = input.existingPlanWaiting;
  for (const [label, v] of [["Existing plan specific illness waiting period", ex?.specificIllnessYears], ["Existing plan PED waiting period", ex?.pedYears]] as const) {
    if (v != null && (!isWhole(v) || v < 0 || v > MAX_WAITING_YEARS)) errors.push(`${label} must be 0 to ${MAX_WAITING_YEARS} whole years.`);
  }

  input.illnesses.forEach((ill, i) => {
    const name = ill.name.trim() || `Illness ${i + 1}`;
    if (!ill.name.trim()) errors.push(`Illness ${i + 1} needs a name.`);
    if (!isWhole(ill.waitingYears) || ill.waitingYears < 0 || ill.waitingYears > MAX_WAITING_YEARS)
      errors.push(`${name}: waiting period must be 0 to ${MAX_WAITING_YEARS} whole years.`);
    if (ill.existingPlanWaitingYears != null && (!isWhole(ill.existingPlanWaitingYears) || ill.existingPlanWaitingYears < 0 || ill.existingPlanWaitingYears > MAX_WAITING_YEARS))
      errors.push(`${name}: existing plan waiting period must be 0 to ${MAX_WAITING_YEARS} whole years.`);
  });

  input.peds.forEach((ped, i) => {
    const name = ped.name.trim() || `PED ${i + 1}`;
    if (!ped.name.trim()) errors.push(`PED ${i + 1} needs a name.`);
    if (ped.declaredInPolicyYear !== null) {
      if (!isWhole(ped.declaredInPolicyYear) || ped.declaredInPolicyYear < 1) errors.push(`${name}: choose the policy year it was declared in.`);
      else if (yearOk && ped.declaredInPolicyYear > y) errors.push(`${name}: declared in Year ${ped.declaredInPolicyYear}, after the current policy year (Year ${y}).`);
      else if (joinOk && ped.declaredInPolicyYear < join) errors.push(`${name}: declared in Year ${ped.declaredInPolicyYear}, before this person joined the policy (Year ${join}).`);
    }
    if (ped.override && ped.declaredInPolicyYear === null)
      errors.push(`${name}: an insurer override can't be used for a PED disclosed at porting. Choose the year it was declared instead.`);
    else if (ped.override) {
      if (!isWhole(ped.override.creditYears) || ped.override.creditYears < 0 || ped.override.creditYears > MAX_POLICY_YEAR)
        errors.push(`${name}: years recognised by the insurer must be a whole number.`);
      if (!ped.override.reason.trim()) errors.push(`${name}: give a reason or reference for the insurer override.`);
    }
  });

  return errors;
}

// ─── Calculation ────────────────────────────────────────────────────────────

/** A slice of base cover (an amount band) with the policy years it was held: [fromYear, toYear], both inclusive. */
interface CoverBand {
  amount: number;
  fromYear: number;
  toYear: number;
  /** Still held in the current policy year. */
  current: boolean;
}

/**
 * Splits the base cover history into amount bands and works out, for each
 * band, the run of completed policy years it was held (from the join year).
 * A band held now gets its current unbroken run; a band given up by a
 * reduction gets the last run it was held. Neighbouring bands with the same
 * run are merged. Bands never held by this person are dropped.
 */
function buildCoverBands(steps: SumInsuredStep[], currentYear: number, joinYear: number): CoverBand[] {
  const sorted = [...steps].sort((a, b) => a.fromPolicyYear - b.fromPolicyYear);
  const siAt = (yr: number) => {
    let v = 0;
    for (const st of sorted) if (st.fromPolicyYear <= yr) v = st.baseSumInsured;
    return v;
  };
  const levels = [...new Set(sorted.map((st) => st.baseSumInsured).filter((a) => a > 0))].sort((a, b) => a - b);
  const bands: CoverBand[] = [];
  let lo = 0;
  for (const hi of levels) {
    const heldIn = (yr: number) => yr >= joinYear && siAt(yr) >= hi;
    const current = siAt(currentYear) >= hi;
    let band: CoverBand | null = null;
    if (current) {
      // Unbroken run of completed years ending last year.
      let from = currentYear;
      while (from - 1 >= 1 && heldIn(from - 1)) from--;
      band = { amount: hi - lo, fromYear: Math.max(from, joinYear), toYear: currentYear - 1, current: true };
    } else {
      // Last run of completed years in which this band was held.
      let to = currentYear - 1;
      while (to >= joinYear && !heldIn(to)) to--;
      if (to >= joinYear) {
        let from = to;
        while (from - 1 >= joinYear && heldIn(from - 1)) from--;
        band = { amount: hi - lo, fromYear: from, toYear: to, current: false };
      }
    }
    if (band) {
      const last = bands[bands.length - 1];
      if (last && last.current === band.current && last.fromYear === band.fromYear && last.toYear === band.toYear) last.amount += band.amount;
      else bands.push(band);
    }
    lo = hi;
  }
  return bands;
}

const statusFor = (credit: number, remaining: number): WaitingStatus =>
  remaining === 0 ? "completed" : credit === 0 ? "fresh" : "partial";

/** Completed policy years the portion was held: [from, to], both inclusive; null when it has no history. */
function heldRun(p: CoverPortion, currentYear: number): [number, number] | null {
  if (p.kind === "enhanced" || p.completedYears <= 0) return null;
  const to = p.kind === "earlier" ? (p.heldUntilPolicyYear ?? currentYear - 1) : currentYear - 1;
  return [to - p.completedYears + 1, to];
}

/**
 * Waiting-period rows, one per portion. `creditFor` gives the credit a
 * portion has earned for this waiting period (then capped by how long it
 * was held).
 */
function waitingRows(portions: CoverPortion[], waitingYears: number, creditFor: (p: CoverPortion) => number): WaitingRow[] {
  return portions.map((p) => {
    const credit = p.kind === "enhanced" ? 0 : Math.max(0, Math.min(p.completedYears, creditFor(p)));
    const remaining = Math.max(0, waitingYears - credit);
    return {
      portionKey: p.key,
      portionKind: p.kind,
      portionLabel: p.label,
      amount: p.amount,
      creditYears: credit,
      remainingYears: remaining,
      status: statusFor(credit, remaining),
    };
  });
}

const longerBy = (newYears: number, existing: number | null | undefined): number | null =>
  existing != null && newYears > existing ? newYears - existing : null;

export function calculatePorting(input: PortingInput): PortingResult {
  const errors = validatePortingInput(input);
  if (errors.length) throw new Error(errors.join(" "));

  const y = input.currentPolicyYear;
  const join = input.joinedInPolicyYear ?? 1;
  const completedYears = y - join;
  // Money that existed before this person joined only covers them from their join year.
  const heldYears = (fromYear: number) => Math.max(0, y - Math.max(fromYear, join));

  const bands = buildCoverBands(input.sumInsuredSteps, y, join);
  const held = bands.filter((b) => b.current);
  const earlier = bands.filter((b) => !b.current);
  const currentBase = held.reduce((sum, b) => sum + b.amount, 0);
  // The bonus rides with the newest current cover (the band held the shortest time).
  const newestHeld = held.length ? Math.min(...held.map((b) => b.toYear - b.fromYear + 1)) : 0;

  // Current money (oldest cover first), then bonus, then earlier cover.
  const existing: CoverPortion[] = held.map((b, i) => ({
    key: `base-${i}`,
    kind: "base",
    label: b.fromYear <= join ? `Original sum insured (from Year ${join})` : `Increase effective Year ${b.fromYear}`,
    amount: b.amount,
    effectiveFromPolicyYear: b.fromYear,
    completedYears: b.toYear - b.fromYear + 1,
  }));
  if (input.accruedBonus > 0) {
    existing.push({
      key: "bonus",
      kind: "bonus",
      label: "Accrued bonus",
      amount: input.accruedBonus,
      effectiveFromPolicyYear: null,
      completedYears: newestHeld,
    });
  }
  const eligibleAmount = currentBase + input.accruedBonus;
  earlier.forEach((b, i) =>
    existing.push({
      key: `earlier-${i}`,
      kind: "earlier",
      label: `Earlier cover (Year ${b.fromYear}${b.toYear > b.fromYear ? `–${b.toYear}` : ""})`,
      amount: b.amount,
      effectiveFromPolicyYear: b.fromYear,
      completedYears: b.toYear - b.fromYear + 1,
      heldUntilPolicyYear: b.toYear,
    }),
  );
  const newSI = input.newSumInsured;

  // Fill the new sum insured: eligible cover first (oldest first), then earlier cover, then fresh.
  const portions: CoverPortion[] = [];
  let room = newSI;
  for (const p of existing) {
    if (room <= 0) break;
    const take = Math.min(p.amount, room);
    portions.push({ ...p, amount: take });
    room -= take;
  }
  const carriedAmount = portions.filter((p) => p.kind !== "earlier").reduce((sum, p) => sum + p.amount, 0);
  const earlierCoverAmount = portions.filter((p) => p.kind === "earlier").reduce((sum, p) => sum + p.amount, 0);
  const freshAmount = Math.max(0, room);
  const enhancedAmount = earlierCoverAmount + freshAmount;
  if (freshAmount > 0) {
    portions.push({
      key: "enhanced",
      kind: "enhanced",
      label: "Enhanced cover (new at porting)",
      amount: freshAmount,
      effectiveFromPolicyYear: null,
      completedYears: 0,
    });
  }

  const w = input.newPlanWaiting;
  const ex = input.existingPlanWaiting ?? {};

  const initialRows: InitialRow[] = portions.map((p) => ({
    portionKey: p.key,
    portionKind: p.kind,
    portionLabel: p.label,
    amount: p.amount,
    // A person joining at porting (join year = porting year) has served no time at all, so it starts fresh.
    status: p.kind === "enhanced" || completedYears === 0 ? "fresh" : p.completedYears >= 1 ? "prior_cover" : "confirm",
  }));

  const specificGeneral: WaitingItemResult = {
    key: "specific-general",
    kind: "specific_general",
    name: "Specific illnesses (general)",
    waitingYears: w.specificIllnessYears,
    existingPlanWaitingYears: ex.specificIllnessYears ?? null,
    longerByYears: longerBy(w.specificIllnessYears, ex.specificIllnessYears),
    rows: waitingRows(portions, w.specificIllnessYears, () => Infinity),
  };

  const specificNamed: WaitingItemResult[] = input.illnesses.map((ill) => ({
    key: `illness-${ill.id}`,
    kind: "specific_named",
    name: ill.name.trim(),
    waitingYears: ill.waitingYears,
    existingPlanWaitingYears: ill.existingPlanWaitingYears ?? null,
    longerByYears: longerBy(ill.waitingYears, ill.existingPlanWaitingYears),
    rows: waitingRows(portions, ill.waitingYears, () => Infinity),
  }));

  const peds: WaitingItemResult[] = input.peds.map((ped) => {
    const sinceDeclaration = ped.declaredInPolicyYear === null ? 0 : heldYears(ped.declaredInPolicyYear);
    const override = ped.override && ped.declaredInPolicyYear !== null && ped.override.reason.trim() ? { creditYears: ped.override.creditYears, reason: ped.override.reason.trim() } : null;
    // PED credit on a portion = years that portion was held AFTER the PED was
    // declared (an override replaces the years-since-declaration figure).
    const pedCredit = (p: CoverPortion): number => {
      if (override) return override.creditYears;
      if (ped.declaredInPolicyYear === null) return 0;
      const run = heldRun(p, y);
      if (!run) return 0;
      return Math.max(0, run[1] - Math.max(run[0], ped.declaredInPolicyYear) + 1);
    };
    return {
      key: `ped-${ped.id}`,
      kind: "ped",
      name: ped.name.trim(),
      waitingYears: w.pedYears,
      existingPlanWaitingYears: ex.pedYears ?? null,
      longerByYears: longerBy(w.pedYears, ex.pedYears),
      rows: waitingRows(portions, w.pedYears, pedCredit),
      declaredInPolicyYear: ped.declaredInPolicyYear,
      yearsSinceDeclaration: ped.declaredInPolicyYear === null ? null : sinceDeclaration,
      override,
    };
  });

  return {
    currentPolicyYear: y,
    joinedInPolicyYear: join,
    completedYears,
    currentBaseSumInsured: currentBase,
    accruedBonus: input.accruedBonus,
    eligibleAmount,
    carriedAmount,
    enhancedAmount,
    earlierCoverAmount,
    freshAmount,
    notCarriedAmount: Math.max(0, eligibleAmount - newSI),
    newSumInsured: newSI,
    portions,
    initialWaitingDays: w.initialDays,
    initialRows,
    specificGeneral,
    specificNamed,
    peds,
  };
}

// ─── Formatting & customer explanation ──────────────────────────────────────

const trimNum = (n: number) => (Math.round(n * 100) / 100).toString();

/** ₹ amount in Indian style: "₹15 lakh", "₹1.5 crore", "₹75,000". */
export function formatInr(amount: number): string {
  if (amount >= 1_00_00_000) return `₹${trimNum(amount / 1_00_00_000)} crore`;
  if (amount >= 1_00_000) return `₹${trimNum(amount / 1_00_000)} lakh`;
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export const yearsText = (n: number) => `${n} year${n === 1 ? "" : "s"}`;

/** Groups an item's rows by remaining years, adding up the amounts. */
export function groupByRemaining(rows: WaitingRow[]): { remainingYears: number; amount: number }[] {
  const map = new Map<number, number>();
  for (const r of rows) map.set(r.remainingYears, (map.get(r.remainingYears) ?? 0) + r.amount);
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([remainingYears, amount]) => ({ remainingYears, amount }));
}

function itemSentence(item: WaitingItemResult): string {
  const groups = groupByRemaining(item.rows);
  if (groups.length === 1) {
    const g = groups[0];
    return g.remainingYears === 0
      ? `fully served on the whole ${formatInr(g.amount)}`
      : `${yearsText(g.remainingYears)} still to serve on the whole ${formatInr(g.amount)}`;
  }
  return groups
    .map((g) => (g.remainingYears === 0 ? `already served on ${formatInr(g.amount)}` : `${yearsText(g.remainingYears)} to serve on ${formatInr(g.amount)}`))
    .join("; ");
}

/** Plain-language summary an advisor can copy and share with the customer. */
export function buildCustomerExplanation(result: PortingResult, opts: { newPlanName?: string; existingPlanName?: string } = {}): string {
  const plan = opts.newPlanName?.trim() || "the new plan";
  const lines: string[] = [];
  lines.push(`Porting summary${opts.newPlanName?.trim() ? ` – ${opts.newPlanName.trim()}` : ""}`);
  lines.push("");
  lines.push(
    `By the porting renewal you will have served ${yearsText(result.completedYears)}${result.joinedInPolicyYear > 1 ? " under your current policy" : ""}, and this time counts towards your waiting periods.`,
  );
  const bonusPart = result.accruedBonus > 0 ? ` (${formatInr(result.currentBaseSumInsured)} sum insured + ${formatInr(result.accruedBonus)} accrued bonus)` : "";
  lines.push(`Cover that keeps the waiting time already served: up to ${formatInr(result.eligibleAmount)}${bonusPart}.`);
  if (result.enhancedAmount > 0) {
    lines.push(
      `Your new sum insured is ${formatInr(result.newSumInsured)}. Of this, ${formatInr(result.carriedAmount)} keeps the waiting time already served and the extra ${formatInr(result.enhancedAmount)} is new (enhanced) cover, where all waiting periods start fresh.`,
    );
  } else if (result.notCarriedAmount > 0) {
    lines.push(
      `Your new sum insured is ${formatInr(result.newSumInsured)}, which is lower than your eligible cover, so the whole ${formatInr(result.newSumInsured)} keeps the waiting time already served.`,
    );
  } else {
    lines.push(`Your new sum insured is ${formatInr(result.newSumInsured)}, and all of it keeps the waiting time already served.`);
  }
  lines.push("");
  lines.push("Waiting periods under " + plan + ":");

  const hasPrior = result.initialRows.some((r) => r.status === "prior_cover");
  const enhancedInitial = result.initialRows.find((r) => r.status === "fresh");
  let initial = `• Initial waiting period (${result.initialWaitingDays} days): `;
  initial += hasPrior ? "you already have continuous cover, so this normally does not apply again to your existing cover" : "to be confirmed with the insurer";
  if (enhancedInitial) initial += `; it applies afresh to the extra ${formatInr(enhancedInitial.amount)}`;
  initial += ". This depends on the plan's terms and should be confirmed with the insurer.";
  lines.push(initial);

  lines.push(`• Specific illnesses (${yearsText(result.specificGeneral.waitingYears)}): ${itemSentence(result.specificGeneral)}.`);
  for (const ill of result.specificNamed) {
    lines.push(`• ${ill.name} (${yearsText(ill.waitingYears)}): ${itemSentence(ill)}.`);
  }
  for (const ped of result.peds) {
    lines.push(`• ${ped.name} – pre-existing condition (${yearsText(ped.waitingYears)}): ${itemSentence(ped)}.`);
  }
  // PEDs share one new-plan PED waiting period, so they get one note.
  const firstLongerPed = result.peds.find((i) => i.longerByYears);
  const longer = [result.specificGeneral, ...result.specificNamed, ...(firstLongerPed ? [firstLongerPed] : [])].filter((i) => i.longerByYears);
  if (longer.length) {
    lines.push("");
    for (const i of longer) {
      const what = i.kind === "ped" ? "pre-existing conditions" : i.kind === "specific_named" ? i.name : "specific illnesses";
      lines.push(
        `Note: ${plan}'s waiting period for ${what} is ${yearsText(i.waitingYears)}, longer than your current plan's ${yearsText(i.existingPlanWaitingYears ?? 0)}. The extra time is included above.`,
      );
    }
  }
  lines.push("");
  lines.push(
    "This is an estimate based on the details shared. The final waiting periods depend on the new insurer's acceptance, underwriting and the plan's terms.",
  );
  return lines.join("\n");
}
