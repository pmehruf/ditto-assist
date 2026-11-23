/** Read-only simulation of a "suggestion-only" Diabetes entry: search-box result + any plan-specific mapping that would see it. */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { buildGroupedSuggestions } from "../../../src/constants/pedSynonymGroups.js";
import { getMappingSnapshot } from "../../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../../src/mapping/routingEngine.js";
import { normalizeText, normalizeDictionaryKey } from "../../../src/mapping/helpers.js";
import { dbRowToPlanConfig, toPlanPedOverrides, toPlanRestrictions } from "../../../src/server/planConfigUtils.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const peds = await repos.pedRepository.list();
  const t2 = peds.find((p) => p.canonicalName === "Type 2 diabetes mellitus")!;
  const ov = (await repos.planOverrides.listAll()).filter((o) => o.pedId === t2.id);
  console.log("Type 2 diabetes mellitus = PED", t2.id, "| plan-specific mappings on it:", ov.length ? ov.map((o) => o.planName).join(", ") : "none");
  const al = await repos.pedAliases.listAll();
  const now = al.filter((a) => a.isVisible).map((a) => a.aliasText);
  for (const q of ["diab", "diabetes", "Diabetes"]) {
    const s = (t: string[]) => buildGroupedSuggestions(t, q, []).slice(0, 3).map((x: any) => x.insertValue + (x.aliases.length ? " (" + x.aliases.join(" / ") + ")" : "")).join("  |  ");
    console.log(`typed "${q}"\n   now:        ${s(now)}\n   with fix:   ${s([...now, "Diabetes"])}`);
  }
  // routing with a routing-disabled "Diabetes" entry added to the dictionary (overrides unaffected: none on this PED)
  const snap: any = await getMappingSnapshot(repos);
  const snapFix: any = { ...snap, aliases: new Map(snap.aliases) };
  snapFix.aliases.set(normalizeDictionaryKey("Diabetes"), { pedId: t2.id, pedCategory: t2.categoryKey, routingEnabled: false, categoryOverride: null, fallbackCategory: null });
  const restr = await repos.planRestrictions.listAllActive();
  const terms = Array.from(new Set([...peds.filter((p) => p.mergedIntoId == null).map((p) => p.canonicalName), ...al.map((a) => a.aliasText), "diabetes", "Diabetes", "diabetes mellitus", "diabetes insipidus", "DM", "sugar", "high blood sugar"]));
  let n = 0, d = 0; const ex: string[] = [];
  for (const row of ((await repos.planConfigs.list()) as any[]).filter((r) => !r.removed && !r.disabled)) {
    const cfg: any = dbRowToPlanConfig(row); cfg.restrictions = toPlanRestrictions(restr.filter((r) => r.planName === row.planName)); cfg.pedOverrides = toPlanPedOverrides(await repos.planOverrides.listDetailed(row.planName));
    for (const t of terms) { const a = runDeterministicPipeline(t, row.planName, cfg, snap), b = runDeterministicPipeline(t, row.planName, cfg, snapFix); n++; const ra = a.result ? a.result.matched_question : "AI", rb = b.result ? b.result.matched_question : "AI"; if (normalizeText(ra) !== normalizeText(rb)) { d++; if (ex.length < 10) ex.push(row.planName + " / " + t); } }
  }
  console.log("routing check with the suggestion-only entry: lookups", n, "| route changes", d, ex);
})().finally(() => closeDb());
