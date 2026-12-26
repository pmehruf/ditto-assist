/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Checks the AI step's reply to POST /api/match before it is used.
 *
 * An empty or incomplete reply used to fall through to question 0, which is
 * the plan's "Others" question, so a broken reply looked like a real answer.
 * It now throws, and the lookup is reported as failed. A reply that chooses
 * "Others" (match_type FALLBACK, or question_number 0) is passed on unchanged.
 */
export function parseAiLookupReply(text: string | undefined | null, questionCount: number): Record<string, any> {
  if (!text) throw new Error("The AI model returned an empty reply.");
  const reply = JSON.parse(text);
  if (!reply || typeof reply !== "object" || typeof reply.match_type !== "string" || !reply.match_type) {
    throw new Error("The AI model's reply has no match_type.");
  }
  if (!["FALLBACK", "ESCALATE", "INVALID"].includes(reply.match_type)) {
    const n = parseInt(reply.question_number, 10);
    if (isNaN(n) || n < 0 || n > questionCount) {
      throw new Error("The AI model's reply has no usable question_number.");
    }
  }
  return reply;
}
