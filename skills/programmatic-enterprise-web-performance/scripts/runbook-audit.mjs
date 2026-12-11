// Usage: node runbook-audit.mjs --write|--check [--doc <file>]
// Generates docs/product/runbook-audit.md from CODES in collector/src/errors.mjs (one row per code). --check exits 1 naming each code with no row, each row
// with no code, and a doc that differs from the generated text. PEWP_ERRORS names errors.mjs when this script runs from a copy.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ERRORS = process.env.PEWP_ERRORS || path.resolve(here, "..", "collector", "src", "errors.mjs");
const DEFAULT_DOC = path.resolve(here, "..", "..", "..", "docs", "product", "runbook-audit.md");

export function render(CODES) {
  const head = ["# Audit engine runbook", "", "This file is generated from CODES in skills/programmatic-enterprise-web-performance/collector/src/errors.mjs by scripts/runbook-audit.mjs --write. Do not edit it by hand: edit the table, then run --write. A test fails if a code has no row here or a row has no code.", ""];
  const rows = Object.entries(CODES).map(([code, r]) => [
    "## " + code, "",
    "Meaning: " + r.meaning, "",
    "Retry can help: " + (r.retry ? "yes" : "no"), "",
    "Likely causes, in order:", ...r.causes.map((c, i) => (i + 1) + ". " + c), "",
    "Confirm: " + r.confirm, "",
    "Fix: " + r.fix, "",
  ].join("\n"));
  return head.join("\n") + "\n" + rows.join("\n");
}

export function problems(CODES, text) {
  const have = [...text.matchAll(/^## (\S+)$/gm)].map((m) => m[1]);
  const out = [];
  for (const c of Object.keys(CODES)) if (!have.includes(c)) out.push("code " + c + " has no row in the runbook");
  for (const h of have) if (!Object.hasOwn(CODES, h)) out.push("row " + h + " names no code");
  if (!out.length && text !== render(CODES)) out.push("the runbook differs from the table: run runbook-audit.mjs --write");
  return out;
}

if (isMain(import.meta.url)) {
  const A = process.argv.slice(2);
  const doc = A.includes("--doc") ? path.resolve(A[A.indexOf("--doc") + 1]) : DEFAULT_DOC;
  const { CODES } = await import(pathToFileURL(ERRORS).href);
  if (A.includes("--write")) {
    fs.mkdirSync(path.dirname(doc), { recursive: true });
    fs.writeFileSync(doc, render(CODES));
    console.log("wrote " + doc + " (" + Object.keys(CODES).length + " rows)");
  } else if (A.includes("--check")) {
    const text = fs.existsSync(doc) ? fs.readFileSync(doc, "utf8") : "";
    const p = problems(CODES, text);
    for (const x of p) console.log("RUNBOOK: " + x);
    if (p.length) process.exit(1);
    console.log("RUNBOOK ok: " + Object.keys(CODES).length + " rows");
  } else { console.log("usage: node runbook-audit.mjs --write|--check [--doc <file>]"); process.exit(2); }
}
