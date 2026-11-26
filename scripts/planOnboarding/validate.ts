/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Checks a plan definition for mistakes that would otherwise only show up as odd routing (unknown question codes,
 * contradictions, duplicates). No database access, so the unit tests use it too.
 */
import { normalizeText } from "../../src/mapping/helpers.js";
import type { PlanDefinition } from "./types.js";

export function validatePlanDefinition(def: PlanDefinition): string[] {
  const errors: string[] = [];
  const codes = new Set(Object.keys(def.questions));
  // JavaScript lists whole-number keys ("2", "3") before every other key, whatever order they were written in, so such a
  // code would silently move its question to the front of the stored list — and rules pick the FIRST matching question.
  for (const code of codes) if (/^\d+$/.test(code)) errors.push(`question code "${code}" is a whole number, which JavaScript reorders; use e.g. "Q${code}"`);
  const known = (q: string, where: string) => { if (!codes.has(q)) errors.push(`${where}: unknown question code "${q}"`); };
  known(def.catchAll, "catchAll");
  def.umbrella.forEach((c) => known(c, "umbrella"));
  if (def.umbrella.includes(def.catchAll)) errors.push("the catch-all cannot also be an umbrella question");
  for (const [k, d] of Object.entries(def.categoryDecisions)) if (d.q) known(d.q, `category ${k}`);
  for (const [k, d] of Object.entries(def.categoryDecisions)) if (d.q && def.umbrella.includes(d.q)) errors.push(`category ${k} points at an umbrella question`);
  for (const g of def.groups) known(g.q, `group "${g.why.slice(0, 40)}"`);
  for (const g of def.groups) if (def.umbrella.includes(g.q)) errors.push(`group "${g.why.slice(0, 40)}" points at an umbrella question`);
  for (const p of def.namePatterns ?? []) known(p.q, `name pattern ${p.re}`);
  for (const r of def.rules) for (const c of r.clauses) if (c.q !== "OTHER") known(c.q, `rule ${r.suffix}`);
  for (const r of def.rules) if (!Number.isInteger(r.position) || r.position < 30 || r.position > 99) errors.push(`rule ${r.suffix}: position ${r.position} is outside the plan-rule band 30–99`);
  for (const [t, q] of def.typedCheck) if (!["OTHER", "AI", "NONE"].includes(q)) known(q, `typed check "${t}"`);
  const texts = Object.values(def.questions).map((t) => normalizeText(t));
  if (new Set(texts).size !== texts.length) errors.push("two questions have the same wording");
  const keys = def.rules.map((r) => r.suffix);
  if (new Set(keys).size !== keys.length) errors.push("two rules share a key");
  const positions = def.rules.map((r) => r.position);
  if (new Set(positions).size !== positions.length) errors.push("two rules share a position");
  // A condition named in two groups for different questions is a contradiction; the first one would silently win.
  const firstQ = new Map<string, string>();
  for (const g of def.groups) for (const n of g.peds) {
    const k = n.trim().toLowerCase();
    if (firstQ.has(k) && firstQ.get(k) !== g.q) errors.push(`"${n}" is in two groups (${firstQ.get(k)} and ${g.q})`);
    else firstQ.set(k, g.q);
  }
  for (const n of def.neverMap ?? []) if (firstQ.has(n.trim().toLowerCase())) errors.push(`"${n}" is both in a group and in neverMap`);
  const illnesses = def.specificIllnesses.map((s) => s.illness.trim().toLowerCase());
  if (new Set(illnesses).size !== illnesses.length) errors.push("a specific illness is listed twice");
  return errors;
}
