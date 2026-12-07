/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { AsyncLocalStorage } from "node:async_hooks";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof drizzle<typeof schema>>;

/**
 * Driver-agnostic Drizzle database type. Repositories are typed against
 * this instead of `Db` so the exact same repository class works against
 * the real postgres-js connection in production (`Db`, from `getDb()`) and
 * the in-process PGlite connection in tests (`TestDb`, from
 * `testUtils.ts#createTestDb()`) — the two use different
 * `PgQueryResultHKT` implementations under the hood, which `Db` alone
 * doesn't accept.
 */
export type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema>;

let _sql: ReturnType<typeof postgres> | null = null;
let _db: Db | null = null;

/**
 * Mapping-change scope (Phase 3B-i): while an admin mapping write runs inside
 * `createMappingGate`, every `getDb()` call made by that request resolves to the
 * gate's transaction, so the route's own logic can be previewed and rolled back
 * (or applied atomically) without being rewritten. Other requests are unaffected.
 */
export const dbScope = new AsyncLocalStorage<{ db: AnyDb; afterCommit: Array<() => void> }>();

/**
 * Runs `fn` now, or — inside a mapping-change transaction — only after that transaction COMMITS.
 * In-process side effects (caches) must go through this so a preview or a refused/rolled-back change
 * leaves nothing behind outside the database.
 */
export function runAfterCommit(fn: () => void): void {
  const scope = dbScope.getStore();
  if (scope) scope.afterCommit.push(fn);
  else fn();
}

/**
 * Lazily-initialized singleton Postgres connection + Drizzle client, used by
 * server.ts / API routes in production. Requires DATABASE_URL to be set
 * (a standard Postgres connection string, e.g. from Neon/Supabase/RDS).
 *
 * Tests do NOT use this — see src/server/db/testUtils.ts, which spins up an
 * in-process PGlite instance instead so the DAL can be unit tested without a
 * real network connection.
 */
export function getDb(): Db {
  const scoped = dbScope.getStore();
  if (scoped) return scoped.db as unknown as Db;
  if (!_db) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "DATABASE_URL environment variable is required to connect to the database. " +
          "See .env.example for the expected format."
      );
    }
    // idle_timeout: close a pooled connection after 20 idle seconds. The
    // database host drops idle connections on its side, and reusing one it
    // has already dropped failed the next query with "read ECONNRESET"
    // (seen in production logs on 30 Nov 2026 and in local testing).
    _sql = postgres(connectionString, { max: 10, idle_timeout: 20 });
    _db = drizzle(_sql, { schema });
  }
  return _db;
}

/** For graceful shutdown (e.g. process signal handlers) and test teardown. */
export async function closeDb(): Promise<void> {
  if (_sql) {
    await _sql.end();
    _sql = null;
    _db = null;
  }
}
