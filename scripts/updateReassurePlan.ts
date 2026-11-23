/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Niva Bupa ReAssure 2.0 / 3.0 (November 2026). ReAssure 3.0 has the same declaration questions and the same specific
 * illness list as ReAssure 2.0 (the owner's sheet, tab "NB ReAssure 2.0/3.0"), so it is NOT a new plan: the plan stored
 * as "Reassure 2.0" is offered in the plan picker as "ReAssure 2.0 / 3.0" (src/utils/planDisplayLabel.ts — the same way
 * "Optima Secure" is offered as "Optima Secure / Secure +"). The plan key, its mappings and its history stay as they are.
 *
 * This script covers the two owner decisions that WOULD change data (scripts/planOnboarding/ownerCalls.ts):
 *   reassureWording = "sheet"    -> the stored question wording is replaced by the sheet's new "applicants" wording
 *                                   (category map and plan-specific mappings follow the new text);
 *   reassureQ7      = "umbrella" -> the sheet's Q7 (insurance ever declined / postponed / loaded) is added as a
 *                                   reminder (umbrella) question.
 * With the defaults ("keep", "leave-out") there is nothing to write. Every run also checks the ReAssure 3.0 specific
 * illness list against the catalog, and proves the wording change moves no condition to a different question.
 *
 * USAGE
 *   npx tsx scripts/updateReassurePlan.ts            # dry run
 *   npx tsx scripts/updateReassurePlan.ts --commit   # writes (refused until the owner's decisions are confirmed)
 */
import dotenv from "dotenv";
import { getDb, closeDb } from "../src/server/db/client.js";
import { createRepositories } from "../src/server/db/repositories/index.js";
import { loadWorld } from "../src/server/mappingChange.js";
import { runDeterministicPipeline } from "../src/mapping/routingEngine.js";
import { normalizeText } from "../src/mapping/helpers.js";
import { matchSpecificIllness } from "../src/specificIllnessEngine.js";
import type { PlanConfig } from "../src/types.js";
import { bumpMappingVersionAfterApply } from "./_mappingVersion.js";
import { OWNER_CALLS, OWNER_CALLS_CONFIRMED, OWNER_CALLS_PREVIEW } from "./planOnboarding/ownerCalls.js";

dotenv.config();

const COMMIT = process.argv.includes("--commit");
const PLAN_NAME = "Reassure 2.0";
const ADDED_BY = "updateReassurePlan script";

/** The sheet's wording, verbatim. Each stored question is matched to its new wording by `key`. */
const SHEET: Array<{ key: RegExp; text: string }> = [
  { key: /common cold/i, text: "Other than common cold, flu, infections, minor injury or other minor ailments; have the applicants ever been diagnosed with any disease and/or hospitalized for more than 5 days and/or undergone/advised to undergo any surgical procedures and/or taken any medication/had any symptoms for more than 14 days? Medication including but not limited to inhalers, injections, oral drugs and external medical applications on body parts." },
  { key: /adverse findings/i, text: "Have any applicants ever had adverse findings on any diagnostic tests or investigations related to Thyroid Profile, Lipid Profile, Treadmill test, Angiography, Echocardiography, Endoscopy, Ultrasound, CT Scan, MRI, Biopsy, and FNAC?" },
  { key: /diabetes/i, text: "Do any applicants have diabetes or pre-diabetes or EVER had high blood sugar?" },
  { key: /hypertension/i, text: "Do any applicants have Hypertension or High Blood Pressure?" },
  { key: /genetic/i, text: "Have any applicants ever been diagnosed or treated for any genetic/hereditary disorders or HIV/AIDS?" },
  { key: /psychiatric/i, text: "Have any applicants ever been diagnosed or treated for any mental/ psychiatric disorders?" },
];
const Q7 = "Has any proposal for life, health, hospital daily cash, or critical illness insurance on the life of the applicants ever been declined/postponed/loaded, or subjected to any special conditions by any insurance company?";

/** The ReAssure 3.0 list as the owner gave it (Product UIN NBHHLIP26047V012526), split into what an advisor would type. */
const REASSURE_3_ITEMS: Array<[string, string[]]> = [
  ["i. Pancreatitis and stones in biliary and urinary system", ["Pancreatitis", "Gallstones", "Kidney stones", "Ureteric stone"]],
  ["ii. Cataract, Glaucoma and Retinal Detachment", ["Cataract", "Glaucoma", "Retinal detachment"]],
  ["iii. Hyperplasia of prostate, Hydrocele and Spermatocele", ["BPH", "Enlarged prostate", "Hydrocele", "Spermatocele"]],
  ["iv. Prolapse of uterus or cervix, Endometriosis, Fibroids, PCOD, Hysterectomy unless necessitated by malignancy", ["Uterine prolapse", "Endometriosis", "Fibroids", "PCOD", "Hysterectomy"]],
  ["v. Hemorrhoids, Fissure, Fistula or Abscess of anal and rectal region", ["Hemorrhoids", "Piles", "Fissure", "Fistula", "Perianal abscess"]],
  ["vi. Hernia of any site or type", ["Hernia", "Inguinal hernia"]],
  ["vii. Osteoarthritis, Joint Replacement, Osteoporosis, Systemic Connective Tissue Disorders, Inflammatory Polyarthropathies, Rheumatoid Arthritis, Gout, Intervertebral Disc Disorders, Arthroscopic Surgeries for Ligament Repair", ["Osteoarthritis", "Knee replacement", "Osteoporosis", "Rheumatoid arthritis", "Gout", "Slipped disc", "ACL tear"]],
  ["viii. Varicose veins of lower extremities", ["Varicose veins"]],
  ["ix. All internal or external benign neoplasms / tumours, cysts, sinus, polyps, nodules, mass or lump", ["Lipoma", "Cyst", "Polyp", "Nodule", "Lump"]],
  ["x. Ulcer, erosion or varices of Gastrointestinal tract", ["Gastric ulcer", "Peptic ulcer", "Gastric erosion", "Oesophageal varices"]],
  ["xi. Surgical treatment for diseases of middle ear and mastoid, incl. Otitis Media; Cholesteatoma; Perforation of Tympanic Membrane; Tonsils and Adenoids; Nasal Septum; Nasal Sinuses", ["Otitis media", "Mastoiditis", "Cholesteatoma", "Perforated eardrum", "Tonsillitis", "Adenoids", "Deviated nasal septum", "Sinusitis"]],
];

async function main() {
  const host = new URL(process.env.DATABASE_URL || "").host;
  console.log(`Database: ${host}\nPlan: ${PLAN_NAME} (offered as "ReAssure 2.0 / 3.0")\nMode: ${COMMIT ? "COMMIT (writes)" : "dry run (nothing is written)"}\n`);
  console.log(`== Owner decisions this run uses ==\n  - wording: ${OWNER_CALLS.reassureWording === "sheet" ? "the sheet's new wording" : "keep the wording the tool has today"}\n  - Q7 (insurance declined / postponed / loaded): ${OWNER_CALLS.reassureQ7 === "umbrella" ? "added as a reminder (umbrella) question" : "left out"}\n  Confirmed by the owner: ${OWNER_CALLS_CONFIRMED && !OWNER_CALLS_PREVIEW ? "yes" : "NO (dry run only)"}\n`);
  if (COMMIT && (!OWNER_CALLS_CONFIRMED || OWNER_CALLS_PREVIEW)) throw new Error("--commit refused: the owner's decisions are not confirmed yet (scripts/planOnboarding/ownerCalls.ts).");

  const repos = createRepositories(getDb());
  const row: any = await repos.planConfigs.get(PLAN_NAME);
  if (!row || row.removed) throw new Error(`No live "${PLAN_NAME}" plan in this database.`);
  const stored: Array<{ text: string; tag: string }> = row.questions;

  // ── 1. The new question list ──
  const textMap = new Map<string, string>();
  if (OWNER_CALLS.reassureWording === "sheet") {
    for (const q of stored) {
      const hits = SHEET.filter((s) => s.key.test(q.text));
      if (hits.length !== 1) throw new Error(`Cannot match the stored question to the sheet (${hits.length} candidates): ${q.text}`);
      textMap.set(q.text, hits[0].text);
    }
  }
  const newText = (t: string) => textMap.get(t) ?? t;
  const questions = stored.map((q) => ({ text: newText(q.text), tag: q.tag }));
  const umbrellaQuestions: string[] = (row.umbrellaQuestions ?? []).map(newText);
  if (OWNER_CALLS.reassureQ7 === "umbrella" && !questions.some((q) => normalizeText(q.text) === normalizeText(Q7))) {
    questions.push({ text: Q7, tag: "Umbrella" });
    umbrellaQuestions.push(Q7);
  }
  const categoryMap = Object.fromEntries(Object.entries(row.categoryMap ?? {}).map(([k, v]) => [k, newText(String(v))]));
  const anyOther = newText(row.anyOther);
  const changedQuestions = stored.filter((q) => newText(q.text) !== q.text).length;
  const addedQuestions = questions.length - stored.length;

  console.log(`== Questions (${questions.length}) ==`);
  questions.forEach((q, i) => console.log(`  Q${i + 1} [${q.tag}] ${q.text}${i < stored.length && stored[i].text !== q.text ? `\n       (was: ${stored[i].text})` : ""}`));
  console.log(`  ${changedQuestions} question(s) reworded, ${addedQuestions} added.`);

  // ── 2. Proof: the new wording sends every condition to the same question number as today ──
  const world = await loadWorld(getDb());
  const before = world.plans.get(PLAN_NAME);
  if (!before) throw new Error(`"${PLAN_NAME}" is not in the routing world.`);
  const after: PlanConfig = {
    ...before,
    questions: questions.filter((q) => q.tag !== "Umbrella").map((q) => q.text),
    anyOther,
    hasUmbrella: umbrellaQuestions.length > 0,
    umbrellaQuestions,
    categoryMap,
    pedOverrides: (before.pedOverrides ?? []).map((o) => ({ ...o, targetQuestion: o.targetQuestion ? newText(o.targetQuestion) : o.targetQuestion })),
  };
  const position = (cfg: PlanConfig, q: string | null | undefined) => (q ? cfg.questions.findIndex((t) => normalizeText(t) === normalizeText(q)) : -2);
  const corpus = Array.from(new Set<string>([...world.snapshot.aliases.keys(), ...REASSURE_3_ITEMS.flatMap(([, t]) => t)]));
  const moved: string[] = [];
  for (const term of corpus) {
    const a = runDeterministicPipeline(term, PLAN_NAME, before, world.snapshot).result;
    const b = runDeterministicPipeline(term, PLAN_NAME, after, world.snapshot).result;
    const pa = a ? `${a.match_type}@${position(before, a.matched_question)}` : "AI";
    const pb = b ? `${b.match_type}@${position(after, b.matched_question)}` : "AI";
    if (pa !== pb) moved.push(`"${term}": ${pa} -> ${pb}`);
  }
  console.log(`\n== Routing check: ${corpus.length} terms, same question number before and after: ${corpus.length - moved.length}/${corpus.length} ==`);
  for (const m of moved.slice(0, 20)) console.log(`  MOVED ${m}`);

  // ── 3. Specific illness list: ReAssure 3.0 items as an advisor would type them (browser scope: every live plan) ──
  (globalThis as any).localStorage = { getItem: (k: string) => (k === "ditto_production_plans" ? JSON.stringify([...world.plans.keys()]) : null) };
  const dbLists = (await repos.planConfigs.list()).map((r: any) => ({ planName: r.planName, specificIllnesses: r.specificIllnesses ?? [] }));
  console.log(`\n== ReAssure 3.0 specific illness list (stored list on this plan: ${(row.specificIllnesses ?? []).length} entries; the catalog schedule is used) ==`);
  let missing = 0;
  for (const [item, terms] of REASSURE_3_ITEMS) {
    const results = terms.map((t) => {
      const hits = matchSpecificIllness(t, dbLists).filter((m) => m.plans_applicable.includes(PLAN_NAME));
      if (!hits.length) missing++;
      return `${t}${hits.length ? "" : " (NOT RECOGNISED)"}`;
    });
    console.log(`  ${item}\n      ${results.join("; ")}`);
  }
  console.log(`  ${missing === 0 ? "Every typed item is recognised for this plan." : `${missing} typed item(s) not recognised — review above.`}`);

  const nothingToWrite = changedQuestions === 0 && addedQuestions === 0;
  if (!COMMIT) { console.log(`\nDry run only — nothing was written to ${host}.${nothingToWrite ? " (With these decisions there is nothing to write: ReAssure 3.0 is a code change only.)" : ""}`); return; }
  if (nothingToWrite) { console.log("\nNothing to write with these decisions."); return; }
  if (moved.length) throw new Error(`Refusing to write: ${moved.length} condition(s) would move to a different question.`);

  // Only the question fields change; insurer, illness list, disabled / removed flags and addedBy stay as they are.
  await repos.planConfigs.update(PLAN_NAME, { questions, anyOther, hasUmbrella: umbrellaQuestions.length > 0, umbrellaQuestions, categoryMap });
  for (const o of await repos.planOverrides.listDetailed(PLAN_NAME)) {
    if (!o.targetQuestion || newText(o.targetQuestion) === o.targetQuestion) continue;
    await repos.planOverrides.upsert({ planName: PLAN_NAME, pedId: o.pedId, categoryKey: null, targetQuestion: newText(o.targetQuestion), reason: o.reason ?? null, addedBy: ADDED_BY });
    await repos.mappingHistory.record({
      pedId: o.pedId, entityType: "plan_override", action: "updated",
      previousValue: { planName: PLAN_NAME, targetQuestion: o.targetQuestion }, newValue: { planName: PLAN_NAME, targetQuestion: newText(o.targetQuestion) },
      reason: "ReAssure 2.0 / 3.0: question reworded to the payment journey's current wording (same question).", performedBy: ADDED_BY,
    });
  }
  await bumpMappingVersionAfterApply(repos);
  console.log(`\nUpdated "${PLAN_NAME}" on ${host}: ${changedQuestions} question(s) reworded, ${addedQuestions} added.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
