import { describe, it, expect } from "vitest";
import { resolveDeploymentFeatures, deploymentFeaturesScript } from "./deploymentFeatures";

describe("resolveDeploymentFeatures", () => {
  it("is on for the staging Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" }).portingAssist).toBe(true);
  });
  it("is off for the production Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist" }).portingAssist).toBe(false);
  });
  it("is off for any other service name", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "declaration-assistant" }).portingAssist).toBe(false);
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging-2" }).portingAssist).toBe(false);
  });
  it("ignores the local opt-in on any Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist", PORTING_ASSIST_LOCAL: "true" }).portingAssist).toBe(false);
  });
  it("is off locally unless opted in", () => {
    expect(resolveDeploymentFeatures({}).portingAssist).toBe(false);
    expect(resolveDeploymentFeatures({ PORTING_ASSIST_LOCAL: "true" }).portingAssist).toBe(true);
  });
  it("renders a script that sets the window value", () => {
    expect(deploymentFeaturesScript({ portingAssist: true, portingSiHistory: false })).toBe(
      'window.__DITTO_DEPLOYMENT__=Object.freeze({"portingAssist":true,"portingSiHistory":false});',
    );
  });
  it("keeps the sum insured history section to staging (and local opt-in) only", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" }).portingSiHistory).toBe(true);
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist" }).portingSiHistory).toBe(false);
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist", PORTING_ASSIST_LOCAL: "true" }).portingSiHistory).toBe(false);
    expect(resolveDeploymentFeatures({ PORTING_ASSIST_LOCAL: "true" }).portingSiHistory).toBe(true);
    expect(resolveDeploymentFeatures({}).portingSiHistory).toBe(false);
  });
});
