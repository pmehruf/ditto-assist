# Product Playbook daily update — reliability fix (23 Nov 2026)

Branch `claude/optimistic-rubin-4ed751`. **Not deployed.** Code only: no database change, so nothing to run on either database before deploying.

## What was wrong
1. **The daily update stalled.** It started in the background after the page had loaded. Cloud Run only gives the app computing time while it is answering a request, so the update paused until someone opened the page again (staging test, 23 Nov: stored copy #7, then paused about 2.5 minutes).
2. **A half-finished update could stay unpublished.** If the app was stopped after storing a new copy but before publishing it, later updates saw "nothing has changed in the sheet" and skipped it, until the sheet changed.
3. **"Last synced" stayed old.** It showed when the live copy was taken from the sheet. When the sheet doesn't change, no new copy is made, so the date never moved on, even though the daily check ran. After a day, the "This copy is more than a day old" warning appeared although the copy was current.

## What changed
1. Opening the Product Playbook now sends one extra request in the background, and the update runs **inside** that request, which stays open until the update is done. The page doesn't wait for it, and it can't make the page fail. The rules are the same as before: at most once every 20 hours, wait 1 hour after a failed try, one update at a time, nothing until the sheet is connected and set up.
2. If the latest stored copy was never published, the next update runs the remaining checks on it (and publishes it if it passes) instead of skipping it. Copies that were held back, or that an admin rolled back from, are handled exactly as before.
3. "Last synced" now shows the time of the last successful check, if that check found the live copy up to date. The "more than a day old" warning uses the same time. If the sheet has changed since and the newer copy was held back, the page still shows the live copy's own time, as before.

## How to check it on staging (after a staging deploy of this branch)
1. Run `npx tsx docs/focused_fix/scripts/syncStates.ts` (it only reads, and prints the host first). In the `playbook sync` line, note `lastSuccessAt`. The update only runs once that is **20 hours old**.
2. Once it is, open the Product Playbook on staging **once**, then run the script again (a few seconds later is enough; no second page load and no 2–3 minute wait).
3. Pass:
   - `playbook sync` shows `lastTrigger: 'auto'`, a new `lastSuccessAt`, and `lastError: null` (or a "Latest snapshot rejected …" reason, which means the sheet needs an admin in Playbook Sync, as with "Update now").
   - `published playbook snapshot` is the same number as `lastSnapshotId` (when nothing was held back).
   - `Product Playbook page shows:` has `lastSynced` equal to that new `lastSuccessAt`, and `outOfDateWarning: false`. Reloading the page shows "Last synced on" with that time, even if the sheet hasn't changed.
4. If `lastSuccessAt` is less than 20 hours old, nothing happens. That is correct.

Fix 2 can't easily be triggered on purpose (the app would have to be stopped mid-update). The automated tests cover it.

Tests: `npm run typecheck` 0 errors; `npm test` 88 files, 1,148 tests passed (15 new; 1 skipped, as before). With the old code put back, 6 of the new tests fail, at least one for each problem above. The two build steps of `npm run build` (vite, esbuild) succeed.
