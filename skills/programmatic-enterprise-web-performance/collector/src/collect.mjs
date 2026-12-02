// collect.mjs — the network-request audit engine. Replaces the browser capture-* steps with one orchestrator.
// Runs only network requests (tbm=map local pack, Bing overlaybfpr, PSI/CrUX, sitemap, autocomplete, site fetch).
// KEEP steps (authority via Common Crawl, citations) stay their own modules and are merged by the pipeline.
import { googleLocal } from './google-local.mjs';
import { collectLocal, collectLocalBing, autocomplete, fetchSite } from './stream-collect.mjs';
import { speedReport } from './speed.mjs';
import { indexCoverage } from './index-coverage.mjs';

// spec: { domain, name, lat, lon, seeds:[{query,location}], serviceTerms:[{term,city}] }
export async function collect(spec, { socksPort = 1081, gapMs = 900, log = () => {} } = {}) {
  const domain = spec.domain.replace(/^https?:\/\//,'').replace(/\/$/,'');
  const url = 'https://' + domain + '/';
  const business = { domain, nameKey: spec.nameKey || (spec.name||'').split(/\s+/)[0], phone: (spec.phone||'').replace(/\D/g,'') };

  // 1) Own Google Business Profile (rating, reviews, categories, placeId)
  log('gbp: ' + spec.name);
  let gbp = null, gbpErr = null;
  try {
    const rows = await googleLocal(spec.name, spec.lat, spec.lon, { socksPort });
    const own = rows.find(r => (r.website||'').includes(domain) || (r.name||'').toLowerCase().includes((business.nameKey).toLowerCase()) || (r.phone||'').replace(/\D/g,'').endsWith(business.phone.slice(-7)));
    gbp = own ? { found:true, name:own.name, rating:own.rating, reviews:own.reviews, placeId:own.placeId, categories:own.categories, phone:own.phone, website:own.website, lat:own.lat, lon:own.lon } : { found:false, note:'no GBP matched this name/location' };
  } catch(e){ gbpErr = String(e.message||e).slice(0,100); }
  await new Promise(r=>setTimeout(r, gapMs));

  // 2) Local pack rankings (Google) + 3) Bing local
  log('local pack: ' + spec.seeds.length + ' seeds');
  const local = await collectLocal(spec.seeds, business, { socksPort, gapMs, log });
  const bing = await collectLocalBing(spec.seeds, business, { socksPort, gapMs, log });

  // 4) Speed (PSI + CrUX)   5) Index coverage   7) On-page
  log('speed + index + onpage');
  const [speed, index, onpage] = await Promise.all([
    speedReport(url),
    indexCoverage(domain, { socksPort }),
    fetchSite(url, socksPort),
  ]);

  // 6) Keyword demand (autocomplete long-tails)
  log('demand: ' + (spec.serviceTerms||[]).length + ' terms');
  const demand = [];
  for (const t of (spec.serviceTerms||[])) {
    const q = t.city ? (t.term + ' ' + t.city) : t.term;
    let sugg=[]; try { sugg = await autocomplete(q, socksPort); } catch {}
    demand.push({ term:t.term, city:t.city||null, query:q, suggestions: Array.isArray(sugg)?sugg:[] });
    await new Promise(r=>setTimeout(r, 400));
  }

  return {
    engine: 'network-collector-v1', business: { name:spec.name, domain, phone:spec.phone, lat:spec.lat, lon:spec.lon },
    gbp, gbpErr, local, bing, speed, index, onpage, demand,
    keep_steps_pending: ['authority (Common Crawl)', 'citations/NAP', 'ai-visibility (GEO/AEO)'],
    at: new Date().toISOString(),
  };
}
