import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const p: any = await repos.planConfigs.get("Activ Yuva");
  const qs: any[] = p.questions;
  const tags = qs.reduce((m: any, q) => ((m[q.tag] = (m[q.tag] ?? 0) + 1), m), {});
  const ov = await repos.planOverrides.listDetailed("Activ Yuva");
  const rules = (await repos.routingRules.listAll()).filter((r: any) => r.planScope === "Activ Yuva");
  console.log("plan:", p.planName, "| insurer:", p.insurerName, "| removed:", p.removed, "| disabled:", p.disabled);
  console.log("questions:", qs.length, JSON.stringify(tags), "| anyOther is Q" + (qs.findIndex((q) => q.text.trim() === String(p.anyOther).trim()) + 1) + ": " + String(p.anyOther).slice(0, 40));
  console.log("categoryMap entries:", Object.keys(p.categoryMap).length, "| specificIllnesses:", (p.specificIllnesses ?? []).length, "| umbrella:", p.hasUmbrella, (p.umbrellaQuestions ?? []).length);
  console.log("plan overrides:", ov.length, "| plan rules:", rules.length, rules.map((r: any) => r.ruleKey + "@" + r.position + (r.enabled ? "" : "(off)")).join(", "));
  console.log("mapping version:", await repos.mappingState.getVersion());
})().finally(() => closeDb());
