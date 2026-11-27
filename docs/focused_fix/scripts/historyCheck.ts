/** Read-only (step 7C): the newest Mapping Control history rows, grouped by who performed them — the History tab shows
 *  these rows. Expect "focused-fix-2026-11", "focused-fix-restore" and the Activ Yuva script after a release.
 *  node docs/focused_fix/release/withProdDb.cjs docs/focused_fix/scripts/historyCheck.ts */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  console.log("host:", new URL(process.env.DATABASE_URL || "").host, "| mapping version:", await repos.mappingState.getVersion());
  const rows: any[] = await repos.mappingHistory.list(2000);
  const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
  const recent = rows.filter((r) => new Date(r.createdAt ?? r.performedAt ?? 0) >= since);
  const by: Record<string, { n: number; types: Set<string>; first: string; last: string }> = {};
  for (const r of recent) {
    const k = String(r.performedBy ?? "?");
    const t = new Date(r.createdAt ?? r.performedAt).toISOString();
    const g = (by[k] ??= { n: 0, types: new Set(), first: t, last: t });
    g.n++; g.types.add(`${r.entityType}:${r.action}`); if (t < g.first) g.first = t; if (t > g.last) g.last = t;
  }
  console.log(`history rows in the last 6 hours: ${recent.length} (of the newest ${rows.length} read)`);
  for (const [k, g] of Object.entries(by)) console.log(`  ${k.padEnd(34)} ${String(g.n).padStart(5)} rows  ${g.first.slice(11, 19)}–${g.last.slice(11, 19)} UTC  ${[...g.types].join(", ")}`);
})().catch((e) => { console.error("FAILED:", e.message ?? e); process.exitCode = 1; }).finally(() => closeDb());
