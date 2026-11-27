/** Read-only: what the Lookup search box suggests for a typed query, before the alias removal vs now (staging). */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { buildGroupedSuggestions } from "../../../src/constants/pedSynonymGroups.js";
dotenv.config();
(async () => {
  const before: any = JSON.parse(fs.readFileSync("docs/focused_fix/backup/dump_before.json", "utf8"));
  const termsBefore = before.aliases.filter((a: any) => a.isVisible).map((a: any) => a.aliasText);
  const repos = createRepositories(getDb());
  const termsNow = (await repos.pedAliases.listAll()).filter((a) => a.isVisible).map((a) => a.aliasText);
  console.log("visible suggestion terms: before", termsBefore.length, "now", termsNow.length);
  for (const q of process.argv.slice(2)) {
    const show = (t: string[]) => buildGroupedSuggestions(t, q, []).slice(0, 6).map((s: any) => s.item ?? s.label ?? JSON.stringify(s)).join("  |  ");
    console.log(`\nTyped "${q}"\n  BEFORE: ${show(termsBefore)}\n  NOW:    ${show(termsNow)}`);
  }
})().finally(() => closeDb());
