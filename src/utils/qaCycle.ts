/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * QA audit cycle — the single source of truth for "what are the Start / End /
 * Till dates of QA month X". Used by the Quality dashboard's Month selector,
 * the Team Tracker backend and the QA home-page widgets, so they can never
 * disagree about a month's period.
 *
 * Three eras:
 *  - Up to Oct 2026 (legacy): Start = 1st, End = last day of the month,
 *    Till = 2nd-to-last day of the PREVIOUS month.
 *  - Nov 2026 (transition month): Start = 1 Nov, End = 25 Nov, Till = legacy
 *    rule (30 Oct). Shorter on purpose — the new cycle begins 26 Nov.
 *  - Dec 2026 onwards (new cycle): Start = 26th of the PREVIOUS month,
 *    End = 25th of the month, Till = Start minus 2 days (the 24th of the
 *    previous month). Dec 2026 -> 26 Nov / 25 Dec / till 24 Nov.
 *
 * monthIndex0 is 0-11 (January = 0), matching JS Date. All maths is local-time
 * Date arithmetic, so year rollovers (Jan -> 26 Dec of the prior year) and
 * month lengths are handled by the Date constructor.
 */

export interface QaCycleDates {
  checkedFrom: string;
  checkedTo: string;
  tillDate: string;
}

/** First month that uses the new 26th–25th cycle: December 2026. */
export const QA_CYCLE_START = { year: 2026, monthIndex0: 11 } as const;
/** The one-off short month before the cutover: November 2026 (1st–25th). */
export const QA_CYCLE_TRANSITION = { year: 2026, monthIndex0: 10 } as const;
/** Day of month the new cycle starts after / ends on. */
export const QA_CYCLE_END_DAY = 25;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isNewCycle(year: number, monthIndex0: number): boolean {
  return year > QA_CYCLE_START.year || (year === QA_CYCLE_START.year && monthIndex0 >= QA_CYCLE_START.monthIndex0);
}
function isTransitionMonth(year: number, monthIndex0: number): boolean {
  return year === QA_CYCLE_TRANSITION.year && monthIndex0 === QA_CYCLE_TRANSITION.monthIndex0;
}

/** Legacy Till Date: 2nd-to-last day of the month before `monthIndex0`. */
function legacyTillDate(year: number, monthIndex0: number): string {
  return fmtDate(new Date(year, monthIndex0, -1));
}

/** The QA month a given day falls in — "which month's scores is today part
 * of". Up to and including the 1-25 Nov 2026 transition month this is just
 * the calendar month. From 26 Nov 2026 onwards, the 26th-31st of a month
 * belong to the NEXT QA month (e.g. 27 Dec 2026 -> Jan 2027), because that
 * is when the new 26th-25th cycle starts. Defaults to today. */
export function qaMonthOf(date: Date = new Date()): { year: number; monthIndex0: number } {
  const year = date.getFullYear();
  const monthIndex0 = date.getMonth();
  if (date.getDate() > QA_CYCLE_END_DAY) {
    const next = new Date(year, monthIndex0 + 1, 1);
    if (isNewCycle(next.getFullYear(), next.getMonth())) {
      return { year: next.getFullYear(), monthIndex0: next.getMonth() };
    }
  }
  return { year, monthIndex0 };
}

/** Start / End / Till Date for the given QA month. */
export function qaMonthDates(year: number, monthIndex0: number): QaCycleDates {
  if (isNewCycle(year, monthIndex0)) {
    const start = new Date(year, monthIndex0 - 1, QA_CYCLE_END_DAY + 1);
    const till = new Date(start);
    till.setDate(till.getDate() - 2);
    return {
      checkedFrom: fmtDate(start),
      checkedTo: fmtDate(new Date(year, monthIndex0, QA_CYCLE_END_DAY)),
      tillDate: fmtDate(till),
    };
  }
  return {
    checkedFrom: `${year}-${pad(monthIndex0 + 1)}-01`,
    checkedTo: isTransitionMonth(year, monthIndex0)
      ? `${year}-${pad(monthIndex0 + 1)}-${pad(QA_CYCLE_END_DAY)}`
      : fmtDate(new Date(year, monthIndex0 + 1, 0)),
    tillDate: legacyTillDate(year, monthIndex0),
  };
}

/** Same as qaMonthDates, but End is clamped to the given day-of-month —
 * "as of the Nth day of this month". Never goes past the month's own End
 * (so day 28 of a new-cycle month stops at the 25th). Start and Till are the
 * month's own, unchanged. */
export function qaPartialMonthDates(year: number, monthIndex0: number, day: number): QaCycleDates {
  const full = qaMonthDates(year, monthIndex0);
  const lastDay = new Date(year, monthIndex0 + 1, 0).getDate();
  const clampedDay = Math.min(Math.max(day, 1), lastDay);
  const asOf = `${year}-${pad(monthIndex0 + 1)}-${pad(clampedDay)}`;
  return { ...full, checkedTo: asOf < full.checkedTo ? asOf : full.checkedTo };
}

/** Start / End / Till for an inclusive month range: Start and Till come from
 * the first month, End from the last month. */
export function qaPeriodDates(fromYear: number, fromMonthIndex0: number, toYear: number, toMonthIndex0: number): QaCycleDates {
  const first = qaMonthDates(fromYear, fromMonthIndex0);
  const last = qaMonthDates(toYear, toMonthIndex0);
  return { checkedFrom: first.checkedFrom, checkedTo: last.checkedTo, tillDate: first.tillDate };
}
