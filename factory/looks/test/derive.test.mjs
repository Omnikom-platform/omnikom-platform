// Job OWN-LOOK R1-R3: a palette made from a client's brand colour, guarded, swept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../lib/look.mjs';
import * as D from '../lib/derive.mjs';

const read = (f) => fs.readFileSync(path.join(L.LOOKS, 'facets', 'palette', f), 'utf8');
const namesOf = (css) => L.declarations(L.rules(css).find((r) => r.sels.includes('[data-palette]') || /\[data-palette=/.test(r.sels[0])).body).map(([k]) => k);
const fnd = D.readFoundations();
const FACETS = { 'brass-paper': { type: 'belleza-lato', shape: 'straight-edge', depth: 'long-shade' }, 'forest-lime': { type: 'hanken-grotesk', shape: 'pebble', depth: 'hairline-drop' } };
const mk = (name, palette, f = 'brass-paper') => ({ name, palette, ...FACETS[f], density: 'comfortable' });
const near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, what + ': ' + a + ' vs ' + b);

test('OKLCH: three known values (Ottosson), and a round trip over 4096 colours', () => {
  const red = D.hexToOklch('#ff0000'), blue = D.hexToOklch('#0000ff'), green = D.hexToOklch('#00ff00'), white = D.hexToOklch('#ffffff'), black = D.hexToOklch('#000000');
  near(red.L, 0.6280, 0.0005, 'red L'); near(red.C, 0.2577, 0.0005, 'red C'); near(red.h, 29.23, 0.05, 'red h');
  near(blue.L, 0.4520, 0.0005, 'blue L'); near(blue.C, 0.3132, 0.0005, 'blue C'); near(blue.h, 264.05, 0.05, 'blue h');
  near(green.L, 0.8664, 0.0005, 'green L'); near(green.C, 0.2948, 0.0005, 'green C'); near(green.h, 142.50, 0.05, 'green h');
  near(white.L, 1, 1e-6, 'white L'); near(white.C, 0, 1e-6, 'white C'); near(black.L, 0, 1e-9, 'black L');
  for (let i = 0; i < 4096; i++) {
    const hex = '#' + [(i * 2654435761) >>> 0, (i * 40503 + 12345) >>> 0, (i * 9973 + 7) >>> 0].map((x) => (x & 255).toString(16).padStart(2, '0')).join('');
    const c = D.hexToOklch(hex);
    assert.equal(D.oklchToHex(c.L, c.C, c.h), hex, 'round trip of ' + hex);
  }
  // out of sRGB: the chroma drops, the lightness and hue stay
  const hx = D.oklchToHex(0.5, 0.4, 150), back = D.hexToOklch(hx);
  near(back.L, 0.5, 0.01, 'clamped L'); assert.ok(back.C < 0.4); near(back.h, 150, 3, 'clamped h');
});

test('R1 the roles are exactly those of brass-paper.css and brass-night.css (same names, same order)', () => {
  const paper = namesOf(read('brass-paper.css')), night = namesOf(read('brass-night.css'));
  assert.deepEqual(paper, night);
  for (const ground of ['paper', 'night']) assert.deepEqual(D.derivePalette({ brand: '#9c1c2b', ground }).decls.map(([k]) => k), paper, 'roles of ground ' + ground);
});

test('R1 values are literal colours or the same color-mix / var / rgba forms the brass files use', () => {
  const forms = new Set();
  for (const f of ['brass-paper.css', 'brass-night.css']) for (const r of L.rules(read(f))) for (const [k, v] of L.declarations(r.body)) if (!/^#[0-9a-f]{6}$/i.test(v)) forms.add(v.replace(/[\d.]+%?/g, 'N').replace(/#[0-9a-f]+/gi, '#'));
  for (const ground of ['paper', 'night']) for (const [k, v] of D.derivePalette({ brand: '#9c1c2b', second: '#c8643c', ground }).decls)
    if (!/^#[0-9a-f]{6}$/.test(v)) assert.ok(forms.has(v.replace(/[\d.]+%?/g, 'N').replace(/#[0-9a-f]+/gi, '#')), k + ': unknown form ' + v);
});

test('R1 a bad input throws one line naming the key', () => {
  for (const [inp, key] of [[{ brand: 'red', ground: 'paper' }, 'brand'], [{ brand: '#fff', ground: 'paper' }, 'brand'], [{ ground: 'paper' }, 'brand'], [{ brand: '#9c1c2b', second: 'blue', ground: 'paper' }, 'second'], [{ brand: '#9c1c2b', ground: 'dusk' }, 'ground'], [{ brand: '#9c1c2b' }, 'ground'], [undefined, 'brand']])
    assert.throws(() => D.derivePalette(inp), (e) => !/\n/.test(e.message) && e.message.startsWith('derivePalette: ' + key + ' '), JSON.stringify(inp));
});

test('R1 same input, same bytes; different brands, different palettes', () => {
  const a = JSON.stringify(D.derivePalette({ brand: '#9c1c2b', second: '#c8643c', ground: 'paper' }));
  assert.equal(a, JSON.stringify(D.derivePalette({ brand: '#9C1C2B', second: '#C8643C', ground: 'paper' })));
  for (const ground of ['paper', 'night']) {
    const x = D.derivePalette({ brand: '#9c1c2b', ground }).decls.map(([k, v]) => k + v).join(), y = D.derivePalette({ brand: '#0b5fa5', ground }).decls.map(([k, v]) => k + v).join();
    assert.notEqual(x, y);
  }
});

test('R1 neutrals are tones of the brand hue: chroma <= 0.02 (band <= 0.05), the page leans, paper ground lightness', () => {
  for (const brand of ['#9c1c2b', '#0b5fa5', '#e8b730', '#1f6f54']) for (const ground of ['paper', 'night']) {
    const m = new Map(D.derivePalette({ brand, ground }).decls), bh = D.hexToOklch(brand).h;
    for (const r of ['--ds-bg-app', '--ds-bg-sunken', '--ds-text-primary', '--ds-text-body', '--ds-text-secondary', '--ds-ink', '--ds-text-inverse']) {
      const c = D.hexToOklch(m.get(r)); assert.ok(c.C <= 0.02, brand + ' ' + ground + ' ' + r + ' chroma ' + c.C);
      // 8-bit rounding moves the hue of a near-grey dark tone, so the hue is read with a wide margin
      if (c.C > 0.006) { const d = Math.abs(((c.h - bh + 540) % 360) - 180); assert.ok(d < 25, r + ' hue ' + c.h + ' vs ' + bh); }
    }
    assert.ok(D.hexToOklch(m.get('--ds-bg-inverse')).C <= 0.05, 'band chroma');
    if (ground === 'paper') {
      near(D.hexToOklch(m.get('--ds-bg-app')).L, 0.985, 0.006, 'page'); near(D.hexToOklch(m.get('--ds-bg-sunken')).L, 0.955, 0.006, 'alternate'); near(D.hexToOklch(m.get('--ds-text-primary')).L, 0.18, 0.006, 'ink');
      assert.notEqual(m.get('--ds-bg-app'), '#ffffff'); assert.ok(D.hexToOklch(m.get('--ds-bg-sunken')).C > 0.005, 'the alternate band leans to the brand');
    } else { assert.ok(D.hexToOklch(m.get('--ds-bg-app')).L < 0.22 && D.hexToOklch(m.get('--ds-bg-sunken')).L > D.hexToOklch(m.get('--ds-bg-app')).L && D.hexToOklch(m.get('--ds-bg-inverse')).L < D.hexToOklch(m.get('--ds-bg-app')).L, 'night: dark page, lifted card, band a shade apart'); }
  }
  // a grey brand gives grey neutrals
  const g = new Map(D.derivePalette({ brand: '#808080', ground: 'paper' }).decls);
  for (const r of ['--ds-bg-app', '--ds-bg-sunken', '--ds-text-primary']) assert.ok(/^#([0-9a-f]{2})\1\1$/.test(g.get(r)), r + ' ' + g.get(r));
});

test('R1 text on the accent is the ink or the paper tone, whichever reads better; second takes the highlight and status roles', () => {
  for (const brand of ['#9c1c2b', '#e8b730', '#0b5fa5', '#1f6f54', '#ffffff', '#000000']) for (const ground of ['paper', 'night']) {
    const m = new Map(D.derivePalette({ brand, ground }).decls), fill = m.get('--ds-bg-accent'), on = m.get('--ds-text-on-accent');
    const other = on === m.get('--ds-ink') ? m.get('--ds-text-inverse') : m.get('--ds-ink');
    assert.ok([m.get('--ds-ink'), m.get('--ds-text-inverse')].includes(on), 'text on accent is a tone');
    assert.ok(L.contrast(on, fill) >= L.contrast(other, fill), brand + ': the other tone reads better');
  }
  const w = new Map(D.derivePalette({ brand: '#1f6f54', second: '#c8643c', ground: 'paper' }).decls), wo = new Map(D.derivePalette({ brand: '#1f6f54', ground: 'paper' }).decls);
  assert.notEqual(w.get('--ds-bg-highlight'), wo.get('--ds-bg-highlight')); assert.equal(wo.get('--ds-bg-highlight'), wo.get('--ds-bg-accent'));
  assert.equal(w.get('--ds-bg-highlight'), '#c8643c'); assert.equal(w.get('--ds-bg-accent'), '#1f6f54');
  // the band is now the second colour, so the accent text on it is solved against that band: still a tone of the brand's hue, not of the second's
  const hueGap = (a, b) => Math.abs(((D.hexToOklch(a).h - D.hexToOklch(b).h + 540) % 360) - 180);
  assert.ok(hueGap(w.get('--ds-text-accent-on-band'), '#1f6f54') < 6, 'the brand, not the second, takes the accent roles: ' + w.get('--ds-text-accent-on-band'));
  assert.ok(hueGap(w.get('--ds-text-accent-on-band'), '#c8643c') > 60);
  assert.equal(w.get('--ds-text-accent'), wo.get('--ds-text-accent'), 'the accent text on the page is the brand\'s with or without a second colour');
});

test('R2 ownLook returns the signal kit flat map, checked; a failing look is refused by pair name', () => {
  const r = D.ownLook(mk('plain-red', { brand: '#9c1c2b', ground: 'paper' }), fnd);
  assert.ok(r.decls instanceof Map && r.bridged instanceof Map);
  assert.equal(L.resolve(r.decls, '--acc'), '#9c1c2b'); assert.equal(L.resolve(r.decls, '--ff-display').split(',')[0].replace(/['"]/g, '').trim(), 'Belleza');
  assert.ok(r.decls.has('--fs-1') || [...r.decls.keys()].some((k) => /^--fs-/.test(k)), 'scale tokens');
  assert.equal(r.ratios.length > 20, true);
  // a bridge with a scoped rule that breaks a photo place: refused with the pair, the ratio and the minimum
  const bad = fnd.bridgeCss + '\n:root[data-look] .hd { --on-deep: #777777; }\n';
  assert.throws(() => D.ownLook(mk('plain-red', { brand: '#9c1c2b', ground: 'paper' }), { ...fnd, bridgeCss: bad }), /^Error: look plain-red is refused: --on-deep on the photo scrim is \d+(\.\d+)?:1, needs 4\.5:1/);
  // an unknown facet is named; a bad name is refused
  assert.throws(() => D.ownLook({ ...mk('x', { brand: '#9c1c2b', ground: 'paper' }), type: 'nope' }, fnd), /no facet type\/nope/);
  assert.throws(() => D.ownLook(mk('Bad Name', { brand: '#9c1c2b', ground: 'paper' }), fnd), /look name must be a slug/);
  assert.throws(() => D.ownLook(mk('x', { brand: 'red', ground: 'paper' }), fnd), /derivePalette: brand/);
});

// ---------------------------------------------------------------- R3 the sweep
const REFUSED_PINNED = [];   // brands the rules truly cannot pass (none: every case passes)
test('R3 the sweep: 24 hues x 5 lightness x 4 chroma x 2 grounds x 2 facet sets, zero failures', () => {
  const Ls = [0.25, 0.45, 0.6, 0.75, 0.9], Cs = [0, 0.03, 0.1, 0.2], seen = new Map();
  let cases = 0, passed = 0, kept = 0, movedFill = 0, warned = 0; const refused = [];
  for (let hue = 0; hue < 360; hue += 15) for (const l of Ls) for (const c of Cs) {
    const brand = D.oklchToHex(l, c, hue);
    for (const ground of ['paper', 'night']) for (const f of Object.keys(FACETS)) {
      cases++;
      let r;
      try { r = D.ownLook(mk('sweep', { brand, ground }, f), fnd); } catch (e) { refused.push(brand + ' ' + ground + ' ' + f + ' ' + e.message); continue; }
      passed++;
      const fill = L.resolve(r.decls, '--acc');
      if (!r.moved.some((x) => x.role === '--ds-bg-accent')) { assert.equal(fill, brand, 'fill is the brand when not moved: ' + brand); kept++; } else movedFill++;
      if (r.warnings.length) warned++;
      if (f === 'brass-paper') seen.set(brand + ground, [...r.decls].map(([k, v]) => k + v).join());
    }
  }
  console.log('SWEEP cases=' + cases + ' passed=' + passed + ' refused=' + refused.length + ' kept-brand-as-fill=' + kept + ' moved-fill=' + movedFill + ' with-warning=' + warned);
  assert.deepEqual(refused.sort(), REFUSED_PINNED.sort(), 'refused cases');
  assert.equal(passed, cases - REFUSED_PINNED.length);
  assert.equal(new Set(seen.values()).size, seen.size, 'two different brands give different palettes');
});

test('R3 pure black, pure white and a mid grey work on both grounds, with a stated accent', () => {
  for (const brand of ['#000000', '#ffffff', '#808080']) for (const ground of ['paper', 'night']) for (const f of Object.keys(FACETS)) {
    const r = D.ownLook(mk('grey', { brand, ground }, f), fnd);
    const m = new Map(D.derivePalette({ brand, ground }).decls);
    assert.ok(L.contrast(m.get('--ds-text-accent'), m.get('--ds-bg-app')) >= 4.5, brand + ' ' + ground + ' accent text');
    assert.ok(L.contrast(m.get('--ds-text-on-accent'), m.get('--ds-bg-accent')) >= 4.5);
    assert.ok(r.ratios.every((x) => x.ratio >= x.min));
  }
});

test('R3 beyond the guards: the strong border, the focus ring, success and danger hold on both grounds across the sweep', () => {
  for (let hue = 0; hue < 360; hue += 45) for (const l of [0.25, 0.6, 0.9]) for (const c of [0, 0.1, 0.2]) for (const ground of ['paper', 'night']) {
    const brand = D.oklchToHex(l, c, hue), m = new Map(D.derivePalette({ brand, ground }).decls);
    const at = ' ' + brand + ' ' + ground, sec = m.get('--ds-text-secondary'), surf = m.get('--ds-bg-surface'), sunk = m.get('--ds-bg-sunken');
    const muted = 'color-mix(in srgb,' + sec + ' 78%,' + surf + ')';
    assert.ok(L.contrast(muted, surf) >= 3 && L.contrast(muted, sunk) >= 3, 'strong border' + at);
    assert.ok(L.contrast(m.get('--ds-border-focus'), surf) >= 3 && L.contrast(m.get('--ds-border-focus'), sunk) >= 3, 'focus ring' + at);
    assert.ok(L.contrast(m.get('--ds-text-success'), surf) >= 4.5 && L.contrast(m.get('--ds-text-danger'), sunk) >= 4.5, 'status text' + at);
    assert.ok(L.contrast(m.get('--ds-text-on-highlight'), m.get('--ds-bg-highlight')) >= 4.5, 'highlight' + at);
  }
});

test('R3 every move is listed: a role that differs from the brand is named in moved, hue kept', () => {
  const r = D.derivePalette({ brand: '#0b5fa5', ground: 'paper' }), m = new Map(r.decls);
  const brandRoles = ['--ds-bg-accent', '--ds-text-accent', '--ds-text-accent-on-band', '--ds-text-accent-on-photo', '--ds-border-focus'];
  for (const k of brandRoles) if (m.get(k) !== '#0b5fa5') assert.ok(r.moved.some((x) => x.role === k && x.to === m.get(k) && x.from === '#0b5fa5' && x.why), k + ' moved but not listed');
  for (const x of r.moved) near(((D.hexToOklch(x.to).h - D.hexToOklch(x.from).h + 540) % 360) - 180, 0, 6, x.role + ' hue');
  assert.ok(r.moved.length > 0);
});
