// Runs one release script against PRODUCTION, with DATABASE_URL taken from .env.production.yaml — the connection the
// live app itself uses (the deploy reads the same file). The connection string is never printed; only its host.
// Refuses unless the host is production's compute (ep-crimson-meadow-aorbqc5b).
//   node docs/focused_fix/release/withProdDb.cjs <script.ts> [args...]
// The scripts' own `dotenv.config()` does not override an already-set DATABASE_URL, so they connect to production.
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const PROD_HOST_PREFIX = "ep-crimson-meadow-aorbqc5b";
const root = path.resolve(__dirname, "../../..");
const line = fs.readFileSync(path.join(root, ".env.production.yaml"), "utf8").split(/\r?\n/).find((l) => /^DATABASE_URL\s*:/.test(l));
if (!line) { console.error("[withProdDb] no DATABASE_URL in .env.production.yaml"); process.exit(2); }
let url = line.replace(/^DATABASE_URL\s*:\s*/, "").trim();
if (/^(".*"|'.*')$/.test(url)) url = url.slice(1, -1);
const host = new URL(url).host;
if (!host.startsWith(PROD_HOST_PREFIX)) { console.error(`[withProdDb] refusing: ${host} is not the production database`); process.exit(2); }
const [script, ...args] = process.argv.slice(2);
if (!script) { console.error("[withProdDb] usage: node withProdDb.cjs <script.ts> [args...]"); process.exit(2); }
console.log(`[withProdDb] PRODUCTION database ${host} — running ${script} ${args.join(" ")}`.trim());
const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args], { cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
process.exit(r.status ?? 1);
