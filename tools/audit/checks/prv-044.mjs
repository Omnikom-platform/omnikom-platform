// PRV-044 (P1) = A session-replay script is held until consent and its vendor is named in the privacy page. The logic is lib/launch.mjs, shared with the factory build (factory/lib/site.mjs).
import { mk } from "../lib/check.mjs";
import { lineAt } from "../lib/lines.mjs";
import { LAUNCH } from "../lib/launch.mjs";

export const id = "PRV-044";
export const severity = "P1";
export const source = "checklist/privacy.md PRV-044";
export const notCovered = ["a replay script a consent script injects at run time (needs a browser)"];
const f = mk(id);

export function run(site) {
  const out = [];
  for (const p of site.pageList) for (const w of LAUNCH[id](p, site.pageList)) out.push(f.fail(p.path, lineAt(p.raw, w.at), w.what));
  return out;
}
