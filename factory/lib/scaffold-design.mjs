// The design join (PLAN-TO-SITE): a design sheet (the shape of sheet.json: version, tokens, kinds) -> the look-folder factory/build.mjs reads.
// No colour, size or font is typed here or in the templates: each comes from the sheet; the text colour on the accent is the sheet's ink or
// card, whichever reads better, and a sheet where text cannot reach 4.5:1 is refused. A named face is not embedded: it shows where installed.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const COLOR = /^(?:#[0-9a-fA-F]{6}|oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+\s*\))$/;

// relative luminance (WCAG) of #rrggbb or oklch(L C h)
export function luminance(c) {
  let rgb;
  if (c.startsWith('#')) rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  else {
    const [, l, pct, C, h] = c.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/);
    const L = pct ? l / 100 : +l, a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
    const [x, y, z] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
    rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  }
  const [r, g, b] = rgb.map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

export function tokensCss(sheet) {
  const t = (sheet && sheet.tokens) || {}, problems = [];
  const need = (path, ok) => {
    const v = path.split('.').reduce((o, k) => (o === null || o === undefined ? o : o[k]), t);
    if (!ok(v)) problems.push(`the design sheet has no usable tokens.${path}`);
    return v;
  };
  const col = (k) => need(`color.${k}`, (v) => typeof v === 'string' && COLOR.test(v));
  const page = col('page'), card = col('card'), ink = col('ink'), muted = col('softInk'), line = col('line'), dark = col('dark');
  const accent = col('accent');   // a role is named by its job, never by its colour
  const face = (k) => need(`type.face.${k}`, (v) => typeof v === 'string' && /^[A-Za-z0-9 ]+$/.test(v));
  const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  const sizes = Object.fromEntries(['hero', 'title', 'card', 'body', 'small'].map((k) => [k, need(`type.sizes.${k}`, pair)]));
  const weights = ['text', 'label', 'title'].map((k) => [k, need(`type.weights.${k}`, Number.isFinite)]);
  // base.css reads the steps by place: the 7th is a control's height (44px at least), 8 times the 9th is the column's width
  const space = need('space', (v) => Array.isArray(v) && v.length >= 9 && v.every(Number.isFinite) && v[6] >= 44 && v[8] >= 80);
  const section = need('section', pair);
  const px = (v) => typeof v === 'string' && /^\d+px$/.test(v);
  const control = t.radius && typeof t.radius.control === 'object' ? need('radius.control.default', px) : need('radius.control', px);
  if (problems.length) throw new Error(problems.join('; '));
  const onAccent = contrast(accent, card) >= contrast(accent, ink) ? card : ink;
  for (const [what, a, b] of [['text on the page', ink, page], ['muted text on the page', muted, page], ['links on the page', accent, page], ['text on the accent', onAccent, accent], ['text on the footer', card, dark]]) {
    if (contrast(a, b) < 4.5) problems.push(`the design sheet's colours give ${what} under 4.5:1 (${contrast(a, b).toFixed(2)}:1)`);
  }
  if (problems.length) throw new Error(problems.join('; '));
  const v = (o) => Object.entries(o).map(([k, x]) => `  --${k}: ${x};`).join('\n');
  const at = (i) => ({ ...Object.fromEntries(Object.entries(sizes).map(([k, p]) => [`size-${k}`, `${Math.max(14, p[i])}px`])), section: `${section[i]}px` });
  return `/* made by scaffold-design.mjs from the design sheet: change the sheet, not this file */
:root {
${v({ 'color-page': page, 'color-card': card, 'color-ink': ink, 'color-muted': muted, 'color-line': line, 'color-accent': accent, 'color-accent-ink': onAccent, 'color-dark': dark })}
${v({ 'font-display': `"${face('display')}", system-ui, sans-serif`, 'font-text': `"${face('text')}", system-ui, sans-serif`, 'radius-control': control })}
${v(Object.fromEntries(weights.map(([k, w]) => [`weight-${k}`, w])))}
${v(Object.fromEntries(space.map((s, i) => [`space-${i + 1}`, `${s}px`])))}
${v(at(0))}
}
@media (min-width: 768px) {
:root {
${v(at(1))}
}
}
`;
}

export function scaffoldDesign({ sheet, contract, dir }) {
  const tokens = tokensCss(sheet);
  const sections = new Map();
  for (const t of Object.values(contract.pageTypes)) for (const s of t.sections) sections.set(s.id, s.kind);
  mkdirSync(join(dir, 'sections'), { recursive: true });
  writeFileSync(join(dir, 'tokens.css'), tokens);
  writeFileSync(join(dir, 'base.css'), readFileSync(join(HERE, 'scaffold', 'base.css'), 'utf8'));
  // the templates import factory/lib by a path of their own folder; the copy points at the same files wherever it lies
  for (const name of ['shell', 'block', 'form']) {
    const src = readFileSync(join(HERE, 'scaffold', `${name}.mjs`), 'utf8');
    writeFileSync(join(dir, `${name}.mjs`), src.replace(/from '\.\.\/([a-z-]+\.mjs)'/g, (_, f) => `from '${pathToFileURL(join(HERE, f)).href}'`));
  }
  for (const [id, kind] of sections) writeFileSync(join(dir, 'sections', `${id}.mjs`), `export { default } from '../${kind === 'form' ? 'form' : 'block'}.mjs';\n`);
  return dir;
}
