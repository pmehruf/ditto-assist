/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist — policy-year timeline from the policy start date.
//
// Rules (owner, Dec 2026):
//  - A policy year runs from an anniversary to the day before the next one
//    (start 31 Jan → year ends 30 Jan).
//  - Porting happens at the NEXT renewal: the ported policy starts when the
//    existing policy expires (if it isn't renewed). So waiting-period service
//    is counted up to that renewal, not up to today.
//      Start Apr 2023, today Dec 2026 → next renewal Apr 2027
//      → 4 completed policy years at porting.
//  - A new policy year begins ON its anniversary date, so on the anniversary
//    itself the next porting renewal is a year later.
//  - 29 Feb start: in non-leap years the anniversary falls on 28 Feb.
//  - Today is only used to find the next renewal. It is never treated as the
//    porting date.
//
// All dates are plain calendar dates ("YYYY-MM-DD"); no times or time zones.

export interface CalendarDate {
  y: number;
  m: number; // 1-12
  d: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function parseIsoDate(iso: string): CalendarDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return { y, m: mo, d };
}

export const toIso = (c: CalendarDate) => `${c.y}-${pad(c.m)}-${pad(c.d)}`;

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export const compareDates = (a: CalendarDate, b: CalendarDate) => (a.y - b.y) * 10000 + (a.m - b.m) * 100 + (a.d - b.d);

/** The n-th anniversary of `start` (n = 0 is the start itself). Day clamps to month end (29 Feb → 28 Feb). */
export function anniversary(start: CalendarDate, n: number): CalendarDate {
  const y = start.y + n;
  return { y, m: start.m, d: Math.min(start.d, daysInMonth(y, start.m)) };
}

export function dayBefore(c: CalendarDate): CalendarDate {
  if (c.d > 1) return { ...c, d: c.d - 1 };
  if (c.m > 1) return { y: c.y, m: c.m - 1, d: daysInMonth(c.y, c.m - 1) };
  return { y: c.y - 1, m: 12, d: 31 };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const formatDate = (c: CalendarDate) => `${c.d} ${MONTHS[c.m - 1]} ${c.y}`;

export function todayLocal(now: Date = new Date()): CalendarDate {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

export interface PolicyYearInfo {
  start: CalendarDate;
  /** Policy year running today (1 = first year). */
  runningPolicyYear: number;
  runningYearStart: CalendarDate;
  runningYearEnd: CalendarDate;
  /** Next anniversary: the first day of the ported policy (porting takes effect). */
  portingRenewal: CalendarDate;
  /**
   * Renewal date shown to people: the last day of the running policy year,
   * start date + N years − 1 day (owner, 22 Dec 2026). Cover starts at
   * 12:00 AM on the start date and ends at 11:59 PM on this day, e.g.
   * holding since 11 Dec 2024 → renewal on 10 Dec 2027.
   */
  renewalDate: CalendarDate;
  /** Completed policy years at the porting renewal. */
  completedYearsAtPorting: number;
  /** Policy years that have commenced by today: year number, its start date and calendar-year label. */
  commencedYears: { policyYear: number; start: CalendarDate; label: string }[];
}

export type PolicyYearError = "invalid" | "future";

/** Works out the policy-year timeline for a start date, as of `today`. */
export function getPolicyYearInfo(startIso: string, today: CalendarDate): PolicyYearInfo | PolicyYearError {
  const start = parseIsoDate(startIso);
  if (!start) return "invalid";
  if (compareDates(start, today) > 0) return "future";
  // Largest n with anniversary(n) <= today.
  let n = Math.max(0, today.y - start.y);
  while (n > 0 && compareDates(anniversary(start, n), today) > 0) n--;
  while (compareDates(anniversary(start, n + 1), today) <= 0) n++;
  const runningPolicyYear = n + 1;
  const portingRenewal = anniversary(start, n + 1);
  const commencedYears = Array.from({ length: runningPolicyYear }, (_, i) => {
    const s = anniversary(start, i);
    return { policyYear: i + 1, start: s, label: String(s.y) };
  });
  return {
    start,
    runningPolicyYear,
    runningYearStart: anniversary(start, n),
    runningYearEnd: dayBefore(portingRenewal),
    portingRenewal,
    renewalDate: dayBefore(portingRenewal),
    completedYearsAtPorting: runningPolicyYear,
    commencedYears,
  };
}

/**
 * The calculation engine counts completed years as (currentPolicyYear − start year).
 * At the porting renewal, the policy year that WOULD begin is runningPolicyYear + 1,
 * so passing that keeps every engine rule unchanged while counting service up to
 * the renewal.
 */
export const engineYearAtPorting = (info: PolicyYearInfo) => info.runningPolicyYear + 1;
