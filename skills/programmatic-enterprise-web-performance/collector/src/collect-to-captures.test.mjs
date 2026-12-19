import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeTrendsCaptures, writeSocialCaptures, writeReputationCaptures, writeAdsCaptures, writeMapsCaptures, writeIndexCaptures } from './collect-to-captures.mjs';

const SKILL = process.env.PEWP_SCRIPTS || fileURLToPath(new URL('../../scripts/', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));
function runImporter(mod, dirName, pewp) {
  try {
    const out = execFileSync('node', [path.join(SKILL, mod), 'https://amritre.com', '--dir', path.join(pewp, 'captures', dirName), '--cwd', pewp], { encoding: 'utf8', timeout: 60000 });
    return { code: 0, out };
  } catch (e) { return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') }; }
}
let pass = true;
const chk = (ok, msg) => { if (!ok) { pass = false; console.log('FAIL ' + msg); } else console.log('PASS ' + msg); };
const writeRaw = (pewp, dirName, name, obj) => { const f = path.join(pewp, 'captures', dirName, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj, null, 1)); };

// ---------- TRENDS ----------
{
  const snap = { at: '2026-12-01T06:00:00.000Z', egress: 'US', data: { trends: [{ service: 'hard money loans', at: '2026-12-01T06:00:00.000Z', period: 'past 12 months', geo: 'US', address: 'https://trends.google.com/trends/explore?geo=US&q=hard%20money%20loans', regions: [{ name: 'California', value: 87 }, { name: 'Texas', value: 60 }, { name: 'Nevada', value: 40 }], metros: [{ name: 'Sacramento CA', value: 100 }, { name: 'San Francisco CA', value: 80 }], client: { state: 'California', metro: 'Sacramento CA' } }] } };
  const p = tmp(); const res = writeTrendsCaptures(snap, p);
  const r = runImporter('import-trends.mjs', 'trends', p);
  chk(res.count === 1 && r.code === 0 && /OK trends: 1 rows/.test(r.out), 'trends clean: ' + r.out.split('\n')[0]);
  const p2 = tmp(); writeRaw(p2, 'trends', 'hard-money-loans.json', { service: 'hard money loans', period: 'past 12 months', geo: 'US', address: 'https://trends.google.com/x', regions: [{ name: 'California', value: 87 }] });
  const rm = runImporter('import-trends.mjs', 'trends', p2);
  chk(rm.code === 3 && /no client\.state/.test(rm.out), 'trends mutant (no client): exit 3 "no client.state"');
}
// ---------- SOCIAL ----------
{
  const snap = { at: '2026-12-01T06:00:00.000Z', data: { social: [{ platform: 'youtube', kind: 'channel', handle: '@amrit', profileUrl: 'https://youtube.com/@amrit', followers: 1200, posts: 58, views: 98000, newestPostDate: '2026-10-20', linkTarget: 'https://amritre.com', linkStatus: 200, linkNote: 'loads', at: '2026-12-01T06:00:00.000Z' }] } };
  const p = tmp(); const res = writeSocialCaptures(snap, p);
  const r = runImporter('import-social.mjs', 'social', p);
  chk(res.count === 1 && r.code === 0 && /OK social: 1 rows/.test(r.out), 'social clean: ' + r.out.split('\n')[0]);
  const p2 = tmp(); writeRaw(p2, 'social', 'youtube-amrit.json', { platform: 'youtube', profileUrl: 'https://youtube.com/@amrit', followers: null });
  const rm = runImporter('import-social.mjs', 'social', p2);
  chk(rm.code === 3 && /followers must be a number/.test(rm.out), 'social mutant (null followers): exit 3 "followers must be a number"');
}
// ---------- REPUTATION ----------
{
  const snap = { at: '2026-12-01T06:00:00.000Z', data: { reputation: [{ subject: 'client', site: 'google', url: 'https://maps.google.com/x', listed: true, rating: 4.7, ratingScale: 5, reviewCount: 123, newestReviewDate: '2026-10-01', at: '2026-12-01T06:00:00.000Z' }] } };
  const p = tmp(); const res = writeReputationCaptures(snap, p);
  const r = runImporter('import-reputation.mjs', 'reputation', p);
  chk(res.count === 1 && r.code === 0 && /OK reputation: 1 rows/.test(r.out), 'reputation clean: ' + r.out.split('\n')[0]);
  // MUTANT: a capture that leaks review text MUST be rejected (never-names guard) -- the writer can't produce this; injected to prove the guard fires.
  const p2 = tmp(); writeRaw(p2, 'reputation', 'client-google.json', { subject: 'client', site: 'google', listed: true, rating: 4.7, reviewCount: 123, reviewText: 'Great agent, John was super helpful' });
  const rm = runImporter('import-reputation.mjs', 'reputation', p2);
  chk(rm.code === 3 && /holds reviewer names or review text/.test(rm.out), 'reputation mutant (leaked review text): exit 3, PII guard fires');
}
// ---------- ADS ----------
{
  const snap = { at: '2026-12-01T06:00:00.000Z', data: { ads: [{ advertiser: 'client', library: 'google-transparency', region: 'US', url: 'https://adstransparency.google.com/x', running: true, adCount: 12, since: '2026-08-01', formats: ['text', 'image'], at: '2026-12-01T06:00:00.000Z' }] } };
  const p = tmp(); const res = writeAdsCaptures(snap, p);
  const r = runImporter('import-ads.mjs', 'ads', p);
  chk(res.count === 1 && r.code === 0 && /OK ads: 1 rows/.test(r.out), 'ads clean: ' + r.out.split('\n')[0]);
  const p2 = tmp(); writeRaw(p2, 'ads', 'client-google-transparency.json', { advertiser: 'client', library: 'google-transparency', running: true });
  const rm = runImporter('import-ads.mjs', 'ads', p2);
  chk(rm.code === 3 && /a running advertiser needs adCount/.test(rm.out), 'ads mutant (running, no adCount): exit 3 "needs adCount"');
}
// ---------- MAPS (grid + profile) ----------
{
  const { pathToFileURL } = await import('node:url');
  const { importGrid } = await import(pathToFileURL(path.join(SKILL, 'local-grid.mjs')).href);
  const { importProfile } = await import(pathToFileURL(path.join(SKILL, 'local-profile.mjs')).href);
  const pt = { id: 'r1c1', row: 1, col: 1, lat: 37.62334, lng: -122.08235, isCenter: false };
  const snap = { at: '2026-12-01T06:00:00.000Z', data: {
    maps: [{ id: 'union-city-ca__homes__r1c1', query: 'homes for sale Union City, CA', city: 'Union City, CA',
      location: '37.62334,-122.08235 (Union City, CA)', viewport: { lat: 37.62334, lng: -122.08235, zoom: 14 },
      device: 'mobile', language: 'en', point: pt,
      pack: [{ position: 1, name: 'Amrit Real Estate', rating: 4.9, reviews: 50, category: 'Real estate agent', website: 'https://amritre.com', sponsored: false }],
      at: '2026-12-01T06:00:00.000Z' }],
    mapsProfile: { name: 'Amrit Real Estate', primaryCategory: 'Real estate agent', website: 'https://amritre.com',
      reviews: { count: 50, rating: 4.9, lastReviewDate: '2026-11-01', ownerReplyRate: 0.8 }, at: '2026-12-01' } } };
  const p = tmp(); const res = writeMapsCaptures(snap, p);
  const cap = JSON.parse(fs.readFileSync(res.files[0], 'utf8')); cap._file = res.files[0];
  const g = importGrid([cap], { name: 'Amrit Real Estate', domain: 'amritre.com' });
  chk(res.count === 1 && g.rejected.length === 0 && g.summary.used === 1 && g.summary.localized === 1, 'maps grid clean: importGrid accepts, localized (rejected ' + g.rejected.length + ')');
  const prof = importProfile(JSON.parse(fs.readFileSync(res.profile, 'utf8')), { file: res.profile });
  chk(prof.ok === true && prof.name === 'Amrit Real Estate', 'maps profile clean: importProfile ok');
  const bad = JSON.parse(JSON.stringify(cap)); delete bad.viewport; bad._file = 'bad.json';
  const gm = importGrid([bad], { name: 'Amrit Real Estate' });
  chk(gm.rejected.length === 1 && /viewport/.test(gm.rejected[0].reason), 'maps grid mutant (no viewport): rejected "' + (gm.rejected[0] ? gm.rejected[0].reason.slice(0, 40) : '') + '"');
}

// ---------- WIRING: snapshotToCaptures (all writers, one call) ----------
{
  const { snapshotToCaptures } = await import('./collect-to-captures.mjs');
  const snap = {
    at: '2026-12-01T06:00:00.000Z', egress: 'US',
    profile: { locale: 'en-US', services: ['homes'], serviceAreas: [{ city: 'Union City', state: 'CA' }] },
    seeds: ['homes for sale Union City CA'],
    data: {
      autocomplete: [{ seed: 'homes for sale Union City CA', suggestions: ['homes for sale union city ca'], at: '2026-12-01T06:00:00.000Z' }],
      browser: [
        { type: 'serp', query: 'homes for sale Union City CA', canonical: 'Union City,California,United States', serp: { footer: 'x', organic: [{ position: 1, url: 'https://amritre.com', domain: 'amritre.com', title: 'Amrit' }], paa: [], relatedSearches: [], aiOverview: { present: false } }, at: '2026-12-01T06:00:00.000Z' },
        { type: 'index', domain: 'amritre.com', serp: { resultStats: 'About 120 results', organic: [{ url: 'https://amritre.com/a' }], footer: 'x' }, at: '2026-12-01T06:00:00.000Z' },
      ],
      trends: [{ service: 'homes', period: 'past 12 months', geo: 'US', address: 'https://trends.google.com/x', regions: [{ name: 'California', value: 90 }], client: { state: 'California' }, at: '2026-12-01T06:00:00.000Z' }],
      social: [{ platform: 'youtube', handle: '@amrit', profileUrl: 'https://youtube.com/@amrit', followers: 100, at: '2026-12-01T06:00:00.000Z' }],
      reputation: [{ subject: 'client', site: 'google', listed: true, rating: 4.9, reviewCount: 50, url: 'https://maps.google.com/x', at: '2026-12-01T06:00:00.000Z' }],
      ads: [{ advertiser: 'client', library: 'meta-ad-library', running: false, url: 'https://facebook.com/ads/x', at: '2026-12-01T06:00:00.000Z' }],
      maps: [{ id: 'union-city-ca__homes__r1c1', query: 'homes for sale Union City, CA', city: 'Union City, CA', location: '37.6,-122.0 (Union City, CA)', viewport: { lat: 37.6, lng: -122.0, zoom: 14 }, device: 'mobile', language: 'en', point: { id: 'r1c1', row: 1, col: 1, lat: 37.6, lng: -122.0, isCenter: false }, pack: [{ position: 1, name: 'Amrit', sponsored: false }], at: '2026-12-01T06:00:00.000Z' }],
      mapsProfile: { name: 'Amrit Real Estate', primaryCategory: 'Real estate agent', website: 'https://amritre.com', reviews: { count: 50, rating: 4.9, lastReviewDate: '2026-11-01', ownerReplyRate: 0.8 }, at: '2026-12-01' },
    },
  };
  const p = tmp();
  const res = snapshotToCaptures(snap, p);
  const types = ['autocomplete', 'serp', 'index', 'trends', 'social', 'reputation', 'ads', 'maps'];
  const errs = types.filter(t => res[t] && res[t].error);
  chk(errs.length === 0, 'wiring: no writer errored (' + (errs.join(',') || 'none') + ')');
  const dirs = { autocomplete: 'captures/autocomplete', serp: 'captures/serp', index: 'captures/index', trends: 'captures/trends', social: 'captures/social', reputation: 'captures/reputation', ads: 'captures/ads', maps: 'captures/local/grid' };
  const missing = types.filter(t => { try { return fs.readdirSync(path.join(p, ...dirs[t].split('/'))).length === 0; } catch { return true; } });
  chk(missing.length === 0, 'wiring: every capture dir has a file (' + (missing.join(',') || 'all present') + ')');
  chk(fs.existsSync(path.join(p, 'captures', 'local', 'profile.json')), 'wiring: maps profile.json written');
}

// ---------- INDEX TIER: site-none is SKIPPED (no site), never 0 (collector side, B-WIRE follow-up) ----------
{
  const { indexSkipMarker } = await import('./index-tier.mjs');
  const withSite = indexSkipMarker('amritre.com');
  const noSite = indexSkipMarker('');
  // a real site -> null, so collect's `indexSkipMarker(d) || indexCoverage(d)` falls through and CALLS indexCoverage
  chk(withSite === null, 'index tier: a client WITH a site returns null (collect then calls indexCoverage)');
  // site-none -> a truthy skip marker, so || short-circuits and indexCoverage is NEVER called
  chk(!!noSite && noSite.type === 'index' && noSite.skipped === 'no site', 'index tier: site-none marked skipped (no site), indexCoverage never called');
  // the marker carries NO count of any kind -> a site-less client can never read as "0 pages indexed"
  const carriesCount = !!noSite && ('declaredUrls' in noSite || (noSite.serp && typeof noSite.serp.declaredUrls === 'number') || typeof noSite.resultCount === 'number');
  chk(!carriesCount, 'index tier: the skip marker carries no count -> never read as 0 indexed');
  // writeIndexCaptures writes NO index capture from a snapshot whose only index entry is the skip marker
  const p = tmp();
  const res = writeIndexCaptures({ at: '2026-12-01T06:00:00.000Z', egress: 'US', data: { browser: [noSite] } }, p);
  chk(res.count === 0, 'index tier: writeIndexCaptures emits no index file for a skip marker (count ' + res.count + ')');
}

// ---------- RIVAL READS (COLLECT-RIVAL-READS): reviews + ads for rivals, trends for every service, client state, .gz sitemaps, index source ----------
{
  const { crossCuttingPlan, clientStateOf } = await import('./rival-reads.mjs');
  const zlib = await import('node:zlib');
  const { sitemapIndex } = await import('./sitemap-read.mjs');
  const services = ['bathroom remodel', 'kitchen remodel', 'deck building'];
  const plan = crossCuttingPlan({ services, rivals: ['northbay-builders.example', 'harbor-homes.example'], name: 'Pine Street Builders', clientState: clientStateOf({ serviceAreas: [{ city: 'Vallejo', state: 'California' }] }) });
  const rep = plan.filter(x => x.k === 'reputation'), ad = plan.filter(x => x.k === 'ads'), tr = plan.filter(x => x.k === 'trends');
  chk(['client', 'northbay-builders.example', 'harbor-homes.example'].every(s => rep.filter(x => x.subject === s).length === 3), 'rival reads: reputation (3 sites) for the client and each of 2 rivals (rows ' + rep.length + ')');
  chk(['client', 'northbay-builders.example', 'harbor-homes.example'].every(s => ad.filter(x => x.subject === s).length === 2), 'rival reads: ads (2 libraries) for the client and each of 2 rivals (rows ' + ad.length + ')');
  chk(tr.length === 3, 'rival reads: trends for every one of 3 services (rows ' + tr.length + ')');
  chk(tr.length > 0 && tr.every(x => x.clientState === 'California'), 'rival reads: every trends task carries the client state "California"');
  const many = crossCuttingPlan({ services: [], rivals: ['a1.example', 'a2.example', 'a3.example', 'a4.example', 'a5.example', 'a6.example', 'a7.example'], name: 'Pine Street Builders' });
  chk(new Set(many.filter(x => x.k === 'reputation').map(x => x.subject)).size === 6 && new Set(many.filter(x => x.k === 'ads').map(x => x.subject)).size === 6 && !many.some(x => /a[67]\.example/.test(x.subject)), 'rival reads: 7 rivals -> the client and the first 5 only (cap 5)');
  const none = crossCuttingPlan({ services: [], rivals: [], name: 'Pine Street Builders' });
  chk(none.length === 5 && none.every(x => x.subject === 'client'), 'rival reads: 0 rivals -> the client alone (5 tasks, got ' + none.length + ')');
  chk(clientStateOf({ serviceAreas: [{ name: 'Union City, CA' }] }) === 'CA' && clientStateOf({ locations: [{ name: 'Fremont, CA', address: null }], serviceAreas: [] }) === 'CA' && clientStateOf({ serviceAreas: [{ city: 'Union City', address: '32145 Alvarado-Niles Rd, Union City, CA 94587' }] }) === 'CA', 'rival reads: the client state comes from a location written Town, ST (name or address) when no state field is set');
  chk(clientStateOf({ serviceAreas: [] }) === null && clientStateOf({}) === null, 'rival reads: no service area -> client state null, never guessed');
  // the rival rows reach the importers with the rival as subject
  const sn = { at: '2026-12-01T06:00:00.000Z', data: { reputation: [{ subject: 'northbay-builders.example', site: 'google', url: 'https://maps.google.com/y', listed: true, rating: 4.2, ratingScale: 5, reviewCount: 31, at: '2026-12-01T06:00:00.000Z' }], ads: [{ advertiser: 'harbor-homes.example', library: 'meta-ad-library', running: false, url: 'https://facebook.com/ads/y', at: '2026-12-01T06:00:00.000Z' }] } };
  const pr = tmp(); writeReputationCaptures(sn, pr); writeAdsCaptures(sn, pr);
  const rr = runImporter('import-reputation.mjs', 'reputation', pr), ra = runImporter('import-ads.mjs', 'ads', pr);
  chk(rr.code === 0 && ra.code === 0, 'rival reads: importers accept a rival subject (rep exit ' + rr.code + ', ads exit ' + ra.code + ')');
  // .gz sitemap: an index (gz) -> a urlset (gz) + a plain urlset; all URLs counted
  const gz = (s) => zlib.gzipSync(Buffer.from(s));
  const urlset = (n, p) => '<urlset>' + Array.from({ length: n }, (_, i) => '<url><loc>https://pine-street.example/' + p + i + '</loc></url>').join('') + '</urlset>';
  const files = {
    'https://pine-street.example/robots.txt': 'Sitemap: https://pine-street.example/sitemap_index.xml.gz\n',
    'https://pine-street.example/sitemap_index.xml.gz': gz('<sitemapindex><sitemap><loc>https://pine-street.example/a.xml.gz</loc></sitemap><sitemap><loc>https://pine-street.example/b.xml</loc></sitemap></sitemapindex>'),
    'https://pine-street.example/a.xml.gz': gz(urlset(3, 'a')),
    'https://pine-street.example/b.xml': urlset(2, 'b'),
  };
  const sm = await sitemapIndex('pine-street.example', { get: async (u) => files[u] ?? '' });
  chk(sm.declaredUrls === 5 && sm.sitemapsFetched === 3, 'rival reads: .gz sitemaps read: 5 URLs from 3 sitemaps (got ' + sm.declaredUrls + ' from ' + sm.sitemapsFetched + ')');
  // index count names its source
  const pi = tmp();
  const ri = writeIndexCaptures({ at: '2026-12-01T06:00:00.000Z', egress: 'US', data: { browser: [{ type: 'index', engine: 'bing', domain: 'pine-street.example', serp: { resultStats: 'About 80 results', organic: [], footer: '' }, at: '2026-12-01T06:00:00.000Z' }] } }, pi);
  const ci = JSON.parse(fs.readFileSync(ri.files[0], 'utf8'));
  chk(/Bing only/.test(ci.countSource || ''), 'rival reads: the index capture names its source (countSource "' + ci.countSource + '")');
  const gi = tmp();
  const rg = writeIndexCaptures({ at: '2026-12-01T06:00:00.000Z', egress: 'US', data: { browser: [{ type: 'index', engine: 'google', domain: 'pine-street.example', serp: { resultStats: 'About 90 results', organic: [], footer: '' }, at: '2026-12-01T06:00:00.000Z' }] } }, gi);
  chk(JSON.parse(fs.readFileSync(rg.files[0], 'utf8')).countSource === 'google', 'rival reads: a google index capture is labelled google, not Bing only');
}

// ---------- ORPHAN-1748: client state from "Town, ST", index query words, the social folder ----------
{
  const { clientStateOf } = await import('./rival-reads.mjs');
  const { indexQuery } = await import('./collect-to-captures.mjs');
  chk(clientStateOf({ serviceAreas: [{ name: 'Rivertown, CA' }] }) === 'CA', 'client state: no state field, the service area named "Rivertown, CA" gives CA');
  chk(clientStateOf({ serviceAreas: [{ address: '12 Elm St, Rivertown, TX 75001' }] }) === 'TX' && clientStateOf({ serviceAreas: [{ address: 'Rivertown, OR 97201-1234' }] }) === 'OR', 'client state: an address ending "ST 12345" or "ST 12345-6789" gives the code');
  chk(clientStateOf({ serviceAreas: [], locations: [{ name: 'Lakeside, WA' }] }) === 'WA' && clientStateOf({ serviceAreas: [{ city: 'Rivertown' }], locations: [{ name: 'Nowhere' }, { address: 'Lakeside, NV' }] }) === 'NV', 'client state: with no service area the locations are read (name, then address), the first code wins');
  chk(clientStateOf({ serviceAreas: [{ name: 'Rivertown, CA', state: 'Texas' }] }) === 'Texas', 'client state: a state field wins over the "Town, ST" fallback');
  chk(clientStateOf({ serviceAreas: [{ name: 'Rivertown, ca' }, { name: 'Lakeside, WA' }], locations: [{ name: 'Elmwood, USA' }, { name: 'Pinetop' }] }) === null, 'client state: a lower-case code, a code beyond the first service area, a three-letter word or no code at all is null, never guessed');
  chk(indexQuery({ name: 'Pine & Street Builders, Inc.' }) === 'Pine Street Builders Inc indexed pages', 'index query: the name with punctuation turned to spaces + " indexed pages" (got "' + indexQuery({ name: 'Pine & Street Builders, Inc.' }) + '")');
  chk(indexQuery({ domain: 'www.pine-street.example' }) === 'pine street indexed pages' && indexQuery({ name: '', domain: 'oak-hill.example' }) === 'oak hill indexed pages', 'index query: no name gives the domain\'s first label (no www, no dots, no dash), never a domain or a URL');
  chk(indexQuery({}) === 'site indexed pages' && indexQuery({ name: '!!!' }) === 'site indexed pages', 'index query: nothing usable gives "site indexed pages"');
  const pq = tmp();
  const rq = writeIndexCaptures({ at: '2026-12-01T06:00:00.000Z', egress: 'US', data: { browser: [{ type: 'index', engine: 'bing', domain: 'www.Pine-Street.example', serp: { resultStats: 'About 80 results', organic: [{ url: 'https://pine-street.example/' }], footer: '' }, at: '2026-12-01T06:00:00.000Z' }] } }, pq);
  const cq = JSON.parse(fs.readFileSync(rq.files[0], 'utf8')), iq = runImporter('import-index.mjs', 'index', pq);
  chk(cq.query === 'Pine Street indexed pages' && cq.matchedHost === 'pine-street.example' && iq.code === 0, 'index capture: query in plain words, matchedHost the domain with no www, lower-case; import-index accepts it (query "' + cq.query + '", host "' + cq.matchedHost + '", exit ' + iq.code + ')');
  const ps = tmp(), rs = writeSocialCaptures({ at: '2026-12-01T06:00:00.000Z', data: { social: [] } }, ps);
  chk(rs.count === 0 && fs.existsSync(path.join(ps, 'captures', 'social')) && fs.statSync(path.join(ps, 'captures', 'social')).isDirectory(), 'social folder: a run that found no profile still leaves captures/social (count ' + rs.count + ')');
}

console.log(pass ? 'ALL GREEN' : 'RED');
process.exit(pass ? 0 : 1);