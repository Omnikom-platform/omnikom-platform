// lib-google-guard.mjs -- the repo guard of CLAUDE.md rule 4 line "Google is read like a person" (owner 2026-12-12 02:23): no code builds a
// google.com/search URL that a browser navigates or a request fetches. Test files are not scanned (they name URLs as data); every other .mjs under
// skills/ and tools/ is, and a hit outside ALLOW is a violation.
import fs from "node:fs";
import path from "node:path";

export const ALLOW = [
  { file: "skills/programmatic-enterprise-web-performance/collector/src/google-local.mjs", reason: "Maps local pack: a plain HTTP request (tbm=map&pb=), no page and no search box to type into; it has not walled; it moves to the typed path on the same day it walls" },
  { file: "skills/programmatic-enterprise-web-performance/collector/src/keep-pages.mjs", reason: "writes a wall record that names the query; it navigates and fetches nothing" },
];
export const PATTERN = /google\.com\/search/;
const SKIP_DIR = new Set(["node_modules", ".git", "archive"]);
const isTestFile = (rel) => /(^|\/)(test-[^/]*|[^/]*\.test|[^/]*-test)\.mjs$/.test(rel) || /(^|\/)(test|tests|fixtures)\//.test(rel);

function walk(dir, rel, out) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(path.join(dir, e.name), rel + "/" + e.name, out); }
    else if (e.name.endsWith(".mjs")) out.push(rel + "/" + e.name);
  }
  return out;
}
/** Every violation under root/skills and root/tools: [{ file, line, text }]. allow = [{file}] (default ALLOW). */
export function findViolations(root, allow = ALLOW) {
  const ok = new Set(allow.map((a) => a.file));
  const found = [];
  for (const top of ["skills", "tools"]) {
    for (const rel of walk(path.join(root, top), top, [])) {
      if (isTestFile(rel) || ok.has(rel)) continue;
      const lines = fs.readFileSync(path.join(root, rel), "utf8").split("\n");
      lines.forEach((t, i) => { if (/^\s*(\/\/|\/\*|\*)/.test(t)) return; if (PATTERN.test(t)) found.push({ file: rel, line: i + 1, text: t.trim().slice(0, 160) }); });
    }
  }
  return found;
}
