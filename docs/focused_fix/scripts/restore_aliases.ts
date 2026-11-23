/** Re-creates removed aliases from docs/focused_fix/backup/dump_${process.env.DUMP_LABEL || "before"}.json.
 *  npx tsx docs/focused_fix/scripts/restore_aliases.ts "COPD" "UTI"          # dry run
 *  npx tsx docs/focused_fix/scripts/restore_aliases.ts --commit "COPD" "UTI" # writes (only aliases whose condition is still active)
 */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
const COMMIT = process.argv.includes("--commit");
const want = new Set(process.argv.slice(2).filter((a) => !a.startsWith("--")).map((a) => a.toLowerCase()));
(async () => {
  const before = JSON.parse(fs.readFileSync(`docs/focused_fix/backup/dump_${process.env.DUMP_LABEL || "before"}.json`, "utf8"));
  const repos = createRepositories(getDb());
  const peds = new Map((await repos.pedRepository.list()).map((p) => [p.id, p]));
  const now = new Set((await repos.pedAliases.listAll()).map((a) => a.normalizedAlias));
  let n = 0;
  for (const a of before.aliases) {
    if (!want.has(String(a.aliasText).toLowerCase())) continue;
    const p = peds.get(a.pedId);
    if (!p || p.mergedIntoId != null) { console.log("skip (condition retired):", a.aliasText); continue; }
    if (now.has(a.normalizedAlias)) { console.log("skip (already present):", a.aliasText); continue; }
    console.log((COMMIT ? "restoring " : "would restore ") + a.aliasText + " -> " + p.canonicalName);
    if (COMMIT) await repos.pedAliases.create({ pedId: a.pedId, aliasText: a.aliasText, isPrimary: false, isVisible: a.isVisible, routingEnabled: a.routingEnabled, categoryKeyOverride: a.categoryKeyOverride, fallbackCategoryKey: a.fallbackCategoryKey, addedBy: "focused-fix-restore" });
    n++;
  }
  if (COMMIT && n) await bumpMappingVersionAfterApply(repos);
  console.log(n + " alias(es) " + (COMMIT ? "restored" : "would be restored"));
})().finally(() => closeDb());
