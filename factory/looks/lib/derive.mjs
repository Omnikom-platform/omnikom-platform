// A client's own look: a full palette made from the client's brand colour, then the guards of the looks library.
// derivePalette() works in OKLCH (written here, no dependency) and returns the roles a palette facet declares (the set of
// facets/palette/brass-paper.css). ownLook() puts that palette, a type, a shape, a depth and a density together the way kitLook() does for a
// recipe, runs checkLook() with the bridge's scoped rules and refuses a look that fails, by pair name.
import fs from 'node:fs';
import path from 'node:path';
import * as L from './look.mjs';

// ---------------------------------------------------------------- OKLCH (Bjorn Ottosson's matrices)
const toLin = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const toGam = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
export function hexToOklab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return { L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s };
}
export function hexToOklch(hex) {
  const { L: l, a, b } = hexToOklab(hex);
  const C = Math.hypot(a, b);
  return { L: l, C, h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360 };
}
function oklchToLinear(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b, m_ = l - 0.1055613458 * a - 0.0638541728 * b, s_ = l - 0.0894841775 * a - 1.2914855480 * b;
  const L3 = l_ ** 3, M3 = m_ ** 3, S3 = s_ ** 3;
  return [4.0767416621 * L3 - 3.3077115913 * M3 + 0.2309699292 * S3, -1.2684380046 * L3 + 2.6097574011 * M3 - 0.3413193965 * S3, -0.0041960863 * L3 - 0.7034186147 * M3 + 1.7076147010 * S3];
}
const EPS = 1e-6;
const inGamut = (rgb) => rgb.every((x) => x >= -EPS && x <= 1 + EPS);
// a colour to #rrggbb; chroma drops (the lightness and the hue stay) only when the colour leaves sRGB
export function oklchToHex(l, c, h) {
  l = Math.min(1, Math.max(0, l));
  let C = c;
  if (!inGamut(oklchToLinear(l, C, h))) {
    let lo = 0, hi = C;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (inGamut(oklchToLinear(l, mid, h))) lo = mid; else hi = mid; }
    C = lo;
  }
  return '#' + oklchToLinear(l, C, h).map((x) => Math.round(255 * toGam(Math.min(1, Math.max(0, x)))).toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- the roles of a palette facet, in the order of brass-paper.css and brass-night.css
export const ROLES = ['color-scheme', '--ds-bg-canvas', '--ds-bg-app', '--ds-bg-surface', '--ds-bg-sunken', '--ds-bg-hover', '--ds-bg-inverse', '--ds-bg-accent', '--ds-bg-accent-hover', '--ds-bg-accent-soft', '--ds-bg-accent-subtle', '--ds-bg-success', '--ds-bg-success-soft', '--ds-bg-danger-soft', '--ds-text-primary', '--ds-text-body', '--ds-text-secondary', '--ds-text-muted', '--ds-text-inverse', '--ds-text-on-accent', '--ds-text-accent', '--ds-text-success', '--ds-text-danger', '--ds-border-subtle', '--ds-border-default', '--ds-border-dashed', '--ds-border-strong', '--ds-border-focus', '--ds-status-online', '--ds-status-new', '--ds-status-attention', '--ds-chart-track', '--ds-bg-selected', '--ds-text-on-selected', '--ds-bg-highlight', '--ds-text-on-highlight', '--ds-ink', '--ds-promo-cta-bg', '--ds-promo-cta-fg', '--ds-text-accent-on-band', '--ds-text-inverse-soft', '--ds-border-focus-on-inverse', '--ds-text-accent-on-photo', '--ds-border-focus-on-photo-band', '--ds-light', '--ds-shade'];

// ---------------------------------------------------------------- the rules (every number below is a choice, written once)
const MARGIN = 0.2;          // a moved role passes its minimum by this much
const STEP = 0.002;          // the lightness step of the search
const TEXT = 4.5, UI = 3;    // text and non-text (a ring, a dot) minimums
const SECOND_MIN = 6;        // quiet text (secondary, on the band) is solved to this, so the muted tone that makes the strong border still holds 3:1
const HEX = /^#[0-9a-fA-F]{6}$/;
const mix = (a, pa, b) => 'color-mix(in srgb,' + a + ' ' + pa + '%,' + b + ')';
const rgba = (hex, a) => 'rgba(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ', ' + a + ')';
const cr = (fg, bg) => L.contrast(fg, bg);
const worst = (fg, bgs) => Math.min(...bgs.map((b) => cr(fg, b)));

// the least lightness step from the colour that passes ok(margin): the hue stays, the chroma only drops out of gamut. hint 1 = lighter wins a tie
function fit(role, startHex, mk, hint, moved, why, { unmovedOk = true } = {}) {
  if (unmovedOk && mk(0)(startHex)) return startHex;
  const base = hexToOklch(startHex), ok = mk(MARGIN);
  for (let i = 0; i <= 500; i++) {
    for (const s of hint === 1 ? [1, -1] : [-1, 1]) {
      const l = base.L + s * i * STEP;
      if (l < 0 || l > 1) continue;
      const hx = oklchToHex(l, base.C, base.h);
      if (ok(hx)) { if (moved) moved.push({ role, from: startHex, to: hx, why }); return hx; }
    }
  }
  throw new Error('derivePalette: no lightness makes ' + role + ' pass (' + why + ')');
}
// a solved tone with no starting colour to keep: walk from a lightness in one direction until ok
function walk(l0, c, h, dir, ok, what) {
  for (let i = 0; i <= 400; i++) { const l = l0 + dir * i * 0.005; if (l < 0 || l > 1) break; const hx = oklchToHex(l, c, h); if (ok(hx)) return hx; }
  throw new Error('derivePalette: no tone for ' + what);
}

const paletteCache = new Map();
// the same input gives the same palette (a pure function): the directions command asks for one palette hundreds of times, so it is kept
export function derivePalette(input) {
  const k = input && typeof input === 'object' ? JSON.stringify([input.brand, input.second ?? null, input.ground]) : null;
  if (k != null && paletteCache.has(k)) { const c = paletteCache.get(k); return { decls: c.decls.map((x) => [...x]), moved: c.moved.map((x) => ({ ...x })), warnings: [...c.warnings] }; }
  const r = derivePaletteUncached(input);
  if (k != null) paletteCache.set(k, r);
  return { decls: r.decls.map((x) => [...x]), moved: r.moved.map((x) => ({ ...x })), warnings: [...r.warnings] };
}
function derivePaletteUncached(input) {
  const { brand, second, ground } = input || {};
  if (typeof brand !== 'string' || !HEX.test(brand)) throw new Error('derivePalette: brand must be #rrggbb, got ' + JSON.stringify(brand));
  if (second != null && (typeof second !== 'string' || !HEX.test(second))) throw new Error('derivePalette: second must be #rrggbb, got ' + JSON.stringify(second));
  if (ground !== 'paper' && ground !== 'night') throw new Error('derivePalette: ground must be "paper" or "night", got ' + JSON.stringify(ground));
  const B = brand.toLowerCase(), S2 = (second == null ? brand : second).toLowerCase();
  const paper = ground === 'paper', moved = [], warnings = [];
  const bc = hexToOklch(B), grey = bc.C < 0.004;
  const Cn = grey ? 0 : Math.min(0.018, bc.C), h = bc.h;   // 0.018 so the 8-bit rounding of a neutral stays under 0.02
  const tone = (l, c = Cn) => oklchToHex(l, Math.min(c, Cn), h);
  const bandC = grey ? 0 : Math.min(0.045, bc.C * 0.5);   // the dark band leans harder than the page

  // neutrals: tones of the brand's hue
  const surf = paper ? tone(0.985, 0.008) : tone(0.175);
  const sunk = paper ? tone(0.955, 0.015) : tone(0.225);
  const canvas = paper ? sunk : surf;
  const ink = tone(0.18);                       // the darkest tone: text on paper, the photo ground, the logo tile
  const pap = tone(0.985, 0.012);               // the lightest tone: text on the band and on a dark fill
  // the band: the brand's hue made dark; or, with a second colour, that colour as given when the texts on it read (the plain text and the quiet text
  // at SECOND_MIN), else only its lightness moves, as little as needed (the move is listed)
  const band = second == null ? oklchToHex(paper ? 0.2 : 0.13, bandC, h)
    : fit('--ds-bg-inverse', S2, (m) => (x) => cr(pap, x) >= SECOND_MIN + m, 0, moved, 'the text on the band must read at ' + SECOND_MIN + ':1 (the second colour is too light)');
  const primary = paper ? ink : tone(0.99, 0.008);
  const body = paper ? tone(0.27) : tone(0.91);
  const grounds = [surf, sunk];
  // the muted tone (78% of it over the page) makes the strong border of a field or button: it must hold 3:1 too
  const secondary = walk(paper ? 0.6 : 0.66, Cn, h, paper ? -1 : 1, (x) => worst(x, grounds) >= SECOND_MIN && worst(mix(x, 78, surf), grounds) >= UI + MARGIN, 'secondary text');
  const inverse = pap;
  const inverseSoft = walk(0.62, Cn, h, 1, (x) => cr(x, band) >= SECOND_MIN, 'quiet text on the band');

  // the accent fill: the brand, kept whenever its text can be read on it
  const fillMk = (m) => (x) => Math.max(cr(ink, x), cr(pap, x)) >= TEXT + m;
  const fill = fit('--ds-bg-accent', B, fillMk, 0, moved, 'neither the ink nor the paper tone reads on the brand colour at ' + TEXT + ':1');
  const onFill = cr(ink, fill) >= cr(pap, fill) ? ink : pap;
  const fb = hexToOklch(fill);
  const hover = oklchToHex(fb.L + (onFill === ink ? 0.06 : -0.06), fb.C, fb.h);
  const softA = mix(fill, paper ? 22 : 18, surf);
  const textAccent = fit('--ds-text-accent', B, (m) => (x) => worst(x, [surf, sunk, softA]) >= TEXT + m, paper ? -1 : 1, moved, 'small accent text on the page');
  const onBand = fit('--ds-text-accent-on-band', B, (m) => (x) => cr(x, band) >= TEXT + m, 1, moved, 'accent text on the dark band');
  const scrim = L.SCRIM;
  const onPhoto = fit('--ds-text-accent-on-photo', B, (m) => (x) => worst(x, [scrim, ink]) >= TEXT + m, 1, moved, 'accent text over a photo');
  const focus = fit('--ds-border-focus', B, (m) => (x) => worst(x, grounds) >= UI + m, paper ? -1 : 1, moved, 'the focus ring on the page');

  // the highlight and the status colours: the second colour, or the brand
  const hl = fit('--ds-bg-highlight', S2, fillMk, 0, moved, 'neither the ink nor the paper tone reads on the highlight colour at ' + TEXT + ':1');
  const onHl = cr(ink, hl) >= cr(pap, hl) ? ink : pap;
  const statusNew = fit('--ds-status-new', S2, (m) => (x) => worst(x, grounds) >= UI + m, paper ? -1 : 1, moved, 'a status dot on the page');
  const statusAtt = statusNew;

  // success and danger: a fixed hue, the lightness solved for the ground
  const solveStatus = (role, hue, c, softPct) => walk(paper ? 0.55 : 0.78, c, hue, paper ? -1 : 1, (x) => worst(x, [surf, sunk, mix(x, softPct, surf)]) >= TEXT + MARGIN, role);
  const success = solveStatus('success', 150, 0.12, 16), danger = solveStatus('danger', 27, 0.15, paper ? 12 : 16);

  // warnings: a fill that does not stand out from the page (nothing refuses it: the text on it reads)
  const sep = cr(fill, surf);
  if (sep < 1.5) warnings.push('--ds-bg-accent is ' + (Math.round(sep * 100) / 100) + ':1 against the page: the button fill does not stand out');
  if (second != null) { const sepBand = cr(fill, band); if (sepBand < 1.5) warnings.push('--ds-bg-accent is ' + (Math.round(sepBand * 100) / 100) + ':1 against the band: a button on the band does not stand out'); }

  const d = new Map([
    ['color-scheme', paper ? 'light' : 'dark'],
    ['--ds-bg-canvas', canvas], ['--ds-bg-app', surf], ['--ds-bg-surface', surf], ['--ds-bg-sunken', sunk],
    ['--ds-bg-hover', paper ? 'color-mix(in srgb, var(--ds-bg-sunken) 90%, var(--ds-text-primary))' : 'color-mix(in srgb, var(--ds-bg-sunken) 85%, var(--ds-text-primary))'],
    ['--ds-bg-inverse', band], ['--ds-bg-accent', fill],
    ['--ds-bg-accent-hover', hover],
    ['--ds-bg-accent-soft', 'color-mix(in srgb, var(--ds-bg-accent) ' + (paper ? 22 : 18) + '%, var(--ds-bg-surface))'],
    ['--ds-bg-accent-subtle', 'color-mix(in srgb, var(--ds-bg-accent) ' + (paper ? 10 : 8) + '%, var(--ds-bg-surface))'],
    ['--ds-bg-success', success], ['--ds-bg-success-soft', 'color-mix(in srgb, var(--ds-bg-success) ' + (paper ? 16 : 18) + '%, var(--ds-bg-surface))'],
    ['--ds-bg-danger-soft', 'color-mix(in srgb, var(--ds-text-danger) ' + (paper ? 12 : 16) + '%, var(--ds-bg-surface))'],
    ['--ds-text-primary', primary], ['--ds-text-body', body], ['--ds-text-secondary', secondary],
    ['--ds-text-muted', 'color-mix(in srgb, var(--ds-text-secondary) 78%, var(--ds-bg-surface))'],
    ['--ds-text-inverse', inverse], ['--ds-text-on-accent', onFill], ['--ds-text-accent', textAccent],
    ['--ds-text-success', success], ['--ds-text-danger', danger],
    ['--ds-border-subtle', 'color-mix(in srgb, var(--ds-border-default) 55%, transparent)'],
    ['--ds-border-default', paper ? rgba(ink, 0.14) : rgba(pap, 0.16)],
    ['--ds-border-dashed', 'var(--ds-text-muted)'], ['--ds-border-strong', 'var(--ds-text-muted)'], ['--ds-border-focus', focus],
    ['--ds-status-online', success], ['--ds-status-new', statusNew], ['--ds-status-attention', statusAtt], ['--ds-chart-track', sunk],
    ['--ds-bg-selected', paper ? 'var(--ds-bg-inverse)' : 'var(--ds-bg-accent)'],
    ['--ds-text-on-selected', paper ? 'var(--ds-text-inverse)' : 'var(--ds-text-on-accent)'],
    ['--ds-bg-highlight', hl], ['--ds-text-on-highlight', onHl], ['--ds-ink', ink],
    ['--ds-promo-cta-bg', paper ? ink : pap], ['--ds-promo-cta-fg', paper ? pap : ink],
    ['--ds-text-accent-on-band', onBand], ['--ds-text-inverse-soft', inverseSoft], ['--ds-border-focus-on-inverse', onBand],
    ['--ds-text-accent-on-photo', onPhoto], ['--ds-border-focus-on-photo-band', onPhoto],
    ['--ds-light', paper ? 'rgba(255, 255, 255, 0.95)' : rgba(pap, 0.6)], ['--ds-shade', paper ? rgba(ink, 0.55) : 'rgba(0, 0, 0, 0.75)'],
  ]);
  if (d.size !== ROLES.length || ROLES.some((r) => !d.has(r))) throw new Error('derivePalette: the role set drifted from ROLES');
  const decls = ROLES.map((r) => [r, d.get(r)]);
  // the logo tile hangs from the header and carries the white wordmark: with a second colour it is the band (the signal kit's own look does the same); without one it stays the ink (site-roles.css)
  if (second != null) decls.push(['--ds-bg-logo', 'var(--ds-bg-inverse)']);
  return { decls, moved, warnings };
}

// ---------------------------------------------------------------- the guarded look
const FOUNDATIONS = path.join(L.LOOKS, '..', 'kits', 'signal', 'design', 'foundations');
export const readFoundations = () => ({ bridgeCss: fs.readFileSync(path.join(FOUNDATIONS, 'bridge.css'), 'utf8'), kitBaseCss: fs.readFileSync(path.join(FOUNDATIONS, 'base.css'), 'utf8') });
const rootOf = (file) => { const r = L.rules(fs.readFileSync(file, 'utf8')).filter((x) => x.sels.length === 1 && x.sels[0] === ':root'); if (r.length !== 1) throw new Error(file + ': expected exactly one :root block'); return L.declarations(r[0].body); };
const facetCache = new Map();
const facet = (axis, id) => { const k = axis + '/' + id; if (!facetCache.has(k)) facetCache.set(k, L.facetDecls(axis, id)); return facetCache.get(k); };
let baseCache = null;
const baseRoles = () => (baseCache ||= [...rootOf(path.join(L.LOOKS, 'farm', 'base.css')), ...rootOf(path.join(L.LOOKS, 'site-roles.css'))]);

// ownLook({ name, palette: { brand, second, ground }, type, shape, depth, density }, { bridgeCss, kitBaseCss })
// -> { decls, bridged, moved, warnings, ratios }: the flat declaration map of the signal kit (as kitLook gives for a recipe), the palette derived
// from the client's colour in place of a palette facet. Throws "look <name> is refused: <pair> is <ratio>:1, needs <min>:1" when a guard fails.
export function ownLook(spec, { bridgeCss, kitBaseCss } = readFoundations()) {
  const { name, palette, type, shape, depth, density } = spec || {};
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('look name must be a slug (a-z, 0-9, -), got ' + JSON.stringify(name));
  const refuse = (t) => new Error('look ' + name + ' is refused: ' + t);
  for (const [k, v] of Object.entries({ type, shape, depth, density })) if (typeof v !== 'string' || !v) throw new Error('look ' + name + ': ' + k + ' must be a facet id');
  const { decls: pal, moved, warnings } = derivePalette(palette);
  const m = new Map(baseRoles());
  for (const [k, v] of pal) m.set(k, v);
  for (const [axis, id] of [['depth', depth], ['shape', shape], ['type', type], ['density', density]]) for (const [k, v] of facet(axis, id)) m.set(k, v);
  const root = L.rules(kitBaseCss).find((r) => r.sels.length === 1 && r.sels[0] === ':root');
  for (const [k, v] of L.declarations(root.body)) if (/^--(fs|sp)-\d+$/.test(k)) m.set(k, v);
  const br = L.rules(bridgeCss).filter((r) => r.sels.length === 1 && r.sels[0] === ':root');
  if (br.length !== 1) throw new Error('bridge.css: expected exactly one :root block, found ' + br.length);
  const bridged = new Map(L.declarations(br[0].body));
  for (const [k, v] of bridged) m.set(k, v);
  const { unresolved, failures, ratios } = L.checkLook(m, L.scopedRules(bridgeCss));
  if (failures.length || unresolved.length) throw refuse([...failures.map((f) => f.pair + ' is ' + f.ratio + ':1, needs ' + f.min + ':1'), ...unresolved].join('; '));
  return { decls: m, bridged, moved, warnings, ratios };
}
