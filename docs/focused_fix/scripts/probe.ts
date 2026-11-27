/** Read-only: route only the given terms on every active plan (live staging data).  npx tsx docs/focused_fix/scripts/probe.ts "term1" "term2" ... */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../../src/mapping/routingEngine.js";
import { normalizeText } from "../../../src/mapping/helpers.js";
import { dbRowToPlanConfig, toPlanPedOverrides, toPlanRestrictions } from "../../../src/server/planConfigUtils.js";
dotenv.config();
(async () => {
  const terms = process.argv.slice(2);
  const repos = createRepositories(getDb());
  const snap = await getMappingSnapshot(repos);
  const restr = await repos.planRestrictions.listAllActive();
  const rows = ((await repos.planConfigs.list()) as any[]).filter((r) => !r.removed && !r.disabled);
  const cfgs: any[] = [];
  for (const row of rows) { const cfg: any = dbRowToPlanConfig(row); cfg.restrictions = toPlanRestrictions(restr.filter((r) => r.planName === row.planName)); cfg.pedOverrides = toPlanPedOverrides(await repos.planOverrides.listDetailed(row.planName)); cfgs.push({ row, cfg }); }
  console.log("v" + snap.version + "  " + cfgs.map((c) => c.row.planName.replace("Activ Fit Preferred", "AFP").replace("Activ One Max", "ONE").replace("Activ Yuva", "YUV").replace("Care Supreme V2", "CS2").replace("Optima Secure", "OPT").replace("Reassure 2.0", "REA").replace("Aspire", "ASP")).join("  "));
  for (const t of terms) {
    const out = cfgs.map(({ row, cfg }) => { const { result, trace } = runDeterministicPipeline(t, row.planName, cfg, snap); const qs: any[] = row.questions; const pos = (x: string) => qs.findIndex((q) => normalizeText(q.text) === normalizeText(x)) + 1; if (!result) return "AI"; if (result.match_type === "NON_AILMENT") return "non-ail"; const q = pos(result.matched_question); return (q === pos(cfg.anyOther) ? "catch" : "Q" + q) + "/" + trace.decidedBy.replace(/primitive\.|family\.|custom\./, "").slice(0, 12); });
    console.log(t.padEnd(30) + out.join("  "));
  }
})().finally(() => closeDb());
