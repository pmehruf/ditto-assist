/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Care Health Insurance "Care Heart" (a plan for people with a heart condition). Source: the owner's sheet
 * "Payment Journey - DA_Master Dump", tab "Care Heart" — Medical History Q1's condition rows, Additional Medical History
 * Q2 and I–V (wording copied verbatim, including the sheet's spacing). The lifestyle question is left out, as on every
 * other plan. Specific Illness List: as supplied by the owner (10 items).
 *
 * The sheet repeats the eye / ear / nose / throat row; the second copy sits one level higher and has an "Other Details
 * Description" box, which is what an "any other disease" row normally has. Until the owner settles it
 * (OWNER_CALLS.careHeartCatchAll), question III (hospitalised / investigation / medication / treatment / surgery) takes
 * every condition no other question names.
 */
import type { PlanDefinition } from "./types.js";
import { OWNER_CALLS } from "./ownerCalls.js";

const CATCH_ALL_IS_III = OWNER_CALLS.careHeartCatchAll === "III";

const Q: Record<string, string> = {
  "1.1": "Cancer,Tumor,Polyp or Cyst",
  "1.2": "HIV/SLE/ Arthritis/ Scleroderma / Psoriasis/ bleeding or clotting disorders or any other diseases of Blood, Bone marrow/ Immunity or Skin",
  "1.3": "Asthma / Tuberculosis / COPD/ Pleural effusion / Bronchitis / Emphysema or any other disease of Lungs, Pleura and airway or Respiratory disease",
  "1.4": "Thyroid disease/ Cushing's disease/ Parathyroid Disease/ Addison's disease / Pituitary tumor/ disease or any other disorder of Endocrine system",
  "1.5": "Kidney stone/Renal Failure/ Dialysis/ Chronic Kidney Disease/ Prostate Disease or any other disease of Kidney, Urinary Tract or reproductive organs",
  "1.6": "Cirrhosis/Hepatitis/Wilson disease/Pancreatitis/Liver, Crohn disease/Ulcerative Colitis/Piles/Gall bladder,Stomach/Intestine/Digestive system disease",
  "1.7": "Stroke/Paralysis/TransientIschemicAttack/MultipleSclerosis/Epilepsy /Mental-Psychiatricillness/Parkinson/Alzeihmer/Depression /Dementia/NervousSystem",
  "1.8": "Motor Neuron Disease/ Muscular dystrophies/ Myasthenia Gravis or any other disease of Neuromuscular system muscles and/or nervous system",
  "1.9": "Are you or anyone of your family member 1st blood relationship suffering from any of the following conditions: Downs Syndrome/Turners Syndrome/Sickle Cell Anaemia/ Thalassemia Major/G6PD deficiency ?",
  "1.10": "Disease or disorder of eye, ear, nose or throat except any sight related problems corrected by prescription lenses",
  ...(CATCH_ALL_IS_III ? {} : { "1.11": OWNER_CALLS.careHeartCatchAll }),
  "Q2": "Does any person(s) to be insured have undergone any procedure or surgery for any cardiac ailment?",
  "I": "Have you been advised for any other/repeat procedure or admission?",
  "II": "Diabetes Mellitus / High Blood Sugar / Diabetes on Insulin or medication",
  "III": "Has any of the Proposed to be Insured been hospitalized/recommended to take investigation/medication or has been under any prolonged treatment/undergone surgery for any illness/injury other than for childbirth/minor injuries",
  "IV": "Have you ever been diagnosed for any cardiac ailment /disorder?",
  "V": "Hypertension / High Blood Pressure/ High Cholesterol",
};
const OTHER = CATCH_ALL_IS_III ? "III" : "1.11";

export const careHeart: PlanDefinition = {
  planName: "Care Heart",
  insurerName: "Care Health Insurance",
  addedBy: "onboardPlan script (Care Heart)",
  questions: Q,
  catchAll: OTHER,
  umbrella: CATCH_ALL_IS_III ? ["I"] : ["I", "III"],
  categoryDecisions: {
    acute_infection: { q: null, why: "a shared rule sends acute infections to the catch-all" },
    acute_trauma: { q: null, why: "a shared rule sends injuries to the catch-all" },
    allergy: { q: null, why: "no allergy question" },
    ambiguous_symptom: { q: null, why: "symptoms go to the catch-all" },
    autoimmune: { q: "1.2", why: "'... any other diseases of ... Immunity' (SLE, arthritis, scleroderma and psoriasis are named)" },
    benign_growth: { q: "1.1", why: "'Cancer, Tumor, Polyp or Cyst'" },
    blood: { q: "1.2", why: "'... bleeding or clotting disorders or any other diseases of Blood, Bone marrow'" },
    covid: { q: null, why: "no Covid question" },
    diabetes: { q: "II", why: "the whole category is diabetes" },
    digestive: { q: "1.6", why: "'... Stomach / Intestine / Digestive system disease'" },
    endocrine: { q: "1.4", why: "'... any other disorder of Endocrine system'" },
    ent: { q: "1.10", why: "'Disease or disorder of eye, ear, nose or throat'" },
    eosinophilia_finding: { q: null, why: "a blood-test finding" },
    eye: { q: "1.10", why: "'Disease or disorder of eye ...' (sight problems corrected by glasses are excluded and mapped one by one)" },
    eyeEnt: { q: "1.10", why: "'Disease or disorder of eye, ear, nose or throat'" },
    genetic: { q: null, why: "no general birth-defect question; the conditions question 1.9 names, and heart defects, are mapped one by one" },
    gestational: { q: null, why: "holds only pre-eclampsia" },
    gynecomastia: { q: null, why: "no question" },
    heart: { q: "IV", why: "'Have you ever been diagnosed for any cardiac ailment / disorder?'; heart procedures are mapped one by one to Q2" },
    hiv: { q: null, why: "HIV is named in question 1.2 and mapped one by one; other sexually transmitted infections have no question" },
    hypertension: { q: "V", why: "'Hypertension / High Blood Pressure'" },
    investigation_procedure: { q: null, why: "a test, not a diagnosis" },
    kidney: { q: "1.5", why: "'... any other disease of Kidney, Urinary Tract'" },
    lifestyle: { q: null, why: "no lifestyle question here (the shared lifestyle rule answers it)" },
    lipid: { q: "V", why: "'High Cholesterol' is named in question V" },
    liver: { q: "1.6", why: "'Cirrhosis / Hepatitis / Wilson disease / Pancreatitis / Liver'" },
    musculoskeletal: { q: null, why: "no bone / joint question; arthritis (named in 1.2) is mapped one by one" },
    natural_life_stage: { q: null, why: "not an ailment (the life-stage rule answers it)" },
    neoplasm: { q: "1.1", why: "'Cancer'" },
    neuro: { q: "1.7", why: "'Stroke / Paralysis / ... / Nervous System'; the neuromuscular diseases question 1.8 names are mapped one by one" },
    neuro_mild: { q: "1.7", why: "Bell's palsy is a nerve disorder ('Nervous System')" },
    psychiatric: { q: "1.7", why: "'Mental-Psychiatric illness / Depression'" },
    reproductive: { q: "1.5", why: "'... or reproductive organs'" },
    respiratory: { q: "1.3", why: "'... any other disease of Lungs, Pleura and airway or Respiratory disease'" },
    sarcoidosis: { q: "1.3", why: "sarcoidosis mostly affects the lungs (as on Optima Secure)" },
    skin: { q: "1.2", why: "'... any other diseases of ... Skin'" },
    sleep: { q: null, why: "no sleep question; sleep apnoea is mapped to 1.3 (an airway disorder)" },
    vascular_fallback: { q: null, why: "no vein question" },
  },
  groups: [
    { q: "Q2", why: "a procedure or surgery on the heart, which this form asks about in its cardiac procedure / surgery question (PTCA, CABG, septal defect surgery, RFA, other cardiac surgery)", peds: ["Angioplasty", "Coronary stent", "Stent", "Coronary artery bypass", "Bypass surgery", "Pacemaker", "Pacemaker implantation", "ICD implantation", "Implantable Cardioverter Defibrillator", "Defibrillator", "Valve replacement", "Heart transplant"] },
    { q: "IV", why: "a heart condition, covered by this form's 'diagnosed for any cardiac ailment / disorder' question", peds: ["Congestive cardiac failure", "Cardiac amyloidosis", "Infective endocarditis", "Long qt syndrome", "Wolff-parkinson-white syndrome", "Supraventricular tachycardia", "Tricuspid valve disease", "Mitral valve regurgitation", "Nstemi", "Stemi", "Pulmonary hypertension", "Aortic dissection"] },
    { q: "IV", why: "a heart defect present from birth, which is a cardiac disorder", peds: ["Congenital heart defect", "Congenital heart disease", "ASD", "Atrial septal defect", "Ventricular septal defect", "Coarctation of Aorta", "Hypoplastic Left Heart Syndrome", "Patent Ductus Arteriosus", "Tetralogy of fallot", "Total Anomalous Pulmonary Venous Return", "Transposition of Great Arteries", "Truncus Arteriosus"] },
    { q: "V", why: "high blood pressure or high cholesterol, named in this form's question V (a shared rule would read 'malignant' as cancer)", peds: ["Malignant hypertension", "Mixed dyslipidaemia", "Lipid disorder"] },
    { q: "1.1", why: "a cancer, tumour, polyp or cyst, covered by this form's Cancer, Tumor, Polyp or Cyst question", peds: ["Cancer", "Adrenal cancer", "Brain tumour", "Carcinoid tumour", "Gallbladder cancer", "Glioma", "Leukemia", "Lymphoma", "Non-hodgkin's lymphoma", "Mesothelioma", "Mouth cancer", "Nasopharyngeal cancer", "Neuroblastoma", "Oesophageal cancer", "Oral cancer", "Retinoblastoma", "Tumor", "Growth", "Adenoma", "Fibroid", "Fibroma", "Uterine myoma", "Polyp", "Papilloma", "Cyst", "Dermoid cyst", "Baker's cyst", "Renal cyst", "Hepatic cyst", "Liver cyst", "Ovarian cyst", "Bartholin cyst", "Testicular cyst", "Sebaceous cyst", "Pilonidal cyst"] },
    { q: "1.2", why: "HIV, named in this form's question 1.2", peds: ["HIV infection", "Acquired Immunodeficiency Syndrome", "AIDS", "hiv positive", "positive hiv test", "Hiv-related immunodeficiency"] },
    { q: "1.2", why: "arthritis, named in this form's question 1.2", peds: ["Arthritis", "Osteoarthritis", "Gout", "Septic arthritis", "Reactive arthritis", "Psoriatic arthritis", "Rheumatism"] },
    { q: "1.2", why: "a disease of the immune system, blood or skin, covered by this form's question 1.2", peds: ["Scleroderma", "Bullous pemphigoid", "Pemphigus vulgaris", "Common variable immunodeficiency", "Selective iga deficiency", "Hypogammaglobulinaemia", "Complement deficiency", "Antiphospholipid syndrome", "Factor v leiden deficiency", "Disseminated intravascular coagulation", "Haemolytic anaemia", "Pernicious anaemia", "Folate deficiency anaemia", "Vitamin b12 deficiency anaemia", "Spherocytosis", "Agranulocytosis", "Neutropenia", "Bone marrow failure", "Thrombocythaemia", "Hypereosinophilic syndrome", "Acne vulgaris", "Lichen planus", "Impetigo", "Folliculitis", "Furuncle", "Erysipelas", "Rosacea", "Melasma", "Seborrhoeic dermatitis", "Skin disease", "Androgenic alopecia", "Stevens-johnson syndrome", "Lupus nephritis"] },
    { q: "1.3", why: "a lung, pleura or airway disorder, covered by this form's question 1.3", peds: ["Bronchitis", "Asbestosis", "Silicosis", "Pneumoconiosis", "Hypersensitivity pneumonitis", "Idiopathic pulmonary fibrosis", "Pleural empyema", "Pleuritis", "Haemothorax", "Tuberculosis", "Obstructive sleep apnea", "Sleep apnea", "Osa", "Cystic fibrosis", "Cystic fibrosis lungs", "Alpha-1 antitrypsin deficiency"] },
    { q: "1.4", why: "an endocrine (hormone-gland) disorder, covered by this form's question 1.4", peds: ["Conn's syndrome", "Primary hyperaldosteronism", "Adrenal hyperplasia", "Endocrine disorder", "Thyroid nodule", "Thyroiditis", "Goiter"] },
    { q: "1.5", why: "a kidney, urinary or reproductive-organ disorder, covered by this form's question 1.5", peds: ["Polycystic kidney disease", "Iga nephropathy", "Fsgs", "Membranous nephropathy", "Nephritic syndrome", "Pyelonephritis", "Overactive bladder", "Urinary incontinence", "Erectile dysfunction", "Enlarged Prostate", "Prostataomegaly", "Kidney ailment", "Renal artery stenosis", "Pelvic inflammatory disease", "Congenital Solitary Kidney", "Renal Agenesis", "Bladder Exstrophy", "Diabetic nephropathy kidney", "Diabetic nephropathy"] },
    { q: "1.6", why: "a liver, gall bladder, stomach, intestine or other digestive disease, covered by this form's question 1.6", peds: ["Cirrhosis", "Liver cirrhosis", "Fatty liver disease", "Liver disease", "Alcoholic liver disease", "Autoimmune hepatitis", "Primary biliary cholangitis", "Primary sclerosing cholangitis", "Wilson's disease", "Hepatitis b", "Hepatitis c", "Hepatitis d", "Hepatitis e", "Liver failure", "Hepatic encephalopathy", "Portal hypertension", "Cholestasis", "Gallstones", "Cholelithiasis", "Choledocholithiasis", "Cholecystitis", "Cholangitis", "Barrett's oesophagus", "Oesophagitis", "Gastroparesis", "Intestinal obstruction", "Helicobacter pylori infection", "Digestive system ailment", "Rectal prolapse", "Pancreatic insufficiency", "Achalasia", "Microscopic colitis", "Stomach ulcer", "Gastro-Oesophageal Reflux Disease"] },
    { q: "1.7", why: "a disease of the brain or nervous system, or a mental illness, covered by this form's question 1.7", peds: ["Autonomic neuropathy", "Neuropathy", "Huntington's disease", "Hydrocephalus", "Multiple system atrophy", "Progressive supranuclear palsy", "Lewy body dementia", "Vascular dementia", "Syringomyelia", "Subarachnoid haemorrhage", "Cerebral venous thrombosis", "Paralysis", "Febrile seizures", "Fits", "Status epilepticus", "Cluster headache", "Tension headache", "Restless legs syndrome", "Tourette syndrome", "Neuromyelitis optica", "Traumatic brain injury", "Poliomyelitis", "Spina bifida", "Congenital Hydrocephalus", "Arnold-Chiari Malformation", "Dandy-Walker Malformation", "Microcephaly", "Anencephaly", "Encephalocele", "Holoprosencephaly", "Agoraphobia", "Anorexia nervosa", "Arfid", "Autism spectrum disorder", "Binge eating disorder", "Brief psychotic disorder", "Bulimia nervosa", "Conversion disorder", "Cyclothymia", "Delusional disorder", "Dysthymia", "Major depressive disorder", "Schizoaffective disorder", "Seasonal affective disorder", "Social anxiety disorder", "Somatisation disorder", "Specific phobia", "Alcohol use disorder", "Alcoholism", "Cannabis use disorder", "Opioid dependence"] },
    { q: "1.8", why: "a neuromuscular disease (nerves and muscles), named in or covered by this form's question 1.8", peds: ["Motor neuron disease", "Als", "Muscular dystrophy", "Myasthenia gravis", "Spinal muscular atrophy", "Spinal muscular atrophy SMA", "Charcot Marie Tooth disease", "Charcot-marie-tooth disease", "Polymyositis", "Dermatomyositis", "Guillain-barré syndrome", "Guillain-Barre syndrome", "Guillain Barre syndrome", "GBS", "Chronic inflammatory demyelinating polyneuropathy"] },
    { q: "1.9", why: "a condition named in this form's question 1.9 (Down's, Turner's, sickle cell anaemia, thalassaemia major, G6PD deficiency)", peds: ["Down syndrome", "Down syndrome genetic", "Turner syndrome", "Turner syndrome genetic", "Sickle cell anaemia", "G6PD deficiency", "G6PD deficiency metabolic"] },
    { q: "1.10", why: "an eye, ear, nose or throat disorder, covered by this form's question 1.10", peds: ["Cholesteatoma", "Otosclerosis", "Perforated eardrum", "Throat disease", "Nose disease", "Ear disease", "Eye disorder", "Vision disorder", "Amblyopia", "Corneal dystrophy", "Epiretinal membrane", "Retinitis pigmentosa", "Optic atrophy", "Age-related macular degeneration", "Central serous retinopathy", "Conjunctivitis", "Conductive hearing loss", "Epistaxis", "Vasomotor rhinitis", "Septoplasty", "Adenoidectomy", "Hypertensive retinopathy"] },
    { q: OTHER, why: "a sight problem corrected by glasses or lenses, which this form's eye question excludes", peds: ["Myopia", "Hyperopia", "Hypermetropia", "Astigmatism", "Presbyopia"] },
    { q: OTHER, why: "a bone, joint or inherited condition; this form has no question for it", peds: ["Choanal Atresia", "Craniosynostosis", "DiGeorge Syndrome", "Ehlers-Danlos Syndrome", "Gastroschisis", "Imperforate Anus", "Omphalocele", "Prune Belly Syndrome", "Tracheoesophageal Fistula"] },
  ],
  rules: [
    { suffix: "ch_cardiac_procedure", position: 55, description: "Care Heart: heart procedure wording (PTCA, angioplasty, stent, CABG, bypass, RFA / ablation, pacemaker, ICD, valve replacement, septal defect surgery, heart surgery) goes to the cardiac procedure / surgery question.",
      clauses: [{ re: /\b(angioplasty|ptca|stents?|stenting|cabg|bypass( surgery| grafting)?|radio ?frequency ablation|rfa|ablation|pacemaker|icd|defibrillator|valve (replacement|repair)|(septal defect|asd|vsd) (surgery|closure|repair)|heart surgery|cardiac surgery|open heart)\b/i, not: /\b(gastric|bariatric|knee|hip|varicose|vein|veins|venous|endometri\w*|uterine|thyroid|liver|tumou?r|ureter\w*|biliary)\b/i, q: "Q2", why: "is a procedure or surgery on the heart, which this plan's cardiac procedure / surgery question covers." }] },
    { suffix: "ch_heart_words", position: 56, description: "Care Heart: 'hole in heart' and general heart / cardiac wording goes to the 'diagnosed for any cardiac ailment / disorder' question.",
      clauses: [{ re: /\bhole in (the )?heart\b|\b(heart|cardiac)\s+(disease|disorder|problem|problems|condition|issue|issues|ailment)\b/i, q: "IV", why: "is a heart condition, covered by this plan's 'diagnosed for any cardiac ailment / disorder' question." }] },
    { suffix: "ch_hiv", position: 57, description: "Care Heart: HIV / AIDS wording goes to question 1.2, which names HIV (other sexually transmitted infections have no question).",
      clauses: [{ re: /\b(hiv|aids)\b/i, not: /\bnegative\b/i, q: "1.2", why: "is HIV, named in this plan's question 1.2." }] },
    { suffix: "ch_named_inherited", position: 58, description: "Care Heart: the inherited conditions question 1.9 names (Down's, Turner's, sickle cell anaemia, thalassaemia major, G6PD deficiency) go to that question; thalassaemia minor / trait stays with the blood question 1.2.",
      clauses: [{ re: /\b(down'?s? syndrome|trisomy 21|turner'?s? syndrome|sickle cell (ana?emia|disease)|thalass?a?emia major|beta thalass?a?emia major|g6pd( deficiency)?)\b/i, q: "1.9", why: "is named in this plan's question 1.9 (asked for the insured and their first-degree family)." }] },
  ],
  specificIllnesses: [
    { category: "Eye", illness: "Cataract" },
    // Worded so it does not contain "knee replacement": a saved entry naming a catalog condition extends that whole
    // catalog entry, and the broad joint-replacement entry would then flag hip and shoulder replacement on Care Heart.
    { category: "Orthopaedic / Rheumatological", illness: "Total replacement of the knee" },
    { category: "Urogenital", illness: "Hernia (all types)" },
    { category: "Gynaecology", illness: "Hysterectomy" },
    { category: "Urogenital", illness: "Benign Prostate Hypertrophy (BPH)" },
    { category: "Urogenital", illness: "Stones of renal system" },
    { category: "Neurological", illness: "Cerebrovascular disorders" },
    { category: "Oncology", illness: "Cancer" },
    { category: "Urogenital", illness: "Renal complications and disorders" },
    { category: "Orthopaedic / Rheumatological", illness: "Breakage of bones (fracture)" },
  ],
  illnessCheck: ["Cataract surgery", "Knee replacement", "Total knee replacement", "Hernia", "Hysterectomy", "BPH", "Kidney stone", "Stroke", "Brain stroke", "TIA", "Heat stroke", "Breast cancer", "Leukemia", "Chronic kidney disease", "Kidney failure", "Dialysis", "Fracture", "Broken arm", "Piles", "Heart attack", "Diabetes"],
  typedCheck: [
    ["cancer", "1.1"], ["breast cancer", "1.1"], ["lipoma", "1.1"], ["cyst", "1.1"], ["polyp", "1.1"],
    ["hiv", "1.2"], ["lupus", "1.2"], ["psoriasis", "1.2"], ["rheumatoid arthritis", "1.2"], ["osteoarthritis", "1.2"], ["arthritis", "1.2"], ["eczema", "1.2"], ["anemia", "1.2"], ["haemophilia", "1.2"],
    ["asthma", "1.3"], ["tuberculosis", "1.3"], ["copd", "1.3"], ["sleep apnea", "1.3"],
    ["thyroid", "1.4"], ["hypothyroidism", "1.4"], ["cushing syndrome", "1.4"], ["pituitary adenoma", "1.4"],
    ["kidney stone", "1.5"], ["chronic kidney disease", "1.5"], ["dialysis", "1.5"], ["bph", "1.5"], ["pcod", "1.5"],
    ["cirrhosis", "1.6"], ["fatty liver", "1.6"], ["pancreatitis", "1.6"], ["crohn's disease", "1.6"], ["piles", "1.6"], ["gallstones", "1.6"], ["gastritis", "1.6"], ["gerd", "1.6"],
    ["stroke", "1.7"], ["paralysis", "1.7"], ["transient ischemic attack", "1.7"], ["epilepsy", "1.7"], ["depression", "1.7"], ["dementia", "1.7"], ["parkinson's disease", "1.7"], ["migraine", "1.7"],
    ["motor neuron disease", "1.8"], ["muscular dystrophy", "1.8"], ["myasthenia gravis", "1.8"],
    ["down syndrome", "1.9"], ["sickle cell anaemia", "1.9"], ["thalassemia major", "1.9"], ["g6pd deficiency", "1.9"], ["thalassemia", "1.2"], ["thalassemia minor", "1.2"],
    ["cataract", "1.10"], ["glaucoma", "1.10"], ["sinusitis", "1.10"], ["hearing loss", "1.10"], ["myopia", "OTHER"],
    ["angioplasty", "Q2"], ["ptca", "Q2"], ["cabg", "Q2"], ["bypass surgery", "Q2"], ["pacemaker", "Q2"], ["radiofrequency ablation", "Q2"], ["stent", "Q2"], ["septal defect surgery", "Q2"], ["asd closure", "IV"],
    ["diabetes", "II"], ["type 2 diabetes", "II"],
    ["heart attack", "IV"], ["coronary artery disease", "IV"], ["heart failure", "IV"], ["arrhythmia", "IV"], ["hole in heart", "IV"], ["atrial septal defect", "IV"], ["heart problem", "IV"],
    ["hypertension", "V"], ["high cholesterol", "V"],
    ["fracture", "OTHER"], ["slipped disc", "OTHER"], ["varicose veins", "OTHER"], ["dengue", "OTHER"], ["syphilis", "OTHER"],
    ["pregnancy", "NONE"],
  ],
  flagged: ["gout", "osteoarthritis", "polymyositis", "thalassemia", "thalassemia minor", "sickle cell trait", "pulmonary hypertension", "deep vein thrombosis", "peripheral artery disease", "myopia", "sleep apnea", "diabetic retinopathy", "hepatitis a", "syphilis", "gonorrhea", "obesity", "tia"],
  ownerCalls: [
    `Catch-all: ${CATCH_ALL_IS_III ? "question III (hospitalised / investigation / medication / treatment / surgery); the repeated eye / ear / nose / throat row is dropped" : `"${OWNER_CALLS.careHeartCatchAll}" (owner's wording); question III becomes a reminder (umbrella) question`}`,
  ],
};
