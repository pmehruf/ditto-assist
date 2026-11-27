/** Read-only: the most recent staging searches for a plan (what the live staging app actually returned). */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const rows: any[] = await repos.searchHistory.list({} as any);
  const plan = process.argv[2] || "Activ Yuva";
  const mine = rows.filter((r) => r.planName === plan).sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp)).slice(0, 25);
  console.log("search_history rows:", rows.length, "| rows for", plan + ":", rows.filter((r) => r.planName === plan).length);
  for (const r of mine) console.log(new Date(r.timestamp).toISOString(), "|", r.pedInput, "|", r.matchType, "|", r.source, "|", String(r.matchedQuestion).slice(0, 60), "|", String(r.explanation).replace(/\s+/g, " ").slice(0, 160));
})().finally(() => closeDb());
