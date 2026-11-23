/** Read-only: how often did advisors type each removed alias term (staging search_history + ai_memory)? */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { normalizeDictionaryKey } from "../../../src/mapping/helpers.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const dropped: string[] = JSON.parse(fs.readFileSync("docs/focused_fix/backup/dropped_terms.json", "utf8"));
  const hist: any[] = await repos.searchHistory.list({} as any);
  const mem: any[] = await repos.aiMemory.list();
  const hk = new Map<string, number>(), mk = new Map<string, number>();
  for (const h of hist) { const k = normalizeDictionaryKey(h.pedInput); hk.set(k, (hk.get(k) ?? 0) + 1); }
  for (const m of mem) { const k = normalizeDictionaryKey(m.pedInput ?? m.ped_input ?? m.normalizedInput ?? ""); if (k) mk.set(k, (mk.get(k) ?? 0) + 1); }
  console.log("search_history rows", hist.length, "distinct inputs", hk.size, "| ai_memory rows", mem.length, "keys sample", Object.keys(mem[0] ?? {}).join(","));
  const rows = dropped.map((t) => ({ term: t, searches: hk.get(normalizeDictionaryKey(t)) ?? 0, ai_memory: mk.get(normalizeDictionaryKey(t)) ?? 0 })).sort((a, b) => b.searches - a.searches);
  fs.writeFileSync("docs/focused_fix/backup/dropped_usage.json", JSON.stringify(rows));
  for (const r of rows.filter((x) => x.searches || x.ai_memory)) console.log(r.term.padEnd(30), "searches", r.searches, "ai_memory", r.ai_memory);
  console.log("dropped terms never typed in history:", rows.filter((x) => !x.searches && !x.ai_memory).length, "of", rows.length);
})().finally(() => closeDb());
