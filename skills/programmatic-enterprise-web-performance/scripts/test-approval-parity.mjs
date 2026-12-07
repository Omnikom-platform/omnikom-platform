// Parity test (job PLAN-APPROVAL-FILE): the approval lists exist in TWO copies, lib-approval-files.mjs (take.mjs and the run writer read it) and
// apps/dashboard/src/pages/staff/run-view.ts (the run screen reads it; the dashboard cannot import the skill's .mjs). Two copies drift: this test reads
// both (the dashboard's two object literals as text) and fails on any difference, with one line naming the key.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEW = path.resolve(HERE, "..", "..", "..", "apps", "dashboard", "src", "pages", "staff", "run-view.ts");

// the pairs of one `export const NAME ... = { ... };` literal in the TypeScript file: 'key' or "key" or key, then ':' then a quoted value
export function literalPairs(text, name) {
  const m = new RegExp("export const " + name + "\\b[^=]*=\\s*\\{([^}]*)\\}").exec(text);
  if (!m) return null;
  const out = {};
  for (const p of m[1].matchAll(/(?:'([^']+)'|"([^"]+)"|([A-Za-z_][\w-]*))\s*:\s*(?:'([^']*)'|"([^"]*)")/g)) out[p[1] ?? p[2] ?? p[3]] = p[4] ?? p[5];
  return out;
}
export function differences(name, a, b) {
  if (!a || !b) return [name + ": a copy was not found"];
  const out = [];
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!(k in a)) out.push(name + "." + k + ": only in run-view.ts (" + b[k] + ")");
    else if (!(k in b)) out.push(name + "." + k + ": only in lib-approval-files.mjs (" + a[k] + ")");
    else if (a[k] !== b[k]) out.push(name + "." + k + ": lib-approval-files.mjs says " + a[k] + ", run-view.ts says " + b[k]);
  }
  return out;
}

async function scenarios(dir) {
  const results = [], ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  const lib = await import(pathToFileURL(path.join(dir, "lib-approval-files.mjs")).href + "?" + Math.random());
  const view = fs.readFileSync(VIEW, "utf8");
  for (const name of ["APPROVAL_STEP", "APPROVAL_FILE"]) {
    const d = differences(name, lib[name], literalPairs(view, name));
    ck("parity " + name + ": run-view.ts holds the same keys and values as lib-approval-files.mjs", d.length === 0 && Object.keys(lib[name]).length >= 5, d.join(" | ") || "fewer than 5 keys");
  }
  ck("parity plan: approve-plan is signed from plan/sitemap.json in both copies", lib.APPROVAL_STEP["approve-plan"] === "plan" && lib.APPROVAL_FILE.plan === "plan/sitemap.json" && literalPairs(view, "APPROVAL_STEP")?.["approve-plan"] === "plan" && literalPairs(view, "APPROVAL_FILE")?.plan === "plan/sitemap.json", JSON.stringify([lib.APPROVAL_STEP["approve-plan"], lib.APPROVAL_FILE.plan]));
  return results;
}

const MUTANTS = [
  { name: "parity: plan dropped from the step list of lib-approval-files.mjs", patches: [{ file: "lib-approval-files.mjs", from: ', "approve-plan": "plan"', to: "" }], expect: [/^parity APPROVAL_STEP/] },
  { name: "parity: plan dropped from the file list of lib-approval-files.mjs", patches: [{ file: "lib-approval-files.mjs", from: ', plan: "plan/sitemap.json"', to: "" }], expect: [/^parity APPROVAL_FILE/] },
];
if (isMain(import.meta.url)) {
  if (process.argv.slice(2).includes("--help")) { console.log("usage: node test-approval-parity.mjs [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exitCode = await main({ label: "APPROVAL PARITY", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
}
