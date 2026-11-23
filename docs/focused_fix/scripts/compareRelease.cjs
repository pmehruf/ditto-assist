// Compares an unpacked Cloud Run source archive (the live release) with the git project, file by file, using git blob hashes.
// Read-only. Never opens .env* files.   node docs/focused_fix/scripts/compareRelease.cjs <unpacked-release-dir> [commitA] [commitB]
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execSync } = require("child_process");
const root = process.argv[2]; const A = process.argv[3] || "HEAD"; const B = process.argv[4] || "3307a7a";
const SKIP_DIR = /^(\.claude|backups|data|assets|training-guide-images|node_modules|dist|\.git)(\/|$)/;
const lsTree = (c) => new Map(execSync(`git ls-tree -r ${c}`, { maxBuffer: 1 << 27 }).toString().split("\n").filter(Boolean).map((l) => { const [meta, p] = l.split("\t"); return [p, meta.split(" ")[2]]; }));
const treeA = lsTree(A), treeB = lsTree(B);
const blob = (buf) => crypto.createHash("sha1").update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest("hex");
const hashes = (buf) => { const h = [blob(buf)]; if (buf.includes(13)) h.push(blob(Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1"))); return h; };
const files = []; (function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + "/" + e.name : e.name; if (SKIP_DIR.test(r)) continue; if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push(r); } })(root, "");
const res = { same_as_current: [], only_differs_by_post_release_commits: [], differs_from_current_and_from_release_commit: [], in_release_not_in_current_git: [], env_files_not_opened: [] };
for (const r of files) {
  if (/(^|\/)\.env/.test(r)) { res.env_files_not_opened.push(r); continue; }
  const h = hashes(fs.readFileSync(path.join(root, r)));
  const a = treeA.get(r), b = treeB.get(r);
  if (a && h.includes(a)) res.same_as_current.push(r);
  else if (b && h.includes(b)) res.only_differs_by_post_release_commits.push(r);
  else if (a || b) res.differs_from_current_and_from_release_commit.push(r);
  else res.in_release_not_in_current_git.push(r);
}
const inGitNotRelease = [...treeA.keys()].filter((p) => !SKIP_DIR.test(p) && !files.includes(p) && !/(^|\/)\.env/.test(p));
console.log(JSON.stringify({ release_files_compared: files.length, counts: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.length])), in_current_git_not_in_release: inGitNotRelease.length }, null, 1));
for (const k of ["only_differs_by_post_release_commits", "differs_from_current_and_from_release_commit", "env_files_not_opened"]) console.log("\n" + k + ":\n  " + res[k].join("\n  "));
console.log("\nin_release_not_in_current_git (first 60):\n  " + res.in_release_not_in_current_git.slice(0, 60).join("\n  "));
console.log("\nin_current_git_not_in_release (first 40):\n  " + inGitNotRelease.slice(0, 40).join("\n  "));
fs.writeFileSync(path.join("docs/focused_fix/release", "live_release_comparison.json"), JSON.stringify({ archive: "gs://run-sources-gen-lang-client-0626170274-asia-south1/services/ditto-assist/1794124490.547337-b9927bd519804be68216be4dcbbdc102.zip (live revision ditto-assist-00135-6bv, uploaded 8 Nov 2026 13:26 IST)", compared_with: { current: A, release_commit_guess: B }, ...res, in_current_git_not_in_release: inGitNotRelease }, null, 1));
