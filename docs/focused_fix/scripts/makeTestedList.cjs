// Builds docs/focused_fix/release/tested_alias_removals.json: the exact alias rows that apply.ts removed in the
// staging test (21 Nov 2026), recomputed from the staging before-file with apply.ts's own selection rules, and
// cross-checked against the staging commit log. Read-only on the database (it never connects); writes one file.
//   node docs/focused_fix/scripts/makeTestedList.cjs
const fs = require("fs"), crypto = require("crypto");
const SRC = "docs/focused_fix/backup/dump_before.json";
const OUT = "docs/focused_fix/release/tested_alias_removals.json";
const raw = fs.readFileSync(SRC);
const d = JSON.parse(raw.toString("utf8"));
// identical to apply.ts
const PAIRS = [
  ["Aplastic anaemia", "Aplastic anemia"], ["Goitre", "Goiter"], ["gynaecomastia", "Gynecomastia"], ["Haemochromatosis", "Hemochromatosis"],
  ["Haemophilia", "Hemophilia"], ["Iron deficiency anaemia", "Iron deficiency anemia"], ["Phaeochromocytoma", "Pheochromocytoma"],
  ["Polycythaemia vera", "Polycythemia vera"], ["Sickle cell anaemia", "Sickle cell anemia"], ["Thalassaemia", "Thalassemia"],
  ["Transient ischaemic attack", "Transient ischemic attack"],
];
const KEEP_UK_ALIASES = new Set(["coeliac disease", "coeliac enteropathy"]);
const byName = new Map(d.peds.filter((p) => p.mergedIntoId == null).map((p) => [p.canonicalName.toLowerCase(), p]));
const pedById = new Map(d.peds.map((p) => [p.id, p]));
const need = (n) => { const p = byName.get(n.toLowerCase()); if (!p) throw new Error("PED not found: " + n); return p; };
const out = []; const usIds = new Set();
for (const [, usName] of PAIRS) {
  const us = need(usName);
  for (const a of d.aliases.filter((x) => x.pedId === us.id)) { out.push({ step: "us-duplicate", id: a.id, pedId: a.pedId, aliasText: a.aliasText, pedName: us.canonicalName }); usIds.add(a.id); }
}
for (const a of d.aliases) {
  const p = pedById.get(a.pedId);
  if (p && p.mergedIntoId == null && a.aliasText !== p.canonicalName && !KEEP_UK_ALIASES.has(a.aliasText.toLowerCase()) && !usIds.has(a.id))
    out.push({ step: "non-canonical", id: a.id, pedId: a.pedId, aliasText: a.aliasText, pedName: p.canonicalName });
}
out.sort((x, y) => x.id - y.id);
const counts = { "us-duplicate": out.filter((x) => x.step === "us-duplicate").length, "non-canonical": out.filter((x) => x.step === "non-canonical").length, total: out.length };

// cross-check against the staging commit log written by apply.ts --commit on 21 Nov
const log = fs.readFileSync("docs/focused_fix/backup/apply_commit.log", "utf8");
const logged = Number((log.match(/removing (\d+) non-canonical aliases/) || [])[1]);
const loggedUs = [...log.matchAll(/US aliases removed: (.*)$/gm)].flatMap((m) => m[1].split(", ").map((s) => s.trim()).filter(Boolean)).sort();
const mineUs = out.filter((x) => x.step === "us-duplicate").map((x) => x.aliasText).sort();
if (logged !== counts["non-canonical"]) throw new Error(`non-canonical count ${counts["non-canonical"]} differs from the staging log (${logged})`);
if (JSON.stringify(loggedUs) !== JSON.stringify(mineUs)) throw new Error(`US-duplicate aliases differ from the staging log:\n log: ${loggedUs}\n now: ${mineUs}`);

const doc = {
  purpose: "Owner decision D1 = A (22 Nov 2026): in production, apply.ts removes an alias only if the same row (id, condition id, exact text) is in this list - the aliases the staging test removed on 21 Nov 2026. Anything else is left in place.",
  source: { file: SRC, sha256: crypto.createHash("sha256").update(raw).digest("hex"), takenAt: d.at, mappingVersion: d.version },
  crossCheckedWith: "docs/focused_fix/backup/apply_commit.log (staging commit run): same non-canonical count and same US-duplicate aliases",
  counts,
  aliases: out,
};
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + "\n");
console.log("wrote", OUT, JSON.stringify(counts), "| cross-check with the staging log: OK");
console.log("SHA-256", crypto.createHash("sha256").update(fs.readFileSync(OUT)).digest("hex"));
