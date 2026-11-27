import dotenv from "dotenv";
import { getDb, closeDb } from "../../../src/server/db/client.js";
import { createRepositories } from "../../../src/server/db/repositories/index.js";
dotenv.config();
(async () => {
  const repos = createRepositories(getDb());
  const rows: any[] = await repos.pedSuggestions.list();
  const terms = ["ischemic","ischaemic","anemia","anaemia","hemophilia","haemophilia","goiter","goitre","hemochromatosis","haemochromatosis","pheochromocytoma","phaeochromocytoma","polycythemia","polycythaemia","thalassemia","thalassaemia","gynecomastia","gynaecomastia"];
  console.log("directory rows", rows.length, Object.keys(rows[0] ?? {}).join(","));
  for (const r of rows) if (terms.some((t) => r.term.toLowerCase().includes(t))) console.log(r.id, r.term, r.category ?? "-");
})().finally(() => closeDb());
