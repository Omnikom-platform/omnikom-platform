// PRV-046 (P1) = The terms page names a DMCA designated agent with an email (17 U.S.C. 512(c)). The logic is lib/launch.mjs, shared with the factory build (factory/lib/site.mjs).
import { mk } from "../lib/check.mjs";
import { lineAt } from "../lib/lines.mjs";
import { LAUNCH } from "../lib/launch.mjs";

export const id = "PRV-046";
export const severity = "P1";
export const source = "checklist/privacy.md PRV-046";
export const notCovered = [];
const f = mk(id);

export function run(site) {
  const out = [];
  for (const p of site.pageList) for (const w of LAUNCH[id](p, site.pageList)) out.push(f.fail(p.path, lineAt(p.raw, w.at), w.what));
  return out;
}
