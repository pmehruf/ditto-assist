# Focused mapping corrections, alias removal and Activ Yuva — summary

Applied to **staging only** (mapping version 78 → 81). Production was not touched. A full before-image is in `backup/dump_before.json`; every write is also recorded in `mapping_history` (performed by `focused-fix-2026-11`).

## What was corrected
**Wrong category (3):** Narcolepsy and Myalgic encephalomyelitis psychiatric → neuro (both are nervous-system diseases); Chronic fatigue psychiatric → ambiguous_symptom (a symptom, same as "Fatigue"). Effect: they no longer go to the "mental illness" question on any plan.
**UK/US duplicate conditions (11):** the UK spelling is kept and takes the category of the US twin (previously uncategorised); the US twin is retired: Aplastic anaemia, Goitre, gynaecomastia, Haemochromatosis, Haemophilia, Iron deficiency anaemia, Phaeochromocytoma, Polycythaemia vera, Sickle cell anaemia, Thalassaemia, **Transient ischaemic attack** (now neuro).
**Misleading word (1):** "Cerebrovascular Accident" was routed to the catch-all on 5 plans because of the word "accident"; its own name now routes properly (Q17 / Q8 / Q1 / Q7 / Q13).
**Plan-specific question mappings (independent per plan):**
- *Activ Fit Preferred* — neurological conditions went to Q17 "Stroke" (51 conditions incl. epilepsy, Alzheimer's, migraine, TIA); now Q9 "Disease of the Brain / Spine / Nervous System / Epilepsy". Stroke conditions (Cerebrovascular Accident, Ischemic stroke, Hemorrhagic stroke) are pinned to Q17.
- *Aspire* — Q1 is a closed list of severe diseases but all 47 digestive, 22 respiratory and 23 kidney conditions went to it (hernia, gastritis, asthma, UTI…). Those categories now go to Q7; the named diseases stay on Q1 (Crohn's, ulcerative colitis, IBD, COPD, emphysema, chronic bronchitis, ILD, pulmonary fibrosis, respiratory failure, kidney/renal failure, CKD, ESRD, dialysis, AKI, kidney/renal transplant). Sleep apnea / obstructive sleep apnea pinned to Q7 (found by the check: it would otherwise have fallen to the mental-illness question).
- Care Supreme V2, Optima Secure, Reassure 2.0, Activ One Max: reviewed, nothing clearly wrong, unchanged. (Optima's genetic split Q1/Q10 is deliberate.)

## Aliases
Removed **181** non-canonical aliases (full list: `backup/removed_aliases.txt`; e.g. COPD, UTI-style abbreviations, plurals, typos, US spellings, "Stroke"/"CVA"). **Retained UK spelling variants:** "Coeliac disease", "Coeliac enteropathy". Kept untouched: each condition's own canonical-name entry, and the 41 lifestyle keyword entries (beer, cigarette, gutka…) which belong to no condition and route to Others. 30 conditions whose only working lookup key was a removed alias now have routing enabled on their own canonical name so they stay reachable.
Impact check on the 184 removed terms × 6 plans (1,104): 760 route exactly as before (shared rules still catch them), 344 changed, 290 of those now go to the AI step (52 terms, mostly abbreviations such as AML, CLL, LBBB, MVP, NSCLC, RCC, GAD; plurals "Kidney stones", "Varicose veins"; typos). COPD, UTI, GERD, CKD, IBS, HTN are **unaffected** (still routed by rules; TB only changes on Aspire, as intended). Restore any you want back with `scripts/restore_aliases.ts "AML" "CLL"`.
US-spelled typed text now resolves through rules/AI instead of the dictionary (e.g. "pheochromocytoma", "gynecomastia" → AI step; "hemophilia", "thalassemia", "anemia" still caught by rules).

## Activ Yuva
**Added on staging**: 51 questions, 174 plan-specific PED mappings, 11 Yuva-only plan rules, 76 specific illnesses, version 81. The earlier write guard was lifted (the owner decisions of 17 Nov are already in the script). Checks: 0 changed results on the 6 existing plans (8,214 lookups before vs after), 76/76 listed illnesses recognised, 0 collisions. Polycythaemia vera → catch-all H2.23, TIA → catch-all, as decided.
Code that must ship with it (already edited in the working tree, uncommitted): the "Activ Yuva" lines in `src/specificIllnessEngine.ts` and `src/utils/planInsurerColors.ts`.

## To repeat on production (not done)
1. `npx tsx docs/focused_fix/scripts/apply.ts` (dry run) → review → `--commit`; it stops with an error if a condition it expects is missing.
2. `npx tsx docs/focused_fix/scripts/apply2.ts`.
3. `npx tsx scripts/addActivYuvaPlan.ts --commit`, then deploy the two code files.

## Tests
Existing suite: 87 files / 1,121 tests passed (1 skipped), including the mapping equality/baseline/audit/post-R10 and specific-illness tests. Targeted regression: 1,430 terms × 6 plans routed before and after; every change was inspected (`backup/diff_changed.json`).

## Left unchanged (needs a decision, not guessed)
Acne in "general symptom" (moving it to skin would send it to the AI step on 3 plans); STIs (syphilis, gonorrhoea…) filed under `hiv` (right for plans that name STDs, no STI category exists); Splenomegaly under liver (target unclear); Insomnia routed to the mental-illness question by a deliberate alias override; "Normal pressure hydrocephalus" read as "not an ailment" because of the word "normal" (needs a shared-rule edit); the ~300 uncategorised conditions; "cerebral stroke"/"mini stroke" typed phrases on Activ Fit Preferred now go to Q9 (brain/nervous system) rather than Q17; the autocomplete directory (`ped_directory`) still lists US spellings.
