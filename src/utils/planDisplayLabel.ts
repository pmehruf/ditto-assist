/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Cosmetic-only overrides for how a plan's name is DISPLAYED in the
 * Declaration Assistant's plan picker — the underlying plan key (used as
 * the map key everywhere else: categoryMap, plan_configs.planName,
 * ped_repository lookups, search history, flagged issues, etc.) is never
 * touched. "Optima Secure" and "Optima Secure Plus" share an identical
 * declaration questionnaire, so the dropdown shows both names on one
 * option rather than requiring a second, fully-duplicate plan entry.
 * Niva Bupa's ReAssure 3.0 has the same questions and specific illness list
 * as ReAssure 2.0 (owner's sheet, November 2026), so the plan stored as
 * "Reassure 2.0" is offered as "ReAssure 2.0 / 3.0" the same way.
 */
const PLAN_DISPLAY_LABEL_OVERRIDES: Record<string, string> = {
  "Optima Secure": "Optima Secure / Secure +",
  "Reassure 2.0": "ReAssure 2.0 / 3.0",
};

/**
 * Plan keys that carry an internal version marker advisors and admins should
 * never see. Staging stores Care Health's current form as "Care Supreme V2"
 * (its older form, removed, holds the key "Care Supreme"); production's key
 * is already "Care Supreme". Owner, 27 Nov 2026: no "V2" anywhere in the UI.
 * Display only: the key itself is never renamed.
 */
const PLAN_SHOWN_NAME_OVERRIDES: Record<string, string> = {
  "Care Supreme V2": "Care Supreme",
};

/** The name to SHOW for a plan anywhere in the app (lists, headers, tags,
 * dialogs, exports). Never use it as a value that is sent or stored —
 * those always use the plan key. */
export function getPlanShownName(planKey: string): string;
export function getPlanShownName(planKey: string | null | undefined): string | null | undefined;
export function getPlanShownName(planKey: string | null | undefined): string | null | undefined {
  if (!planKey) return planKey;
  return PLAN_SHOWN_NAME_OVERRIDES[planKey] || planKey;
}

/** Resolves the label to show in the plan picker for a given plan key —
 * falls back to the plan's shown name for every plan without an override. */
export function getPlanDisplayLabel(planKey: string): string {
  return PLAN_DISPLAY_LABEL_OVERRIDES[planKey] || getPlanShownName(planKey);
}
