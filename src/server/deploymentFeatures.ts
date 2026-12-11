/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Deployment-level feature switches, decided by the SERVER from the
// environment it is running in — never by anything the browser sends.
//
// Cloud Run sets K_SERVICE to the service's own name on every instance
// automatically (no setting to add or keep in sync). Production runs as
// "ditto-assist", staging as "ditto-assist-staging". A feature that is
// "staging only" is on for exactly the staging service name and OFF for
// every other service, including production, so production keeps its
// current experience with no configuration change. Fail-closed: anything
// unexpected (a renamed or new service, a missing value) means OFF.
//
// Local development (no K_SERVICE at all) is OFF too, unless a developer
// opts in with PORTING_ASSIST_LOCAL=true on their own machine. That opt-in
// is ignored whenever K_SERVICE is present, so it can never switch the
// feature on in a Cloud Run deployment.

export const STAGING_SERVICE_NAME = "ditto-assist-staging";
export const PRODUCTION_SERVICE_NAME = "ditto-assist";

export interface DeploymentFeatures {
  /** Porting Assist is shipped (sidebar entry, page, Home tile, Feature Visibility row). */
  portingAssist: boolean;
  /**
   * Production launch hold (7 Dec 2026): Porting Assist ships to production
   * but starts HIDDEN in Feature Visibility until the owner switches it to
   * Visible there. Until then non-Developers see a "Coming Soon" Home tile.
   * The hold only fills in a missing Feature Visibility entry, so the
   * owner's own Visible/Hidden choice always wins once made.
   */
  portingAssistHiddenByDefault: boolean;
}

export function resolveDeploymentFeatures(env: Record<string, string | undefined>): DeploymentFeatures {
  const service = env.K_SERVICE?.trim();
  if (service) {
    const staging = service === STAGING_SERVICE_NAME;
    const production = service === PRODUCTION_SERVICE_NAME;
    // Launch hold lifted 11 Dec 2026 (owner: "Make it live"): Porting Assist is
    // visible on production by default. withLaunchHold stays for a future hold.
    return { portingAssist: staging || production, portingAssistHiddenByDefault: false };
  }
  const local = env.PORTING_ASSIST_LOCAL === "true";
  return { portingAssist: local, portingAssistHiddenByDefault: false };
}

/** Feature Visibility ids the production launch hold hides until the owner decides. */
export const PORTING_HELD_FEATURE_IDS = ["porting_assist", "porting_plan_config"] as const;

/**
 * Adds a "hidden" entry for each held feature that has no Feature Visibility
 * row yet. Existing rows (the owner's own choice) are left exactly as they are.
 */
export function withLaunchHold<T extends { featureId: string; hidden: boolean }>(
  rows: T[],
  features: DeploymentFeatures,
): (T | { featureId: string; hidden: true })[] {
  if (!features.portingAssistHiddenByDefault) return rows;
  const present = new Set(rows.map((r) => r.featureId));
  return [...rows, ...PORTING_HELD_FEATURE_IDS.filter((id) => !present.has(id)).map((featureId) => ({ featureId, hidden: true as const }))];
}

/**
 * Tiny classic script served at /deployment-features.js and loaded by
 * index.html BEFORE the app bundle, so every module (including ones that
 * build lists at import time) already sees the server's decision.
 */
export function deploymentFeaturesScript(features: DeploymentFeatures): string {
  return `window.__DITTO_DEPLOYMENT__=Object.freeze(${JSON.stringify(features)});`;
}
