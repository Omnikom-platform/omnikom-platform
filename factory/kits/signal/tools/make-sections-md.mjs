// node tools/make-sections-md.mjs [--check]: writes SECTIONS.md from sections.json (the registry of the home page's sections), with the line of
// each piece of code found by its anchor text, so an edit to build.mjs or a stylesheet moves the number and never makes it stale.
// --check: exit 1 when SECTIONS.md is not what sections.json and the code give now (test/sections.test.mjs runs it). An anchor that is gone stops it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT, REG, lineOf } from '../lib/sections.mjs';

const CIN = path.join(KIT, '..', 'cinema');
const kitName = path.relative(path.join(KIT, '..', '..', '..'), KIT).replace(/\\/g, '/');
const cell = (s) => String(s).replace(/\|/g, '\\|');
const reads = (a) => a.map(cell).join('; ');

export function sectionsMd() {
  const L = [];
  L.push('# Home page sections');
  L.push('');
  L.push('Generated from `sections.json` by `node tools/make-sections-md.mjs`; do not edit it by hand (`test/sections.test.mjs` fails when it differs). Line numbers are found from anchor text in the code, so they are current.');
  L.push('');
  L.push('## Signal home page');
  L.push('');
  L.push('The hero is first and the closing call is last; the others move with `"home": {"order": [...]}` in pack.json (every movable section named once). A variant is chosen with `"home": {"variants": {"<section>": "<variant>"}}`. A variant has the same job as its section, reads the same pack data, keeps its links, form and data attributes, and takes every colour, font, radius and shadow from the kit tokens, so every recipe and own look drives it.');
  L.push('');
  L.push('| # | section | id | written by (' + REG.buildFile + ') | style unit | pack data it reads | moves | variants (from) |');
  L.push('|---|---|---|---|---|---|---|---|');
  REG.home.forEach((s, i) => {
    const code = REG.buildFile + ':' + lineOf(REG.buildFile, s.code, REG.buildAfter);
    const css = s.css.file + ':' + lineOf(s.css.file, s.css.anchor);
    const vs = s.variants.map((v) => v.name + ' (' + v.from + ')').join(', ');
    L.push('| ' + (i + 1) + ' | ' + s.name + ' | #' + s.id + ' | ' + code + '; ' + s.partial + ' | ' + css + ' | ' + reads(s.reads) + ' | ' + (s.movable ? 'yes' : 'no, ' + s.fixed) + ' | ' + vs + ' |');
  });
  L.push('');
  L.push('## Variants');
  L.push('');
  L.push('| section | variant | from | harvested from | partial | style sheet (only on a page that wears it) |');
  L.push('|---|---|---|---|---|---|');
  for (const s of REG.home) for (const v of s.variants) if (v.partial) L.push('| ' + s.name + ' | ' + v.name + ' | ' + v.from + ' | ' + (v.harvested || '') + ' | ' + v.partial + ' | ' + v.css + ' |');
  L.push('');
  L.push('## Cinema home page (the source of the ported variants)');
  L.push('');
  L.push('Read from `' + REG.cinema.kit + '/' + REG.cinema.buildFile + '` (home page, in the order it prints) and `' + REG.cinema.cssFile + '`. Nothing of the cinema kit is edited or copied: only the composition is ported.');
  L.push('');
  L.push('| # | cinema section | written by | style unit | nearest signal section | how the composition differs | ported as |');
  L.push('|---|---|---|---|---|---|---|');
  REG.cinema.home.forEach((c, i) => {
    const code = 'build.mjs:' + (c.defined ? lineOf('build.mjs', c.defined, null, CIN) + ' (defined), ' : '') + lineOf('build.mjs', c.code, REG.cinema.buildAfter, CIN);
    const css = REG.cinema.cssFile + ':' + lineOf(REG.cinema.cssFile, c.css, null, CIN);
    L.push('| ' + (i + 1) + ' | ' + c.name + ' | ' + code + ' | ' + css + ' | ' + (c.nearest || 'none') + ' | ' + cell(c.differs) + ' | ' + (c.harvested || 'not ported') + ' |');
  });
  L.push('');
  return L.join('\n');
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (isMain) {
  const file = path.join(KIT, 'SECTIONS.md');
  const md = sectionsMd();
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (now !== md) { console.error('SECTIONS.md is not current: run node tools/make-sections-md.mjs'); process.exit(1); }
    console.log('SECTIONS.md is current');
  } else { fs.writeFileSync(file, md); console.log('wrote SECTIONS.md: ' + md.split('\n').length + ' lines'); }
}
