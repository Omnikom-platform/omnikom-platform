// phrase-map.mjs: the first page map of one client (FIRST-PAGE-MAP).
// Usage: node phrase-map.mjs <pewp folder> [--client <board.json>] [--write] [--json]
// Prints the cells per status and the open gaps per department. Writes <pewp>/research/phrase-map.json only with --write; it never changes any other file.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { fileURLToPath } from "node:url";
import { buildPhraseMap, readPhraseFiles, readContract, isNationalClient, STATUSES, DEPTS } from "./lib-phrase-map.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const rj = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

export function phraseMapOf(pewp, { board = null, host = null } = {}) {
  const contract = readContract(here), business = rj(path.join(pewp, "business.json")) ?? rj(path.join(pewp, "approved", "business.json"));
  const bj = board ? rj(board) : null;
  const h = host ?? bj?.host ?? path.basename(path.dirname(path.resolve(pewp)));
  return buildPhraseMap({ files: readPhraseFiles(pewp, contract), contract, business, client: { host: h, national: isNationalClient(bj) }, now: new Date().toISOString() });
}

export function summaryOf(pm) {
  const L = ["phrases " + pm.phrases.length + " (money " + pm.phrases.filter((p) => p.money).length + "), client " + pm.client.host + (pm.client.national ? " (national)" : " (local)"), "", "cells per status"];
  for (const s of STATUSES) L.push("  " + s.padEnd(20) + " " + pm.counts[s]);
  L.push("", "open gaps per department (gap groups, cells, known gaps)");
  for (const d of DEPTS) L.push("  " + d.padEnd(16) + " " + pm.byDept[d].gaps + " gaps, " + pm.byDept[d].cells + " cells, " + pm.byDept[d].known + " known");
  L.push("", "run steps that fill the MISSING 'step not run' cells: " + (pm.steps.join(", ") || "none"));
  return L.join("\n");
}

if (isMain(import.meta.url)) {
  const A = process.argv.slice(2), ci = A.indexOf("--client"), pewp = A.find((a, i) => !a.startsWith("--") && i !== ci + 1 || (ci < 0 && !a.startsWith("--")));
  if (!pewp || A.includes("--help")) { console.log("usage: node phrase-map.mjs <pewp folder> [--client <board.json>] [--write] [--json]"); process.exit(pewp ? 0 : 2); }
  const pm = phraseMapOf(path.resolve(pewp), { board: A.includes("--client") ? A[A.indexOf("--client") + 1] : null });
  if (A.includes("--write")) { const out = path.join(path.resolve(pewp), "research", "phrase-map.json"); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(pm, null, 1)); console.log("wrote research/phrase-map.json"); }
  console.log(A.includes("--json") ? JSON.stringify({ counts: pm.counts, byDept: pm.byDept, steps: pm.steps }, null, 1) : summaryOf(pm));
}
