// Adapter acceptance (B-INDEX/B-TRENDS/B-SOCIAL/B-REP/B-ADS): each engine importer's check() accepts a well-formed
// collector capture and REJECTS a malformed one. Pure check() — no IO, no US tunnel (the tunnel only gathers the live page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { def as indexDef } from './import-index.mjs';
import { def as trendsDef } from './import-trends.mjs';
import { def as socialDef } from './import-social.mjs';
import { def as repDef } from './import-reputation.mjs';
import { def as adsDef } from './import-ads.mjs';

const C = { capturedAt: '2026-12-01T18:00:00Z', browser: 'omnikom antidetect collector (US exit)' };
const ok = (r) => { assert.deepEqual(r.errors, [], 'expected accept but got: ' + r.errors.join('; ')); assert.ok(r.row, 'no row emitted'); };
const bad = (r) => { assert.ok(r.errors.length > 0, 'expected reject but check accepted it'); };

test('B-INDEX accepts valid, rejects no-count', () => {
  ok(indexDef.check({ ...C, engine: 'google', query: 'site:amritre.com', location: { requested: 'Tracy, CA' }, resultCountText: 'About 1,230 results', listedUrls: ['https://amritre.com/'] }));
  bad(indexDef.check({ ...C, engine: 'google', query: 'site:amritre.com', listedUrls: ['https://amritre.com/'] })); // no count, no countShown:false
});
test('B-TRENDS accepts valid, rejects missing client.state', () => {
  const base = { ...C, service: 'real estate agent', period: 'past 12 months', geo: 'US', address: 'https://trends.google.com/trends/explore?q=x', regions: [{ name: 'California', value: 87 }, { name: 'Texas', value: 60 }], metros: [{ name: 'Sacramento CA', value: 100 }] };
  ok(trendsDef.check({ ...base, client: { state: 'California', metro: 'Sacramento CA' } }));
  bad(trendsDef.check({ ...base })); // no client.state
});
test('B-SOCIAL accepts valid, rejects unknown platform', () => {
  ok(socialDef.check({ ...C, platform: 'instagram', kind: 'company', handle: '@x', profileUrl: 'https://instagram.com/x', followers: 1234, posts: 58, views: 98000, newestPostDate: '2026-10-20', linkTarget: 'https://amritre.com/', linkStatus: 200 }));
  bad(socialDef.check({ ...C, platform: 'myspace', profileUrl: 'https://myspace.com/x', followers: 10 }));
});
test('B-REP accepts valid, rejects leaked reviewer text (privacy wall)', () => {
  ok(repDef.check({ ...C, subject: 'client', site: 'google', url: 'https://g/x', listed: true, rating: 4.7, ratingScale: 5, reviewCount: 123, newestReviewDate: '2026-10-01' }));
  bad(repDef.check({ ...C, subject: 'client', site: 'google', url: 'https://g/x', listed: true, rating: 4.7, ratingScale: 5, reviewCount: 123, reviewText: 'great agent!' }));
});
test('B-ADS accepts valid, rejects missing advertiser', () => {
  ok(adsDef.check({ ...C, advertiser: 'client', library: 'google-transparency', region: 'US', url: 'https://adstransparency.google.com/x', running: true, adCount: 12, since: '2026-08-01', formats: ['text', 'image'] }));
  bad(adsDef.check({ ...C, library: 'google-transparency', running: false }));
});
