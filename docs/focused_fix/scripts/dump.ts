/** Read-only dump of staging ped_repository, ped_aliases, categories, plan configs for the focused fix. */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const peds = await repos.pedRepository.list();
  const aliases = await repos.pedAliases.listAll();
  const cats = await repos.categories.list();
  const plans = ((await repos.planConfigs.list()) as any[]).map((p) => ({ planName: p.planName, removed: p.removed, disabled: p.disabled, questions: p.questions, categoryMap: p.categoryMap, anyOther: p.anyOther }));
  const overrides = await repos.planOverrides.listDetailed();
  fs.writeFileSync(`docs/focused_fix/backup/dump_${process.argv[2] || "before"}.json`, JSON.stringify({ at: new Date().toISOString(), version: await repos.mappingState.getVersion(), peds, aliases, cats, plans, overrides }));
  console.log("peds", peds.length, "aliases", aliases.length, "cats", cats.length, "plans", plans.length, "overrides", overrides.length);
})().finally(() => closeDb());
