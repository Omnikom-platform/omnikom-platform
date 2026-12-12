import { fetchDirect } from './fetchDirect.mjs';
import { readPage as realReadPage, GOOGLE_HOME } from './read.mjs';
import { retire } from './profiles.mjs';
import { read as usBrowserRead } from './us-browser-reader.mjs';
export { prepareExitProfile as prepareExit } from './us-browser-reader.mjs';   // stage 2 copies the other exits' profiles at the start of the run (HEAD 04:23)
import { usReaderToFb, readSerp } from './us-browser-fallback.mjs';
import { wallKindOf } from './stage2.mjs';
import { portForExit } from './exits.mjs';

// Google organic reads go through the US real, non-headless Edge FIRST (owner proof 2026-11-21); the headless datacenter read is only the fallback when the reader could not run (readSerp, us-browser-fallback.mjs).
// The read leaves by the socks port of the exit collect gave this job (exits.mjs); geo is the Trends/Google region, never an exit name. `read` is the test seam.
export async function serpViaUsBrowser(job, read = usBrowserRead) {
  const r = await read({ which: 'serp', query: job.s.query, city: job.s.city, pages: 2, signal: job.signal, socksPort: portForExit(job.egress) ?? undefined, dumpDir: job.keepDir });
  // {robot:true} | {blocked:true,wall} | {serp,footerCity} -- us-browser-fallback.mjs (pure, unit-tested); wallKind + wallText say why a wall held (stage2 outcome line)
  return { ...usReaderToFb(r), wallKind: r && r.wallKind, wallText: r && r.wallText, wallCapture: r && r.wallCapture, recovered: r && r.recovered, edgePid: r && r.edgePid };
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
export async function browserJob(job, headless = process.env.HEADLESS !== '0', seams = {}) {   // seams.read = the test seam of the US reader; seams.readPage = the headless reader's
  const readPage = seams.readPage || realReadPage;
  await jitter();                                            // desync simultaneous hits from one IP
  const cityStr = typeof job.city === 'string' ? job.city : (job.city && job.city.city) || '';
  const dirStr = (job.dir && job.dir.name) || '';
  const pid = (job.type + '-' + cityStr + '-' + dirStr).replace(/\W/g, '').slice(0, 28);  // unique per type+city+dir (no collisions)
  if (job.type === 'serp') {
    const url = GOOGLE_HOME;   // the query is typed into the box (read.mjs typed:), never built into a URL (CLAUDE.md rule 4, owner 2026-12-12); the place comes from the exit
    const serpDevice = job.s.device || 'desktop';
    const headlessRead = async () => {
      if (job.signal && job.signal.aborted) return { r: { result: 'ERROR', error: 'read aborted at the timeout' }, swaps: 0 };   // a cut read never starts the headless path
      try { return await withSwap(pid, headless, (p, h) => readPage({ url, typed: { query: job.s.query }, selector: 'a h3', egress: job.egress || 'us', profileId: p, headless: h, extract: 'serp', device: serpDevice })); }
      catch (e) { return { r: { result: 'ERROR', error: String(e.message).slice(0, 120) }, swaps: 0 }; }
    };
    const { r, via, swaps } = await readSerp({ reader: () => serpViaUsBrowser(job, seams.read), headless: headlessRead });
    if (r.result === 'BLOCK' && !r.wall) r.wall = wallKindOf({ text: r.wallText, status: r.status });   // a headless wall: kind from its page text
    return { type: 'serp', query: job.s.query, city: job.s.city, canonical: job.s.canonical, device: serpDevice, status: r.status, result: r.result, results: (r.names || []).slice(0, 10), serp: r.serp, diag: r.diag, wall: r.wall, wallText: r.wallText, wallCapture: r.wallCapture, recovered: r.recovered, edgePid: r.edgePid, swaps, source: via, at: Date.now() };
  }
  if (job.type === 'index') {
    const url = GOOGLE_HOME;   // 'site:<domain>' is typed into the box
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, typed: { query: 'site:' + job.domain }, selector: 'a h3', egress: job.egress || 'us', profileId: p, headless: h, extract: 'serp', device: 'desktop' }));
    const indexed = r.serp && (r.serp.resultStats || (r.serp.organic || []).length);
    return { type: 'index', domain: job.domain, status: r.status, result: indexed ? 'PASS' : r.result, serp: r.serp, diag: r.diag, swaps, source: 'google-index', at: Date.now() };
  }
  if (job.type === 'localpack') {
    const url = 'https://www.google.com/maps/search/' + encodeURIComponent(job.s.query) + '/@' + job.s.lat + ',' + job.s.lng + ',13z';
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'a[href*="/maps/place"], div[role="feed"] div[role="article"]', egress: job.egress || 'us', profileId: p, headless: h, device: 'desktop' }));
    return { type: 'localpack', query: job.s.query, city: job.s.city, status: r.status, result: r.result, places: (r.names || []).slice(0, 10), diag: r.diag, swaps, source: 'google-maps', at: Date.now() };
  }
  if (job.type === 'directory') {
    const url = job.dir.url.replace('{city}', encodeURIComponent(job.city.city + ', ' + job.city.state));
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: job.dir.selector, egress: job.egress || 'us', profileId: p, headless: h }));
    return { type: 'directory', dir: job.dir.name, city: job.city.city, status: r.status, result: r.result, listings: (r.listings || r.names || []).slice(0, 10), diag: r.diag, swaps, source: job.dir.name, at: Date.now() };
  }
  if (job.type === 'bing-serp') {
    const url = 'https://www.bing.com/search?q=' + encodeURIComponent(job.s.query) + '&cc=us&setlang=en';
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'li.b_algo h2 a', egress: job.egress || 'us', profileId: p, headless: h, extract: 'bing', device: 'desktop' }));
    return { type: 'bing-serp', engine: 'bing', query: job.s.query, city: job.s.city, status: r.status, result: r.result, results: (r.names || []).slice(0, 10), serp: r.serp, diag: r.diag, swaps, source: 'bing-serp', at: Date.now() };
  }
  return { error: 'unknown job type ' + job.type };
}