/**
 * Rolls the focused fix back to a before-image taken by dump.ts on the SAME database.
 *   npx tsx docs/focused_fix/scripts/rollback.ts <label>            # dry run: lists what would change
 *   npx tsx docs/focused_fix/scripts/rollback.ts <label> --commit   # writes
 * <label> reads docs/focused_fix/backup/dump_<label>.json (staging's is "before"; take "prod_before" on production first).
 * Restores: PED category/status/merge flags, deleted aliases and alias flags, Aspire / Activ Fit Preferred category maps,
 * removes plan overrides, plan rules (custom.afp_stroke, Activ Yuva rules) and the Activ Yuva plan itself if the dump did not have it.
 * mapping_history is append-only and keeps the record of both directions.
 */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { deleteRule } from "../../../src/server/mappingAdminOps.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
const label = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "before";
const COMMIT = process.argv.includes("--commit");
const J = (v: unknown) => JSON.stringify(v ?? null);
(async () => {
  const dump = JSON.parse(fs.readFileSync(`docs/focused_fix/backup/dump_${label}.json`, "utf8"));
  const repos = createRepositories(getDb());
  console.log(`${COMMIT ? "COMMIT" : "DRY RUN"} rollback to dump_${label}.json (taken ${dump.at}, mapping version ${dump.version}) on ${new URL(process.env.DATABASE_URL || "").host}`);
  let n = 0; const act = (s: string) => { n++; console.log("  " + s); };

  // 1. PED rows
  const pedsNow = new Map((await repos.pedRepository.list()).map((p) => [p.id, p]));
  for (const p of dump.peds) {
    const c = pedsNow.get(p.id); if (!c) { console.log("  (PED missing now, not recreated):", p.canonicalName); continue; }
    if ((c.categoryKey ?? null) !== (p.categoryKey ?? null) || c.status !== p.status || (c.mergedIntoId ?? null) !== (p.mergedIntoId ?? null)) {
      act(`PED ${p.canonicalName}: category ${c.categoryKey ?? "-"} -> ${p.categoryKey ?? "-"}, status ${c.status} -> ${p.status}, mergedInto ${c.mergedIntoId ?? "-"} -> ${p.mergedIntoId ?? "-"}`);
      if (COMMIT) await repos.pedRepository.update(p.id, { categoryKey: p.categoryKey ?? null, status: p.status, mergedIntoId: p.mergedIntoId ?? null } as any);
    }
  }
  // 2. aliases (matched by condition + normalised text)
  const key = (a: any) => a.pedId + "|" + a.normalizedAlias;
  const nowAl = new Map((await repos.pedAliases.listAll()).map((a) => [key(a), a]));
  const wasAl = new Map<string, any>(dump.aliases.map((a: any) => [key(a), a]));
  for (const [k, a] of wasAl) {
    const c = nowAl.get(k);
    if (!c) { act(`alias re-created: "${a.aliasText}" (ped ${a.pedId})`); if (COMMIT) await repos.pedAliases.create({ pedId: a.pedId, aliasText: a.aliasText, isPrimary: a.isPrimary, isVisible: a.isVisible, routingEnabled: a.routingEnabled, categoryKeyOverride: a.categoryKeyOverride, fallbackCategoryKey: a.fallbackCategoryKey, addedBy: a.addedBy }); continue; }
    if (c.routingEnabled !== a.routingEnabled || (c.categoryKeyOverride ?? null) !== (a.categoryKeyOverride ?? null) || (c.fallbackCategoryKey ?? null) !== (a.fallbackCategoryKey ?? null)) { act(`alias flags restored: "${a.aliasText}"`); if (COMMIT) await repos.pedAliases.setRoutingControls(c.id, { routingEnabled: a.routingEnabled, categoryKeyOverride: a.categoryKeyOverride ?? null, fallbackCategoryKey: a.fallbackCategoryKey ?? null }); }
    if (c.isVisible !== a.isVisible) { act(`alias visibility restored: "${a.aliasText}"`); if (COMMIT) await repos.pedAliases.setVisibility(c.id, a.isVisible); }
  }
  for (const [k, c] of nowAl) if (!wasAl.has(k)) { act(`alias removed (did not exist before): "${c.aliasText}"`); if (COMMIT) await repos.pedAliases.delete(c.id); }
  // 3. plan configs
  const plansNow: any[] = (await repos.planConfigs.list()) as any[];
  const wasPlans = new Map<string, any>(dump.plans.map((p: any) => [p.planName, p]));
  for (const p of plansNow) {
    const w = wasPlans.get(p.planName);
    if (!w) { act(`plan "${p.planName}" did not exist before -> deleted with its overrides and rules`); if (COMMIT) { for (const o of await repos.planOverrides.listByPlan(p.planName)) await repos.planOverrides.delete(p.planName, o.pedId); await repos.planConfigs.delete(p.planName); } continue; }
    if (J(p.categoryMap) !== J(w.categoryMap)) { act(`plan "${p.planName}": category map restored`); if (COMMIT) await repos.planConfigs.update(p.planName, { categoryMap: w.categoryMap } as any); }
  }
  // 4. plan overrides added since
  const wasOv = new Set<string>(dump.overrides.map((o: any) => o.planName + "|" + o.pedId));
  for (const o of await repos.planOverrides.listAll()) if (!wasOv.has(o.planName + "|" + o.pedId) && (!wasPlans.has(o.planName) || true)) { if (!wasPlans.has(o.planName)) continue; act(`plan override removed: ${o.planName} / ped ${o.pedId}`); if (COMMIT) await repos.planOverrides.delete(o.planName, o.pedId); }
  // 5. rules added by the focused fix
  for (const r of await repos.routingRules.listAll()) if (r.ruleKey === "custom.afp_stroke" || (r.planScope === "Activ Yuva" && !wasPlans.has("Activ Yuva"))) { act(`rule removed: ${r.ruleKey}`); if (COMMIT) { const d = await deleteRule(repos, r.ruleKey); if (d.status !== 200) throw new Error(r.ruleKey + ": " + J(d.body)); } }
  console.log(n + " change(s) " + (COMMIT ? "written" : "would be written"));
  if (COMMIT && n) await bumpMappingVersionAfterApply(repos);
})().catch((e) => { console.error("FAILED:", e); process.exitCode = 1; }).finally(() => closeDb());
