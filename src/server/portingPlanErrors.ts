/**
 * True when a query failed because the porting_plan_options table is missing
 * (migration 0091 not applied, as on production). Drizzle wraps the driver
 * error ("Failed query: ..."), so the Postgres "relation ... does not exist"
 * (code 42P01) is on err.cause: walk the cause chain.
 */
export function isMissingPortingPlanTable(err: unknown): boolean {
  let e: any = err;
  for (let i = 0; e && i < 5; e = e.cause, i++) {
    const msg = String(e?.message ?? "");
    if (e?.code === "42P01" || (/porting_plan_options/.test(msg) && /does not exist/.test(msg))) return true;
  }
  return false;
}
