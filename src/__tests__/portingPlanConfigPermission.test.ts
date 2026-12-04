import { describe, it, expect } from "vitest";
import { DEFAULT_FEATURE_PERMISSIONS } from "../constants/featurePermissions";

// Porting Assist plan configuration: Platform Admin (and Developer) only by default.
describe("porting_plan_config permission", () => {
  const entry = DEFAULT_FEATURE_PERMISSIONS.find((p) => p.id === "porting_plan_config");
  it("is registered so it appears in the Access Control Center", () => {
    expect(entry).toBeDefined();
  });
  it("gives General and Admin no access by default", () => {
    expect(entry?.defaultTier).toBe("Platform Admin");
    expect(entry?.generalAccess).toBe("None");
    expect(entry?.adminAccess).toBe("None");
  });
});
