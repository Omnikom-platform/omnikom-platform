import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { footerOutsideUS } from '../../scripts/research-lib.mjs';
import { writeReading as wj, unread } from './reading.mjs';
import { indexCountSource } from './rival-reads.mjs';

// NATIONAL-MODE: what every capture of a national business says of its place (the client board reads these exact values).
// A read that the exit or the page footer shows did not come from the United States is not marked national.
const isNational = (snapshot) => !!snapshot.profile?.national;
function nationalLocation(snapshot, footer) {
  const usExit = !snapshot.egress || /^US\b/.test(snapshot.egress);
  return { requested: 'United States', ...(usExit && !footerOutsideUS(footer) ? { scope: 'national' } : {}) };
}
const withNational = (snapshot, cap, footer = '') => (isNational(snapshot) ? { ...cap, location: { ...nationalLocation(snapshot, footer), footer } } : cap);
// The place a search of a local business asked for: its own seed's, else the service area its text names. Never another city.
function requestedFor(snapshot, query, canonical) {
  const seed = (snapshot.profile._seedsOverride || []).find(s => s.query === query && s.requested && (!canonical || s.canonical === canonical));
  if (seed) return seed.requested;
  const area = snapshot.profile.serviceAreas.find(c => String(query || '').includes(c.city));
  return area ? area.city + ', ' + area.state : '';
}

// Autocomplete: snapshot.data.autocomplete[] -> captures/autocomplete/<id>.google.json in the importer's shape.
export function writeAutocompleteCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'autocomplete');
  const seeds = snapshot.seeds || [];
  const written = [];
  (snapshot.data.autocomplete || []).forEach((a) => {
    const id = a.seed.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 48);
    for (const engine of ['google', 'bing']) {
      const list = (a[engine] || (engine === 'google' && !a.bing ? a.suggestions : null)) || [];
      const f = path.join(dir, id + '.' + engine + '.json');
      if (engine === 'bing' && !list.length) continue;   // Bing not read: no file
      if (list.length && fs.existsSync(f)) continue;     // a lane file that exists is never overwritten (an empty try never replaces a reading: reading.mjs keep)
      const cap = {
        seed: a.seed, engine,
        capturedAt: new Date(a.at || Date.parse(snapshot.at)).toISOString(),
        browser: 'omnikom antidetect collector (US exit)',
        language: (snapshot.profile.locale || 'en-US').slice(0, 2),
        location: { ...(isNational(snapshot) ? nationalLocation(snapshot, '') : { requested: requestedFor(snapshot, a.seed) }), footer: '', method: list.length ? 'plain suggest request to ' + engine + ' (no browser, no results page; no location footer, so these are not city-localized)' : 'nothing read: the suggest request gave no suggestions' },
        suggestions: list,
        ...(list.length ? {} : { blocked: a.note || 'no suggestions read for this seed' }),
      };
      wj(f, cap); written.push(f);
    }
  });
  return { dir, count: written.length, files: written };
}

// Reads Google's own location footer to tell whether the requested (uule) location was honored or Google fell back to the exit IP.
// honored: true = footer shows the requested city and not "From your IP address"; false = IP fallback or a different region; null = no footer.
export function footerLocation(footer, requestedCity) {
  const f = String(footer || '').trim();
  if (String(requestedCity || '') === 'United States') return { honored: null, servedFrom: f.split(/\s-\s/)[0].trim(), byIp: /from your ip address/i.test(f), note: 'national search (United States requested): never a localized result' };
  if (!f) return { honored: null, servedFrom: '', byIp: false, note: 'no location footer shown' };
  const byIp = /from your ip address/i.test(f);
  const servedFrom = (f.split(/\s-\s/)[0] || '').trim();
  const reqCity = String(requestedCity || '').split(',')[0].trim().toLowerCase();
  const matches = !!reqCity && servedFrom.toLowerCase().includes(reqCity);
  const honored = matches && !byIp;
  const note = honored
    ? 'Google served the requested location (' + servedFrom + ')'
    : byIp
      ? 'NOT the requested location: Google ignored the uule and served from the exit IP (' + (servedFrom || 'unknown') + '); a residential exit at the client location is needed for true local results'
      : 'NOT the requested location: Google served ' + (servedFrom || 'an unknown region') + ', not ' + (requestedCity || 'the requested city');
  return { honored, servedFrom, byIp, note };
}

export function writeSerpCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'serp');
  const written = [];
  (snapshot.data.browser || []).filter(b => b.type === 'serp').forEach(b => {
    const serp = b.serp || {};   // a walled search still leaves its row: a lost row is invisible to the gate
    const requested = isNational(snapshot) ? 'United States' : requestedFor(snapshot, b.query, b.canonical);
    const L = footerLocation(serp.footer, requested);
    const id = (b.query || '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 48);
    const cap = {
      query: b.query, engine: 'google',
      capturedAt: new Date(b.at || Date.parse(snapshot.at)).toISOString(),
      browser: 'omnikom antidetect collector (US exit)', device: b.device || 'desktop',
      language: (snapshot.profile.locale || 'en-US').slice(0, 2),
      location: { ...(isNational(snapshot) ? nationalLocation(snapshot, serp.footer) : { requested }), footer: serp.footer || '', method: 'uule=' + (b.canonical || '') + ' via US exit', honored: L.honored, servedFrom: L.servedFrom },
      organic: serp.organic || [], localPack: [], paa: serp.paa || [],
      aiOverview: serp.aiOverview || { present: false }, features: [], relatedSearches: serp.relatedSearches || [], robotCheck: false,
      ...(b.serp ? {} : { blocked: 'results page not read: ' + (b.result || 'no answer') }),
      notes: L.note,
    };
    const f = path.join(dir, id + '.google.json'); wj(f, cap); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// The query is plain words (the name, else the domain's first label): never a domain or a URL, which import-index.mjs refuses. The site is found by matchedHost.
export function indexQuery(b) {
  const words = String(b.name || String(b.domain || '').replace(/^www\./, '').split('.')[0]).replace(/[^a-z0-9]+/gi, ' ').trim();
  return (words || 'site') + ' indexed pages';
}

export function writeIndexCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'index');
  const written = [];
  (snapshot.data.browser || []).filter(b => b.type === 'index' && (b.serp || b.blocked)).forEach(b => {
    const engine = b.engine || 'google';
    const declared = (b.serp && typeof b.serp.declaredUrls === 'number') ? b.serp.declaredUrls : (typeof b.declaredUrls === 'number' ? b.declaredUrls : null);
    const sitemapsFetched = (b.sitemap && typeof b.sitemap.sitemapsFetched === 'number') ? b.sitemap.sitemapsFetched : null;
    const base = { engine, countSource: indexCountSource(engine), query: indexQuery(b), matchedHost: String(b.domain || '').replace(/^www\./, '').toLowerCase(), capturedAt: new Date(b.at || Date.parse(snapshot.at)).toISOString(), browser: 'omnikom antidetect collector (US exit)', location: { requested: snapshot.egress || '', footer: (b.serp && b.serp.footer) || '' }, serviceChecks: [], declaredUrls: declared, sitemapsFetched };
    const cap = withNational(snapshot, b.blocked
      ? { ...base, resultCountText: 'BLOCKED: ' + b.blocked, countShown: false, listedUrls: [], blocked: b.blocked, unblock: b.unblock || null }
      : { ...base, ...(b.degraded ? { degraded: true, degradedReason: b.degradedReason || null } : {}), resultCountText: b.serp.resultStats || 'No count shown', countShown: !!b.serp.resultStats, listedUrls: (b.serp.organic || []).map(o => o.url) }, base.location.footer);
    const f = path.join(dir, engine + '.json'); wj(f, cap); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// Trends: snapshot.data.trends[] -> captures/trends/<service>.json in import-trends.mjs's shape.
// Each item carries { service, period, geo, address, regions:[{name,value}], metros?:[{name,value}], client:{state,metro?}, at }.
export function writeTrendsCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'trends');
  const written = [];
  (snapshot.data.trends || []).forEach((t) => {
    const id = String(t.service || '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 48);
    const cap = {
      service: t.service,
      capturedAt: new Date(t.at || Date.parse(snapshot.at)).toISOString(),
      browser: 'omnikom antidetect collector (US exit)',
      period: t.period || 'past 12 months',
      geo: t.geo || 'US',
      address: t.address,
      regions: t.regions || [],
      client: t.client || {},
    };
    if (t.metros != null) cap.metros = t.metros;
    if (t.blocked) cap.blocked = t.blocked;
    const f = path.join(dir, id + '.json'); wj(f, withNational(snapshot, cap)); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// Social: snapshot.data.social[] -> captures/social/<platform>-<handle>.json (import-social.mjs shape). Carries only known numeric/url fields; a blocked profile writes the blocked form.
export function writeSocialCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'social');
  const written = [];
  fs.mkdirSync(dir, { recursive: true });   // SOCIAL-REASON: a run that found no profile still leaves the folder, so import-social runs and says why (SKIPPED), not "missing input"
  (snapshot.data.social || []).forEach((s) => {
    const handle = String(s.handle || 'profile').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    const base = { platform: s.platform, profileUrl: s.profileUrl, capturedAt: new Date(s.at || Date.parse(snapshot.at)).toISOString(), browser: 'omnikom antidetect collector (US exit)' };
    const cap = s.blocked ? { ...base, blocked: s.blocked }
      : { ...base, kind: s.kind ?? null, handle: s.handle ?? null, followers: s.followers,
          posts: s.posts ?? null, postsIncludeShorts: s.postsIncludeShorts ?? null, views: s.views ?? null,
          newestPostDate: s.newestPostDate ?? null, linkTarget: s.linkTarget ?? null, linkStatus: s.linkStatus ?? null, linkNote: s.linkNote ?? null };
    const f = path.join(dir, (s.platform || 'x') + '-' + handle + '.json'); wj(f, withNational(snapshot, cap)); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// Reputation: snapshot.data.reputation[] -> captures/reputation/<subject>-<site>.json (import-reputation.mjs shape).
// Carries ONLY ratings/counts; it never reads or writes a reviewer name or review text (the importer rejects any such field).
export function writeReputationCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'reputation');
  const written = [];
  (snapshot.data.reputation || []).forEach((r) => {
    const subj = String(r.subject || '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    const cap = { subject: r.subject, site: r.site, capturedAt: new Date(r.at || Date.parse(snapshot.at)).toISOString(), browser: 'omnikom antidetect collector (US exit)', url: r.url ?? null, ...(r.blocked ? { blocked: r.blocked } : { listed: r.listed, ...(r.read ? { read: true } : {}) }) };
    if (r.listed) {
      cap.rating = r.rating ?? null; cap.ratingScale = r.ratingScale ?? 5; cap.reviewCount = r.reviewCount;
      if (r.newestReviewDate != null) cap.newestReviewDate = r.newestReviewDate;
      if (r.complaintCount != null) cap.complaintCount = r.complaintCount;
      if (r.accredited != null) cap.accredited = r.accredited;
    }
    const f = path.join(dir, subj + '-' + String(r.site || 'x').toLowerCase() + '.json'); wj(f, withNational(snapshot, cap)); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// Ads: snapshot.data.ads[] -> captures/ads/<advertiser>-<library>.json (import-ads.mjs shape). A blocked advertiser writes the blocked form (no running).
export function writeAdsCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'ads');
  const written = [];
  (snapshot.data.ads || []).forEach((a) => {
    const adv = String(a.advertiser || '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    const base = { advertiser: a.advertiser, library: a.library, region: a.region || 'US', capturedAt: new Date(a.at || Date.parse(snapshot.at)).toISOString(), browser: 'omnikom antidetect collector (US exit)', url: a.url ?? null };
    let cap;
    if (a.blocked) cap = { ...base, blocked: a.blocked };
    else { cap = { ...base, running: a.running };
      if (a.running) { cap.adCount = a.adCount; if (a.since != null) cap.since = a.since; if (a.formats != null) cap.formats = a.formats; } }
    const f = path.join(dir, adv + '-' + String(a.library || 'x') + '.json'); wj(f, withNational(snapshot, cap)); written.push(f);
  });
  return { dir, count: written.length, files: written };
}

// Maps: snapshot.data.maps[] -> captures/local/grid/<id>.json (local-grid.mjs importGrid shape, method "maps-viewport"),
// and snapshot.data.mapsProfile -> captures/local/profile.json (local-profile.mjs importProfile manual-capture shape).
export function writeMapsCaptures(snapshot, pewpDir) {
  const gridDir = path.join(pewpDir, 'captures', 'local', 'grid');
  const written = [];
  (snapshot.data.maps || []).forEach((m) => {
    const at = new Date(m.at || Date.parse(snapshot.at)).toISOString();
    const why = m.blocked || (m.robotCheck ? 'robot check' : (m.pack || []).length ? null : 'no place read in the results list');   // an empty list is not "not in the pack"
    const cap = why
      ? { id: m.id, query: m.query, city: m.city, ...(m.robotCheck ? { robotCheck: true } : {}), blocked: why, title: m.title ?? null, extractError: m.extractError ?? null, capturedAt: at }
      : { id: m.id, query: m.query, city: m.city, location: m.location, method: 'maps-viewport',
          viewport: m.viewport, device: m.device, language: m.language || 'en', point: m.point,
          capturedAt: at, capturedIn: 'omnikom antidetect collector (US exit)',
          pack: (m.pack || []).map((p, i) => ({ position: p.position ?? i + 1, name: p.name || '', rating: p.rating ?? null, reviews: p.reviews ?? null, category: p.category || '', address: p.address || '', phone: p.phone || '', website: p.website || '', sponsored: !!p.sponsored })),
          ...(m.bingPack ? { bingPack: m.bingPack } : {}), ...(m.bingBlocked ? { bingBlocked: m.bingBlocked } : {}) };
    const f = path.join(gridDir, m.id + '.json'); wj(f, cap); written.push(f);
  });
  let profile = null;
  if (snapshot.data.mapsProfile) {
    const { at, ...mp } = snapshot.data.mapsProfile;
    const t = (v) => v || null, n = (v) => v ?? null;   // not shown or not read = null: local-profile.mjs reads "" / [] / 0 as read and empty
    const state = mp.state || 'read';                   // GBP-PROFILE rule (g): read | none | ambiguous | blocked
    const prof = { ...mp, kind: 'manual-capture', capturedAt: new Date(at || Date.parse(snapshot.at)).toISOString().slice(0, 10),
      capturedBy: 'omnikom antidetect collector (US exit)', state, name: t(mp.name), primaryCategory: t(mp.primaryCategory),
      secondaryCategories: n(mp.secondaryCategories), services: n(mp.services), address: t(mp.address), phone: t(mp.phone),
      website: t(mp.website), hours: n(mp.hours), description: t(mp.description), photosCount: n(mp.photosCount),
      postsLast90d: n(mp.postsLast90d), reviews: { count: null, rating: null, lastReviewDate: null, ownerReplyRate: null, ...mp.reviews },
      ...(state === 'read' ? {} : { value: null }), ...(state === 'blocked' || state === 'ambiguous' ? { blocked: mp.reason || state } : {}) };
    // a person's file (the owner's export, a manual capture) is never replaced: the collector then writes beside it
    const own = path.join(pewpDir, 'captures', 'local', 'profile.json');
    let theirs = false; try { theirs = !/antidetect collector/.test(JSON.parse(fs.readFileSync(own, 'utf8')).capturedBy || ''); } catch { /* no file yet */ }
    profile = theirs ? path.join(path.dirname(own), 'profile.collected.json') : own;
    // a try that is not "read" (blocked, ambiguous, none) never replaces an earlier "read" profile: reading.mjs keeps it and records the try in it
    wj(profile, prof, (r) => unread(r) || (r.state && r.state !== 'read' ? 'the profile read is ' + r.state : null));
  }
  return { dir: gridDir, count: written.length, files: written, profile };
}

// WIRE-0825: the primary local signal. snapshot.data.local[] / bingLocal[] (the rows of stream-collect, the live payload's shape) -> captures/local/rank/<engine>-<query>_<lat>_<lng>.json,
// one file per engine, search and point of the search, so a second point never overwrites the first (a row without a point: <engine>-<query>.json).
// snapshot.data.gbp (the client's own profile read) -> captures/local/rank/own-profile.json. Each row keeps its keys (query, city, lat, lng, count, err, myRank, top5, ...).
export function writeLocalCaptures(snapshot, pewpDir) {
  const dir = path.join(pewpDir, 'captures', 'local', 'rank'), written = [];
  const at = new Date(Date.parse(snapshot.at) || Date.now()).toISOString();
  const slug = (q) => String(q || 'x').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 64);
  const put = (f, cap) => { wj(path.join(dir, f), cap); written.push(path.join(dir, f)); };
  // a phrase the short name does not hold whole (over 64 characters, or signs and accents) gets a hash: two phrases never share a file
  const phrase = (q) => { const t = String(q || 'x').trim().toLowerCase(); return slug(q) + (t.length <= 64 && /^[a-z0-9]+( [a-z0-9]+)*$/.test(t) ? '' : '-' + createHash('sha256').update(t).digest('hex').slice(0, 12)); };
  const point = (r) => (Number.isFinite(r.lat) && Number.isFinite(r.lng) ? '_' + r.lat + '_' + r.lng : '');
  for (const [engine, rows] of [['google', snapshot.data.local], ['bing', snapshot.data.bingLocal]]) {
    for (const r of rows || []) put(engine + '-' + phrase(r.query) + point(r) + '.json', { ...r, engine, capturedAt: at, capturedIn: 'omnikom collector (plain request, US exit)' });
  }
  if (snapshot.data.gbp) put('own-profile.json', { ...snapshot.data.gbp, engine: 'google', capturedAt: at, capturedIn: 'omnikom collector (plain request, US exit)' });
  return { dir, count: written.length, files: written };
}

// ONE call: a finished snapshot -> every capture file the engine's importers read. Each writer is guarded so a missing
// data type never breaks the others; the return says what each produced (0 = that source gathered nothing this run).
export function snapshotToCaptures(snapshot, pewpDir) {
  const snap = typeof snapshot === 'string' ? JSON.parse(fs.readFileSync(snapshot, 'utf8')) : snapshot;
  snap.data = snap.data || {};
  const out = {};
  const run = (name, fn) => { try { out[name] = fn(); } catch (e) { out[name] = { error: String(e && e.message || e).slice(0, 160) }; } };
  run('autocomplete', () => writeAutocompleteCaptures(snap, pewpDir));
  run('serp', () => writeSerpCaptures(snap, pewpDir));
  run('index', () => writeIndexCaptures(snap, pewpDir));
  run('trends', () => writeTrendsCaptures(snap, pewpDir));
  run('social', () => writeSocialCaptures(snap, pewpDir));
  run('reputation', () => writeReputationCaptures(snap, pewpDir));
  run('ads', () => writeAdsCaptures(snap, pewpDir));
  run('maps', () => writeMapsCaptures(snap, pewpDir));
  run('local', () => writeLocalCaptures(snap, pewpDir));
  return out;
}
