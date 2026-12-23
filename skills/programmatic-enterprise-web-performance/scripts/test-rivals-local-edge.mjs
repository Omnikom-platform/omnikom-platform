// RIVALS-LOCAL-EDGE: rivals-check reads a page that answered 403 once through the laptop Edge reader (CLOUDFLARE_LOCAL_EDGE, lib-snapwall.mjs laptopEdge); nothing else touches Edge.
// Fake fetch and fake Edge reader only: no network, no browser. Invented business and rivals.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rle-'));
const business = { name: 'Harbor Lane Plumbing', domain: 'harborlane.test', offer: 'drain repair', serviceArea: ['Marlow, OR'], rankTracking: { locations: ['Marlow, OR'] } };
const row = (name, domain, url) => ({ name, domain, handle: null, platform: 'web', kind: 'agency', evidenceUrl: url, closeness: 4, note: 'listed' });
function setup(rows) {
  const pewp = tmp(), rdir = path.join(pewp, 'research');
  fs.mkdirSync(rdir, { recursive: true });
  fs.writeFileSync(path.join(rdir, 'competitors-candidates.json'), JSON.stringify({ by: 'claude', model: 'm', playbook: 'rivals.md', at: '2026-01-01T00:00:00Z', rows }));
  return { ctx: { pewp, rdir, domain: business.domain, business }, rdir, pewp };
}
const run = async (ctx, opts) => (await import(pathToFileURL(path.join(here, 'rivals-check.mjs')).href)).checkRivals(ctx, { timeoutMs: 1500, ...opts });
const proposed = (rdir) => JSON.parse(fs.readFileSync(path.join(rdir, 'competitors-proposed.json'), 'utf8'));
const page = (t, status = 200) => ({ status, headers: {}, body: Buffer.from(t) });
const fetchWith = (map) => async (url) => { const s = map[url] ?? 200; return new Response(s === 200 ? '<h1>Rival One Plumbing</h1> Marlow' : 'no', { status: s }); };

test('T1: a 403 page is read once by the Edge reader, with that URL only; shown keeps the evidence URL', async () => {
  const u = 'http://rival-one.test/about';
  const { ctx, rdir } = setup([row('Rival One Plumbing', 'rival-one.test', u)]);
  const asked = [];
  await run(ctx, { fetchFn: fetchWith({ [u]: 403 }), edgeFn: async (url) => { asked.push(url); return page('<h1>Rival One Plumbing</h1> Marlow'); } });
  assert.deepEqual(asked, [u]);
  const r = proposed(rdir).rows[0];
  assert.equal(r.state, 'shown');
  assert.equal(r.evidenceUrl, u);
  assert.match(r.stateReason, /laptop Edge \(CLOUDFLARE_LOCAL_EDGE\)/);
});

test('T1b: two rivals on one 403 page cost one Edge read', async () => {
  const u = 'http://list.test/best';
  const { ctx } = setup([row('Rival One Plumbing', 'rival-one.test', u), row('Rival Two Drains', 'rival-two.test', u)]);
  let n = 0;
  await run(ctx, { fetchFn: fetchWith({ [u]: 403 }), edgeFn: async () => { n++; return page('<h1>Rival One Plumbing</h1> Marlow'); } });
  assert.equal(n, 1);
});

test('T2: 200, 404, 429 and a network failure never reach the Edge reader', async () => {
  const urls = ['http://a.test/x', 'http://b.test/x', 'http://c.test/x', 'http://d.test/x'];
  const { ctx } = setup(urls.map((u, i) => row('Rival One Plumbing', 'r' + i + '.test', u)));
  let n = 0;
  const fetchFn = async (url) => { if (url === urls[3]) throw new Error('boom'); return new Response('<h1>Rival One Plumbing</h1> Marlow', { status: { [urls[0]]: 200, [urls[1]]: 404, [urls[2]]: 429 }[url] }); };
  await run(ctx, { fetchFn, edgeFn: async () => { n++; return page('x'); } });
  assert.equal(n, 0);
});

for (const [label, edgeFn, want] of [
  ['a Cloudflare wall page', async () => page('<title>Just a moment...</title>cf-chl'), /wall/i],
  ['no debug Edge (throws)', async () => { throw new Error('no debug Edge'); }, /no debug Edge/],
  ['an Edge error answer', async () => ({ error: 'no debug Edge open' }), /no debug Edge/],
  ['a 404 from Edge', async () => page('gone', 404), /404/],
]) test('T3: ' + label + ' keeps http-error with both reasons', async () => {
  const u = 'http://rival-one.test/about';
  const { ctx, rdir } = setup([row('Rival One Plumbing', 'rival-one.test', u)]);
  await run(ctx, { fetchFn: fetchWith({ [u]: 403 }), edgeFn });
  const p = proposed(rdir);
  assert.equal(p.rows.length, 0);   // T5: the walled row is dropped, its reason kept in dropped
  const why = p.dropped.find((x) => x.name === 'Rival One Plumbing').why;
  assert.match(why, /^http-error: 403 from http:\/\/rival-one\.test\/about; laptop Edge: /);
  assert.match(why, want);
});

test('T4: a name-missing row is dropped with its reason, and approve does not refuse on it', async () => {
  const { ctx, rdir, pewp } = setup([row('Rival One Plumbing', 'rival-one.test', 'http://a.test/x'), row('Rival Two Drains', 'rival-two.test', 'http://a.test/x')]);
  await run(ctx, { fetchFn: fetchWith({}), edgeFn: async () => { throw new Error('never'); } });
  const p = proposed(rdir);
  assert.deepEqual(p.rows.map((x) => x.name), ['Rival One Plumbing']);
  const d = p.dropped.find((x) => x.name === 'Rival Two Drains');
  assert.ok(d && /name-missing/.test(d.why) && /http:\/\/a\.test\/x/.test(d.why), JSON.stringify(p.dropped));
  assert.ok(!p.needsEvidence.some((x) => /Rival Two/.test(x)));
  const ap = spawnSync(process.execPath, [path.join(here, 'approve.mjs'), 'x', 'competitors', '--pewp', pewp, '--by', 'Test Owner'], { encoding: 'utf8', timeout: 30000 });
  assert.ok(!/Rival Two Drains/.test((ap.stdout || '') + (ap.stderr || '')), (ap.stdout || '') + (ap.stderr || ''));
});

const walled = { fetchFn: fetchWith({ 'http://b.test/x': 403 }), edgeFn: async () => page('x', 0) };
const approveText = (pewp) => { const ap = spawnSync(process.execPath, [path.join(here, 'approve.mjs'), 'x', 'competitors', '--pewp', pewp, '--by', 'Test Owner'], { encoding: 'utf8', timeout: 30000 }); return (ap.stdout || '') + (ap.stderr || ''); };

test('T5: a walled row (Edge read failed) is dropped with its reason; shown rows stay; approve does not refuse on it', async () => {
  const { ctx, rdir, pewp } = setup([row('Rival One Plumbing', 'rival-one.test', 'http://a.test/x'), row('Rival Two Drains', 'rival-two.test', 'http://b.test/x')]);
  await run(ctx, walled);
  const p = proposed(rdir);
  assert.deepEqual(p.rows.map((x) => x.name), ['Rival One Plumbing']);
  assert.equal(p.rows[0].state, 'shown');
  const d = p.dropped.find((x) => x.name === 'Rival Two Drains');
  assert.ok(d && /^http-error: /.test(d.why) && /laptop Edge: /.test(d.why), JSON.stringify(p.dropped));
  assert.ok(!p.needsEvidence.some((x) => /Rival Two/.test(x)), JSON.stringify(p.needsEvidence));
  assert.ok(!/Rival Two Drains/.test(approveText(pewp)));
});

test('T5b: an owner-named row is left out too when no page shows it, and named (CHAIN-3)', async () => {
  const { ctx, rdir } = setup([row('Rival One Plumbing', 'rival-one.test', 'http://a.test/x'), { ...row('Rival Two Drains', 'rival-two.test', 'http://b.test/x'), ownerNamed: true }]);
  await run(ctx, walled);
  const p = proposed(rdir);
  assert.deepEqual(p.rows.map((x) => x.name), ['Rival One Plumbing']);
  assert.match(p.dropped.find((x) => x.name === 'Rival Two Drains').why, /^http-error: 403 /);
});

test('T5c: a plain 500 or 404 with no Edge read is left out and named, and the empty list carries allLeftOut (CHAIN-3)', async () => {
  const { ctx, rdir } = setup([row('Rival Two Drains', 'rival-two.test', 'http://b.test/x'), row('Rival Three Pipes', 'rival-three.test', 'http://c.test/x')]);
  await run(ctx, { fetchFn: fetchWith({ 'http://b.test/x': 500, 'http://c.test/x': 404 }), edgeFn: async () => { throw new Error('never'); } });
  const p = proposed(rdir);
  assert.deepEqual(p.rows, []);
  assert.equal(p.allLeftOut, true);
  assert.match(p.dropped.find((x) => x.name === 'Rival Two Drains').why, /^http-error: 500 /);
  assert.match(p.dropped.find((x) => x.name === 'Rival Three Pipes').why, /^not-found: 404 /);
  assert.ok(p.dropped.every((x) => !/laptop Edge/.test(x.why)), JSON.stringify(p.dropped));
});
