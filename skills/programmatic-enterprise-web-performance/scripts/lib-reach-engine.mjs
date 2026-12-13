// lib-reach-engine.mjs -- BROWSE-LIKE-A-PERSON (owner 2026-12-12): every engine is reached the way a person reaches it. The tab opens on the
// browser's own start page (never on an engine link), the engine's name is typed as a plain word in the start page's own search box, the
// engine's own result is picked by its visible host and clicked, and the query is typed in the engine's own box one key event per character.
// No script loads a built link on a search or AI engine; queries are normal phrases (no operator, no URL). Never changes a browser setting.
// Pure of any browser library: conn is a raw-CDP shaped { send(method, params) }; rand, sleep are injected so the tests are exact.
import { typeKey, pressEnter } from './lib-google-typed.mjs';

export const START_PAGE = 'chrome://newtab/';
export const RESULTS_MS = 15000;   // how long a reader waits for a result page (reachEngine resultsMs default; warm-profile waits as long)
// the pace of a person (HUMANPACE, owner 03:33: not waiting for the browser to load, and clicking the result the moment it shows, is what looked like a robot)
export const PAUSE_MIN_MS = 1500;    // head 03:35 choice, not the owner
export const PAUSE_MAX_MS = 4000;    // head 03:35 choice, not the owner
export const KEY_GAP_MIN_MS = 80;    // head 03:35 choice, not the owner
export const KEY_GAP_MAX_MS = 220;   // head 03:35 choice, not the owner
// an input or textarea wins over a role element wherever it sits in the page (Trends lists a Select country combobox before its Search input); the role elements
// (searchbox, combobox, textbox: Gemini's prompt is a contenteditable DIV role=textbox) are the fallback
export const BOX_SELECTOR = 'textarea[name=q], input[name=q], input[type=search], input[type=text], textarea, [role=searchbox], [role=combobox], [role=textbox]';

// engine name -> the plain words typed in the start page, and the visible host (and path) of the result to pick
export const ENGINES = {
  google: { type: 'google', host: 'www.google.com' },
  maps: { type: 'google maps', host: 'google.com', path: '/maps' },
  trends: { type: 'google trends', host: 'trends.google.com' },
  adstransparency: { type: 'google ads transparency center', type2: 'ads transparency center', host: 'adstransparency.google.com' },
  bing: { type: 'bing', host: 'www.bing.com', stay: true },
  bingmaps: { type: 'bing maps', host: 'bing.com', path: '/maps' },
  chatgpt: { type: 'chatgpt', host: 'chatgpt.com', alt: ['chat.openai.com'] },
  copilot: { type: 'copilot', host: 'copilot.microsoft.com' },
  duckduckgo: { type: 'duckduckgo', host: 'duckduckgo.com' },
  gemini: { type: 'gemini', host: 'gemini.google.com' },
  yelp: { type: 'yelp', host: 'www.yelp.com' },
  bbb: { type: 'bbb', host: 'www.bbb.org' },
  trustpilot: { type: 'trustpilot', host: 'www.trustpilot.com' },
  fbadslibrary: { type: 'facebook ads library', host: 'facebook.com', path: '/ads/library' },
};

// expressions the page evaluates (exported so a fake page can recognise them)
// the page has finished loading (document.readyState is complete)
export const EXPR_READY = '(document.readyState==="complete")';
export const EXPR_LOC = '({href:location.href,host:location.host})';
// the one deep find: the first element that matches the box selector (its type, name or role, never an id alone) and has a size, looking in the
// page and in every open shadow root below it (the browser's start page keeps its box 4 roots down); breadth first, 8 roots deep, 4000 nodes at most
const DEEP = 'function deepBox(){var s=' + JSON.stringify(BOX_SELECTOR) + ',q=[[document,0]],n=0,alt=null,i,j,r,x,c,a,b;while(q.length){c=q.shift();a=c[0].querySelectorAll("*");for(i=0;i<a.length;i++){x=a[i];if(++n>4000)return alt;if(x.matches(s)){b=x.getBoundingClientRect();if(b.width||b.height){if(/^(INPUT|TEXTAREA)$/.test(x.tagName))return x;if(!alt)alt=x}}if(x.shadowRoot&&c[1]<8)q.push([x.shadowRoot,c[1]+1])}}return alt}';
export const EXPR_BOX = '(function(){' + DEEP + ';var e=deepBox();if(!e)return null;var r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()';
export const EXPR_BOXVALUE = '(function(){' + DEEP + ';var e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;if(!(e&&/^(INPUT|TEXTAREA)$/.test(e.tagName)))e=deepBox();return e?(e.value!==undefined?e.value:(e.innerText||e.textContent||"")):null;})()';
// every link of the page with the host the result shows (its cite line, else the link's own host) and whether it is an ad or sits in a form
export const EXPR_RESULTS = '(function(){var out=[];Array.prototype.forEach.call(document.querySelectorAll("a[href]"),function(a,i){var u;try{u=new URL(a.href)}catch(e){return}if(!/^https?:$/.test(u.protocol))return;var box=a.closest("li,div[data-hveid],div.g,div[data-text-ad],div.sh-dgr__grid-result")||a.parentElement;var cite=box&&box.querySelector("cite");var host=u.host,path=u.pathname;if(cite){var t=(cite.textContent||"").replace(/^https?:\\/\\//,"").split(/[ \u203a>\\/]/)[0].toLowerCase();if(/^[a-z0-9.-]+\\.[a-z]{2,}$/.test(t)&&!/(^|\\.)(bing|google)\\.com$/.test(u.host+"x")){host=t}}var txt=(box?box.innerText:"").slice(0,200);var ad=!!(a.closest("[data-text-ad],[data-ad],.b_ad,.ads-ad,#tads,#tadsb,.commercial-unit-desktop-top")||/^\\s*(Ad|Sponsored|Advertisement)\\b/i.test(txt)||/(^|\\n)\\s*(Ad|Sponsored)\\s*(\\n|$)/.test(txt)||/[?&](adurl|aclk)=|\\/aclk\\?|\\/pagead\\//.test(a.href));out.push({i:i,host:host,path:path,ad:ad,form:!!a.closest("form")})});return out;})()';
// scroll link i into view and return its centre
export const exprReveal = (i) => '(function(){var a=document.querySelectorAll("a[href]")[' + Number(i) + '];if(!a)return null;a.scrollIntoView({block:"center"});var r=a.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()';

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evalValue(conn, expression) {
  try { const r = await conn.send('Runtime.evaluate', { expression, returnByValue: true }); return r && r.result ? r.result.value : null; }
  catch { return null; }
}
async function waitValue(conn, expression, ok, ms, sleep) {
  for (let t = 0; t <= ms; t += 400) { const v = await evalValue(conn, expression); if (ok(v)) return v; await sleep(400); }
  return null;
}
// waitLoaded: poll readyState until complete, at most ms (the reader's own timeout). A thrown evaluate (the page is changing) or an exception means still loading;
// only the answer false means loading (a stand-in page that does not know the expression answers something else). -> true when loaded
async function waitLoaded(conn, ms, sleep, settle = false) {
  if (settle) await sleep(400);   // the page needs a moment to start leaving the old document after Enter or a click
  for (let t = 0; t <= ms; t += 400) {
    try {
      const r = await conn.send('Runtime.evaluate', { expression: EXPR_READY, returnByValue: true });
      if (!(r && r.exceptionDetails)) { const v = r && r.result ? r.result.value : undefined; if (v !== false) return true; }
    } catch { /* the page is changing: still loading */ }
    await sleep(400);
  }
  return false;
}
// a person's pause before an action: PAUSE_MIN_MS to PAUSE_MAX_MS
const pause = (rand, sleep) => sleep(PAUSE_MIN_MS + rand() * (PAUSE_MAX_MS - PAUSE_MIN_MS));
const keyGap = (rand) => KEY_GAP_MIN_MS + rand() * (KEY_GAP_MAX_MS - KEY_GAP_MIN_MS);
async function moveTo(conn, p) {
  const x0 = p.x - 60, y0 = p.y - 30;
  for (let k = 1; k <= 3; k++) await conn.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (p.x - x0) * k / 3, y: y0 + (p.y - y0) * k / 3 });
}
async function clickAt(conn, p) {
  await moveTo(conn, p);
  await conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await conn.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}

// typePhrase: one keyDown (with text) and one keyUp per character (typeKey). rhythm: KEY_GAP_MIN_MS-KEY_GAP_MAX_MS (80-220) ms per key, 200-600 ms after a space, now and then 0.8-1.5 s.
export async function typePhrase(conn, text, opts = {}) {
  const { rand = Math.random, sleep = realSleep, signals = {} } = opts;
  for (const ch of String(text)) {
    await typeKey(conn, ch);
    if (signals.rhythm) {
      await sleep(keyGap(rand));
      if (ch === ' ') await sleep(200 + rand() * 400);
      if (rand() < 0.05) await sleep(800 + rand() * 700);
    } else await sleep(keyGap(rand));
  }
}

const OPERATOR = /(^|\s)(site|inurl|intitle|intext|allinurl|allintitle|filetype|ext|related|cache|link|info|define):/i;
const URLISH = /(^|\s)([a-z][a-z0-9+.-]*:\/\/|www\.|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?(\s|$))/i;
// a query is a normal phrase: no operator, no quoted part, no minus word, no URL
export function checkQuery(query) {
  const q = String(query);
  if (OPERATOR.test(q)) throw new Error('query refused: search operator in ' + JSON.stringify(q));
  if (/"/.test(q)) throw new Error('query refused: quoted part in ' + JSON.stringify(q));
  if (/(^|\s)-\S/.test(q)) throw new Error('query refused: minus word in ' + JSON.stringify(q));
  if (URLISH.test(q)) throw new Error('query refused: a URL is not a query: ' + JSON.stringify(q));
}

// boxMatches(boxValue, query, fit): the engine box holds the typed query. Exact (trimmed) always; with fit = { phrase, city, state } also Bing's own rewrite of it (comma dropped, case changed, state spelled out)
// when the box still holds the phrase, the city AND the state ("CA" <-> "California", the state's own name only). A bare phrase, another city or another state never match.
const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
export function boxMatches(boxValue, query, fit) {
  if (boxValue == null) return false;
  if (String(boxValue).trim() === String(query).trim()) return true;
  if (!fit || !fit.phrase || !fit.city || !fit.state) return false;
  const s = String(fit.state).trim();
  const ab = STATE_NAMES[s.toUpperCase()] ? s.toUpperCase() : (Object.entries(STATE_NAMES).find(([, n]) => n.toLowerCase() === s.toLowerCase()) || [])[0];
  if (!ab) return false;
  const raw = ' ' + String(boxValue).replace(/[^A-Za-z0-9]+/g, ' ').trim() + ' ';
  const low = raw.toLowerCase();
  const norm = (t) => ' ' + String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  return low.includes(norm(fit.phrase)) && low.includes(norm(fit.city)) && (raw.includes(' ' + ab + ' ') || low.includes(norm(STATE_NAMES[ab])));
}

// typeQuery: click the engine's own box, clear it with select-all and Backspace key events, type the phrase, Enter. -> { ok, matched, boxValue }
export async function typeQuery(conn, query, opts = {}) {
  const { rand = Math.random, sleep = realSleep, resultsMs = RESULTS_MS } = opts;
  checkQuery(query);
  if (!await waitLoaded(conn, resultsMs, sleep)) return { ok: false, matched: false, blocked: 'page did not finish loading' };
  const box = await waitValue(conn, EXPR_BOX, (v) => v && typeof v.x === 'number', 10000, sleep);
  if (!box) return { ok: false, matched: false, blocked: 'no search box' };
  await pause(rand, sleep);   // P2 before the click into the engine box
  await clickAt(conn, box);
  await sleep(300 + rand() * 400);
  const ctrlA = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] };
  await conn.send('Input.dispatchKeyEvent', { ...ctrlA, type: 'keyDown' });
  await conn.send('Input.dispatchKeyEvent', { ...ctrlA, type: 'keyUp' });
  const bs = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
  await conn.send('Input.dispatchKeyEvent', { ...bs, type: 'keyDown' });
  await conn.send('Input.dispatchKeyEvent', { ...bs, type: 'keyUp' });
  await typePhrase(conn, query, opts);
  const boxValue = await evalValue(conn, EXPR_BOXVALUE);
  if (opts.submit !== false) {   // submit:false leaves the engine's suggestion dropdown open to be read
    await pause(rand, sleep);   // P3 between the last key and Enter
    await pressEnter(conn);
    if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, matched: boxMatches(boxValue, query, opts.fit), boxValue, blocked: 'result page did not finish loading' };
  }
  return { ok: true, matched: boxMatches(boxValue, query, opts.fit), boxValue };
}

const idleSeen = new WeakSet();
// no reads straight after a launch: 20-60 s idle on the first reach of a tab (signals.idle)
export async function settleAfterLaunch(conn, opts = {}) {
  const { rand = Math.random, sleep = realSleep, signals = {} } = opts;
  if (!signals.idle || idleSeen.has(conn)) return 0;
  idleSeen.add(conn);
  const ms = 20000 + rand() * 40000;
  await sleep(ms);
  return ms;
}

// dwell on the results: 2-5 mouse-wheel scrolls over 5-15 s (signals.dwell)
export async function dwell(conn, opts = {}) {
  const { rand = Math.random, sleep = realSleep, signals = {} } = opts;
  if (!signals.dwell) return 0;
  const n = 2 + Math.floor(rand() * 3.999), total = 5000 + rand() * 10000;
  for (let k = 0; k < n; k++) {
    await conn.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 400, y: 400, deltaX: 0, deltaY: 250 + Math.floor(rand() * 250) });
    await sleep(total / n);
  }
  return n;
}

// now and then (1 in 5, signals.click) open one organic result, stay 8-12 s, go back by the browser history
export async function maybeClickResult(conn, opts = {}) {
  const { rand = Math.random, sleep = realSleep, signals = {}, allowHost = null, avoidHosts = [] } = opts;
  if (!signals.click || !(rand() < 0.2)) return { clicked: false };
  const items = (await evalValue(conn, EXPR_RESULTS)) || [];
  const pick = items.find((x) => x && !x.ad && !x.form && !isEngineHost(x.host) && !isAccountLink(x) && (!avoidHosts.includes(x.host) || x.host === allowHost));
  if (!pick) return { clicked: false };
  const at = await evalValue(conn, exprReveal(pick.i));
  if (!at) return { clicked: false };
  await clickAt(conn, at);
  await sleep(8000 + rand() * 4000);
  const k = { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37, modifiers: 1 };
  await conn.send('Input.dispatchKeyEvent', { ...k, type: 'keyDown' });
  await conn.send('Input.dispatchKeyEvent', { ...k, type: 'keyUp' });
  return { clicked: true, host: pick.host };
}

const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '');
export const hostMatches = (host, path, spec) => [spec.host, ...(spec.alt || [])].some((h) => bare(host) === bare(h)) && (!spec.path || String(path || '').startsWith(spec.path));
// isEngineHost(url): true when the URL (or a wrapper such as view-source:) is on a search or AI engine: any ENGINES host or alt (and any subdomain of it),
// any google with a country ending (google.com, google.co.uk, google.com.eg) and its subdomains; a trailing dot, case and a missing scheme do not matter.
const ENGINE_HOSTS = [...new Set(Object.values(ENGINES).flatMap((e) => [e.host, ...(e.alt || [])]).map((h) => h.replace(/^www\./, '')))];
const GOOGLE_FAMILY = /(^|\.)google\.(com?\.)?[a-z]{2,3}$/;
export function isEngineHost(url) {
  let s = String(url == null ? '' : url).trim();
  while (/^[a-z][a-z0-9+.-]*:(?=[a-z][a-z0-9+.-]*:\/\/)/i.test(s)) s = s.replace(/^[a-z][a-z0-9+.-]*:/i, '');
  if (!s) return false;
  let host;
  try { host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s).hostname; } catch { return false; }
  host = host.toLowerCase().replace(/\.+$/, '');
  return GOOGLE_FAMILY.test(host) || ENGINE_HOSTS.some((e) => host === e || host.endsWith('.' + e));
}

// isAccountLink(item): a sign-in or account link on a results page: any live.com, microsoftonline.com, microsoft.com or office.com host, any google host
// (accounts.google.com is google), or a sign-in / account path (login, signin, sign-in, signup, account, oauth, ServiceLogin); never clicked.
const ACCOUNT_HOSTS = /(^|\.)(live|microsoftonline|microsoft|office|msn)\.com$/;
const ACCOUNT_PATH = /\/(log-?in|sign-?in|sign-?up|sign-in|accounts?|oauth2?|servicelogin)(\/|$|\?)/i;
export function isAccountLink(x) {
  const host = String(x && x.host || '').toLowerCase().replace(/\.+$/, '');
  return ACCOUNT_HOSTS.test(host) || GOOGLE_FAMILY.test(host) || ACCOUNT_PATH.test(String(x && x.path || ''));
}

// the first result whose visible host is the engine's, never an ad, never a look-alike host
export function pickResult(items, spec) {
  return (items || []).find((x) => x && !x.ad && hostMatches(x.host, x.path, spec)) || null;
}

// reachEngine(conn, name, opts) -> { ok, host, defaultSearchHost, blocked? }. The one navigate allowed is to START_PAGE.
// opts: { rand, sleep, signals: {rhythm, dwell, click, idle}, settleMs, resultsMs, leaveMs, scrollMs }; an engine may hold type2, a second name to try
export async function reachEngine(conn, name, opts = {}) {
  const spec = ENGINES[name];
  if (!spec) throw new Error('unknown engine ' + name);
  const { rand = Math.random, sleep = realSleep, settleMs = 1500, resultsMs = RESULTS_MS, leaveMs = 4000, scrollMs = 4000 } = opts;
  const o = { ...opts, rand, sleep };
  await conn.send('Page.enable', {});
  const loc0 = await evalValue(conn, EXPR_LOC);
  if (!loc0 || !/^chrome:\/\/newtab/.test(String(loc0.href))) { await conn.send('Page.navigate', { url: START_PAGE }); await sleep(settleMs); }
  await settleAfterLaunch(conn, o);
  if (!await waitLoaded(conn, resultsMs, sleep)) return { ok: false, blocked: 'start page did not finish loading', host: null, defaultSearchHost: null };
  const box = await waitValue(conn, EXPR_BOX, (v) => v && typeof v.x === 'number', 10000, sleep);
  if (!box) return { ok: false, blocked: 'no start-page search box', host: null, defaultSearchHost: null };
  await pause(rand, sleep);   // P0 before the click into the start-page box
  await clickAt(conn, box);
  await sleep(300 + rand() * 400);
  await typePhrase(conn, spec.type, o);
  await pause(rand, sleep);   // P4 between the last key and Enter on the start page
  await pressEnter(conn);
  const onResults = (v) => v && /^https?:/.test(String(v.href));
  let res = await waitValue(conn, EXPR_LOC, onResults, leaveMs, sleep);
  if (!res) {
    // Enter left the start page where it was: the box must still hold the name; then Enter once more, never a third time
    const held = await evalValue(conn, EXPR_BOXVALUE);
    if (held == null || String(held).trim() !== spec.type) return { ok: false, blocked: 'start page did not search (the box does not hold ' + JSON.stringify(spec.type) + ')', host: null, defaultSearchHost: null };
    await pause(rand, sleep);   // P4b
    await pressEnter(conn);
    res = await waitValue(conn, EXPR_LOC, onResults, leaveMs, sleep);
    if (!res) return { ok: false, blocked: 'start page did not search', host: null, defaultSearchHost: null };
  }
  const defaultSearchHost = res.host;
  if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, blocked: 'the result page did not finish loading', host: res.host, defaultSearchHost };
  if (spec.stay) {
    const ok = /(^|\.)bing\.com$/.test(String(res.host));
    return ok ? { ok: true, host: res.host, defaultSearchHost } : { ok: false, blocked: 'start-page search is not bing', host: res.host, defaultSearchHost };
  }
  // the engine's host among the results: poll (bounded), scroll the results once, then try the engine's second name once
  const hasHost = (v) => Array.isArray(v) && pickResult(v, spec);
  const findHost = async () => {
    let v = await waitValue(conn, EXPR_RESULTS, hasHost, resultsMs, sleep);
    if (v) return v;
    await conn.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 400, y: 400, deltaX: 0, deltaY: 400 });
    await sleep(800);
    return waitValue(conn, EXPR_RESULTS, hasHost, scrollMs, sleep);
  };
  const tried = [spec.type];
  let items = await findHost();
  if (!items && spec.type2) {
    tried.push(spec.type2);
    const again = await typeQuery(conn, spec.type2, o);
    if (again.ok) items = await findHost();
  }
  const pick = pickResult(items, spec);
  if (!pick) return { ok: false, blocked: 'no result with the host ' + spec.host + ' (names tried: ' + tried.map((n) => JSON.stringify(n)).join(', ') + ')', host: res.host, defaultSearchHost };
  const at = await evalValue(conn, exprReveal(pick.i));
  if (!at) return { ok: false, blocked: 'result not on the page', host: res.host, defaultSearchHost };
  if (!await waitLoaded(conn, resultsMs, sleep)) return { ok: false, blocked: 'the result page did not finish loading', host: res.host, defaultSearchHost };
  await pause(rand, sleep);   // P1 before the click on the engine's result
  // the click may load the result in this tab or open it in a NEW tab (Edge does for most results). Before the click: this tab's id and the tabs open now.
  const ownId = opts.selfTargetId || conn.targetId || await ownTargetId(conn);
  const before = new Set((await pageTargets(conn)).map((x) => x.targetId));
  const closeTab = async (id) => { if (!id) return; try { await (opts.close ? opts.close(id) : conn.closeTab ? conn.closeTab(id) : conn.send('Target.closeTarget', { targetId: id })); } catch { /* already gone */ } };
  const adopt = opts.adopt || conn.adopt;
  let opened = null, adoptedTab = false, success = false, clicked = false;
  try {
    clicked = true;
    await clickAt(conn, at);
    const onSpec = (v) => v && hostMatches(v.host, (/^https?:\/\/[^/]+(\/[^?#]*)?/.exec(String(v.href)) || [])[1] || '/', spec);
    // poll: this tab lands on the engine host (the old way), or a tab the click opened shows up: the one whose openerId is this tab, else the
    // newest new tab on the picked host; both only within adoptMs of the click; never any other tab
    let land = null, cand = null, strayHost = null;
    let reclicked = false;
    for (let t = 0; t <= resultsMs && !land && !cand; t += 400) {
      const v = await evalValue(conn, EXPR_LOC);
      if (onSpec(v)) { land = v; break; }
      if (t <= adoptMs) {
        const fresh = (await pageTargets(conn)).filter((x) => !before.has(x.targetId));
        const mine = fresh.filter((x) => ownId && x.openerId === ownId);
        if (mine.length && !opened) opened = mine[mine.length - 1];
        const opn = mine.filter((x) => urlOnSpec(x.url, spec));
        const onHost = fresh.filter((x) => urlOnSpec(x.url, spec));
        cand = (opn.length ? opn : onHost).slice(-1)[0] || null;
        if (cand) break;
        if (mine.length) strayHost = mine[mine.length - 1].url;
      } else if (opened || strayHost) break;
      // the click changed nothing (this tab did not move and no tab opened): a person clicks the same result once more; never a third click
      if (t >= reclickMs && !reclicked && !opened && !strayHost) { reclicked = true; const at2 = await evalValue(conn, exprReveal(pick.i)); if (at2) await clickAt(conn, at2); }
      if (t + 400 <= resultsMs) await sleep(400);
    }
    if (!land && !cand) {
      if (opened) return { ok: false, blocked: 'the new tab is not ' + spec.host + ' (it shows ' + hostOfUrl(strayHost || opened.url) + ')', host: null, defaultSearchHost };
      return { ok: false, blocked: 'no new tab opened on ' + spec.host + ' and this tab did not load it (the page that loaded is not ' + spec.host + ')', host: null, defaultSearchHost };
    }
    if (land) { if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, blocked: spec.host + ' did not finish loading', host: land.host, defaultSearchHost }; await sleep(settleMs); success = true; return { ok: true, host: land.host, defaultSearchHost, targetId: ownId, sessionId: null, conn: null }; }
    opened = cand;
    if (typeof adopt !== 'function') return { ok: false, blocked: 'the click opened a new tab and the caller gave no way to adopt it', host: null, defaultSearchHost };
    const h = await adopt({ targetId: cand.targetId });
    adoptedTab = true;
    const nconn = h && (h.conn || (typeof h.send === 'function' ? h : null));
    if (!nconn) return { ok: false, blocked: 'the new tab could not be adopted', host: null, defaultSearchHost };
    const there = await waitValue(nconn, EXPR_LOC, onSpec, resultsMs, sleep);
    if (!there) return { ok: false, blocked: 'the new tab is not ' + spec.host, host: null, defaultSearchHost };
    if (!await waitLoaded(nconn, resultsMs, sleep, true)) return { ok: false, blocked: spec.host + ' did not finish loading', host: there.host, defaultSearchHost };
    await sleep(settleMs);
    success = true;
    return { ok: true, host: there.host, defaultSearchHost, targetId: cand.targetId, sessionId: h.sessionId ?? null, conn: nconn };
  } catch (e) {
    // a lane that fails after the click leaves no tab: this tab and the tab the click opened are closed
    for (const x of (await pageTargets(conn)).filter((y) => !before.has(y.targetId) && ownId && y.openerId === ownId)) await closeTab(x.targetId);
    if (opened) await closeTab(opened.targetId);
    await closeTab(ownId);
    throw e;
  } finally {
    if (clicked && !success && opened) await closeTab(opened.targetId);
    if (success && adoptedTab) await closeTab(ownId);
  }
}

// the conn a caller uses after reachEngine: the adopted tab's conn when the click opened a new tab, else the conn it had
export const reachedConn = (rr, conn) => (rr && rr.conn) || conn;

const adoptMs = 5000, reclickMs = 6000;
const hostOfUrl = (u) => { try { return new URL(String(u)).host || String(u); } catch { return String(u || ''); } };
const urlOnSpec = (u, spec) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) && hostMatches(x.host, x.pathname, spec); } catch { return false; } };
async function pageTargets(conn) {
  try { const r = await (typeof conn.listTargets === 'function' ? conn.listTargets() : conn.send('Target.getTargets', {})); return ((r && r.targetInfos) || []).filter((x) => x && x.type === 'page'); } catch { return []; }
}
async function ownTargetId(conn) {
  try { const r = await conn.send('Target.getTargetInfo', {}); return (r && r.targetInfo && r.targetInfo.targetId) || null; } catch { return null; }
}
