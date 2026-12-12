// browse-collector-6.test.mjs -- BROWSE-LIKE-A-PERSON J4C: the suggest sources type the seed in the engine's own box when no lane file exists.
// A lane file that exists is read and never overwritten; the capture is labelled by what was really read; nothing read = no file, a note.
// Fakes and fixture files only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector-6.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autocomplete, bingAutocomplete, readSuggestions } from '../src/sources.mjs';
import { mergeAutocomplete } from '../src/collect.mjs';
import { writeAutocompleteCaptures } from '../src/collect-to-captures.mjs';
import { typeQuery, EXPR_BOX } from '../../scripts/lib-reach-engine.mjs';
import { slug } from '../../scripts/research-lib.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bc6-'));
const seed = { query: 'emergency plumber springfield' };
const putLane = (pewp, engine, suggestions) => { const d = path.join(pewp, 'captures', 'autocomplete'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, slug(seed.query) + '.' + engine + '.json'); fs.writeFileSync(f, JSON.stringify({ seed: seed.query, engine, suggestions })); return f; };
const spy = (rows) => { const calls = []; const reader = async (a) => { calls.push(a); return rows; }; reader.calls = calls; return reader; };

test('F1 no lane file: the seed is typed through the reader and its suggestions are the result', async () => {
  const reader = spy(['emergency plumber springfield open now', 'emergency plumber springfield cost']);
  const r = await autocomplete(seed, { pewpDir: mk(), reader });
  assert.deepEqual(r.suggestions, ['emergency plumber springfield open now', 'emergency plumber springfield cost']);
  assert.equal(r.source, 'google-autocomplete'); assert.equal(r.status, 200); assert.equal(r.note, undefined);
  assert.deepEqual(reader.calls.map((c) => [c.engine, c.query]), [['google', seed.query]]);
  const rb = spy(['plumber springfield 24 hour']);
  const b = await bingAutocomplete(seed, { pewpDir: mk(), reader: rb });
  assert.deepEqual(b.suggestions, ['plumber springfield 24 hour']); assert.equal(rb.calls[0].engine, 'bing');
});

test('F2 a lane file that exists is read, the reader is never asked', async () => {
  const pewp = mk(); putLane(pewp, 'google', ['from the lane']);
  const reader = spy(['from the reader']);
  const r = await autocomplete(seed, { pewpDir: pewp, reader });
  assert.deepEqual(r.suggestions, ['from the lane']); assert.equal(reader.calls.length, 0);
});

test('F3 nothing read: an empty list and the note, a reader that fails is the same', async () => {
  const none = await autocomplete(seed, { pewpDir: mk(), reader: spy([]) });
  assert.deepEqual(none.suggestions, []); assert.match(none.note, /no typed capture/); assert.equal(none.status, null);
  const bad = await bingAutocomplete(seed, { pewpDir: mk(), reader: async () => { throw new Error('no warm profile'); } });
  assert.deepEqual(bad.suggestions, []); assert.match(bad.note, /no typed capture/);
});

test('F4 collect keeps both lists, the note, and labels the source by what was read', () => {
  const both = mergeAutocomplete(seed, { status: 200, suggestions: ['a'] }, { suggestions: ['b', 'a'] });
  assert.deepEqual(both.suggestions, ['a', 'b']); assert.deepEqual(both.google, ['a']); assert.deepEqual(both.bing, ['b', 'a']);
  assert.equal(both.source, 'google-autocomplete+bing-autocomplete'); assert.equal(both.note, undefined);
  const g = mergeAutocomplete(seed, { suggestions: ['a'] }, { suggestions: [], note: 'no typed capture for this seed' });
  assert.equal(g.source, 'google-autocomplete');
  const none = mergeAutocomplete(seed, { suggestions: [], note: 'no typed capture for this seed' }, { suggestions: [], note: 'no typed capture for this seed' });
  assert.equal(none.source, 'none'); assert.match(none.note, /no typed capture/);
});

const snap = (entry) => ({ at: '2026-12-12T06:00:00.000Z', seeds: [], profile: { serviceAreas: [{ city: 'Springfield', state: 'IL' }] }, data: { autocomplete: [entry] } });
const listDir = (pewp) => { const d = path.join(pewp, 'captures', 'autocomplete'); return fs.existsSync(d) ? fs.readdirSync(d).sort() : []; };

test('F5 captures: one file per engine that was read, with its own list and a typed-box label', () => {
  const pewp = mk();
  writeAutocompleteCaptures(snap({ seed: seed.query, google: ['g1'], bing: ['b1', 'b2'], suggestions: ['g1', 'b1', 'b2'], source: 'google-autocomplete+bing-autocomplete', at: 1 }), pewp);
  assert.deepEqual(listDir(pewp), [slug(seed.query).slice(0, 48) + '.bing.json', slug(seed.query).slice(0, 48) + '.google.json'].sort());
  const g = JSON.parse(fs.readFileSync(path.join(pewp, 'captures', 'autocomplete', listDir(pewp).find((f) => /google/.test(f))), 'utf8'));
  assert.deepEqual(g.suggestions, ['g1']); assert.equal(g.engine, 'google'); assert.doesNotMatch(g.location.method, /endpoint/);
  assert.match(g.location.method, /typed/);
});

test('F6 captures: nothing read writes one blocked google row with the note and no bing file; an existing lane file is never overwritten', () => {
  const pewp = mk();
  const r = writeAutocompleteCaptures(snap({ seed: seed.query, google: [], bing: [], suggestions: [], source: 'none', note: 'no typed capture for this seed', at: 1 }), pewp);
  assert.deepEqual(listDir(pewp), [slug(seed.query).slice(0, 48) + '.google.json']); assert.equal(r.count, 1);
  const blk = JSON.parse(fs.readFileSync(path.join(pewp, 'captures', 'autocomplete', listDir(pewp)[0]), 'utf8'));
  assert.match(blk.blocked, /no typed capture/); assert.doesNotMatch(blk.location.method, /endpoint|typed in the/);
  const lane = path.join(pewp, 'captures', 'autocomplete', slug(seed.query).slice(0, 48) + '.google.json');
  fs.mkdirSync(path.dirname(lane), { recursive: true }); fs.writeFileSync(lane, JSON.stringify({ seed: seed.query, engine: 'google', suggestions: ['lane only'] }));
  writeAutocompleteCaptures(snap({ seed: seed.query, google: ['x'], bing: ['y'], suggestions: ['x', 'y'], source: 'google-autocomplete+bing-autocomplete', at: 1 }), pewp);
  assert.deepEqual(JSON.parse(fs.readFileSync(lane, 'utf8')).suggestions, ['lane only']);
  writeAutocompleteCaptures(snap({ seed: seed.query, google: [], bing: [], suggestions: [], source: 'none', note: 'no typed capture for this seed', at: 1 }), pewp);
  const kept = JSON.parse(fs.readFileSync(lane, 'utf8')); assert.deepEqual(kept.suggestions, ['lane only']); assert.equal(kept.blocked, undefined);
});

test('F7 readSuggestions reaches the engine, types without Enter, reads the dropdown', async () => {
  const seen = [];
  const reach = async (conn, engine) => { seen.push(['reach', engine]); return { ok: true }; };
  const type = async (conn, query, o) => { seen.push(['type', query, o.submit]); return { ok: true, matched: true }; };
  const conn = { send: async (m, p) => ({ result: { value: ['one', 'two', 'one', ''] } }) };
  const rows = await readSuggestions(conn, 'bing', seed.query, { reach, type, sleep: async () => {} });
  assert.deepEqual(rows, ['one', 'two']); assert.deepEqual(seen, [['reach', 'bing'], ['type', seed.query, false]]);
  const blocked = await readSuggestions(conn, 'bing', seed.query, { reach: async () => ({ ok: false, blocked: 'x' }), type, sleep: async () => {} });
  assert.deepEqual(blocked, []);
});

test('F8 typeQuery with submit:false types the phrase and presses no Enter', async () => {
  const keys = [];
  const conn = { send: async (m, p) => { if (m === 'Runtime.evaluate') return { result: { value: p.expression === EXPR_BOX ? { x: 1, y: 1 } : 'ab' } }; if (m === 'Input.dispatchKeyEvent') keys.push(p.key); return {}; } };
  const r = await typeQuery(conn, 'ab', { sleep: async () => {}, rand: () => 0, submit: false });
  assert.ok(r.ok); assert.ok(!keys.includes('Enter'), keys.join());
  keys.length = 0; await typeQuery(conn, 'ab', { sleep: async () => {}, rand: () => 0 });
  assert.ok(keys.includes('Enter'));
});
