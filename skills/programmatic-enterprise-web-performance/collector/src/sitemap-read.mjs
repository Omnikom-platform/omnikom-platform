import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { sitemapText } from './rival-reads.mjs';
const pexec = promisify(execFile);
const DIR_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// The client's own sitemaps (no browser, no exit needed). Kept apart from sources-extra.mjs so it loads without the browser engine.
async function smGet(url, socksPort = 1081) {
  try {
    const { stdout } = await pexec('curl.exe', ['-sL', '--compressed', '-m', '20', '--socks5-hostname', '127.0.0.1:' + socksPort, '-A', DIR_UA, url], { maxBuffer: 32 * 1024 * 1024, encoding: 'buffer', timeout: 30000 });
    return stdout || Buffer.alloc(0);   // raw bytes: a .gz sitemap file is gunzipped by sitemapText
  } catch (e) { return Buffer.alloc(0); }
}
export async function sitemapIndex(domain, { socksPort = 1081, maxSitemaps = 30, maxUrls = 100000, get = smGet } = {}) {
  const d = String(domain || '').replace(/^www\./, '').toLowerCase().trim();
  if (!d) return { type: 'sitemap', domain: d, at: Date.now(), error: 'no domain' };
  const base = 'https://' + d;
  const robotsTxt = sitemapText(await get(base + '/robots.txt', socksPort));
  const robotsSitemaps = [...robotsTxt.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(x => x[1].trim());
  const queue = [...new Set([...robotsSitemaps, base + '/sitemap.xml', base + '/sitemap_index.xml'])];
  const seen = new Set(), urls = new Set(), fetched = [];
  while (queue.length && fetched.length < maxSitemaps && urls.size < maxUrls) {
    const sm = queue.shift();
    if (!sm || seen.has(sm)) continue; seen.add(sm);
    const body = sitemapText(await get(sm, socksPort));   // a .gz sitemap FILE is gunzipped here (curl --compressed is transport only)
    if (!/<(urlset|sitemapindex)[\s>]/i.test(body)) continue;        // 404 html / not an xml sitemap
    fetched.push(sm);
    const isIndex = /<sitemapindex[\s>]/i.test(body);
    for (const mm of body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)) {
      const u = mm[1].trim(); if (!u) continue;
      if (isIndex) { if (!seen.has(u)) queue.push(u); } else urls.add(u);
    }
  }
  return { type: 'sitemap', domain: d, at: Date.now(),
    declaredUrls: urls.size, sitemapsFetched: fetched.length, sitemaps: fetched.slice(0, 25),
    robotsSitemaps,
    capped: urls.size >= maxUrls || fetched.length >= maxSitemaps,
    source: 'sitemap.xml + robots.txt (client site; location-independent, no exit needed)' };
}
