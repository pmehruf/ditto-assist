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

export interface DeploymentFeatures {
  /** Porting Assist (rebuilt, individual only) — staging only until the owner signs it off. */
  portingAssist: boolean;
  /**
   * Porting Assist's "Historical sum insured changes" section — on hold
   * (owner, 7 Dec 2026): staging keeps it for testing, every other
   * deployment (production included) leaves it out.
   */
  portingSiHistory: boolean;
}

export function resolveDeploymentFeatures(env: Record<string, string | undefined>): DeploymentFeatures {
  const service = env.K_SERVICE?.trim();
  if (service) {
    const staging = service === STAGING_SERVICE_NAME;
    return { portingAssist: staging, portingSiHistory: staging };
  }
  const local = env.PORTING_ASSIST_LOCAL === "true";
  return { portingAssist: local, portingSiHistory: local };
}

/**
 * Tiny classic script served at /deployment-features.js and loaded by
 * index.html BEFORE the app bundle, so every module (including ones that
 * build lists at import time) already sees the server's decision.
 */
export function deploymentFeaturesScript(features: DeploymentFeatures): string {
  return `window.__DITTO_DEPLOYMENT__=Object.freeze(${JSON.stringify(features)});`;
}
