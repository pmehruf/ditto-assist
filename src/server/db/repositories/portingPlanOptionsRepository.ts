/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { and, asc, eq, sql } from "drizzle-orm";
import type { AnyDb } from "../client.js";
import { portingPlanOptions, type PortingPlanOptionRow } from "../schema.js";

export type PortingPlanListType = "current" | "porting";
export const PORTING_PLAN_LIST_TYPES: readonly PortingPlanListType[] = ["current", "porting"];
export const PORTING_PLAN_NAME_MAX = 120;

export class PortingPlanNameTakenError extends Error {}

/** Trims and collapses inner spaces; returns "" when nothing usable is left. */
export function cleanPlanName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, PORTING_PLAN_NAME_MAX) : "";
}

/**
 * Data Access Layer for `porting_plan_options` — Porting Assist's editable
 * plan-name dropdowns. Names only: nothing here feeds the calculation.
 */
export class PortingPlanOptionsRepository {
  constructor(private readonly db: AnyDb) {}

  async list(includeHidden = false): Promise<PortingPlanOptionRow[]> {
    const q = this.db.select().from(portingPlanOptions);
    const rows = includeHidden ? await q : await q.where(eq(portingPlanOptions.active, true));
    return rows.sort((a, b) => a.listType.localeCompare(b.listType) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  private async nameTaken(listType: PortingPlanListType, name: string, exceptId?: number): Promise<boolean> {
    const rows = await this.db
      .select({ id: portingPlanOptions.id })
      .from(portingPlanOptions)
      .where(and(eq(portingPlanOptions.listType, listType), sql`lower(${portingPlanOptions.name}) = lower(${name})`));
    return rows.some((r) => r.id !== exceptId);
  }

  /** Adds a plan to the end of a list. A hidden plan with the same name is shown again instead. */
  async add(listType: PortingPlanListType, name: string, updatedBy: string): Promise<PortingPlanOptionRow> {
    const [existing] = await this.db
      .select()
      .from(portingPlanOptions)
      .where(and(eq(portingPlanOptions.listType, listType), sql`lower(${portingPlanOptions.name}) = lower(${name})`));
    if (existing) {
      if (existing.active) throw new PortingPlanNameTakenError(`"${existing.name}" is already in this list.`);
      const [row] = await this.db
        .update(portingPlanOptions)
        .set({ active: true, name, updatedBy, updatedAt: new Date() })
        .where(eq(portingPlanOptions.id, existing.id))
        .returning();
      return row;
    }
    const [{ max }] = await this.db
      .select({ max: sql<number>`coalesce(max(${portingPlanOptions.sortOrder}), 0)` })
      .from(portingPlanOptions)
      .where(eq(portingPlanOptions.listType, listType));
    const [row] = await this.db
      .insert(portingPlanOptions)
      .values({ listType, name, sortOrder: Number(max) + 10, updatedBy })
      .returning();
    return row;
  }

  async update(id: number, changes: { name?: string; active?: boolean }, updatedBy: string): Promise<PortingPlanOptionRow | undefined> {
    const [current] = await this.db.select().from(portingPlanOptions).where(eq(portingPlanOptions.id, id));
    if (!current) return undefined;
    if (changes.name !== undefined && (await this.nameTaken(current.listType as PortingPlanListType, changes.name, id))) {
      throw new PortingPlanNameTakenError(`"${changes.name}" is already in this list.`);
    }
    const [row] = await this.db
      .update(portingPlanOptions)
      .set({ ...changes, updatedBy, updatedAt: new Date() })
      .where(eq(portingPlanOptions.id, id))
      .returning();
    return row;
  }

  async listOrdered(listType: PortingPlanListType): Promise<PortingPlanOptionRow[]> {
    return this.db
      .select()
      .from(portingPlanOptions)
      .where(and(eq(portingPlanOptions.listType, listType), eq(portingPlanOptions.active, true)))
      .orderBy(asc(portingPlanOptions.sortOrder), asc(portingPlanOptions.name));
  }
}
