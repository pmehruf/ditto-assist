import { describe, expect, it } from "vitest";
import { qaMonthDates, qaMonthOf, qaPartialMonthDates, qaPeriodDates } from "./qaCycle";

describe("qaMonthDates", () => {
  it("keeps the legacy calendar-month rule before Nov 2026", () => {
    expect(qaMonthDates(2026, 9)).toEqual({ checkedFrom: "2026-10-01", checkedTo: "2026-10-31", tillDate: "2026-09-29" });
    expect(qaMonthDates(2026, 1)).toEqual({ checkedFrom: "2026-02-01", checkedTo: "2026-02-28", tillDate: "2026-01-30" });
    expect(qaMonthDates(2025, 0)).toEqual({ checkedFrom: "2025-01-01", checkedTo: "2025-01-31", tillDate: "2024-12-30" });
  });

  it("treats Nov 2026 as 1–25 Nov with the legacy Till Date", () => {
    expect(qaMonthDates(2026, 10)).toEqual({ checkedFrom: "2026-11-01", checkedTo: "2026-11-25", tillDate: "2026-10-30" });
  });

  it("uses the 26th–25th cycle from Dec 2026", () => {
    expect(qaMonthDates(2026, 11)).toEqual({ checkedFrom: "2026-11-26", checkedTo: "2026-12-25", tillDate: "2026-11-24" });
  });

  it("rolls the start back into the previous year for January", () => {
    expect(qaMonthDates(2027, 0)).toEqual({ checkedFrom: "2026-12-26", checkedTo: "2027-01-25", tillDate: "2026-12-24" });
  });

  it("handles February and later months", () => {
    expect(qaMonthDates(2027, 1)).toEqual({ checkedFrom: "2027-01-26", checkedTo: "2027-02-25", tillDate: "2027-01-24" });
    expect(qaMonthDates(2028, 2)).toEqual({ checkedFrom: "2028-02-26", checkedTo: "2028-03-25", tillDate: "2028-02-24" });
  });
});

describe("qaPartialMonthDates", () => {
  it("clamps End to the given day but never past the month's own End", () => {
    expect(qaPartialMonthDates(2026, 11, 10)).toEqual({ checkedFrom: "2026-11-26", checkedTo: "2026-12-10", tillDate: "2026-11-24" });
    expect(qaPartialMonthDates(2026, 11, 28).checkedTo).toBe("2026-12-25");
    expect(qaPartialMonthDates(2026, 10, 10).checkedTo).toBe("2026-11-10");
    expect(qaPartialMonthDates(2026, 10, 28).checkedTo).toBe("2026-11-25");
    expect(qaPartialMonthDates(2026, 9, 31).checkedTo).toBe("2026-10-31");
  });
});

describe("qaPeriodDates", () => {
  it("takes Start/Till from the first month and End from the last", () => {
    expect(qaPeriodDates(2026, 9, 2026, 11)).toEqual({ checkedFrom: "2026-10-01", checkedTo: "2026-12-25", tillDate: "2026-09-29" });
    expect(qaPeriodDates(2026, 11, 2027, 1)).toEqual({ checkedFrom: "2026-11-26", checkedTo: "2027-02-25", tillDate: "2026-11-24" });
  });
});

describe("qaMonthOf", () => {
  it("uses the calendar month up to the Nov 2026 transition month", () => {
    expect(qaMonthOf(new Date(2026, 9, 28))).toEqual({ year: 2026, monthIndex0: 9 });
    expect(qaMonthOf(new Date(2026, 10, 25))).toEqual({ year: 2026, monthIndex0: 10 });
  });

  it("moves the 26th onwards into the next QA month from 26 Nov 2026", () => {
    expect(qaMonthOf(new Date(2026, 10, 26))).toEqual({ year: 2026, monthIndex0: 11 });
    expect(qaMonthOf(new Date(2026, 11, 2))).toEqual({ year: 2026, monthIndex0: 11 });
    expect(qaMonthOf(new Date(2026, 11, 25))).toEqual({ year: 2026, monthIndex0: 11 });
    expect(qaMonthOf(new Date(2026, 11, 27))).toEqual({ year: 2027, monthIndex0: 0 });
    expect(qaMonthOf(new Date(2027, 1, 26))).toEqual({ year: 2027, monthIndex0: 2 });
  });
});
