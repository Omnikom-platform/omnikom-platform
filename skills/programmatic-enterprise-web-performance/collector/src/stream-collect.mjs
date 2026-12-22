import { googleLocal } from './google-local.mjs';
import { bingLocal } from './bing-local.mjs';
import { ownListing } from './own-listing.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const pexec = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The request point is the SEED's own lat/lon (the seed key is lng or lon); a seed without both is BLOCKED, never given a constant.
function seedPoint(lk) {
  const lat = typeof lk.lat === 'number' ? lk.lat : null, lon = typeof lk.lng === 'number' ? lk.lng : (typeof lk.lon === 'number' ? lk.lon : null);
  return lat == null || lon == null ? { lat: null, lon: null } : { lat, lon };
}
function blockedRow(lk) {
  return { query: lk.query, city: lk.location || null, lat: null, lng: null, count: 0, blocked: true, err: 'seed has no coordinates', myRank: null, own: null, top5: [], competitorDomains: [] };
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
    try { const r = await bingFn(lk.query, lat, lon, { egress, socksPort }); biz = r.businesses||[]; if (!biz.length) err = 'not read: Bing gave no listings' + (r.status ? ' (' + r.status + ')' : ''); }
    catch(e){
      // BINGNODEP: a machine with no patchright blocks every Bing local row with a plain reason (internal side only); the run goes on
      if (e && (e.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module)/.test(String(e.message||''))) && /patchright/.test(String(e.message||''))) { blocked = true; err = 'patchright is not installed on this machine'; }
      else err=String(e.message||e).slice(0,80);
    }
    const { index: mineIdx, own, notSure } = ownListing(biz, business);
    // Bing lists a name and an address only: a client with no address in the record can never be more than "not sure" there
    if (notSure && !(business.addresses || []).length) notSure.why = 'the client record has no address; Bing lists a name and an address only';
    out.push({ query: lk.query, city: lk.location || null, lat, lng: lon,
      count: biz.length, err, ...(blocked ? { blocked: true } : {}), myRank: mineIdx>=0 ? mineIdx+1 : null, own, ...(notSure ? { notSure } : {}),
      top5: biz.slice(0,5).map((r,i)=>({rank:i+1,name:r.name})) });
    log('bing: '+lk.query+' -> '+(mineIdx>=0?('#'+(mineIdx+1)):notSure?'not sure':err||'not in '+biz.length));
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
    try { rows = await googleFn(lk.query, lat, lon, { socksPort }); if (!rows.length) err = 'not read: Google gave no listings'; } catch(e){ err=String(e.message||e).slice(0,80); }
    const { index: mineIdx, own, notSure } = ownListing(rows, business);
    out.push({ query: lk.query, city: lk.location || null, lat, lng: lon,
      count: rows.length, err, myRank: mineIdx>=0 ? mineIdx+1 : null, own, ...(notSure ? { notSure } : {}),
      top5: rows.slice(0,5).map(r=>({rank:r.rank,name:r.name,rating:r.rating})),
      competitorDomains: rows.map(r=>r.website).filter(Boolean).slice(0,10) });
    log(lk.query + ' -> ' + (mineIdx>=0?('#'+(mineIdx+1)):notSure?'not sure':err||'not in top '+rows.length));
    await new Promise(r=>setTimeout(r, gapMs));
  }
  return out;
}
