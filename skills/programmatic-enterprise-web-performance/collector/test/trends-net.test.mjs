// trends-net.test.mjs -- dependency-free, NO network: the transport is an injected fake. Tests trendsNet (the Google Trends
// explore-token -> comparedgeo network read, no browser) and the trends() wiring (network first, real-Edge read as the fallback).
// UNPROVEN live: it runs clean on a US exit only on a real run.
// Run: node --max-old-space-size=512 --test --test-timeout=60000 test/trends-net.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { trendsNet, trends } from '../src/sources-extra.mjs';

const FX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const XSSI = ")]}',\n";
const GEO_BODY = XSSI + JSON.stringify({ default: { geoMapData: [{ geoName: 'California', value: [90], hasData: [true] }, { geoName: 'Texas', value: [40], hasData: [true] }] } });
const WIDGET_REQUEST = { geo: { country: 'US' }, comparisonItem: [{ time: '2025-12-13 2026-12-13', complexKeywordsRestriction: { keyword: [{ type: 'BROAD', value: 'hard money loans' }] } }], resolution: 'REGION', locale: 'en-US', requestOptions: { property: '', backend: 'IZG', category: 0 } };
const EXPLORE_BODY = XSSI + JSON.stringify({ widgets: [
  { id: 'TIMESERIES', token: 'TS-TOK', request: { x: 1 } },
  { id: 'GEO_MAP', token: 'TOK', request: WIDGET_REQUEST },
  { id: 'RELATED_QUERIES', token: 'RQ-TOK', request: { y: 2 } },
] });
const SORRY = '<html><head><title>Sorry...</title></head><body>Our systems have detected unusual traffic. /sorry/index</body></html>';

// a fake curl: answers by the URL (the last argument); records every call so a test can read the arguments
function fakeCurl(answers) {
  const calls = [];
  const exec = async (args) => {
    calls.push(args);
    const url = args[args.length - 1];
    const step = url.includes('/widgetdata/comparedgeo') ? 'geo' : url.includes('/api/explore') ? 'explore' : 'other';
    const a = answers[step];
    if (a instanceof Error) throw a;
    return a;
  };
  return { exec, calls };
}
const urlOf = (args) => args[args.length - 1];
const reqOf = (u) => JSON.parse(new URL(u).searchParams.get('req'));

test('T1 a comparedgeo body (XSSI prefix + default.geoMapData) parses into regions with California at 90', async () => {
  const { exec } = fakeCurl({ explore: EXPLORE_BODY, geo: GEO_BODY });
  const r = await trendsNet('hard money loans', { exec });
  assert.ok(r, 'a result, not null');
  assert.ok(r.regions.some((g) => g.name === 'California' && g.value === 90), 'California 90 is in the regions: ' + JSON.stringify(r.regions));
  assert.ok(r.regions.some((g) => g.name === 'Texas' && g.value === 40));
});

test('T1b the saved real comparedgeo fixture parses through the same path (non-empty, values 0..100)', async () => {
  const real = fs.readFileSync(path.join(FX, 'google-trends-payload-1.json'), 'utf8');
  const { exec } = fakeCurl({ explore: EXPLORE_BODY, geo: real });
  const r = await trendsNet('plumber', { exec });
  assert.ok(r && r.regions.length > 0, 'real payload gives regions');
  assert.ok(r.regions.every((g) => g.name && g.value > 0 && g.value <= 100));
});

test('T2 two steps: explore first, then comparedgeo carrying the GEO_MAP token, widget.request and geo=US; import-trends shape back', async () => {
  const { exec, calls } = fakeCurl({ explore: EXPLORE_BODY, geo: GEO_BODY });
  const r = await trendsNet('hard money loans', { geo: 'US', socksPort: 1083, exec });
  assert.equal(calls.length, 2, 'exactly two requests');
  const [s1, s2] = calls.map(urlOf);
  assert.match(s1, /^https:\/\/trends\.google\.com\/trends\/api\/explore\?hl=en-US&tz=0&req=/, 'step 1 is the explore call');
  assert.deepEqual(reqOf(s1), { comparisonItem: [{ keyword: 'hard money loans', geo: 'US', time: 'today 12-m' }], category: 0, property: '' }, 'step 1 request json');
  assert.match(s2, /^https:\/\/trends\.google\.com\/trends\/api\/widgetdata\/comparedgeo\?hl=en-US&tz=0&req=/, 'step 2 is the comparedgeo call');
  const u2 = new URL(s2);
  assert.equal(u2.searchParams.get('token'), 'TOK', 'step 2 carries the GEO_MAP widget token (not TIMESERIES, not RELATED)');
  assert.equal(u2.searchParams.get('geo'), 'US', 'step 2 carries geo=US');
  assert.deepEqual(reqOf(s2), WIDGET_REQUEST, 'step 2 carries the widget.request');
  for (const a of calls) {
    assert.ok(a.includes('--socks5-hostname') && a.includes('127.0.0.1:1083'), 'every call goes through the US SOCKS port given');
    assert.ok(a.includes('--compressed') && a.includes('-s') && a.includes('-m') && a.includes('30'));
    assert.ok(a.includes('Accept-Language: en-US,en;q=0.9'));
  }
  assert.ok(calls[0].includes('-c') && calls[1].includes('-b'), 'cookies written at step 1 and sent at step 2');
  assert.equal(calls[0][calls[0].indexOf('-c') + 1], calls[1][calls[1].indexOf('-b') + 1], 'one cookie jar across both calls');
  assert.equal(r.service, 'hard money loans');
  assert.equal(r.period, 'past 12 months');
  assert.equal(r.geo, 'US');
  assert.equal(r.address, 'https://trends.google.com/trends/explore?geo=US&q=hard%20money%20loans');
  assert.equal(r.source, 'google-trends-net');
  assert.ok(Number.isFinite(r.at));
  assert.deepEqual(r.regions, [{ name: 'California', value: 90 }, { name: 'Texas', value: 40 }]);
});

test('T2b the cookie jar lives in the OS temp dir during the read and is gone after (also after a wall)', async () => {
  for (const answers of [{ explore: EXPLORE_BODY, geo: GEO_BODY }, { explore: SORRY }]) {
    const { exec, calls } = fakeCurl(answers);
    await trendsNet('x', { exec });
    const jar = calls[0][calls[0].indexOf('-c') + 1];
    assert.ok(path.resolve(jar).startsWith(path.resolve(os.tmpdir())), 'the jar is under the OS temp dir: ' + jar);
    assert.equal(fs.existsSync(jar), false, 'the cookie jar is deleted');
    assert.equal(fs.existsSync(path.dirname(jar)), false, 'its temp folder is deleted too');
  }
});

test('T3 walled: a /sorry body at step 1 -> null and no step 2; a /sorry body at step 2 -> null', async () => {
  const w1 = fakeCurl({ explore: SORRY, geo: GEO_BODY });
  assert.equal(await trendsNet('x', { exec: w1.exec }), null, 'wall at step 1');
  assert.equal(w1.calls.length, 1, 'no step 2 after a wall');
  const w2 = fakeCurl({ explore: EXPLORE_BODY, geo: SORRY });
  assert.equal(await trendsNet('x', { exec: w2.exec }), null, 'wall at step 2');
  const w3 = fakeCurl({ explore: '<html>Error 429 (Too Many Requests)!!1</html>', geo: GEO_BODY });
  assert.equal(await trendsNet('x', { exec: w3.exec }), null, 'a 429 body at step 1');
  const w4 = fakeCurl({ explore: EXPLORE_BODY, geo: '<html>429 Too Many Requests</html>' });
  assert.equal(await trendsNet('x', { exec: w4.exec }), null, 'a 429 body at step 2');
});

test('T4 no GEO_MAP widget (or no token) -> null; an empty or regionless comparedgeo -> null; a failed curl -> null', async () => {
  const noWidget = XSSI + JSON.stringify({ widgets: [{ id: 'TIMESERIES', token: 'T', request: {} }] });
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: noWidget, geo: GEO_BODY }).exec }), null, 'no GEO_MAP');
  const noToken = XSSI + JSON.stringify({ widgets: [{ id: 'GEO_MAP', request: {} }] });
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: noToken, geo: GEO_BODY }).exec }), null, 'GEO_MAP without a token');
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: XSSI + '{"widgets":[]}', geo: GEO_BODY }).exec }), null, 'empty widgets');
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: 'not json', geo: GEO_BODY }).exec }), null, 'unparsable explore');
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: EXPLORE_BODY, geo: XSSI + '{"default":{"geoMapData":[]}}' }).exec }), null, 'empty regions');
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: EXPLORE_BODY, geo: '' }).exec }), null, 'empty body');
  assert.equal(await trendsNet('x', { exec: fakeCurl({ explore: new Error('curl exit 7') }).exec }), null, 'a failed transport is null, not a throw');
});

// ---- the trends() wiring: network first, the real-Edge read only as the fallback ----
const noPace = async () => {};
const boom = async () => { throw new Error('must not be called'); };

test('T5 trends(): the network read wins, carries client.state, and the datacenter + real-Edge reads are not touched', async () => {
  const seen = [];
  const net = async (service, o) => { seen.push([service, o]); return { service, period: 'past 12 months', geo: 'US', address: 'a', regions: [{ name: 'California', value: 90 }], source: 'google-trends-net', at: 1 }; };
  const r = await trends('plumber', 'US', { egress: 'us2', clientState: 'California', deps: { net, pace: noPace, readPage: boom, usBrowserRead: boom } });
  assert.equal(r.source, 'google-trends-net');
  assert.deepEqual(r.client, { state: 'California' });
  assert.deepEqual(r.regions, [{ name: 'California', value: 90 }]);
  assert.equal(seen[0][1].geo, 'US');
  assert.equal(seen[0][1].socksPort, 1082, 'egress us2 resolves to its registry SOCKS port');
});

test('T6 trends(): network null -> the real-Edge read is still the fallback; both null -> null', async () => {
  const net = async () => null;
  const edge = async () => ({ robot: false, regions: [{ name: 'Texas', value: 77 }] });
  const r = await trends('plumber', 'US', { clientState: 'Texas', deps: { net, pace: noPace, readPage: async () => ({ extracted: null }), usBrowserRead: edge } });
  assert.equal(r.source, 'us-browser-reader');
  assert.deepEqual(r.client, { state: 'Texas' });
  const none = await trends('plumber', 'US', { deps: { net, pace: noPace, readPage: async () => ({ extracted: null }), usBrowserRead: async () => null } });
  assert.equal(none, null, 'both null -> null (no fake number)');
});
