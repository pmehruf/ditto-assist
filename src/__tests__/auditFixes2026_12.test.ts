/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Regression tests for the December 2026 full-app audit fixes:
 *  - POST /api/match refuses non-text, blank and over-long input (matchInput.ts);
 *  - cron secrets are compared in constant time; malformed JSON is a 400 (httpGuards.ts);
 *  - routes that were open to any signed-in user now check the feature first (server.ts);
 *  - the Declaration Assist client does not render a refused lookup as a result (App.tsx).
 */

import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { checkMatchInput, MAX_MATCH_PED_LENGTH } from "../server/matchInput";
import { apiRateLimitKey, isMalformedJsonBodyError, secretMatches } from "../server/httpGuards";

const root = path.join(__dirname, "../..");
const server = fs.readFileSync(path.join(root, "server.ts"), "utf8").replace(/\r\n/g, "\n");
const app = fs.readFileSync(path.join(root, "src/App.tsx"), "utf8").replace(/\r\n/g, "\n");

describe("checkMatchInput", () => {
  it("accepts a normal lookup and passes the text on unchanged", () => {
    expect(checkMatchInput({ planName: "Plan A", ped: " Diabetes " })).toEqual({ ok: true, planName: "Plan A", ped: " Diabetes " });
  });
  it("keeps the old message for a missing field", () => {
    expect(checkMatchInput({ planName: "Plan A" })).toEqual({ ok: false, error: "Missing planName or ped in request body" });
    expect(checkMatchInput(undefined)).toMatchObject({ ok: false });
  });
  it("refuses values that are not text", () => {
    expect(checkMatchInput({ planName: "Plan A", ped: { a: 1 } }).ok).toBe(false);
    expect(checkMatchInput({ planName: ["Plan A"], ped: "Diabetes" }).ok).toBe(false);
    expect(checkMatchInput({ planName: "Plan A", ped: ["Diabetes"] }).ok).toBe(false);
  });
  it("refuses blank and over-long conditions", () => {
    expect(checkMatchInput({ planName: "Plan A", ped: "   " }).ok).toBe(false);
    expect(checkMatchInput({ planName: "Plan A", ped: "x".repeat(MAX_MATCH_PED_LENGTH) }).ok).toBe(true);
    expect(checkMatchInput({ planName: "Plan A", ped: "x".repeat(MAX_MATCH_PED_LENGTH + 1) }).ok).toBe(false);
  });
  it("is what /api/match uses", () => {
    expect(server).toMatch(/app\.post\("\/api\/match"[\s\S]{0,900}checkMatchInput\(req\.body\)/);
  });
});

describe("secretMatches", () => {
  it("matches only the exact configured secret", () => {
    expect(secretMatches("abc123", "abc123")).toBe(true);
    expect(secretMatches("abc124", "abc123")).toBe(false);
    expect(secretMatches("abc12", "abc123")).toBe(false);
  });
  it("is false when either side is missing or empty", () => {
    expect(secretMatches(undefined, "abc")).toBe(false);
    expect(secretMatches("abc", undefined)).toBe(false);
    expect(secretMatches("", "")).toBe(false);
  });
  it("is used by both cron routes", () => {
    expect(server).not.toMatch(/provided !== secret/);
    expect(server).not.toMatch(/providedSecret === cronSecret/);
    expect(server.match(/secretMatches\(/g)?.length).toBe(2);
  });
});

describe("isMalformedJsonBodyError", () => {
  it("recognises express.json()'s parse error only", () => {
    expect(isMalformedJsonBodyError({ type: "entity.parse.failed", status: 400 })).toBe(true);
    expect(isMalformedJsonBodyError(new Error("boom"))).toBe(false);
    expect(isMalformedJsonBodyError(null)).toBe(false);
  });
});

describe("routes that now check the feature first", () => {
  const cases: Array<[string, string, string, string]> = [
    ["post", "/api/ai-plan-workflow", "plan_scope", "Viewer"],
    ["get", "/api/qa-dashboard/advisor-directory-sync/last-run", "connections", "Viewer"],
    ["get", "/api/relationship-mappings/guide-mentor-advisors/last-run", "master_advisors", "Viewer"],
  ];
  it.each(cases)("%s %s needs %s %s", (method, route, feature, level) => {
    const start = server.indexOf(`app.${method}("${route}"`);
    expect(start).toBeGreaterThan(-1);
    const body = server.slice(start, server.indexOf("\n});", start));
    const firstCode = body.split("\n").slice(1).map((l) => l.trim()).filter((l) => l && l !== "try {" && !l.startsWith("//"))[0];
    expect(firstCode).toBe(firstCode.startsWith("if (!(await requireFeatureAccess") ? firstCode : "requireFeatureAccess first");
    expect(firstCode).toContain(`"${feature}", "${level}"`);
  });
});

describe("Declaration Assist client", () => {
  it("treats a refused /api/match response as a failed lookup, not a result", () => {
    const i = app.indexOf('fetch("/api/match"');
    const block = app.slice(i, i + 1500);
    // Updated 26 Dec 2026: a refused response used to be thrown into a
    // made-up "Others" answer. It is now read as a failure before any result
    // is returned (behaviour covered in lookupFailure.test.ts).
    expect(block).toContain("failure = readLookupFailure(response, data, plan);");
    expect(block).toMatch(/if \(!failure\) \{[\s\S]*?return \{ ped, result: data, source \};/);
    expect(block.indexOf("readLookupFailure(")).toBeLessThan(block.indexOf("result: data"));
  });
});

describe("phone layout", () => {
  it("starts the page below the fixed 'Open navigation menu' button", () => {
    // The button is fixed at top 12px and 40px tall on phones (isMobileWindow).
    expect(app).toMatch(/aria-label="Open navigation menu"/);
    expect(app).toMatch(/\.\.\.\(isMobileWindow \? \{ paddingTop: "56px" \} : \{\}\)/);
  });
});

describe("database connection pool", () => {
  it("closes idle connections before the host drops them", () => {
    const client = fs.readFileSync(path.join(root, "src/server/db/client.ts"), "utf8");
    expect(client).toContain("postgres(connectionString, { max: 10, idle_timeout: 20 })");
  });
});

describe("general API rate limit (ND-1: per signed-in user)", () => {
  it("counts a signed-in user by email, case-insensitively", () => {
    expect(apiRateLimitKey({ user: { email: "A.User@Example.com" }, ip: "1.2.3.4" })).toBe("user:a.user@example.com");
    expect(apiRateLimitKey({ user: { email: "a.user@example.com" }, ip: "5.6.7.8" })).toBe("user:a.user@example.com");
  });
  it("gives two users on one network address separate keys", () => {
    const a = apiRateLimitKey({ user: { email: "a@example.com" }, ip: "1.2.3.4" });
    const b = apiRateLimitKey({ user: { email: "b@example.com" }, ip: "1.2.3.4" });
    expect(a).not.toBe(b);
  });
  it("falls back to the network address when nobody is signed in", () => {
    expect(apiRateLimitKey({ ip: "1.2.3.4" })).toBe("ip:1.2.3.4");
    expect(apiRateLimitKey({ user: { email: "  " }, ip: "1.2.3.4" })).toBe("ip:1.2.3.4");
  });
  it("keeps 300 per 15 minutes and runs after the session is read", () => {
    expect(server).toContain("const apiLimiter = rateLimit({\n  windowMs: 15 * 60 * 1000,\n  limit: 300,");
    expect(server).toContain("keyGenerator: (req) => apiRateLimitKey(req)");
    const attach = server.indexOf("app.use(attachUser);");
    const limiter = server.indexOf('app.use("/api", apiLimiter);');
    expect(attach).toBeGreaterThan(-1);
    expect(limiter).toBeGreaterThan(attach);
  });
});
