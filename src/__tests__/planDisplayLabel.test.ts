/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from "vitest";
import { getPlanDisplayLabel, getPlanShownName } from "../utils/planDisplayLabel";

describe("plan names shown in the app", () => {
  it("never shows the internal 'V2' of staging's Care Supreme key (owner, 27 Nov 2026)", () => {
    expect(getPlanShownName("Care Supreme V2")).toBe("Care Supreme");
    expect(getPlanDisplayLabel("Care Supreme V2")).toBe("Care Supreme");
  });

  it("leaves every other plan name as it is", () => {
    for (const name of ["Care Supreme", "Care Ultimate", "Care Heart", "Care Freedom", "Optima Secure", "Reassure 2.0", "Activ Yuva", "Aspire"]) {
      expect(getPlanShownName(name)).toBe(name);
    }
  });

  it("keeps the plan picker's combined labels", () => {
    expect(getPlanDisplayLabel("Optima Secure")).toBe("Optima Secure / Secure +");
    expect(getPlanDisplayLabel("Reassure 2.0")).toBe("ReAssure 2.0 / 3.0");
    expect(getPlanDisplayLabel("Care Heart")).toBe("Care Heart");
  });

  it("passes empty values through for '—' placeholders", () => {
    expect(getPlanShownName("")).toBe("");
    expect(getPlanShownName(null)).toBeNull();
    expect(getPlanShownName(undefined)).toBeUndefined();
  });
});
