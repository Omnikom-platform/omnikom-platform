import { fetchDirect } from './fetchDirect.mjs';
import { readPage } from './read.mjs';
import { uuleFor } from './uule.mjs';
import { retire } from './profiles.mjs';
import { read as usBrowserRead } from './us-browser-reader.mjs';

// Walled-fallback helpers (US real, non-headless Edge). serpWalled: the datacenter readPage came back unusable.
function serpWalled(r) { return !r || r.result === 'BLOCK' || r.result === 'ERROR' || r.status === 429; }
async function serpViaUsBrowser(job) {
  const r = await usBrowserRead({ which: 'serp', query: job.s.query, city: job.s.city, geo: job.egress || 'US' });
  if (r.robot) return { robot: true };
  const organic = (r.rows || []).map((row, i) => ({ position: i + 1, url: row.url, title: row.title }));
  return { serp: { organic, footer: r.footer || '', paa: [], relatedSearches: [], resultStats: '', aiOverview: { present: false, text: '', sources: [] } }, footerCity: r.footerCity };
}

const jitter = () => new Promise(r => setTimeout(r, 6000 + Math.random() * 8000));
// retire a burned profile and retry once with a fresh fingerprint (google-robot = fingerprint/behaviour wall). 429 = IP throttle: no retry, cool down, continue other hosts (owner B-RULING: swap-and-continue, never whole-run hard stop).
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
export async function browserJob(job, headless = process.env.HEADLESS !== '0') {
  await jitter();                                            // desync simultaneous hits from one IP
  const cityStr = typeof job.city === 'string' ? job.city : (job.city && job.city.city) || '';
  const dirStr = (job.dir && job.dir.name) || '';
  const pid = (job.type + '-' + cityStr + '-' + dirStr).replace(/\W/g, '').slice(0, 28);  // unique per type+city+dir (no collisions)
  if (job.type === 'serp') {
    const u = uuleFor(job.s.canonical);
    const url = 'https://www.google.com/search?q=' + encodeURIComponent(job.s.query) + '&num=20&pws=0&gl=us&hl=en&uule=' + encodeURIComponent(u);
    const serpDevice = job.s.device || 'desktop';
    let r, swaps = 0;
    try { ({ r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'a h3', egress: job.egress || 'us', profileId: p, headless: h, extract: 'serp', device: serpDevice }))); }
    catch (e) { r = { result: 'ERROR', error: String(e.message).slice(0, 120) }; }
    // Walled fallback: when the datacenter path is robot/sorry/429/unusable, read the SERP through the US real, non-headless
    // Edge. The datacenter path stays the first try; the capture shape (serp.organic/footer/...) is unchanged.
    let via = 'google-serp';
    if (serpWalled(r)) {
      const fb = await serpViaUsBrowser(job).catch((e) => ({ error: String(e.message).slice(0, 120) }));
      if (fb && fb.serp && (fb.serp.organic || []).length) { r = { status: 200, result: 'PASS', serp: fb.serp, names: fb.serp.organic.map(o => o.title), diag: r && r.diag }; via = 'us-browser-reader'; }
      else if (fb && fb.robot) { r = { ...(r || {}), result: 'BLOCK', diag: { reason: 'robot wall on both the datacenter path and the US real-Edge reader' } }; via = 'us-browser-reader'; }
    }
    return { type: 'serp', query: job.s.query, city: job.s.city, canonical: job.s.canonical, device: serpDevice, status: r.status, result: r.result, results: (r.names || []).slice(0, 10), serp: r.serp, diag: r.diag, swaps, source: via, at: Date.now() };
  }
  if (job.type === 'index') {
    const url = 'https://www.google.com/search?q=' + encodeURIComponent('site:' + job.domain) + '&num=20&pws=0&gl=us&hl=en';
    const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'a h3', egress: job.egress || 'us', profileId: p, headless: h, extract: 'serp', device: 'desktop' }));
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