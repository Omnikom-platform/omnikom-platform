import { classifyBlock } from './diagnose.mjs';
import { googleTyped } from '../../scripts/lib-google-typed.mjs';
import { START_PAGE, reachEngine, reachedConn, typeQuery, isEngineHost } from '../../scripts/lib-reach-engine.mjs';   // every Google read types the query (CLAUDE.md rule 4, owner 2026-12-12)
// The entry url of a read (CLAUDE.md rule 4, BROWSE-LIKE-A-PERSON): a typed or reached read opens the browser's own start page, never an engine link.
// strict (default ON): any search or AI engine host as the url is refused (throw): every ENGINES host and alt with its subdomains, Google with any country ending.
// There is no allow option: the plain tbm=map request is not loaded by readPage (google-local.mjs makes it as a plain request, no page).
// A read that starts on the browser's start page (chrome://newtab/) runs in the installed Google Chrome (CHROME-SWAP): the bundled Chromium aborts that address (net::ERR_ABORTED, COLLECT-FIT: every Bing read).
export const readChannel = ({ typed = null, reach = null } = {}) => (typed || reach ? 'chrome' : undefined);
export function entryUrl({ url, typed = null, reach = null, strict = true }) {
  if (typed || reach) return START_PAGE;
  if (strict && isEngineHost(url)) throw new Error('engine host refused as an entry url (reach it with reachEngine): ' + new URL(String(url)).hostname);
  return url;
}

// Type the query into the google.com page the tab shows: one key event per character, a pause, Enter, the results box checked (lib-google-typed.mjs).
// The patchright page is driven through its own CDP session; nothing is navigated here.
// The seams that let the reach step adopt a result that opens in a NEW tab: the tab list and the close go through the browser's own CDP session, and adopt
// attaches a session to the page whose target id was named; the page itself comes back in out.adopted (the caller works on it from then on).
async function adoptSeams(page) {
  const ctx = page.context(), out = { adopted: null }, opened = [];
  let bs = null;
  try { const br = ctx.browser(); if (br && br.newBrowserCDPSession) bs = await br.newBrowserCDPSession(); } catch { /* no browser-level session: no adopt, the reach step says so */ }
  if (!bs) return { seams: {}, out, done: async () => {} };
  const seams = {
    listTargets: () => bs.send('Target.getTargets', {}),
    closeTab: (id) => bs.send('Target.closeTarget', { targetId: id }),
    adopt: async ({ targetId }) => {
      for (const pg of ctx.pages()) {
        const s = await ctx.newCDPSession(pg); opened.push(s);
        const info = await s.send('Target.getTargetInfo', {}).catch(() => null);
        if (info && info.targetInfo && info.targetInfo.targetId === targetId) { out.adopted = pg; return { sessionId: null, conn: { send: (m, p) => s.send(m, p) } }; }
      }
      return null;
    },
  };
  return { seams, out, done: async () => { for (const s of [...opened, bs]) await s.detach().catch(() => {}); } };
}

export async function typeIntoPage(page, typed, opts = {}) {
  const { reach = true, ...rest } = opts;
  const cdp = await page.context().newCDPSession(page);
  const ad = await adoptSeams(page);
  try {
    let conn = { send: (m, p) => cdp.send(m, p), ...ad.seams };
    // the pace seams (rand, sleep, settleMs) reach the engine too; a caller that passes none gets the real pace
    if (reach) { const rr = await reachEngine(conn, 'google', { ...(rest.rand ? { rand: rest.rand } : {}), ...(rest.sleep ? { sleep: rest.sleep } : {}), ...(rest.settleMs != null ? { settleMs: rest.settleMs } : {}) }); if (!rr.ok) return { html: '', boxValue: null, matched: false, pages: 0, noBox: true, blocked: rr.blocked }; conn = reachedConn(rr, conn); }   // the start page, the word typed, the result picked by its host (lib-reach-engine.mjs); a result opened in a new tab is the tab from here on
    return { ...(await googleTyped(conn, typed.query, { atHome: true, pages: typed.pages || 1, settleMs: 0, ...rest })), adoptedPage: ad.out.adopted }; }
  finally { await ad.done(); await cdp.detach().catch(() => {}); }
}

// The browser parts load where the browser opens, not when this file loads: the curl-only reads (the directories) import this file
// through sources-extra.mjs and must load with no patchright and no ghost-cursor installed. A read that does need the browser,
// with no `npm ci` done, ends BLOCKED for that read alone with its unblock; every other read in the same run goes on.
async function browserLib() {
  try { return { ...(await import('./engine.mjs')), ...(await import('./aim.mjs')) }; }
  catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND') throw new Error('BLOCKED: the browser library is not installed (' + String(e.message).split('\n')[0] + ') | unblocks: npm ci in the collector folder', { cause: e });
    throw e;
  }
}

const CHALLENGE = /just a moment|attention required|checking your browser|verifying you are human|verify you are human/i;
const ROBOT = /unusual traffic|before you continue|i'?m not a robot|are you a robot|our systems have detected|detected unusual/i;
const BLOCK = /datadome|access to this page has been denied|press & hold|request (could not be satisfied|blocked)|been blocked|enable javascript and cookies|access denied/i;
const IMAGE_CHALLENGE = '.rc-imageselect, #rc-imageselect, iframe[title*="recaptcha challenge" i]';
const CHECKBOX = 'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], iframe[title*="Cloudflare"], iframe[src*="recaptcha/api2/anchor"], iframe[title*="reCAPTCHA"]';

const rand = (a, b) => a + Math.random() * (b - a);
const bodyHead = (page, n = 600) => page.evaluate((k) => document.body ? document.body.innerText.slice(0, k) : '', n).catch(() => '');

async function isWalled(page) {
  const title = await page.title().catch(() => '');
  const head = await bodyHead(page);
  return { walled: CHALLENGE.test(title) || ROBOT.test(head) || BLOCK.test(title) || BLOCK.test(head), title, head };
}

// The owner's 429 / robot bypass: wait ~2s, then a cache-bypass hard reload (Ctrl+Shift+R).
async function hardReload(page) {
  await page.waitForTimeout(rand(1800, 2600));
  // real cache-bypass reload via CDP — the synthesized Ctrl+Shift+R was swallowed by the focused page and never cleared 429s
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Page.reload', { ignoreCache: true });
    await cdp.detach().catch(() => {});
  } catch (e) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  }
  await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(rand(3500, 5500));
}

// Clear an interstitial: hard-reload a few times first (owner's trick), then one human checkbox click; NEVER solve an image grid.
async function clearInterstitial(page, ms = 45000) {
  const t0 = Date.now();
  let reloads = 0, clicks = 0;
  while (Date.now() - t0 < ms) {
    const { walled } = await isWalled(page);
    if (!walled) return { cleared: true, reloads, clicks };
    const img = await page.$(IMAGE_CHALLENGE).catch(() => null);
    if (img) return { cleared: false, reloads, clicks, wall: 'image-challenge' };   // true wall: stop, record, never solve
    if (reloads < 3) { await hardReload(page); reloads++; continue; }
    const el = await page.$(CHECKBOX).catch(() => null);
    const box = el ? await el.boundingBox().catch(() => null) : null;
    if (box && clicks < 2) {
      await (await browserLib()).humanClickXY(page, box.x + Math.min(30, box.width * 0.12), box.y + box.height / 2).catch(() => {});
      clicks++; await page.waitForTimeout(rand(4500, 6500)); continue;
    }
    await page.waitForTimeout(1500);
  }
  const { walled } = await isWalled(page);
  return { cleared: !walled, reloads, clicks };
}

export async function readPage({ url, selector, egress = 'us', profileId = 'reader', headless = process.env.HEADLESS !== '0', scroll = true, extract = 'basic', evaluate = null, evaluateArg = null, waitSelector = null, waitMs = 0, device = 'desktop', actions = null, typed = null, reach = null, strict = true }) {   // typed = { query, pages? }: Google is reached from the start page and the query typed into its box; reach = { engine, query }: the same for Bing or Maps; url is then not loaded
  const { launch, humanScroll } = await browserLib();
  const { ctx } = await launch({ profileId, egress, headless, device, channel: readChannel({ typed, reach }) });
  const rec = { url, profileId, egress, device };
  const t0 = Date.now();
  let page;
  try {
    page = await ctx.newPage();
    const resp = await page.goto(entryUrl({ url, typed, reach, strict }), { waitUntil: 'domcontentloaded', timeout: 30000 });
    rec.status = resp ? resp.status() : null;
    const headers = resp ? await resp.allHeaders() : {};
    await page.waitForTimeout(rand(4500, 7000));                     // slower settle (owner: browser pace was too fast)
    const pre = await isWalled(page);
    if (pre.walled || rec.status === 429) rec.solve = await clearInterstitial(page);
    let typedErr = null;
    if (typed) {
      const t = await typeIntoPage(page, typed);
      if (t.adoptedPage) page = t.adoptedPage;   // the result opened in a new tab: the read goes on there
      rec.typed = { query: typed.query, matched: t.matched, boxValue: t.boxValue };
      if (!t.matched) typedErr = t.noBox ? 'no-search-box' : 'query-mismatch';
    }
    if (reach) {
      const cdp = await page.context().newCDPSession(page);
      const ad = await adoptSeams(page);
      try {
        const conn = { send: (m, p) => cdp.send(m, p), ...ad.seams };
        const rr = await reachEngine(conn, reach.engine, {});
        if (!rr.ok) typedErr = 'engine-not-reached: ' + rr.blocked;
        else {
          const t = await typeQuery(reachedConn(rr, conn), reach.query, { fit: reach.fit });
          if (ad.out.adopted) page = ad.out.adopted;   // the result opened in a new tab: the read goes on there
          rec.typed = { query: reach.query, matched: t.matched, boxValue: t.boxValue, defaultSearchHost: rr.defaultSearchHost };
          if (!t.matched) typedErr = t.blocked || 'query-mismatch';
          await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(rand(2500, 4000));
        }
      } finally { await ad.done(); await cdp.detach().catch(() => {}); }
    }
    if (Array.isArray(actions)) { for (const a of actions) {
      try {
        if (a.fill) await page.fill(a.fill[0], a.fill[1], { timeout: 8000 });
        else if (a.type) await page.locator(a.type[0]).pressSequentially(a.type[1], { delay: 60, timeout: 8000 });
        else if (a.click) await page.click(a.click, { timeout: 8000 });
        else if (a.press) await page.keyboard.press(a.press);
        else if (a.waitSelector) await page.waitForSelector(a.waitSelector, { timeout: 12000 }).catch(() => {});
        else if (a.waitMs) await page.waitForTimeout(a.waitMs);
      } catch (e) { rec.actionError = String(e.message).slice(0, 120); }
    } }
    if (scroll) await humanScroll(page, rand(1200, 2000)).catch(() => {});
    await page.waitForTimeout(rand(1500, 3000));
    const data = await page.evaluate((sel) => {
      const els = document.querySelectorAll(sel);
      const names = Array.from(els).slice(0, 6).map(a => (a.textContent || '').trim()).filter(x => x && x.length > 1 && x.length < 70);
      const bt = document.body ? document.body.innerText : '';
      return { title: document.title.slice(0, 70), bytes: bt.length, matches: els.length, names, head: bt.slice(0, 200) };
    }, selector);
    Object.assign(rec, { title: data.title, bytes: data.bytes, matches: data.matches, names: data.names });
    if (extract === 'serp') {
      rec.serp = await page.evaluate(() => {
        const clean = (h) => { try { const u = new URL(h); if (u.pathname === '/url') return u.searchParams.get('q') || h; } catch {} return h; };
        const anchors = Array.from(document.querySelectorAll('a')).filter(a => a.querySelector('h3') && /^https?:/.test(a.href));
        const seen = new Set(); const organic = [];
        for (const a of anchors) { const url = clean(a.href); if (seen.has(url)) continue; seen.add(url); organic.push({ position: organic.length + 1, url, title: (a.querySelector('h3').textContent || '').trim() }); if (organic.length >= 10) break; }
        const fc = document.querySelector('#footcnt, #fbarcnt, footer');
        const footer = fc ? (fc.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
        const bt = document.body ? document.body.innerText : '';
        const rs = document.querySelector('#result-stats');
        const resultStats = rs ? (rs.innerText || '').replace(/\s+/g, ' ').trim() : '';
        return { organic, footer, paa: [], relatedSearches: [], resultStats, aiOverview: { present: /AI Overview/i.test(bt), text: '', sources: [] } };
      }).catch(() => ({ organic: [], footer: '' }));
    }
    if (extract === 'bing') {
      rec.serp = await page.evaluate(() => {
        const unwrap = (href) => { try { const u = new URL(href); if (/bing\.com\/ck\/a/.test(href)) { const p = u.searchParams.get('u'); if (p && p.startsWith('a1')) return atob(p.slice(2).replace(/-/g, '+').replace(/_/g, '/')); } } catch {} return href; };
        const organic = [];
        for (const li of document.querySelectorAll('li.b_algo')) {
          const a = li.querySelector('h2 a');
          if (!a || !/^https?:/.test(a.href)) continue;
          organic.push({ position: organic.length + 1, url: unwrap(a.href), title: (a.textContent || '').trim() });
          if (organic.length >= 10) break;
        }
        const rc = document.querySelector('.sb_count');
        return { organic, footer: '', paa: [], relatedSearches: [], resultStats: rc ? (rc.textContent || '').trim() : '', aiOverview: { present: false, text: '', sources: [] } };
      }).catch(() => ({ organic: [], footer: '' }));
    }
    if (evaluate) {
      if (waitSelector) await page.waitForSelector(waitSelector, { timeout: 12000 }).catch(() => {});
      if (waitMs) await page.waitForTimeout(waitMs);
      try { rec.extracted = await page.evaluate(evaluate, evaluateArg); } catch (e) { rec.extractError = String(e.message).slice(0, 120); }
    }
    rec.blocked = CHALLENGE.test(data.title) || BLOCK.test(data.title) || BLOCK.test(data.head) || ROBOT.test(data.head);
    rec.result = (!rec.blocked && data.matches > 0) ? 'PASS' : 'BLOCK';
    if (typedErr && !rec.blocked) { rec.result = 'ERROR'; rec.error = typedErr; delete rec.serp; rec.names = []; }   // the results box did not hold the typed query: the read fails, no rows kept
    if (rec.result === 'BLOCK') rec.wallText = String(data.head || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (rec.result === 'BLOCK') rec.diag = classifyBlock({ status: rec.status, headers, title: data.title, head: data.head });
  } catch (e) {
    rec.error = String(e.message).slice(0, 140); rec.result = 'ERROR';
  } finally {
    rec.secs = Math.round((Date.now() - t0) / 1000);
    // close ALWAYS (even on an early throw) and never hang the pool on a wedged tunnel: cap the close at 8s
    await Promise.race([ctx.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
  }
  return rec;
}