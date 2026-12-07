/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Input check for POST /api/match (Declaration Assist lookups).
 *
 * The route used to accept any truthy `ped`: an object became the text
 * "[object Object]", a blank string of spaces, or thousands of characters,
 * and when the deterministic engine had no answer those values went on to
 * the AI fallback and were saved as pending AI Memory entries. The limit is
 * the same one the lookup trace (POST /api/mapping-trace) already uses for
 * the same kind of input: a condition of up to 200 characters.
 *
 * Only shape is checked here. The text itself is passed on unchanged, so
 * matching behaves exactly as before for every valid lookup.
 */

export const MAX_MATCH_PED_LENGTH = 200;

export type MatchInputCheck =
  | { ok: true; planName: string; ped: string }
  | { ok: false; error: string };

export function checkMatchInput(body: unknown): MatchInputCheck {
  const { planName, ped } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!planName || !ped) {
    return { ok: false, error: "Missing planName or ped in request body" };
  }
  if (typeof planName !== "string" || typeof ped !== "string") {
    return { ok: false, error: "planName and ped must be text." };
  }
  if (!ped.trim()) {
    return { ok: false, error: "Enter a condition to look up." };
  }
  if (ped.length > MAX_MATCH_PED_LENGTH) {
    return { ok: false, error: `Enter one condition of up to ${MAX_MATCH_PED_LENGTH} characters.` };
  }
  return { ok: true, planName, ped };
}
