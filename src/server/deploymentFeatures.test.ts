import { describe, it, expect } from "vitest";
import { resolveDeploymentFeatures, deploymentFeaturesScript, withLaunchHold } from "./deploymentFeatures";

describe("resolveDeploymentFeatures", () => {
  it("is on for the staging Cloud Run service", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" }).portingAssist).toBe(true);
  });
  it("ships to production, visible by default (launch hold lifted 11 Dec)", () => {
    expect(resolveDeploymentFeatures({ K_SERVICE: "ditto-assist" })).toEqual({ portingAssist: true, portingAssistHiddenByDefault: false });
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
  const held = { portingAssist: true, portingAssistHiddenByDefault: true };
  const staging = resolveDeploymentFeatures({ K_SERVICE: "ditto-assist-staging" });
  it("hides Porting when a hold is on and Feature Visibility has no entry yet", () => {
    expect(withLaunchHold([{ featureId: "qa_dashboard", hidden: true }], held)).toEqual([
      { featureId: "qa_dashboard", hidden: true },
      { featureId: "porting_assist", hidden: true },
      { featureId: "porting_plan_config", hidden: true },
    ]);
  });
  it("keeps the owner's own choice once made", () => {
    const rows = [{ featureId: "porting_assist", hidden: false }];
    expect(withLaunchHold(rows, held)).toEqual([...rows, { featureId: "porting_plan_config", hidden: true }]);
  });
  it("adds nothing on production now the hold is lifted", () => {
    expect(withLaunchHold([], prod)).toEqual([]);
  });
  it("adds nothing on staging", () => {
    expect(withLaunchHold([], staging)).toEqual([]);
  });
});
