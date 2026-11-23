/** Read-only: recent staging searches containing a word, across all plans; plus the Activ Yuva questions. */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const rows: any[] = await repos.searchHistory.list({} as any);
  const since = Date.now() - 1000 * 60 * 60 * 6;
  for (const r of rows.filter((x) => /diab|sugar/i.test(x.pedInput) && +new Date(x.timestamp) > since).sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp)).slice(0, 30))
    console.log(new Date(r.timestamp).toISOString(), "|", r.planName, "|", r.pedInput, "|", r.matchType, "|", r.source, "|", String(r.matchedQuestion).slice(0, 50));
  const y: any = await repos.planConfigs.get("Activ Yuva");
  console.log("\nActiv Yuva questions:");
  y.questions.forEach((q: any, i: number) => console.log("Q" + (i + 1), "[" + q.tag + "]", q.text));
})().finally(() => closeDb());
