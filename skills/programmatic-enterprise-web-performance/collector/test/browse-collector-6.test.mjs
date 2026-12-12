// browse-collector-6.test.mjs -- BROWSE-LIKE-A-PERSON J4C: the suggest sources ask the plain suggest request (owner order, HEAD 2026-12-12 16:41) when no lane file exists.
// A lane file that exists is read and never overwritten; the capture is labelled by what was really read; nothing read = no file, a note.
// Fakes and fixture files only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector-6.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeAutocomplete } from '../src/collect.mjs';
import { writeAutocompleteCaptures } from '../src/collect-to-captures.mjs';
import { typeQuery, EXPR_BOX } from '../../scripts/lib-reach-engine.mjs';
import { slug } from '../../scripts/research-lib.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bc6-'));
const seed = { query: 'emergency plumber springfield' };

test('F1 autocomplete and bingAutocomplete are the plain suggest requests of master (fetchDirect, no browser)', () => {
  const src = fs.readFileSync(new URL('../src/sources.mjs', import.meta.url), 'utf8');
  const g = src.slice(src.indexOf('export async function autocomplete('), src.indexOf('export async function bingAutocomplete('));
  const b = src.slice(src.indexOf('export async function bingAutocomplete('), src.indexOf('export async function competitorHtml'));
  assert.match(g, /fetchDirect\(\{ url: 'https:\/\/www\.google\.com\/complete\/search\?client=chrome&hl=en&gl=us&q=' \+ encodeURIComponent\(seed\.query\)/);
  assert.match(b, /fetchDirect\(\{ url: 'https:\/\/www\.bing\.com\/osjson\.aspx\?query=' \+ encodeURIComponent\(seed\.query\)/);
  assert.match(g, /source: 'google-autocomplete'/); assert.match(b, /source: 'bing-autocomplete'/);
});

test('F9 sources.mjs holds no typing reader for suggestions', () => {
  const code = fs.readFileSync(new URL('../src/sources.mjs', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  for (const w of ['reachEngine', 'typeQuery', 'readSuggestions', 'EXPR_SUGGEST', 'realSuggestReader', 'withWarmEdge']) assert.ok(!code.includes(w), w);
});

test('F4 collect keeps both lists, the note, and labels the source by what was read', () => {
  const both = mergeAutocomplete(seed, { status: 200, suggestions: ['a'] }, { suggestions: ['b', 'a'] });
  assert.deepEqual(both.suggestions, ['a', 'b']); assert.deepEqual(both.google, ['a']); assert.deepEqual(both.bing, ['b', 'a']);
  assert.equal(both.source, 'google-autocomplete+bing-autocomplete'); assert.equal(both.note, undefined);
  const g = mergeAutocomplete(seed, { suggestions: ['a'] }, { suggestions: [], note: 'no suggestions read for this seed' });
  assert.equal(g.source, 'google-autocomplete');
  const none = mergeAutocomplete(seed, { suggestions: [], note: 'no suggestions read for this seed' }, { suggestions: [], note: 'no suggestions read for this seed' });
  assert.equal(none.source, 'none'); assert.match(none.note, /no suggestions read/);
});

const snap = (entry) => ({ at: '2026-12-12T06:00:00.000Z', seeds: [], profile: { serviceAreas: [{ city: 'Springfield', state: 'IL' }] }, data: { autocomplete: [entry] } });
const listDir = (pewp) => { const d = path.join(pewp, 'captures', 'autocomplete'); return fs.existsSync(d) ? fs.readdirSync(d).sort() : []; };

test('F5 captures: one file per engine that was read, with its own list and a request label', () => {
  const pewp = mk();
  writeAutocompleteCaptures(snap({ seed: seed.query, google: ['g1'], bing: ['b1', 'b2'], suggestions: ['g1', 'b1', 'b2'], source: 'google-autocomplete+bing-autocomplete', at: 1 }), pewp);
  assert.deepEqual(listDir(pewp), [slug(seed.query).slice(0, 48) + '.bing.json', slug(seed.query).slice(0, 48) + '.google.json'].sort());
  const g = JSON.parse(fs.readFileSync(path.join(pewp, 'captures', 'autocomplete', listDir(pewp).find((f) => /google/.test(f))), 'utf8'));
  assert.deepEqual(g.suggestions, ['g1']); assert.equal(g.engine, 'google'); assert.doesNotMatch(g.location.method, /endpoint/);
  assert.match(g.location.method, /request/);
});

test('F6 captures: nothing read writes one blocked google row with the note and no bing file; an existing lane file is never overwritten', () => {
  const pewp = mk();
  const r = writeAutocompleteCaptures(snap({ seed: seed.query, google: [], bing: [], suggestions: [], source: 'none', note: 'no suggestions read for this seed', at: 1 }), pewp);
  assert.deepEqual(listDir(pewp), [slug(seed.query).slice(0, 48) + '.google.json']); assert.equal(r.count, 1);
  const blk = JSON.parse(fs.readFileSync(path.join(pewp, 'captures', 'autocomplete', listDir(pewp)[0]), 'utf8'));
  assert.match(blk.blocked, /no suggestions read/); assert.doesNotMatch(blk.location.method, /endpoint|typed in the/);
  const lane = path.join(pewp, 'captures', 'autocomplete', slug(seed.query).slice(0, 48) + '.google.json');
  fs.mkdirSync(path.dirname(lane), { recursive: true }); fs.writeFileSync(lane, JSON.stringify({ seed: seed.query, engine: 'google', suggestions: ['lane only'] }));
  writeAutocompleteCaptures(snap({ seed: seed.query, google: ['x'], bing: ['y'], suggestions: ['x', 'y'], source: 'google-autocomplete+bing-autocomplete', at: 1 }), pewp);
  assert.deepEqual(JSON.parse(fs.readFileSync(lane, 'utf8')).suggestions, ['lane only']);
  writeAutocompleteCaptures(snap({ seed: seed.query, google: [], bing: [], suggestions: [], source: 'none', note: 'no suggestions read for this seed', at: 1 }), pewp);
  const kept = JSON.parse(fs.readFileSync(lane, 'utf8')); assert.deepEqual(kept.suggestions, ['lane only']); assert.equal(kept.blocked, undefined);
});

test('F8 typeQuery with submit:false types the phrase and presses no Enter', async () => {
  const keys = [];
  const conn = { send: async (m, p) => { if (m === 'Runtime.evaluate') return { result: { value: p.expression === EXPR_BOX ? { x: 1, y: 1 } : 'ab' } }; if (m === 'Input.dispatchKeyEvent') keys.push(p.key); return {}; } };
  const r = await typeQuery(conn, 'ab', { sleep: async () => {}, rand: () => 0, submit: false });
  assert.ok(r.ok); assert.ok(!keys.includes('Enter'), keys.join());
  keys.length = 0; await typeQuery(conn, 'ab', { sleep: async () => {}, rand: () => 0 });
  assert.ok(keys.includes('Enter'));
});
