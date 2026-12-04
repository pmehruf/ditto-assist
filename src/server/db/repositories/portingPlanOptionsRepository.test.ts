import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../testUtils.js";
import { PortingPlanOptionsRepository, PortingPlanNameTakenError, cleanPlanName } from "./portingPlanOptionsRepository.js";

describe("PortingPlanOptionsRepository", () => {
  let db: TestDb;
  let repo: PortingPlanOptionsRepository;

  beforeEach(async () => {
    db = await createTestDb();
    repo = new PortingPlanOptionsRepository(db);
  });

  afterEach(async () => {
    await db.$client.close();
  });

  it("adds plans to each list in order", async () => {
    await repo.add("porting", "HDFC ERGO Optima Secure", "a@x.com");
    await repo.add("porting", "Care Supreme", "a@x.com");
    await repo.add("current", "Niva Bupa Aspire", "a@x.com");
    expect((await repo.listOrdered("porting")).map((r) => r.name)).toEqual(["HDFC ERGO Optima Secure", "Care Supreme"]);
    expect((await repo.listOrdered("current")).map((r) => r.name)).toEqual(["Niva Bupa Aspire"]);
  });

  it("refuses a duplicate name in the same list, ignoring case", async () => {
    await repo.add("porting", "Care Supreme", "a@x.com");
    await expect(repo.add("porting", "care supreme", "a@x.com")).rejects.toBeInstanceOf(PortingPlanNameTakenError);
    // Same name in the other list is fine.
    await expect(repo.add("current", "Care Supreme", "a@x.com")).resolves.toBeTruthy();
  });

  it("renames, hides and brings back a plan", async () => {
    const row = await repo.add("current", "Optima Secure", "a@x.com");
    await repo.update(row.id, { name: "HDFC ERGO Optima Secure" }, "b@x.com");
    await repo.update(row.id, { active: false }, "b@x.com");
    expect(await repo.listOrdered("current")).toEqual([]);
    expect((await repo.list(true)).map((r) => [r.name, r.active, r.updatedBy])).toEqual([["HDFC ERGO Optima Secure", false, "b@x.com"]]);
    const back = await repo.add("current", "hdfc ergo optima secure", "c@x.com");
    expect(back.id).toBe(row.id);
    expect(back.active).toBe(true);
  });

  it("refuses a rename onto another plan's name", async () => {
    await repo.add("porting", "A", "x");
    const b = await repo.add("porting", "B", "x");
    await expect(repo.update(b.id, { name: "a" }, "x")).rejects.toBeInstanceOf(PortingPlanNameTakenError);
  });

  it("cleans names", () => {
    expect(cleanPlanName("  Care   Supreme ")).toBe("Care Supreme");
    expect(cleanPlanName(5)).toBe("");
  });
});
