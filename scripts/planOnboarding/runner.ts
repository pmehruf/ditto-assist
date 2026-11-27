/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Adds one plan to Declaration Assist the way Activ Yuva was added on 23 Nov 2026 (scripts/addActivYuvaPlan.ts):
 * the same steps and checks, driven by a PlanDefinition (types.ts) so several plans share one runner.
 *
 * WHAT IT BUILDS (only with --commit; a dry run writes nothing)
 *   1. plan_configs row — the questions (tagged Specific / Umbrella / Catch-all), the category -> question map and
 *      the Specific Illness List.
 *   2. plan_overrides rows — plan-specific PED mappings, only for conditions whose shared routing would NOT already
 *      land on the right question (worked out here, so nothing redundant is written), plus "protective" pins where a
 *      short alias of a mapped condition would otherwise capture a longer, different one.
 *   3. Plan-only routing rules (custom.*) for typed wording the PED Library has no alias for.
 *   4. A mapping-version bump so running servers pick it up, and one Mapping Control → History row per mapping.
 *
 * WHAT IT PRINTS (the review): the questions, the category map, the mappings to write, the rules (validated with the
 * real admin validators), direct-wording matches, a full PED Library sweep, a typed-word check, a stage review, a
 * collision check, a regression check on every existing plan, and the specific illness check.
 */

import { getDb, closeDb } from "../../src/server/db/client.js";
import { createRepositories } from "../../src/server/db/repositories/index.js";
import { getMappingSnapshot } from "../../src/server/mappingSnapshot.js";
import { runDeterministicPipeline } from "../../src/mapping/routingEngine.js";
import { normalizeDictionaryKey, normalizeText } from "../../src/mapping/helpers.js";
import { MASTER_ILLNESSES, matchSpecificIllness, matchesPhrase } from "../../src/specificIllnessEngine.js";
import { adminContext, createRule } from "../../src/server/mappingAdminOps.js";
import { checkPosition, checkRegexSafety, validateDefinition } from "../../src/server/mappingAdmin.js";
import type { PlanConfig, PlanPedOverride } from "../../src/types.js";
import type { Clause, Cond, MappingSnapshot, RoutingRuleRow, RuleDefinition } from "../../src/mapping/ruleTypes.js";
import { loadWorld } from "../../src/server/mappingChange.js";
import { diffOutcomes, evaluateWorld } from "../../src/mapping/impact.js";
import { bumpMappingVersionAfterApply } from "../_mappingVersion.js";
import type { Group, PlanDefinition, RuleSpec, Tag } from "./types.js";
import { validatePlanDefinition } from "./validate.js";

export interface RunOptions {
  commit: boolean;
  noRules: boolean;
  /** --commit is refused unless the owner's calls for this plan are confirmed (ownerCalls.ts). */
  ownerCallsConfirmed: boolean;
}

interface Ov { pedId: number; pedName: string; q: string; reason: string }
interface Ev { code: string; type: string; by: string }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Catalog entries added in November 2026 (src/specificIllnessEngine.ts): only the plans that name them may match them. */
const NOVEMBER_2026_CATALOG_IDS = ["cancer_all_types", "cerebrovascular_accident", "cerebrovascular_other", "renal_failure", "renal_disorders_other", "end_stage_liver_disease", "myocardial_infarction", "heart_failure", "cardiomyopathy", "arrhythmia_heart_block", "fracture", "knee_replacement_total", "tympanic_membrane_perforation"];

export async function runPlanOnboarding(def: PlanDefinition, opts: RunOptions): Promise<void> {
  const PLAN_NAME = def.planName;
  const Q = def.questions;
  const CATCH_ALL = def.catchAll;
  const tagOf = (code: string): Tag => (code === CATCH_ALL ? "Catch-all" : def.umbrella.includes(code) ? "Umbrella" : "Specific");
  const QUESTIONS = Object.keys(Q).map((code) => ({ code, text: Q[code], tag: tagOf(code) }));
  const RULES: RuleSpec[] = opts.noRules ? [] : def.rules;

  const problems = validatePlanDefinition(def);
  if (problems.length) throw new Error(`The ${PLAN_NAME} definition has problems:\n  ${problems.join("\n  ")}`);
  if (opts.commit && !opts.ownerCallsConfirmed) {
    throw new Error(`--commit refused: the owner's decisions for ${PLAN_NAME} are not confirmed yet (scripts/planOnboarding/ownerCalls.ts).`);
  }

  const findQFor = (code: string) => escapeRe(normalizeText(Q[code]));
  const ruleDefinition = (spec: RuleSpec): RuleDefinition => {
    const clauses: Clause[] = spec.clauses.map((c) => {
      const when: Cond[] = [{ t: "text", re: c.re.source, flags: "i" }];
      if (c.not) when.push({ t: "not", c: { t: "text", re: c.not.source, flags: "i" } });
      const msg = `👉 *{ped}* ${c.why}`;
      return {
        when,
        then: c.q === "OTHER"
          ? { a: "emit", type: "FALLBACK", question: "anyOther", msg }
          : { a: "route", type: "P1", chain: [{ findQ: findQFor(c.q), flags: "i" }], msg },
      };
    });
    return { when: [{ t: "plan", is: PLAN_NAME }], clauses };
  };
  const ruleRows = (): RoutingRuleRow[] =>
    RULES.map((s) => ({ ruleKey: `custom.${s.suffix}`, kind: "rule", stage: "plan_rule", primitive: null, position: s.position, planScope: PLAN_NAME, enabled: true, description: s.description, definition: ruleDefinition(s) }));
  const withRules = (snapshot: MappingSnapshot, rows: RoutingRuleRow[]): MappingSnapshot => {
    const steps = [...snapshot.steps];
    for (const r of [...rows].sort((a, b) => a.position - b.position)) {
      const i = steps.findIndex((s) => s.stage !== "post_guard" && s.position > r.position);
      if (i === -1) steps.push(r);
      else steps.splice(i, 0, r);
    }
    return { ...snapshot, steps };
  };

  const codeByText = new Map(Object.entries(Q).map(([code, text]) => [normalizeText(text), code] as const));
  const codeOfQuestion = (q: string | null | undefined) => (q ? codeByText.get(normalizeText(q)) ?? `?(${q.slice(0, 40)})` : "-");

  const host = new URL(process.env.DATABASE_URL || "").host;
  console.log(`Database: ${host}\nPlan: ${PLAN_NAME} (${def.insurerName})\nMode: ${opts.commit ? "COMMIT (writes)" : "dry run (nothing is written)"} | plan-only rules: ${opts.noRules ? "OFF" : "ON"}\n`);
  console.log(`== Owner decisions this run uses ==`);
  for (const c of def.ownerCalls) console.log(`  - ${c}`);
  console.log(`  Confirmed by the owner: ${opts.ownerCallsConfirmed ? "yes" : "NO (dry run only)"}\n`);
  const repos = createRepositories(getDb());

  // The library.
  const liveCategories = (await repos.categories.list()).map((c) => c.categoryKey);
  const peds = (await repos.pedRepository.list()).filter((p) => p.mergedIntoId == null);
  const pedById = new Map(peds.map((p) => [p.id, p] as const));
  const byName = new Map(peds.map((p) => [p.canonicalName.trim().toLowerCase(), p] as const));
  const aliasRows = (await repos.pedAliases.listAll()).filter((a) => pedById.has(a.pedId));
  const aliasKeysByPed = new Map<number, string[]>();
  const termsByPed = new Map<number, string[]>();
  for (const p of peds) {
    aliasKeysByPed.set(p.id, [normalizeDictionaryKey(p.canonicalName)]);
    termsByPed.set(p.id, [p.canonicalName]);
  }
  for (const a of aliasRows) {
    aliasKeysByPed.get(a.pedId)!.push(a.normalizedAlias);
    termsByPed.get(a.pedId)!.push(a.aliasText);
  }
  for (const [id, list] of aliasKeysByPed) aliasKeysByPed.set(id, Array.from(new Set(list)));

  // Category map: every live category -> the question where the whole category is covered, otherwise the catch-all.
  const categoryMap: Record<string, string> = {};
  for (const key of liveCategories) {
    const d = def.categoryDecisions[key];
    if (!d) console.log(`NOTE: live category "${key}" has no decision in the ${PLAN_NAME} definition; it goes to the catch-all.`);
    categoryMap[key] = d?.q ? Q[d.q] : Q[CATCH_ALL];
  }
  for (const key of Object.keys(def.categoryDecisions)) if (!liveCategories.includes(key)) console.log(`NOTE: category "${key}" is not in this database; skipped.`);

  const baseSnapshot = await getMappingSnapshot(repos);
  const rows = ruleRows();
  const snapshot = withRules(baseSnapshot, rows);

  const restrictions = (def.restrictions ?? []).map((r) => ({ ...r, isActive: true }));
  const buildConfig = (ovs: Ov[]): PlanConfig => ({
    questions: QUESTIONS.filter((q) => q.tag !== "Umbrella").map((q) => q.text),
    anyOther: Q[CATCH_ALL],
    hasUmbrella: def.umbrella.length > 0,
    umbrellaQuestions: def.umbrella.map((c) => Q[c]),
    categoryMap,
    restrictions,
    pedOverrides: ovs.map((o): PlanPedOverride => ({ pedId: o.pedId, pedName: o.pedName, aliases: aliasKeysByPed.get(o.pedId) ?? [], targetQuestion: Q[o.q], categoryKey: null, reason: o.reason })),
  });
  const evaluate = (term: string, config: PlanConfig, snap: MappingSnapshot = snapshot): Ev => {
    const { result, trace } = runDeterministicPipeline(term, PLAN_NAME, config, snap);
    if (!result) return { code: "AI", type: "-", by: trace.decidedBy };
    if (result.match_type === "NON_AILMENT") return { code: "NONE", type: result.match_type, by: trace.decidedBy };
    const code = codeOfQuestion(result.matched_question);
    return { code: code === CATCH_ALL ? "OTHER" : code, type: result.match_type, by: trace.decidedBy };
  };

  // ── Which plan-specific mappings are actually needed ──
  const candidates: Ov[] = [];
  const seen = new Set<number>();
  const missing: string[] = [];
  // Conditions that must stay unmapped are marked as seen up front, so no group, name pattern or safety net adds them.
  const neverMap = new Set<number>();
  for (const name of def.neverMap ?? []) {
    const ped = byName.get(name.trim().toLowerCase());
    if (ped) { neverMap.add(ped.id); seen.add(ped.id); }
  }
  const addGroup = (g: Group) => {
    for (const name of g.peds) {
      const ped = byName.get(name.trim().toLowerCase());
      if (!ped) { missing.push(`${name} (${g.q})`); continue; }
      if (seen.has(ped.id)) continue;
      seen.add(ped.id);
      candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: g.q, reason: g.why });
    }
  };
  def.groups.forEach(addGroup);
  for (const pattern of def.namePatterns ?? []) {
    for (const ped of peds) {
      if (seen.has(ped.id) || !pattern.re.test(ped.canonicalName) || pattern.exclude?.test(ped.canonicalName)) continue;
      seen.add(ped.id);
      candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: pattern.q, reason: pattern.why });
    }
  }
  // Every condition whose library category is mapped to a question should reach that question. A few do not, because
  // their own name is not a lookup alias (so the shared rules never see their category) or their alias carries a
  // compatibility override — they are kept on the category's question here (the redundancy check below drops the rest).
  for (const ped of peds) {
    const d = ped.categoryKey ? def.categoryDecisions[ped.categoryKey] : undefined;
    if (!d?.q || seen.has(ped.id)) continue;
    seen.add(ped.id);
    candidates.push({ pedId: ped.id, pedName: ped.canonicalName, q: d.q, reason: `in the library's "${ped.categoryKey}" category, which this form's question covers, but its own name does not reach that question through the shared rules` });
  }
  const forceKeep = new Set((def.forceKeep ?? []).map((n) => n.trim().toLowerCase()));
  const noOverrides = buildConfig([]);
  const wantCode = (q: string) => (q === CATCH_ALL ? "OTHER" : q);
  const redundant: Ov[] = [];
  const kept: Ov[] = [];
  for (const c of candidates) {
    const terms = termsByPed.get(c.pedId) ?? [c.pedName];
    (!forceKeep.has(c.pedName.toLowerCase()) && terms.every((t) => evaluate(t, noOverrides).code === wantCode(c.q)) ? redundant : kept).push(c);
  }

  // ── Capture check: a short alias of a mapped condition must not swallow a longer, different condition ──
  const mirrorFind = (term: string, ovs: PlanPedOverride[]): { o: PlanPedOverride; via: string } | null => {
    const byAlias = new Map<string, PlanPedOverride>();
    for (const o of ovs) for (const a of o.aliases) if (a && !byAlias.has(a)) byAlias.set(a, o);
    const key = normalizeDictionaryKey(term);
    const exact = byAlias.get(key);
    if (exact) return { o: exact, via: key };
    const words = key.split(" ").filter(Boolean);
    if (words.length > 15) return null;
    for (let span = words.length - 1; span > 0; span--) {
      for (let start = 0; start + span <= words.length; start++) {
        const sub = words.slice(start, start + span).join(" ");
        const hit = byAlias.get(sub);
        if (hit) return { o: hit, via: sub };
      }
    }
    return null;
  };
  const hazards = (cfg: PlanConfig) => {
    const out: Array<{ pedId: number; pedName: string; term: string; via: string; by: string; capturedCode: string; naturalCode: string }> = [];
    const overridden = new Set((cfg.pedOverrides ?? []).map((o) => o.pedId));
    for (const p of peds) {
      if (overridden.has(p.id)) continue;
      for (const term of termsByPed.get(p.id) ?? []) {
        const hit = mirrorFind(term, cfg.pedOverrides ?? []);
        if (!hit || hit.o.pedId === p.id) continue;
        const naturalCode = evaluate(term, noOverrides).code;
        const capturedCode = codeOfQuestion(hit.o.targetQuestion) === CATCH_ALL ? "OTHER" : codeOfQuestion(hit.o.targetQuestion);
        if (naturalCode !== capturedCode) out.push({ pedId: p.id, pedName: p.canonicalName, term, via: hit.via, by: hit.o.pedName, capturedCode, naturalCode });
      }
    }
    return out;
  };
  const pins: Ov[] = [];
  const unprotected: ReturnType<typeof hazards> = [];
  for (let round = 0; round < 3; round++) {
    const found = hazards(buildConfig([...kept, ...pins]));
    const fresh = found.filter((h) => !pins.some((p) => p.pedId === h.pedId));
    if (!fresh.length) { unprotected.push(...found.filter((h) => !pins.some((p) => p.pedId === h.pedId))); break; }
    for (const h of fresh) {
      if (pins.some((p) => p.pedId === h.pedId)) continue;
      if (neverMap.has(h.pedId) || h.naturalCode === "AI" || h.naturalCode === "NONE" || h.naturalCode.startsWith("?")) { unprotected.push(h); continue; }
      pins.push({ pedId: h.pedId, pedName: h.pedName, q: h.naturalCode === "OTHER" ? CATCH_ALL : h.naturalCode, reason: `kept on its own question so the shorter condition "${h.via}" (${h.by}) does not take it over` });
    }
  }
  const finalOverrides = [...kept, ...pins];
  const config = buildConfig(finalOverrides);

  // ── Output ──
  console.log(`== ${PLAN_NAME} (${def.insurerName}) — ${QUESTIONS.length} questions ==`);
  for (const q of QUESTIONS) console.log(`  ${q.code.padEnd(6)} [${q.tag}] ${q.text.length > 160 ? q.text.slice(0, 157) + "..." : q.text}`);

  const mappedCount = Object.values(def.categoryDecisions).filter((d) => d.q).length;
  console.log(`\n== Category map: ${mappedCount} categories have a question of their own; the other ${liveCategories.length - mappedCount} go to the catch-all ==`);
  for (const key of liveCategories) { const d = def.categoryDecisions[key]; console.log(`  ${key.padEnd(24)} -> ${(d?.q ?? "catch-all").padEnd(9)} ${d?.why ?? ""}`); }

  console.log(`\n== Plan-specific PED mappings: ${finalOverrides.length} to write (${kept.length} named + ${pins.length} protective), ${redundant.length} skipped because shared routing already lands on the right question ==`);
  for (const code of Object.keys(Q)) {
    const names = kept.filter((o) => o.q === code).map((o) => o.pedName);
    if (names.length) console.log(`  ${code.padEnd(6)} ${names.join(", ")}`);
  }
  if (pins.length) { console.log(`  Protective (kept on their own question):`); for (const p of pins) console.log(`    ${p.pedName} -> ${p.q}  (${p.reason})`); }
  if (neverMap.size) console.log(`  Never mapped on this plan (its typed wording decides): ${[...neverMap].map((id) => pedById.get(id)?.canonicalName).join(", ")}`);
  if (redundant.length) console.log(`  Already correct without a mapping (not written): ${redundant.map((o) => o.pedName).join(", ")}`);
  if (missing.length) console.log(`  Not in this database's PED Library (skipped): ${missing.join("; ")}`);
  if (unprotected.length) console.log(`  Captured but cannot be pinned (no rule decides them): ${unprotected.map((h) => `${h.term} (captured by "${h.via}" -> ${h.capturedCode}; natural ${h.naturalCode})`).join("; ")}`);

  console.log(`\n== Plan-Specific Restrictions: ${restrictions.length} ==`);
  for (const r of restrictions) console.log(`  ${r.categoryKey} ${r.mode}${r.keywords.length ? ` [${r.keywords.join(", ")}]` : ""} — ${r.explanation}`);

  // Plan rules: validate with the real validators.
  console.log(`\n== ${PLAN_NAME} plan-only rules: ${opts.noRules ? "OFF (--no-rules)" : RULES.length} ==`);
  if (RULES.length) {
    const ctx = await adminContext(repos);
    ctx.plans.add(PLAN_NAME);
    for (const spec of RULES) {
      const ruleDef = ruleDefinition(spec);
      const ruleKey = `custom.${spec.suffix}`;
      const v = validateDefinition(ruleDef, "plan_rule", ctx);
      const posErr = checkPosition(ctx.ruleList, { ruleKey, stage: "plan_rule" }, spec.position);
      const reErrors = v.errors.length ? [] : await checkRegexSafety(v.regexes, ctx.aliasKeys, new Set());
      const issues = [...v.errors, ...(posErr ? [posErr] : []), ...reErrors];
      console.log(`  ${String(spec.position).padEnd(3)} ${ruleKey.padEnd(34)} ${issues.length ? "PROBLEM: " + issues.join(" | ") : "valid"}  — ${spec.clauses.map((c) => c.q).join(", ")}`);
    }
  }

  // Direct-wording hazards.
  console.log(`\n== Direct-wording matches (a typed phrase equal to a piece of a question's wording) — single words and clashes ==`);
  const chunkMap = new Map<string, string[]>();
  for (const q of QUESTIONS) {
    if (q.tag === "Umbrella") continue;
    for (let chunk of q.text.toLowerCase().split(/[/,()]|\bor\b/)) {
      chunk = chunk.replace(/^\s*\d+\.\s*/, "").replace(/[^\w\s]/g, "").trim();
      if (chunk.length > 2) chunkMap.set(chunk, [...(chunkMap.get(chunk) ?? []), q.code]);
    }
  }
  const singles = [...chunkMap.entries()].filter(([c, codes]) => !c.includes(" ") || codes.length > 1);
  console.log("  " + singles.map(([c, codes]) => `${c} (${codes.join("/")})`).join("; "));

  // ── Full-library sweep ──
  console.log(`\n== Full PED Library sweep: every condition and alias (${[...termsByPed.values()].reduce((n, t) => n + t.length, 0)} terms, ${peds.length} conditions) through the live rules ==`);
  const placement = new Map<string, Array<{ name: string; note: string; category: string }>>();
  const inconsistent: string[] = [];
  for (const p of peds) {
    const terms = termsByPed.get(p.id) ?? [p.canonicalName];
    const main = evaluate(p.canonicalName, config);
    const others = new Map<string, string[]>();
    for (const t of terms) {
      const e = evaluate(t, config);
      if (e.code !== main.code) others.set(e.code, [...(others.get(e.code) ?? []), t]);
    }
    const note = others.size ? `~(${[...others.entries()].map(([c, ts]) => `${ts.slice(0, 2).join("|")}->${c}`).join("; ")})` : "";
    if (note) inconsistent.push(`${p.canonicalName}: ${main.code}; ${[...others.entries()].map(([c, ts]) => `"${ts.slice(0, 3).join('", "')}" -> ${c}`).join("; ")}`);
    placement.set(main.code, [...(placement.get(main.code) ?? []), { name: p.canonicalName, note, category: p.categoryKey ?? "-" }]);
  }
  const order = [...Object.keys(Q).filter((c) => c !== CATCH_ALL), "OTHER", "AI", "NONE"];
  for (const code of order) {
    const list = placement.get(code);
    if (!list?.length) continue;
    const label = code === "OTHER" ? `OTHER (${CATCH_ALL} ${Q[CATCH_ALL].slice(0, 60)})` : code === "AI" ? "AI (no rule decides: the AI step answers)" : code === "NONE" ? "NOT AN AILMENT" : `${code} ${Q[code].slice(0, 60)}`;
    console.log(`\n  ${label} — ${list.length}`);
    if (code === "OTHER" || code === "AI") {
      const byCat = new Map<string, string[]>();
      for (const e of list) byCat.set(e.category, [...(byCat.get(e.category) ?? []), e.name + e.note]);
      for (const [cat, names] of byCat) console.log(`    [${cat}] ${names.join("; ")}`);
    } else console.log(`    ${list.map((e) => e.name + e.note).join("; ")}`);
  }
  const unknownCodes = [...placement.keys()].filter((c) => c.startsWith("?"));
  if (unknownCodes.length) console.log(`\n  !! results that are not one of this plan's questions: ${unknownCodes.join(", ")}`);
  console.log(`\n  Conditions whose aliases do not all land on the same question: ${inconsistent.length}`);
  for (const line of inconsistent) console.log(`    ${line}`);

  // ── Typed-word check ──
  console.log(`\n== Typed-word check (what an advisor would type) ==`);
  const withoutRules = withRules(baseSnapshot, []);
  let wrong = 0;
  for (const [term, expected] of def.typedCheck) {
    const got = evaluate(term, config);
    const ok = got.code === expected;
    if (!ok) wrong++;
    console.log(`  ${ok ? "ok " : "XX "} ${term.padEnd(30)} -> ${got.code.padEnd(6)} ${got.type.padEnd(11)} ${got.by.replace(/^(primitive|family|shield|generic|dict|custom|plan_rule)\./, "$1:")}${ok ? "" : `   (expected ${expected})`}`);
  }
  console.log(`  ${def.typedCheck.length - wrong}/${def.typedCheck.length} as expected${wrong ? `; ${wrong} differ — review above` : ""}`);
  if (RULES.length) {
    const gaps = def.typedCheck.filter(([term, expected]) => evaluate(term, config, withoutRules).code !== expected && evaluate(term, config).code === expected).map(([t]) => t);
    console.log(`  Typed words the plan-only rules fix (wrong or unanswered without them): ${gaps.length}${gaps.length ? " — " + gaps.join(", ") : ""}`);
  }

  // ── Flagged conditions: which stage decides (P0 exact wording / plan mapping, P1 category, P2 AI step, P3 fallback) ──
  const stageOf = (e: Ev) => (e.code === "AI" ? "P2 (AI step)" : e.code === "NONE" ? "not an ailment" : /primitive\.plan_override|p0_wording/.test(e.by) ? "P0" : e.code === "OTHER" ? "P3 (fallback)" : "P1");
  console.log(`\n== Flagged conditions: stage review ==`);
  for (const term of def.flagged) {
    const e = evaluate(term, config);
    console.log(`  ${term.padEnd(30)} ${stageOf(e).padEnd(14)} -> ${e.code.padEnd(6)} ${e.type.padEnd(11)} ${e.by}`);
  }

  // ── Collisions: a plan-specific mapping that contradicts what a plan-only rule decides ──
  console.log(`\n== Collision check: plan-specific mapping vs plan-only rules ==`);
  let collisions = 0;
  for (const o of finalOverrides) {
    for (const t of termsByPed.get(o.pedId) ?? []) {
      const r = evaluate(t, noOverrides);
      if (r.code === "AI" || r.code === "NONE" || r.code.startsWith("?") || r.code === wantCode(o.q) || !/^custom\./.test(r.by)) continue;
      collisions++;
      console.log(`  "${t}" (${o.pedName}): mapping says ${o.q}, rule ${r.by} says ${r.code} — the mapping wins`);
    }
  }
  console.log(`  ${collisions} collision(s)`);

  // ── Regression: do this plan's rules change any result on the existing plans? ──
  const world = await loadWorld(getDb());
  world.plans.delete(PLAN_NAME);
  const rulesWorld = { snapshot: withRules(world.snapshot, rows), plans: world.plans };
  const corpus = Array.from(new Set<string>([...world.snapshot.aliases.keys(), ...[...termsByPed.values()].flat(), ...def.typedCheck.map(([t]) => t)]));
  const planNames = [...world.plans.keys()];
  const changed = diffOutcomes(evaluateWorld(world, corpus, planNames), evaluateWorld(rulesWorld, corpus, planNames));
  console.log(`\n== Regression: existing plans, ${PLAN_NAME} rules enabled ==`);
  console.log(`  ${planNames.length} existing plans (${planNames.join(", ")}) x ${corpus.length} terms = ${planNames.length * corpus.length} lookups compared; changed results: ${changed.length}`);
  for (const c of changed.slice(0, 10)) console.log(`    ${c.plan}: "${c.term}" ${c.before.question} -> ${c.after.question}`);

  // ── Specific illness check ──
  const dbCfg = [{ planName: PLAN_NAME, specificIllnesses: def.specificIllnesses }];
  const applies = (term: string) => matchSpecificIllness(term, dbCfg).filter((m) => m.plans_applicable.includes(PLAN_NAME));
  const selfMiss = def.specificIllnesses.filter((e) => applies(e.illness).length === 0).map((e) => e.illness);
  console.log(`\n== Specific illness check ==`);
  console.log(`  Listed entries recognised when typed as written: ${def.specificIllnesses.length - selfMiss.length}/${def.specificIllnesses.length}${selfMiss.length ? `\n  NOT recognised: ${selfMiss.join("; ")}` : ""}`);
  for (const term of def.illnessCheck) {
    const hits = applies(term);
    console.log(`  ${term.padEnd(24)} ${hits.length ? `specific illness -> ${hits.map((h) => h.matched_listed_illness).join(" | ")}` : "not on this plan's list"}`);
  }
  // The November 2026 catalog entries must not reach any OTHER plan through that plan's saved list (a saved entry that
  // names a catalog condition extends the catalog match to its plan). Checked against this database's real lists.
  const newParents = new Set(MASTER_ILLNESSES.filter((d) => NOVEMBER_2026_CATALOG_IDS.includes(d.id)).map((d) => d.parent_illness));
  const otherLists = (await repos.planConfigs.list()).filter((r) => r.planName !== PLAN_NAME && !(r as { removed?: boolean }).removed).map((r) => ({ planName: r.planName, specificIllnesses: (r.specificIllnesses as Array<{ category?: string; illness: string }> | null) ?? [] }));
  const otherPlanNames = new Set(otherLists.map((l) => l.planName));
  const illnessCorpus = Array.from(new Set([...[...termsByPed.values()].flat(), ...def.illnessCheck, ...MASTER_ILLNESSES.flatMap((d) => [...d.direct_names, ...d.aliases, ...d.procedures])]));
  const leaks: string[] = [];
  for (const term of illnessCorpus) {
    for (const m of matchSpecificIllness(term, otherLists)) {
      if (!m.matched_listed_illness || !newParents.has(m.matched_listed_illness)) continue;
      for (const p of m.plans_applicable) if (otherPlanNames.has(p) && !Object.keys(MASTER_ILLNESSES.find((d) => d.parent_illness === m.matched_listed_illness)?.plan_schedules ?? {}).includes(p)) leaks.push(`${p}: "${term}" -> ${m.matched_listed_illness}`);
    }
  }
  console.log(`  New catalog entries reaching other plans through their saved lists (${otherLists.filter((l) => l.specificIllnesses.length).length} saved lists, ${illnessCorpus.length} terms): ${leaks.length}`);
  for (const l of leaks) console.log(`    ${l}`);
  // This plan's own saved list: an entry that names a catalog condition extends the whole catalog entry (all its names,
  // procedures and sub-conditions) to this plan on the Specific Illness Check page. Every such entry must be one the
  // plan's catalog schedule already includes, or the page would flag conditions the plan does not list.
  const names = (d: (typeof MASTER_ILLNESSES)[number]) => [d.parent_illness, ...d.direct_names, ...d.aliases];
  const overreach: string[] = [];
  for (const d of MASTER_ILLNESSES) {
    if (d.plan_schedules[PLAN_NAME]) continue;
    const via = def.specificIllnesses.filter((e) => names(d).some((n) => matchesPhrase(e.illness, n)));
    if (via.length) overreach.push(`"${d.parent_illness}" via ${via.map((e) => `"${e.illness}"`).join(", ")}`);
  }
  console.log(`  Catalog entries this plan's saved list would extend it to, beyond its catalog schedule: ${overreach.length}`);
  for (const o of overreach) console.log(`    ${o}`);

  if (!opts.commit) { console.log(`\nDry run only — nothing was written to ${host}.`); return; }

  // ── Commit ──
  const existing = await repos.planConfigs.get(PLAN_NAME);
  await repos.planConfigs.upsert({
    planName: PLAN_NAME,
    insurerName: def.insurerName,
    questions: QUESTIONS.map((q) => ({ text: q.text, tag: q.tag })),
    categoryMap,
    anyOther: Q[CATCH_ALL],
    hasUmbrella: def.umbrella.length > 0,
    umbrellaQuestions: def.umbrella.map((c) => Q[c]),
    specificIllnesses: def.specificIllnesses,
    overrides: null,
    disabled: existing?.disabled ?? false,
    disabledNote: existing?.disabledNote ?? null,
    removed: false,
    addedBy: def.addedBy,
  });
  for (const o of finalOverrides) {
    const before = await repos.planOverrides.get(PLAN_NAME, o.pedId);
    if (before && before.targetQuestion === Q[o.q]) continue;
    await repos.planOverrides.upsert({ planName: PLAN_NAME, pedId: o.pedId, categoryKey: null, targetQuestion: Q[o.q], reason: o.reason, addedBy: def.addedBy });
    await repos.mappingHistory.record({
      pedId: o.pedId,
      entityType: "plan_override",
      action: before ? "updated" : "added",
      previousValue: before ? { planName: PLAN_NAME, targetQuestion: before.targetQuestion, categoryKey: before.categoryKey } : null,
      newValue: { planName: PLAN_NAME, targetQuestion: Q[o.q] },
      reason: `${PLAN_NAME} onboarding: ${o.reason}.`,
      performedBy: def.addedBy,
    });
  }
  const existingRestrictions = await repos.planRestrictions.listForPlan(PLAN_NAME);
  for (const r of restrictions) {
    if (existingRestrictions.some((x) => x.categoryKey === r.categoryKey && x.mode === r.mode)) { console.log(`Restriction ${r.categoryKey} ${r.mode} already exists; left as is.`); continue; }
    await repos.planRestrictions.create({ planName: PLAN_NAME, categoryKey: r.categoryKey, mode: r.mode, keywords: r.keywords, explanation: r.explanation, isActive: true, createdBy: def.addedBy, updatedBy: def.addedBy });
  }
  for (const spec of RULES) {
    const ruleKey = `custom.${spec.suffix}`;
    if (await repos.routingRules.getByKey(ruleKey)) { console.log(`Rule ${ruleKey} already exists; left as is.`); continue; }
    const res = await createRule(repos, { suffix: spec.suffix, stage: "plan_rule", position: spec.position, planScope: PLAN_NAME, description: spec.description, definition: ruleDefinition(spec) });
    if (res.status !== 200) throw new Error(`Could not add rule ${ruleKey}: ${JSON.stringify(res.body)}`);
  }
  await bumpMappingVersionAfterApply(repos);
  console.log(`\n${existing ? "Updated" : "Added"} "${PLAN_NAME}" with ${QUESTIONS.length} questions, ${finalOverrides.length} plan-specific PED mappings, ${RULES.length} plan rules and ${def.specificIllnesses.length} specific illnesses on ${host}.`);
}

export async function runAndClose(def: PlanDefinition, opts: RunOptions): Promise<void> {
  try {
    await runPlanOnboarding(def, opts);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
