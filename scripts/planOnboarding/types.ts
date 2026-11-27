/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The shape of one plan's onboarding definition (see runner.ts). Same building blocks as
 * scripts/addActivYuvaPlan.ts (23 Nov 2026), written as data so several plans share one tested runner.
 */

export type Tag = "Specific" | "Umbrella" | "Catch-all";

/** A set of PED Library conditions (canonical names) that belong to one question of this plan. */
export interface Group {
  /** Question code, or the plan's catch-all code. */
  q: string;
  /** Plain-language reason; stored with the mapping and shown in Mapping Control → History. */
  why: string;
  peds: string[];
}

/** Conditions found by a pattern on their canonical name instead of being listed one by one. */
export interface NamePattern {
  re: RegExp;
  /** Canonical names matching this are skipped (checked after `re`). */
  exclude?: RegExp;
  q: string;
  why: string;
}

/** One clause of a plan-only routing rule: typed wording -> a question ("OTHER" = the plan's catch-all). */
export interface RuleClauseSpec {
  re: RegExp;
  not?: RegExp;
  q: string;
  why: string;
}

export interface RuleSpec {
  /** Rule key is `custom.<suffix>`. */
  suffix: string;
  /** plan_rule band 30–99; must be free in the target database (the dry run checks). */
  position: number;
  description: string;
  clauses: RuleClauseSpec[];
}

export interface PlanDefinition {
  planName: string;
  insurerName: string;
  /** Written to plan_configs.addedBy, plan_overrides.addedBy and the history rows (Mapping Control → History). */
  addedBy: string;
  /** Question code -> wording copied verbatim from the owner's sheet, in journey order. */
  questions: Record<string, string>;
  catchAll: string;
  umbrella: string[];
  /** Every live category -> the question that covers the WHOLE category, or null (the catch-all). */
  categoryDecisions: Record<string, { q: string | null; why: string }>;
  groups: Group[];
  /** Canonical names written even where shared routing already agrees. */
  forceKeep?: string[];
  /** Canonical names that must never get a plan-specific mapping (not from a group, the category safety net or a
   * protective pin), so the shared routing and this plan's rules decide them by the typed wording. Needed for a
   * condition that owns a short, common alias (e.g. "Type 2 diabetes mellitus" owns "Diabetes"): any mapping on it would
   * also capture every longer input containing that word. */
  neverMap?: string[];
  namePatterns?: NamePattern[];
  rules: RuleSpec[];
  /** Plan-Specific Restrictions (plan_restrictions rows, editable later in Plan Management), e.g. the benign-growth
   * "block category" switch that sends benign growths to the catch-all on a plan whose question asks about cancer only. */
  restrictions?: Array<{ categoryKey: string; mode: "require_keywords" | "exclude_keywords" | "block_category"; keywords: string[]; explanation: string }>;
  /** One entry per listed condition (plan_configs.specificIllnesses). */
  specificIllnesses: Array<{ category: string; illness: string }>;
  /** Words an advisor would type, checked against the specific illness list. */
  illnessCheck: string[];
  /** Typed word -> expected question code, "OTHER" (catch-all), "AI" or "NONE" (not an ailment). */
  typedCheck: Array<[string, string]>;
  /** Terms whose deciding stage is printed (P0 / P1 / P2 / P3) for the owner's review. */
  flagged: string[];
  /** Owner decisions this definition depends on, in plain language, with the value currently used. */
  ownerCalls: string[];
}
