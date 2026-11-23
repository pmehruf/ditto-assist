/** Read-only: for every visible alias removed on staging, what is the FIRST search-box suggestion when an advisor types it,
 *  before vs now, and is it still the same condition? Writes docs/focused_fix/backup/suggestion_impact.json */
import dotenv from "dotenv";
import fs from "node:fs";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { buildGroupedSuggestions } from "../../../src/constants/pedSynonymGroups.js";
dotenv.config();
(async () => {
  const before: any = JSON.parse(fs.readFileSync("docs/focused_fix/backup/dump_before.json", "utf8"));
  const usage: any[] = JSON.parse(fs.readFileSync("docs/focused_fix/backup/dropped_usage.json", "utf8"));
  const uses = new Map(usage.map((u) => [u.term, u.searches]));
  const peds = new Map(before.peds.map((p: any) => [p.id, p]));
  const repos = createRepositories(getDb());
  const nowAl = await repos.pedAliases.listAll();
  const pedOfTerm = new Map<string, number>();
  for (const a of before.aliases) pedOfTerm.set(a.aliasText.toLowerCase(), a.pedId);
  for (const a of nowAl) pedOfTerm.set(a.aliasText.toLowerCase(), a.pedId);
  const termsBefore = before.aliases.filter((a: any) => a.isVisible).map((a: any) => a.aliasText);
  const termsNow = nowAl.filter((a) => a.isVisible).map((a) => a.aliasText);
  const nowKeys = new Set(nowAl.map((a) => a.normalizedAlias));
  const removedVisible = before.aliases.filter((a: any) => a.isVisible && peds.get(a.pedId) && !nowKeys.has(a.normalizedAlias));
  const top = (terms: string[], q: string) => { const s: any = buildGroupedSuggestions(terms, q, [])[0]; return s ? (s.insertValue as string) : ""; };
  const rows = removedVisible.map((a: any) => {
    const q = a.aliasText.toLowerCase(), b = top(termsBefore, q), n = top(termsNow, q);
    const pb = pedOfTerm.get(b.toLowerCase()), pn = pedOfTerm.get(n.toLowerCase());
    const target: any = peds.get(a.pedId);
    const verdict = !n ? "NO SUGGESTION (typed text is looked up as written)" : pn === a.pedId ? "same condition first" : (pn && (peds.get(pn) as any)?.mergedIntoId === a.pedId) ? "same condition first" : "DIFFERENT CONDITION FIRST";
    return { typed: a.aliasText, condition: target.canonicalName, searches: uses.get(a.aliasText) ?? 0, first_before: b, first_now: n, now_condition: pn ? (peds.get(pn) as any)?.canonicalName ?? n : n, verdict };
  });
  fs.writeFileSync("docs/focused_fix/backup/suggestion_impact.json", JSON.stringify(rows, null, 1));
  const t: Record<string, number> = {}; rows.forEach((r: any) => (t[r.verdict] = (t[r.verdict] ?? 0) + 1));
  console.log("visible aliases removed:", rows.length, JSON.stringify(t));
  console.log("\nDIFFERENT CONDITION now suggested first (sorted by how often advisors typed it):");
  for (const r of rows.filter((x: any) => x.verdict.startsWith("DIFFERENT")).sort((x: any, y: any) => y.searches - x.searches)) console.log(`  "${r.typed}" (= ${r.condition}; typed ${r.searches}x) -> first suggestion now "${r.first_now}"`);
})().finally(() => closeDb());
