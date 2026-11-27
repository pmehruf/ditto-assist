/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Adds one of the November 2026 plans to Declaration Assist — the same steps and checks Activ Yuva went through
 * (scripts/addActivYuvaPlan.ts), shared in scripts/planOnboarding/runner.ts. The plans are defined in
 * scripts/planOnboarding/<plan>.ts; the owner's open decisions are in scripts/planOnboarding/ownerCalls.ts.
 *
 * USAGE
 *   npx tsx scripts/onboardPlan.ts <plan>              # dry run: prints the whole review (nothing is written)
 *   npx tsx scripts/onboardPlan.ts <plan> --no-rules   # dry run without the plan-only rules
 *   npx tsx scripts/onboardPlan.ts <plan> --commit     # writes it (refused until the owner's decisions are confirmed)
 *   <plan> = care-ultimate | care-heart | care-freedom
 *
 * Writes to whichever database DATABASE_URL points at — run once per environment (the host is printed first). From a
 * git worktree, use docs/four_plans/scripts/withStagingDb.cjs (staging only) or docs/focused_fix/release/withProdDb.cjs.
 */
import dotenv from "dotenv";
import { runAndClose } from "./planOnboarding/runner.js";
import { OWNER_CALLS_CONFIRMED, OWNER_CALLS_PREVIEW } from "./planOnboarding/ownerCalls.js";
import type { PlanDefinition } from "./planOnboarding/types.js";
import { careUltimate } from "./planOnboarding/careUltimate.js";
import { careHeart } from "./planOnboarding/careHeart.js";
import { careFreedom } from "./planOnboarding/careFreedom.js";

dotenv.config();

const PLANS: Record<string, PlanDefinition> = {
  "care-ultimate": careUltimate,
  "care-heart": careHeart,
  "care-freedom": careFreedom,
};

const id = process.argv[2];
const def = id ? PLANS[id] : undefined;
if (!def) {
  console.error(`Usage: npx tsx scripts/onboardPlan.ts <${Object.keys(PLANS).join(" | ")}> [--no-rules] [--commit]`);
  process.exit(2);
}
if (OWNER_CALLS_PREVIEW) console.log(`PREVIEW of other owner decisions: ${JSON.stringify(OWNER_CALLS_PREVIEW)} (dry run only)\n`);
void runAndClose(def, {
  commit: process.argv.includes("--commit"),
  noRules: process.argv.includes("--no-rules"),
  // A preview never counts as confirmed, so --commit is refused while one is active.
  ownerCallsConfirmed: OWNER_CALLS_CONFIRMED && !OWNER_CALLS_PREVIEW,
});
