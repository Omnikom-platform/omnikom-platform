// PRF-006 (P2) = WG-1: critical CSS inline, no render-blocking stylesheet in <head>. The logic is lib/wg1.mjs, shared with the skill's writing-gate.mjs.
import { mk, headLine } from "../lib/check.mjs";
import { wg1Page } from "../lib/wg1.mjs";

export const id = "PRF-006";
export const severity = "P2";
export const source = "checklist/performance.md PRF-006";
export const notCovered = ["a print sheet flipped by a script (needs a browser; writing-gate.mjs --only WG-1 loads the page)"];
const f = mk(id);

export const subjects = (site) => site.pageList.map((p) => p.path);

export function run(site) {
  const out = [];
  for (const p of site.pageList) for (const what of wg1Page(p.raw).bad) out.push(f.fail(p.path, headLine(p), "header-value: " + what));
  return out;
}
