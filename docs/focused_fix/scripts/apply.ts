/**
 * Focused medical-mapping corrections + alias removal (staging by default: writes to whatever DATABASE_URL points at).
 *   npx tsx docs/focused_fix/scripts/apply.ts            # dry run (prints everything it would do)
 *   npx tsx docs/focused_fix/scripts/apply.ts --commit   # writes, then bumps the mapping version
 * A full before-image of the touched tables is in docs/focused_fix/backup/dump_before.json (restore.ts reads it).
 */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { normalizeDictionaryKey } from "../../../src/mapping/helpers.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
import { loadTestedRemovals } from "./testedRemovals.js";
dotenv.config();
const COMMIT = process.argv.includes("--commit");
const BY = "focused-fix-2026-11";
const log: string[] = [];
const say = (s: string) => { log.push(s); console.log(s); };

// 1. clear wrong-category cases (name, expected current, new category)
const CATEGORY_FIXES: Array<[string, string, string]> = [
  ["Narcolepsy", "psychiatric", "neuro"], // chronic neurological sleep disorder (ICD G47.4), not a psychiatric illness
  ["Myalgic encephalomyelitis", "psychiatric", "neuro"], // ME/CFS is classed with nervous-system diseases (ICD G93.3), not psychiatric
  ["Chronic fatigue", "psychiatric", "ambiguous_symptom"], // a symptom (same as "Fatigue"), not a psychiatric illness
];
// 2. UK / US duplicate conditions: [UK name kept, US name retired]
const PAIRS: Array<[string, string]> = [
  ["Aplastic anaemia", "Aplastic anemia"], ["Goitre", "Goiter"], ["gynaecomastia", "Gynecomastia"], ["Haemochromatosis", "Hemochromatosis"],
  ["Haemophilia", "Hemophilia"], ["Iron deficiency anaemia", "Iron deficiency anemia"], ["Phaeochromocytoma", "Pheochromocytoma"],
  ["Polycythaemia vera", "Polycythemia vera"], ["Sickle cell anaemia", "Sickle cell anemia"], ["Thalassaemia", "Thalassemia"],
  ["Transient ischaemic attack", "Transient ischemic attack"],
];
// 3. aliases that are UK spellings of their condition are kept; every other non-canonical alias is removed
const KEEP_UK_ALIASES = new Set(["coeliac disease", "coeliac enteropathy"]);
// 4. Activ Fit Preferred: neuro -> Q9 (brain / spine / nervous system), stroke conditions stay on Q17 "Stroke"
const AFP_STROKE_PEDS = ["Cerebrovascular Accident", "Ischemic stroke", "Hemorrhagic stroke"];
// 5. Aspire: Q1 is a closed list of severe diseases; digestive / respiratory / kidney categories go to the catch-all except the listed diseases
const ASPIRE_CATEGORIES = ["digestive", "respiratory", "kidney"];
const ASPIRE_Q1_PEDS = [
  "Crohn's disease", "Ulcerative colitis", "Inflammatory Bowel Disease",
  "Chronic obstructive pulmonary disease", "Emphysema", "Chronic bronchitis", "Interstitial lung disease", "Pulmonary fibrosis", "Respiratory failure",
  "Kidney failure", "Renal failure", "Chronic kidney disease", "ESRD", "End stage renal disease", "Dialysis", "Acute kidney injury", "Kidney transplant", "Renal transplant",
];

(async () => {
  const repos = createRepositories(getDb());
  const peds = await repos.pedRepository.list();
  const aliases = await repos.pedAliases.listAll();
  const byName = new Map(peds.filter((p) => p.mergedIntoId == null).map((p) => [p.canonicalName.toLowerCase(), p]));
  const pedById = new Map(peds.map((p) => [p.id, p]));
  const need = (n: string) => { const p = byName.get(n.toLowerCase()); if (!p) throw new Error("PED not found: " + n); return p; };
  say(`MODE: ${COMMIT ? "COMMIT" : "DRY RUN"}  host: ${new URL(process.env.DATABASE_URL || "").host}`);
  // D1 = A (owner, 22 Nov 2026): only alias rows that the staging test removed may be removed (see testedRemovals.ts)
  const tested = loadTestedRemovals();
  const leftInPlace: string[] = [];
  say(`GUARD     only the ${tested.list.length} alias rows removed in the staging test can be removed; any other alias is left in place`);

  const hist = async (pedId: number | null, entityType: any, action: string, previousValue: unknown, newValue: unknown, reason: string) => { if (COMMIT) await repos.mappingHistory.record({ pedId, entityType, action, previousValue: previousValue as any, newValue: newValue as any, reason, performedBy: BY }); };

  // ── 1. category fixes ──
  for (const [name, expected, to] of CATEGORY_FIXES) {
    const p = need(name);
    if (p.categoryKey !== expected) { say(`SKIP category ${name}: currently ${p.categoryKey}, expected ${expected}`); continue; }
    say(`CATEGORY  ${name}: ${expected} -> ${to}`);
    if (COMMIT) { await repos.pedRepository.update(p.id, { categoryKey: to }); await hist(p.id, "ped", "category_changed", { categoryKey: expected }, { categoryKey: to }, "Focused fix: obviously wrong category"); }
  }

  // ── 2. UK / US duplicates ──
  const removedAliasIds = new Set<number>(); // US-duplicate aliases actually removed
  const usAliasIds = new Set<number>(); // every alias of a US duplicate: handled here, never a step-3 candidate
  for (const [ukName, usName] of PAIRS) {
    const uk = need(ukName), us = need(usName);
    const usAll = aliases.filter((a) => a.pedId === us.id);
    for (const a of usAll) usAliasIds.add(a.id);
    const usAliases = usAll.filter(tested.isTested);
    const usLeft = usAll.filter((a) => !tested.isTested(a));
    for (const a of usLeft) leftInPlace.push(`"${a.aliasText}" #${a.id} (${usName})`);
    const anyVisible = usAliases.some((a) => a.isVisible);
    const newCat = uk.categoryKey ?? us.categoryKey;
    say(`MERGE     "${usName}" [${us.categoryKey}] -> UK "${ukName}" [${uk.categoryKey ?? "-"} -> ${newCat}]; US aliases removed: ${usAliases.map((a) => a.aliasText).join(", ")}${usLeft.length ? `; left in place: ${usLeft.map((a) => a.aliasText).join(", ")}` : ""}`);
    for (const a of usAliases) removedAliasIds.add(a.id);
    if (COMMIT) {
      if (newCat !== uk.categoryKey) { await repos.pedRepository.update(uk.id, { categoryKey: newCat }); await hist(uk.id, "ped", "category_changed", { categoryKey: uk.categoryKey }, { categoryKey: newCat }, `Focused fix: UK spelling takes the category of the US duplicate "${usName}"`); }
      for (const a of usAliases) { await repos.pedAliases.delete(a.id); await hist(us.id, "alias", "alias_removed", { aliasText: a.aliasText }, null, "Focused fix: US spelling variant removed (UK spelling retained)"); }
      await repos.pedRepository.update(us.id, { status: "deprecated", mergedIntoId: uk.id });
      await hist(us.id, "ped", "merged", { canonicalName: usName, status: us.status }, { mergedIntoId: uk.id, status: "deprecated" }, `Focused fix: US spelling duplicate merged into UK spelling "${ukName}"`);
      if (anyVisible) for (const a of aliases.filter((x) => x.pedId === uk.id && !x.isVisible)) await repos.pedAliases.setVisibility(a.id, true);
    }
  }

  // ── 3. remove non-canonical, non-UK-variant aliases of active conditions ──
  const candidates = aliases.filter((a) => { const p = pedById.get(a.pedId); return p && p.mergedIntoId == null && a.aliasText !== p.canonicalName && !KEEP_UK_ALIASES.has(a.aliasText.toLowerCase()) && !usAliasIds.has(a.id); });
  const toRemove = candidates.filter(tested.isTested);
  for (const a of candidates.filter((x) => !tested.isTested(x))) leftInPlace.push(`"${a.aliasText}" #${a.id} (${pedById.get(a.pedId)?.canonicalName})`);
  say(`ALIASES   removing ${toRemove.length} non-canonical aliases (keeping UK variants: ${[...KEEP_UK_ALIASES].join(", ")}; keeping ${aliases.filter((a) => !pedById.has(a.pedId)).length} lifestyle keyword entries that belong to no condition)`);
  say(`LEFT      ${leftInPlace.length} alias rows were not removed in the staging test and are left in place${leftInPlace.length ? ": " + leftInPlace.join(", ") : ""}`);
  const removedHere = new Set([...removedAliasIds, ...toRemove.map((a) => a.id)]);
  const notRemoved = tested.list.filter((t) => !removedHere.has(t.id));
  say(`CHECK     listed rows not removed here: ${notRemoved.length}${notRemoved.length ? " (" + notRemoved.map((t) => `"${t.aliasText}" #${t.id}`).join(", ") + ")" : ""}`);
  for (const a of toRemove) { if (COMMIT) { await repos.pedAliases.delete(a.id); await hist(a.pedId, "alias", "alias_removed", { aliasText: a.aliasText, routingEnabled: a.routingEnabled, categoryKeyOverride: a.categoryKeyOverride, fallbackCategoryKey: a.fallbackCategoryKey }, null, "Focused fix: alias removed (only UK spelling variants are retained)"); } }

  // ── 4. a condition whose only working lookup key was a removed alias keeps a working key for its own canonical name ──
  const gone = new Set([...removedAliasIds, ...toRemove.map((a) => a.id)]);
  for (const p of peds.filter((x) => x.mergedIntoId == null && !PAIRS.some(([, us]) => us === x.canonicalName))) {
    const mine = aliases.filter((a) => a.pedId === p.id);
    const hadWorking = mine.some((a) => a.routingEnabled);
    const stillWorking = mine.some((a) => a.routingEnabled && !gone.has(a.id));
    if (!hadWorking || stillWorking) continue;
    const canon = mine.find((a) => !gone.has(a.id) && a.aliasText === p.canonicalName);
    if (canon) { say(`CANON KEY ${p.canonicalName}: only working key was a removed alias -> enabling routing on its canonical-name entry`); if (COMMIT) { await repos.pedAliases.setRoutingControls(canon.id, { routingEnabled: true }); await hist(p.id, "alias", "updated", { routingEnabled: false }, { routingEnabled: true }, "Focused fix: canonical name must keep a working lookup key"); } }
    else { say(`CANON KEY ${p.canonicalName}: only working key was a removed alias -> adding canonical-name entry`); if (COMMIT) { await repos.pedAliases.create({ pedId: p.id, aliasText: p.canonicalName, isPrimary: false, isVisible: true, routingEnabled: true, categoryKeyOverride: null, fallbackCategoryKey: null, addedBy: BY }); await hist(p.id, "alias", "alias_added", null, { aliasText: p.canonicalName }, "Focused fix: canonical name must keep a working lookup key"); } }
  }

  // ── 5. Activ Fit Preferred: neuro -> Q9; stroke conditions stay on Q17 ──
  const afp: any = await repos.planConfigs.get("Activ Fit Preferred");
  const q = (plan: any, n: number) => plan.questions[n - 1].text as string;
  if (!/brain/i.test(q(afp, 9)) || q(afp, 17).trim() !== "Stroke") throw new Error("Activ Fit Preferred question layout changed");
  say(`PLAN MAP  Activ Fit Preferred: neuro "${String(afp.categoryMap.neuro).slice(0, 20)}" -> Q9; stroke overrides -> Q17: ${AFP_STROKE_PEDS.join(", ")}`);
  if (COMMIT) {
    await repos.planConfigs.update("Activ Fit Preferred", { categoryMap: { ...afp.categoryMap, neuro: q(afp, 9) } } as any);
    await hist(null, "plan_config", "updated", { neuro: afp.categoryMap.neuro }, { neuro: q(afp, 9) }, "Focused fix: Activ Fit Preferred neurological conditions -> Q9 (brain / spine / nervous system); Q17 is 'Stroke' only");
    for (const n of AFP_STROKE_PEDS) { const p = need(n); await repos.planOverrides.upsert({ planName: "Activ Fit Preferred", pedId: p.id, categoryKey: null, targetQuestion: q(afp, 17), reason: "Stroke conditions keep the plan's Stroke question (Q17) now that neurological conditions go to Q9", addedBy: BY } as any); await hist(p.id, "plan_override", "created", null, { plan: "Activ Fit Preferred", question: "Q17" }, "Focused fix"); }
  }

  // ── 6. Aspire: closed severe-disease list ──
  const asp: any = await repos.planConfigs.get("Aspire");
  if (!/following diseases/i.test(q(asp, 1))) throw new Error("Aspire question layout changed");
  say(`PLAN MAP  Aspire: ${ASPIRE_CATEGORIES.join(", ")} -> catch-all (Q7); ${ASPIRE_Q1_PEDS.length} named severe conditions pinned to Q1`);
  const newAspMap = { ...asp.categoryMap }; for (const c of ASPIRE_CATEGORIES) newAspMap[c] = asp.anyOther;
  if (COMMIT) {
    await repos.planConfigs.update("Aspire", { categoryMap: newAspMap } as any);
    await hist(null, "plan_config", "updated", Object.fromEntries(ASPIRE_CATEGORIES.map((c) => [c, "Q1"])), Object.fromEntries(ASPIRE_CATEGORIES.map((c) => [c, "Q7"])), "Focused fix: Aspire Q1 lists specific severe diseases; milder digestive/respiratory/kidney conditions belong to Q7");
    for (const n of ASPIRE_Q1_PEDS) { const p = byName.get(n.toLowerCase()); if (!p) { say(`  (Aspire pin skipped, PED not found: ${n})`); continue; } await repos.planOverrides.upsert({ planName: "Aspire", pedId: p.id, categoryKey: null, targetQuestion: q(asp, 1), reason: "Named in Aspire Q1 (severe disease list)", addedBy: BY } as any); await hist(p.id, "plan_override", "created", null, { plan: "Aspire", question: "Q1" }, "Focused fix"); }
  }

  if (COMMIT) await bumpMappingVersionAfterApply(repos);
  // the database name is part of the file name, so a production run never overwrites the staging run's logs
  fs.writeFileSync(`docs/focused_fix/backup/apply_${COMMIT ? "commit" : "dryrun"}_${new URL(process.env.DATABASE_URL || "").host.split(".")[0]}.log`, log.join("\n"));
  console.log(COMMIT ? "DONE (written)." : "DRY RUN only — nothing written.");
})().catch((e) => { console.error("FAILED:", e); process.exitCode = 1; }).finally(() => closeDb());
