/** Search-box fix: "Diabetes" back as a SUGGESTION ONLY (visible, routing switched off) on Type 2 diabetes mellitus, so typing
 *  "diab"/"diabetes" no longer offers "Diabetes insipidus" first. Routing is unchanged (the typed word is routed by the shared rules).
 *  npx tsx docs/focused_fix/scripts/apply4.ts            # dry run
 *  npx tsx docs/focused_fix/scripts/apply4.ts --commit   # writes (re-runnable: does nothing if the entry already exists)
 *  Safety check built in: refuses if any plan has a plan-specific mapping on Type 2 diabetes mellitus (such mappings match on every
 *  name of the condition, so the word "diabetes" could then capture other searches). */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { normalizeDictionaryKey } from "../../../src/mapping/helpers.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
const COMMIT = process.argv.includes("--commit");
(async () => {
  const repos = createRepositories(getDb());
  console.log(`${COMMIT ? "COMMIT" : "DRY RUN"} on ${new URL(process.env.DATABASE_URL || "").host}`);
  const ped = (await repos.pedRepository.list()).find((p) => p.canonicalName === "Type 2 diabetes mellitus" && p.mergedIntoId == null);
  if (!ped) throw new Error('Condition "Type 2 diabetes mellitus" not found');
  const overrides = (await repos.planOverrides.listAll()).filter((o) => o.pedId === ped.id);
  if (overrides.length) throw new Error("Plan-specific mappings exist on Type 2 diabetes mellitus (" + overrides.map((o) => o.planName).join(", ") + "): stop and review before adding the suggestion");
  const key = normalizeDictionaryKey("Diabetes");
  const existing = (await repos.pedAliases.listAll()).find((a) => a.normalizedAlias === key);
  if (existing) { console.log(`Already present: "${existing.aliasText}" (condition ${existing.pedId}, visible ${existing.isVisible}, routing ${existing.routingEnabled}) — nothing to do.`); return; }
  console.log(`Would add: "Diabetes" -> ${ped.canonicalName} (condition ${ped.id}), visible = yes, routing = OFF`);
  if (!COMMIT) return;
  await repos.pedAliases.create({ pedId: ped.id, aliasText: "Diabetes", isPrimary: false, isVisible: true, routingEnabled: false, categoryKeyOverride: null, fallbackCategoryKey: null, addedBy: "focused-fix-2026-11" });
  await repos.mappingHistory.record({ pedId: ped.id, entityType: "alias", action: "alias_added", previousValue: null as any, newValue: { aliasText: "Diabetes", isVisible: true, routingEnabled: false } as any, reason: 'Search-box fix: "Diabetes" as a suggestion only, so "Diabetes insipidus" is not offered first for "diabetes"', performedBy: "focused-fix-2026-11" });
  await bumpMappingVersionAfterApply(repos);
  console.log("Added.");
})().catch((e) => { console.error("FAILED:", e.message ?? e); process.exitCode = 1; }).finally(() => closeDb());
