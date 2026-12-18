// the claim check. seo-pages.mjs records every page sentence with a count tag ({{cities}},
// {{valleys}}, {{set@N}}). A sentence with a size ({{cities@11}}) was true for a city list of that size only, so it fails when the
// list (places.mjs CITY) has another size: the figure behind it must move into a data file before a city lands. A sentence with no
// size that makes a rank claim is worked out again with truthProblems() and printed() (market-truth.mjs) from market.json over
// every city in the list; a city with no figure for the measure fails it. The sentence keeps its own words: this only asserts.
// build.mjs runs it after the pages are written, prints every failing claim (file, line, claim) and exits 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITY, FIX_CITIES, FIX_VALLEYS, VALLEYS, numWord } from './places.mjs';
// her cities and valleys only: a city or valley a proof fixture appended is in no rank and no count here
const realCities = () => Object.keys(CITY).filter((s) => !FIX_CITIES.has(s)), nCities = () => realCities().length, nValleys = () => VALLEYS.filter((v) => !FIX_VALLEYS.has(v.name)).length;
import { CLAIMS } from './seo-pages.mjs';
import { truthProblems, MEASURES } from './market-truth.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const dig = (o, k) => k.split('.').reduce((v, x) => (v != null && typeof v === 'object' && Object.hasOwn(v, x) ? v[x] : undefined), o);
const lineOf = (c) => { try { const i = fs.readFileSync(path.join(HERE, c.where), 'utf8').replace(/\r\n/g, '\n').split('\n').indexOf(c.line); return i >= 0 ? i + 1 : '?'; } catch { return '?'; } };
// the words a reader sees: the count tags as printed, each figure as a plain placeholder (the rank is worked out from the data)
const plainOf = (s) => s.replace(/\{\{(cities|Cities|valleys|Valleys)(:n)?(?:@\d+)?\}\}/g, (_, k, num) => { const n = /^c/i.test(k) ? nCities() : nValleys(); return num ? String(n) : numWord(n); })
  .replace(/\{\{set@\d+\}\}/g, '').replace(/\{\{fact:[^}]*\}\}/g, '9').replace(/\{\{[^}]*\}\}/g, '').replace(/[*_]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
export function claimProblems(market, claims = CLAIMS) {
  const n = nCities(), out = [];
  const snap = { cities: Object.fromEntries(realCities().map((s) => [s, market?.cities?.[s] || { name: CITY[s].name }])) };
  for (const c of claims) {
    const at = `${c.where}:${lineOf(c)}`;
    if (c.size != null) { if (c.size !== n) out.push(`${at}: true for a list of ${c.size} cities, the list now has ${n}: "${c.text}"`); continue; }
    const sen = plainOf(c.text);
    if (/\ball \{\{(cities|valleys)/i.test(c.text)) { out.push(`${at}: an "all" claim the check cannot work out; give it the size it was true for: "${c.text}"`); continue; }
    if (!c.city || !snap.cities[c.city]) {
      const t = truthProblems([sen], realCities()[0], snap);
      if (t.ranks || t.rels || t.fails.length) out.push(`${at}: a rank claim on a page with no city of its own; give it the size it was true for: "${c.text}"`);
      continue;
    }
    // on a city page every tagged sentence is a claim about the list. It is worked out only when the check reads a rank in it, the
    // measure it names is a figure the sentence prints ({{fact:<measure>}}), and every city in the list has that figure
    const t = truthProblems([sen], c.city, snap);
    const key = (MEASURES.find(([, re]) => re.test(sen)) || [])[0];
    const shown = [...c.text.matchAll(/\{\{fact:(?:[a-z-]+@)?([A-Za-z0-9_.]+)/g)].map((m) => m[1]);
    if (t.fails.length) { for (const f of t.fails) out.push(`${at}: ${f}`); continue; }
    if (!t.ranks || !key || new Set(shown).size !== 1 || !shown.includes(key)) { out.push(`${at}: a claim the check cannot work out from market.json (${!t.ranks ? 'no rank word it reads' : !key ? 'no measure' : new Set(shown).size !== 1 ? 'it prints ' + new Set(shown).size + ' figures, so its measure is not certain' : 'its measure ' + key + ' is not a figure the sentence prints'}); give it the size it was true for: "${c.text}"`); continue; }
    const none = Object.keys(snap.cities).filter((s) => typeof dig(snap.cities[s], key) !== 'number');
    if (none.length) out.push(`${at}: ${key} has no figure for ${none.join(', ')}, so the rank among ${n} cities is not known: "${c.text}"`);
  }
  return out;
}
