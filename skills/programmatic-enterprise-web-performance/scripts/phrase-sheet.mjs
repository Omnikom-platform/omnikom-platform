// Usage: node phrase-sheet.mjs <build|check|ok> <run folder> [--force]     (--help prints this and exits 0)
//   build  reads <run folder>/business.json, fills phrase-templates.json from it, writes phrases.tsv + phrases.json (refuses to overwrite a sheet unless --force: a person may have edited it)
//   check  requireSheetOk: exit 3 with "BLOCKED: no phrase sheet" or "WAIT: sheet not ok"; exit 0 when the sheet is there, unchanged since the ok
//   ok     the word "sheet ok": writes sheet-ok.json with the sheet's hash (after a person has read the sheet)
// Exit: 0 done, 2 wrong command line or no business.json or a refused sheet, 3 BLOCKED or WAIT.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { loadTemplates, intakeFromBusiness, buildSheet, writeSheet, markOk, requireSheetOk } from "./lib-phrase-sheet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USAGE = "node phrase-sheet.mjs <build|check|ok> <run folder> [--force]";

export async function main(argv) {
  const a = argv.filter((x) => !x.startsWith("--")), force = argv.includes("--force");
  if (argv.includes("--help")) { console.log("usage: " + USAGE); return 0; }
  const [verb, dir] = a;
  if (!["build", "check", "ok"].includes(verb) || !dir) { console.error("usage: " + USAGE); return 2; }
  const runDir = path.resolve(dir);
  try {
    if (verb === "build") {
      if (fs.existsSync(path.join(runDir, "phrases.tsv")) && !force) { console.error("a sheet is already there (a person may have edited it); --force writes a new one"); return 2; }
      let b; try { b = JSON.parse(fs.readFileSync(path.join(runDir, "business.json"), "utf8").replace(/^﻿/, "")); } catch (e) { console.error("no readable business.json in " + runDir + ": " + e.message); return 2; }
      const templates = loadTemplates(), producers = [];
      for (const m of templates.producers || []) producers.push((await import(pathToFileURL(path.join(HERE, m)).href)).produce);
      const sheet = buildSheet(intakeFromBusiness(b), templates, producers);
      const hash = writeSheet(runDir, sheet);
      console.log("phrase sheet: " + sheet.lines.length + " lines, " + sheet.missing.length + " MISSING, " + sheet.dropped.length + " DROPPED, hash " + hash.slice(0, 12) + "; read phrases.tsv, then: sheet ok");
      return 0;
    }
    if (verb === "ok") { const h = markOk(runDir); console.log("sheet ok: hash " + h.slice(0, 12)); return 0; }
    const lines = requireSheetOk(runDir); console.log("sheet ok: " + lines.length + " lines"); return 0;
  } catch (e) { console.log(e.message); return /^(BLOCKED|WAIT)/.test(e.message) ? 3 : 2; }
}
if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
