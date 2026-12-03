/**
 * Feature on/off switches for whole tools.
 *
 * Setting a switch to `false` hides that tool from the app (sidebar entry,
 * page, and ?page= direct links) WITHOUT removing its code, data, access
 * rules or backend. Set it back to `true` and redeploy to bring it back.
 */

/** Porting Assist — on hold indefinitely (Dec 2026). Flip to `true` to restore. */
export const PORTING_ASSIST_ENABLED = false;

/** Feature ids currently switched off above. */
const SWITCHED_OFF_FEATURE_IDS: ReadonlySet<string> = new Set(PORTING_ASSIST_ENABLED ? [] : ["porting_assist"]);

/**
 * True when a feature is switched off and should not appear anywhere on
 * screen, including admin access screens. Display only: stored access
 * rules, grants and overrides for it are kept untouched, so they apply
 * again as soon as the switch is turned back on.
 */
export const isFeatureSwitchedOff = (featureId: string): boolean => SWITCHED_OFF_FEATURE_IDS.has(featureId);

/** Drops switched-off features from a list shown on screen. */
export const withoutSwitchedOff = <T extends { id: string }>(list: readonly T[]): T[] =>
  list.filter((item) => !isFeatureSwitchedOff(item.id));
