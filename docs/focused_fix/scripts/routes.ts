/**
 * Focused fix — read-only route capture: runs the real deterministic engine on the live staging data for a term list
 * and writes {term|plan: "route | rule"} so a before/after diff can show exactly what a change moved.
 *   npx tsx docs/focused_fix/scripts/routes.ts <label> [extraTermsFile.json]
 */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../../src/mapping/routingEngine.js";
import { normalizeText } from "../../../src/mapping/helpers.js";
import { dbRowToPlanConfig, toPlanPedOverrides, toPlanRestrictions } from "../../../src/server/planConfigUtils.js";
dotenv.config();
(async () => {
  const label = process.argv[2] || "snap";
  const repos = createRepositories(getDb());
  const peds = (await repos.pedRepository.list()).filter((p) => p.mergedIntoId == null);
  const aliases = await repos.pedAliases.listAll();
  const terms = new Set<string>();
  for (const p of peds) terms.add(p.canonicalName);
  for (const a of aliases) terms.add(a.aliasText);
  const extra = process.argv[3] && fs.existsSync(process.argv[3]) ? JSON.parse(fs.readFileSync(process.argv[3], "utf8")) : [];
  for (const t of extra) terms.add(t);
  const snap = await getMappingSnapshot(repos);
  const restrictions = await repos.planRestrictions.listAllActive();
  const out: Record<string, string> = {};
  const planNames: string[] = [];
  for (const row of (await repos.planConfigs.list()) as any[]) {
    if (row.removed || row.disabled) continue;
    const cfg: any = dbRowToPlanConfig(row);
    cfg.restrictions = toPlanRestrictions(restrictions.filter((r) => r.planName === row.planName));
    cfg.pedOverrides = toPlanPedOverrides(await repos.planOverrides.listDetailed(row.planName));
    planNames.push(row.planName);
    const qs: Array<{ text: string }> = row.questions;
    const pos = (t: string) => { const i = qs.findIndex((q) => normalizeText(q.text) === normalizeText(t)); return i < 0 ? 0 : i + 1; };
    const catchPos = pos(cfg.anyOther);
    for (const term of terms) {
      const { result, trace } = runDeterministicPipeline(term, row.planName, cfg, snap);
      let route: string;
      if (!result) route = "AI";
      else if (result.match_type === "NON_AILMENT") route = "NON_AILMENT";
      else { const q = pos(result.matched_question); route = q === catchPos ? "catch-all" : "Q" + q; }
      out[term + "||" + row.planName] = route + " | " + trace.decidedBy;
    }
  }
  fs.writeFileSync(`docs/focused_fix/backup/routes_${label}.json`, JSON.stringify({ label, version: snap.version, plans: planNames, terms: terms.size, routes: out }));
  console.log(label, "version", snap.version, "plans", planNames.length, "terms", terms.size, "routes", Object.keys(out).length);
})().finally(() => closeDb());
