// Runs one script against STAGING, with DATABASE_URL taken from the project's .env (the staging Neon database).
// The connection string is never printed; only its host. Refuses unless the host is staging's compute
// (ep-billowing-tree-aozzcai1), so a production connection can never slip in by accident.
//   node docs/four_plans/scripts/withStagingDb.cjs <script.ts> [args...]
// ENV_FILE=<path to .env> overrides where the .env is read from (a git worktree has no .env of its own).
// The scripts' own `dotenv.config()` does not override an already-set DATABASE_URL, so they connect to staging.
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const dotenv = require("dotenv");
const STAGING_HOST_PREFIX = "ep-billowing-tree-aozzcai1";
const root = path.resolve(__dirname, "../../..");
const envFile = process.env.ENV_FILE || path.join(root, ".env");
if (!fs.existsSync(envFile)) { console.error(`[withStagingDb] no .env at ${envFile} (set ENV_FILE)`); process.exit(2); }
const url = dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL;
if (!url) { console.error(`[withStagingDb] no DATABASE_URL in ${envFile}`); process.exit(2); }
const host = new URL(url).host;
if (!host.startsWith(STAGING_HOST_PREFIX)) { console.error(`[withStagingDb] refusing: ${host} is not the staging database`); process.exit(2); }
const [script, ...args] = process.argv.slice(2);
if (!script) { console.error("[withStagingDb] usage: node withStagingDb.cjs <script.ts> [args...]"); process.exit(2); }
console.log(`[withStagingDb] STAGING database ${host} — running ${script} ${args.join(" ")}`.trim());
const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args], { cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
process.exit(r.status ?? 1);
