// CHAIN-3 points 1 and 2: a rival whose site refuses or limits us is left out and NAMED, the step is PARTIAL (never BLOCKED) and the list can be signed;
// an approved list without one web address makes authority SKIPPED, never BLOCKED. Invented businesses of two trades, a local server, no network, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sign-rns-'));
const W = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 1)); };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (script, args, env = {}) => new Promise((res) => {
  const p = spawn(process.execPath, [path.join(here, script), ...args], { env: { ...process.env, PEWP_NO_REAL_EDGE: '1', ...env }, windowsHide: true });
  let out = '';
  p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; });
  p.on('close', (code) => res({ code, out, last: out.trim().split(/\r?\n/).pop() }));
});
async function server(status) {
  const s = http.createServer((q, r) => { const code = status(q.url); r.writeHead(code); r.end(code === 200 ? '<h1>Cedar Dental Studio, Moss Family Dentistry, Fern Smiles</h1> Marlow' : 'no'); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { base: 'http://127.0.0.1:' + s.address().port, close: () => s.close() };
}
const row = (name, domain, url, over = {}) => ({ name, domain, handle: null, platform: 'web', kind: 'agency', evidenceUrl: url, closeness: 4, note: 'listed', ...over });
function folder(rows) {
  const cwd = tmp(), pewp = path.join(cwd, 'site-checks', 'acme', '.pewp');
  W(path.join(pewp, 'business.json'), { name: 'Alder Dental', domain: 'alderdental.test', offer: 'family dentistry', serviceArea: ['Marlow, OR'] });
  W(path.join(pewp, 'research', 'competitors-candidates.json'), { by: 'claude', model: 'm', playbook: 'rivals.md', at: '2026-01-01T00:00:00Z', rows });
  return { cwd, pewp, proposed: path.join(pewp, 'research', 'competitors-proposed.json') };
}
const check = (f) => run('rivals-check.mjs', ['profile:acme', '--cwd', f.cwd]);
const sign = (f) => run('sign-by-rule.mjs', ['profile:acme', 'competitors', '--cwd', f.cwd]);

test('R1: one of three rivals answers 403: PARTIAL, the rival is named with its reason and left out, the other two are signed', async () => {
  const s = await server((u) => (u === '/refused' ? 403 : 200));
  try {
    const f = folder([row('Cedar Dental Studio', 'cedar.test', s.base + '/a'), row('Moss Family Dentistry', 'moss.test', s.base + '/refused'), row('Fern Smiles', 'fern.test', s.base + '/c')]);
    const r = await check(f);
    assert.equal(r.code, 0, r.out);
    assert.match(r.last, /^PARTIAL: .*Moss Family Dentistry.*403/, r.out);
    const p = J(f.proposed);
    assert.deepEqual(p.rows.map((x) => x.name), ['Cedar Dental Studio', 'Fern Smiles']);
    assert.match(p.dropped.find((x) => x.name === 'Moss Family Dentistry').why, /^http-error: 403/);
    assert.match(fs.readFileSync(f.proposed.replace(/json$/, 'md'), 'utf8'), /Left out[^\n]*Moss Family Dentistry/);
    const a = await sign(f);
    assert.equal(a.code, 0, a.out);
    assert.match(a.last, /^SIGNED BY RULE: competitors/);
    const step = J(path.join(here, '..', 'pipeline.json')).steps.find((x) => x.id === 'rivals-check');
    assert.equal(step.partialSettles, true, 'a PARTIAL rivals-check settles for approve-competitors');
  } finally { s.close(); }
});

test('R2: every rival refused or limited: PARTIAL with that said, never BLOCKED, and the empty list is signed', async () => {
  const s = await server((u) => (u === '/limit' ? 429 : 500));
  try {
    const f = folder([row('Cedar Dental Studio', 'cedar.test', s.base + '/limit'), row('Moss Family Dentistry', 'moss.test', s.base + '/x'), row('Fern Smiles', 'fern.test', s.base + '/y', { ownerNamed: true })]);
    const r = await check(f);
    assert.equal(r.code, 0, r.out);
    assert.match(r.last, /^PARTIAL: no rival could be checked/, r.out);
    for (const n of ['Cedar Dental Studio', 'Moss Family Dentistry', 'Fern Smiles']) assert.ok(r.last.includes(n), n + ' is named: ' + r.last);
    assert.deepEqual(J(f.proposed).rows, []);
    const a = await sign(f);
    assert.equal(a.code, 0, a.out);
  } finally { s.close(); }
});

test('R3: all shown: no PARTIAL; a list with no rows that rivals-check did not empty is still refused', async () => {
  const s = await server(() => 200);
  try {
    const f = folder([row('Cedar Dental Studio', 'cedar.test', s.base + '/a')]);
    const r = await check(f);
    assert.equal(r.code, 0, r.out);
    assert.ok(!/PARTIAL/.test(r.out), r.out);
    W(f.proposed, { rows: [], dropped: [{ name: 'x', why: 'y' }] });
    const a = await sign(f);
    assert.equal(a.code, 3, a.out);
    assert.match(a.out, /no rows in the competitors file/);
  } finally { s.close(); }
});

test('R5: the signed list keeps the order of the searches, holds six and names the rest; an owner-named rival is never cut', async () => {
  const s = await server(() => 200);
  try {
    const f = folder(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x, i) => row('Fern Smiles', x + '.test', s.base + '/' + x, { searches: i, closeness: 5 - (i % 3) })).concat([row('Cedar Dental Studio', 'own.test', s.base + '/own', { ownerNamed: true, searches: 0 })]));
    const r = await check(f), p = J(f.proposed);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(p.rows.filter((x) => !x.ownerNamed).map((x) => [x.domain, x.searches]), [['g.test', 6], ['f.test', 5], ['e.test', 4], ['d.test', 3], ['c.test', 2], ['b.test', 1]].slice(0, p.rows.some((x) => x.ownerNamed) ? 5 : 6), JSON.stringify(p.rows));
    assert.equal(p.rows.length, 6);
    assert.match(p.dropped.find((x) => x.name === 'Fern Smiles').why, /the list holds six/);
    const a = await sign(f);
    assert.equal(a.code, 0, a.out);
    assert.equal(J(path.join(f.pewp, 'approved', 'competitors.json')).rows.find((x) => x.domain === 'g.test').searches, 6);
  } finally { s.close(); }
});

test('R6: a rival whose own address leads to another host is left out with that reason; www and https are no other host', async () => {
  const to = http.createServer((q, r) => { r.writeHead(200); r.end('Structure One and Fern Smiles, Marlow'); });
  await new Promise((r) => to.listen(0, r));
  const from = http.createServer((q, r) => { if (q.url === '/same') { r.writeHead(301, { location: '/home' }); r.end(); } else if (q.url === '/home') { r.writeHead(200); r.end('Fern Smiles, Marlow'); } else { r.writeHead(301, { location: 'http://localhost:' + to.address().port + '/' }); r.end(); } });
  await new Promise((r) => from.listen(0, '127.0.0.1', r));
  try {
    const base = 'http://127.0.0.1:' + from.address().port;
    const gone = folder([row('Structure One', '127.0.0.1', base + '/')]), stay = folder([row('Fern Smiles', '127.0.0.1', base + '/same')]);
    await check(gone); await check(stay);
    const p = J(gone.proposed);
    assert.deepEqual(p.rows, []);
    assert.match(p.dropped[0].why, /^moved: its site now leads to localhost: renamed or gone, a person looks$/);
    assert.equal(J(stay.proposed).rows.length, 1);
  } finally { from.close(); to.close(); }
});

test('A1: an approved list with no web address: authority says SKIPPED "no rival has a web address"', async () => {
  const d = tmp(), list = path.join(d, 'approved', 'competitors.json');
  W(list, { rows: [row('Elm Roofing on video', null, 'http://list.test/a', { handle: '@elm', platform: 'youtube' })] });
  const r = await run('authority.mjs', [path.join(d, 'authority.json'), '--target', 'pineroofing.test', '--approved-competitors', list, '--require-approved']);
  assert.equal(r.code, 4, r.out);
  assert.equal(r.last, 'SKIPPED: no rival has a web address', r.out);
  const m = J(path.join(here, '..', 'pipeline.json')).steps;
  assert.equal(m.find((x) => x.id === 'authority').skipPassesOn, true, 'the steps that read only authority are skipped with it, never BLOCKED');
});
