/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The November 2026 plans: ReAssure 2.0 / 3.0, Care Ultimate, Care Heart and Care Freedom.
 * Database-backed checks (routing of the whole PED Library, regression on the existing plans) are in the dry runs of
 * scripts/onboardPlan.ts and scripts/updateReassurePlan.ts; these tests pin the code side and the plan definitions.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MASTER_ILLNESSES, NOVEMBER_2026_SCHEDULES, matchSpecificIllness, matchesPhrase, normalizePlanName } from "../specificIllnessEngine";
// Activ Yuva's saved list as scripts/addActivYuvaPlan.ts wrote it to production on 23 Nov 2026 (76 entries) — the one
// saved list that existed before these plans. A test below fails if the script's list and this copy drift apart.
import activYuvaList from "./fixtures/activYuvaSpecificIllnesses.json";
import { getPlanDisplayLabel } from "../utils/planDisplayLabel";
import { getPlanInsurerColor } from "../utils/planInsurerColors";
import { validatePlanDefinition } from "../../scripts/planOnboarding/validate";
import { careUltimate } from "../../scripts/planOnboarding/careUltimate";
import { careHeart } from "../../scripts/planOnboarding/careHeart";
import { careFreedom } from "../../scripts/planOnboarding/careFreedom";

const EXISTING_PLANS = ["Optima Secure", "Care Supreme", "Activ One Max", "Activ Fit Preferred", "Aspire", "Reassure 2.0", "Activ Yuva"];
const NEW_PLANS = ["Care Ultimate", "Care Heart", "Care Freedom"];
const NEW_CATALOG_IDS = ["cancer_all_types", "cerebrovascular_accident", "cerebrovascular_other", "renal_failure", "renal_disorders_other", "end_stage_liver_disease", "myocardial_infarction", "heart_failure", "cardiomyopathy", "arrhythmia_heart_block", "fracture", "knee_replacement_total", "tympanic_membrane_perforation"];
/** Catalog entries no pre-November plan has: found from the data, not from the list above, so a new one cannot be missed. */
const NOVEMBER_ONLY = MASTER_ILLNESSES.filter((d) => Object.keys(d.plan_schedules).every((p) => NEW_PLANS.includes(p) || (p === "Reassure 2.0" && d.id === "tympanic_membrane_perforation")));
/** The names a saved-list entry is compared with when it is linked to a catalog entry (dbEntryMatchesCatalogDefinition). */
const linkNames = (d: (typeof MASTER_ILLNESSES)[number]) => [d.parent_illness, ...d.direct_names, ...d.aliases];

/** The browser keeps every live plan name in localStorage; matchSpecificIllness reads it to decide which plans are in scope. */
function withPlansInScope(names: string[]) {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => (k === "ditto_production_plans" ? JSON.stringify(names) : null) };
}
const savedLists = [careUltimate, careHeart, careFreedom].map((d) => ({ planName: d.planName, specificIllnesses: d.specificIllnesses }));
/** Plans for which `term` is a specific illness, the way the Specific Illness Check page sees it (catalog + saved lists). */
const plansFor = (term: string) => new Set(matchSpecificIllness(term, savedLists).flatMap((m) => m.plans_applicable));
/** The same, without saved lists: what the advisor lookup's catalog step sees (App.tsx checkIllnessInPlanSpecificList). */
const catalogPlansFor = (term: string) => new Set(matchSpecificIllness(term).flatMap((m) => m.plans_applicable));

describe("ReAssure 2.0 / 3.0", () => {
  it("is offered in the plan picker as 'ReAssure 2.0 / 3.0' while the plan key stays 'Reassure 2.0'", () => {
    expect(getPlanDisplayLabel("Reassure 2.0")).toBe("ReAssure 2.0 / 3.0");
    expect(getPlanDisplayLabel("Optima Secure")).toBe("Optima Secure / Secure +");
    expect(getPlanDisplayLabel("Care Ultimate")).toBe("Care Ultimate");
  });

  it("recognises a perforated eardrum (ReAssure 3.0 list, item xi) for ReAssure only", () => {
    withPlansInScope(EXISTING_PLANS);
    expect(catalogPlansFor("Perforated eardrum")).toEqual(new Set(["Reassure 2.0"]));
    expect(catalogPlansFor("perforation of tympanic membrane").has("Aspire")).toBe(false);
  });
});

describe("plan names and colours", () => {
  it("keeps the new Care plans' own names instead of folding them into Care Supreme", () => {
    for (const name of NEW_PLANS) expect(normalizePlanName(name)).toBe(name);
    // The free-text aliases still resolve as before.
    expect(normalizePlanName("Care Health Insurance")).toBe("Care Supreme");
    expect(normalizePlanName("Care Supreme Gold")).toBe("Care Supreme");
    for (const name of EXISTING_PLANS) expect(normalizePlanName(name)).toBe(name);
  });

  it("gives the new Care plans Care Health's colour", () => {
    for (const name of NEW_PLANS) expect(getPlanInsurerColor(name)).toEqual(getPlanInsurerColor("Care Supreme"));
  });
});

describe("specific illness catalog additions", () => {
  beforeEach(() => withPlansInScope([...EXISTING_PLANS, ...NEW_PLANS]));
  afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

  it("adds schedules for the new plans only", () => {
    expect(Object.keys(NOVEMBER_2026_SCHEDULES).sort()).toEqual([...NEW_PLANS].sort());
    for (const [plan, byId] of Object.entries(NOVEMBER_2026_SCHEDULES)) {
      for (const id of Object.keys(byId)) expect(MASTER_ILLNESSES.find((d) => d.id === id)?.plan_schedules[plan], `${plan} on ${id}`).toBe(byId[id]);
    }
    for (const id of NEW_CATALOG_IDS) {
      const d = MASTER_ILLNESSES.find((x) => x.id === id);
      expect(d, id).toBeDefined();
      for (const plan of Object.keys(d!.plan_schedules)) expect(id === "tympanic_membrane_perforation" ? plan === "Reassure 2.0" : NEW_PLANS.includes(plan), `${id} -> ${plan}`).toBe(true);
    }
  });

  it("knows every catalog entry that only the new plans use", () => {
    expect(NOVEMBER_ONLY.map((d) => d.id).sort()).toEqual([...NEW_CATALOG_IDS].sort());
  });

  it("links no entry of Activ Yuva's saved list to a catalog entry only the new plans use", () => {
    for (const d of NOVEMBER_ONLY) {
      for (const e of activYuvaList) expect(linkNames(d).some((n) => matchesPhrase(e.illness, n)), `"${e.illness}" -> ${d.id}`).toBe(false);
    }
  });

  it("never reaches an existing plan through the new catalog entries, even via Activ Yuva's saved list", () => {
    const lists = [...savedLists, { planName: "Activ Yuva", specificIllnesses: activYuvaList }];
    const newDefs = NOVEMBER_ONLY;
    const newParents = new Set(newDefs.map((d) => d.parent_illness));
    const corpus = [...newDefs.flatMap((d) => [d.parent_illness, ...d.direct_names, ...d.aliases, ...d.procedures]), ...activYuvaList.map((e) => e.illness)];
    for (const term of corpus) {
      for (const m of matchSpecificIllness(term, lists)) {
        if (!m.matched_listed_illness || !newParents.has(m.matched_listed_illness)) continue;
        const scheduled = Object.keys(newDefs.find((d) => d.parent_illness === m.matched_listed_illness)!.plan_schedules);
        for (const plan of m.plans_applicable) expect(scheduled, `"${term}" -> ${m.matched_listed_illness} -> ${plan}`).toContain(plan);
      }
    }
  });

  it("keeps the Activ Yuva fixture identical to the list its script wrote", () => {
    const src = readFileSync("scripts/addActivYuvaPlan.ts", "utf8");
    for (const e of activYuvaList) expect(src, e.illness).toContain(JSON.stringify(e.illness));
    expect(activYuvaList).toHaveLength(76);
  });

  it("Care Freedom: heart, stroke, cancer and kidney failure items are recognised by their everyday names", () => {
    for (const term of ["heart attack", "MI", "heart failure", "dilated cardiomyopathy", "atrial fibrillation", "complete heart block", "stroke", "brain stroke", "breast cancer", "leukemia", "kidney failure", "dialysis", "liver failure", "retinal detachment", "pancreatitis"]) {
      expect(plansFor(term).has("Care Freedom"), term).toBe(true);
    }
    for (const term of ["heat stroke", "TIA", "transient ischemic attack", "chronic kidney disease", "diabetes", "asthma"]) {
      expect(plansFor(term).has("Care Freedom"), term).toBe(false);
    }
  });

  it("Care Heart: only what its list names", () => {
    for (const term of ["cataract", "knee replacement", "total knee replacement", "inguinal hernia", "hysterectomy", "BPH", "kidney stone", "stroke", "TIA", "lung cancer", "chronic kidney disease", "kidney failure", "fracture", "broken arm"]) {
      expect(plansFor(term).has("Care Heart"), term).toBe(true);
    }
    for (const term of ["hip replacement", "shoulder replacement", "heat stroke", "piles", "gout", "heart attack"]) {
      expect(plansFor(term).has("Care Heart"), term).toBe(false);
    }
  });

  it("Care Ultimate: its list matches Care Supreme's catalog coverage plus its own wording", () => {
    for (const term of ["piles", "fissure", "gallstones", "kidney stone", "slipped disc", "ACL tear", "knee replacement", "cataract surgery", "DNS", "varicose veins", "lipoma", "Parkinson's disease", "dementia", "hydrocele", "myomectomy"]) {
      expect(plansFor(term).has("Care Ultimate"), term).toBe(true);
    }
    for (const term of ["heart attack", "breast cancer", "PCOD", "diabetes"]) {
      expect(plansFor(term).has("Care Ultimate"), term).toBe(false);
    }
  });

  it("every saved list entry is recognised when typed as written", () => {
    for (const list of savedLists) {
      for (const e of list.specificIllnesses) expect(plansFor(e.illness).has(list.planName), `${list.planName}: ${e.illness}`).toBe(true);
    }
  });
});

describe("plan definitions", () => {
  const defs = [careUltimate, careHeart, careFreedom];

  it("are internally consistent", () => {
    for (const d of defs) expect(validatePlanDefinition(d), d.planName).toEqual([]);
  });

  it("use plan-rule slots and keys no other plan uses", () => {
    const used = new Set([30, 31, 32, 33, 38, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50]); // production / staging, 23 Nov 2026
    const positions = defs.flatMap((d) => d.rules.map((r) => r.position));
    const keys = defs.flatMap((d) => d.rules.map((r) => r.suffix));
    expect(new Set(positions).size).toBe(positions.length);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of positions) expect(used.has(p), `position ${p}`).toBe(false);
  });

  it("keep the sheet's question order (whole-number codes would jump to the front)", () => {
    expect(Object.keys(careUltimate.questions)).toEqual(["1a", "1b", "1c", "1d", "1e", "1f", "1g", "1h", "1i", "1j", "1k", "1l", "1m", "1n", "Q2", "Q3"]);
    expect(Object.keys(careHeart.questions)).toEqual(["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "Q2", "I", "II", "III", "IV", "V"]);
    expect(Object.keys(careFreedom.questions)).toEqual(["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "Q2", "Q3", "Q4"]);
    const broken = { ...careFreedom, questions: { "1.1": "a", "2": "b" }, catchAll: "2", umbrella: [], groups: [], rules: [], typedCheck: [] };
    expect(validatePlanDefinition(broken).join(" ")).toMatch(/whole number/);
  });

  it("copy the sheet's catch-all and umbrella structure", () => {
    expect(careUltimate.questions[careUltimate.catchAll]).toMatch(/^Obesity \/ High BMI or Any Other Disease/);
    expect(careFreedom.questions[careFreedom.catchAll]).toMatch(/^Any other disease \/ health adversity/);
    expect(careFreedom.umbrella).toHaveLength(2);
    expect(Object.keys(careHeart.questions)).toHaveLength(16);
  });
});
