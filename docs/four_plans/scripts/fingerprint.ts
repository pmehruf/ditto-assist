/**
 * READ-ONLY. Runs docs/focused_fix/release/fingerprint.sql (row count + content hash of every public table, plus one
 * "== ALL TABLES ==" line) on the database DATABASE_URL points at — or, with --endpoint <ep-id>, on another branch of
 * the same Neon project, e.g. a backup branch. A child branch inherits its parent's roles and passwords, so only the
 * compute endpoint in the host changes. The connection string is never printed; only the host.
 *   node docs/four_plans/scripts/withStagingDb.cjs docs/four_plans/scripts/fingerprint.ts [--endpoint ep-xxxx-xxxx-xxxx]
 * A backup is a faithful copy when its "== ALL TABLES ==" line equals its parent's, run within a minute or two.
 */
import fs from "node:fs";
import postgres from "postgres";

const i = process.argv.indexOf("--endpoint");
const endpoint = i >= 0 ? process.argv[i + 1] : null;
const url = new URL(process.env.DATABASE_URL || "");
if (endpoint) {
  if (!/^ep-[a-z]+-[a-z]+-[a-z0-9]+$/.test(endpoint)) throw new Error(`Not a Neon compute endpoint id: ${endpoint}`);
  if (!/^ep-[a-z]+-[a-z]+-[a-z0-9]+/.test(url.hostname)) throw new Error("DATABASE_URL host is not a Neon compute host");
  url.hostname = url.hostname.replace(/^ep-[a-z]+-[a-z]+-[a-z0-9]+/, endpoint);
}
const query = fs.readFileSync("docs/focused_fix/release/fingerprint.sql", "utf8");

(async () => {
  console.log(`Database: ${url.host} (read-only)`);
  const sql = postgres(url.toString(), { max: 1 });
  try {
    await sql`SET default_transaction_read_only = on`;
    const rows = await sql.unsafe(query);
    for (const r of rows) console.log(`${String(r.tbl).padEnd(40)} ${String(r.row_count).padStart(8)} ${r.content_hash}`);
  } finally {
    await sql.end();
  }
})().catch((err) => {
  console.error(String(err?.message ?? err).replace(/postgres(ql)?:\/\/[^\s]+/g, "<connection string hidden>"));
  process.exitCode = 1;
});
