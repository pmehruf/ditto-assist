import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../../src/mapping/routingEngine.js";
import { dbRowToPlanConfig, toPlanPedOverrides } from "../../../src/server/planConfigUtils.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const r = await repos.routingRules.getByKey("custom.afp_stroke");
  console.log(JSON.stringify(r).slice(0, 900));
  const snap = await getMappingSnapshot(repos);
  console.log("in snapshot:", snap.steps.some((s: any) => s.ruleKey === "custom.afp_stroke"), "stages around:", snap.steps.filter((s: any) => s.stage === "plan_rule").map((s: any) => s.ruleKey + "@" + s.position).join(", "));
  const row: any = await repos.planConfigs.get("Activ Fit Preferred");
  const cfg: any = dbRowToPlanConfig(row); cfg.pedOverrides = toPlanPedOverrides(await repos.planOverrides.listDetailed("Activ Fit Preferred"));
  const { result, trace } = runDeterministicPipeline("cerebral stroke", "Activ Fit Preferred", cfg, snap);
  console.log(JSON.stringify(trace).slice(0, 800), result && result.matched_question);
})().finally(() => closeDb());
