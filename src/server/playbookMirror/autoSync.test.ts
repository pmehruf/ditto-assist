/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Stand-ins for the database, the Google client and the sync itself: these tests cover only when the daily update
// starts and that it can never break the page that triggered it.
const fake = vi.hoisted(() => ({
  connection: undefined as unknown,
  plans: [] as unknown[],
  state: undefined as unknown,
  syncCalls: [] as Array<{ trigger: string; publish: (id: number) => Promise<unknown> }>,
  publishCalls: [] as unknown[][],
  syncImpl: null as null | (() => Promise<unknown>),
}));
vi.mock("../db/repositories/index.js", () => ({
  createRepositories: () => ({
    playbookMirrorConnection: { get: async () => fake.connection },
    playbookMirrorStructure: { accepted: async () => ({ plans: fake.plans }) },
    playbookMirrorSnapshots: { getSyncState: async () => fake.state },
  }),
}));
vi.mock("./sync.js", () => ({
  syncPlaybookMirror: async (deps: { trigger: string; publish: (id: number) => Promise<unknown> }) => {
    fake.syncCalls.push(deps);
    return fake.syncImpl ? fake.syncImpl() : { ok: true };
  },
}));
vi.mock("./publishService.js", () => ({ publishSnapshot: async (...args: unknown[]) => { fake.publishCalls.push(args); return { ok: true }; } }));
vi.mock("./client.js", () => ({ createVerifiedMirrorTextClient: async () => ({ email: "reader@example.com", requestText: async () => "{}" }) }));

import { AUTO_RETRY_AFTER_FAILURE_MS, AUTO_UPDATE_EVERY_MS, isPlaybookAutoUpdateDue, maybeAutoUpdatePlaybook } from "./autoSync.js";

const NOW = new Date("2026-11-23T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const state = (s: { attempt?: Date; success?: Date; error?: string }) => ({ lastAttemptAt: s.attempt ?? null, lastSuccessAt: s.success ?? null, lastError: s.error ?? null });

describe("isPlaybookAutoUpdateDue", () => {
  it("is due when the Playbook has never been updated", () => {
    expect(isPlaybookAutoUpdateDue(undefined, NOW)).toBe(true);
    expect(isPlaybookAutoUpdateDue(state({}), NOW)).toBe(true);
  });

  it("waits until the last successful update is 20 hours old", () => {
    expect(AUTO_UPDATE_EVERY_MS).toBe(20 * HOUR);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(HOUR + MIN), success: ago(HOUR) }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(20 * HOUR - MIN), success: ago(20 * HOUR - MIN) }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(20 * HOUR), success: ago(20 * HOUR) }), NOW)).toBe(true);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(3 * 24 * HOUR), success: ago(3 * 24 * HOUR) }), NOW)).toBe(true);
  });

  it("does not start a second update while one started less than an hour ago (still running, maybe on another copy of the app)", () => {
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(30 * MIN), success: ago(2 * 24 * HOUR) }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(10 * MIN) }), NOW)).toBe(false);
  });

  it("retries an hour after a failed attempt", () => {
    expect(AUTO_RETRY_AFTER_FAILURE_MS).toBe(HOUR);
    const failed = { success: ago(2 * 24 * HOUR), error: "Google Sheets is unreachable" };
    expect(isPlaybookAutoUpdateDue(state({ ...failed, attempt: ago(HOUR - MIN) }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ ...failed, attempt: ago(HOUR) }), NOW)).toBe(true);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(HOUR + MIN), error: "Google Sheets is unreachable" }), NOW)).toBe(true);
  });

  it("treats a finished update whose copy was rejected like any finished update (no hourly re-fetch of the same sheet)", () => {
    const rejected = "Latest snapshot rejected: Structure check failed";
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(2 * HOUR + MIN), success: ago(2 * HOUR), error: rejected }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(21 * HOUR + MIN), success: ago(21 * HOUR), error: rejected }), NOW)).toBe(true);
  });

  it("never starts because of timestamps from the future (clock differences)", () => {
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(-5 * MIN), success: ago(3 * 24 * HOUR) }), NOW)).toBe(false);
    expect(isPlaybookAutoUpdateDue(state({ attempt: ago(-2 * HOUR), success: ago(-HOUR) }), NOW)).toBe(false);
  });
});

describe("maybeAutoUpdatePlaybook", () => {
  const db = {} as never;
  const dueState = state({ attempt: ago(2 * 24 * HOUR), success: ago(2 * 24 * HOUR) });
  const ready = () => { fake.connection = { domain: "Health" }; fake.plans = [{ planName: "A" }]; fake.state = dueState; };
  afterEach(() => { fake.connection = undefined; fake.plans = []; fake.state = undefined; fake.syncCalls = []; fake.publishCalls = []; fake.syncImpl = null; vi.restoreAllMocks(); });

  it("does nothing until the Google Sheet is connected", async () => {
    ready(); fake.connection = undefined;
    await maybeAutoUpdatePlaybook(db, NOW);
    expect(fake.syncCalls).toHaveLength(0);
  });

  it("does nothing until the sheet layout has been set up once in Playbook Sync", async () => {
    ready(); fake.plans = [];
    await maybeAutoUpdatePlaybook(db, NOW);
    expect(fake.syncCalls).toHaveLength(0);
  });

  it("does nothing when the last update is recent", async () => {
    ready(); fake.state = state({ attempt: ago(2 * HOUR + MIN), success: ago(2 * HOUR) });
    await maybeAutoUpdatePlaybook(db, NOW);
    expect(fake.syncCalls).toHaveLength(0);
  });

  it("runs the normal update when due, labelled as automatic", async () => {
    ready();
    await maybeAutoUpdatePlaybook(db, NOW);
    expect(fake.syncCalls).toHaveLength(1);
    expect(fake.syncCalls[0].trigger).toBe("auto");
    await fake.syncCalls[0].publish(123);
    expect(fake.publishCalls).toEqual([[db, 123, "auto (verified; daily automatic update)"]]);
  });

  it("never throws, even when the update fails", async () => {
    ready();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.syncImpl = async () => { throw new Error("Google Sheets is unreachable"); };
    await expect(maybeAutoUpdatePlaybook(db, NOW)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });

  it("starts only one update when the page is opened several times at once", async () => {
    ready();
    let finish!: () => void;
    fake.syncImpl = () => new Promise((resolve) => { finish = () => resolve({ ok: true }); });
    const first = maybeAutoUpdatePlaybook(db, NOW);
    await vi.waitFor(() => expect(fake.syncCalls).toHaveLength(1));
    await maybeAutoUpdatePlaybook(db, NOW);
    expect(fake.syncCalls).toHaveLength(1);
    finish();
    await first;
    fake.syncImpl = null;
    await maybeAutoUpdatePlaybook(db, NOW); // the guard is released afterwards
    expect(fake.syncCalls).toHaveLength(2);
  });

  it("resolves only once the whole update, publishing included, has finished (so the request waiting for it keeps the app running)", async () => {
    ready();
    let release!: () => void;
    const googleAnswers = new Promise<void>((resolve) => { release = resolve; });
    fake.syncImpl = async () => {
      await googleAnswers;
      await fake.syncCalls[0].publish(7);
      return { ok: true };
    };
    let finished = false;
    const run = maybeAutoUpdatePlaybook(db, NOW).then(() => { finished = true; });
    await vi.waitFor(() => expect(fake.syncCalls).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(finished).toBe(false); // still waiting for the update
    release();
    await run;
    expect(finished).toBe(true);
    expect(fake.publishCalls).toHaveLength(1); // published before it resolved
  });
});

describe("where the automatic update runs", () => {
  const read = (file: string) => fs.readFileSync(path.join(__dirname, file), "utf8").replace(/\r\n/g, "\n");

  it("the server runs it only inside POST /api/playbook-mirror/auto-update, waiting for it — never in the background", () => {
    const server = read("../../../server.ts");
    const calls = [...server.matchAll(/^.*maybeAutoUpdatePlaybook\(.*$/gm)].map((m) => m[0].trim());
    expect(calls).toEqual(["await maybeAutoUpdatePlaybook(getDb());"]);
    const route = server.slice(server.indexOf('app.post("/api/playbook-mirror/auto-update"'));
    expect(route.startsWith("app.post(")).toBe(true);
    expect(route.indexOf("await maybeAutoUpdatePlaybook(getDb());")).toBeLessThan(route.indexOf("\n});"));
  });

  it("the Playbook page asks for it in the background, without waiting for it or showing its outcome", () => {
    const page = read("../../pages/PlaybookPage.tsx");
    expect(page.match(/\/api\/playbook-mirror\/auto-update/g)).toHaveLength(1);
    // Errors are swallowed (the page never shows the outcome); the success
    // branch only lets the page refresh "Last synced" once the request ends.
    expect(page).toMatch(/fetch\("\/api\/playbook-mirror\/auto-update", \{ method: "POST"[^}]*\}\)\.then\(\(\) => \{\}, \(\) => \{\}\)/);
    expect(page).not.toMatch(/await fetch\("\/api\/playbook-mirror\/auto-update"/);
  });
});
