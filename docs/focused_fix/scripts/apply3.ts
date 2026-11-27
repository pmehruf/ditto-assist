/** Activ Fit Preferred only: typed stroke wording -> Q17 "Stroke"; TIA / mini-stroke stay on Q9 (not a stroke).
 *  npx tsx docs/focused_fix/scripts/apply3.ts [--commit]   (re-runnable: replaces custom.afp_stroke if present) */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { createRule, deleteRule } from "../../../src/server/mappingAdminOps.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
const COMMIT = process.argv.includes("--commit");
(async () => {
  const repos = createRepositories(getDb());
  const afp: any = await repos.planConfigs.get("Activ Fit Preferred");
  if (afp.questions[16].text.trim() !== "Stroke") throw new Error("Activ Fit Preferred Q17 is not 'Stroke'");
  const definition = {
    when: [{ t: "plan", is: "Activ Fit Preferred" }],
    clauses: [{
      when: [
        { t: "text", re: "\\b(strokes?|cva|cerebrovascular accident|brain (haemorrhage|hemorrhage|bleed)|cerebral (haemorrhage|hemorrhage|infarct(ion)?))\\b", flags: "i" },
        { t: "not", c: { t: "text", re: "\\b(mini|ministroke|heat|sun)[\\s-]*stroke\\b|\\btransient\\b|\\btia\\b", flags: "i" } },
      ],
      then: { a: "route", type: "P1", chain: [{ findQ: "^stroke$", flags: "i" }], msg: "👉 *{ped}* is a stroke, which this plan's Stroke question (Q17) covers. A TIA / mini-stroke is not routed here." },
    }],
  };
  console.log(COMMIT ? "COMMIT" : "DRY RUN", "-> custom.afp_stroke (plan_rule, position 38, Activ Fit Preferred only)");
  console.log("regex check:", definition.clauses[0].when[0].re);
  if (!COMMIT) return;
  if (await repos.routingRules.getByKey("custom.afp_stroke")) { const d = await deleteRule(repos, "custom.afp_stroke"); if (d.status !== 200) throw new Error(JSON.stringify(d.body)); }
  const res = await createRule(repos, { suffix: "afp_stroke", stage: "plan_rule", position: 38, planScope: "Activ Fit Preferred", description: "Activ Fit Preferred: stroke wording (stroke, CVA, brain haemorrhage...) goes to the Stroke question Q17; TIA and mini-stroke do not.", definition });
  if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  await bumpMappingVersionAfterApply(repos);
})().finally(() => closeDb());
