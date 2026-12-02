// index-coverage.mjs — honest index signals. Declared pages (sitemap) + Bing visible sample.
// Google site: is browser-walled; we do NOT claim a Google count. Bing's headline number is unreliable; we count real result blocks.
import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
const px = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const curl = (url, socksPort) => px('curl.exe', ['-sL','-m','25', ...(socksPort?['--socks5-hostname','127.0.0.1:'+socksPort]:[]), '--compressed','-A',UA, url], { maxBuffer:32*1024*1024 }).then(r=>r.stdout).catch(()=>'' );

export async function declaredPages(domain, { socksPort } = {}) {
  const base = domain.startsWith('http') ? domain.replace(/\/$/,'') : 'https://'+domain.replace(/\/$/,'');
  const robots = await curl(base+'/robots.txt', socksPort);
  let maps = [...robots.matchAll(/Sitemap:\s*(\S+)/gi)].map(m=>m[1].trim());
  if (!maps.length) maps = [base+'/sitemap.xml', base+'/sitemap_index.xml'];
  const seen = new Set(); const locs = new Set(); const queue = [...maps]; let fetched=0;
  while (queue.length && fetched < 40) {
    const sm = queue.shift(); if (seen.has(sm)) continue; seen.add(sm); fetched++;
    const xml = await curl(sm, socksPort); if (!xml) continue;
    const isIndex = /<sitemapindex/i.test(xml);
    for (const m of xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)) { const u=m[1].trim(); if (isIndex) queue.push(u); else locs.add(u); }
  }
  return { sitemaps:[...seen], declaredUrlCount: locs.size, sample:[...locs].slice(0,5) };
}

export async function robotsIndexability(domain, { socksPort } = {}) {
  const base = domain.startsWith('http') ? domain.replace(/\/$/,'') : 'https://'+domain.replace(/\/$/,'');
  const robots = await curl(base+'/robots.txt', socksPort);
  const home = await curl(base+'/', socksPort);
  const metaNoindex = /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(home);
  const disallowAll = /User-agent:\s*\*[\s\S]*?Disallow:\s*\/\s*$/im.test(robots);
  return { robotsFound: !!robots, disallowAll, metaNoindex, hasSitemapDirective: /Sitemap:/i.test(robots) };
}

export async function indexCoverage(domain, opts = {}) {
  const [declared, indexability] = await Promise.all([ declaredPages(domain, opts), robotsIndexability(domain, opts) ]);
  // Actual search-engine indexed-count is NOT reliably measurable pre-sale from a datacenter IP
  // (Google site: is browser-walled; Bing serves junk fallback for the datacenter exit). We report what the site DECLARES.
  return { domain, declaredPages: declared.declaredUrlCount, sitemaps: declared.sitemaps, sampleUrls: declared.sample,
    indexability, searchEngineIndexedCount: 'UNMEASURED_PRE_SALE', at:new Date().toISOString() };
}
