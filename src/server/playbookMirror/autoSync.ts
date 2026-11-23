/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PRODUCT PLAYBOOK — daily automatic update.
 *
 * Cloud Run can stop the app when nobody is using it, so a timer inside the app isn't
 * reliable. Instead, whenever someone opens the Product Playbook and the last check is
 * old enough, an update starts in the background (the same path as "Update now", with
 * the same checks: a changed sheet layout is still held back for an admin to accept).
 * The person opening the page never waits for it and never sees it fail.
 */

import type { AnyDb } from "../db/client.js";
import { createRepositories } from "../db/repositories/index.js";
import { syncPlaybookMirror } from "./sync.js";
import { publishSnapshot } from "./publishService.js";
import { createVerifiedMirrorTextClient } from "./client.js";

/** Run at most about once a day (matches the 24-hour "out of date" alert). */
export const AUTO_UPDATE_EVERY_MS = 20 * 60 * 60 * 1000;
/** After a failed attempt (e.g. Google unreachable), wait this long before trying again. */
export const AUTO_RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;

export interface SyncStateLike {
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
}

/**
 * True when the automatic update should run now.
 * `state` is the Playbook's sync record (undefined before the first ever update).
 *
 * The sync (sync.ts) stamps `lastAttemptAt` when it starts and `lastSuccessAt` when it finishes — even when the new
 * copy is rejected or held back for an admin, so a rejected sheet is not re-fetched every hour. A crash stores only
 * `lastError`. Hence an attempt with no success after it is either still running (perhaps on another copy of the app)
 * or has failed; either way, wait AUTO_RETRY_AFTER_FAILURE_MS from its start before trying again. `lastError` alone
 * can't tell these apart (it also holds the reason a finished copy was rejected), so it is not used here.
 */
export function isPlaybookAutoUpdateDue(state: SyncStateLike | undefined, now: Date): boolean {
  const attempt = state?.lastAttemptAt?.getTime();
  const success = state?.lastSuccessAt?.getTime();
  // Timestamps from the future (clock differences) count as "just now", so they never cause a run.
  if (attempt !== undefined && (success === undefined || success < attempt) && now.getTime() - attempt < AUTO_RETRY_AFTER_FAILURE_MS) return false;
  if (success === undefined) return true;
  return now.getTime() - success >= AUTO_UPDATE_EVERY_MS;
}

let running = false;

/** Starts the automatic update if it's due. Never throws. */
export async function maybeAutoUpdatePlaybook(db: AnyDb, now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const repos = createRepositories(db);
    // Nothing to do until the Google Sheet is connected and set up once from Playbook Sync.
    if (!(await repos.playbookMirrorConnection.get("Health"))) return;
    if ((await repos.playbookMirrorStructure.accepted("Health")).plans.length === 0) return;
    if (!isPlaybookAutoUpdateDue(await repos.playbookMirrorSnapshots.getSyncState("Health"), now)) return;
    await syncPlaybookMirror({
      snapshots: repos.playbookMirrorSnapshots,
      structure: repos.playbookMirrorStructure,
      publish: (id) => publishSnapshot(db, id, "auto (verified; daily automatic update)"),
      trigger: "auto",
      getClient: () => createVerifiedMirrorTextClient(repos.playbookMirrorConnection),
    });
  } catch (err) {
    console.error("Automatic Playbook update failed (non-fatal):", err);
  } finally {
    running = false;
  }
}
