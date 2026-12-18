// Directions: several whole looks (palette + type + shape + depth + ground) for one client colour, so a pick can be made on real screens.
// directions({ brand, second, prefer }, { n, facets, grounds, density }) builds every combination of the facets on disk through ownLook(),
// drops the refused ones (the count and the reasons stay), then picks the n that are most different from each other.
import fs from 'node:fs';
import path from 'node:path';
import * as L from './look.mjs';
import { ownLook, readFoundations } from './derive.mjs';
import { recipeFamilies, fontsFor, kitFontFamilies } from '../../kits/signal/lib/look.mjs';

// ---------------------------------------------------------------- the facets on disk
// every id a facet file of the axis declares ([data-<axis>="<id>"] in farm/facets/<axis> and facets/<axis>), sorted
export function listFacets(axis) {
  const ids = new Set();
  for (const base of [path.join(L.LOOKS, 'farm', 'facets'), path.join(L.LOOKS, 'facets')]) {
    const dir = path.join(base, axis);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) {
      for (const r of L.rules(fs.readFileSync(path.join(dir, f), 'utf8'))) for (const s of r.sels) { const m = new RegExp('^\\[data-' + axis + '="([^"]+)"\\]$').exec(s); if (m) ids.add(m[1]); }
    }
  }
  return [...ids].sort();
}

// ---------------------------------------------------------------- the distance: each of the four choices counts, by its weight
export const WEIGHTS = { ground: 3, type: 2, shape: 2, depth: 2 };
export function distance(a, b) {
  return (a.palette.ground !== b.palette.ground ? WEIGHTS.ground : 0) + (a.type !== b.type ? WEIGHTS.type : 0) + (a.shape !== b.shape ? WEIGHTS.shape : 0) + (a.depth !== b.depth ? WEIGHTS.depth : 0);
}

// ---------------------------------------------------------------- the fill against its page
export const STRONG = 3;   // the accent fill must hold this against the page it sits on (canvas and surface: the worse of the two)
export function fillOnPage(look) {
  const m = look.decls, fill = L.resolve(m, '--ds-bg-accent');
  return Math.min(...['--ds-bg-canvas', '--ds-bg-surface'].map((r) => L.contrast(fill, L.resolve(m, r))));
}

const KIT_ROOT = path.join(L.LOOKS, '..', 'kits', 'signal');
const round2 = (x) => Math.round(x * 100) / 100;
const HEX = /^#[0-9a-fA-F]{6}$/;

// the pairings the recipes already hold (a type with a shape, a type with a depth, a shape with a depth): a tie goes to the more usual one
function pairings() {
  const set = new Set();
  for (const r of Object.values(L.readRecipes().recipes)) for (const [a, b] of [['type', 'shape'], ['type', 'depth'], ['shape', 'depth']]) set.add(a + ':' + r[a] + '+' + b + ':' + r[b]);
  return set;
}
const coherence = (c, known) => [['type', 'shape'], ['type', 'depth'], ['shape', 'depth']].filter(([a, b]) => known.has(a + ':' + c[a] + '+' + b + ':' + c[b])).length;

// every combination of one brand: { passed: [candidate], count, reasons }
function evaluate(brand, second, o, fnd, fonts) {
  const passed = [], reasons = {}; let count = 0;
  const hex = brand.toLowerCase().slice(1);
  for (const ground of o.grounds) for (const type of o.facets.type) for (const shape of o.facets.shape) for (const depth of o.facets.depth) {
    count++;
    const palette = { brand: brand.toLowerCase(), ...(second ? { second: second.toLowerCase() } : {}), ground };
    const spec = { name: 'own-' + hex + '-0', palette, type, shape, depth, density: o.density };
    let look;
    try { look = ownLook(spec, fnd); } catch (e) {
      const t = e.message.replace(/^look [^ ]+ is refused: /, '');
      for (const p of t.split('; ')) { const k = p.replace(/ is \d+(\.\d+)?:1, needs .*$/, ''); reasons[k] = (reasons[k] || 0) + 1; }
      continue;
    }
    if (!fonts.has(type)) { let why = null; try { fontsFor(recipeFamilies(look.decls), { kitFamilies: kitFontFamilies(KIT_ROOT) }); } catch (e) { why = e.message.replace(/ \(.*$/, ''); } fonts.set(type, why); }
    if (fonts.get(type)) { reasons[fonts.get(type)] = (reasons[fonts.get(type)] || 0) + 1; continue; }
    const fill = fillOnPage(look);
    passed.push({ spec, look, fill, weak: fill < STRONG });
  }
  return { passed, count, reasons };
}

const pref = (c, prefer) => (prefer.ground === c.spec.palette.ground ? 1 : 0) + (prefer.type?.includes(c.spec.type) ? 1 : 0) + (prefer.shape?.includes(c.spec.shape) ? 1 : 0) + (prefer.depth?.includes(c.spec.depth) ? 1 : 0);
// the order of two candidates that the distance cannot tell apart: preferred, the stronger fill, the more usual pairing, the fewer moved roles, then the ids
function tie(a, b, prefer) {
  return (pref(b, prefer) - pref(a, prefer)) || (round2(b.fill) - round2(a.fill)) || (b.coh - a.coh) || (a.look.moved.length - b.look.moved.length)
    || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}
const key = (c) => [c.spec.palette.ground, c.spec.type, c.spec.shape, c.spec.depth].join('|');
const asDir = (c) => ({ palette: c.spec.palette, type: c.spec.type, shape: c.spec.shape, depth: c.spec.depth });

// greedy: the first pick by the tie order, then each next pick is the one whose nearest chosen look is farthest away
function pick(pool, n, prefer) {
  const left = [...pool].sort((a, b) => tie(a, b, prefer)), chosen = [];
  while (chosen.length < n && left.length) {
    let best = 0, bestD = -1;
    left.forEach((c, i) => { const d = chosen.length ? Math.min(...chosen.map((x) => distance(asDir(x.c), asDir(c)))) : 0; if (d > bestD) { bestD = d; best = i; } });   // strict >: the tie order of left decides
    const [c] = left.splice(best, 1);
    chosen.push({ c, near: chosen.length ? bestD : null });
  }
  return chosen;
}

export function directions(input, opts = {}) {
  const { brand, second, prefer = {} } = input || {};
  const n = opts.n ?? 3;
  const o = {
    n,
    grounds: opts.grounds || ['paper', 'night'],
    density: opts.density || 'comfortable',
    facets: { type: opts.facets?.type || listFacets('type'), shape: opts.facets?.shape || listFacets('shape'), depth: opts.facets?.depth || listFacets('depth') },
  };
  const list = Array.isArray(brand) ? brand : [brand], dropped = [];
  const fnd = readFoundations(), fonts = new Map(), known = pairings();
  const done = [];
  for (const b of list) {
    if (typeof b !== 'string' || !HEX.test(b)) { dropped.push({ brand: b, why: 'brand must be #rrggbb, got ' + JSON.stringify(b) }); continue; }
    if (second != null && !HEX.test(second)) throw new Error('directions: second must be #rrggbb, got ' + JSON.stringify(second));
    const ev = evaluate(b, second, o, fnd, fonts);
    for (const c of ev.passed) c.coh = coherence({ type: c.spec.type, shape: c.spec.shape, depth: c.spec.depth }, known);
    const strong = ev.passed.filter((c) => !c.weak);
    if (strong.length >= n) { done.push({ b, ev, strong, used: true }); break; }
    done.push({ b, ev, strong, used: false });
    dropped.push({ brand: b, why: strong.length ? 'only ' + strong.length + ' strong direction' + (strong.length === 1 ? '' : 's') + ', needs ' + n : ev.passed.length ? 'no strong direction (the accent fill is under ' + STRONG + ':1 against the page on every ground)' : 'every look is refused' });
  }
  let use = done.find((x) => x.used), note = null;
  if (!use) {
    // no candidate gives n strong ones: the one with the most strong directions (the first on a tie), else the first that has any passing look (weak)
    const withStrong = done.filter((x) => x.strong.length).sort((a, b) => b.strong.length - a.strong.length)[0];
    use = withStrong || done.find((x) => x.ev.passed.length);
    if (use) { dropped.splice(dropped.findIndex((x) => x.brand === use.b), 1); note = use.strong.length ? 'no candidate gives ' + n + ' strong directions; ' + use.b + ' gives ' + use.strong.length : 'no candidate has a strong direction; ' + use.b + ' is returned weak'; }
  }
  if (!use) return { brand: null, directions: [], considered: done.reduce((s, x) => s + x.ev.count, 0), passed: 0, refused: { count: done.reduce((s, x) => s + x.ev.count, 0), reasons: Object.assign({}, ...done.map((x) => x.ev.reasons)) }, dropped, weakOnly: false, note: 'no direction passes' };
  const pool = use.strong.length ? use.strong : use.ev.passed, brandHex = use.b.toLowerCase();
  const chosen = pick(pool, n, prefer);
  const out = chosen.map(({ c, near }, i) => {
    const s = c.spec;
    return {
      name: 'own-' + brandHex.slice(1) + '-' + (i + 1),
      palette: s.palette, type: s.type, shape: s.shape, depth: s.depth, density: s.density,
      moved: c.look.moved, warnings: c.look.warnings, weak: c.weak,
      why: s.palette.ground + ' ground, ' + s.type + ' type, ' + s.shape + ' shape, ' + s.depth + ' depth; the accent fill is ' + round2(c.fill) + ':1 on the page' + (c.weak ? ' (WEAK, under ' + STRONG + ':1)' : '') + '; '
        + (c.look.moved.length ? c.look.moved.length + ' role(s) moved from the brand colour' : 'the brand colour is kept as it is') + (near == null ? '; first pick' : '; ' + near + ' of ' + (WEIGHTS.ground + WEIGHTS.type + WEIGHTS.shape + WEIGHTS.depth) + ' away from the nearest earlier pick'),
    };
  });
  return {
    brand: brandHex, directions: out, considered: use.ev.count, passed: use.ev.passed.length,
    refused: { count: use.ev.count - use.ev.passed.length, reasons: use.ev.reasons }, dropped, weakOnly: !use.strong.length && out.length > 0, ...(note ? { note } : {}),
  };
}
