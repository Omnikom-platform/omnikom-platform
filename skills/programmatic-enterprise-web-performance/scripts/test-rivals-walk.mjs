// CHAIN-3, HEAD's look-ahead (2026-12-23): no results page, no rivals list, only marketplaces, a rival in another town: none of them stops the run. Invented names, no network, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const W = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 1)); };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const { checkRivals } = await import(pathToFileURL(path.join(here, 'rivals-check.mjs')).href);
const business = { name: 'Alder Dental', domain: 'alderdental.test', offer: 'family dentistry', rankTracking: { locations: ['Marlow, OR'] }, locations: [{ serviceArea: ['Marlow, OR'] }] };
const row = (name, domain, url, kind = 'agency') => ({ name, domain, handle: null, platform: 'web', kind, evidenceUrl: url, closeness: 4, note: 'listed' });
function ctxOf(candidates) { const pewp = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-walk-')), rdir = path.join(pewp, 'research'); W(path.join(rdir, 'competitors-candidates.json'), candidates); return { pewp, rdir, domain: business.domain, business }; }
const run = async (candidates, pages = {}) => { const ctx = ctxOf(candidates); const r = await checkRivals(ctx, { fetchFn: async (u) => new Response(pages[u] ?? 'no', { status: pages[u] ? 200 : 404 }), edgeFn: async () => ({ error: 'no edge' }) }); return { ...r, doc: J(r.file), ctx }; };
const approve = (ctx) => spawnSync(process.execPath, [path.join(here, 'approve.mjs'), 'x', 'competitors', '--pewp', ctx.pewp, '--by', 'A Person'], { encoding: 'utf8', timeout: 120000 });

test('W1: a rival in another town is left out as town not shown; one that names a town or the state stays', async () => {
  const r = await run({ rows: [row('Cedar Dental', 'cedar.test', 'http://a.test/1'), row('Moss Dentistry', 'moss.test', 'http://a.test/2'), row('Fern Smiles', 'fern.test', 'http://a.test/3')] },
    { 'http://a.test/1': 'Cedar Dental of Marlow', 'http://a.test/2': 'Moss Dentistry, Fennick, Ohio', 'http://a.test/3': 'Fern Smiles serves all of Oregon' });
  assert.deepEqual(r.doc.rows.map((x) => x.name), ['Cedar Dental', 'Fern Smiles']);
  assert.match(r.doc.dropped.find((x) => x.name === 'Moss Dentistry').why, /^town-not-shown: town not shown/);
});

test('W1b: a firm whose home page names the next state stays when its own page for our town came up in our searches; with no such page it is out', async () => {
  const cand = { rows: [row('Moss Dentistry', 'moss.test', 'http://moss.test/')] }, pages = { 'http://moss.test/': 'Moss Dentistry, Fennick, Idaho' };
  const go = async (web) => { const ctx = ctxOf(cand); W(path.join(ctx.rdir, 'web-rivals.json'), web); const r = await checkRivals(ctx, { fetchFn: async (u) => new Response(pages[u] ?? 'no', { status: pages[u] ? 200 : 404 }), edgeFn: async () => ({ error: 'no edge' }) }); return J(r.file); };
  const { showingOf } = await import(pathToFileURL(path.join(here, 'web-rivals.mjs')).href);
  const cap = (title) => ({ query: 'dentist marlow', capturedAt: '2026-12-23T00:00:00Z', location: { requested: 'Marlow, OR' }, organic: [{ title, url: 'https://www.moss.test/?p=9' }] });
  const showing = (title) => showingOf([cap(title)], business, [{ name: 'Moss Dentistry', domain: 'moss.test', directories: [] }]);
  const yes = await go({ showing: showing('Moss Dentistry Marlow OR') }), no = await go({ showing: showing('Select Page') });
  assert.deepEqual(yes.rows.map((x) => x.name), ['Moss Dentistry']);
  assert.match(yes.rows[0].stateReason, /Moss Dentistry Marlow OR/);
  assert.equal(no.rows.length, 0);
  assert.equal((await go({ showing: showing('Moss Dentistry Marlow ID') })).rows.length, 0, 'a town of the same name in another state');
  assert.match(no.dropped[0].why, /^town-not-shown/);
});

test('W2: a list of marketplaces only is signed empty, each named', async () => {
  const r = await run({ rows: [], marketplaces: [{ name: 'Big Directory', domain: 'bigdirectory.test', evidenceUrl: 'http://a.test/m' }] });
  assert.ok(r.doc.dropped.length >= 1, JSON.stringify(r.doc));
  assert.equal(r.doc.allLeftOut, true);
  assert.equal(approve(r.ctx).status, 0);
});

test('W3: a session that gave no list leaves an empty one with the reason, and it is signed', async () => {
  const r = await run({ rows: [], failed: 'BLOCKED: rate limited | unblocks: later' });
  assert.equal(r.kept, 0);
  assert.match(r.doc.dropped[0].why, /rate limited/);
  assert.equal(approve(r.ctx).status, 0);
});

test('W4: competitors runs after the signature, reads the signed rivals only and ends SKIPPED when none has a site; report-live waits for it', () => {
  const steps = J(path.join(here, '..', 'pipeline.json')).steps, s = (id) => steps.find((x) => x.id === id);
  assert.deepEqual(s('approve-competitors').dependsOn, ['rivals-check']);
  assert.ok(s('competitors').dependsOn.includes('approve-competitors') && s('competitors').args.includes('--approved-competitors'));
  assert.ok(s('report-live').dependsOn.includes('competitors'));
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-comp-')), pewp = path.join(d, 'site-checks', 'acme', '.pewp'), list = path.join(pewp, 'approved', 'competitors.json');
  W(path.join(pewp, 'business.json'), { ...business, market: { country: 'US', language: 'en' } }); W(list, { rows: [] });
  const r = spawnSync(process.execPath, [path.join(here, 'research-competitors.mjs'), 'profile:acme', '--cwd', d, '--from-serp', '--approved-competitors', list], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stdout.trim().split(/\r?\n/).pop(), /^SKIPPED: /);
});

// chain-8 (HEAD 2026-12-23): one bad row, a national brand, a page that did not answer once, the held web results
const { parseAnswer, buildPrompt, webResults } = await import(pathToFileURL(path.join(here, 'rivals.mjs')).href);
const good = (name, domain) => ({ ...row(name, domain, 'http://a.test/' + name.length), closeness: 4 });

test('W5: a page that names no place keeps the rival, marked national or town not shown', async () => {
  const r = await run({ rows: [row('Cedar Dental', 'cedar.test', 'http://a.test/1')] }, { 'http://a.test/1': 'Cedar Dental, care for families' });
  assert.deepEqual(r.doc.rows.map((x) => x.name), ['Cedar Dental']);
  assert.match(r.doc.rows[0].stateReason, /national or town not shown/);
});

test('W6: a page that did not answer is asked once more at the end of the step', async () => {
  const ctx = ctxOf({ rows: [row('Cedar Dental', 'cedar.test', 'http://a.test/1'), row('Moss Dentistry', 'moss.test', 'http://a.test/2')] }), asked = [];
  const r = await checkRivals(ctx, { edgeFn: async () => ({ error: 'no edge' }), fetchFn: async (u) => { asked.push(u); if (u.endsWith('/2') || asked.filter((x) => x === u).length === 1) throw new Error('socket hang up'); return new Response('Cedar Dental of Marlow'); } });
  assert.deepEqual(J(r.file).rows.map((x) => x.name), ['Cedar Dental']);
  assert.deepEqual(asked, ['http://a.test/1', 'http://a.test/2', 'http://a.test/1', 'http://a.test/2']);
  assert.match(J(r.file).dropped.find((x) => x.name === 'Moss Dentistry').why, /^no-answer/);
});

test('W7: one bad row is left out by name; the answer fails only when no row is left', () => {
  const bad = [{ ...good('Moss Dentistry', null) }, { ...good('Fern Smiles', 'fern.test'), evidenceUrl: 'fern.test/about' }];
  const a = parseAnswer(JSON.stringify({ rows: [good('Cedar Dental', 'cedar.test'), ...bad] }), business);
  assert.deepEqual(a.rows?.map((x) => x.name), ['Cedar Dental'], a.reason);
  assert.deepEqual(a.left.map((x) => x.name), ['Moss Dentistry', 'Fern Smiles']);
  assert.match(parseAnswer(JSON.stringify({ rows: bad }), business).reason, /Moss Dentistry/);
});

test('W8: the held web results go to the session by name and domain, never a position; rivals waits for research without depending on it', () => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-web-'));
  W(path.join(pewp, 'research', 'serp.json'), { captures: [{ organic: [{ position: 1, title: 'Cedar Dental | Home', domain: 'cedar.test' }, { position: 2, title: 'Us', domain: 'alderdental.test' }] }, { organic: [{ position: 7, title: 'Cedar again', domain: 'cedar.test' }] }] });
  const web = webResults(J(path.join(pewp, 'research', 'serp.json')), business);
  assert.deepEqual(web, [{ domain: 'cedar.test', name: 'Cedar Dental | Home' }]);
  assert.match(buildPrompt('play', business, null, [], web), /"webResults": \[\s*\{\s*"domain": "cedar.test"/);
  const step = J(path.join(here, '..', 'pipeline.json')).steps.find((x) => x.id === 'rivals');
  assert.deepEqual(step.after, ['research', 'web-rivals']);
  assert.ok(!step.dependsOn.includes('research'));
});
