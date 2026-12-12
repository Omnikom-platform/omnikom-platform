// lib-google-warm-guard.mjs -- PROFILE-WARM: no .mjs starts a browser for a google.com page except the warm launcher (OWNER 03:21 via HEAD 03:27).
// findViolations(root, allow, { launcher }) scans the repo's .mjs files (tests, node_modules and icm skipped). Two rules:
//   R1 a file that spawns msedge/chrome and names a google.com page (not gemini.google.com) is a violation;
//   R2 a file that imports patchright/playwright and opens a google.com page (goto / a URL) is a violation.
import fs from "node:fs";
import path from "node:path";

export const LAUNCHER = "skills/programmatic-enterprise-web-performance/collector/src/us-browser-reader.mjs";
// every entry: a file that may name a google.com page and start a browser, and why
export const ALLOW = [
  { file: "docs/advisor/r1/verify-quotes.mjs", reason: "not part of the engine, never run by a job (a one-off check of quotes in vendor docs)" },
  { file: "docs/advisor/r2/snippets.mjs", reason: "not part of the engine, never run by a job (a one-off fetch of vendor doc snippets)" },
  { file: "skills/programmatic-enterprise-web-performance/scripts/vantage.mjs", reason: "starts its own Edge for the google.com home page (vantage sessions); NOT moved to the warm launcher by PROFILE-WARM, a follow-up job" },
];
// hosts the rule does not cover
export const OUT_OF_SCOPE = [{ host: "gemini.google.com", reason: "the Gemini web app is an AI engine read by ai-ask in the owner's own signed-in Edge, not a Google search read" }];

const SKIP_DIR = new Set(["node_modules", ".git", "icm", "archive", "film", ".tools", ".secrets"]);
const isTest = (rel) => /(^|\/)(test|tests|__fixtures__)\//.test(rel) || /(^|\/)test-[^/]*\.mjs$/.test(rel) || /\.test\.mjs$/.test(rel);
const GOOGLE_PAGE = /https?:\/\/(?!gemini\.google\.com)(?:[\w-]+\.)*google\.com(?![\w.-])/i;   // any google.com host except gemini (named out of scope above)
const BROWSER_START = (c) => /child_process/.test(c) && /msedge|chrome\.exe|\bchromium\b|CHROME_BIN/i.test(c);   // the file runs processes and names a browser
const BROWSER_LIB = /from\s*['"](?:patchright|playwright)(?:-core)?['"]|require\(['"](?:patchright|playwright)/;
function walk(dir, root, out) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(path.join(dir, e.name), root, out); continue; }
    if (!e.name.endsWith(".mjs")) continue;
    out.push(path.relative(root, path.join(dir, e.name)).split(path.sep).join("/"));
  }
  return out;
}
export function findViolations(root, allow = ALLOW, { launcher = LAUNCHER } = {}) {
  const ok = new Set(allow.map((a) => a.file));
  const out = [];
  for (const rel of walk(root, root, [])) {
    if (rel === launcher || ok.has(rel) || isTest(rel)) continue;
    let src; try { src = fs.readFileSync(path.join(root, rel), "utf8"); } catch { continue; }
    const code = src.split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
    if (!GOOGLE_PAGE.test(code)) continue;
    if (BROWSER_START(code)) out.push({ file: rel, rule: "R1 starts a browser for a google.com page" });
    else if (BROWSER_LIB.test(code)) out.push({ file: rel, rule: "R2 opens a google.com page with patchright" });
  }
  return out;
}
export function checkAllow(allow = ALLOW) {
  const bad = [];
  for (const a of allow) { if (!a || !a.file || !a.reason || String(a.reason).length <= 10) bad.push({ file: a && a.file, problem: "allow entry has no reason" }); }
  return bad;
}
