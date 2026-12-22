import { describe, it, expect } from "vitest";
import { getPolicyYearInfo, parseIsoDate, toIso, engineYearAtPorting, type PolicyYearInfo } from "../portingPolicyYear";

const day = (iso: string) => parseIsoDate(iso)!;
const info = (start: string, today: string) => getPolicyYearInfo(start, day(today)) as PolicyYearInfo;

describe("policy year from start date", () => {
  it("April 2023 start, today Dec 2026: Year 4 running, porting Apr 2027 with 4 completed years", () => {
    const i = info("2023-04-12", "2026-12-04");
    expect(i.runningPolicyYear).toBe(4);
    expect(toIso(i.runningYearStart)).toBe("2026-04-12");
    expect(toIso(i.runningYearEnd)).toBe("2027-04-11");
    expect(toIso(i.portingRenewal)).toBe("2027-04-12");
    expect(i.completedYearsAtPorting).toBe(4);
    expect(engineYearAtPorting(i)).toBe(5);
  });

  it("31 Jan start: policy year ends 30 Jan", () => {
    const i = info("2024-01-31", "2025-01-30");
    expect(i.runningPolicyYear).toBe(1);
    expect(toIso(i.runningYearEnd)).toBe("2025-01-30");
    expect(toIso(i.portingRenewal)).toBe("2025-01-31");
  });

  it("on the anniversary itself the new policy year has begun", () => {
    const i = info("2024-01-31", "2025-01-31");
    expect(i.runningPolicyYear).toBe(2);
    expect(toIso(i.portingRenewal)).toBe("2026-01-31");
  });

  it("29 Feb start uses 28 Feb in non-leap years", () => {
    const i = info("2024-02-29", "2025-03-01");
    expect(i.runningPolicyYear).toBe(2);
    expect(toIso(i.runningYearStart)).toBe("2025-02-28");
    expect(toIso(i.runningYearEnd)).toBe("2026-02-27");
    expect(toIso(i.portingRenewal)).toBe("2026-02-28");
    expect(toIso(info("2024-02-29", "2028-03-01").runningYearStart)).toBe("2028-02-29");
  });

  it("31 Dec renewal: 2026 is not selectable before 31 Dec 2026", () => {
    const before = info("2023-12-31", "2026-12-30");
    expect(before.commencedYears.map((y) => y.label)).toEqual(["2023", "2024", "2025"]);
    const after = info("2023-12-31", "2026-12-31");
    expect(after.commencedYears.map((y) => y.label)).toEqual(["2023", "2024", "2025", "2026"]);
  });

  it("March renewal: 2026 selectable only once the March 2026 renewal has passed", () => {
    expect(info("2023-03-15", "2026-03-14").commencedYears.map((y) => y.label)).toEqual(["2023", "2024", "2025"]);
    expect(info("2023-03-15", "2026-03-15").commencedYears.map((y) => y.label)).toEqual(["2023", "2024", "2025", "2026"]);
  });

  it("started this year: Year 1, porting at first renewal with 1 completed year", () => {
    const i = info("2026-06-01", "2026-12-04");
    expect(i.runningPolicyYear).toBe(1);
    expect(i.completedYearsAtPorting).toBe(1);
  });

  it("rejects bad and future dates", () => {
    expect(getPolicyYearInfo("2026-02-30", day("2026-12-04"))).toBe("invalid");
    expect(getPolicyYearInfo("2027-01-01", day("2026-12-04"))).toBe("future");
  });

  it("renewal date = start + N years − 1 day (owner's example: since 11 Dec 2024 → 10 Dec 2027)", () => {
    const i = info("2024-12-11", "2026-12-22");
    expect(toIso(i.renewalDate)).toBe("2027-12-10");
    // The ported policy itself still starts on the anniversary.
    expect(toIso(i.portingRenewal)).toBe("2027-12-11");
    // On the anniversary day a new year has begun, so the renewal moves a year on.
    expect(toIso(info("2024-12-11", "2026-12-11").renewalDate)).toBe("2027-12-10");
    expect(toIso(info("2024-12-11", "2026-12-10").renewalDate)).toBe("2026-12-10");
  });

  it("renewal date across month and year ends", () => {
    expect(toIso(info("2024-01-01", "2026-06-01").renewalDate)).toBe("2026-12-31");
    expect(toIso(info("2024-03-01", "2026-06-01").renewalDate)).toBe("2027-02-28");
    expect(toIso(info("2023-03-01", "2027-06-01").renewalDate)).toBe("2028-02-29");
  });

  it("29 Feb start: renewal is the day before the anniversary (28 Feb in non-leap years, so 27 Feb)", () => {
    expect(toIso(info("2024-02-29", "2024-06-01").renewalDate)).toBe("2025-02-27");
    expect(toIso(info("2024-02-29", "2027-06-01").renewalDate)).toBe("2028-02-28");
    expect(toIso(info("2024-02-29", "2028-02-29").renewalDate)).toBe("2029-02-27");
  });
});
