/** Search-box suggestions only (visible, routing switched off), e.g. "Diabetes type 2" -> Type 2 diabetes mellitus.
 *  Before writing it SIMULATES every lookup on every plan with the new entries (including plan-specific mappings, which match on every
 *  name of a condition) and refuses to write if any answer would change.
 *  npx tsx docs/focused_fix/scripts/addSuggestions.ts            # dry run + simulation
 *  npx tsx docs/focused_fix/scripts/addSuggestions.ts --commit   # writes if the simulation shows zero answer changes (re-runnable) */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../../src/mapping/routingEngine.js";
import { normalizeText, normalizeDictionaryKey } from "../../../src/mapping/helpers.js";
import { dbRowToPlanConfig, toPlanPedOverrides, toPlanRestrictions } from "../../../src/server/planConfigUtils.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
const COMMIT = process.argv.includes("--commit");
const WANT: Array<[string, string]> = [["Diabetes type 2", "Type 2 diabetes mellitus"], ["Diabetes type 1", "Type 1 diabetes mellitus"]];
(async () => {
  const repos = createRepositories(getDb());
  console.log(`${COMMIT ? "COMMIT" : "DRY RUN"} on ${new URL(process.env.DATABASE_URL || "").host}`);
  const peds = await repos.pedRepository.list();
  const aliases = await repos.pedAliases.listAll();
  const keys = new Map(aliases.map((a) => [a.normalizedAlias, a]));
  const todo: Array<{ text: string; ped: any }> = [];
  for (const [text, name] of WANT) {
    const ped = peds.find((p) => p.canonicalName === name && p.mergedIntoId == null);
    if (!ped) throw new Error(`Condition "${name}" not found`);
    const ex = keys.get(normalizeDictionaryKey(text));
    if (ex) { console.log(`Already present: "${ex.aliasText}" (condition ${ex.pedId}) — skipped`); continue; }
    const ov = (await repos.planOverrides.listAll()).filter((o) => o.pedId === ped.id).map((o) => o.planName);
    console.log(`Would add: "${text}" -> ${name} (condition ${ped.id}), visible = yes, routing = OFF; plan-specific mappings on this condition: ${ov.length ? ov.join(", ") : "none"}`);
    todo.push({ text, ped });
  }
  if (!todo.length) return;
  // simulation: dictionary entry (routing off) + the extra name added to any plan-specific mapping of the same condition
  const snap: any = await getMappingSnapshot(repos);
  const snapNew: any = { ...snap, aliases: new Map(snap.aliases) };
  for (const t of todo) snapNew.aliases.set(normalizeDictionaryKey(t.text), { pedId: t.ped.id, pedCategory: t.ped.categoryKey, routingEnabled: false, categoryOverride: null, fallbackCategory: null });
  const restr = await repos.planRestrictions.listAllActive();
  const terms = Array.from(new Set([...peds.filter((p) => p.mergedIntoId == null).map((p) => p.canonicalName), ...aliases.map((a) => a.aliasText), ...todo.map((t) => t.text), "diabetes", "diabetes type 1", "diabetes type 2", "type 1 diabetes", "type 2 diabetes", "diabetes insipidus", "non insulin dependent diabetes", "insulin dependent diabetes", "gestational diabetes"]));
  let n = 0; const changed: string[] = [];
  for (const row of ((await repos.planConfigs.list()) as any[]).filter((r) => !r.removed && !r.disabled)) {
    const cfg: any = dbRowToPlanConfig(row); cfg.restrictions = toPlanRestrictions(restr.filter((r) => r.planName === row.planName)); cfg.pedOverrides = toPlanPedOverrides(await repos.planOverrides.listDetailed(row.planName));
    const cfgNew: any = { ...cfg, pedOverrides: cfg.pedOverrides.map((o: any) => { const add = todo.filter((t) => t.ped.id === o.pedId).map((t) => normalizeDictionaryKey(t.text)); return add.length ? { ...o, aliases: Array.from(new Set([...o.aliases, ...add])) } : o; }) };
    for (const t of terms) { const a = runDeterministicPipeline(t, row.planName, cfg, snap), b = runDeterministicPipeline(t, row.planName, cfgNew, snapNew); n++; const ra = a.result ? normalizeText(a.result.matched_question) : "AI", rb = b.result ? normalizeText(b.result.matched_question) : "AI"; if (ra !== rb) changed.push(`${row.planName} / "${t}": ${ra.slice(0, 40)} -> ${rb.slice(0, 40)}`); }
  }
  console.log(`Simulation: ${n} lookups on all active plans, answer changes: ${changed.length}`, changed.slice(0, 10));
  if (!COMMIT) return;
  if (changed.length) throw new Error("Refusing to write: the simulation shows answer changes (listed above).");
  for (const t of todo) {
    await repos.pedAliases.create({ pedId: t.ped.id, aliasText: t.text, isPrimary: false, isVisible: true, routingEnabled: false, categoryKeyOverride: null, fallbackCategoryKey: null, addedBy: "focused-fix-2026-11" });
    await repos.mappingHistory.record({ pedId: t.ped.id, entityType: "alias", action: "alias_added", previousValue: null as any, newValue: { aliasText: t.text, isVisible: true, routingEnabled: false } as any, reason: "Search-box suggestion only (routing off)", performedBy: "focused-fix-2026-11" });
    console.log(`Added "${t.text}"`);
  }
  await bumpMappingVersionAfterApply(repos);
})().catch((e) => { console.error("FAILED:", e.message ?? e); process.exitCode = 1; }).finally(() => closeDb());
