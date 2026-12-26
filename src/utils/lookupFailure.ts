/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A Declaration Assist lookup that did not run to an answer (database, server
 * or AI service problem, no connection, rate limit, signed out, plan switched
 * off, text not accepted).
 *
 * Until Dec 2026 the server and the browser both turned these into the plan's
 * "Others" question, so a system problem read like a real mapping result. A
 * failure now carries no declaration question at all. Genuine "Others"
 * results (match_type FALLBACK) are produced by the engine exactly as before
 * and never pass through this file.
 */

/** `match_type` / `source` a failure is saved with in search_history. Never returned by the engine. */
export const LOOKUP_FAILED_MATCH_TYPE = "LOOKUP_FAILED";
export const LOOKUP_FAILED_SOURCE = "Lookup Failed";
/** search_history.matched_question is required, so a failure says there is none. */
export const LOOKUP_FAILED_QUESTION = "No question found (lookup failed)";

/** Shown on every failure card. */
export const LOOKUP_FAILED_NOTICE = "This is not an \u201cOthers\u201d result, so don\u2019t declare it from this screen.";

/** Machine-readable reasons POST /api/match sends next to `error`. */
export type LookupErrorCode = "lookup_failed" | "invalid_input" | "plan_disabled" | "plan_unavailable";

export type LookupFailureKind =
  | "system"
  | "offline"
  | "rateLimited"
  | "signedOut"
  | "noAccess"
  | "planDisabled"
  | "planUnavailable"
  | "invalidInput";

export interface LookupFailure {
  kind: LookupFailureKind;
  /** The plan the lookup ran for, so "Try again" repeats the same lookup. */
  planName: string;
  /** The admin's own note on a switched-off plan. */
  note?: string;
}

/** What the advisor can do next: repeat this one lookup, sign in, correct the text, or nothing. */
export type LookupFailureAction = "retry" | "signIn" | "edit" | null;

const FAILURE_TEXT: Record<LookupFailureKind, { message: string; action: LookupFailureAction }> = {
  system: { message: "We couldn\u2019t look this up because of a system problem. If it keeps failing, tell your admin.", action: "retry" },
  offline: { message: "We couldn\u2019t reach the server. Check your internet connection.", action: "retry" },
  rateLimited: { message: "Too many lookups in a short time. Wait a few minutes, then try again.", action: "retry" },
  signedOut: { message: "You\u2019ve been signed out. Sign in to continue.", action: "signIn" },
  noAccess: { message: "You don\u2019t have access to Declaration Assist. Ask your admin.", action: null },
  planDisabled: { message: "Lookups are not available for this plan.", action: null },
  planUnavailable: { message: "This plan is no longer available. Pick another plan.", action: "edit" },
  invalidInput: { message: "This entry couldn\u2019t be read. Shorten or correct it.", action: "edit" },
};

export const lookupFailureMessage = (failure: LookupFailure): string => {
  const { message } = FAILURE_TEXT[failure.kind];
  return failure.note ? `${message} ${failure.note}` : message;
};

export const lookupFailureAction = (failure: LookupFailure): LookupFailureAction => FAILURE_TEXT[failure.kind].action;

/** True when a 200 body really is a match. A gateway page or a cut-off reply is not. */
function isMatchResult(body: unknown): boolean {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return typeof b.match_type === "string" && !!b.match_type && typeof b.matched_question === "string" && !!b.matched_question;
}

/** Reads a POST /api/match response: null when it is a real result, otherwise why the lookup failed. */
export function readLookupFailure(response: { ok: boolean; status: number }, body: unknown, planName: string): LookupFailure | null {
  if (response.ok) return isMatchResult(body) ? null : { kind: "system", planName };
  const { code, note } = (body && typeof body === "object" ? body : {}) as { code?: unknown; note?: unknown };
  if (code === "plan_disabled") {
    return { kind: "planDisabled", planName, ...(typeof note === "string" && note.trim() ? { note: note.trim() } : {}) };
  }
  if (code === "plan_unavailable") return { kind: "planUnavailable", planName };
  if (response.status === 401) return { kind: "signedOut", planName };
  if (response.status === 403) return { kind: "noAccess", planName };
  if (response.status === 429) return { kind: "rateLimited", planName };
  if (response.status === 400) return { kind: "invalidInput", planName };
  return { kind: "system", planName };
}
