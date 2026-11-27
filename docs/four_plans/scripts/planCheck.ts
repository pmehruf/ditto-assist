/**
 * READ-ONLY. After a commit: what a database now holds for each named plan (questions by tag, catch-all, category map,
 * specific illnesses, plan mappings, plan rules, restrictions) plus the mapping version. Generalises
 * docs/focused_fix/scripts/yuvaCheck.ts.
 *   node docs/four_plans/scripts/withStagingDb.cjs docs/four_plans/scripts/planCheck.ts "Care Ultimate" "Care Heart" "Care Freedom" "Reassure 2.0"
 */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();

(async () => {
  const names = process.argv.slice(2);
  if (!names.length) { console.error("usage: planCheck.ts <plan name> [...]"); process.exitCode = 2; return; }
  console.log(`Database: ${new URL(process.env.DATABASE_URL || "").host} (read-only)`);
  const repos = createRepositories(getDb());
  const rules = await repos.routingRules.listAll();
  const restrictions = await repos.planRestrictions.listAllActive();
  for (const name of names) {
    const p: any = await repos.planConfigs.get(name);
    if (!p) { console.log(`\n${name}: NOT IN THIS DATABASE`); continue; }
    const qs: any[] = p.questions;
    const tags = qs.reduce((m: any, q) => ((m[q.tag] = (m[q.tag] ?? 0) + 1), m), {});
    const ov = await repos.planOverrides.listDetailed(name);
    const planRules = rules.filter((r: any) => r.planScope === name);
    console.log(`\n${p.planName} | insurer: ${p.insurerName} | removed: ${p.removed} | disabled: ${p.disabled} | addedBy: ${p.addedBy}`);
    console.log(`  questions: ${qs.length} ${JSON.stringify(tags)} | catch-all is Q${qs.findIndex((q) => q.text.trim() === String(p.anyOther).trim()) + 1}: ${String(p.anyOther).slice(0, 60)}`);
    console.log(`  categoryMap entries: ${Object.keys(p.categoryMap ?? {}).length} | specificIllnesses: ${(p.specificIllnesses ?? []).length} | umbrella: ${p.hasUmbrella} ${(p.umbrellaQuestions ?? []).length}`);
    console.log(`  plan mappings: ${ov.length} | plan rules: ${planRules.length} ${planRules.map((r: any) => r.ruleKey + "@" + r.position + (r.enabled ? "" : "(off)")).join(", ")}`);
    console.log(`  restrictions: ${restrictions.filter((r: any) => r.planName === name).map((r: any) => `${r.categoryKey} ${r.mode}`).join(", ") || "none"}`);
  }
  console.log(`\nmapping version: ${await repos.mappingState.getVersion()}`);
})().finally(() => closeDb());
