// lib-google-crawl.mjs -- the Rich Results Test of Google (search.google.com/test/rich-results) read like a person, for the audit step google-crawl (GOOGLE-CRAWL-CHECK, 2026-12-14).
// The page sends the real Googlebot smartphone from Google's own addresses and shows the crawl line ("Crawled successfully on <time>"), the rendered HTML, a screenshot and the rich
// results found. It has NO public API (the URL Testing Tools API was retired in December 2023), so the step drives the page itself: the address is typed into the page's own box one
// key per character, the box is read back and must hold the address, and only then Enter is pressed (owner 2026-12-12 02:23: Google is read like a person; lib-google-typed.mjs holds the keys).
// Pure of any browser library: page is { send(method, params), eval(expression) } and every wait goes through the injected sleep, so the tests are exact.
// The page's data is NOT read from its panels: it gets everything from its own batchexecute answers (head, 2026-12-14 from a live run), which CDP Network captures (networkCapture). A body is lines; a line that
// starts with "[" is a JSON array of ["wrb.fr", rpcId, jsonString, ...]. Mapping seen live 2026-12-14: ueowNe = [renderedHtml]; C4lTm = [ok, console [[level, text, source, line, ...]], ?, [rawHeaders, status,
// statusText], ok, contentType]; OFNzWe = [[[resourceUrl, robotsUrl, kind, code], ...], 0, true]; zUbeBb = detected items (type groups; field pairs [name, value]; issues [code, null, [fieldName]]);
// YDPhmb = [id, screenshotPngBase64]; HZPzjb = crawl info (index 1 = the crawl time in ms). The UI text stays the human summary (the crawl line and the item count).
// UNPROVEN live: the wording of a crawl FAILURE and of the quota page, and the meaning of the numbers kind/code/issue code (kept as numbers). Where the answers carry no HTML the step says CRAWLED-HTML-NOT-SAVED
// and never claims the real page.
import { typeKey, pressEnter, keyDelay, enterPause } from "./lib-google-typed.mjs";

export const RRT_URL = "https://search.google.com/test/rich-results";
const BOX_SEL = "input[type=url], input[type=text], input";
export const EXPR_BOX = "(function(){var e=document.querySelector(" + JSON.stringify(BOX_SEL) + ");if(!e)return null;var r=e.getBoundingClientRect();if(!(r.width>0&&r.height>0))return null;return {x:r.x+r.width/2,y:r.y+r.height/2};})()";
export const EXPR_HELD = "(function(){var a=document.activeElement;if(a&&a.tagName==='INPUT')return a.value;var e=document.querySelector(" + JSON.stringify(BOX_SEL) + ");return e?e.value:null;})()";
export const EXPR_TEXT = "document.body?document.body.innerText:''";

const CHALLENGE_RE = /just a moment|checking your browser|verify you are (a )?human|attention required|enable javascript and cookies to continue/i;
const QUOTA_RE = /quota|too many requests|unusual traffic|try again later|rate limit/i;
const FAILED_RE = /crawl failed|failed to crawl|could not be crawled|couldn.t (be )?(access|crawl|fetch)|googlebot could not|page fetch:?\s*failed|test failed/i;

export const slugOf = (url) => {
  let u; try { u = new URL(url); } catch { return String(url).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "page"; }
  return (u.hostname + u.pathname + u.search).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "page";
};

// the crawl line of the page: state crawled | failed | unknown, the line as shown, the time as shown
export function parseCrawl(raw) {
  const text = String(raw || "");
  const line = (text.split(/\r?\n/).find((l) => /crawled successfully|crawl failed|failed to crawl|could not be crawled/i.test(l)) || "").trim();
  const crawlTime = (line.match(/\bon ([A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}:\d{2}\s?[AP]M)/) || [])[1] || null;
  if (/crawled successfully/i.test(text)) return { state: "crawled", line, crawlTime };
  if (FAILED_RE.test(text)) return { state: "failed", line, crawlTime };
  return { state: "unknown", line, crawlTime };
}

// the rich results the page found: none | valid | invalid | unknown
export function parseItems(raw) {
  const text = String(raw || "");
  const v = text.match(/(\d+) valid items?/i), bad = text.match(/(\d+) invalid items?/i);
  const line = (text.split(/\r?\n/).find((l) => /items? detected|no items detected/i.test(l)) || "").trim();
  if (bad) return { kind: "invalid", valid: v ? Number(v[1]) : 0, invalid: Number(bad[1]), line };
  if (v) return { kind: "valid", valid: Number(v[1]), invalid: 0, line };
  if (/no items detected|no rich results detected/i.test(text)) return { kind: "none", valid: 0, invalid: 0, line };
  return { kind: "unknown", valid: 0, invalid: 0, line };
}

// the saved HTML: challenge (a bot-check page), real, or empty (nothing saved). A challenge-platform script among a full body is not a challenge.
export function classifyHtml(html) {
  const h = String(html || "");
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  const text = h.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (CHALLENGE_RE.test(title) || CHALLENGE_RE.test(text.slice(0, 400)) || (/challenge-platform/i.test(h) && text.length < 200)) return "challenge";
  if (text.length < 20) return "empty";
  return "real";
}

// a page that is a wall and not a result: challenge (a robot check) | quota (the test's own limit) | null
export function classifyWall(raw) {
  const text = String(raw || "").slice(0, 1500);
  if (/crawled successfully|crawl failed/i.test(text)) return null;
  if (CHALLENGE_RE.test(text)) return "challenge";
  if (QUOTA_RE.test(text)) return "quota";
  return null;
}

// what the saved page text and HTML say. googlebotGetsRealPage is true ONLY when the crawl succeeded and the saved HTML is a real page; false when it is a challenge page; null otherwise.
export function judge({ text, html }) {
  const crawl = parseCrawl(text), items = parseItems(text);
  const page = classifyHtml(html);
  let verdict, real = null;
  if (crawl.state === "failed") verdict = "CRAWL-FAILED";
  else if (crawl.state === "unknown") verdict = "NOT-READ";
  else if (page === "challenge") { verdict = "BLOCKED-BY-CHALLENGE"; real = false; }
  else if (page === "real") { verdict = "GOOGLEBOT-GETS-REAL-PAGE"; real = true; }
  else verdict = "CRAWLED-HTML-NOT-SAVED";
  return { crawl, items, htmlClass: page, verdict, googlebotGetsRealPage: real };
}

// the answers in one body of a batchexecute response: [{ rpc, data }]. Lines that are not a JSON array, entries that are not "wrb.fr" and answers whose data is not JSON are skipped.
export function parseBatch(body) {
  const out = [];
  for (const raw of String(body == null ? "" : body).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith("[")) continue;
    let arr; try { arr = JSON.parse(line); } catch { continue; }
    if (!Array.isArray(arr)) continue;
    for (const e of arr) {
      if (!Array.isArray(e) || e[0] !== "wrb.fr" || typeof e[1] !== "string" || typeof e[2] !== "string") continue;
      try { out.push({ rpc: e[1], data: JSON.parse(e[2]) }); } catch { /* an answer that is not JSON */ }
    }
  }
  return out;
}

// The six answers of the page's own batchexecute traffic that this step reads, by name. Every read goes through this table (live mapping, RRT result IBVveXZufryAi4bxq52VaQ, 2026-12-14).
export const RPC_IDS = Object.freeze({ html: "ueowNe", screenshot: "YDPhmb", console: "C4lTm", resources: "OFNzWe", items: "zUbeBb", crawl: "HZPzjb" });

// The code tables hold only values seen live, each with its source. Any other value reads UNKNOWN <code>.
const LIVE_SRC = "RRT result IBVveXZufryAi4bxq52VaQ, 2026-12-14";
export const ISSUE_CODES = Object.freeze({
  8: { meaning: "missing field priceRange (optional)", source: LIVE_SRC },
  9: { meaning: "missing field image (optional)", source: LIVE_SRC },
});
export const RESOURCE_CODES = Object.freeze({
  2: { meaning: "loaded", source: LIVE_SRC + ": all 10 resources had code 2 and the page said \"All resources were loaded\"" },
});
export const unknownOf = (code) => "UNKNOWN " + code;
const meaningOf = (table, code) => (Object.prototype.hasOwnProperty.call(table, code) ? table[code].meaning : unknownOf(code));

// An expected answer is missing, or its shape is not the one seen live: the page changed, and nothing may be read as "no issues".
export class RrtRpcChanged extends Error {
  constructor(rpc, why) { super("RRT-RPC-CHANGED " + rpc); this.name = "RrtRpcChanged"; this.rpc = rpc; this.why = why; }
}
const isA = Array.isArray;
const SHAPES = {
  html: (d) => isA(d) && typeof d[0] === "string",
  screenshot: (d) => isA(d) && typeof d[1] === "string" && d[1].length > 0,
  console: (d) => isA(d) && isA(d[1]) && isA(d[3]) && typeof d[3][0] === "string" && typeof d[3][1] === "number" && typeof d[5] === "string",
  resources: (d) => isA(d) && isA(d[0]) && d[0].every((r) => isA(r) && typeof r[0] === "string" && (typeof r[1] === "string" || r[1] === null) && typeof r[2] === "number" && typeof r[3] === "number"),
  items: (d) => isA(d) && isA(d[1]) && d[1].every((t) => isA(t) && typeof t[0] === "number" && isA(t[1])),
  crawl: (d) => isA(d) && typeof d[1] === "number",
};

const arr = (v) => (Array.isArray(v) ? v : []);

// the structured data of zUbeBb: [{ typeCode, groups: [{ name, fields: [{ depth, name, value|null }], issues: [{ code, field }] }] }]
function parseStructured(z) {
  return arr(arr(z)[1]).filter(Array.isArray).map((t) => ({
    typeCode: t[0],
    groups: arr(t[1]).filter(Array.isArray).map((g) => {
      const fields = [], issues = [];
      for (const e of arr(g[1])) {
        if (!Array.isArray(e)) continue;
        if (Array.isArray(e[0]) && Array.isArray(e[0][6])) issues.push({ code: e[0][6][0], field: arr(e[0][6][2])[0] === undefined ? null : arr(e[0][6][2])[0], meaning: meaningOf(ISSUE_CODES, e[0][6][0]) });
        else if (Array.isArray(e[1]) && Array.isArray(e[1][0]) && typeof e[1][0][0] === "string") fields.push({ depth: Number(e[2]) || 0, name: e[1][0][0], value: e[1][0].length > 1 ? e[1][0][1] : null });
      }
      return { name: g[0], fields, issues };
    }),
  }));
}

// the codes of an answer that no table knows, each once, as printable lines
export function unknownCodes(rrt) {
  const out = [], add = (s) => { if (!out.includes(s)) out.push(s); };
  for (const t of arr(rrt && rrt.items)) for (const g of arr(t.groups)) for (const i of arr(g.issues)) if (String(i.meaning).startsWith("UNKNOWN")) add(i.meaning + " (issue code" + (i.field ? ", field " + i.field : "") + ")");
  for (const r of arr(rrt && rrt.resources)) if (String(r.meaning).startsWith("UNKNOWN")) add(r.meaning + " (resource code)");
  return out;
}

// everything the page's own answers hold, from the bodies the network capture handed over (a later answer of the same kind replaces an earlier one)
// strict (the live read): once any answer has come, an expected one that is missing or of another shape throws RrtRpcChanged; the items answer may be left out when the page found none (itemsExpected false).
export function extractRrt(bodies, { strict = false, itemsExpected = true } = {}) {
  const by = new Map();
  for (const b of arr(bodies)) for (const a of parseBatch(b)) by.set(a.rpc, a.data);
  if (strict && by.size > 0) {
    for (const [key, id] of Object.entries(RPC_IDS)) {
      if (key === "items" && !itemsExpected && !by.has(id)) continue;
      if (!by.has(id)) throw new RrtRpcChanged(id, "missing");
      if (!SHAPES[key](by.get(id))) throw new RrtRpcChanged(id, "shape");
    }
  }
  const html = by.get(RPC_IDS.html), c4 = by.get(RPC_IDS.console), res = by.get(RPC_IDS.resources), shot = by.get(RPC_IDS.screenshot), info = by.get(RPC_IDS.crawl);
  const hdr = arr(arr(c4)[3]);
  const ms = arr(info)[1];
  return {
    html: typeof arr(html)[0] === "string" ? html[0] : "",
    http: c4 ? { status: typeof hdr[1] === "number" ? hdr[1] : null, statusText: typeof hdr[2] === "string" ? hdr[2] : null, contentType: typeof c4[5] === "string" ? c4[5] : null, headers: typeof hdr[0] === "string" ? hdr[0] : "" } : null,
    console: arr(arr(c4)[1]).filter(Array.isArray).map((m) => ({ level: m[0], text: m[1], source: m[2] || "", line: m[3] || 0 })),
    resources: arr(arr(res)[0]).filter(Array.isArray).map((r) => ({ url: r[0], robotsUrl: r[1], kind: r[2], code: r[3], meaning: meaningOf(RESOURCE_CODES, r[3]) })),
    items: parseStructured(by.get(RPC_IDS.items)),
    screenshot: typeof arr(shot)[1] === "string" && shot[1] ? shot[1] : null,
    crawledAtIso: typeof ms === "number" ? new Date(ms).toISOString() : null,
    testedUrl: typeof arr(arr(info)[15])[0] === "string" ? info[15][0] : null,
  };
}

// CDP Network for ONE tab: the bodies of the batchexecute responses (responseReceived, then loadingFinished, then getResponseBody). sid() gives the tab's session now (a restarted tab has a new one).
export function networkCapture(cdp, sid) {
  const ids = new Set(), got = [], pending = new Set();
  const handler = (m) => {
    if (!m || m.sessionId !== sid()) return;
    const p = m.params || {};
    if (m.method === "Network.responseReceived") { const r = p.response; if (r && /batchexecute/.test(String(r.url || ""))) ids.add(p.requestId); }
    else if (m.method === "Network.loadingFinished" && ids.has(p.requestId)) {
      ids.delete(p.requestId);
      const job = Promise.resolve(cdp.send("Network.getResponseBody", { requestId: p.requestId }, sid(), 20000))
        .then((r) => { if (r && typeof r.body === "string") got.push(r.base64Encoded ? Buffer.from(r.body, "base64").toString("utf8") : r.body); })
        .catch(() => {})
        .finally(() => pending.delete(job));
      pending.add(job);
    }
  };
  return {
    start: async () => { got.length = 0; ids.clear(); cdp.listeners.delete(handler); cdp.listeners.add(handler); await cdp.send("Network.enable", { maxTotalBufferSize: 50000000, maxResourceBufferSize: 20000000 }, sid(), 10000); },
    take: async () => { await Promise.all([...pending]); return got.splice(0); },
    stop: () => { cdp.listeners.delete(handler); },
  };
}

const click = async (page, p) => {
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
};

// One test of one address in the tab that shows the Rich Results Test home. page.network.start() / take() give the page's own answers (networkCapture). Returns { held, matched, text, html, shot (Googlebot's PNG as base64 or null),
// rrt (extractRrt of the answers), wall (null | "challenge" | "quota"), noBox?, noResult? }.
export async function readRrt(page, url, { rand = Math.random, sleep, settleMs = 7000, pollMs = 5000, maxPolls = 36 } = {}) {
  await sleep(settleMs);
  const box = await page.eval(EXPR_BOX);
  if (!box || typeof box.x !== "number") { const text = String(await page.eval(EXPR_TEXT) || ""); return { noBox: true, held: null, matched: false, text, html: "", shot: null, wall: classifyWall(text) }; }
  await click(page, box);
  await sleep(300 + rand() * 400);
  for (const ch of url) { await typeKey(page, ch); await sleep(keyDelay(rand)); }
  await sleep(enterPause(rand));
  const held = await page.eval(EXPR_HELD);
  const matched = held != null && String(held).trim() === url;
  if (!matched) return { held, matched, text: await page.eval(EXPR_TEXT), html: "", shot: null, wall: null };
  await page.network.start();
  await pressEnter(page);
  let text = "", done = false;
  for (let k = 0; k < maxPolls; k++) {
    await sleep(pollMs);
    text = String(await page.eval(EXPR_TEXT) || "");
    if (parseCrawl(text).state !== "unknown") { done = true; break; }
    const wall = classifyWall(text);
    if (wall) return { held, matched, text, html: "", shot: null, wall };
  }
  if (!done) return { held, matched, text, html: "", shot: null, wall: null, noResult: true };
  await sleep(3000);
  text = String(await page.eval(EXPR_TEXT) || text);
  // the answers: the crawl line is up, the HTML and the screenshot come in their own bodies, the screenshot last; ask again a few times (2 s apart) until both are there
  const bodies = []; let rrt = extractRrt(bodies);
  for (let k = 0; k < (parseCrawl(text).state === "crawled" ? 6 : 1); k++) {
    bodies.push(...(await page.network.take()));
    rrt = extractRrt(bodies);
    if (rrt.html && rrt.screenshot) break;
    await sleep(2000);
  }
  // the live read is strict: an expected answer missing or of a new shape stops the step (RRT-RPC-CHANGED <id>)
  if (parseCrawl(text).state === "crawled") rrt = extractRrt(bodies, { strict: true, itemsExpected: parseItems(text).kind !== "none" });
  return { held, matched, text, html: rrt.html, shot: rrt.screenshot, rrt, wall: null };
}
