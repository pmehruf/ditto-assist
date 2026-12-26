/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A failed Declaration Assist lookup is shown and saved as a failure, never as
 * the plan's "Others" question. Genuine "Others" results are unchanged.
 */

import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeclarationAssistantResults } from "../components/DeclarationAssistantResults";
import { parseAiLookupReply } from "../server/aiLookupReply";
import type { MatchOutput } from "../types";
import type { LookupResultItem } from "../types/lookup";
import { getSourceInfo } from "../utils/labelTranslation";
import {
  LOOKUP_FAILED_MATCH_TYPE,
  LOOKUP_FAILED_NOTICE,
  LOOKUP_FAILED_SOURCE,
  lookupFailureAction,
  lookupFailureMessage,
  readLookupFailure,
  type LookupFailureKind,
} from "../utils/lookupFailure";
import { getMatchTierInfo } from "../utils/matchTier";

const root = path.join(__dirname, "../..");
const server = fs.readFileSync(path.join(root, "server.ts"), "utf8");
const app = fs.readFileSync(path.join(root, "src/App.tsx"), "utf8");

const OTHERS = "Any other disease not mentioned above?";
const UMBRELLA = "Any surgery in the last 12 months?";
const HERNIA_QUESTION = "Hernia, piles or fistula?";
const others: MatchOutput = { ped_input: "rare thing", match_type: "FALLBACK", matched_question: OTHERS, explanation: "No specific question." };
const direct: MatchOutput = { ped_input: "hernia", match_type: "P0", matched_question: HERNIA_QUESTION, explanation: "Named in the question." };

describe("readLookupFailure", () => {
  const P = "Plan A";
  it("passes real results through, including a genuine Others", () => {
    expect(readLookupFailure({ ok: true, status: 200 }, direct, P)).toBeNull();
    expect(readLookupFailure({ ok: true, status: 200 }, others, P)).toBeNull();
  });

  it.each<[string, number, unknown, LookupFailureKind]>([
    ["database or AI failure", 503, { error: "x", code: "lookup_failed" }, "system"],
    ["gateway error with no JSON", 502, null, "system"],
    ["signed out", 401, { error: "Authentication required." }, "signedOut"],
    ["rate limit, plain text body", 429, null, "rateLimited"],
    ["no feature access", 403, { error: "x" }, "noAccess"],
    ["plan switched off", 403, { error: "x", code: "plan_disabled" }, "planDisabled"],
    ["plan removed", 400, { error: "x", code: "plan_unavailable" }, "planUnavailable"],
    ["text not accepted", 400, { error: "x", code: "invalid_input" }, "invalidInput"],
  ])("reads a %s", (_name, status, body, kind) => {
    expect(readLookupFailure({ ok: false, status }, body, P)).toEqual({ kind, planName: P });
  });

  it("treats a 200 that is not a match as a failure", () => {
    for (const body of [null, {}, "<html>", { match_type: "P1" }, { match_type: "P1", matched_question: "" }]) {
      expect(readLookupFailure({ ok: true, status: 200 }, body, P)?.kind).toBe("system");
    }
  });

  it("keeps the admin's note on a switched-off plan", () => {
    const f = readLookupFailure({ ok: false, status: 403 }, { code: "plan_disabled", note: " Discontinued. " }, P)!;
    expect(lookupFailureMessage(f)).toBe("Lookups are not available for this plan. Discontinued.");
    expect(lookupFailureAction(f)).toBeNull();
  });

  it("never repeats the server's own error text", () => {
    const f = readLookupFailure({ ok: false, status: 503 }, { error: 'relation "users" does not exist', code: "lookup_failed" }, P)!;
    expect(lookupFailureMessage(f)).not.toContain("relation");
  });
});

describe("parseAiLookupReply", () => {
  const reply = (o: object) => JSON.stringify({ ped_input: "x", explanation: "y", ...o });
  it("passes a genuine Others choice through unchanged", () => {
    expect(parseAiLookupReply(reply({ match_type: "FALLBACK", question_number: 0 }), 5)).toMatchObject({ match_type: "FALLBACK", question_number: 0 });
    expect(parseAiLookupReply(reply({ match_type: "P1", question_number: 0 }), 5)).toMatchObject({ question_number: 0 });
    expect(parseAiLookupReply(reply({ match_type: "FALLBACK" }), 5)).toMatchObject({ match_type: "FALLBACK" });
  });
  it("passes a question choice, ESCALATE and INVALID through", () => {
    expect(parseAiLookupReply(reply({ match_type: "P1", question_number: 5 }), 5).question_number).toBe(5);
    expect(parseAiLookupReply(reply({ match_type: "ESCALATE" }), 5).match_type).toBe("ESCALATE");
    expect(parseAiLookupReply(reply({ match_type: "INVALID" }), 5).match_type).toBe("INVALID");
  });
  it.each([undefined, "", "not json", "null", "{}", '{"match_type":"P1"}', '{"match_type":"P1","question_number":99}', '{"question_number":2}'])(
    "rejects a broken reply: %s",
    (text) => {
      expect(() => parseAiLookupReply(text, 5)).toThrow();
    }
  );
});

describe("POST /api/match", () => {
  const start = server.indexOf('app.post("/api/match"');
  const route = server.slice(start, server.indexOf("\n});", start));
  const handler = route.slice(route.lastIndexOf("} catch (error: any) {"));

  it("reports a failure without a question or technical text", () => {
    expect(handler).toContain("res.status(503)");
    expect(handler).not.toMatch(/match_type|matched_question|anyOther/);
    expect(handler.slice(handler.indexOf("return"))).not.toContain("error.message");
    expect(server).not.toContain("Match API Error Fallback");
  });
  it("does not carry on when the plan's own mappings or saved answers fail to load", () => {
    expect(route).not.toMatch(/continuing with none|continuing to Gemini/);
    expect(route).not.toContain("attachPlanPedOverrides(");
    expect(route).toMatch(/Cache read failed[\s\S]{0,120}throw err;/);
  });
});

describe("history", () => {
  it("has its own outcome, separate from Fallback", () => {
    expect(getMatchTierInfo(LOOKUP_FAILED_MATCH_TYPE)).toMatchObject({ level: null, levelLabel: "Lookup Failed" });
    expect(getMatchTierInfo("FALLBACK").levelLabel).toBe("Level 3: Fallback");
    expect(getMatchTierInfo("SOMETHING_ELSE").levelLabel).toBe("Level 3: Fallback");
    expect(getSourceInfo(LOOKUP_FAILED_SOURCE)).toEqual({ isSystemRule: true, label: "Lookup Failed" });
  });
  it("fits the search_history.match_type column", () => {
    expect(LOOKUP_FAILED_MATCH_TYPE.length).toBeLessThanOrEqual(32);
  });
});

describe("results screen", () => {
  const render = (lookupResults: LookupResultItem[]) =>
    renderToStaticMarkup(
      createElement(DeclarationAssistantResults, {
        theme: "light",
        selectedPlan: "Plan A",
        lookupPeds: lookupResults.map((r) => r.ped),
        isLookupLoading: false,
        lookupResults,
        onReset: () => {},
        onMapAnotherPed: () => {},
        onRetry: async () => {},
        onSignIn: () => {},
        setReportingItem: () => {},
        setReportingNotes: () => {},
        illnessSearchQuery: "",
        setIllnessSearchQuery: () => {},
        specificIllnessesDict: {},
        planConfigs: { "Plan A": { questions: [HERNIA_QUESTION, OTHERS, UMBRELLA], anyOther: OTHERS, umbrellaQuestions: [UMBRELLA] } as never },
        checkIllnessInPlanSpecificList: () => null,
      })
    );
  const failed = (ped: string, kind: LookupFailureKind = "system"): LookupResultItem => ({
    ped, result: null, source: LOOKUP_FAILED_SOURCE, failure: { kind, planName: "Plan A" },
  });

  it("shows a failure card with no declaration question", () => {
    const html = render([failed("diabetes")]);
    expect(html).toContain("Lookup failed: diabetes");
    expect(html).toContain(LOOKUP_FAILED_NOTICE);
    expect(html).toContain("Try again");
    for (const text of [OTHERS, UMBRELLA, HERNIA_QUESTION, "Linked PED Narrative", "Fallback", ">Flag<"]) expect(html).not.toContain(text);
  });

  it("offers the right next step for each cause", () => {
    expect(render([failed("x", "signedOut")])).toContain("Sign in</button>");
    expect(render([failed("x", "invalidInput")])).toContain("Edit entry</button>");
    expect(render([failed("x", "planDisabled")])).not.toMatch(/Try again|Edit entry|Sign in<\/button>/);
  });

  it("leaves the other results in a mixed queue exactly as they were", () => {
    const ok: LookupResultItem[] = [
      { ped: "hernia", result: direct, source: "Deterministic Engine" },
      { ped: "rare thing", result: others, source: "Deterministic Engine" },
    ];
    const cards = (html: string) => html.split('class="p-3.5 rounded-2xl border"').slice(1);
    const alone = cards(render(ok));
    const mixed = render([ok[0], failed("asthma"), ok[1]]);
    expect(alone).toHaveLength(2);
    expect(mixed).toContain(alone[1].split("Quick Reference")[0]);
    expect(mixed.indexOf(HERNIA_QUESTION)).toBeLessThan(mixed.indexOf("Lookup failed: asthma"));
    expect(mixed.indexOf("Lookup failed: asthma")).toBeLessThan(mixed.indexOf(OTHERS));
  });
});

describe("Declaration Assist client", () => {
  it("builds no Others answer of its own and retries only the failed entry", () => {
    expect(app).not.toMatch(/Disaster Recovery Local Rules|safely routed entry/);
    expect(app).not.toMatch(/match_type: "FALLBACK"/);
    expect(app).toContain("prev.map((entry) => (entry === item ? next : entry))");
  });
});
