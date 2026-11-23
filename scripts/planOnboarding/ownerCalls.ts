/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The owner's decisions for the four plans of November 2026 (Constitution Part IX: where a form's wording does not
 * settle something, it is a business decision). Every dry run prints the values it used; `--commit` is refused for a
 * plan until OWNER_CALLS_CONFIRMED is true. The plain-language list is in docs/four_plans/OWNER_SUMMARY.md.
 * Values below are the defaults used until the owner answers.
 */
export const OWNER_CALLS = {
  /** ReAssure 2.0 / 3.0 — question wording: "keep" (the wording the tool has today) or "sheet" (the sheet's new "applicants" wording). */
  reassureWording: "keep" as "keep" | "sheet",
  /** ReAssure Q7 (insurance ever declined / postponed / loaded): "leave-out", or "umbrella" (shown as a reminder, never routed to). */
  reassureQ7: "leave-out" as "leave-out" | "umbrella",
  /** Care Ultimate Q2 (adverse findings / hospitalised / surgery in the last 12 months) and Q3 (4+ consultations): "umbrella" or "leave-out". */
  careUltimateQ2Q3: "umbrella" as "umbrella" | "leave-out",
  /** Care Heart — what takes conditions no other question names: "III" (the hospitalised / investigation / medication / treatment / surgery question),
   * or the exact wording of the real form's "any other disease" question (then the repeated eye / ear / nose / throat row is that question). */
  careHeartCatchAll: "III" as string,
  /** Care Freedom — type 2 diabetes on tablets (no insulin, no blindness / foot ulcer): "catch-all" (the form's diabetes question only asks about
   * type 1, insulin or those complications, as on the old Care Supreme) or "diabetes-question". */
  careFreedomType2: "catch-all" as "catch-all" | "diabetes-question",
  /** Care Freedom — HIV / AIDS (the form has no HIV question): "immunity" (the Blood / Immunity question) or "catch-all". */
  careFreedomHiv: "immunity" as "immunity" | "catch-all",
};

/** Set to true only after the owner has confirmed every value above. */
export const OWNER_CALLS_CONFIRMED = false;

/** Dry-run preview of another answer without editing this file, e.g.
 *    OWNER_CALLS_PREVIEW='{"careFreedomType2":"diabetes-question"}' npx tsx scripts/onboardPlan.ts care-freedom
 *  --commit is refused while a preview is active (runner.ts). */
export const OWNER_CALLS_PREVIEW: Partial<typeof OWNER_CALLS> | null = process.env.OWNER_CALLS_PREVIEW ? JSON.parse(process.env.OWNER_CALLS_PREVIEW) : null;
if (OWNER_CALLS_PREVIEW) {
  for (const key of Object.keys(OWNER_CALLS_PREVIEW)) if (!(key in OWNER_CALLS)) throw new Error(`OWNER_CALLS_PREVIEW: unknown decision "${key}"`);
  Object.assign(OWNER_CALLS, OWNER_CALLS_PREVIEW);
}
