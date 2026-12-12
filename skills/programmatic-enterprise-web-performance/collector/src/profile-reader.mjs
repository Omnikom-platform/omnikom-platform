// profile-reader.mjs -- the browser half of business-profile.mjs: one public Maps page, logged out, through the US exit, with the
// maps lane's reader (read.mjs: its 429 / robot-checkbox recovery; an image grid is never solved). Reads only; the one click is a
// tab of the listing and its "More" text expanders.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readPage } from './read.mjs';
import { portForExit } from './net.mjs';

// runs in the page
async function pageSnapshot() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const html = () => document.documentElement.outerHTML;
  const feed = document.querySelector('div[role="feed"]');
  if (feed) {
    for (let i = 0; i < 30 && !/reached the end of the list/i.test(feed.innerText || ''); i++) { feed.scrollTo(0, feed.scrollHeight); await sleep(800 + Math.random() * 300); }
    return { url: location.href, html: html(), tabs: {} };
  }
  const more = async () => { document.querySelectorAll('button.w8nwRe').forEach((b) => b.click()); await sleep(900); };
  await more();
  const out = { url: location.href, html: html(), tabs: {} };
  const tab = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) => /^reviews/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
  if (tab) { tab.click(); await sleep(3500 + Math.random() * 1500); await more(); out.tabs.reviews = html(); }
  return out;
}

// a Maps read is reached by typing (reach = { engine, query }); a google.com or bing.com address is never loaded (read.mjs strict mode)
export async function readMaps(url, { egress = 'us', reach = null, read = readPage } = {}) {
  if (!reach && /^https?:\/\/([a-z0-9-]+\.)*(google|bing)\.com\b/i.test(String(url || ''))) throw new Error('readMaps: an engine address is not loaded; pass reach { engine, query }');
  const r = await read({ url: reach ? null : url, reach, selector: 'h1, a.hfpxzc', egress, device: 'desktop', profileId: 'gbp-profile', scroll: false, evaluate: pageSnapshot, waitSelector: 'h1', waitMs: 3000 });
  const x = r.extracted || {};
  return { status: r.status, url: x.url || url, html: x.html || '', tabs: x.tabs || {}, error: r.extractError || r.error || null };
}

// a listing photo into the run folder, through the same exit; only Google's image host
export async function saveImage(url, file, { egress = 'us' } = {}) {
  if (!/^https:\/\/[a-z0-9]+\.googleusercontent\.com\//.test(url)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await promisify(execFile)('curl.exe', ['-s', '-f', '-m', '20', '--socks5-hostname', '127.0.0.1:' + portForExit(egress), '-o', file, url], { timeout: 25000 });
  return fs.statSync(file).size > 0;
}
