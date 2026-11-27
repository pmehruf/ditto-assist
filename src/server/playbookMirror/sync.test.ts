/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash } from "crypto";
import { gunzipSync } from "zlib";
/* eslint-disable @typescript-eslint/no-explicit-any -- tests edit untyped synthetic Google JSON */
import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../db/testUtils.js";
import { PlaybookMirrorSnapshotsRepository } from "../db/repositories/playbookMirrorSnapshotsRepository.js";
import { PlaybookMirrorStructureRepository } from "../db/repositories/playbookMirrorStructureRepository.js";
import { syncPlaybookMirror, RAW_ENVELOPE_FORMAT, type MirrorSyncDeps, type MirrorTextClient } from "./sync.js";
import { proposeFromSnapshot } from "./structureService.js";
import { publishSnapshot, rollBackTo } from "./publishService.js";
import { SYNTHETIC_TABS, syntheticGrid, syntheticScan } from "./__fixtures__/syntheticSheet.js";

function fakeClient(grid: unknown, scan: unknown): MirrorTextClient & { urls: string[] } {
  const urls: string[] = [];
  return {
    email: "reader@joinditto.in",
    urls,
    async requestText(url: string) {
      urls.push(url);
      void scan; // the whole-tab scan no longer exists (fixed configured ranges only)
      return JSON.stringify(grid);
    },
  };
}

describe("syncPlaybookMirror (synthetic data, local database)", () => {
  let db: TestDb;
  let snapshots: PlaybookMirrorSnapshotsRepository;

  beforeEach(async () => {
    db = await createTestDb();
    snapshots = new PlaybookMirrorSnapshotsRepository(db);
  });

  it("stores the raw response exactly, with a matching fingerprint, plus exact cells", async () => {
    const client = fakeClient(syntheticGrid(), syntheticScan());
    const result = await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "test", getClient: async () => client });
    expect(result).toMatchObject({ ok: true, status: "fetched" });
    // ONE request, for exactly the configured ranges.
    expect(client.urls).toHaveLength(1);
    expect(client.urls[0].startsWith("https://sheets.googleapis.com/v4/spreadsheets/")).toBe(true);
    const requested = new URL(client.urls[0]).searchParams.getAll("ranges");
    expect(requested).toEqual(["'Ditto''s Recommended Policies'!A1:E10", "'Recommendation specifics'!A1:G10"]);

    const rows = await db.execute(sql`select raw_response_gzip, raw_sha256, raw_response_bytes, status, fetched_via from playbook_snapshots`);
    const row = rows.rows[0] as { raw_response_gzip: Uint8Array; raw_sha256: string; raw_response_bytes: number; status: string; fetched_via: string };
    const envelope = gunzipSync(Buffer.from(row.raw_response_gzip)).toString("utf8");
    expect(createHash("sha256").update(envelope, "utf8").digest("hex")).toBe(row.raw_sha256);
    expect(Buffer.byteLength(envelope, "utf8")).toBe(row.raw_response_bytes);
    const parsed = JSON.parse(envelope);
    expect(parsed.format).toBe(RAW_ENVELOPE_FORMAT);
    expect(parsed.grid).toBe(JSON.stringify(syntheticGrid()));
    expect(parsed.scan).toBeUndefined();
    expect(parsed.ranges).toEqual(requested);
    expect(row.fetched_via).toBe("reader@joinditto.in");

    const cells = await snapshots.cells(result.snapshotId!);
    const d1 = cells.find((c) => c.a1 === "D1" && c.sheetGid === 0)!;
    expect(d1.rawText).toBe(" Plan Alpha\r(Status note)");
    const tabs = await snapshots.tabs(result.snapshotId!);
    expect(tabs.map((t) => [t.title, t.hiddenCols, t.hiddenRows])).toEqual(
      expect.arrayContaining([["Ditto's Recommended Policies", [1], [4]], ["Recommendation specifics", [], [2]]])
    );
    expect(result.counts).toMatchObject({ tabs: 2, notes: 1, merges: 2, runLinks: 1 });

    const state = await snapshots.getSyncState();
    expect(state).toMatchObject({ lastTrigger: "test", lastError: null, lastSnapshotId: result.snapshotId });
  });

  it("creates no new snapshot when the sheet hasn't changed", async () => {
    const first = await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "t1", getClient: async () => fakeClient(syntheticGrid(), syntheticScan()) });
    const second = await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "t2", getClient: async () => fakeClient(syntheticGrid(), syntheticScan()) });
    expect(second).toMatchObject({ ok: true, skipped: true, snapshotId: first.snapshotId });
    expect(await snapshots.list()).toHaveLength(1);
  });

  it("stores but rejects a snapshot whose data doesn't start at the configured range, and warns", async () => {
    const tabs = [{ ...SYNTHETIC_TABS[0], range: "B1:E10" }, SYNTHETIC_TABS[1]];
    const result = await syncPlaybookMirror({ tabs, snapshots, trigger: "t", getClient: async () => fakeClient(syntheticGrid(), syntheticScan()) });
    expect(result).toMatchObject({ ok: true, status: "rejected" });
    expect(result.rejectedReason).toMatch(/not at the configured range B1:E10/);
    expect((await snapshots.getSyncState())?.lastError).toMatch(/Latest snapshot rejected/);
  });

  it("never stores a cell, or creates a merge-filler cell, outside the configured range", async () => {
    const grid = syntheticGrid() as any;
    grid.sheets[0].merges.push({ sheetId: 0, startRowIndex: 8, endRowIndex: 14, startColumnIndex: 0, endColumnIndex: 1 }); // A9:A14 crosses row 10
    const result = await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "t", getClient: async () => fakeClient(grid, syntheticScan()) });
    const cells = await snapshots.cells(result.snapshotId!, 0);
    expect(cells.every((c) => c.rowNum <= 10 && c.colNum <= 5)).toBe(true);
    expect(cells.find((c) => c.a1 === "A10")).toMatchObject({ coveredBy: "A9" });
    expect(cells.find((c) => c.a1 === "A11")).toBeUndefined();
  });

  it("rejects a snapshot whose tabs don't match the configured titles", async () => {
    const grid = syntheticGrid();
    grid.sheets[0].properties.title = "Dittos Recommended Policies";
    const result = await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "t", getClient: async () => fakeClient(grid, syntheticScan()) });
    expect(result).toMatchObject({ ok: true, status: "rejected" });
    expect(result.rejectedReason).toMatch(/do not match the configured tabs/);
  });

  it("stores nothing and records the error when the read-only grant can't be verified", async () => {
    const result = await syncPlaybookMirror({
      snapshots,
      trigger: "t",
      getClient: async () => {
        throw new Error("This Google grant carries more than read-only access");
      },
    });
    expect(result).toEqual({ ok: false, error: "This Google grant carries more than read-only access" });
    expect(await snapshots.list()).toHaveLength(0);
    expect((await snapshots.getSyncState())?.lastError).toMatch(/more than read-only/);
  });

  it("never touches the published pointer", async () => {
    await syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "t", getClient: async () => fakeClient(syntheticGrid(), syntheticScan()) });
    const rows = await db.execute(sql`select count(*)::int as n from playbook_published`);
    expect((rows.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("syncPlaybookMirror: an unchanged sheet whose latest copy was never published (synthetic data, local database)", () => {
  let db: TestDb;
  let snapshots: PlaybookMirrorSnapshotsRepository;
  let structure: PlaybookMirrorStructureRepository;
  /** The synthetic sheet with one cell (E3) changed, so each `k` is a different sheet. */
  const variant = (k: number) => {
    const g = syntheticGrid();
    (g.sheets[0].data[0].rowData[2].values[4] as any).userEnteredValue.stringValue = `-${"x".repeat(k)}`;
    return g;
  };
  /** A full update, as "Update now" and the daily update run it: checks on, verified copies published. */
  const update = (grid: unknown, extra: Partial<MirrorSyncDeps> = {}) =>
    syncPlaybookMirror({
      tabs: SYNTHETIC_TABS, snapshots, structure, trigger: "t", getClient: async () => fakeClient(grid, syntheticScan()),
      publish: (id) => publishSnapshot(db, id, "auto (verified)"), ...extra,
    });
  /** Only stores the copy: what is left when an update stops right after storing it (e.g. the server was shut down). */
  const storeOnly = (grid: unknown) => syncPlaybookMirror({ tabs: SYNTHETIC_TABS, snapshots, trigger: "stopped", getClient: async () => fakeClient(grid, syntheticScan()) });

  beforeEach(async () => {
    db = await createTestDb();
    snapshots = new PlaybookMirrorSnapshotsRepository(db);
    structure = new PlaybookMirrorStructureRepository(db);
    // The sheet's layout, set up once from a first copy (as Playbook Sync does on a new environment).
    const first = await storeOnly(syntheticGrid());
    const p = await proposeFromSnapshot({ snapshots, structure }, first.snapshotId!);
    await structure.acceptInitial(
      "Health",
      p.plans.map((x, i) => ({ planKey: `plan_${x.column}`, insurer: "Synthetic", displayName: x.displayName, expectedHeader: x.expectedHeader, status: x.status, sortOrder: i })),
      p.features.map((f, i) => ({ featureKey: `feature_${i}`, subKey: f.subKey, expectedLabel: f.expectedLabel, expectedSubLabel: f.expectedSubLabel, sortOrder: i })),
      "reviewer@joinditto.in"
    );
  });

  it("checks a stored, never-checked copy again instead of skipping it, and publishes it (no new copy)", async () => {
    const stored = await storeOnly(variant(1));
    expect(stored.status).toBe("fetched");
    const again = await update(variant(1));
    expect(again).toMatchObject({ ok: true, snapshotId: stored.snapshotId, status: "published", published: true, structure: { state: "passed" }, verification: { outcome: "verified" } });
    expect(again.skipped).toBeUndefined();
    expect(await snapshots.list()).toHaveLength(2); // the setup copy + this one: nothing new stored
    expect(await snapshots.publishedSnapshotId()).toBe(stored.snapshotId);
    expect(await snapshots.getSyncState()).toMatchObject({ lastError: null, lastSnapshotId: stored.snapshotId });
    // From then on the same sheet is skipped, as before.
    expect(await update(variant(1))).toMatchObject({ ok: true, skipped: true, snapshotId: stored.snapshotId });
  });

  it("publishes a verified copy whose publishing never finished", async () => {
    const stopped = await update(variant(1), { publish: async () => { throw new Error("The server was stopped"); } });
    expect(stopped).toMatchObject({ ok: false, error: "The server was stopped" });
    const copy = (await snapshots.latest())!;
    expect(copy.status).toBe("verified");
    const again = await update(variant(1));
    expect(again).toMatchObject({ ok: true, snapshotId: copy.id, status: "published", published: true });
    expect(again.structure).toBeUndefined(); // its checks had passed; only publishing was left
    expect(await snapshots.list()).toHaveLength(2);
    expect(await snapshots.publishedSnapshotId()).toBe(copy.id);
  });

  it("runs the real checks again: a stored copy that doesn't match the accepted layout is held back, not published", async () => {
    const renamed = syntheticGrid();
    (renamed.sheets[0].data[0].rowData[0].values[4] as any).userEnteredValue.stringValue = "Plan Beta (renamed)";
    const stored = await storeOnly(renamed);
    const again = await update(renamed);
    expect(again).toMatchObject({ ok: true, snapshotId: stored.snapshotId, status: "rejected", published: false, structure: { state: "failed" } });
    expect(await snapshots.publishedSnapshotId()).toBeNull();
    expect((await snapshots.getSyncState())?.lastError).toMatch(/Latest snapshot rejected: Structure check failed/);
  });

  it("leaves a copy that is or was live alone: after a roll back, the unchanged sheet doesn't bring the newer copy back", async () => {
    const a = await update(variant(1));
    const b = await update(variant(2));
    expect([a.status, b.status]).toEqual(["published", "published"]);
    await rollBackTo(db, a.snapshotId!, "admin@joinditto.in");
    const again = await update(variant(2));
    expect(again).toMatchObject({ ok: true, skipped: true, snapshotId: b.snapshotId });
    expect(await snapshots.publishedSnapshotId()).toBe(a.snapshotId);
    expect((await snapshots.get(b.snapshotId!))!.status).toBe("superseded");
  });
});
