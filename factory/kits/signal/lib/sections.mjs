// The registry of the home page's sections (sections.json) and the rules built on it: which sections can move, which variants exist,
// and the faults of pack.json "home". Used by build.mjs (the order the home page is assembled in), lib/pack-check.mjs (the same faults, before
// the build) and tools/make-sections-md.mjs (SECTIONS.md). The names are never written twice: this file reads them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REG = JSON.parse(fs.readFileSync(path.join(KIT, 'sections.json'), 'utf8'));
export const HOME = REG.home;
export const NAMES = HOME.map((s) => s.name);
export const MOVABLE = HOME.filter((s) => s.movable).map((s) => s.name);
export const FIRST = REG.fixedFirst, LAST = REG.fixedLast;
export const variantsOf = (name) => (HOME.find((s) => s.name === name)?.variants || []).map((v) => v.name);
export const variantOf = (name, v) => HOME.find((s) => s.name === name)?.variants.find((x) => x.name === v);

const list = (a) => a.join(', ');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// The faults of pack.json "home" (undefined is fine: no key means today's page). One fault is one line: { key, msg }.
export function checkHome(home) {
  const out = [];
  if (home === undefined) return out;
  if (!isObj(home)) return [{ key: 'home', msg: 'must be an object: { "order": [...], "variants": {...} }' }];
  for (const k of Object.keys(home)) if (!['order', 'variants'].includes(k)) out.push({ key: 'home.' + k, msg: 'is not a home key (use order or variants)' });
  if ('order' in home) {
    const o = home.order;
    if (!Array.isArray(o)) out.push({ key: 'home.order', msg: 'must be a list of section names, each movable section once (' + list(MOVABLE) + ')' });
    else {
      const seen = new Set();
      o.forEach((n, i) => {
        if (typeof n !== 'string') out.push({ key: 'home.order[' + i + ']', msg: 'must be a section name' });
        else if (n === FIRST || n === LAST) out.push({ key: 'home.order[' + i + ']', msg: '"' + n + '" is fixed (' + HOME.find((s) => s.name === n).fixed + '), leave it out of the order' });
        else if (!MOVABLE.includes(n)) out.push({ key: 'home.order[' + i + ']', msg: '"' + n + '" is not a movable home section (movable: ' + list(MOVABLE) + ')' });
        else if (seen.has(n)) out.push({ key: 'home.order[' + i + ']', msg: '"' + n + '" is named twice' });
        seen.add(n);
      });
      // a name that is wrong, repeated or fixed is the one fault to fix first: the missing sections are named only when every name is right
      if (!out.length) for (const n of MOVABLE) if (!seen.has(n)) out.push({ key: 'home.order', msg: 'is missing the movable section "' + n + '" (every movable section is named once)' });
    }
  }
  if ('variants' in home) {
    const v = home.variants;
    if (!isObj(v)) out.push({ key: 'home.variants', msg: 'must be an object: section name to variant name' });
    else for (const [s, name] of Object.entries(v)) {
      if (!NAMES.includes(s)) out.push({ key: 'home.variants.' + s, msg: 'is not a home section (' + list(NAMES) + ')' });
      else if (!variantsOf(s).includes(name)) out.push({ key: 'home.variants.' + s, msg: JSON.stringify(name) + ' is not a variant of ' + s + ' (it has: ' + list(variantsOf(s)) + ')' });
    }
  }
  return out;
}

// The sections of the home page in the order they are built: the first, the movable ones (home.order, or the registry's order), the last.
export function homeOrder(home) {
  const o = home && Array.isArray(home.order) ? home.order : MOVABLE;
  return [FIRST, ...o, LAST];
}
// The variant chosen for each section ("default" when the pack names none).
export const homeVariants = (home) => Object.fromEntries(NAMES.map((n) => [n, (home && home.variants && home.variants[n]) || 'default']));

// 1-based line of the first line holding `anchor` in a kit file (after the line holding `after`, when given); throws when it is not there,
// so a registry that has drifted from the code fails loudly.
export function lineOf(file, anchor, after, root = KIT) {
  const ls = fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/);
  let from = 0;
  if (after) { from = ls.findIndex((l) => l.includes(after)); if (from < 0) throw new Error(file + ': "' + after + '" is not there'); }
  const i = ls.findIndex((l, j) => j >= from && l.includes(anchor));
  if (i < 0) throw new Error(file + ': "' + anchor + '" is not there' + (after ? ' (after "' + after + '")' : ''));
  return i + 1;
}
