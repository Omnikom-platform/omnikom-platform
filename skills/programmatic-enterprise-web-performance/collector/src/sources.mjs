import { fetchDirect } from './fetchDirect.mjs';
import { readPage as realReadPage } from './read.mjs';
import { retire } from './profiles.mjs';
import { read as usBrowserRead, phraseOfDomain } from './us-browser-reader.mjs';
export { prepareExitProfile as prepareExit } from './us-browser-reader.mjs';   // stage 2 copies the other exits' profiles at the start of the run (HEAD 04:23)
import { usReaderToFb, readSerp } from './us-browser-fallback.mjs';
import { wallKindOf } from './stage2.mjs';
import { portForExit } from './exits.mjs';
import { typedQueryOf, applyFit } from './pin.mjs';

// Google organic reads go through the US real, non-headless Edge FIRST (owner proof 2026-11-21); the headless datacenter read is only the fallback when the reader could not run (readSerp, us-browser-fallback.mjs).
// The read leaves by the socks port of the exit collect gave this job (exits.mjs); geo is the Trends/Google region, never an exit name. `read` is the test seam.
export async function serpViaUsBrowser(job, read = usBrowserRead) {
  const r = await read({ which: 'serp', query: job.s.query, city: job.s.city, pages: 2, signal: job.signal, socksPort: portForExit(job.egress) ?? undefined, dumpDir: job.keepDir, ...(job.rotation ? { rotation: job.rotation } : {}) });   // rotation: the run's exit rest and exits (stage2), down to the warm pool
  // {robot:true} | {blocked:true,wall} | {serp,footerCity} -- us-browser-fallback.mjs (pure, unit-tested); wallKind + wallText say why a wall held (stage2 outcome line)
  return { ...usReaderToFb(r), wallKind: r && r.wallKind, wallText: r && r.wallText, wallCapture: r && r.wallCapture, recovered: r && r.recovered, edgePid: r && r.edgePid, leasedExit: r && r.leasedExit };
}

const jitter = () => new Promise(r => setTimeout(r, 6000 + Math.random() * 8000));
// retire a burned profile and retry once with a fresh fingerprint (google-robot = fingerprint/behaviour wall). A 429/403/503 swaps the profile and continues to the next host; the US-Edge reader recovers the wall the sanctioned way (tick, hard-refresh, restart) -- never a 24 h stop or a whole-run hard stop; an exit rests only inside the run after a wall it could not clear (CLAUDE.md rule 4).
async function withSwap(pidBase, headless, fn) {
  let pid = pidBase, attempt = 0, r, swaps = 0;
  while (attempt < 2) {
    r = await fn(pid, headless); attempt++;
    const swappable = r.result === 'BLOCK' || (r.result === 'ERROR' && r.status === 403);
    if (!swappable) break;
    if (attempt < 2) { retire(pid, 'caught:' + (r.status || r.diag?.reason || 'block')); pid = pidBase + '-s' + attempt; swaps++; }
  }
  return { r, swaps };
}

export async function autocomplete(seed) {
  const r = await fetchDirect({ url: 'https://www.google.com/complete/search?client=chrome&hl=en&gl=us&q=' + encodeURIComponent(seed.query), egress: 'us' });
  let s = []; try { s = JSON.parse(r.body)[1].slice(0, 10); } catch {}
  return { seed: seed.query, status: r.status, suggestions: s, source: 'google-autocomplete', at: Date.now() };
}
export async function bingAutocomplete(seed) {
  const r = await fetchDirect({ url: 'https://www.bing.com/osjson.aspx?query=' + encodeURIComponent(seed.query) + '&market=en-US', egress: 'us' });
  let s = []; try { s = JSON.parse(r.body)[1].slice(0, 10); } catch {}
  return { seed: seed.query, status: r.status, suggestions: s, source: 'bing-autocomplete', at: Date.now() };
}
export async function competitorHtml(domain) {
  const r = await fetchDirect({ url: 'https://' + domain + '/', egress: 'us' });
  const title = (r.body.match(/<title[^>]*>([^<]*)</i) || [])[1] || '';
  const desc = (r.body.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i) || [])[1] || '';
  const schemas = [...r.body.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map(m => m[1]).filter((v, i, a) => a.indexOf(v) === i).slice(0, 10);
  const h1 = (r.body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]?.replace(/<[^>]+>/g, '').trim().slice(0, 80) || '';
  return { domain, status: r.status, bytes: r.bytes, title: title.trim().slice(0, 80), h1, metaDescription: desc.slice(0, 120), schemaTypes: schemas, source: 'raw-html', at: Date.now() };
}
export async function wikiEntity(city) {
  const r = await fetchDirect({ url: 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(city.city + ', ' + (city.stateName || city.state)), egress: 'us' });
  let extract = '', coords = null; try { const j = JSON.parse(r.body); extract = (j.extract || '').slice(0, 160); coords = j.coordinates || null; } catch {}
  return { city: city.city, status: r.status, extract, coords, source: 'wikimedia', at: Date.now() };
}
export async function browserJob(job, headless = process.env.HEADLESS !== '0', seams = {}) {   // seams.read = the test seam of the US reader; seams.readPage = the headless reader's; seams.jitter = the wait before the read
  const readPage = seams.readPage || realReadPage;
  // COLLECT-FIT PIN: a local serp / bing-serp query is typed with its place ("<phrase> City, ST"); a city with no state is an ERROR row, never a bare query
  const pin = job.type === 'serp' || job.type === 'bing-serp' ? typedQueryOf(job.s) : null;
  if (pin && pin.error) return { type: job.type, query: job.s.query, city: job.s.city, state: job.s.state || '', status: 'ERROR', result: 'ERROR', error: pin.error, results: [], source: job.type, at: Date.now() };
  await (seams.jitter || jitter)();                          // desync simultaneous hits from one IP; seams.jitter = test seam (default: the real 6-14 s wait)
  const cityStr = typeof job.city === 'string' ? job.city : (job.city && job.city.city) || '';
  const dirStr = (job.dir && job.dir.name) || '';
  const pid = (job.type + '-' + cityStr + '-' + dirStr).replace(/\W/g, '').slice(0, 28);  // unique per type+city+dir (no collisions)
  if (job.type === 'serp') {
    const serpDevice = job.s.device || 'desktop';
    // PROFILE-WARM (HEAD 03:32): Google is read through the warm Edge launcher only; the headless datacenter read of Google is gone, so a read the Edge could not make is an ERROR row, never a fresh-profile read
    const headlessRead = async () => ({ r: { result: 'ERROR', error: 'the warm US Edge read gave no rows' }, swaps: 0 });
    const { r, via, swaps } = await readSerp({ reader: () => serpViaUsBrowser({ ...job, s: { ...job.s, query: pin.typed } }, seams.read), headless: headlessRead });
    if (r.result === 'BLOCK' && !r.wall) r.wall = wallKindOf({ text: r.wallText, status: r.status });   // a headless wall: kind from its page text
    return applyFit({ type: 'serp', query: job.s.query, typed: pin.typed, state: job.s.state || '', boxHeld: r.boxHeld, city: job.s.city, canonical: job.s.canonical, device: serpDevice, status: r.status, result: r.result, error: r.error, results: (r.names || []).slice(0, 10), serp: r.serp, diag: r.diag, wall: r.wall, wallText: r.wallText, wallCapture: r.wallCapture, recovered: r.recovered, edgePid: r.edgePid, leasedExit: r.leasedExit, swaps, source: via, at: Date.now() });
  }
  if (job.type === 'index') {
    // the business name is typed into the box of the warm US Edge reader (no site: operator, HEAD 13:56): the results are matched by host, the indexed count is not measured
    const fb = await serpViaUsBrowser({ s: { query: job.name || phraseOfDomain(job.domain) }, egress: job.egress, signal: job.signal, keepDir: job.keepDir, rotation: job.rotation }, seams.read).catch((e) => ({ error: String((e && e.message) || e).slice(0, 120) }));
    const serp = fb.serp ? { ...fb.serp, resultStats: null } : fb.serp;   // a typed name gives no site count: the stats of the page are never read as the indexed count
    const walled = fb.robot || fb.blocked;
    return { type: 'index', domain: job.domain, indexedCount: null, note: 'indexed count not measured', status: serp ? 200 : null, result: walled ? 'BLOCK' : serp ? 'PASS' : 'ERROR', serp, wall: fb.wallKind, wallText: fb.wallText, diag: fb.error ? { reason: fb.error } : undefined, swaps: 0, source: 'google-index', leasedExit: fb.leasedExit, at: Date.now() };
  }
  if (job.type === 'localpack') {
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url: null, reach: { engine: 'maps', query: job.s.query }, selector: 'a[href*="/maps/place"], div[role="feed"] div[role="article"]', egress: job.egress || 'us', profileId: p, headless: h, device: 'desktop' }));
    return { type: 'localpack', query: job.s.query, city: job.s.city, status: r.status, result: r.result, places: (r.names || []).slice(0, 10), diag: r.diag, swaps, source: 'google-maps', at: Date.now() };
  }
  if (job.type === 'directory') {
    // the directory is reached by its engine name (start-page box), then the phrase is typed in its own box: no directory url is built (same shape as profile.mjs directoryReach: dir.engine, dir.search)
    const reach = { engine: job.dir.engine, query: String(job.dir.search || '').replace('{city}', job.city.city + ', ' + job.city.state) };
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url: null, reach, selector: job.dir.selector, egress: job.egress || 'us', profileId: p, headless: h }));
    return { type: 'directory', dir: job.dir.name, city: job.city.city, status: r.status, result: r.result, listings: (r.listings || r.names || []).slice(0, 10), diag: r.diag, swaps, source: job.dir.name, at: Date.now() };
  }
  if (job.type === 'bing-serp') {
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url: null, reach: { engine: 'bing', query: pin.typed, fit: { phrase: job.s.query, city: job.s.city, state: job.s.state } }, selector: 'li.b_algo h2 a', egress: job.egress || 'us', profileId: p, headless: h, extract: 'bing', device: 'desktop' }));
    return applyFit({ type: 'bing-serp', engine: 'bing', query: job.s.query, typed: pin.typed, state: job.s.state || '', boxHeld: Boolean(r.typed && r.typed.matched), city: job.s.city, status: r.status, result: r.result, error: r.error, results: (r.names || []).slice(0, 10), serp: r.serp, diag: r.diag, swaps, source: 'bing-serp', at: Date.now() });
  }
  return { error: 'unknown job type ' + job.type };
}