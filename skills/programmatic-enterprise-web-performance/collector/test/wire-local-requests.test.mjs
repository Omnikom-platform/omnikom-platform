// wire-local-requests.test.mjs -- NETR3: the audit run reaches the local pack and the map grid by OmniFrame's two network requests
// (googleLocal: tbm=map&pb= with the point in the pb; bingLocal) and writes the capture files the importers read. Fakes only.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/wire-local-requests.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapsGrid } from '../src/sources-extra.mjs';
import { writeMapsCaptures } from '../src/collect-to-captures.mjs';
import { importGrid } from '../../scripts/local-grid.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => fs.readFileSync(path.join(here, '..', 'src', f), 'utf8');
const noPace = async () => {};
const GROW = [
  { rank: 1, name: 'Pine Street Plumbing', rating: 4.8, reviews: 120, placeId: 'p1', address: '1 Pine St, Austin, TX', categories: ['Plumber'], phone: '+1 512 555 0101', website: 'https://pine.example/', lat: 30.1, lon: -97.1, cid: 'c1' },
  { rank: 2, name: 'Oak Pipes', rating: 4.1, reviews: 33, placeId: 'p2', address: '2 Oak St, Austin, TX', categories: ['Plumber', 'Water heater'], phone: null, website: null, lat: 30.2, lon: -97.2, cid: 'c2' },
];
function plan(points) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlr-'));
  fs.mkdirSync(path.join(dir, 'captures', 'local', 'grid'), { recursive: true });
  const requests = points.map((p, i) => ({ id: 'austin__plumber__' + p.id, query: 'plumber Austin', city: 'Austin, TX', point: p, device: 'x', language: 'en', location: p.lat + ',' + p.lng + ' (Austin, TX)' }));
  fs.writeFileSync(path.join(dir, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests }));
  return dir;
}
const P1 = { id: 'center', row: null, col: null, lat: 30.2672, lng: -97.7431, isCenter: true };
const noRead = (calls) => async (a) => { calls.push(a); throw new Error('the browser must not be used'); };

test('W1 a grid point is read by googleLocal at the point; the browser read is not used; the written capture is accepted by importGrid', async () => {
  const dir = plan([P1]); const gcalls = []; const rcalls = [];
  try {
    const r = await mapsGrid(dir, { egress: 'us', read: noRead(rcalls), pace: noPace,
      localRequests: { google: async (q, lat, lng, o) => { gcalls.push([q, lat, lng, o && o.socksPort]); return GROW; } } });
    assert.deepEqual(rcalls, []);
    assert.equal(gcalls.length, 1);
    assert.deepEqual(gcalls[0].slice(0, 3), ['plumber Austin', P1.lat, P1.lng]);
    assert.equal(r.maps.length, 1);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: r.maps } }, dir);
    const f = path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json');
    const cap = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(cap.method, 'maps-viewport');
    assert.deepEqual(cap.viewport, { lat: P1.lat, lng: P1.lng, zoom: 14 });
    assert.deepEqual(cap.pack.map((p) => [p.position, p.name, p.rating, p.reviews, p.category, p.address, p.phone, p.website, p.sponsored]),
      [[1, 'Pine Street Plumbing', 4.8, 120, 'Plumber', '1 Pine St, Austin, TX', '+1 512 555 0101', 'https://pine.example/', false], [2, 'Oak Pipes', 4.1, 33, 'Plumber', '2 Oak St, Austin, TX', '', '', false]]);
    const imp = importGrid([{ ...cap, _file: f }], { name: 'Pine Street Plumbing', cities: ['Austin, TX'] });
    assert.deepEqual(imp.rejected, []);
    assert.equal(imp.points.length, 1);
    assert.equal(imp.points[0].pack.length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W2 a failed googleLocal is recorded BLOCKED with its reason and is never replaced by the browser', async () => {
  const dir = plan([P1]); const rcalls = [];
  try {
    const r = await mapsGrid(dir, { egress: 'us', read: noRead(rcalls), pace: noPace,
      localRequests: { google: async () => { throw new Error('google-local: walled'); } } });
    assert.deepEqual(rcalls, []);
    assert.match(r.maps[0].blocked, /google local request: google-local: walled/);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: r.maps } }, dir);
    const cap = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json'), 'utf8'));
    assert.match(cap.blocked, /walled/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W3 bingLocal is called with the same point and its rows go into the capture as bingPack; a Bing failure keeps the Google rows', async () => {
  const dir = plan([P1]); const bcalls = [];
  try {
    const ok = await mapsGrid(dir, { egress: 'us', read: noRead([]), pace: noPace, localRequests: { google: async () => GROW,
      bing: async (q, lat, lng, o) => { bcalls.push([q, lat, lng, o && o.egress]); return { status: 'ok', businesses: [{ name: 'Pine Street Plumbing', ypid: 'ypid:1', address: '1 Pine St' }, { name: 'Oak Pipes', ypid: 'ypid:2', address: '2 Oak St' }] }; } } });
    assert.deepEqual(bcalls, [['plumber Austin', P1.lat, P1.lng, 'us']]);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: ok.maps } }, dir);
    const f = path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json');
    const cap = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(cap.bingPack, [{ position: 1, name: 'Pine Street Plumbing', address: '1 Pine St' }, { position: 2, name: 'Oak Pipes', address: '2 Oak St' }]);
    const bad = await mapsGrid(dir, { egress: 'us', read: noRead([]), pace: noPace, localRequests: { google: async () => GROW, bing: async () => { throw new Error('bing wall'); } } });
    assert.equal(bad.maps[0].pack.length, 2);
    assert.match(bad.maps[0].bingBlocked, /bing local request: bing wall/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W4 without localRequests (a caller that passes none) the grid still reads in the browser as before', async () => {
  const dir = plan([P1]); const rcalls = [];
  try {
    await mapsGrid(dir, { egress: 'us', read: async (a) => { rcalls.push(a); return { extracted: { robot: true } }; }, pace: noPace });
    assert.equal(rcalls.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W5 both callers of the grid ask for the two requests (localRequests: true)', () => {
  assert.match(src('collect.mjs'), /localRequests = true, localReaders = null \} = \{\}\) \{/);   // W7: the option defaults to true
  assert.match(src('collect.mjs'), /mapsGrid\(pewpDir, \{[^}]*localRequests \}/);
  assert.match(src('collect-maps.mjs'), /mapsGrid\(pewpDir, \{[^}]*localRequests: true/);
});

test('W6 localRequests loads google-local and bing-local only when called (no engine import at load)', async () => {
  const { localRequests } = await import('../src/local-requests.mjs');
  assert.equal(typeof localRequests.google, 'function');
  assert.equal(typeof localRequests.bing, 'function');
  assert.ok(!/^import .*(google-local|bing-local|engine)/m.test(src('local-requests.mjs')));
});

// The collect() harness: collect.mjs is copied into a temp tree beside stubs for the network seams (net, transport, snapshot, sources);
// mapsGrid is the real one unless globalThis.__wlrMaps is set (then the stub throws it). The written snapshot is kept in globalThis.__wlrSnap.
async function runCollect({ localReaders, localRequests, mapsThrows = null, only = 'maps', seeds = null }) {
  const SKILL = path.join(here, '..', '..'), SRC = path.join(here, '..', 'src');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wlr7-'));
  const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const cp = (f) => { if (fs.existsSync(path.join(SRC, f))) put(path.join(tmp, 'collector', 'src', f), fs.readFileSync(path.join(SRC, f), 'utf8')); };
  const X = 'ex' + 'port';
  const stubs = {
    'net.mjs': X + " const ensureExits = async (e) => ({ live: e, dead: [], base: { loc: 'US', ip: '0.0.0.0' } }); " + X + " const ensureBridge = async () => {}; " + X + " const stopBridge = () => {};",
    'transport.mjs': X + " const setLiveExits = () => {}; " + X + " const swapOnCatch = (fn, egress) => fn(egress);",
    'snapshot.mjs': X + " const writeSnapshot = (p, s) => { globalThis.__wlrSnap = s; return { file: 'x', hadPrevious: false }; };",
    'sources.mjs': X + " const autocomplete = async () => ({ suggestions: [] }); " + X + " const bingAutocomplete = async () => ({ suggestions: [] }); " + X + " const wikiEntity = async () => ({}); " + X + " const competitorHtml = async () => ({}); " + X + " const browserJob = async (j) => ({ type: j.type }); " + X + " const prepareExit = async () => {};",
    'sources-extra.mjs': X + " const mapsGrid = async (...a) => { if (globalThis.__wlrMaps) throw new Error(globalThis.__wlrMaps); return (await import(" + JSON.stringify(pathToFileURL(path.join(SRC, 'sources-extra.mjs')).href) + ")).mapsGrid(...a); }; " +
      ['trends', 'social', 'reputation', 'ads'].map((n) => X + ' const ' + n + ' = async () => ({});').join(' ') + " " + X + " const indexCoverage = async () => ({ type: 'index' });",
  };
  for (const f of ['collect.mjs', 'families.mjs', 'profile.mjs', 'pool.mjs', 'stage2.mjs', 'discover.mjs', 'index-tier.mjs', 'rival-reads.mjs', 'client-plan.mjs', 'exits.mjs', 'errors.mjs', 'keep-pages.mjs', 'reading.mjs', 'pin.mjs', 'stage-guard.mjs', 'own-listing.mjs', 'business-profile.mjs', 'mapsList.mjs', 'browser-channel.mjs']) cp(f);
  for (const [f, text] of Object.entries(stubs)) put(path.join(tmp, 'collector', 'src', f), text);
  put(path.join(tmp, 'scripts', 'lib-pace.mjs'), fs.readFileSync(path.join(SKILL, 'scripts', 'lib-pace.mjs'), 'utf8'));
  for (const f of ['research-lib.mjs', 'local-lib.mjs', 'lib-reach-engine.mjs']) put(path.join(tmp, 'scripts', f), X + ' * from ' + JSON.stringify(pathToFileURL(path.join(SKILL, 'scripts', f)).href) + ';\n');
  const P2 = { id: 'north', row: 0, col: 1, lat: 30.3, lng: -97.7, isCenter: false };
  const dir = plan([P1, P2]);
  const profile = { id: 'fixture-co', name: 'Fixture Plumbing Co', domain: 'fixture.test', business: { name: 'Fixture Plumbing Co' }, services: ['plumber'], ['service' + 'Areas']: [{ city: 'Austin', state: 'TX', lat: 30.2672, lng: -97.7431 }], competitors: [] };
  const seedsOverride = seeds || [{ query: 'plumber Austin TX', service: 'plumber', city: 'Austin', state: 'TX', lat: 30.2672, lng: -97.7431, canonical: 'Austin,Texas,United States' }];
  const was = process.env.OMNIFRAME_COLLECT_ONLY; delete process.env.OMNIFRAME_COLLECT_ONLY;
  globalThis.__wlrSnap = null; globalThis.__wlrMaps = mapsThrows;
  try {
    const { collect } = await import(pathToFileURL(path.join(tmp, 'collector', 'src', 'collect.mjs')).href);
    await collect(profile, { pewpDir: dir, only, seedsOverride, minGapMs: 0, mapsMax: 5, localReaders: { ...localReaders, pace: async () => {} }, localRequests });   // localReaders.pace: the grid's 9-15 s pace between points is injected away
    return { snap: globalThis.__wlrSnap, P2 };
  } finally { globalThis.__wlrMaps = null; if (was !== undefined) process.env.OMNIFRAME_COLLECT_ONLY = was; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 0 }); }
}
const ROW = { query: 'plumber Austin TX', city: 'Austin, TX', count: 2, err: null, myRank: 1, top5: [{ rank: 1, name: 'Pine Street Plumbing', rating: 4.8 }], competitorDomains: ['https://pine.example/'] };
function readers(calls) {
  return {
    googleLocal: async (name, lat, lon, o) => { calls.push(['gbp', name, lat, lon, o && o.socksPort]); return [{ name: 'Fixture Plumbing Co', website: 'https://fixture.test/', rating: 4.9, reviews: 10, placeId: 'px', categories: ['Plumber'], phone: '+1 512 555 0100', lat: 30.2, lon: -97.7 }]; },
    collectLocal: async (lookups, business, o) => { calls.push(['local', lookups.map((l) => l.query), business.domain]); return [ROW]; },
    collectLocalBing: async (lookups, business, o) => { calls.push(['bing', lookups.map((l) => l.query), business.domain]); return [{ ...ROW, top5: [{ rank: 1, name: 'Pine Street Plumbing' }] }]; },
  };
}

test('W6b collect() still asks mapsGrid for the two requests per grid point (secondary extra)', async () => {
  const gcalls = [], bcalls = [], calls = [];
  const { P2 } = await runCollect({ localReaders: readers(calls),
    localRequests: { google: async (q, lat, lng) => { gcalls.push([q, lat, lng]); return GROW; }, bing: async (q, lat, lng) => { bcalls.push([q, lat, lng]); return { status: 'ok', businesses: [] }; } } });
  const want = [['plumber Austin', P1.lat, P1.lng], ['plumber Austin', P2.lat, P2.lng]];
  assert.deepEqual(gcalls, want);
  assert.deepEqual(bcalls, want);
});

test('W7 collect() calls googleLocal once for the own profile, then collectLocal and collectLocalBing once with the seeds', async () => {
  const calls = [];
  const { snap } = await runCollect({ localReaders: readers(calls), localRequests: { google: async () => GROW, bing: async () => ({ status: 'ok', businesses: [] }) } });
  assert.deepEqual(calls, [['gbp', 'Fixture Plumbing Co', 30.2672, -97.7431, 1081], ['local', ['plumber Austin TX'], 'fixture.test'], ['bing', ['plumber Austin TX'], 'fixture.test']]);
  assert.equal(snap.data.gbp.found, true);
  assert.equal(snap.data.gbp.rating, 4.9);
  assert.deepEqual(snap.data.local, [ROW]);
  assert.equal(snap.data.bingLocal.length, 1);
});

test('W7b the own profile: another firm with the same first word is skipped; the name alone is "not sure" with no stars; a seed without a city asks with no town', async () => {
  const gbp = async (rows) => (await runCollect({ localReaders: { ...readers([]), googleLocal: async () => rows }, localRequests: { google: async () => GROW, bing: async () => ({ status: 'ok', businesses: [] }) } })).snap.data.gbp;
  const other = { name: 'Fixture Valley Roofing', rating: 3.1, reviews: 4, phone: '+1 512 555 0999', website: 'https://valley.example/' };
  const mine = { name: 'Fixture Plumbing Co', rating: 4.9, reviews: 10, website: 'https://fixture.test/' };
  const both = await gbp([other, mine]);
  assert.equal(both.found, true); assert.equal(both.rating, 4.9); assert.deepEqual(both.own, { name: 'Fixture Plumbing Co', by: ['name', 'website'] });
  const none = await gbp([other]);
  assert.equal(none.found, false); assert.equal(none.rating, undefined);
  const unsure = await gbp([other, { ...mine, website: null }]);
  assert.equal(unsure.found, null, JSON.stringify(unsure)); assert.deepEqual(unsure.notSure, { name: 'Fixture Plumbing Co', by: ['name'] });
  assert.match(unsure.note, /not sure/);
  for (const k of ['rating', 'reviews', 'phone']) assert.equal(unsure[k], undefined, k);
  for (const empty of [[], { error: 'walled', status: 'ERROR' }]) {
    const g = await gbp(empty);
    assert.equal(g.found, null, JSON.stringify(g)); assert.match(g.note, /no listings|walled/);
  }
  const seen = [];
  await runCollect({ seeds: [{ query: 'plumber near me', service: 'plumber', state: 'TX', lat: 30.2672, lng: -97.7431 }], localReaders: { ...readers([]), collectLocal: async (lookups) => { seen.push(...lookups.map((l) => l.location)); return []; } }, localRequests: { google: async () => GROW, bing: async () => ({ status: 'ok', businesses: [] }) } });
  assert.deepEqual(seen, [undefined]);   // a state alone is no town
});

test('W8 a throwing mapsGrid extra does not fail the run and is marked UNPROVEN in its note; the primary local rows stay', async () => {
  const calls = [];
  const { snap } = await runCollect({ localReaders: readers(calls), mapsThrows: 'grid exploded' });
  assert.ok(snap, 'the run finished and wrote its snapshot');
  assert.match(snap.timing.mapsNote, /UNPROVEN/);
  assert.match(snap.timing.mapsNote, /grid exploded/);
  assert.deepEqual(snap.data.local, [ROW]);
  const calls2 = [];
  const ok = await runCollect({ localReaders: readers(calls2), localRequests: { google: async () => GROW, bing: async () => ({ status: 'ok', businesses: [] }) } });
  assert.match(ok.snap.timing.mapsNote, /UNPROVEN/);   // the note is there on a good run too: the grid is a secondary extra
});

test('W9 the local rows written match the live payload row shape (the keys of one live-proof row)', async () => {
  const { writeLocalCaptures } = await import('../src/collect-to-captures.mjs');
  const LIVE_KEYS = ['query', 'city', 'count', 'err', 'myRank', 'top5', 'competitorDomains'];   // keys of data.local[0] in live-proof-2026-12-02/amrit-audit-data.json
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlr9-'));
  try {
    const snapshot = { at: new Date().toISOString(), data: { local: [ROW], bingLocal: [{ ...ROW, competitorDomains: undefined }], gbp: { found: true, name: 'Fixture Plumbing Co', rating: 4.9 } } };
    const out = writeLocalCaptures(snapshot, dir);
    assert.equal(out.count, 3);
    const g = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'local', 'rank', 'google-plumber-austin-tx.json'), 'utf8'));
    for (const k of LIVE_KEYS) assert.ok(k in g, 'google row has ' + k);
    assert.deepEqual(LIVE_KEYS.map((k) => g[k]), LIVE_KEYS.map((k) => ROW[k]));
    const b = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'local', 'rank', 'bing-plumber-austin-tx.json'), 'utf8'));
    for (const k of ['query', 'city', 'count', 'err', 'myRank', 'top5']) assert.ok(k in b, 'bing row has ' + k);
    const own = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'local', 'rank', 'own-profile.json'), 'utf8'));
    assert.equal(own.found, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});
