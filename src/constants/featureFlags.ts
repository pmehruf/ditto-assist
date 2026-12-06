/**
 * Feature on/off switches for whole tools.
 *
 * Setting a switch to `false` hides that tool from the app (sidebar entry,
 * page, and ?page= direct links) WITHOUT removing its code, data, access
 * rules or backend. Set it back to `true` and redeploy to bring it back.
 */

/**
 * Porting Assist — rebuilt for one individual (Dec 2026) and shown on the
 * STAGING deployment only. The decision is made by the server from the
 * Cloud Run service it runs as (src/server/deploymentFeatures.ts) and
 * handed over by /deployment-features.js before the app loads. Production,
 * local runs and tests all read `false` here unless the server says
 * otherwise.
 */
declare global {
  interface Window {
    __DITTO_DEPLOYMENT__?: { portingAssist?: boolean; portingSiHistory?: boolean };
  }
}
export const PORTING_ASSIST_ENABLED: boolean =
  typeof window !== "undefined" && window.__DITTO_DEPLOYMENT__?.portingAssist === true;

/**
 * Porting Assist's "Historical sum insured changes" section: on hold
 * (owner, 7 Dec 2026). Staging only, decided by the server like the switch
 * above; production leaves the section out and ignores any SI history.
 */
export const PORTING_SI_HISTORY_ENABLED: boolean =
  typeof window !== "undefined" && window.__DITTO_DEPLOYMENT__?.portingSiHistory === true;

/** Feature ids currently switched off above. */
const SWITCHED_OFF_FEATURE_IDS: ReadonlySet<string> = new Set(PORTING_ASSIST_ENABLED ? [] : ["porting_assist", "porting_plan_config"]);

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
