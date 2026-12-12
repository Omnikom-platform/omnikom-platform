// browse-collector-5.test.mjs -- PROFILE-WARM J4B: the last collector rows reach engines like a person.
// The Google and Bing suggest sources read the typed captures of the lanes (captures/autocomplete/<seed>.google.json, .bing.json) and fetch nothing;
// collect passes the business name to indexCoverage; no file imports HOME of lib-google-typed (the footer proof starts on the browser's start page).
// Fakes and fixture files only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector-5.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { autocomplete, bingAutocomplete } from '../src/sources.mjs';
import { indexArgs } from '../src/collect.mjs';
import { slug } from '../../scripts/research-lib.mjs';
import { START_PAGE } from '../../scripts/lib-reach-engine.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.resolve(here, '..', '..');
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bc5-'));
const put = (pewp, seed, engine, suggestions) => { const d = path.join(pewp, 'captures', 'autocomplete'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, slug(seed) + '.' + engine + '.json'), JSON.stringify({ seed, engine, suggestions })); };
const seed = { query: 'emergency plumber springfield' };

test('E1 the Google suggest source reads the typed capture of the seed and fetches nothing', async () => {
  const pewp = mk(); put(pewp, seed.query, 'google', ['emergency plumber springfield open now', 'emergency plumber springfield cost']);
  const r = await autocomplete(seed, { pewpDir: pewp });
  assert.deepEqual(r.suggestions, ['emergency plumber springfield open now', 'emergency plumber springfield cost']);
  assert.equal(r.seed, seed.query); assert.equal(r.source, 'google-autocomplete');
});

test('E2 the Bing suggest source reads the typed capture of the seed and fetches nothing', async () => {
  const pewp = mk(); put(pewp, seed.query, 'bing', ['plumber springfield 24 hour']);
  const r = await bingAutocomplete(seed, { pewpDir: pewp });
  assert.deepEqual(r.suggestions, ['plumber springfield 24 hour']); assert.equal(r.source, 'bing-autocomplete');
});

test('E3 no typed capture: an empty list with a note, never a fetch', async () => {
  const pewp = mk();
  const g = await autocomplete(seed, { pewpDir: pewp, reader: null }); const b = await bingAutocomplete(seed, { pewpDir: null, reader: null });
  assert.deepEqual(g.suggestions, []); assert.deepEqual(b.suggestions, []);
  assert.match(g.note, /no typed capture/); assert.match(b.note, /no typed capture/);
});

test('E4 collect hands indexCoverage the business name', () => {
  const o = indexArgs({ id: 'c1', name: 'Acme Plumbing' }, 1090);
  assert.equal(o.name, 'Acme Plumbing'); assert.equal(o.socksPort, 1090);
  assert.equal(indexArgs({ id: 'c1', business: { name: 'Beta Heating' } }, 1081).name, 'Beta Heating');
});

test('E5 no file imports HOME of lib-google-typed and it is not exported any more', () => {
  const files = [path.join(skill, 'collector/src/read.mjs'), path.join(skill, 'scripts/vantage.mjs'), path.join(skill, 'scripts/lib-google-typed.mjs')];
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); assert.ok(!/\bHOME as\b|export const HOME\b|GOOGLE_HOME\b.*lib-google-typed/.test(t.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')), f); }
});

test('E6 the vantage footer proof opens the start page, not an engine link', async () => {
  const vm = await import(path.join(skill, 'scripts/vantage.mjs').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:').replace(/ /g, '%20'));
  assert.equal(vm.FOOTER_URL, START_PAGE);
});
