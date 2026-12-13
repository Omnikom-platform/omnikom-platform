// Pure helpers for the collector's cross-cutting reads (no network): who gets a reviews/ads read, which services get trends,
// the client state a trends row records, how a sitemap body is turned into text, and how an index count names its source.
import zlib from 'node:zlib';

export const RIVAL_READS_MAX = 5;

// The cross-cutting task list: reviews and ads for the client AND each rival, trends for every service (capped only by the --only seed limit).
export function crossCuttingPlan({ services = [], rivals = [], name = '', on = () => true, capped = (l) => l, clientState = null } = {}) {
  const tasks = [];
  if (on('trends')) capped(services).forEach((svc) => tasks.push({ k: 'trends', service: svc, clientState, ctx: 'trends:' + svc }));
  const subjects = [{ subject: 'client', query: name }, ...rivals.slice(0, RIVAL_READS_MAX).map((d) => ({ subject: d, query: d }))];
  if (on('reputation')) subjects.forEach((s) => ['google', 'bbb', 'yelp'].forEach((site) => tasks.push({ k: 'reputation', subject: s.subject, site, query: s.query, ctx: 'rep:' + s.subject + ':' + site })));
  if (on('ads')) subjects.forEach((s) => ['google-transparency', 'meta-ad-library'].forEach((lib) => tasks.push({ k: 'ads', subject: s.subject, library: lib, query: s.query, ctx: 'ads:' + s.subject + ':' + lib })));
  return tasks;
}

// The client's state from the profile's first service area ("California" or "CA"), else null (never guessed).
export function clientStateOf(profile) {
  const a = profile && Array.isArray(profile.serviceAreas) ? profile.serviceAreas[0] : null;
  const s = a && typeof a.state === 'string' ? a.state.trim() : '';
  if (s) return s;
  // no state field: a location written "Town, ST" (its name or address, ZIP after the code is fine) gives the two-letter code; a place without one stays null
  const places = [a, ...(profile && Array.isArray(profile.locations) ? profile.locations : [])].filter(Boolean);
  for (const p of places) for (const t of [p.name, p.address]) { const m = typeof t === 'string' && t.match(/,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/); if (m) return m[1]; }
  return null;
}

// A sitemap response as text: a gzip body (magic 1f 8b) is gunzipped, anything else is read as UTF-8 (as lib-freshness.mjs readText does for .gz files).
export function sitemapText(body) {
  if (body == null) return '';
  if (typeof body === 'string') return body;
  const b = Buffer.from(body);
  if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) { try { return zlib.gunzipSync(b).toString('utf8'); } catch { return ''; } }
  return b.toString('utf8');
}

// What an index count says about where it came from.
export function indexCountSource(engine) {
  return String(engine || '').toLowerCase() === 'google' ? 'google' : 'Bing only (Google index count not read)';
}
