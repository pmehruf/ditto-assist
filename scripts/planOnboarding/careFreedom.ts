/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Care Health Insurance "Care Freedom". Source: the owner's sheet "Payment Journey - DA_Master Dump", tab
 * "Care Freedom" — the pre-existing disease rows (wording copied verbatim, including the sheet's spacing), the
 * "Any other disease ..." row and the two hospitalisation / consultation rows. The lifestyle row is left out, as on every
 * other plan. Specific Illness List: as supplied by the owner (24 items).
 *
 * The form is close to the old Care Supreme form (sheet tab "Care Supreme - OLD"): the diabetes question is word for
 * word the same, and the liver and kidney questions ask only about CHRONIC disease, so acute conditions (acute
 * pancreatitis, acute kidney injury, kidney stones, jaundice, hepatitis A / E) go to "Any other disease".
 */
import type { Group, PlanDefinition, RuleSpec } from "./types.js";
import { OWNER_CALLS } from "./ownerCalls.js";

const TYPE2_TO_OTHER = OWNER_CALLS.careFreedomType2 === "catch-all";
const HIV_TO_IMMUNITY = OWNER_CALLS.careFreedomHiv === "immunity";

const Q: Record<string, string> = {
  "1.1": "Cancer",
  "1.2": "Any cardiovascular/Heart Disease,incl. but not limited to Coronary artery disease/Rheumatic heart disease/ Heart failure/Bypass Grafting/Angioplasty",
  "1.3": "Hypertension / High Blood Pressure",
  "1.4": "Any Respiratory disease/Disease of Lungs, Pleura and airway including but not limited to Asthma/Tuberculosis/Pleural effusion/Bronchitis/ Emphysema",
  "1.5": "Any disorders of the endocrine system including but not limited to Pituitary / Parathyroid / adrenal gland disorders",
  "1.6": "Diabetes Mellitus type 1 or Diabetes on insulin or Diabetes associated with blindness or chronic foot ulcer",
  "1.7": "Any Neuromuscular,muscles or nervous system, disorder or Psychiatric disorders incl. but not limited to Motor Neuron Disease, Muscular dystrophies",
  "1.8": "Chronic Pancreatitis or Chronic Liver disease including but not limited to Cirrhosis / Hepatitis B or C / Willson's disease",
  "1.9": "Any chronic Kidney Disease",
  "1.10": "Any disorders of Blood/Immunity incl. but not limited to bleeding or clotting disorders, Systemic Lupus Erythematosus, Rheumatoid Arthritis",
  "Q2": "Any other disease / health adversity / condition / treatment not mentioned above?",
  "Q3": "Has any of the insured been hospitalized or has been under any prolonged treatment for illness or undergone surgery other than for childbirth/minor injuries?",
  "Q4": "Has any of the Insured consulted/taken treatment or recommended to take investigations/medication/surgery other than for childbirth/minor injuries?",
};

const type2Group: Group[] = TYPE2_TO_OTHER
  ? [{ q: "Q2", why: "gestational or borderline diabetes, raised blood sugar or diabetes that does not need insulin: this form's diabetes question only asks about type 1 diabetes, diabetes on insulin, or diabetes with blindness or a chronic foot ulcer (owner's decision, as on the old Care Supreme form)", peds: ["NIDDM", "Non insulin dependent diabetes", "Gestational diabetes", "Gestational diabetes mellitus", "GDM", "Prediabetes", "Pre-diabetic condition", "Borderline diabetic", "Borderline diabetes", "Impaired fasting glucose", "Impaired glucose tolerance", "HbA1c high", "High HbA1c", "HbA1c 6.5", "Mody"] }]
  : []; // "Type 2 diabetes mellitus" itself is NOT pinned: it carries the suggestion alias "Diabetes", so a pin would capture every input containing the word diabetes. The rule below handles type 2 wording instead.
const type2Rule: RuleSpec[] = TYPE2_TO_OTHER
  ? [{ suffix: "cf_diabetes_type2", position: 61, description: "Care Freedom: type 2, gestational and borderline diabetes typed without insulin, type 1, blindness or foot-ulcer wording goes to 'Any other disease' — this form's diabetes question only asks about those (owner's decision, as on the old Care Supreme form).",
      clauses: [
        { re: /\b(niddm|non[- ]insulin[- ]dependent)\b/i, not: /\b(on insulin|insulin (therapy|treated|injections?)|blindness|blind|foot ulcer|diabetic foot)\b/i, q: "OTHER", why: "is diabetes that does not need insulin. This plan's diabetes question only asks about type 1 diabetes, diabetes on insulin, or diabetes with blindness or a chronic foot ulcer, so declare it under 'Any other disease'." },
        { re: /\b(type\s*-?\s*(2|ii) (diabet\w*|dm|mellitus)|diabet\w* (mellitus )?type\s*-?\s*(2|ii)|t2dm|t2d|gdm|gestational diabet\w*|pre-?diabet\w*|borderline diabet\w*|impaired (fasting glucose|glucose tolerance))\b/i, not: /\b(type\s*-?\s*(1|i)\b|t1dm|t1d|iddm|juvenile|insulin|blindness|blind|foot ulcer|diabetic foot)\b/i, q: "OTHER", why: "is not type 1 diabetes, diabetes on insulin, or diabetes with blindness or a chronic foot ulcer, which is all this plan's diabetes question asks about. Declare it under 'Any other disease'." },
      ] }]
  : [];
// The form has no HIV question, and the shared HIV rule looks for one, so HIV needs an explicit answer either way.
const hivGroup: Group[] = [HIV_TO_IMMUNITY
  ? { q: "1.10", why: "HIV, a disease of the immune system: this form has no HIV question, so it belongs to its Blood / Immunity question (owner's decision)", peds: ["HIV infection", "Acquired Immunodeficiency Syndrome", "AIDS", "hiv positive", "positive hiv test", "Hiv-related immunodeficiency"] }
  : { q: "Q2", why: "HIV: this form has no HIV question, so it belongs to 'Any other disease' (owner's decision)", peds: ["HIV infection", "Acquired Immunodeficiency Syndrome", "AIDS", "hiv positive", "positive hiv test", "Hiv-related immunodeficiency"] }];
const hivRule: RuleSpec[] = [{ suffix: "cf_hiv", position: 62, description: `Care Freedom: HIV / AIDS wording goes to ${HIV_TO_IMMUNITY ? "the Blood / Immunity question" : "'Any other disease'"} (the form has no HIV question; owner's decision).`,
  clauses: [{ re: /\b(hiv|aids)\b/i, not: /\bnegative\b/i, q: HIV_TO_IMMUNITY ? "1.10" : "OTHER", why: HIV_TO_IMMUNITY ? "is HIV, a disease of the immune system; this plan has no HIV question, so it belongs to its Blood / Immunity question." : "is HIV; this plan has no HIV question, so declare it under 'Any other disease'." }] }];

export const careFreedom: PlanDefinition = {
  planName: "Care Freedom",
  insurerName: "Care Health Insurance",
  addedBy: "onboardPlan script (Care Freedom)",
  questions: Q,
  catchAll: "Q2",
  umbrella: ["Q3", "Q4"],
  // Owns the suggestion alias "Diabetes": a mapping on it (either way) would capture every input containing "diabetes".
  neverMap: ["Type 2 diabetes mellitus"],
  categoryDecisions: {
    acute_infection: { q: null, why: "a shared rule sends acute infections to the catch-all" },
    acute_trauma: { q: null, why: "a shared rule sends injuries to the catch-all" },
    allergy: { q: null, why: "no allergy question" },
    ambiguous_symptom: { q: null, why: "symptoms go to the catch-all" },
    autoimmune: { q: "1.10", why: "'Any disorders of Blood / Immunity' (SLE and rheumatoid arthritis are named)" },
    benign_growth: { q: null, why: "the question asks about Cancer only; benign growths go to 'Any other disease' (as the old Care Supreme setting did)" },
    blood: { q: "1.10", why: "'Any disorders of Blood ... bleeding or clotting disorders'" },
    covid: { q: null, why: "no Covid question" },
    diabetes: { q: "1.6", why: "the diabetes question (type 2 without insulin: see the owner's decision)" },
    digestive: { q: null, why: "only chronic pancreatitis has a question; it is mapped one by one to 1.8" },
    endocrine: { q: "1.5", why: "'Any disorders of the endocrine system' covers the whole category" },
    ent: { q: null, why: "no ear / nose / throat question" },
    eosinophilia_finding: { q: null, why: "a blood-test finding" },
    eye: { q: null, why: "no eye question" },
    eyeEnt: { q: null, why: "no eye or ENT question" },
    genetic: { q: null, why: "no birth-defect question; heart, nerve / muscle, lung and blood birth defects are mapped to that organ's question" },
    gestational: { q: null, why: "holds only pre-eclampsia" },
    gynecomastia: { q: null, why: "no question" },
    heart: { q: "1.2", why: "'Any cardiovascular / Heart Disease' covers the whole category" },
    hiv: { q: null, why: "no HIV / sexually transmitted infection question (HIV itself: see the owner's decision)" },
    hypertension: { q: "1.3", why: "the whole category is high blood pressure" },
    investigation_procedure: { q: null, why: "a test, not a diagnosis" },
    kidney: { q: null, why: "the kidney question asks about CHRONIC kidney disease only; chronic conditions are mapped one by one to 1.9, stones and infections go to 'Any other disease'" },
    lifestyle: { q: null, why: "no lifestyle question here (the shared lifestyle rule answers it)" },
    lipid: { q: null, why: "no cholesterol question" },
    liver: { q: null, why: "the liver question asks about CHRONIC liver disease only; chronic conditions are mapped one by one to 1.8" },
    musculoskeletal: { q: null, why: "no bone / joint question" },
    natural_life_stage: { q: null, why: "not an ailment (the life-stage rule answers it)" },
    neoplasm: { q: "1.1", why: "'Cancer'" },
    neuro: { q: "1.7", why: "'Any Neuromuscular, muscles or nervous system disorder'" },
    neuro_mild: { q: "1.7", why: "Bell's palsy is a nerve disorder" },
    psychiatric: { q: "1.7", why: "'... or Psychiatric disorders'" },
    reproductive: { q: null, why: "no reproductive-organ question" },
    respiratory: { q: "1.4", why: "'Any Respiratory disease / Disease of Lungs, Pleura and airway'" },
    sarcoidosis: { q: "1.4", why: "sarcoidosis mostly affects the lungs (as on Optima Secure)" },
    skin: { q: null, why: "no skin question" },
    sleep: { q: null, why: "no sleep question; sleep apnoea is mapped to 1.4 (an airway disorder)" },
    vascular_fallback: { q: null, why: "no vein question; blood clots are mapped to 1.10 ('clotting disorders')" },
  },
  groups: [
    { q: "1.8", why: "chronic pancreatitis or a chronic liver disease, named in or covered by this form's Chronic Pancreatitis or Chronic Liver disease question", peds: ["Chronic pancreatitis", "Pancreatitis", "Cirrhosis", "Liver cirrhosis", "Fatty liver disease", "Liver disease", "Alcoholic liver disease", "Autoimmune hepatitis", "Primary biliary cholangitis", "Primary sclerosing cholangitis", "Wilson's disease", "Wilson disease liver", "Hepatitis b", "Hepatitis c", "Hepatitis d", "Liver failure", "Hepatic encephalopathy", "Portal hypertension"] },
    { q: "1.9", why: "a chronic kidney disease, covered by this form's 'Any chronic Kidney Disease' question", peds: ["Chronic kidney disease", "End stage renal disease", "End-stage renal disease", "ESRD", "Renal failure", "Kidney failure", "Dialysis", "Kidney transplant", "Renal transplant", "Nephrotic syndrome", "Glomerulonephritis", "Diabetic nephropathy kidney", "Diabetic nephropathy", "Polycystic kidney disease", "Iga nephropathy", "Fsgs", "Membranous nephropathy"] },
    { q: "Q2", why: "an acute (short-lived) condition: this form's liver, pancreas and kidney questions ask only about chronic disease", peds: ["Acute pancreatitis", "Acute kidney injury", "Hepatitis", "Hepatitis e", "Jaundice"] },
    { q: "1.2", why: "a heart condition or heart treatment, covered by this form's Any cardiovascular / Heart Disease question", peds: ["Congestive cardiac failure", "Cardiac amyloidosis", "Infective endocarditis", "Long qt syndrome", "Wolff-parkinson-white syndrome", "Supraventricular tachycardia", "Tricuspid valve disease", "Valve replacement", "Mitral valve regurgitation", "Pacemaker implantation", "Bypass surgery", "Stent", "Nstemi", "Stemi", "Pulmonary hypertension"] },
    { q: "1.2", why: "a heart defect present from birth, which is a heart disease", peds: ["Congenital heart defect", "Congenital heart disease", "ASD", "Atrial septal defect", "Ventricular septal defect", "Coarctation of Aorta", "Hypoplastic Left Heart Syndrome", "Patent Ductus Arteriosus", "Tetralogy of fallot", "Total Anomalous Pulmonary Venous Return", "Transposition of Great Arteries", "Truncus Arteriosus"] },
    { q: "1.2", why: "a disease of the arteries, which is cardiovascular disease", peds: ["Peripheral artery disease", "Peripheral vascular disease", "Carotid artery stenosis", "Aortic dissection", "Buerger's disease"] },
    { q: "1.3", why: "severe high blood pressure (a shared rule would read the word 'malignant' as cancer)", peds: ["Malignant hypertension"] },
    { q: "1.1", why: "a cancer, covered by this form's Cancer question", peds: ["Cancer", "Adrenal cancer", "Carcinoid tumour", "Gallbladder cancer", "Glioma", "Leukemia", "Lymphoma", "Non-hodgkin's lymphoma", "Mesothelioma", "Mouth cancer", "Nasopharyngeal cancer", "Neuroblastoma", "Oesophageal cancer", "Oral cancer", "Retinoblastoma"] },
    { q: "Q2", why: "a benign (non-cancer) growth, cyst or polyp: this form's question asks about Cancer only (as the old Care Supreme setting did)", peds: ["Tumor", "Growth", "Adenoma", "Fibroid", "Fibroma", "Uterine myoma", "Polyp", "Papilloma", "Cyst", "Dermoid cyst", "Baker's cyst", "Renal cyst", "Hepatic cyst", "Liver cyst", "Ovarian cyst", "Bartholin cyst", "Testicular cyst", "Sebaceous cyst", "Pilonidal cyst"] },
    { q: "1.4", why: "a lung, pleura or airway disorder, covered by this form's Respiratory disease question", peds: ["Bronchitis", "Asbestosis", "Silicosis", "Pneumoconiosis", "Hypersensitivity pneumonitis", "Idiopathic pulmonary fibrosis", "Pleural empyema", "Pleuritis", "Haemothorax", "Tuberculosis", "Obstructive sleep apnea", "Sleep apnea", "Osa", "Cystic fibrosis", "Cystic fibrosis lungs", "Alpha-1 antitrypsin deficiency"] },
    { q: "1.5", why: "an endocrine (hormone-gland) disorder, covered by this form's Any disorders of the endocrine system question", peds: ["Conn's syndrome", "Primary hyperaldosteronism", "Adrenal hyperplasia", "Endocrine disorder", "Thyroid nodule", "Thyroiditis", "Goiter"] },
    { q: "1.7", why: "a disease of the nerves or muscles, or a psychiatric disorder, covered by this form's Neuromuscular / nervous system / Psychiatric question", peds: ["Als", "Autonomic neuropathy", "Neuropathy", "Huntington's disease", "Hydrocephalus", "Multiple system atrophy", "Progressive supranuclear palsy", "Lewy body dementia", "Vascular dementia", "Syringomyelia", "Subarachnoid haemorrhage", "Cerebral venous thrombosis", "Paralysis", "Febrile seizures", "Fits", "Status epilepticus", "Cluster headache", "Tension headache", "Restless legs syndrome", "Tourette syndrome", "Chronic inflammatory demyelinating polyneuropathy", "Guillain-barré syndrome", "Neuromyelitis optica", "Traumatic brain injury", "Poliomyelitis", "Spina bifida", "Congenital Hydrocephalus", "Arnold-Chiari Malformation", "Dandy-Walker Malformation", "Microcephaly", "Anencephaly", "Encephalocele", "Holoprosencephaly", "Spinal muscular atrophy", "Spinal muscular atrophy SMA", "Polymyositis", "Dermatomyositis", "Agoraphobia", "Anorexia nervosa", "Arfid", "Autism spectrum disorder", "Binge eating disorder", "Brief psychotic disorder", "Bulimia nervosa", "Conversion disorder", "Cyclothymia", "Delusional disorder", "Dysthymia", "Major depressive disorder", "Schizoaffective disorder", "Seasonal affective disorder", "Social anxiety disorder", "Somatisation disorder", "Specific phobia", "Alcohol use disorder", "Alcoholism", "Cannabis use disorder", "Opioid dependence"] },
    { q: "1.10", why: "a blood clot or clotting problem (the same insurer's Care Ultimate form puts 'Blood Clot' under its Blood Disorder question)", peds: ["Deep vein thrombosis", "Pulmonary embolism", "Thromboembolism", "Venous thromboembolism", "Superficial thrombophlebitis", "Factor v leiden deficiency", "Antiphospholipid syndrome", "Disseminated intravascular coagulation"] },
    { q: "1.10", why: "a disease of the blood or immune system, covered by this form's Blood / Immunity question", peds: ["Haemolytic anaemia", "Pernicious anaemia", "Folate deficiency anaemia", "Vitamin b12 deficiency anaemia", "Spherocytosis", "Agranulocytosis", "Neutropenia", "Bone marrow failure", "Thrombocythaemia", "Hypereosinophilic syndrome", "G6PD deficiency", "G6PD deficiency metabolic", "Scleroderma", "Lupus nephritis", "Psoriatic arthritis", "Reactive arthritis", "Common variable immunodeficiency", "Selective iga deficiency", "Hypogammaglobulinaemia", "Complement deficiency"] },
    { q: "Q2", why: "a digestive, gall bladder or inherited condition; this form has no question for it", peds: ["Gallstones", "Choledocholithiasis", "Gastro-Oesophageal Reflux Disease", "Barrett's oesophagus", "Oesophagitis", "Gastroparesis", "Intestinal obstruction", "Helicobacter pylori infection", "Digestive system ailment", "Rectal prolapse", "Pancreatic insufficiency", "Rheumatism", "Choanal Atresia", "Craniosynostosis", "DiGeorge Syndrome", "Ehlers-Danlos Syndrome", "Gastroschisis", "Imperforate Anus", "Omphalocele", "Prune Belly Syndrome", "Tracheoesophageal Fistula"] },
    ...type2Group,
    ...hivGroup,
  ],
  rules: [
    { suffix: "cf_chronic_words", position: 60, description: "Care Freedom: chronic liver, chronic kidney and 'hole in heart' wording the PED Library has no alias for (fatty liver, CKD, ESRD...) goes to the form's own question for it.",
      clauses: [
        { re: /\b(fatty liver|hepatic steatosis|nafld|nash|cirrhosis|chronic hepatitis|hepatitis ?[bcd]|autoimmune hepatitis|alcoholic liver|chronic liver|liver disease|liver failure|wilson'?s? disease|chronic pancreatitis)\b/i, not: /\b(acute|cancer|carcinoma|tumou?r|cyst|abscess)\b/i, q: "1.8", why: "is a chronic liver disease (or chronic pancreatitis), which this plan's Chronic Pancreatitis or Chronic Liver disease question covers." },
        { re: /\b(ckd|chronic kidney|chronic renal|kidney failure|renal failure|end[- ]stage (renal|kidney)|esrd|dialysis|nephrotic|glomerulonephritis|polycystic kidney|diabetic nephropathy)\b/i, not: /\b(acute|aki|cancer|carcinoma|tumou?r|stones?)\b/i, q: "1.9", why: "is a chronic kidney disease, which this plan's 'Any chronic Kidney Disease' question covers." },
        { re: /\bhole in (the )?heart\b/i, q: "1.2", why: "is a heart defect present from birth, covered by this plan's Any cardiovascular / Heart Disease question." },
      ] },
    ...type2Rule,
    ...hivRule,
  ],
  restrictions: [
    { categoryKey: "benign_growth", mode: "block_category", keywords: [], explanation: "Care Freedom's question asks about Cancer only, so a benign (non-cancer) growth, cyst or polyp is declared under 'Any other disease'. If it was found to be cancer, declare it under 'Cancer'." },
  ],
  specificIllnesses: [
    ...["Arthritis (if non-infective)", "Osteoarthritis", "Osteoporosis", "Gout", "Rheumatism", "Spinal Disorders", "Joint Replacement Surgery"].map((illness) => ({ category: "Orthopaedic / Rheumatological", illness })),
    ...["Surgical treatments for benign ENT disorders", "Adenoidectomy", "Mastoidectomy", "Tonsillectomy", "Tympanoplasty", "Nasal Septum Deviation", "Sinusitis and related disorders"].map((illness) => ({ category: "ENT", illness })),
    { category: "Urogenital", illness: "Benign Prostatic Hypertrophy (BPH)" },
    { category: "Eye", illness: "Cataract" },
    { category: "Gynaecology", illness: "Dilatation and Curettage (D&C)" },
    ...["Fissure in anus", "Fistula in anus", "Hemorrhoids / Piles", "Pilonidal Sinus", "Ulcers of Gastrointestinal tract"].map((illness) => ({ category: "Gastroenterology", illness })),
    { category: "Urogenital", illness: "Surgery of Genito-urinary system (unless necessitated by malignancy)" },
    { category: "Urogenital", illness: "Hernia (all types)" },
    { category: "Urogenital", illness: "Hydrocele" },
    { category: "Gynaecology", illness: "Hysterectomy for menorrhagia, Fibromyoma or prolapse of uterus (unless necessitated by malignancy)" },
    ...["Internal tumours (unless malignant)", "Skin tumours (unless malignant)", "Cysts", "Nodules", "Polyps", "Breast lumps (unless malignant)"].map((illness) => ({ category: "General / Benign tumours", illness })),
    ...["Kidney Stone", "Ureteric Stone", "Lithotripsy"].map((illness) => ({ category: "Urogenital", illness })),
    { category: "Gastroenterology", illness: "Gall Bladder Stone" },
    { category: "Gynaecology", illness: "Myomectomy for fibroids" },
    { category: "Skin", illness: "Varicose veins" },
    { category: "Skin", illness: "Varicose ulcers" },
    { category: "Gastroenterology", illness: "Pancreatitis" },
    { category: "Gastroenterology", illness: "End-stage liver disease" },
    { category: "Eye", illness: "Procedures for retinal disorders" },
    { category: "Neurological", illness: "Cerebrovascular accident" },
    { category: "Urogenital", illness: "Renal Failure" },
    { category: "Urogenital", illness: "End-stage Renal Disease" },
    ...["Cardiomyopathies", "Myocardial Infarction", "Heart Failure", "Arrhythmia", "Heart blocks"].map((illness) => ({ category: "Cardiovascular", illness })),
    { category: "Oncology", illness: "Cancer (all types)" },
    ...["Arthroscopic Knee Surgeries", "ACL Reconstruction", "Meniscal and Ligament Repair"].map((illness) => ({ category: "Orthopaedic / Rheumatological", illness })),
  ],
  illnessCheck: ["Piles", "Kidney stone", "Gallstones", "BPH", "Hernia", "Cataract surgery", "Knee replacement", "ACL tear", "Slipped disc", "Pancreatitis", "Liver failure", "Retinal detachment", "Stroke", "Heat stroke", "Kidney failure", "ESRD", "Dialysis", "Heart attack", "MI", "Heart failure", "Dilated cardiomyopathy", "Atrial fibrillation", "Heart block", "Breast cancer", "Leukemia", "Peptic ulcer", "Diabetes"],
  typedCheck: [
    ["cancer", "1.1"], ["breast cancer", "1.1"], ["leukemia", "1.1"], ["tumor", "OTHER"], ["lipoma", "OTHER"], ["cyst", "OTHER"], ["ovarian cyst", "OTHER"], ["polyp", "OTHER"], ["benign tumour", "OTHER"],
    ["heart attack", "1.2"], ["coronary artery disease", "1.2"], ["angioplasty", "1.2"], ["bypass surgery", "1.2"], ["heart failure", "1.2"], ["rheumatic heart disease", "1.2"], ["hole in heart", "1.2"],
    ["hypertension", "1.3"], ["high bp", "1.3"],
    ["asthma", "1.4"], ["tuberculosis", "1.4"], ["copd", "1.4"], ["sleep apnea", "1.4"],
    ["thyroid", "1.5"], ["hypothyroidism", "1.5"], ["cushing syndrome", "1.5"], ["pituitary adenoma", "1.5"],
    ["diabetes", "1.6"], ["type 1 diabetes", "1.6"], ["diabetes on insulin", "1.6"], ["diabetic foot", "1.6"],
    ["type 2 diabetes", TYPE2_TO_OTHER ? "OTHER" : "1.6"], ["type 2 diabetes on insulin", "1.6"], ["niddm", TYPE2_TO_OTHER ? "OTHER" : "1.6"], ["prediabetes", TYPE2_TO_OTHER ? "OTHER" : "1.6"], ["gestational diabetes", TYPE2_TO_OTHER ? "OTHER" : "1.6"],
    ["epilepsy", "1.7"], ["stroke", "1.7"], ["depression", "1.7"], ["motor neuron disease", "1.7"], ["muscular dystrophy", "1.7"], ["parkinson's disease", "1.7"], ["migraine", "1.7"],
    ["chronic pancreatitis", "1.8"], ["pancreatitis", "1.8"], ["cirrhosis", "1.8"], ["fatty liver", "1.8"], ["hepatitis b", "1.8"], ["wilson's disease", "1.8"],
    ["acute pancreatitis", "OTHER"], ["jaundice", "OTHER"], ["hepatitis a", "OTHER"],
    ["chronic kidney disease", "1.9"], ["ckd", "1.9"], ["dialysis", "1.9"], ["kidney failure", "1.9"], ["nephrotic syndrome", "1.9"],
    ["kidney stone", "OTHER"], ["uti", "OTHER"], ["acute kidney injury", "OTHER"],
    ["anemia", "1.10"], ["thalassemia", "1.10"], ["haemophilia", "1.10"], ["rheumatoid arthritis", "1.10"], ["lupus", "1.10"], ["deep vein thrombosis", "1.10"],
    ["hiv", HIV_TO_IMMUNITY ? "1.10" : "OTHER"],
    ["gerd", "OTHER"], ["piles", "OTHER"], ["gallstones", "OTHER"], ["cataract", "OTHER"], ["sinusitis", "OTHER"], ["osteoarthritis", "OTHER"], ["slipped disc", "OTHER"], ["pcod", "OTHER"], ["bph", "OTHER"], ["obesity", "OTHER"], ["high cholesterol", "OTHER"], ["eczema", "OTHER"], ["psoriasis", "1.10"], ["dengue", "OTHER"], ["fracture", "OTHER"], ["syphilis", "OTHER"],
    ["pregnancy", "NONE"],
  ],
  flagged: ["pancreatitis", "acute pancreatitis", "hepatitis", "jaundice", "kidney stone", "acute kidney injury", "type 2 diabetes", "diabetes", "prediabetes", "hiv", "syphilis", "lipoma", "tumor", "deep vein thrombosis", "psoriasis", "sleep apnea", "high cholesterol"],
  ownerCalls: [
    `Type 2 diabetes on tablets (no insulin, no blindness / foot ulcer): ${TYPE2_TO_OTHER ? "'Any other disease' (as on the old Care Supreme form)" : "the diabetes question"}`,
    `HIV / AIDS (no HIV question on this form): ${HIV_TO_IMMUNITY ? "the Blood / Immunity question" : "'Any other disease'"}`,
  ],
};
