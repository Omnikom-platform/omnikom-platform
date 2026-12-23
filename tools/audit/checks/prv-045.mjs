// PRV-045 (P1) = The privacy page carries an age line (not aimed at children under 13, no data knowingly collected from them; COPPA). The logic is lib/launch.mjs, shared with the factory build (factory/lib/site.mjs).
import { mk } from "../lib/check.mjs";
import { lineAt } from "../lib/lines.mjs";
import { LAUNCH } from "../lib/launch.mjs";

export const id = "PRV-045";
export const severity = "P1";
export const source = "checklist/privacy.md PRV-045";
export const notCovered = [];
const f = mk(id);
// A live page that speaks of children, or writes the age as a word, has its age line in its own words (a foreign site does not follow the house
// wording). A built folder, ours, keeps the house form of lib/launch.mjs.
const AGE = /\bchildren\b|\bthirteen\b|\bunder (?:the age of )?13\b/i;
const readable = (raw) => raw.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/gi, " ").replace(/\s+/g, " ");

export function run(site) {
  const out = [];
  for (const p of site.pageList) {
    if (site.mode === "snapshot" && AGE.test(readable(p.raw))) continue;
    for (const w of LAUNCH[id](p, site.pageList)) out.push(f.fail(p.path, lineAt(p.raw, w.at), w.what));
  }
  return out;
}
