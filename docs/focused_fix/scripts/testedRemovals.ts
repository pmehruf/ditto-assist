/** Owner decision D1 = A (22 Nov 2026): in production, apply.ts removes ONLY the alias rows that the staging test
 *  removed on 21 Nov 2026. The reviewed list is docs/focused_fix/release/tested_alias_removals.json (192 rows, made by
 *  makeTestedList.cjs from the staging before-file and cross-checked with the staging commit log). It is pinned by
 *  hash, so an edited or regenerated list is refused. A row counts as tested only if the same id, condition id and
 *  exact text are on the list; anything else (e.g. the AI-memory rows production received on 6-7 Oct) is left in place. */
import fs from "node:fs";
import crypto from "node:crypto";

export const TESTED_FILE = "docs/focused_fix/release/tested_alias_removals.json";
// SHA-256 of the file with line endings normalised to LF (a CRLF checkout must not change the answer)
export const TESTED_SHA256 = "a8f15983333783985627a5a82d8baf79fcea3489bd7e0cf9c4175969988e35ef";

export type AliasKey = { id: number; pedId: number; aliasText: string };
export type TestedRow = AliasKey & { step: string; pedName: string };

export function loadTestedRemovals(file: string = TESTED_FILE) {
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const sha = crypto.createHash("sha256").update(text, "utf8").digest("hex");
  if (sha !== TESTED_SHA256) throw new Error(`${file} is not the reviewed list (SHA-256 ${sha}, expected ${TESTED_SHA256}) - stop`);
  const list = JSON.parse(text).aliases as TestedRow[];
  const keys = new Set(list.map((t) => `${t.id}|${t.pedId}|${t.aliasText}`));
  return { list, isTested: (a: AliasKey) => keys.has(`${a.id}|${a.pedId}|${a.aliasText}`) };
}
