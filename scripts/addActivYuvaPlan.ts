/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Adds the Aditya Birla "Activ Yuva" plan to Declaration Assist.
 *
 * Source: the "Payment Journey - DA_Master Dump - Activ Yuva" PDF — BOTH sections,
 * Medical History 1 (28 questions) and Medical History 2 (23 questions), 51 in all,
 * wording copied verbatim — plus the plan's Specific Illness List as supplied by the plan owner.
 *
 * WHAT IT BUILDS
 *   1. plan_configs row — the 51 questions, the category -> question map, the Specific Illness List.
 *      Tags: Medical History 2 Q23 "Any other Medical Condition" is the Catch-all; Medical History 1 Q27 (symptoms)
 *      and Q28 (medication / hospitalisation) are Umbrella questions (advisory only, never routed to).
 *   2. plan_overrides rows — plan-specific PED mappings, only for conditions whose shared routing would NOT already
 *      land on the right question (the script works out which, so nothing redundant is written).
 *   3. Optional Yuva-only plan rules (custom.yuva_*) for typed words the PED Library has no alias for ("TB",
 *      "kidney stone", "gall stone", "hernia", "flu", ...). `--no-rules` shows the plan without them.
 *   4. Bumps the mapping version so running servers pick it up.
 *
 * WHY THIS SHAPE
 *   - The form is mostly NAMED-condition questions, so a category is mapped to a question only when that question
 *     covers the whole category ("A missing mapping is always safer than a wrong one"). Every other category goes to
 *     the catch-all and the named conditions are routed one by one.
 *   - Shared rules that run BEFORE the category map (acute-infection and injury shields, the exact-wording step for
 *     bare words, severe-neurology -> a category Yuva sends to the catch-all) would otherwise misroute named
 *     conditions. Plan-specific mappings (run first) and plan rules (run before the shields) are the sanctioned,
 *     plan-isolated places to correct that — nothing is added to the shared dictionary or shared rules.
 *
 * USAGE
 *   npx tsx scripts/addActivYuvaPlan.ts               # dry run: prints the whole review (nothing is written)
 *   npx tsx scripts/addActivYuvaPlan.ts --no-rules    # dry run without the Yuva-only plan rules
 *   npx tsx scripts/addActivYuvaPlan.ts --commit      # writes it
 *
 * Writes to whichever database DATABASE_URL points at — run once per environment (the host is printed first).
 */

import dotenv from "dotenv";
import { getDb, closeDb } from "../src/server/db/client.js";
import { createRepositories } from "../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../src/mapping/routingEngine.js";
import { normalizeDictionaryKey, normalizeText } from "../src/mapping/helpers.js";
import { matchSpecificIllness } from "../src/specificIllnessEngine.js";
import { adminContext, createRule } from "../src/server/mappingAdminOps.js";
import { checkPosition, checkRegexSafety, validateDefinition } from "../src/server/mappingAdmin.js";
import type { PlanConfig, PlanPedOverride } from "../src/types.js";
import type { Clause, Cond, MappingSnapshot, RoutingRuleRow, RuleDefinition } from "../src/mapping/ruleTypes.js";
import { loadWorld } from "../src/server/mappingChange.js";
import { diffOutcomes, evaluateWorld } from "../src/mapping/impact.js";
import { bumpMappingVersionAfterApply } from "./_mappingVersion.js";

dotenv.config();

const COMMIT = process.argv.includes("--commit");
const NO_RULES = process.argv.includes("--no-rules");

const PLAN_NAME = "Activ Yuva";
const INSURER_NAME = "Aditya Birla Health Insurance";
const ADDED_BY = "addActivYuvaPlan script";

type Tag = "Specific" | "Umbrella" | "Catch-all";

// ── Owner calls: where the form's own wording does not settle a condition ──────────────────────────────────────
// Each value is a question code from the list below ("H1.n" = Medical History 1 Q n, "H2.n" = Medical History 2 Q n).
// These are Business Decisions (Constitution Part IX, items 1 and 9: two questions could both apply) — the defaults are
// the conservative reading, and a default that equals today's shared routing writes nothing at all.
// Owner decisions of 2026-11-17 are applied below.
const OWNER_CALLS = {
  /** Long-standing liver conditions with no question of their own (fatty liver, hepatitis B/C, alcoholic / autoimmune liver disease, liver failure, Wilson's): "H2.6" Long-term Liver Disease, or "H2.15" Any other ... Liver ... Disorder. */
  chronicLiver: "H2.6",
  /** Structural heart birth defects other than the VSD / ASD the form names (Tetralogy of Fallot, PDA, coarctation, ...): "H2.2" heart, or "H1.19" birth defect. */
  otherHeartDefects: "H1.19",
  /** A cyst of one organ (ovarian, renal, liver, testicular, skin cysts): "H1.8" the tumour / mass / cyst question, or "H2.23" the catch-all. */
  organCysts: "H1.8",
  /** Ligament / meniscus / rotator-cuff tears and dislocations: "H2.23" the catch-all, or "H2.22" Accidental Injury & Bone Fracture. */
  sportsInjuries: "H2.23",
};

// ── 1. Questions (verbatim, journey order) ───────────────────────────────────────────────────────────────────
const Q: Record<string, string> = {
  "H1.1": "High Blood Sugar (Diabetes Mellitus)",
  "H1.2": "High Blood Pressure (Hypertension)",
  "H1.3": "Thyroid Disorder (Hypothyroid / Hyperthyroid)",
  "H1.4": "Goitre (Iodine Deficiency) / Thyroid Gland Swelling",
  "H1.5": "High Cholesterol or High Triglycerides (Hyperlipidemia)",
  "H1.6": "Obesity / Excess Weight",
  "H1.7": "Blood Cancer, Bone Cancer or Lymphoma",
  "H1.8": "Any Type of Tumor / Mass / Cyst (Brain Tumor, Uterus Tumor, Breast Tumor)",
  "H1.9": "Alzheimers/ Memory Loss Disease",
  "H1.10": "Autism",
  "H1.11": "Cerebral Palsy",
  "H1.12": "Fits / Epilepsy / Seizures",
  "H1.13": "Depression, Anxiety, Psychiatric / Mental Illness",
  "H1.14": "Parkinson's Disease",
  "H1.15": "Multiple Sclerosis",
  "H1.16": "Migraine / Severe Recurring Headache",
  "H1.17": "Schizophrenia",
  "H1.18": "Stroke (Bleeding in Brain ) / Paralysis",
  "H1.19": "Physical/Mental Disability / Polio / Birth Defect or Genetic Disorder",
  "H1.20": "Cataract",
  "H1.21": "Tonsillitis or Eye Infection",
  "H1.22": "Ear Infection / Hearing Loss",
  "H1.23": "Asthma / Seasonal Rhinitis",
  "H1.24": "Long-term Lung Disease (Chronic Obstructive Pulmonary Disease)",
  "H1.25": "Sleep Apnoea (Breathing Pauses During Sleep)",
  "H1.26": "Tuberculosis / Other than Lung TB",
  "H1.27": "Any of the Insured Persons currently experiencing any of the mentioned symptoms? (Pain (chest, joint, or abdomen), Dizziness/fatigue, change in Bowel habit/appetite, Oedema/swelling, Difficulty in breathing, Unexpected weight loss/gain)",
  "H1.28": "Is any insured currently on medication or hospitalised for any reason?",
  "H2.1": "Heart Attack / Heart Blockage / Angioplasty (PTCA) / Angiography / Coronary Artery Disease",
  "H2.2": "Hole in Heart (VSD / ASD) / Bypass Surgery / Valve Disease / Other Heart Condition",
  "H2.3": "Varicose Veins (Swollen Leg Veins)",
  "H2.4": "Kidney Inflammation (Nephritis) / Nephrotic Syndrome",
  "H2.5": "Kidney or Urinary Stones (Urolithiasis)",
  "H2.6": "Long-term Liver Disease / Liver Cirrhosis",
  "H2.7": "Any Organ Transplant (Lung / Liver / Kidney)",
  "H2.8": "Pancreas Inflammation (Pancreatitis)",
  "H2.9": "Hemorrhoids Piles (Hemorrhoids)",
  "H2.10": "Stomach Ulcer / Acidity / GERD / Crohns Disease / Inflammatory Bowel Disease",
  "H2.11": "Dialysis / Kidney Failure / Long-term Kidney Disease",
  "H2.12": "Gallstones (Cholelithiasis)",
  "H2.13": "Hernia / Appendicitis",
  "H2.14": "Enlarged Prostate (Men only) (BEP/BPH)",
  "H2.15": "Any other Kidney / Digestive / Liver or Gall Bladder Disorder",
  "H2.16": "Ankylosing Spondylitis (Spine Stiffness)",
  "H2.17": "Bone Damage (Avascular Necrosis)",
  "H2.18": "Joint Wear & Tear (Osteoarthritis)",
  "H2.19": "Rheumatoid Arthritis",
  "H2.20": "HIV/AIDS or Sexually Transmitted Infection",
  "H2.21": "Recent Common Infections (Fever, Dengue, Malaria, Typhoid, etc.)",
  "H2.22": "Accidental Injury & Bone Fracture",
  "H2.23": "Any other Medical Condition",
};
const CATCH_ALL = "H2.23";
const UMBRELLA = ["H1.27", "H1.28"];
const tagOf = (code: string): Tag => (code === CATCH_ALL ? "Catch-all" : UMBRELLA.includes(code) ? "Umbrella" : "Specific");
const QUESTIONS = Object.keys(Q).map((code) => ({ code, text: Q[code], tag: tagOf(code) }));
for (const o of Object.values(OWNER_CALLS)) if (!Q[o]) throw new Error(`OWNER_CALLS has an unknown question code "${o}".`);

// ── 2. Category -> question: ONLY where the question covers the WHOLE category ─────────────────────────────────
const CATEGORY_DECISIONS: Record<string, { q: string | null; why: string }> = {
  acute_infection: { q: null, why: "a shared rule sends acute infections straight to the catch-all; the infections the form names are mapped one by one instead" },
  acute_trauma: { q: null, why: "a shared rule sends injuries/procedures to the catch-all; accidents and fractures are mapped one by one instead" },
  allergy: { q: null, why: "no allergy question (only seasonal rhinitis, mapped one by one)" },
  ambiguous_symptom: { q: null, why: "symptoms go to the catch-all with the 'currently experiencing symptoms' question shown as guidance" },
  autoimmune: { q: null, why: "only Ankylosing Spondylitis and Rheumatoid Arthritis have questions, mapped one by one" },
  benign_growth: { q: "H1.8", why: "tumour / mass / cyst of any type" },
  blood: { q: null, why: "no blood-disorder question" },
  covid: { q: "H2.21", why: "Covid is in the Recent Common Infections question's own disease list" },
  diabetes: { q: "H1.1", why: "the whole category is diabetes (its complications are asked inside this question)" },
  digestive: { q: "H2.15", why: "'Any other Kidney / Digestive / Liver or Gall Bladder Disorder' covers it; named conditions are mapped one by one" },
  endocrine: { q: null, why: "only thyroid disorder and goitre have questions, mapped one by one" },
  ent: { q: null, why: "no general ENT question" },
  eosinophilia_finding: { q: null, why: "a blood-test finding" },
  eye: { q: null, why: "only cataract and eye infection have questions, mapped one by one" },
  eyeEnt: { q: null, why: "only tonsillitis, ear infection / hearing loss and seasonal rhinitis have questions, mapped one by one" },
  genetic: { q: "H1.19", why: "'Birth Defect or Genetic Disorder' covers the whole category" },
  gestational: { q: null, why: "holds only pre-eclampsia (it is NOT diabetes)" },
  gynecomastia: { q: null, why: "no question" },
  heart: { q: "H2.2", why: "'Other Heart Condition' covers it; the heart-attack / blockage group is mapped one by one to H2.1" },
  hiv: { q: "H2.20", why: "'HIV/AIDS or Sexually Transmitted Infection' covers the whole category" },
  hypertension: { q: "H1.2", why: "the whole category is high blood pressure" },
  investigation_procedure: { q: null, why: "a test, not a diagnosis" },
  kidney: { q: "H2.15", why: "'Any other Kidney ... Disorder' covers it; named conditions are mapped one by one" },
  lifestyle: { q: null, why: "no lifestyle question" },
  lipid: { q: "H1.5", why: "the whole category is cholesterol / triglycerides" },
  liver: { q: "H2.15", why: "'Any other ... Liver ... Disorder' covers it; cirrhosis is mapped one by one to H2.6" },
  musculoskeletal: { q: null, why: "only Ankylosing Spondylitis, Avascular Necrosis, Osteoarthritis, Rheumatoid Arthritis and fractures have questions" },
  natural_life_stage: { q: null, why: "not an ailment (the life-stage rule answers it)" },
  neoplasm: { q: "H1.8", why: "tumour of any type; blood / bone cancers and lymphoma are moved to H1.7 one by one" },
  neuro: { q: null, why: "only some named conditions have questions, mapped one by one" },
  neuro_mild: { q: null, why: "no question" },
  psychiatric: { q: "H1.13", why: "'Psychiatric / Mental Illness' covers it; autism, schizophrenia and intellectual disability are moved one by one" },
  reproductive: { q: null, why: "only the enlarged prostate has a question, mapped one by one" },
  respiratory: { q: null, why: "only asthma, long-term lung disease, sleep apnoea and TB have questions, mapped one by one" },
  sarcoidosis: { q: null, why: "no question" },
  skin: { q: null, why: "no skin question" },
  sleep: { q: null, why: "only sleep apnoea has a question, mapped one by one" },
  vascular_fallback: { q: null, why: "only varicose veins has a question, mapped one by one" },
};

// ── 3. Plan-specific PED mappings (PED canonical name -> question) ─────────────────────────────────────────────
interface Group { q: string; why: string; peds: string[] }
const GROUPS: Group[] = [
  { q: "H1.1", why: "a complication of diabetes, which this form asks inside its diabetes question", peds: ["Diabetic nephropathy kidney", "Diabetic nephropathy", "Diabetic neuropathy", "Diabetic neuropathy nerve", "Diabetic retinopathy", "Diabetic retinopathy eye", "Diabetic gangrene"] },
  { q: "H1.2", why: "severe high blood pressure (a shared rule would read the word 'malignant' as cancer)", peds: ["Malignant hypertension"] },
  { q: "H1.3", why: "a thyroid function disorder, which this form asks about in its Thyroid Disorder question", peds: ["Abnormal thyroid", "Hyperthyroidism", "Hypothyroidism", "Congenital Hypothyroidism", "Graves disease", "Hashimoto's thyroiditis", "Thyroid disease", "Thyroiditis", "Thyrotoxicosis", "thyroidectomy"] },
  { q: "H1.4", why: "a thyroid gland swelling, named in this form's Goitre / Thyroid Gland Swelling question", peds: ["Goiter", "Goitre"] },
  { q: "H1.6", why: "this form has its own Obesity / Excess Weight question", peds: ["Obesity", "Morbid obesity", "Overweight"] },
  { q: "H1.7", why: "a blood cancer, bone cancer or lymphoma, which this form asks about separately from other tumours", peds: ["Acute lymphocytic leukemia", "Acute myeloid leukemia", "Chronic lymphocytic leukemia", "Chronic myeloid leukemia", "Leukemia", "Hodgkin's lymphoma", "NHL", "Non Hodgkin lymphoma", "Non-hodgkin's lymphoma", "Lymphoma", "Multiple myeloma", "Myeloma diagnosis", "Plasmacytoma", "Osteosarcoma", "Osteosarcoma bones", "Ewing sarcoma", "Ewing sarcoma bones", "Chondrosarcoma", "Chondrosarcoma joints", "Sarcoma bones"] },
  { q: "H1.8", why: "a tumour of a hormone gland, covered by this form's Any Type of Tumor / Mass / Cyst question", peds: ["Adenoma adrenal", "Adenoma parathyroid", "Adenoma thyroid", "Pituitary adenoma", "Pituitary adenoma gland", "Prolactinoma", "Prolactinoma pituitary", "Pheochromocytoma", "Pheochromocytoma tumor", "Phaeochromocytoma", "Paraganglioma tumor"] },
  { q: "H1.8", why: "a polyp (a growth / mass), covered by this form's Any Type of Tumor / Mass / Cyst question", peds: ["Polyp", "Colon polyp", "Gastric polyp", "Nasal polyps", "Papilloma"] },
  { q: "H1.8", why: "a tumour, mass or growth, covered by this form's Any Type of Tumor / Mass / Cyst question", peds: ["Tumor", "Brain tumour", "Carcinoid tumour", "Adenoma", "Fibroid", "Fibroma", "Growth", "Uterine fibroids", "Uterine myoma", "Leiomyoma", "Glioma", "Neuroblastoma", "Mesothelioma", "Retinoblastoma"] },
  { q: "H1.9", why: "named in this form's Alzheimer's / Memory Loss Disease question", peds: ["Alzheimer's disease", "Dementia", "Lewy body dementia", "Vascular dementia"] },
  { q: "H1.10", why: "this form has its own Autism question", peds: ["Autism", "Autism spectrum disorder"] },
  { q: "H1.11", why: "this form has its own Cerebral Palsy question", peds: ["Cerebral palsy"] },
  { q: "H1.12", why: "named in this form's Fits / Epilepsy / Seizures question", peds: ["Epilepsy", "Seizure disorder", "Seizures", "Absence seizure", "Fits", "Febrile seizures", "Status epilepticus"] },
  { q: "H1.14", why: "this form has its own Parkinson's Disease question", peds: ["Parkinson disease", "Parkinsonism"] },
  { q: "H1.15", why: "this form has its own Multiple Sclerosis question", peds: ["Multiple sclerosis", "MS"] },
  { q: "H1.16", why: "a severe recurring headache, named in this form's Migraine / Severe Recurring Headache question", peds: ["Migraine", "Cluster headache"] },
  { q: "H1.17", why: "this form has its own Schizophrenia question", peds: ["Schizophrenia"] },
  { q: "H1.18", why: "a stroke, brain bleed or paralysis, which this form asks about in its Stroke / Paralysis question", peds: ["Brain hemorrhage", "Hemorrhagic stroke", "Ischemic stroke", "Subarachnoid haemorrhage", "Facial paralysis", "Paralysis"] },
  { q: "H1.19", why: "a mental or physical disability, named in this form's Physical/Mental Disability / Polio question", peds: ["Intellectual disability", "Moderate intellectual disability", "Specific learning disability", "Poliomyelitis"] },
  { q: "H1.20", why: "this form has its own Cataract question (which also asks about cataract surgery)", peds: ["Cataract", "cataract operation", "cataract surgery"] },
  { q: "H1.21", why: "named in this form's Tonsillitis or Eye Infection question", peds: ["Tonsillitis", "Tonsillectomy", "Stye", "Conjunctivitis"] },
  { q: "H1.22", why: "an ear infection or hearing loss, named in this form's Ear Infection / Hearing Loss question", peds: ["Otitis media", "Otitis externa", "Hearing loss", "Sensorineural hearing loss", "Conductive hearing loss", "Otosclerosis", "Cholesteatoma"] },
  { q: "H1.23", why: "named in this form's Asthma / Seasonal Rhinitis question (hay fever is seasonal rhinitis)", peds: ["Asthma", "Allergic rhinitis", "Rhinitis", "Hay fever"] },
  { q: "H1.24", why: "a long-term lung disease, which this form asks about in its Long-term Lung Disease (COPD) question", peds: ["Chronic obstructive pulmonary disease", "Emphysema", "Chronic bronchitis", "Bronchiectasis", "Interstitial lung disease", "Pulmonary fibrosis", "Idiopathic pulmonary fibrosis", "Silicosis", "Asbestosis", "Pneumoconiosis", "Hypersensitivity pneumonitis"] },
  { q: "H1.25", why: "this form has its own Sleep Apnoea question", peds: ["Obstructive sleep apnea", "Sleep apnea", "Osa"] },
  { q: "H1.26", why: "tuberculosis of any site, which this form asks about in its Tuberculosis / Other than Lung TB question", peds: ["Pott's disease"] },
  { q: "H2.1", why: "a heart attack, blocked heart artery or coronary artery disease, named in this form's Heart Attack / Heart Blockage question", peds: ["Myocardial infarction", "MI", "Nstemi", "Stemi", "Angina", "Angina pectoris", "Stable angina", "Unstable angina", "Coronary artery disease", "Coronary artery spasm", "Ischaemic heart disease", "Angioplasty", "Coronary stent"] },
  { q: "H2.2", why: "a hole in the heart (VSD / ASD), named in this form's Hole in Heart question", peds: ["ASD", "Atrial septal defect", "Ventricular septal defect"] },
  { q: "H2.2", why: "a heart valve or heart rhythm condition, covered by this form's Valve Disease / Other Heart Condition question", peds: ["Mitral valve regurgitation", "Valve replacement", "Long qt syndrome", "Wolff-parkinson-white syndrome"] },
  { q: "H2.3", why: "this form has its own Varicose Veins question", peds: ["Varicose vein", "Varicosity"] },
  { q: "H2.4", why: "an inflammation of the kidney (nephritis), named in this form's Kidney Inflammation question", peds: ["Nephrotic syndrome", "Glomerulonephritis", "Nephritic syndrome", "Lupus nephritis", "Sle nephritis", "Pyelonephritis"] },
  { q: "H2.5", why: "a kidney or urinary stone, which this form asks about in its Kidney or Urinary Stones question", peds: ["Bladder stone", "Kidneystone", "Kidney stone removal", "Ureteric stone"] },
  { q: "H2.6", why: "cirrhosis, named in this form's Long-term Liver Disease / Liver Cirrhosis question", peds: ["Cirrhosis", "Liver cirrhosis"] },
  { q: "H2.7", why: "an organ transplant, which this form asks about in its Any Organ Transplant question", peds: ["Kidney transplant", "Renal transplant", "Heart transplant", "Organ transplant"] },
  { q: "H2.8", why: "this form has its own Pancreatitis question", peds: ["Pancreatitis", "Acute pancreatitis", "Chronic pancreatitis"] },
  { q: "H2.9", why: "piles, which this form asks about in its Hemorrhoids Piles question", peds: ["Haemorrhoids", "Haemorrhoidectomy"] },
  { q: "H2.10", why: "a stomach ulcer, acidity, GERD, Crohn's disease or inflammatory bowel disease, named in this form's Stomach Ulcer / Acidity / GERD question", peds: ["Gastric ulcer", "Duodenal ulcer", "Peptic ulcer disease", "Acid peptic disease", "Stomach ulcer", "Gastroesophageal Reflux Disease", "Gastro-Oesophageal Reflux Disease", "GORD", "Non-erosive reflux disease", "Acidity", "Crohn's disease", "Inflammatory Bowel Disease", "Ulcerative colitis"] },
  { q: "H2.11", why: "dialysis, kidney failure or long-term kidney disease, named in this form's Dialysis / Kidney Failure question", peds: ["Dialysis", "Kidney failure", "Renal failure", "ESRD", "End stage renal disease", "End-stage renal disease", "Chronic kidney disease", "Acute kidney injury"] },
  { q: "H2.12", why: "gallstones, which this form asks about in its Gallstones question", peds: ["Gallstones", "Gall bladder stone", "Gallbladder stone", "Cholelithiasis", "Cholelithiasis surgery", "Choledocholithiasis"] },
  { q: "H2.13", why: "a hernia or appendicitis, which this form asks about in its Hernia / Appendicitis question", peds: ["Appendicitis", "appendicectomy", "Femoral hernia", "Hernioplasty", "Herniorrhaphy", "Hiatal hernia", "Incisional hernia", "Inguinal hernia", "Umbilical hernia"] },
  { q: "H2.14", why: "an enlarged prostate, which this form asks about in its Enlarged Prostate question", peds: ["BPH", "BPH surgery", "Benign prostatic hyperplasia", "Enlarged Prostate", "Prostatomegaly"] },
  { q: "H2.16", why: "this form has its own Ankylosing Spondylitis question", peds: ["Ankylosing spondylitis"] },
  { q: "H2.17", why: "this form has its own Avascular Necrosis question", peds: ["Avascular necrosis", "AVN"] },
  { q: "H2.18", why: "this form has its own Osteoarthritis question", peds: ["Osteoarthritis"] },
  { q: "H2.19", why: "this form has its own Rheumatoid Arthritis question", peds: ["Rheumatoid arthritis", "RA"] },
  { q: "H2.20", why: "HIV or a sexually transmitted infection, named in this form's HIV/AIDS or Sexually Transmitted Infection question", peds: ["Sexually transmitted disease", "Hiv-related immunodeficiency"] },
  { q: "H2.21", why: "a common infection, named in this form's Recent Common Infections question or its disease list", peds: ["Viral fever", "Dengue", "Dengue fever", "Malaria", "Typhoid", "Typhoid fever", "Paratyphoid fever", "Chickenpox", "Chikungunya", "Gastroenteritis", "Cold", "Common cold", "Fever", "Influenza", "Measles"] },
  { q: "H2.22", why: "an accident or fracture, which this form asks about in its Accidental Injury & Bone Fracture question", peds: ["Accident", "Accidental injury", "Head injury", "Fracture", "Leg fracture with implant", "Fracture healing with implant"] },
  { q: "H2.15", why: "a kidney, digestive, liver or gall bladder disorder the library has not categorised yet; this form's 'Any other Kidney / Digestive / Liver or Gall Bladder Disorder' question covers it", peds: ["Rectal prolapse", "Digestive system ailment", "Kidney ailment", "Gastroparesis", "Intestinal obstruction", "Barrett's oesophagus", "Oesophagitis", "Helicobacter pylori infection", "Cholestasis", "Pancreatic insufficiency", "Iga nephropathy", "Membranous nephropathy", "Fsgs", "Overactive bladder"] },
  { q: "H1.19", why: "a genetic disorder (inherited by nature), which this form asks about in its Birth Defect or Genetic Disorder question", peds: ["Cystic fibrosis", "G6PD deficiency"] },
  // Kept on the catch-all so a shared rule's wording clash (or the library's psychiatric category) does not misplace them.
  { q: CATCH_ALL, why: "not what its wording suggests (a chronic fatigue / sleep condition, a lung-artery pressure condition, a brain-fluid condition), so it stays with the catch-all", peds: ["Chronic fatigue", "Myalgic encephalomyelitis", "Narcolepsy", "Pulmonary hypertension", "Normal pressure hydrocephalus", "Insomnia", "Thyroid nodule", "Erdheim-Chester disease", "Polycythaemia vera", "Polycythemia vera", "Polycythemia", "Mds diagnosis", "Myelodysplastic syndrome"] },
];
/** Conditions the form's own wording does not settle — see OWNER_CALLS. */
const OWNER_GROUPS: Group[] = [
  { q: OWNER_CALLS.chronicLiver, why: "a long-standing liver condition (owner's call on which liver question it belongs to)", peds: ["Fatty liver disease", "Liver disease", "Alcoholic liver disease", "Autoimmune hepatitis", "Primary biliary cholangitis", "Primary sclerosing cholangitis", "Wilson's disease", "Wilson disease liver", "Hepatitis b", "Hepatitis c", "Hepatitis d", "Liver failure", "Hepatic encephalopathy", "Portal hypertension"] },
  { q: OWNER_CALLS.otherHeartDefects, why: "a structural heart birth defect (owner's call: heart question or birth-defect question)", peds: ["Congenital heart defect", "Congenital heart disease", "Coarctation of Aorta", "Hypoplastic Left Heart Syndrome", "Patent Ductus Arteriosus", "Tetralogy of fallot", "Total Anomalous Pulmonary Venous Return", "Transposition of Great Arteries", "Truncus Arteriosus"] },
  { q: OWNER_CALLS.organCysts, why: "a cyst of one organ (owner's call: the cyst question or the catch-all)", peds: ["Liver cyst", "Hepatic cyst", "Renal cyst", "Ovarian cyst", "Bartholin cyst", "Testicular cyst", "Sebaceous cyst", "Pilonidal cyst", "Dermoid cyst", "Baker's cyst", "Cyst"] },
  { q: OWNER_CALLS.sportsInjuries, why: "a ligament / tendon tear or dislocation (owner's call: the catch-all or the accidental-injury question)", peds: ["Ligament tear", "Meniscus Tear", "Anterior Cruciate Ligament", "PCL tear", "Posterior Cruciate Ligament Tear", "Rotator Cuff Tear", "Shoulder dislocation"] },
];
/** Pinned explicitly even where shared routing already agrees (owner asked for both spellings and MDS to be explicit). */
const FORCE_KEEP = new Set(["polycythaemia vera", "polycythemia vera", "mds diagnosis", "myelodysplastic syndrome"]);
/** Every tuberculosis PED, lung or not ("Tuberculosis / Other than Lung TB"), found by name so none is missed. */
const TB_NAME = /\btubercul|\btb\b/i;
const TB_WHY = "tuberculosis of any site, which this form asks about in its Tuberculosis / Other than Lung TB question";

// ── 4. Yuva-only plan rules for typed words the PED Library has no alias for ───────────────────────────────────
interface RuleClauseSpec { re: RegExp; not?: RegExp; q: string; why: string }
interface RuleSpec { suffix: string; position: number; description: string; clauses: RuleClauseSpec[] }
const RULES: RuleSpec[] = [
  { suffix: "yuva_tb", position: 40, description: "Activ Yuva: tuberculosis of any site (typed TB, spine TB, lung TB...) goes to the Tuberculosis / Other than Lung TB question.",
    clauses: [{ re: /\b(tb|tuberculosis|tubercular|tuberculous|pott'?s)\b/i, q: "H1.26", why: "is tuberculosis, which this plan's Tuberculosis / Other than Lung TB question covers (any site, not only the lung)." }] },
  { suffix: "yuva_neurology", position: 41, description: "Activ Yuva: epilepsy, Parkinson's, MS, Alzheimer's and stroke wording goes to the form's own question for it (the shared neurology rule would send them to the catch-all).",
    clauses: [
      { re: /\b(epilep\w*|seizures?|fits|convulsions?)\b/i, q: "H1.12", why: "is named in this plan's Fits / Epilepsy / Seizures question." },
      { re: /\bparkinson\w*\b/i, not: /\bwolff\b/i, q: "H1.14", why: "is named in this plan's Parkinson's Disease question." },
      { re: /\bmultiple sclerosis\b/i, q: "H1.15", why: "is named in this plan's Multiple Sclerosis question." },
      { re: /\b(alzheimer\w*|dementia|memory loss|amnesia)\b/i, q: "H1.9", why: "is covered by this plan's Alzheimers / Memory Loss Disease question." },
      { re: /\b(stroke|strokes|cva|cerebrovascular accident|brain (stroke|haemorrhage|hemorrhage|bleed)|paralysis|paralysed|paralyzed|hemiplegia|paraplegia|quadriplegia)\b/i, not: /\b(heat|sun)\s*stroke\b|\bsleep paralysis\b|\bvocal cord\b|\bbell'?s palsy\b|\bhereditary\b|\bfamilial\b/i, q: "H1.18", why: "is a stroke or paralysis, which this plan's Stroke / Paralysis question covers." },
    ] },
  { suffix: "yuva_infections", position: 42, description: "Activ Yuva: the infections named in the Recent Common Infections disease list (dengue, malaria, typhoid, viral fever, flu, chicken pox, measles, cold, gastroenteritis, covid) go to that question instead of the shared acute-infection shield.",
    clauses: [{ re: /\b(viral fever|dengue|malaria|typhoid|chicken ?pox|varicella|measles|common cold|cold and cough|cough and cold|influenza|flu|chikungunya|gastroenteritis|covid[- ]?(19)?|coronavirus)\b/i, q: "H2.21", why: "is one of the infections listed in this plan's Recent Common Infections question." }] },
  { suffix: "yuva_injury", position: 43, description: "Activ Yuva: accident, injury and fracture wording goes to the Accidental Injury & Bone Fracture question instead of the shared injury shield.",
    clauses: [{ re: /\b(accident(s|al)?|fractur(e|es|ed)|broken (bone|bones|arm|leg|hand|rib|ribs|wrist|ankle)|injur(y|ies|ed))\b/i, not: /\b(spinal cord|nerve|brachial|sports?|kidney|renal)\b/i, q: "H2.22", why: "is an accident or injury, which this plan's Accidental Injury & Bone Fracture question covers." }] },
  { suffix: "yuva_abdomen", position: 44, description: "Activ Yuva: stones, gallstones, hernia / appendix, piles, ulcer / acidity / GERD / Crohn's, pancreatitis and enlarged prostate wording goes to the form's own question for it.",
    clauses: [
      { re: /\b(kidney|renal|urinary|ureteric|ureteral|bladder|urethral)\s+(stones?|calculus|calculi|lithiasis)\b|\b(urolithiasis|nephrolithiasis|ureterolithiasis)\b/i, not: /\bgall\s?-?bladder\b/i, q: "H2.5", why: "is a kidney or urinary stone, which this plan's Kidney or Urinary Stones question covers." },
      { re: /\bgall\s?-?bladder\s+(stones?|calculi|calculus)\b|\bgall\s?stones?\b|\b(cholelithiasis|choledocholithiasis)\b/i, q: "H2.12", why: "is a gallstone, which this plan's Gallstones question covers." },
      { re: /\b(hernias?|hernioplasty|herniorrhaphy|appendix|appendicitis|appendectomy|appendicectomy)\b/i, not: /\b(congenital|diaphragmatic|cancer|carcinoma|tumou?r|neoplasm)\b/i, q: "H2.13", why: "is a hernia or appendix condition, which this plan's Hernia / Appendicitis question covers." },
      { re: /\b(piles|ha?emorrhoids?|ha?emorrhoidectomy)\b/i, q: "H2.9", why: "is piles, which this plan's Hemorrhoids Piles question covers." },
      { re: /\b(peptic ulcer|gastric ulcer|duodenal ulcer|stomach ulcer|acid peptic|gerd|gord|acid reflux|reflux disease|crohn\w*|ulcerative colitis|inflammatory bowel|ibd)\b/i, q: "H2.10", why: "is named in this plan's Stomach Ulcer / Acidity / GERD / Crohns / Inflammatory Bowel Disease question." },
      { re: /\bpancreatitis\b/i, not: /\b(cancer|carcinoma|tumou?r)\b/i, q: "H2.8", why: "is pancreatitis, which this plan's Pancreas Inflammation question covers." },
      { re: /\b(bph|benign prostatic|prostatomegaly|enlarged prostate)\b/i, q: "H2.14", why: "is an enlarged prostate, which this plan's Enlarged Prostate question covers." },
    ] },
  { suffix: "yuva_transplant", position: 45, description: "Activ Yuva: any organ transplant goes to the Any Organ Transplant question (the shared liver / kidney rules would send it to the organ's own disorder question).",
    clauses: [{ re: /\btransplant(s|ation|ed)?\b/i, not: /\b(hair|bone marrow|stem cell|cornea\w*|skin)\b/i, q: "H2.7", why: "is an organ transplant, which this plan's Any Organ Transplant question covers." }] },
  { suffix: "yuva_organ_words", position: 46, description: "Activ Yuva: a bare organ name is not a diagnosis — kidney / liver go to 'Any other Kidney / Digestive / Liver Disorder' and lung to the catch-all, instead of matching the organ-transplant or kidney-stone wording.",
    clauses: [
      { re: /^\s*(kidneys?|liver)\s*$/i, q: "H2.15", why: "names an organ rather than a condition; this plan's 'Any other Kidney / Digestive / Liver or Gall Bladder Disorder' question covers it. Search the specific diagnosis if there is one." },
      { re: /^\s*(kidney|renal)\s+(disease|diseases|problem|problems|disorder|disorders|issue|issues|ailment)\s*$/i, q: "H2.15", why: "is an unspecified kidney problem; this plan's 'Any other Kidney / Digestive / Liver or Gall Bladder Disorder' question covers it (if it is long-term kidney disease, kidney failure or dialysis, search that instead)." },
      { re: /^\s*lungs?\s*$/i, q: "OTHER", why: "names an organ rather than a condition. Search the specific diagnosis; if there is none, declare it under the plan's 'Any other Medical Condition' question." },
    ] },
  { suffix: "yuva_heart_words", position: 47, description: "Activ Yuva: general heart / cardiac wording goes to the Other Heart Condition question.",
    clauses: [{ re: /\b(ischa?emic heart disease|coronary heart disease)\b/i, q: "H2.1", why: "is coronary artery disease, named in this plan's Heart Attack / Heart Blockage / Coronary Artery Disease question." }, { re: /\b(heart|cardiac)\s+(disease|disorder|problem|problems|condition|issue|issues|ailment)\b|\bcardiac\b/i, not: /\bcongenital\b/i, q: "H2.2", why: "is a heart condition, which this plan's 'Other Heart Condition' question covers." }] },
  { suffix: "yuva_blood_bone_cancer", position: 48, description: "Activ Yuva: leukaemia, lymphoma, myeloma and bone cancer wording goes to the Blood Cancer, Bone Cancer or Lymphoma question (other cancers go to the tumour question).",
    clauses: [{ re: /\b(leuk(a)?emias?|lymphomas?|hodgkin\w*|myelomas?|blood cancer|bone cancer|osteosarcoma|ewing'?s? sarcoma)\b/i, q: "H1.7", why: "is a blood cancer, bone cancer or lymphoma, which this plan asks about in its own question." }] },
  { suffix: "yuva_blood_neoplasm_fallback", position: 50, description: "Activ Yuva: MDS and polycythaemia / polycythemia vera (typed in full or as MDS) stay with the catch-all; the form's Blood Cancer question does not name them.",
    clauses: [{ re: /^\s*mds\s*$|\b(myelodysplastic|polycyth(a)?emia vera)\b/i, q: "OTHER", why: "is a blood disorder the Blood Cancer, Bone Cancer or Lymphoma question does not name; declare it under the plan's 'Any other Medical Condition' question." }] },
  ...(OWNER_CALLS.chronicLiver === "H2.15"
    ? []
    : [{ suffix: "yuva_liver_words", position: 49, description: "Activ Yuva: long-standing liver conditions typed as words (fatty liver, hepatitis B / C, liver failure...) go to the question the owner chose for them.",
        clauses: [{ re: /\b(fatty liver|hepatic steatosis|nafld|nash|hepatitis ?[bcd]|autoimmune hepatitis|alcoholic liver|liver disease|liver failure|wilson'?s? disease)\b/i, q: OWNER_CALLS.chronicLiver, why: "is a long-standing liver condition, covered by this plan's liver question." }] }]),
];

const terms_all = (m: Map<number, string[]>) => [...m.values()].flat();
const escapeRe =(s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const findQFor = (code: string) => escapeRe(normalizeText(Q[code]));
function ruleDefinition(spec: RuleSpec): RuleDefinition {
  const clauses: Clause[] = spec.clauses.map((c) => {
    const when: Cond[] = [{ t: "text", re: c.re.source, flags: "i" }];
    if (c.not) when.push({ t: "not", c: { t: "text", re: c.not.source, flags: "i" } });
    const msg = `👉 *{ped}* ${c.why}`;
    return {
      when,
      then: c.q === "OTHER"
        ? { a: "emit", type: "FALLBACK", question: "anyOther", msg }
        : { a: "route", type: "P1", chain: [{ findQ: findQFor(c.q), flags: "i" }], msg },
    };
  });
  return { when: [{ t: "plan", is: PLAN_NAME }], clauses };
}
const ruleRows = (): RoutingRuleRow[] =>
  RULES.map((s) => ({ ruleKey: `custom.${s.suffix}`, kind: "rule", stage: "plan_rule", primitive: null, position: s.position, planScope: PLAN_NAME, enabled: true, description: s.description, definition: ruleDefinition(s) }));
function withRules(snapshot: MappingSnapshot, rows: RoutingRuleRow[]): MappingSnapshot {
  const steps = [...snapshot.steps];
  for (const r of [...rows].sort((a, b) => a.position - b.position)) {
    const i = steps.findIndex((s) => s.stage !== "post_guard" && s.position > r.position);
    if (i === -1) steps.push(r);
    else steps.splice(i, 0, r);
  }
  return { ...snapshot, steps };
}

// ── 5. Specific Illness List (as supplied; one entry per listed condition) ─────────────────────────────────────
const SPECIFIC_ILLNESSES: Array<{ category: string; illness: string }> = (
  [
    ["Eye", ["Cataract", "Glaucoma", "Refractive Error Correction"]],
    ["Ear, Nose & Throat (ENT)", ["Sinusitis", "Rhinitis", "Tonsillitis & Adenitis", "Tympanitis & Non-Traumatic Perforation", "Deviated Nasal Septum", "Otitis Media", "Adenoiditis", "Mastoiditis", "Cholesteatoma"]],
    ["Gynaecology", ["All cysts, masses, swellings, lumps, granulomas, polyps, fibroids and benign tumours of the female genital/urinary system", "Polycystic Ovarian Disease (PCOD)", "Uterine Prolapse", "Fibroids (Fibromyoma)", "Breast Lumps (excluding malignant)", "Dysfunctional Uterine Bleeding (DUB)", "Endometriosis", "Menorrhagia", "Pelvic Inflammatory Disease (PID)"]],
    ["Orthopaedic / Rheumatological", ["Gout", "Rheumatism", "Rheumatoid Arthritis", "Non-Infective Arthritis", "Osteoarthritis", "Osteoporosis", "Prolapse of Intervertebral Disc", "Spondylosis", "Spondyloarthritis", "Spondylopathies", "Ankylosing Spondylitis", "Psoriatic Arthritis / Arthropathy", "Internal Derangement of Knee", "Ligament or Tendon Tear", "Meniscus Tear", "Joint Replacement Surgery", "Non-Specific Arthritis"]],
    ["Gastroenterology (Alimentary Canal and Related Organs)", ["Stone in Gall Bladder, Bile Duct and Other Parts of Biliary System", "Cholecystitis", "Pancreatitis", "Fissure in Ano", "Fistula in Ano", "Haemorrhoids (Piles)", "Pilonidal Sinus", "Ano-Rectal & Perianal Abscess", "Rectal Prolapse", "Gastric or Duodenal Erosions or Ulcers", "Gastritis", "Duodenitis", "Colitis", "Gastroesophageal Reflux Disease (GERD)", "Cirrhosis", "Chronic Appendicitis", "Appendicular Lump", "Appendicular Abscess"]],
    ["Urogenital (Urinary and Reproductive System)", ["Stones in Urinary System (Kidney, Ureter and Urinary Bladder)", "Benign Hypertrophy / Enlargement of Prostate (BPH/BPE)", "Hernia", "Hydrocele", "Varicocele", "Spermatocele"]],
    ["Skin", ["Skin Tumour (unless malignant)", "All Skin Diseases"]],
    ["General Surgery", ["Any Swelling", "Tumour", "Cyst", "Nodule", "Ulcer", "Polyp", "Mass", "Lump", "Granulomas", "Benign Tumour Anywhere in the Body (unless malignant)", "Varicose Veins", "Varicose Ulcers"]],
  ] as Array<[string, string[]]>
).flatMap(([category, illnesses]) => illnesses.map((illness) => ({ category, illness })));
const ILLNESS_CHECK = ["Piles", "Fissure", "Fistula", "Kidney stone", "Gallstones", "BPH", "PCOD", "Fibroids", "Lump in breast", "Slipped disc", "Knee replacement", "ACL tear", "DNS", "Cataract surgery", "Psoriasis", "Eczema", "Lipoma", "Varicose veins", "Hernia", "GERD", "Diabetes", "Asthma"];

// ── 6. Typed-word checks: what an advisor would type -> the question it should reach ──────────────────────────
// Expected: a question code, "OTHER" (the catch-all), "AI" (no rule decides; the AI step answers) or "NONE" (not an ailment).
const TYPED_CHECK: Array<[string, string]> = [
  ["diabetes", "H1.1"], ["type 2 diabetes", "H1.1"], ["gestational diabetes", "H1.1"], ["prediabetes", "H1.1"], ["diabetic retinopathy", "H1.1"], ["diabetic nephropathy", "H1.1"], ["diabetic foot", "H1.1"], ["high sugar", "H1.1"],
  ["hypertension", "H1.2"], ["high bp", "H1.2"], ["high blood pressure", "H1.2"], ["malignant hypertension", "H1.2"], ["low bp", "OTHER"], ["pulmonary hypertension", "OTHER"], ["normal pressure hydrocephalus", "OTHER"],
  ["thyroid", "H1.3"], ["hypothyroidism", "H1.3"], ["hypothyroid", "H1.3"], ["hyperthyroid", "H1.3"], ["goitre", "H1.4"], ["thyroid nodule", "OTHER"], ["thyroid cancer", "H1.8"], ["cushing syndrome", "OTHER"], ["pcod", "OTHER"],
  ["high cholesterol", "H1.5"], ["cholesterol", "H1.5"], ["triglycerides", "H1.5"], ["obesity", "H1.6"], ["excess weight", "H1.6"], ["overweight", "H1.6"], ["morbid obesity", "H1.6"],
  ["cancer", "H1.8"], ["breast cancer", "H1.8"], ["lung cancer", "H1.8"], ["prostate cancer", "H1.8"], ["brain tumor", "H1.8"], ["tumor", "H1.8"], ["cyst", "H1.8"], ["lipoma", "H1.8"], ["polyp", "H1.8"], ["lump", "H1.8"], ["fibroid", "H1.8"], ["ovarian cyst", "H1.8"], ["swelling", "OTHER"],
  ["leukemia", "H1.7"], ["leukaemia", "H1.7"], ["lymphoma", "H1.7"], ["blood cancer", "H1.7"], ["bone cancer", "H1.7"], ["multiple myeloma", "H1.7"],
  ["alzheimer's disease", "H1.9"], ["alzheimer", "H1.9"], ["dementia", "H1.9"], ["memory loss", "H1.9"], ["autism", "H1.10"], ["cerebral palsy", "H1.11"], ["epilepsy", "H1.12"], ["fits", "H1.12"], ["seizure", "H1.12"], ["seizures", "H1.12"],
  ["depression", "H1.13"], ["anxiety", "H1.13"], ["bipolar disorder", "H1.13"], ["ptsd", "H1.13"], ["insomnia", "OTHER"], ["myelodysplastic syndrome", "OTHER"], ["polycythemia vera", "OTHER"], ["polycythaemia vera", "OTHER"], ["mds", "OTHER"], ["mds diagnosis", "OTHER"], ["erdheim-chester disease", "OTHER"], ["transient ischemic attack", "OTHER"], ["congenital heart disease", "H1.19"], ["tetralogy of fallot", "H1.19"], ["congenital heart problem", "H1.19"], ["sleep disorder", "OTHER"], ["narcolepsy", "OTHER"],
  ["glioma", "H1.8"], ["neuroblastoma", "H1.8"], ["wolff-parkinson-white syndrome", "H2.2"], ["hereditary spastic paraplegia", "OTHER"], ["cystic fibrosis", "H1.19"], ["g6pd deficiency", "H1.19"], ["spina bifida", "H1.19"], ["congenital diaphragmatic hernia", "H1.19"],
  ["mitral valve regurgitation", "H2.2"], ["valve replacement", "H2.2"], ["left bundle branch block", "H2.2"], ["kidney problem", "H2.15"], ["rectal prolapse", "H2.15"], ["biliary atresia", "H2.15"], ["parkinson's disease", "H1.14"], ["parkinson", "H1.14"], ["multiple sclerosis", "H1.15"], ["ms", "H1.15"],
  ["migraine", "H1.16"], ["cluster headache", "H1.16"], ["headache", "OTHER"], ["schizophrenia", "H1.17"], ["stroke", "H1.18"], ["brain stroke", "H1.18"], ["paralysis", "H1.18"], ["tia", "OTHER"], ["brain hemorrhage", "H1.18"], ["heat stroke", "OTHER"],
  ["polio", "H1.19"], ["down syndrome", "H1.19"], ["intellectual disability", "H1.19"], ["birth defect", "H1.19"], ["genetic disorder", "H1.19"],
  ["cataract", "H1.20"], ["cataract surgery", "H1.20"], ["glaucoma", "OTHER"], ["eye infection", "H1.21"], ["conjunctivitis", "H1.21"], ["stye", "H1.21"], ["tonsillitis", "H1.21"], ["tonsillectomy", "H1.21"],
  ["ear infection", "H1.22"], ["hearing loss", "H1.22"], ["otitis media", "H1.22"], ["sinusitis", "OTHER"], ["dns", "OTHER"], ["asthma", "H1.23"], ["allergic rhinitis", "H1.23"], ["rhinitis", "H1.23"], ["hay fever", "H1.23"],
  ["copd", "H1.24"], ["chronic bronchitis", "H1.24"], ["emphysema", "H1.24"], ["bronchitis", "OTHER"], ["pneumonia", "OTHER"], ["sleep apnoea", "H1.25"], ["sleep apnea", "H1.25"], ["osa", "H1.25"],
  ["tb", "H1.26"], ["tuberculosis", "H1.26"], ["spine tb", "H1.26"], ["lung tb", "H1.26"], ["pulmonary tuberculosis", "H1.26"], ["pott's disease", "H1.26"], ["abdominal tuberculosis", "H1.26"],
  ["heart attack", "H2.1"], ["heart blockage", "H2.1"], ["angioplasty", "H2.1"], ["angiography", "H2.1"], ["coronary artery disease", "H2.1"], ["angina", "H2.1"],
  ["bypass surgery", "H2.2"], ["cabg", "H2.2"], ["valve disease", "H2.2"], ["hole in heart", "H2.2"], ["asd", "H2.2"], ["vsd", "H2.2"], ["atrial septal defect", "H2.2"], ["heart failure", "H2.2"], ["heart disease", "H2.2"], ["heart problem", "H2.2"], ["pacemaker", "H2.2"], ["arrhythmia", "H2.2"],
  ["varicose veins", "H2.3"], ["nephritis", "H2.4"], ["nephrotic syndrome", "H2.4"], ["kidney stone", "H2.5"], ["kidney stones", "H2.5"], ["urinary stones", "H2.5"], ["ureteric stone", "H2.5"],
  ["cirrhosis", "H2.6"], ["liver cirrhosis", "H2.6"], ["organ transplant", "H2.7"], ["liver transplant", "H2.7"], ["kidney transplant", "H2.7"], ["heart transplant", "H2.7"],
  ["pancreatitis", "H2.8"], ["piles", "H2.9"], ["haemorrhoids", "H2.9"], ["gerd", "H2.10"], ["acidity", "H2.10"], ["stomach ulcer", "H2.10"], ["peptic ulcer", "H2.10"], ["crohn's disease", "H2.10"], ["ibd", "H2.10"], ["ulcerative colitis", "H2.10"],
  ["dialysis", "H2.11"], ["kidney failure", "H2.11"], ["ckd", "H2.11"], ["chronic kidney disease", "H2.11"], ["gallstone", "H2.12"], ["gall stone", "H2.12"], ["gall bladder stone", "H2.12"], ["cholelithiasis", "H2.12"],
  ["hernia", "H2.13"], ["inguinal hernia", "H2.13"], ["hiatus hernia", "H2.13"], ["appendix", "H2.13"], ["appendicitis", "H2.13"], ["appendectomy", "H2.13"], ["bph", "H2.14"], ["enlarged prostate", "H2.14"],
  ["kidney", "H2.15"], ["liver", "H2.15"], ["lung", "OTHER"], ["kidney disease", "H2.15"], ["urinary tract infection", "H2.15"], ["uti", "H2.15"], ["jaundice", "H2.15"], ["gastritis", "H2.15"], ["ibs", "H2.15"], ["anal fissure", "H2.15"], ["anal fistula", "H2.15"], ["cholecystectomy", "H2.15"],
  ["fatty liver", OWNER_CALLS.chronicLiver === "H2.6" ? "H2.6" : "H2.15"], ["hepatitis b", OWNER_CALLS.chronicLiver === "H2.6" ? "H2.6" : "H2.15"],
  ["ankylosing spondylitis", "H2.16"], ["avascular necrosis", "H2.17"], ["osteoarthritis", "H2.18"], ["rheumatoid arthritis", "H2.19"], ["ra", "H2.19"],
  ["arthritis", "OTHER"], ["slipped disc", "OTHER"], ["spondylosis", "OTHER"], ["osteoporosis", "OTHER"], ["gout", "OTHER"], ["knee replacement", "OTHER"], ["back pain", "OTHER"],
  ["hiv", "H2.20"], ["aids", "H2.20"], ["std", "H2.20"], ["syphilis", "H2.20"], ["hpv", "H2.20"],
  ["dengue", "H2.21"], ["malaria", "H2.21"], ["typhoid", "H2.21"], ["viral fever", "H2.21"], ["fever", "H2.21"], ["flu", "H2.21"], ["influenza", "H2.21"], ["chicken pox", "H2.21"], ["measles", "H2.21"], ["covid", "H2.21"], ["covid-19", "H2.21"], ["common cold", "H2.21"], ["cold and cough", "H2.21"], ["gastroenteritis", "H2.21"],
  ["food poisoning", "OTHER"], ["mumps", "OTHER"], ["hepatitis a", "OTHER"], ["rheumatic fever", "OTHER"],
  ["accident", "H2.22"], ["accidental injury", "H2.22"], ["injury", "H2.22"], ["fracture", "H2.22"], ["sports injury", "OTHER"], ["ischemic heart disease", "H2.1"], ["acute kidney injury", "H2.11"], ["gall bladder stone", "H2.12"], ["bone fracture", "H2.22"], ["broken arm", "H2.22"], ["head injury", "H2.22"], ["burns", "OTHER"],
  ["ligament tear", OWNER_CALLS.sportsInjuries === "H2.22" ? "H2.22" : "OTHER"],
  ["psoriasis", "OTHER"], ["eczema", "OTHER"], ["anaemia", "OTHER"], ["pregnancy", "NONE"], ["chest pain", "OTHER"], ["fatigue", "OTHER"],
];

// ── machinery ──────────────────────────────────────────────────────────────────────────────────────────────────
const codeByText = new Map(Object.entries(Q).map(([code, text]) => [normalizeText(text), code] as const));
const codeOfQuestion = (q: string | null | undefined) => (q ? codeByText.get(normalizeText(q)) ?? `?(${q.slice(0, 40)})` : "-");

interface Ov { pedId: number; pedName: string; q: string; reason: string }
interface Ev { code: string; type: string; by: string }

async function main() {
  const host = new URL(process.env.DATABASE_URL || "").host;
  console.log(`Database: ${host}\nMode: dry run (nothing is written) | Yuva-only plan rules: ${NO_RULES ? "OFF" : "ON"}\n`);
  const repos = createRepositories(getDb());

  // The library.
  const liveCategories = (await repos.categories.list()).map((c) => c.categoryKey);
  const peds = (await repos.pedRepository.list()).filter((p) => p.mergedIntoId == null);
  const pedById = new Map(peds.map((p) => [p.id, p] as const));
  const byName = new Map(peds.map((p) => [p.canonicalName.trim().toLowerCase(), p] as const));
  const aliasRows = (await repos.pedAliases.listAll()).filter((a) => pedById.has(a.pedId));
  const aliasKeysByPed = new Map<number, string[]>();
  const termsByPed = new Map<number, string[]>();
  for (const p of peds) {
    aliasKeysByPed.set(p.id, [normalizeDictionaryKey(p.canonicalName)]);
    termsByPed.set(p.id, [p.canonicalName]);
  }
  for (const a of aliasRows) {
    aliasKeysByPed.get(a.pedId)!.push(a.normalizedAlias);
    termsByPed.get(a.pedId)!.push(a.aliasText);
  }
  for (const [id, list] of aliasKeysByPed) aliasKeysByPed.set(id, Array.from(new Set(list)));

  // Category map (every live category: the question where the whole category is covered, otherwise the catch-all).
  const categoryMap: Record<string, string> = {};
  for (const key of liveCategories) {
    const d = CATEGORY_DECISIONS[key];
    if (!d) console.log(`NOTE: live category "${key}" has no decision here; it goes to the catch-all.`);
    categoryMap[key] = d?.q ? Q[d.q] : Q[CATCH_ALL];
  }
  for (const key of Object.keys(CATEGORY_DECISIONS)) if (!liveCategories.includes(key)) console.log(`NOTE: category "${key}" is not in this database; skipped.`);

  const baseSnapshot = await getMappingSnapshot(repos);
  const rows = NO_RULES ? [] : ruleRows();
  const snapshot = withRules(baseSnapshot, rows);

  const buildConfig = (ovs: Ov[]): PlanConfig => ({
    questions: QUESTIONS.filter((q) => q.tag !== "Umbrella").map((q) => q.text),
    anyOther: Q[CATCH_ALL],
    hasUmbrella: true,
    umbrellaQuestions: UMBRELLA.map((c) => Q[c]),
    categoryMap,
    restrictions: [],
    pedOverrides: ovs.map((o): PlanPedOverride => ({ pedId: o.pedId, pedName: o.pedName, aliases: aliasKeysByPed.get(o.pedId) ?? [], targetQuestion: Q[o.q], categoryKey: null, reason: o.reason })),
  });
  const evaluate = (term: string, config: PlanConfig, snap: MappingSnapshot = snapshot): Ev => {
    const { result, trace } = runDeterministicPipeline(term, PLAN_NAME, config, snap);
    if (!result) return { code: "AI", type: "-", by: trace.decidedBy };
    if (result.match_type === "NON_AILMENT") return { code: "NONE", type: result.match_type, by: trace.decidedBy };
    const code = codeOfQuestion(result.matched_question);
    return { code: code === CATCH_ALL ? "OTHER" : code, type: result.match_type, by: trace.decidedBy };
  };

  // ── 3. Which plan-specific mappings are actually needed ──
  const candidates: Ov[] = [];
  const seen = new Set<number>();
  const missing: string[] = [];
  const addGroup = (g: Group) => {
    for (const name of g.peds) {
      const ped = byName.get(name.trim().toLowerCase());
      if (!ped) { missing.push(`${name} (${g.q})`); continue; }
      if (seen.has(ped.id)) continue;
      seen.add(ped.id);
      candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: g.q, reason: g.why });
    }
  };
  [...GROUPS, ...OWNER_GROUPS].forEach(addGroup);
  for (const ped of peds) {
    if (TB_NAME.test(ped.canonicalName) && !seen.has(ped.id)) { seen.add(ped.id); candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: "H1.26", reason: TB_WHY }); }
  }
  // Every condition whose library category is mapped to a question should reach that question. A few do not, because
  // their own name is not a lookup alias (so the shared rules never see their category) or their alias carries a
  // compatibility override — they are kept on the category's question here (the redundancy check below drops the rest).
  for (const ped of peds) {
    const d = ped.categoryKey ? CATEGORY_DECISIONS[ped.categoryKey] : undefined;
    if (!d?.q || seen.has(ped.id)) continue;
    seen.add(ped.id);
    candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: d.q, reason: `in the library's "${ped.categoryKey}" category, which this form's question covers, but its own name does not reach that question through the shared rules` });
  }
  const noOverrides = buildConfig([]);
  const wantCode = (q: string) => (q === CATCH_ALL ? "OTHER" : q);
  const redundant: Ov[] = [];
  const kept: Ov[] = [];
  for (const c of candidates) {
    const terms = termsByPed.get(c.pedId) ?? [c.pedName];
    (!FORCE_KEEP.has(c.pedName.toLowerCase()) && terms.every((t) => evaluate(t, noOverrides).code === wantCode(c.q)) ? redundant : kept).push(c);
  }

  // ── Capture check: a short alias of a mapped condition must not swallow a longer, different condition ──
  const mirrorFind = (term: string, ovs: PlanPedOverride[]): { o: PlanPedOverride; via: string } | null => {
    const byAlias = new Map<string, PlanPedOverride>();
    for (const o of ovs) for (const a of o.aliases) if (a && !byAlias.has(a)) byAlias.set(a, o);
    const key = normalizeDictionaryKey(term);
    const exact = byAlias.get(key);
    if (exact) return { o: exact, via: key };
    const words = key.split(" ").filter(Boolean);
    if (words.length > 15) return null;
    for (let span = words.length - 1; span > 0; span--) {
      for (let start = 0; start + span <= words.length; start++) {
        const sub = words.slice(start, start + span).join(" ");
        const hit = byAlias.get(sub);
        if (hit) return { o: hit, via: sub };
      }
    }
    return null;
  };
  const hazards = (cfg: PlanConfig) => {
    const out: Array<{ pedId: number; pedName: string; term: string; via: string; by: string; capturedCode: string; naturalCode: string }> = [];
    const overridden = new Set((cfg.pedOverrides ?? []).map((o) => o.pedId));
    for (const p of peds) {
      if (overridden.has(p.id)) continue;
      for (const term of termsByPed.get(p.id) ?? []) {
        const hit = mirrorFind(term, cfg.pedOverrides ?? []);
        if (!hit || hit.o.pedId === p.id) continue;
        const naturalCode = evaluate(term, noOverrides).code;
        const capturedCode = codeOfQuestion(hit.o.targetQuestion) === CATCH_ALL ? "OTHER" : codeOfQuestion(hit.o.targetQuestion);
        if (naturalCode !== capturedCode) out.push({ pedId: p.id, pedName: p.canonicalName, term, via: hit.via, by: hit.o.pedName, capturedCode, naturalCode });
      }
    }
    return out;
  };
  const pins: Ov[] = [];
  const unprotected: ReturnType<typeof hazards> = [];
  for (let round = 0; round < 3; round++) {
    const found = hazards(buildConfig([...kept, ...pins]));
    const fresh = found.filter((h) => !pins.some((p) => p.pedId === h.pedId));
    if (!fresh.length) { unprotected.push(...found.filter((h) => !pins.some((p) => p.pedId === h.pedId))); break; }
    for (const h of fresh) {
      if (pins.some((p) => p.pedId === h.pedId)) continue;
      if (h.naturalCode === "AI" || h.naturalCode === "NONE" || h.naturalCode.startsWith("?")) { unprotected.push(h); continue; }
      pins.push({ pedId: h.pedId, pedName: h.pedName, q: h.naturalCode === "OTHER" ? CATCH_ALL : h.naturalCode, reason: `kept on its own question so the shorter condition "${h.via}" (${h.by}) does not take it over` });
    }
  }
  const finalOverrides = [...kept, ...pins];
  const config = buildConfig(finalOverrides);

  // ── Output ──
  console.log(`== ${PLAN_NAME} (${INSURER_NAME}) — ${QUESTIONS.length} questions ==`);
  for (const q of QUESTIONS) console.log(`  ${q.code.padEnd(6)} [${q.tag}] ${q.text.length > 118 ? q.text.slice(0, 115) + "..." : q.text}`);

  console.log(`\n== Category map: ${Object.values(CATEGORY_DECISIONS).filter((d) => d.q).length} categories have a question of their own; the other ${liveCategories.length - Object.values(CATEGORY_DECISIONS).filter((d) => d.q).length} go to the catch-all ==`);
  for (const key of liveCategories) { const d = CATEGORY_DECISIONS[key]; console.log(`  ${key.padEnd(24)} -> ${(d?.q ?? "catch-all").padEnd(9)} ${d?.why ?? ""}`); }

  console.log(`\n== Plan-specific PED mappings: ${finalOverrides.length} to write (${kept.length} named + ${pins.length} protective), ${redundant.length} skipped because shared routing already lands on the right question ==`);
  for (const code of Object.keys(Q)) {
    const names = kept.filter((o) => o.q === code).map((o) => o.pedName);
    if (names.length) console.log(`  ${code.padEnd(6)} ${names.join(", ")}`);
  }
  if (pins.length) { console.log(`  Protective (kept on their own question):`); for (const p of pins) console.log(`    ${p.pedName} -> ${p.q}  (${p.reason})`); }
  if (redundant.length) console.log(`  Already correct without a mapping (not written): ${redundant.map((o) => o.pedName).join(", ")}`);
  if (missing.length) console.log(`  Not in this database's PED Library (skipped): ${missing.join("; ")}`);
  if (unprotected.length) { console.log(`  Captured but cannot be pinned (no rule decides them): ${unprotected.map((h) => `${h.term} (captured by "${h.via}" -> ${h.capturedCode}; natural ${h.naturalCode})`).join("; ")}`); }

  // Library observations (true on every plan, not only this one; listed so the owner can see them).
  const ownNameIsAlias = (p: (typeof peds)[number]) => aliasRows.some((a) => a.pedId === p.id && a.normalizedAlias === normalizeDictionaryKey(p.canonicalName));
  const noOwnAlias = peds.filter((p) => !ownNameIsAlias(p));
  console.log(`\n== Library observations (shared, not specific to this plan) ==`);
  console.log(`  ${peds.filter((p) => !p.categoryKey).length} of ${peds.length} library conditions have no category yet; ${noOwnAlias.length} conditions' own names are not lookup aliases (typing the exact library name finds nothing in the dictionary).`);

  // Plan rules: validate with the real validators.
  console.log(`\n== Yuva-only plan rules: ${NO_RULES ? "OFF (--no-rules)" : RULES.length} ==`);
  if (!NO_RULES) {
    const ctx = await adminContext(repos);
    ctx.plans.add(PLAN_NAME);
    for (const spec of RULES) {
      const def = ruleDefinition(spec);
      const ruleKey = `custom.${spec.suffix}`;
      const v = validateDefinition(def, "plan_rule", ctx);
      const posErr = checkPosition(ctx.ruleList, { ruleKey, stage: "plan_rule" }, spec.position);
      const reErrors = v.errors.length ? [] : await checkRegexSafety(v.regexes, ctx.aliasKeys, new Set());
      const problems = [...v.errors, ...(posErr ? [posErr] : []), ...reErrors];
      console.log(`  ${String(spec.position).padEnd(3)} ${ruleKey.padEnd(28)} ${problems.length ? "PROBLEM: " + problems.join(" | ") : "valid"}  — ${spec.clauses.map((c) => c.q).join(", ")}`);
    }
  }

  // Direct-wording hazards.
  console.log(`\n== Direct-wording matches (a typed phrase equal to a piece of a question's wording) — single words and clashes ==`);
  const chunkMap = new Map<string, string[]>();
  for (const q of QUESTIONS) {
    if (q.tag !== "Specific") continue;
    for (let chunk of q.text.toLowerCase().split(/[/,()]|\bor\b/)) {
      chunk = chunk.replace(/^\s*\d+\.\s*/, "").replace(/[^\w\s]/g, "").trim();
      if (chunk.length > 2) chunkMap.set(chunk, [...(chunkMap.get(chunk) ?? []), q.code]);
    }
  }
  const singles = [...chunkMap.entries()].filter(([c, codes]) => !c.includes(" ") || codes.length > 1);
  console.log("  " + singles.map(([c, codes]) => `${c} (${codes.join("/")})`).join("; "));

  // ── Full-library sweep ──
  console.log(`\n== Full PED Library sweep: every condition and alias (${[...termsByPed.values()].reduce((n, t) => n + t.length, 0)} terms, ${peds.length} conditions) through the live rules ==`);
  const placement = new Map<string, Array<{ name: string; note: string; category: string }>>();
  const inconsistent: string[] = [];
  for (const p of peds) {
    const terms = termsByPed.get(p.id) ?? [p.canonicalName];
    const main = evaluate(p.canonicalName, config);
    const others = new Map<string, string[]>();
    for (const t of terms) {
      const e = evaluate(t, config);
      if (e.code !== main.code) others.set(e.code, [...(others.get(e.code) ?? []), t]);
    }
    const note = others.size ? `~(${[...others.entries()].map(([c, ts]) => `${ts.slice(0, 2).join("|")}->${c}`).join("; ")})` : "";
    if (note) inconsistent.push(`${p.canonicalName}: ${main.code}; ${[...others.entries()].map(([c, ts]) => `"${ts.slice(0, 3).join('", "')}" -> ${c}`).join("; ")}`);
    placement.set(main.code, [...(placement.get(main.code) ?? []), { name: p.canonicalName, note, category: p.categoryKey ?? "-" }]);
  }
  const order = [...Object.keys(Q).filter((c) => c !== CATCH_ALL), "OTHER", "AI", "NONE"];
  for (const code of order) {
    const list = placement.get(code);
    if (!list?.length) continue;
    const label = code === "OTHER" ? `OTHER (${CATCH_ALL} ${Q[CATCH_ALL]})` : code === "AI" ? "AI (no rule decides: the AI step answers)" : code === "NONE" ? "NOT AN AILMENT" : `${code} ${Q[code].slice(0, 60)}`;
    console.log(`\n  ${label} — ${list.length}`);
    if (code === "OTHER" || code === "AI") {
      const byCat = new Map<string, string[]>();
      for (const e of list) byCat.set(e.category, [...(byCat.get(e.category) ?? []), e.name + e.note]);
      for (const [cat, names] of byCat) console.log(`    [${cat}] ${names.join("; ")}`);
    } else console.log(`    ${list.map((e) => e.name + e.note).join("; ")}`);
  }
  const unknownCodes = [...placement.keys()].filter((c) => c.startsWith("?"));
  if (unknownCodes.length) console.log(`\n  !! results that are not one of this plan's questions: ${unknownCodes.join(", ")}`);
  console.log(`\n  Conditions whose aliases do not all land on the same question: ${inconsistent.length}`);
  for (const line of inconsistent) console.log(`    ${line}`);

  // ── Typed-word check ──
  console.log(`\n== Typed-word check (what an advisor would type) ==`);
  const withoutRules = withRules(baseSnapshot, []);
  let wrong = 0;
  for (const [term, expected] of TYPED_CHECK) {
    const got = evaluate(term, config);
    const ok = got.code === expected;
    if (!ok) wrong++;
    console.log(`  ${ok ? "ok " : "XX "} ${term.padEnd(26)} -> ${got.code.padEnd(6)} ${got.type.padEnd(11)} ${got.by.replace(/^(primitive|family|shield|generic|dict|custom|plan_rule)\./, "$1:")}${ok ? "" : `   (expected ${expected})`}`);
  }
  console.log(`  ${TYPED_CHECK.length - wrong}/${TYPED_CHECK.length} as expected${wrong ? `; ${wrong} differ — review above` : ""}`);
  if (!NO_RULES) {
    const noRuleCfg = buildConfig(finalOverrides);
    const gaps = TYPED_CHECK.filter(([term, expected]) => evaluate(term, noRuleCfg, withoutRules).code !== expected && evaluate(term, config).code === expected).map(([t]) => t);
    console.log(`  Typed words the Yuva-only rules fix (wrong or unanswered without them): ${gaps.length}${gaps.length ? " — " + gaps.join(", ") : ""}`);
  }

  // ── Flagged conditions: which stage decides (P0 exact wording / plan mapping, P1 category, P2 AI step, P3 fallback) ──
  const stageOf = (e: Ev) => (e.code === "AI" ? "P2 (AI step)" : e.code === "NONE" ? "not an ailment" : /primitive\.plan_override|p0_wording/.test(e.by) ? "P0" : e.code === "OTHER" ? "P3 (fallback)" : "P1");
  console.log(`\n== Flagged conditions: stage review ==`);
  for (const t of ["other cancers: breast cancer", "lung cancer", "leukemia", "myelodysplastic syndrome", "polycythemia vera", "polycythaemia vera", "erdheim-chester disease", "pcod", "pcos", "tia", "transient ischemic attack", "stroke", "thyroid nodule", "goitre", "hay fever", "sinusitis", "cystic fibrosis", "g6pd deficiency", "insomnia", "fatty liver", "hepatitis b", "cirrhosis", "tetralogy of fallot", "congenital heart disease", "atrial septal defect", "ovarian cyst", "sports injury", "ligament tear", "meniscus tear", "fracture"]) {
    const term = t.replace(/^other cancers: /, "");
    const e = evaluate(term, config);
    console.log(`  ${term.padEnd(26)} ${stageOf(e).padEnd(14)} -> ${e.code.padEnd(6)} ${e.type.padEnd(11)} ${e.by}`);
  }

  // ── Collisions: a plan-specific mapping that contradicts what a Yuva rule decides ──
  console.log(`\n== Collision check: plan-specific mapping vs Yuva rules ==`);
  let collisions = 0;
  for (const o of finalOverrides) {
    for (const t of termsByPed.get(o.pedId) ?? []) {
      const r = evaluate(t, noOverrides);
      if (!/^H[12]\./.test(r.code) || r.code === o.q || !/^custom\./.test(r.by)) continue;
      collisions++;
      console.log(`  "${t}" (${o.pedName}): mapping says ${o.q}, rule ${r.by} says ${r.code} — the mapping wins`);
    }
  }
  console.log(`  ${collisions} collision(s)`);

  // ── Regression: do the Yuva rules change any result on the existing plans? ──
  const world = await loadWorld(getDb());
  const rulesWorld = { snapshot: withRules(world.snapshot, rows), plans: world.plans };
  const corpus = Array.from(new Set<string>([...world.snapshot.aliases.keys(), ...terms_all(termsByPed), ...TYPED_CHECK.map(([t]) => t)]));
  const planNames = [...world.plans.keys()];
  const changed = diffOutcomes(evaluateWorld(world, corpus, planNames), evaluateWorld(rulesWorld, corpus, planNames));
  console.log(`\n== Regression: existing plans, Yuva rules enabled ==`);
  console.log(`  ${planNames.length} existing plans (${planNames.join(", ")}) x ${corpus.length} terms = ${planNames.length * corpus.length} lookups compared; changed results: ${changed.length}`);
  for (const c of changed.slice(0, 10)) console.log(`    ${c.plan}: "${c.term}" ${c.before.question} -> ${c.after.question}`);

  // ── Specific illness check ──
  const dbCfg = [{ planName: PLAN_NAME, specificIllnesses: SPECIFIC_ILLNESSES }];
  const applies = (term: string) => matchSpecificIllness(term, dbCfg).filter((m) => m.plans_applicable.includes(PLAN_NAME));
  const selfMiss = SPECIFIC_ILLNESSES.filter((e) => applies(e.illness).length === 0).map((e) => e.illness);
  console.log(`\n== Specific illness check ==`);
  console.log(`  Listed entries recognised when typed as written: ${SPECIFIC_ILLNESSES.length - selfMiss.length}/${SPECIFIC_ILLNESSES.length}${selfMiss.length ? `\n  NOT recognised: ${selfMiss.join("; ")}` : ""}`);
  for (const term of ILLNESS_CHECK) {
    const hits = applies(term);
    console.log(`  ${term.padEnd(18)} ${hits.length ? `specific illness -> ${hits.map((h) => h.matched_listed_illness).join(" | ")}` : "not on this plan's list"}`);
  }

  if (!COMMIT) console.log(`\nDry run only — nothing was written to ${host}.`);

    if (!COMMIT) return;
  const existing = await repos.planConfigs.get(PLAN_NAME);
  await repos.planConfigs.upsert({
    planName: PLAN_NAME,
    insurerName: INSURER_NAME,
    questions: QUESTIONS.map((q) => ({ text: q.text, tag: q.tag })),
    categoryMap,
    anyOther: Q[CATCH_ALL],
    hasUmbrella: true,
    umbrellaQuestions: UMBRELLA.map((c) => Q[c]),
    specificIllnesses: SPECIFIC_ILLNESSES,
    overrides: null,
    disabled: existing?.disabled ?? false,
    disabledNote: existing?.disabledNote ?? null,
    removed: false,
    addedBy: ADDED_BY,
  });
  for (const o of finalOverrides) {
    const before = await repos.planOverrides.get(PLAN_NAME, o.pedId);
    if (before && before.targetQuestion === Q[o.q]) continue;
    await repos.planOverrides.upsert({ planName: PLAN_NAME, pedId: o.pedId, categoryKey: null, targetQuestion: Q[o.q], reason: o.reason, addedBy: ADDED_BY });
    await repos.mappingHistory.record({
      pedId: o.pedId,
      entityType: "plan_override",
      action: before ? "updated" : "added",
      previousValue: before ? { planName: PLAN_NAME, targetQuestion: before.targetQuestion, categoryKey: before.categoryKey } : null,
      newValue: { planName: PLAN_NAME, targetQuestion: Q[o.q] },
      reason: `Activ Yuva onboarding: ${o.reason}.`,
      performedBy: ADDED_BY,
    });
  }
  if (!NO_RULES) {
    for (const spec of RULES) {
      const ruleKey = `custom.${spec.suffix}`;
      if (await repos.routingRules.getByKey(ruleKey)) { console.log(`Rule ${ruleKey} already exists; left as is.`); continue; }
      const res = await createRule(repos, { suffix: spec.suffix, stage: "plan_rule", position: spec.position, planScope: PLAN_NAME, description: spec.description, definition: ruleDefinition(spec) });
      if (res.status !== 200) throw new Error(`Could not add rule ${ruleKey}: ${JSON.stringify(res.body)}`);
    }
  }
  await bumpMappingVersionAfterApply(repos);
  console.log(`\n${existing ? "Updated" : "Added"} "${PLAN_NAME}" with ${QUESTIONS.length} questions, ${finalOverrides.length} plan-specific PED mappings, ${NO_RULES ? 0 : RULES.length} plan rules and ${SPECIFIC_ILLNESSES.length} specific illnesses on ${host}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
