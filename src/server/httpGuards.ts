/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from "crypto";

/**
 * Compares a provided shared secret (e.g. an X-Cron-Secret header) with the
 * configured one in constant time, so response timing does not reveal how
 * much of a guess was right. False when either value is missing or empty,
 * exactly like the plain `!secret || !provided || provided !== secret`
 * checks this replaces.
 */
export function secretMatches(provided: string | undefined | null, expected: string | undefined | null): boolean {
  if (!provided || !expected) return false;
  // Hash both sides first: timingSafeEqual needs equal lengths, and hashing
  // avoids leaking the secret's length through an early length check.
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/** True for the error express.json() raises when a request body is not valid JSON. */
export function isMalformedJsonBodyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { type?: unknown; status?: unknown };
  return e.type === "entity.parse.failed" && e.status === 400;
}

/**
 * Key for the general /api rate limit (owner decision ND-1, 7 Dec 2026):
 * a signed-in user is counted on their own, by email, so colleagues behind
 * one office network address no longer share a single allowance. Anyone not
 * signed in is still counted by network address.
 */
export function apiRateLimitKey(req: { user?: { email?: string } | null; ip?: string }): string {
  const email = req.user?.email?.trim().toLowerCase();
  if (email) return `user:${email}`;
  return `ip:${req.ip ?? "unknown"}`;
}
