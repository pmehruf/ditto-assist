/** Follow-up found by the after-run diff: sleep apnea on Aspire fell from Q1 to the mental-illness question Q12 because its category chain used
 *  Aspire's respiratory mapping; pin both sleep-apnea conditions to Aspire's catch-all (Q7), the pre-existing outcome class (not psychiatric). */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { bumpMappingVersionAfterApply } from "../../../scripts/_mappingVersion.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const peds = (await repos.pedRepository.list()).filter((p) => p.mergedIntoId == null);
  const asp: any = await repos.planConfigs.get("Aspire");
  for (const n of ["Sleep apnea", "Obstructive sleep apnea"]) {
    const p = peds.find((x) => x.canonicalName === n)!;
    await repos.planOverrides.upsert({ planName: "Aspire", pedId: p.id, categoryKey: null, targetQuestion: asp.anyOther, reason: "Sleep apnea is neither a listed Q1 disease nor a psychiatric disorder: Aspire catch-all", addedBy: "focused-fix-2026-11" } as any);
    await repos.mappingHistory.record({ pedId: p.id, entityType: "plan_override", action: "created", previousValue: null as any, newValue: { plan: "Aspire", question: "Q7" } as any, reason: "Focused fix follow-up", performedBy: "focused-fix-2026-11" });
    console.log("pinned", n);
  }
  await bumpMappingVersionAfterApply(repos);
})().finally(() => closeDb());
