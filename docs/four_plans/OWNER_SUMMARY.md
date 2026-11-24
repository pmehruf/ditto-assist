# Four plans for the Declaration Assistant: summary for the owner (24 Nov 2026)

**Status:** everything is prepared and tested. **Nothing has been written to staging or production, and nothing is deployed.** Your answers to section 1 are recorded below (24 Nov 2026: the default for every decision). Each release step still waits for your go-ahead (`RELEASE_STEPS.md` in this folder): merging into `main`, backups, deploys and every `--commit` run.

Where things are: branch `claude/laughing-satoshi-d81f40`, based on `main` (the live code). The questions were read from your sheet "Payment Journey - DA_Master Dump" (read only; nothing in the sheet was changed). The specific-illness lists are the ones you gave.

---

## 1. Decisions

**Your answer (24 Nov 2026, relayed by the session that started this work), verbatim: "follow the used now methods".** So every decision below uses its default ("used now") value, the section 4 placements stand as listed, and the insurer name is "Care Health Insurance". These are set in `scripts/planOnboarding/ownerCalls.ts` (marked confirmed), and the dry runs in `dry_runs/` were re-run with them.

| # | Plan | Question | Default (used now) = your answer | Other choice (not chosen) |
|---|---|---|---|---|
| 1 | ReAssure | The sheet words the questions slightly differently from the tool ("have the applicants" instead of "has the Applicant", and so on). The meaning is the same. Should the tool switch to the sheet's wording? | Keep the tool's current wording. Nothing in the data changes. | Switch to the sheet's wording. I checked that all 1,240 conditions still go to the same question. |
| 2 | ReAssure | The sheet has a 7th question: "Has any proposal ... ever been declined/postponed/loaded ...". It's about insurance history, not an illness. Should it be added? | Leave it out. No other plan in the tool keeps insurance-history questions. | Add it as a reminder question. Advisors see it, but nothing is ever routed to it. |
| 3 | Care Ultimate | The sheet's Q2 (adverse findings / hospitalised / surgery in the last 12 months) and Q3 (four or more doctor visits): should they be reminder questions? | Reminder questions, as on Care Supreme, which uses the same form. | Leave them out. |
| 4 | Care Heart | The eye/ear/nose/throat row appears **twice**. The second copy sits one level higher and has an "Other Details Description" box, which is what an "Any other disease" row normally has. So I think it's really the "Any other disease" question with a copy-paste error in its label. Care Heart has no other "any other disease" row. | Drop the repeated row. Use question **III** ("Has any of the Proposed to be Insured been hospitalized / recommended to take investigation / medication ... for any illness / injury ...") for conditions no other question names. | Send me the real form's wording of that row. It then becomes the "any other" question, and III becomes a reminder question. |
| 5 | Care Freedom | Its diabetes question asks only about "type 1, or on insulin, or with blindness or a chronic foot ulcer" (word for word the old Care Supreme question). Where should **type 2 diabetes on tablets** go? | "Any other disease", as on the old Care Supreme. Gestational diabetes, pre-diabetes and borderline diabetes go there too. Just typing "diabetes" still shows the diabetes question. | The diabetes question. |
| 6 | Care Freedom | The form has **no HIV question**. Where should HIV / AIDS go? | The Blood / Immunity question (HIV is a disease of the immune system). | "Any other disease". |
| 7 | All three Care plans | The medical placements in section 4 are my choices where the form doesn't settle it. | As listed in section 4. | Tell me any line you'd change. |

---

## 2. What changes in the tool

- **ReAssure 2.0 / 3.0:** ReAssure 3.0 has the same questions and the same specific-illness list as ReAssure 2.0, so it's **not** a new plan. The plan picker shows **"ReAssure 2.0 / 3.0"**, the same way "Optima Secure" is shown as "Optima Secure / Secure +". Its mappings, history and past searches stay as they are. One addition: **perforated eardrum** (3.0 list, item xi) is now recognised as a specific illness.
- **Care Ultimate, Care Heart, Care Freedom:** three new plans for Care Health Insurance, in Care Health's colour. Each has its questions, its question-by-question mapping and its specific-illness list.
- **A fix the new plans need:** the specific-illness lookup used to treat any plan name containing "care" as "Care Supreme". Without the fix, Care Heart would have shown Care Supreme's specific illnesses (for example, gout). Names of plans that have their own list are now kept as they are. Nothing changes for the existing plans.
- **New entries in the specific-illness catalogue**, for conditions on your Care Freedom, Care Heart and ReAssure 3.0 lists that the catalogue didn't know: heart attack, heart failure, cardiomyopathy, arrhythmia / heart block, all cancers, stroke, other cerebrovascular disorders, kidney failure / end-stage kidney disease, other kidney disorders, end-stage liver disease, fractures, total knee replacement, and perforated eardrum. Each one is switched on only for the plans whose list names it. Checked: none of them reaches any other plan.
- **Speed:** with three more saved lists, each lookup on the Specific Illness Check page (run on every keystroke) would have gone from about 35 ms to 131 ms. The lookup now remembers work that never changes between lookups, and takes about 4 ms. The results are identical: I compared the old and new versions on 1,825 terms for every existing plan, including Activ Yuva's saved list, and the only differences were the new ReAssure "perforated eardrum" item.

---

## 3. Each plan: questions and specific-illness list (please check against your sheet)

"Reminder" = an umbrella question: shown to the advisor as guidance, never answered by the tool. "Any other" = the catch-all question.

### 3.1 ReAssure 2.0 / 3.0 (Niva Bupa)

Questions (as the tool has them today; decision 1 is about switching to the sheet's wording):
1. (Any other) Other than common cold, flu, infections, minor injury or other minor ailments; has the Applicant ever been diagnosed with any disease and / or hospitalized for more than 5 days ... or taken any medication / had any symptoms for more than 14 days? ...
2. Adverse findings to any diagnostic tests ... Thyroid Profile, Lipid Profile, Treadmill test, Angiography, ... Biopsy and FNAC?
3. Diabetes or pre-diabetes or EVER had high blood sugar?
4. Hypertension or High Blood Pressure?
5. Genetic / hereditary disorders or HIV / AIDS?
6. Mental / psychiatric disorders?
(Sheet Q7, insurance history: decision 2. The smoking, alcohol and tobacco questions are left out, as on every plan.)

Specific-illness list: your 3.0 list (UIN NBHHLIP26047V012526) is **the same 11 groups** the tool already holds for 2.0, so there's nothing to choose between. Typed the way an advisor would, every item is recognised: pancreatitis; gallstones and kidney stones; cataract, glaucoma, retinal detachment; BPH, hydrocele, spermatocele; uterine prolapse, endometriosis, fibroids, PCOD, hysterectomy; piles, fissure, fistula, perianal abscess; hernia; osteoarthritis, joint replacement, osteoporosis, rheumatoid arthritis, gout, slipped disc, ACL tear; varicose veins; lipoma, cyst, polyp, nodule, lump; gastric / peptic ulcer, erosion, oesophageal varices; otitis media, mastoiditis, cholesteatoma, **perforated eardrum (new)**, tonsils / adenoids, nasal septum, sinusitis.

### 3.2 Care Ultimate (Care Health Insurance): 16 questions

Wording copied from the "Care Ultimate" tab.
- 1a Cancer / Tumor / Cyst / Polyp (Any Type of Growth in/on Body)
- 1b High Cholesterol / Hyperlipidemia or Cardiovascular / Heart Disease or undergone heart treatment
- 1c Hypertension / High Blood Pressure
- 1d Respiratory Disorder (Asthma / COPD / Bronchitis / Lung Disease, etc.)
- 1e Thyroid Disorders (Hypothyroidism / Hyperthyroidism)
- 1f Diabetes (High Blood Sugar)
- 1g Disease of the Brain / Neurological Disorder / Spinal Disease
- 1h Mental Illness (Psychiatric Disorder)
- 1i Pancreatitis or Liver Disease (Cirrhosis, Hepatitis, Fatty Liver, etc.)
- 1j Kidney / Urinary Tract / Reproductive Organ Disease
- 1k Blood Disorder (Anemia, Hemophilia, Thalassemia, Blood Clot, etc.)
- 1l Autoimmune Disorder (Rheumatoid Arthritis, Lupus, etc.)
- 1m Sexually Transmitted Disease (HIV / AIDS, Syphilis, Gonorrhea, etc.)
- 1n (Any other) Obesity / High BMI or Any Other Disease / Health Adversity / Injury not mentioned above
- 2 (Reminder) Adverse finding to any diagnostic test ..., hospitalized for more than 5 days ..., or surgery in the last 12 months?
- 3 (Reminder) Consulted a doctor four or more times during the last six months ...?

Left out (not illnesses, like on every plan): Q4 claims, Q5 declined proposals, Q6 other Care policies, Q7 politically exposed persons, Q8 differently abled, and the lifestyle questions.

Note: this is the same form that production's "Care Supreme" uses (your "Care Supreme - NEW" tab). The Care Ultimate tab shows only the short headings; its drop-down lists aren't visible to me. Where the short heading doesn't settle something, I followed the Care Supreme NEW tab (for example, ankylosing spondylitis and slip disc go under "Spinal Disease").

Specific-illness list: your 14 items, stored as 46 entries (one per condition): arthritis (non-infective), osteoarthritis, osteoporosis, gout, rheumatism, spinal disorders, joint replacement, arthroscopic knee surgery, ACL reconstruction, meniscal / ligament repair; benign ENT surgery, adenoidectomy, mastoidectomy, tonsillectomy, tympanoplasty, nasal septum deviation, sinusitis; BPH; cataract; D&C; fissure, fistula, piles, pilonidal sinus, gastric ulcer, duodenal ulcer; genito-urinary surgery (unless malignancy); hernia (all types), hydrocele; hysterectomy for menorrhagia / fibromyoma / prolapse (unless malignancy); internal tumours, skin tumours, cysts, nodules, polyps, breast lumps (unless malignant); kidney stone, ureteric stone, lithotripsy, gall bladder stone; myomectomy for fibroids; varicose veins, varicose ulcers; Parkinson's disease, Alzheimer's disease, dementia.

### 3.3 Care Heart (Care Health Insurance): 16 questions

Wording copied from the "Care Heart" tab, including its spacing. The name is "Care Heart" as on the sheet's tab ("Care Hard" in the request was a typo).
- 1.1 Cancer,Tumor,Polyp or Cyst
- 1.2 HIV/SLE/ Arthritis/ Scleroderma / Psoriasis/ bleeding or clotting disorders or any other diseases of Blood, Bone marrow/ Immunity or Skin
- 1.3 Asthma / Tuberculosis / COPD/ Pleural effusion / Bronchitis / Emphysema or any other disease of Lungs, Pleura and airway or Respiratory disease
- 1.4 Thyroid disease/ Cushing's disease/ Parathyroid Disease/ Addison's disease / Pituitary tumor/ disease or any other disorder of Endocrine system
- 1.5 Kidney stone/Renal Failure/ Dialysis/ Chronic Kidney Disease/ Prostate Disease or any other disease of Kidney, Urinary Tract or reproductive organs
- 1.6 Cirrhosis/Hepatitis/Wilson disease/Pancreatitis/Liver, Crohn disease/Ulcerative Colitis/Piles/Gall bladder,Stomach/Intestine/Digestive system disease
- 1.7 Stroke/Paralysis/TransientIschemicAttack/MultipleSclerosis/Epilepsy /Mental-Psychiatricillness/Parkinson/Alzeihmer/Depression /Dementia/NervousSystem
- 1.8 Motor Neuron Disease/ Muscular dystrophies/ Myasthenia Gravis or any other disease of Neuromuscular system muscles and/or nervous system
- 1.9 Are you or anyone of your family member 1st blood relationship suffering from any of the following conditions: Downs Syndrome/Turners Syndrome/Sickle Cell Anaemia/ Thalassemia Major/G6PD deficiency ?
- 1.10 Disease or disorder of eye, ear, nose or throat except any sight related problems corrected by prescription lenses
- 2 Does any person(s) to be insured have undergone any procedure or surgery for any cardiac ailment? (PTCA, CABG, septal defect surgery, RFA, other cardiac surgery)
- I (Reminder) Have you been advised for any other/repeat procedure or admission?
- II Diabetes Mellitus / High Blood Sugar / Diabetes on Insulin or medication
- III (Any other, decision 4) Has any of the Proposed to be Insured been hospitalized/recommended to take investigation/medication or ... surgery for any illness/injury other than for childbirth/minor injuries
- IV Have you ever been diagnosed for any cardiac ailment /disorder?
- V Hypertension / High Blood Pressure/ High Cholesterol

Specific-illness list: your 10 items, stored one per item: cataract; total knee replacement (stored as "Total replacement of the knee", see section 6); hernia (all types); hysterectomy; BPH; stones of the renal system; cerebrovascular disorders; cancer; renal complications and disorders; breakage of bones (fracture).

### 3.4 Care Freedom (Care Health Insurance): 13 questions

Wording copied from the "Care Freedom" tab, including its spacing.
- 1.1 Cancer
- 1.2 Any cardiovascular/Heart Disease,incl. but not limited to Coronary artery disease/Rheumatic heart disease/ Heart failure/Bypass Grafting/Angioplasty
- 1.3 Hypertension / High Blood Pressure
- 1.4 Any Respiratory disease/Disease of Lungs, Pleura and airway including but not limited to Asthma/Tuberculosis/Pleural effusion/Bronchitis/ Emphysema
- 1.5 Any disorders of the endocrine system including but not limited to Pituitary / Parathyroid / adrenal gland disorders
- 1.6 Diabetes Mellitus type 1 or Diabetes on insulin or Diabetes associated with blindness or chronic foot ulcer
- 1.7 Any Neuromuscular,muscles or nervous system, disorder or Psychiatric disorders incl. but not limited to Motor Neuron Disease, Muscular dystrophies
- 1.8 Chronic Pancreatitis or Chronic Liver disease including but not limited to Cirrhosis / Hepatitis B or C / Willson's disease
- 1.9 Any chronic Kidney Disease
- 1.10 Any disorders of Blood/Immunity incl. but not limited to bleeding or clotting disorders, Systemic Lupus Erythematosus, Rheumatoid Arthritis
- 2 (Any other) Any other disease / health adversity / condition / treatment not mentioned above?
- 3 (Reminder) Has any of the insured been hospitalized or has been under any prolonged treatment ... or undergone surgery ...?
- 4 (Reminder) Has any of the Insured consulted/taken treatment or recommended to take investigations/medication/surgery ...?

Left out, as on every plan: the lifestyle row (smoking / alcohol / tobacco).

Specific-illness list: your 24 items, stored as 54 entries: items I–XIII as on Care Ultimate (with "Ulcers of Gastrointestinal tract" for VI); pancreatitis; end-stage liver disease; procedures for retinal disorders; cerebrovascular accident; renal failure, end-stage renal disease; cardiomyopathies; myocardial infarction; heart failure; arrhythmia, heart blocks; cancer (all types); arthroscopic knee surgery, ACL reconstruction, meniscal and ligament repair. Everyday names are recognised too: heart attack, MI, atrial fibrillation, stroke, kidney failure, dialysis, breast cancer, leukaemia, and so on.

---

## 4. Medical placements I chose (decision 7: please check)

These are the cases where the form's wording doesn't settle it. Everything else follows the question's own words. The full condition-by-condition list for each plan is in its dry-run review (section 5).

**All three Care plans**
- Sleep apnoea → the lung / respiratory question (a breathing disorder).
- Sarcoidosis → the lung / respiratory question (as on Optima Secure).
- Heart defects present from birth (hole in the heart, tetralogy of Fallot, …) → the heart question.
- Lifestyle words (smoking, alcohol) → "Any other", with the tool's usual lifestyle note (the same on every plan).

**Care Ultimate**
- Thyroid nodule and goitre → Thyroid (1e). A tumour of a hormone gland (pituitary, adrenal, thyroid adenoma) → Cancer / Tumor / Cyst (1a), as on Activ Yuva.
- Cysts of one organ (ovarian, kidney, liver, skin) → 1a, which names "Cyst" (your Activ Yuva decision for organ cysts).
- Slip disc, sciatica, spondylosis, ankylosing spondylitis → Brain / Neurological / **Spinal** (1g), as Care Supreme NEW lists them.
- Blood clots (DVT, pulmonary embolism) → Blood Disorder (1k), which names "Blood Clot". Artery disease (peripheral artery disease, carotid narrowing) → Cardiovascular (1b). Varicose veins → "Any other".
- G6PD deficiency → Blood Disorder (1k). Other inherited conditions with no organ question (Down's syndrome, …) → "Any other".
- Alcohol / drug dependence → Mental Illness (1h).
- Digestive, eye, ear / nose / throat, bone / joint and skin conditions → "Any other" (the form has no question for them). Pancreatitis and liver disease → 1i.

**Care Heart**
- Any arthritis, including osteoarthritis and gout → 1.2, which names "Arthritis".
- HIV → 1.2 (named there). Other sexually transmitted infections → "Any other".
- Heart procedures (angioplasty / PTCA, stent, CABG / bypass, pacemaker, ICD, valve replacement, ablation / RFA, heart transplant) → Q2. Heart conditions → IV.
- Polymyositis, dermatomyositis, Guillain-Barré, CIDP, spinal muscular atrophy → Neuromuscular (1.8).
- Down's, Turner's, sickle cell anaemia, thalassaemia **major**, G6PD → 1.9. Thalassaemia minor / trait or unspecified → Blood (1.2), because 1.9 names "Thalassemia Major" only.
- Short sight, long sight, astigmatism → "Any other" (1.10 excludes sight problems corrected by glasses).

**Care Freedom**
- Only **chronic** liver, pancreas and kidney disease go to 1.8 / 1.9. Acute pancreatitis, acute kidney injury, kidney stones, urinary infections, jaundice and hepatitis A / E go to "Any other". "Pancreatitis" without "acute" goes to 1.8.
- Benign growths (lipoma, cyst, polyp, fibroid, nodule) → "Any other", because the question asks about **Cancer** only. This uses the tool's standard "benign growth" switch, the same setting the old Care Supreme had.
- Blood clots (DVT, pulmonary embolism) → Blood / Immunity (1.10, "clotting disorders"), matching how Care Health's own Care Ultimate form files "Blood Clot".
- Artery disease (peripheral artery disease, carotid narrowing) → Cardiovascular (1.2). Varicose veins → "Any other".
- No cholesterol, eye, ENT, digestive, skin or bone / joint question → all "Any other".

---

## 5. Checks done (staging, read only, 24 Nov 2026)

Run against the staging database (mapping version 86). Each plan's full review is saved in `dry_runs/` in this folder: questions, category map, every mapping with its reason, the rules, every library condition's resulting question, typed-word checks, specific illnesses.

| Check | Care Ultimate | Care Heart | Care Freedom | ReAssure |
|---|---|---|---|---|
| Typed words an advisor would use land on the expected question | 90 / 90 | 83 / 83 | 83 / 83 | (no routing change) |
| Existing 7 plans unaffected (lookups compared, results changed) | 16,359 / 0 | 16,380 / 0 | 16,359 / 0 | 1,240 / 0 moved (sheet wording) |
| Plan mapping that contradicts a plan rule | 0 | 0 | 0 | – |
| Listed illnesses recognised when typed as written | 46 / 46 | 10 / 10 | 54 / 54 | every 3.0 item |
| New catalogue entries reaching another plan | 0 | 0 | 0 | 0 |
| Plan-specific mappings to write | 198 | 188 | 151 | none |
| Plan-only rules (all validated) | 2 | 4 | 3 | none |

The alternative answers to decisions 1–6 were dry-run too: every one passes the same checks.

Code: type check 0 errors; full test suite passes, including 16 new tests for these plans. Each of the five problems found while building this (the "care" name rule, "heat stroke" read as a stroke, the kidney entry reaching Care Freedom, the knee entry reaching hip replacement, a Care Heart-only entry reaching Activ Yuva) was put back on purpose, and a test failed each time.

---

## 6. Known limitations and follow-ups (nothing here blocks the release)

1. **Hydrocele on Care Ultimate / Care Freedom also flags "rectocele"** on the Specific Illness Check page. Any saved list entry that names hydrocele links to the catalogue entry "Hydrocele / Rectocele". Activ Yuva's list behaves the same way today. Fixing it means changing how saved lists link to the catalogue for every plan, which would be a separate change.
2. **Care Heart's "Total Knee Replacement" is stored as "Total replacement of the knee".** Otherwise the Specific Illness Check page would also flag hip and shoulder replacement for Care Heart, for the same reason as item 1.
3. **Care Heart: hydrocele shows as a possible "hernia" specific illness.** Care Heart uses the existing hernia catalogue entry, which counts hydrocele as related. A narrower entry would have added an extra hernia row on Activ Yuva, which the checks refuse.
4. **Care Heart: typing "ASD closure" or "VSD surgery"** lands on IV (cardiac disorder) rather than Q2 (cardiac procedure), because the plan's mapping for "ASD" matches first. "Septal defect surgery", "angioplasty", "CABG" and the like go to Q2.
5. Pre-existing on every plan, not changed: typing "gall bladder stone" also matches "kidney / urinary stones" in the specific-illness catalogue (its "bladder stone" name).
6. **Aspire** has the same illness list as ReAssure, but perforated eardrum was added for ReAssure only (Aspire wasn't part of this request).
7. **Production "Care Supreme"** uses the same form as Care Ultimate but still has the gaps from the 23 Nov Care Supreme review (hidden diabetes setting, shortened Q10, no digestive mapping). Care Ultimate doesn't have them. Fixing Care Supreme (that review's proposals A–D) would bring the two in line.
8. Insurer name: "Care Health Insurance" for the three Care plans (your answer, 24 Nov). Staging's "Care Supreme V2" says "Care"; that plan wasn't changed.
