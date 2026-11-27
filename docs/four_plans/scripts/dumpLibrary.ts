/**
 * READ-ONLY. Prints the PED Library grouped by category (canonical name + aliases), for designing plan mappings.
 *   node docs/four_plans/scripts/withStagingDb.cjs docs/four_plans/scripts/dumpLibrary.ts
 */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();

(async () => {
  console.log(`Database: ${new URL(process.env.DATABASE_URL || "").host} (read-only)`);
  const repos = createRepositories(getDb());
  const peds = (await repos.pedRepository.list()).filter((p: any) => p.mergedIntoId == null);
  const aliases = await repos.pedAliases.listAll();
  const byPed = new Map<number, string[]>();
  for (const a of aliases as any[]) byPed.set(a.pedId, [...(byPed.get(a.pedId) ?? []), a.aliasText]);
  const byCat = new Map<string, any[]>();
  for (const p of peds as any[]) byCat.set(p.categoryKey ?? "-", [...(byCat.get(p.categoryKey ?? "-") ?? []), p]);
  for (const [cat, list] of [...byCat.entries()].sort()) {
    console.log(`\n## ${cat} (${list.length})`);
    for (const p of list.sort((a, b) => a.canonicalName.localeCompare(b.canonicalName))) {
      const al = (byPed.get(p.id) ?? []).filter((t) => t.toLowerCase() !== p.canonicalName.toLowerCase());
      console.log(`  ${p.canonicalName}${al.length ? `  [${al.slice(0, 8).join(" | ")}${al.length > 8 ? " ..." : ""}]` : ""}`);
    }
  }
})().finally(() => closeDb());
