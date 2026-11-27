/**
 * READ-ONLY. Prints what a database holds for the plans this release touches (ReAssure, every Care plan) plus the
 * facts the onboarding scripts depend on (live categories, plan-rule slots in use, mapping version).
 *   node docs/four_plans/scripts/withStagingDb.cjs docs/four_plans/scripts/inspectPlans.ts
 */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();

const short = (s: unknown, n = 90) => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n - 3) + "..." : t; };

(async () => {
  const host = new URL(process.env.DATABASE_URL || "").host;
  console.log(`Database: ${host} (read-only)\n`);
  const repos = createRepositories(getDb());
  const rows: any[] = await repos.planConfigs.list();
  console.log(`== plan_configs: ${rows.length} rows ==`);
  for (const r of rows) {
    const qs: any[] = r.questions ?? [];
    const tags = qs.reduce((m: any, q) => ((m[q.tag] = (m[q.tag] ?? 0) + 1), m), {});
    const ov = await repos.planOverrides.listDetailed(r.planName);
    console.log(`  ${r.planName.padEnd(28)} insurer=${short(r.insurerName, 32).padEnd(32)} removed=${!!r.removed} disabled=${!!r.disabled} q=${qs.length} ${JSON.stringify(tags)} cat=${Object.keys(r.categoryMap ?? {}).length} illnesses=${(r.specificIllnesses ?? []).length} overrides=${JSON.stringify(r.overrides ?? null)} pedOverrides=${ov.length} addedBy=${r.addedBy}`);
  }
  const focus = rows.filter((r) => /re-?assure|care/i.test(r.planName));
  for (const r of focus) {
    console.log(`\n== ${r.planName} ==`);
    const qs: any[] = r.questions ?? [];
    qs.forEach((q, i) => console.log(`  Q${i + 1} [${q.tag}] ${q.text}`));
    console.log(`  anyOther: ${r.anyOther}`);
    console.log(`  umbrella (${r.hasUmbrella}): ${JSON.stringify(r.umbrellaQuestions)}`);
    const qIndex = (t: string) => { const i = qs.findIndex((q) => q.text.trim() === String(t).trim()); return i >= 0 ? `Q${i + 1}` : `?(${short(t, 40)})`; };
    console.log(`  categoryMap: ${Object.entries(r.categoryMap ?? {}).map(([k, v]) => `${k}->${qIndex(String(v))}`).join(", ")}`);
    console.log(`  specificIllnesses (${(r.specificIllnesses ?? []).length}):`);
    for (const s of r.specificIllnesses ?? []) console.log(`    [${s.category ?? "-"}] ${s.illness}`);
    const ov = await repos.planOverrides.listDetailed(r.planName);
    for (const o of ov) console.log(`  pedOverride: ${o.pedName} -> ${o.targetQuestion ? qIndex(o.targetQuestion) : "cat:" + o.categoryKey}`);
  }
  const restrictions: any[] = await repos.planRestrictions.listAllActive();
  console.log(`\n== active plan restrictions: ${restrictions.length} ==`);
  for (const x of restrictions) console.log(`  ${x.planName}: ${x.categoryKey} ${x.mode} ${JSON.stringify(x.keywords).slice(0, 80)}`);
  const rules: any[] = await repos.routingRules.listAll();
  const planRules = rules.filter((r) => r.stage === "plan_rule");
  console.log(`\n== plan_rule slots in use: ${planRules.map((r) => `${r.position}:${r.ruleKey}${r.planScope ? "@" + r.planScope : ""}${r.enabled ? "" : "(off)"}`).join(", ")}`);
  console.log(`\n== live categories (${(await repos.categories.list()).length}): ${(await repos.categories.list()).map((c: any) => c.categoryKey).join(", ")}`);
  console.log(`\nmapping version: ${await repos.mappingState.getVersion()}`);
})().finally(() => closeDb());
