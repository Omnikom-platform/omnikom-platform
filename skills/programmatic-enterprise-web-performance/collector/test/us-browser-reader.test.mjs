// us-browser-reader.test.mjs -- dependency-free, no network. Tests the PARSERS against saved real-Edge fixtures.
// Run: node --max-old-space-size=512 --test --test-timeout=60000 test/us-browser-reader.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSerpHtml, parseTrends } from '../src/us-browser-reader.mjs';

const FX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (f) => fs.readFileSync(path.join(FX, f), 'utf8');

// ---- Case A: Google organic SERP parser ----
test('A1 real US Google /search HTML -> >=5 organic rows {title,url} + located city', () => {
  const r = parseSerpHtml(read('google-serp-us.html'));
  assert.equal(r.robot, false, 'a real results page is not a robot page');
  assert.ok(r.rows.length >= 5, 'at least 5 organic rows, got ' + r.rows.length);
  for (const row of r.rows) {
    assert.ok(typeof row.title === 'string' && row.title.length > 0, 'row has a title');
    assert.match(row.url, /^https?:\/\//, 'row url is absolute http(s): ' + row.url);
    assert.doesNotMatch(row.url, /(^https?:\/\/(www\.)?google\.com)|\/aclk|\/search\?/, 'organic rows exclude google/ads: ' + row.url);
  }
  // distinct destinations (not the same link 5x)
  assert.ok(new Set(r.rows.map(x => x.url)).size >= 5, 'rows are distinct');
  assert.ok(/omaha/i.test(r.footer) || /omaha/i.test(r.footerCity), 'the located city appears in the footer: ' + r.footerCity);
});

test('A1b real US Google /search HTML, modern goto layout -> >=5 organic rows from the <cite> display URL', () => {
  const r = parseSerpHtml(read('google-serp-us-goto.html'));
  assert.equal(r.robot, false, 'a real results page is not a robot page');
  assert.ok(r.rows.length >= 5, 'at least 5 organic rows from the goto/cite layout, got ' + r.rows.length);
  for (const row of r.rows) {
    assert.ok(typeof row.title === 'string' && row.title.length > 0, 'row has a title');
    assert.match(row.url, /^https?:\/\//, 'row url is absolute http(s): ' + row.url);
    assert.doesNotMatch(row.url, /(^https?:\/\/(www\.)?google\.com)|\/aclk|\/search\?|\/goto\?/, 'organic rows exclude google/ads/goto: ' + row.url);
  }
  assert.ok(new Set(r.rows.map(x => x.url)).size >= 5, 'rows are distinct');
  assert.ok(/omaha/i.test(r.footer) || /omaha/i.test(r.footerCity), 'the located city appears in the footer: ' + r.footerCity);
});

test('A2 mutant: /sorry robot HTML -> {robot:true} and NO fabricated rows', () => {
  const r = parseSerpHtml(read('google-serp-sorry.html'));
  assert.equal(r.robot, true, 'the robot page is flagged robot:true');
  assert.equal(r.rows.length, 0, 'a robot page yields zero rows (never fake)');
});

// ---- Case B: Google Trends region payload parser ----
test('B1 real comparedgeo widgetdata -> non-empty region series {name,value}', () => {
  const r = parseTrends(read('google-trends-payload-1.json'));
  assert.ok(r && Array.isArray(r.regions) && r.regions.length > 0, 'non-empty regions');
  for (const g of r.regions) {
    assert.ok(typeof g.name === 'string' && g.name.length > 0, 'region has a name');
    assert.ok(Number.isFinite(g.value), 'region has a numeric value');
    assert.ok(g.value >= 0 && g.value <= 100, 'trends value is 0..100: ' + g.value);
  }
});

test('B2 mutant: empty payload -> null (no fake number)', () => {
  assert.equal(parseTrends(read('google-trends-empty.txt')), null);
});

test('B3 mutant: robot/HTML payload -> null (no fake number)', () => {
  assert.equal(parseTrends(read('google-trends-robot.html')), null);
});

test('B4 real HTTP 429 (Too Many Requests) Trends page -> null (a rate wall is never a fake number)', () => {
  const html = read('google-trends-429.html');
  assert.match(html, /429|Too Many Requests/i, 'the captured page really is a 429 wall');
  assert.equal(parseTrends(html), null, 'a 429 wall yields null, never a fabricated region series');
});

// ---- Case C: the walled-fallback shape feeds the existing capture importer unchanged ----
import { writeSerpCaptures, writeTrendsCaptures } from '../src/collect-to-captures.mjs';
import os from 'node:os';

test('C1 parser rows -> serpViaUsBrowser shape -> writeSerpCaptures writes an importer-shaped capture', () => {
  const p = parseSerpHtml(read('google-serp-us.html'));
  // identical transform to sources.mjs serpViaUsBrowser()
  const organic = p.rows.map((row, i) => ({ position: i + 1, url: row.url, title: row.title }));
  const serp = { organic, footer: p.footer || '', paa: [], relatedSearches: [], resultStats: '', aiOverview: { present: false, text: '', sources: [] } };
  const snapshot = { at: new Date().toISOString(), egress: 'us',
    profile: { locale: 'en-US', serviceAreas: [{ city: 'Omaha', state: 'NE', stateName: 'Nebraska' }] },
    data: { browser: [{ type: 'serp', query: 'real estate agent omaha ne', city: 'Omaha', canonical: 'Omaha,Nebraska,United States', device: 'desktop', status: 200, result: 'PASS', serp, source: 'us-browser-reader', at: Date.now() }] } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's5cap-'));
  const out = writeSerpCaptures(snapshot, dir);
  assert.equal(out.count, 1, 'one serp capture written');
  const cap = JSON.parse(fs.readFileSync(out.files[0], 'utf8'));
  assert.ok(cap.organic.length >= 5, 'capture carries the organic rows');
  assert.ok(cap.organic[0].url && cap.organic[0].title, 'importer shape {url,title}');
  assert.ok(/omaha/i.test(cap.location.footer), 'capture footer carries the located city');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('C2 trends regions -> writeTrendsCaptures writes an importer-shaped capture', () => {
  const t = parseTrends(read('google-trends-payload-1.json'));
  const snapshot = { at: new Date().toISOString(),
    profile: { locale: 'en-US', serviceAreas: [{ city: 'Omaha', state: 'NE' }] },
    data: { trends: [{ service: 'real estate agent', period: 'past 12 months', geo: 'US', address: 'https://trends.google.com/...', regions: t.regions, client: { state: null }, at: Date.now() }] } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's5cap-'));
  const out = writeTrendsCaptures(snapshot, dir);
  assert.equal(out.count, 1, 'one trends capture written');
  const cap = JSON.parse(fs.readFileSync(out.files[0], 'utf8'));
  assert.ok(cap.regions.length > 0 && Number.isFinite(cap.regions[0].value), 'capture carries the region series');
  fs.rmSync(dir, { recursive: true, force: true });
});
