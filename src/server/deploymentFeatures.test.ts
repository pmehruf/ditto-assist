import { describe, it, expect } from "vitest";
import { resolveDeploymentFeatures, deploymentFeaturesScript, withLaunchHold } from "./deploymentFeatures";

describe("resolveDeploymentFeatures", () => {
  it("is on for the staging Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" }).portingAssist).toBe(true);
  });
  it("ships to production but hidden by default there", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist" })).toEqual({ portingAssist: true, portingAssistHiddenByDefault: true });
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" }).portingAssistHiddenByDefault).toBe(false);
  });
  it("is off for any other service name", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "declaration-assistant" }).portingAssist).toBe(false);
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging-2" }).portingAssist).toBe(false);
  });
  it("ignores the local opt-in on any Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-x", PORTING_ASSIST_LOCAL: "true" }).portingAssist).toBe(false);
  });
  it("is off locally unless opted in", () => {
    expect(resolveDeploymentFeatures({}).portingAssist).toBe(false);
    expect(resolveDeploymentFeatures({ PORTING_ASSIST_LOCAL: "true" }).portingAssist).toBe(true);
  });
  it("renders a script that sets the window value", () => {
    expect(deploymentFeaturesScript({ portingAssist: true, portingAssistHiddenByDefault: false })).toBe(
      'window.__DITTO_DEPLOYMENT__=Object.freeze({"portingAssist":true,"portingAssistHiddenByDefault":false});',
    );
  });
});

describe("withLaunchHold", () => {
  const prod = resolveDeploymentFeatures({ K_SERVICE: "ditto-assist" });
  const staging = resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" });
  it("hides Porting on production when Feature Visibility has no entry yet", () => {
    expect(withLaunchHold([{ featureId: "qa_dashboard", hidden: true }], prod)).toEqual([
      { featureId: "qa_dashboard", hidden: true },
      { featureId: "porting_assist", hidden: true },
      { featureId: "porting_plan_config", hidden: true },
    ]);
  });
  it("keeps the owner's own choice once made", () => {
    const rows = [{ featureId: "porting_assist", hidden: false }];
    expect(withLaunchHold(rows, prod)).toEqual([...rows, { featureId: "porting_plan_config", hidden: true }]);
  });
  it("adds nothing on staging", () => {
    expect(withLaunchHold([], staging)).toEqual([]);
  });
});
