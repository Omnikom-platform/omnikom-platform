import { googleLocal } from './google-local.mjs';
import { bingLocal } from './bing-local.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const pexec = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CITY = {
  'union city, ca': [37.5934, -122.0438],
  'fremont, ca': [37.5485, -121.9886],
};
export function geoFor(query, location) {
  if (location && CITY[location.toLowerCase()]) return CITY[location.toLowerCase()];
  const q = query.toLowerCase();
  if (q.includes('union city')) return CITY['union city, ca'];
  if (q.includes('fremont')) return CITY['fremont, ca'];
  return CITY['union city, ca'];
}
// The request point is the SEED's own lat/lon (the seed key is lng or lon); a seed without both is BLOCKED, never given a constant.
function seedPoint(lk) {
  const lat = typeof lk.lat === 'number' ? lk.lat : null, lon = typeof lk.lng === 'number' ? lk.lng : (typeof lk.lon === 'number' ? lk.lon : null);
  return lat == null || lon == null ? { lat: null, lon: null } : { lat, lon };
}
function blockedRow(lk) {
  return { query: lk.query, city: lk.location || '(primary)', count: 0, blocked: true, err: 'seed has no coordinates', myRank: null, top5: [], competitorDomains: [] };
}
export function matchBusiness(row, b) {
  const site = (row.website||'').toLowerCase();
  const name = (row.name||'').toLowerCase();
  const phone = (row.phone||'').replace(/\D/g,'');
  return (b.domain && site.includes(b.domain.toLowerCase().replace('www.','')))
      || (b.nameKey && name.includes(b.nameKey.toLowerCase()))
      || (b.phone && phone && phone.endsWith(b.phone.replace(/\D/g,'').slice(-7)));
}
export async function autocomplete(query, socksPort=1081) {
  const url = 'https://www.google.com/complete/search?client=firefox&hl=en&q=' + encodeURIComponent(query);
  try { const { stdout } = await pexec('curl.exe', ['-s','-m','20','--socks5-hostname','127.0.0.1:'+socksPort,'--compressed','-A',UA, url]);
    return JSON.parse(stdout)[1] || []; } catch { return []; }
}
export async function fetchSite(url, socksPort=1081) {
  try { const { stdout } = await pexec('curl.exe', ['-s','-m','25','-L','--socks5-hostname','127.0.0.1:'+socksPort,'--compressed','-A',UA, url], {maxBuffer:32*1024*1024});
    const pick = (re) => (stdout.match(re)||[])[1]?.replace(/\s+/g,' ').trim() || null;
    return {
      title: pick(/<title[^>]*>([\s\S]*?)<\/title>/i),
      metaDesc: pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i),
      h1: pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i),
      hasSchema: /application\/ld\+json/i.test(stdout),
      schemaTypes: [...new Set((stdout.match(/"@type"\s*:\s*"([^"]+)"/g)||[]).map(s=>s.split('"')[3]))],
      bytes: stdout.length,
    };
  } catch(e){ return { error:String(e).slice(0,80) }; }
}
export async function collectLocalBing(lookups, business, { egress='us', socksPort=1081, gapMs=900, log=()=>{}, bingFn=bingLocal } = {}) {
  const out = [];
  for (const lk of lookups) {
    const { lat, lon } = seedPoint(lk);
    if (lat == null) { out.push(blockedRow(lk)); log('bing: '+lk.query+' -> BLOCKED seed has no coordinates'); continue; }
    let biz=[], err=null, blocked=false;
    try { const r = await bingFn(lk.query, lat, lon, { egress, socksPort }); biz = r.businesses||[]; }
    catch(e){
      // BINGNODEP: a machine with no patchright blocks every Bing local row with a plain reason (internal side only); the run goes on
      if (e && (e.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module)/.test(String(e.message||''))) && /patchright/.test(String(e.message||''))) { blocked = true; err = 'patchright is not installed on this machine'; }
      else err=String(e.message||e).slice(0,80);
    }
    const mineIdx = biz.findIndex(r => (r.name||'').toLowerCase().includes((business.nameKey||'###').toLowerCase()));
    out.push({ query: lk.query, city: lk.location || (lk.query.match(/union city|fremont/i)?.[0]||'(primary)'),
      count: biz.length, err, ...(blocked ? { blocked: true } : {}), myRank: mineIdx>=0 ? mineIdx+1 : null,
      top5: biz.slice(0,5).map((r,i)=>({rank:i+1,name:r.name})) });
    log('bing: '+lk.query+' -> '+(mineIdx>=0?('#'+(mineIdx+1)):'not in '+biz.length));
    await new Promise(r=>setTimeout(r, gapMs));
  }
  return out;
}
export async function collectLocal(lookups, business, { socksPort=1081, gapMs=900, log=()=>{}, googleFn=googleLocal } = {}) {
  const out = [];
  for (const lk of lookups) {
    const { lat, lon } = seedPoint(lk);
    if (lat == null) { out.push(blockedRow(lk)); log(lk.query+' -> BLOCKED seed has no coordinates'); continue; }
    let rows=[], err=null;
    try { rows = await googleFn(lk.query, lat, lon, { socksPort }); } catch(e){ err=String(e.message||e).slice(0,80); }
    const mineIdx = rows.findIndex(r => matchBusiness(r, business));
    out.push({ query: lk.query, city: lk.location || (lk.query.match(/union city|fremont/i)?.[0]||'(primary)'),
      count: rows.length, err, myRank: mineIdx>=0 ? mineIdx+1 : null,
      top5: rows.slice(0,5).map(r=>({rank:r.rank,name:r.name,rating:r.rating})),
      competitorDomains: rows.map(r=>r.website).filter(Boolean).slice(0,10) });
    log(lk.query + ' -> ' + (mineIdx>=0?('#'+(mineIdx+1)):'not in top '+rows.length));
    await new Promise(r=>setTimeout(r, gapMs));
  }
  return out;
}
