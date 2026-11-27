/** Read-only: shows the announcement and Product Playbook sync records (last attempt / success / trigger / error)
 *  and the latest Playbook snapshots, to see whether background ("auto") syncs complete on Cloud Run.
 *  npx tsx docs/focused_fix/scripts/syncStates.ts      (uses DATABASE_URL; prints the host first) */
import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
import { readMeta } from "../../../src/server/playbookMirror/adminService.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  console.log("host:", new URL(process.env.DATABASE_URL || "").host);
  const a: any = await repos.announcements.getSyncState();
  console.log("announcements sync:", a ? { lastAttemptAt: a.lastAttemptAt, lastSuccessAt: a.lastSuccessAt, lastTrigger: a.lastTrigger, lastError: a.lastError } : "none");
  const p: any = await repos.playbookMirrorSnapshots.getSyncState("Health");
  console.log("playbook sync:", p ? { lastAttemptAt: p.lastAttemptAt, lastSuccessAt: p.lastSuccessAt, lastTrigger: p.lastTrigger, lastError: p.lastError, lastSnapshotId: p.lastSnapshotId } : "none");
  console.log("playbook connected:", Boolean(await repos.playbookMirrorConnection.get("Health")));
  const accepted: any = await repos.playbookMirrorStructure.accepted("Health");
  console.log("playbook layout accepted, plans:", accepted?.plans?.length ?? 0);
  const latest: any = await repos.playbookMirrorSnapshots.latest("Health");
  console.log("latest playbook snapshot:", latest ? { id: latest.id, trigger: latest.trigger, status: latest.status, createdAt: latest.createdAt ?? latest.fetchedAt } : "none");
  console.log("published playbook snapshot:", (await repos.playbookMirrorSnapshots.publishedSnapshotId("Health")) ?? "none");
  const meta: any = await readMeta(getDb());
  console.log("Product Playbook page shows:", meta.published ? { lastSynced: meta.lastSyncedAt, copyReadFromSheetAt: meta.playbookAsOf, outOfDateWarning: meta.stale } : "nothing published yet");
})().catch((e) => { console.error("FAILED:", e.message ?? e); process.exitCode = 1; }).finally(() => closeDb());
