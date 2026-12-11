import { describe, expect, it } from "vitest";
import { isMissingPortingPlanTable } from "./portingPlanErrors";

describe("isMissingPortingPlanTable", () => {
  it("spots the missing table inside a Drizzle-wrapped error (production, no 0091)", () => {
    const err = Object.assign(new Error('Failed query: select "id" from "porting_plan_options"\nparams: '), {
      cause: Object.assign(new Error('relation "porting_plan_options" does not exist'), { code: "42P01" }),
    });
    expect(isMissingPortingPlanTable(err)).toBe(true);
  });
  it("still spots an unwrapped driver error", () => {
    expect(isMissingPortingPlanTable(new Error('relation "porting_plan_options" does not exist'))).toBe(true);
  });
  it("ignores other failures", () => {
    expect(isMissingPortingPlanTable(new Error("connection terminated"))).toBe(false);
    expect(isMissingPortingPlanTable(Object.assign(new Error("Failed query"), { cause: new Error("timeout") }))).toBe(false);
    expect(isMissingPortingPlanTable(undefined)).toBe(false);
  });
});
