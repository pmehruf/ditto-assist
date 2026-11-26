# Four plans (ReAssure 2.0 / 3.0, Care Ultimate, Care Heart, Care Freedom): release steps

**Nothing below has been run. No step starts without the owner's go-ahead for that step.** Order: decisions → staging (backup, code, data, checks) → production (backup, code, data, checks). Same pattern as the 23 Nov Activ Yuva release (`docs/focused_fix/PRODUCTION_RUNBOOK.md`).

## What is released
| Part | Content |
|---|---|
| Code | `src/specificIllnessEngine.ts` (13 new catalogue entries, each for the plans that list it; the Care plans' schedules; plan-name fix; lookup caches, results unchanged), `src/utils/planDisplayLabel.ts` ("ReAssure 2.0 / 3.0"), `src/utils/planInsurerColors.ts` (3 Care plans), `src/__tests__/novemberPlans.test.ts` + `fixtures/activYuvaSpecificIllnesses.json` + baseline snapshot (13 new catalogue rows, no existing row changed). Safe before the data: it changes nothing for the existing plans except the ReAssure label and ReAssure's new "perforated eardrum" item (old vs new engine compared on 1,825 terms for every existing plan). |
| Data | `scripts/onboardPlan.ts care-ultimate`, `... care-heart`, `... care-freedom` (each: plan row, plan-specific mappings, plan-only rules, Care Freedom's benign-growth restriction, mapping-version bump, one History row per mapping). `scripts/updateReassurePlan.ts` only if decision 1 or 2 changes data (with the defaults it has nothing to write). |
| Also shipped by a build from `main` | **`be551ee`** "Show only unexported rows as queued in Product Assist log export" (`server.ts` + `productAssistLogsRepository.ts`, 9 lines). It has been on `main` since 23 Nov (`main` = the live code + `be551ee`) but is not yet on staging or production, so this release deploys it too. |
| Not released | The Product Playbook fix on branch `claude/optimistic-rubin-4ed751` (not merged into `main`; the owner hasn't decided whether it ships with this release). If it is merged into `main` first, a build from `main` includes it. |

## Step 0 — decisions (owner)
1. ✓ Done 24 Nov 2026: the owner answered "follow the used now methods" (every default; placements as listed; insurer "Care Health Insurance").
2. ✓ Done 24 Nov 2026: set in `scripts/planOnboarding/ownerCalls.ts` with `OWNER_CALLS_CONFIRMED = true`; the four staging dry runs re-run (read only, all gates hold, `dry_runs/`); `npm run typecheck` 0 errors and `npm test` passed; committed on this branch, not pushed.
3. **Waiting:** the owner's go-ahead to merge the branch into `main` (as on 23 Nov, step 7F: `main` stays equal to the live code + what is about to ship).

## Step 1 — staging
1. **Backup:** Neon console → staging project/branch → Branches → New branch from it, data up to now, name `pre-four-plans-staging-YYYYMMDD-HHMM`.
2. **Code:** build a clean release copy of the merged commit (`git worktree add --detach ../ditto-deploy-4p <commit>`, then `npm ci`, `npm run build`, `npm test`), and from that folder: `gcloud run deploy ditto-assist-staging --source . --region asia-south1 --allow-unauthenticated --env-vars-file "../Ditto Assist WebApp/.env.staging.yaml"` (the env file is read from the project folder so no secrets are uploaded).
3. **Data**, from the project folder (its `.env` is staging), each script dry run first, then `--commit`:

| # | Command | Stop unless |
|---|---|---|
| a | `npx tsx scripts/onboardPlan.ts care-ultimate` → `... --commit` | rules `valid`; `Collision check` **0**; `changed results: 0`; typed words all `as expected`; `Listed entries recognised ... 46/46`; `reaching other plans ... 0`; `beyond its catalog schedule: 1` (Hydrocele / Rectocele, known); the "Not in this database" line may list `Goiter` only |
| b | `npx tsx scripts/onboardPlan.ts care-heart` → `... --commit` | the same gates; `10/10`; `beyond its catalog schedule: 0` |
| c | `npx tsx scripts/onboardPlan.ts care-freedom` → `... --commit` | the same gates; `54/54`; `Plan-Specific Restrictions: 1` (benign_growth block_category); `beyond its catalog schedule: 1` (Hydrocele / Rectocele, known) |
| d | `npx tsx scripts/updateReassurePlan.ts` → (`--commit` only if it says something changes) | `Routing check: N/N` (nothing moved); `Every typed item is recognised` |
| e | `npx tsx docs/four_plans/scripts/planCheck.ts "Care Ultimate" "Care Heart" "Care Freedom" "Reassure 2.0"` (read-only) | each plan present with the counts the dry runs printed; mapping version bumped once per committed script |

4. **Check in the app (staging, 10 minutes):** the plan picker shows "ReAssure 2.0 / 3.0" and the three Care plans in Care Health's colour; one lookup per question on each new plan (the typed-word lists in the dry runs); Care Freedom "type 2 diabetes" → as decided; Specific Illness Check: "heart attack" → Care Freedom, "hip replacement" → not Care Heart, "perforated eardrum" → ReAssure; Mapping Control → History lists the `onboardPlan script (...)` entries.

## Step 2 — production (only after staging passes and the owner's go-ahead)
1. **Fresh backup and verification** exactly as runbook step 2.2: Neon → project "Ditto Assist" → Branches → New branch from `production`, data up to now, name `pre-four-plans-YYYYMMDD-HHMM`; run `docs/focused_fix/release/fingerprint.sql` on `production` and on the new branch: the `== ALL TABLES ==` lines must match. Write down the branch name and time. Freeze Mapping Control / Plan Management edits until sign-off.
2. **Code:** note the live revision (expected `ditto-assist-00136-9bz` or later), then from the release copy: `gcloud run deploy ditto-assist --source . --region asia-south1 --allow-unauthenticated --env-vars-file "../Ditto Assist WebApp/.env.production.yaml"`. Check: new revision healthy, one lookup per existing plan unchanged, ReAssure label shows.
3. **Data:** the same scripts and gates as step 1.3, each through `node docs/focused_fix/release/withProdDb.cjs <script> [args]` from the project folder (refuses anything but the production database, never prints the connection string). Production has 22 conditions staging lacks, so mapping counts may differ slightly from staging; every gate must still hold. On 23 Nov a production-only condition caused one collision for Activ Yuva — a non-zero collision count means stop and ask the owner.
4. **Checks:** as step 1.4 on production, plus `planCheck.ts` through `withProdDb.cjs`.

## Rollback
| What | How |
|---|---|
| One plan | Plan Management → disable the plan (reversible), or restore the backup branch |
| All data | Neon → `production` → Backup & Restore → from the backup branch (discards everything written after the backup's time — hence the freeze) |
| Code | Cloud Run → `ditto-assist` → send 100 % to the previous revision |
