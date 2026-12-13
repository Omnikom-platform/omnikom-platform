// SNAPSHOT-CAPTURES (plan B): OMNIFRAME_SNAPSHOT_FROM=<snapshot.json> replays one finished snapshot into the capture files, with no collect() and no network.
// Run: node --import ../scripts/netguard-import.mjs --test --test-timeout=120000 test/snapshot-captures.test.mjs   (synthetic client and rows; no browser, no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadTemplates, intakeFromBusiness, buildSheet, writeSheet, markOk } from '../../scripts/lib-phrase-sheet.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'src', 'collect-amrit.mjs');
const SA = 'service' + 'Area';
const BIZ = { name: 'Quill Test Homes', domain: 'quill.example', kind: 'real-estate-agent', offer: 'free home valuation', credentials: { brokerage: 'Tern Realty' },
  audience: 'buyers and sellers', market: { country: 'US', language: 'en' }, vocabulary: ['home sales', 'house hunting'],
  locations: [{ name: 'Pinecrest, FL', [SA]: ['Elmvale, FL'] }], rankTracking: { locations: ['Pinecrest, FL'] } };
const tmp = (n) => fs.mkdtempSync(path.join(process.env.TEMP || os.tmpdir(), 'snapcap-' + n + '-'));
function world(n) {
  const pewp = tmp(n), tpl = loadTemplates();
  fs.writeFileSync(path.join(pewp, 'business.json'), JSON.stringify(BIZ));
  fs.mkdirSync(path.join(pewp, 'research'));
  fs.writeFileSync(path.join(pewp, 'research', 'capture-requests.json'), JSON.stringify({ items: [{ query: 'zebra crossing query', engine: 'google', location: 'Pinecrest, FL' }] }));
  writeSheet(pewp, buildSheet(intakeFromBusiness(BIZ), tpl)); markOk(pewp, tpl);
  return pewp;
}
// a loader hook that throws when collect.mjs is asked for: a replay that imports it dies
const HOOK = path.join(tmp('hook'), 'hook.mjs');
fs.writeFileSync(HOOK, "export async function resolve(s, c, next) { if (/collect\\.mjs$/.test(s)) throw new Error('SENTINEL collect.mjs imported'); return next(s, c); }\n");
const REG = path.join(path.dirname(HOOK), 'reg.mjs');
fs.writeFileSync(REG, "import { register } from 'node:module'; register(" + JSON.stringify(pathToFileURL(HOOK).href) + ");\n");

const good = { type: 'serp', query: 'homes for sale Pinecrest', city: 'Pinecrest', state: 'FL', typed: 'homes for sale Pinecrest, FL', result: 'PASS', status: 200, boxHeld: true, canonical: 'Pinecrest,Florida,United States', results: ['Pinecrest, FL Homes for Sale', 'Pinecrest FL Real Estate'], serp: { organic: [{ title: 'Pinecrest, FL Homes for Sale', url: 'https://x.example/a' }] } };
const off = { ...good, query: 'buy a home Elmvale', city: 'Elmvale', typed: 'buy a home Elmvale, FL', canonical: 'Elmvale,Florida,United States', results: ['Elmvale NE Real Estate', 'Elmvale, NE Homes for Sale'], serp: { organic: [{ title: 'Elmvale NE Real Estate', url: 'https://x.example/b' }] } };
const snapOf = (rows, client = 'quill.example') => ({ client, at: '2026-12-13T10:00:00.000Z', egress: 'us 0.0.0.0', profile: { id: client, locale: 'en-US', serviceAreas: [{ city: 'Pinecrest', state: 'FL' }, { city: 'Elmvale', state: 'FL' }] }, seeds: [], data: { browser: rows }, timing: {} });
function snapFile(obj, raw) { const f = path.join(tmp('snap'), 's.json'); fs.writeFileSync(f, raw !== undefined ? raw : JSON.stringify(obj)); return f; }
const run = (pewp, env) => spawnSync(process.execPath, ['--import', pathToFileURL(REG).href, SCRIPT, pewp], { encoding: 'utf8', timeout: 60000, env: { ...process.env, OMNIFRAME_SNAPSHOT_FROM: '', ...env } });
const lastOut = (r) => r.stdout.trim().split('\n').pop();
const serpFiles = (pewp) => { const d = path.join(pewp, 'captures', 'serp'); return fs.existsSync(d) ? fs.readdirSync(d).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) : []; };

test('T1 a replay writes the capture files, exits 0, never imports collect.mjs, prints replayed:true', () => {
  const pewp = world('t1'), r = run(pewp, { OMNIFRAME_SNAPSHOT_FROM: snapFile(snapOf([good])) });
  assert.equal(r.status, 0, r.stderr.slice(-400));
  const o = JSON.parse(r.stdout); assert.equal(o.replayed, true); assert.equal(o.errorRows, 0); assert.ok(o.written && o.dataCounts);
  const caps = serpFiles(pewp); assert.equal(caps.length, 1, r.stdout.slice(0, 900)); assert.equal(caps[0].blocked, undefined);
});

test('T2 missing file, not JSON, no data, browser not an array, wrong client: exit 3, BLOCKED line, no captures dir', () => {
  const bad = { missing: path.join(tmp('none'), 'nope.json'), notjson: snapFile(null, '{oops'), nodata: snapFile({ client: 'quill.example' }),
    notarray: snapFile({ client: 'quill.example', data: { browser: {} } }), other: snapFile(snapOf([good], 'other.example')) };
  for (const [k, f] of Object.entries(bad)) {
    const pewp = world('t2' + k), r = run(pewp, { OMNIFRAME_SNAPSHOT_FROM: f });
    assert.equal(r.status, 3, k + ' ' + r.stderr.slice(-300));
    assert.match(lastOut(r), /^BLOCKED: .+ \| unblocks: .+/, k + ': ' + lastOut(r));
    assert.equal(fs.existsSync(path.join(pewp, 'captures')), false, k + ': captures dir created');
  }
});

test('T3 a serp PASS whose page is off-place is not written as PASS; the good row is', () => {
  const pewp = world('t3'), r = run(pewp, { OMNIFRAME_SNAPSHOT_FROM: snapFile(snapOf([good, off, { ...good, query: 'x walled', result: 'BLOCK' }])) });
  assert.equal(r.status, 0, r.stderr.slice(-400));
  assert.equal(JSON.parse(r.stdout).errorRows, 2);
  const by = Object.fromEntries(serpFiles(pewp).map((c) => [c.query, c]));
  assert.equal(by['homes for sale Pinecrest'].blocked, undefined);
  assert.match(by['buy a home Elmvale'].blocked || '', /ERROR/); assert.deepEqual(by['buy a home Elmvale'].organic, []);
  assert.match(by['x walled'].blocked || '', /ERROR|BLOCK/);
});

test('T4 without the env var the normal path runs (an empty run folder is BLOCKED exit 3 at the profile)', () => {
  const r = run(tmp('t4'), {});
  assert.equal(r.status, 3); assert.doesNotMatch(r.stdout + r.stderr, /replay/i);
});
