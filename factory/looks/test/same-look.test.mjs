// R5 of job KIT-ROLES: with its own facets (recipe "signal") the Signal kit looks exactly as today.
// A static resolver follows var() chains. For EVERY token the kit's style sheets read, the value resolved under recipe "signal" through the
// bridge equals the value resolved under :root[data-v="4"], as text after normalising spaces and case. Runs anywhere; no pack needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../lib/look.mjs';

const KIT = path.join(L.LOOKS, '..', 'kits', 'signal');
const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8');
const SHEETS = { 'base.css': read('design/foundations/base.css'), 'site.css': read('src/v4/site.css'), 'pages.css': read('src/pages/pages.css') };
const standard = L.kitStandard(SHEETS['base.css'], 4);
const { decls: signal, bridged } = L.kitLook('signal', { bridgeCss: read('design/foundations/bridge.css'), kitBaseCss: SHEETS['base.css'] });

// every custom property a kit sheet reads with var(--x ...)
const reads = new Set();
for (const css of Object.values(SHEETS)) for (const m of L.stripComments(css).matchAll(/var\(\s*(--[\w-]+)/g)) reads.add(m[1]);
const tokens = [...reads].filter((t) => standard.has(t)).sort();
const local = [...reads].filter((t) => !standard.has(t)).sort();

test('the kit sheets read a known set of tokens', () => {
  assert.ok(tokens.length >= 40, 'tokens read and defined by the kit: ' + tokens.length);
  for (const t of ['--ink', '--surface', '--acc', '--r-btn', '--sh-3', '--ff-display', '--kern-apos']) assert.ok(tokens.includes(t), t + ' is not read?');
});

test('a token the sheets read but the kit does not define is set by a rule of the sheets themselves (a local property)', () => {
  const text = Object.values(SHEETS).join('\n');
  // defined by a rule (--i, --dot, ...) or only ever read with a fallback, var(--x, value), for a page to set inline (--tw-pos, --cc-pos)
  const bad = local.filter((t) => !new RegExp(t + '\\s*:').test(text) && new RegExp('var\\(\\s*' + t + '\\s*\\)').test(text));
  assert.deepEqual(bad, [], 'tokens read with no definition and no fallback: ' + bad.join(', '));
});

test('the bridge sets every look token the sheets read (only the scale tokens --fs-* and --sp-* stay the kit\'s own)', () => {
  const missing = tokens.filter((t) => !/^--(fs|sp)-\d+$/.test(t) && !bridged.has(t));
  assert.deepEqual(missing, [], 'not in bridge.css: ' + missing.join(', '));
});

test('recipe "signal" through the bridge resolves every token to the value of [data-v="4"]', () => {
  const wrong = [];
  for (const t of tokens) {
    const a = L.normalise(L.resolve(standard, t)), b = (() => { try { return L.normalise(L.resolve(signal, t)); } catch (e) { return 'UNRESOLVED ' + e.message; } })();
    if (a !== b) wrong.push(t + ': data-v="4" gives "' + a + '", recipe signal gives "' + b + '"');
  }
  assert.deepEqual(wrong, [], wrong.length + ' of ' + tokens.length + ' tokens differ:\n' + wrong.join('\n'));
});
