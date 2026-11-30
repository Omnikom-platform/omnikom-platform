// PRV-043 (P1) = Fonts come from the site's own host: no Google Fonts, Typekit, Bunny or other font CDN, in the page or in a local stylesheet. The logic is lib/launch.mjs, shared with the factory build (factory/lib/site.mjs).
import { mk } from "../lib/check.mjs";
import { lineAt } from "../lib/lines.mjs";
import { LAUNCH } from "../lib/launch.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const id = "PRV-043";
export const severity = "P1";
export const source = "checklist/privacy.md PRV-043";
export const notCovered = ["a font host called from a script or from a stylesheet on another host (needs a browser; PRV-005 judges the requests)"];
const f = mk(id);

export function run(site) {
  const out = [];
  // a local stylesheet counts as a page of its own (a folder only; a snapshot carries none)
  const sheets = site.files.filter((r) => r.endsWith(".css")).map((r) => { try { return { path: "/" + r, raw: readFileSync(join(site.dir, r), "utf8") }; } catch { return null; } }).filter(Boolean);
  for (const p of [...site.pageList, ...sheets]) for (const w of LAUNCH[id](p)) out.push(f.fail(p.path, lineAt(p.raw, w.at), w.what));
  return out;
}
