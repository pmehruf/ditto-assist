const fs = require("fs");
const A = require("../backup/routes_before.json"), B = require("../backup/routes_after.json");
const d = require("../backup/dump_before.json");
const short = (p) => p.replace("Activ Fit Preferred", "AFP").replace("Activ One Max", "ONE").replace("Care Supreme V2", "CS2").replace("Optima Secure", "OPT").replace("Reassure 2.0", "REA").replace("Aspire", "ASP");
const peds = new Map(d.peds.map((p) => [p.id, p]));
const canonical = new Set(d.peds.filter((p) => p.mergedIntoId == null).map((p) => p.canonicalName));
const removedUS = new Set(["Aplastic anemia","Goiter","Gynecomastia","Hemochromatosis","Hemophilia","Iron deficiency anemia","Pheochromocytoma","Polycythemia vera","Sickle cell anemia","Thalassemia","Transient ischemic attack"]);
const aliasNonCanon = new Set(d.aliases.filter((a) => peds.get(a.pedId) && a.aliasText !== peds.get(a.pedId).canonicalName).map((a) => a.aliasText));
const route = (s) => s.split(" | ")[0];
const rows = [];
for (const k of Object.keys(A.routes)) {
  const [term, plan] = k.split("||"); const a = A.routes[k], b = B.routes[k];
  const kind = removedUS.has(term) ? "US duplicate condition (retired)" : aliasNonCanon.has(term) && !canonical.has(term) ? "removed alias" : canonical.has(term) ? "canonical name" : "extra typed";
  if (b === undefined) { rows.push({ term, plan, kind: kind + " (no longer a lookup key)", before: a, after: "(typed text now resolves by rules/AI: see after-run)" }); continue; }
  rows.push({ term, plan, kind, before: a, after: b });
}
// extra typed terms exist in both runs so b is defined; removed alias terms are also in extra? no -> handle by terms present only in A
const onlyA = new Set(); for (const k of Object.keys(A.routes)) if (!(k in B.routes)) onlyA.add(k.split("||")[0]);
console.log("terms before", A.terms, "after", B.terms, "terms dropped from key set", onlyA.size);
const changed = rows.filter((r) => r.after !== undefined && route(r.before) !== route(r.after));
const by = {}; changed.forEach((r) => { by[r.kind] = (by[r.kind] || 0) + 1; });
console.log("route changes among terms present in both runs:", changed.length, JSON.stringify(by));
fs.writeFileSync("docs/focused_fix/backup/diff_changed.json", JSON.stringify(changed));
// canonical-name changes grouped
const canon = changed.filter((r) => r.kind === "canonical name");
const grp = {}; canon.forEach((r) => { const key = short(r.plan) + ": " + route(r.before) + " -> " + route(r.after); (grp[key] = grp[key] || []).push(r.term); });
for (const [k, v] of Object.entries(grp).sort((a, b) => b[1].length - a[1].length)) console.log(k.padEnd(28), v.length, v.slice(0, 6).join("; ") + (v.length > 6 ? " ..." : ""));
fs.writeFileSync("docs/focused_fix/backup/dropped_terms.json", JSON.stringify([...onlyA]));
