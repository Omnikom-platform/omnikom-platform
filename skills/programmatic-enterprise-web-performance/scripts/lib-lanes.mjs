// Lanes of a client research run (AUDIT-MINUTES, owner M365/M366: a run in minutes, not 773). Pure helpers, no process exit, no console.
// One rule table: which lane each of the 11 capture steps belongs to (the head's decision 5), the record a run writes (wall clock per lane, every stop,
// the first answer) and the judge that reads it against decision 7: first answer within 10 min, the request lane and the work-browser lane within 30 min,
// the lanes side by side (a record with no lanes = every capture waited in ONE queue). Also the request readers: a plain request to the public address
// a page itself calls, paced per host, every fetch with a timeout, the FIRST 429, 403 or robot page stops that host (recorded, never tried again), and a
// reader that passes on CONTENT, never on HTTP 200.
//   lanes:  request = a plain request;  work = the work browser (our own Edge, a debugging port, never a Google page);
//           desktop = desktop control through the US exit, ONE queue (one screen, one mouse), never CDP or a script on a Google page.
export const LANES = ["request", "work", "desktop"];
// step id -> its lanes, the first is where the step starts. A step with no row here is a fault (pipeline.json [lane]).
export const CAPTURE_LANES = {
  "capture-ads": ["request", "work"],            // Google ads library by request; Meta ad library in the work browser
  "ai-ask": ["work"],                            // the assistants in their real apps, asked the two locked texts only (owner M380)
  "capture-autocomplete": ["request", "work", "desktop"], // suggestions by request; the seeds left empty in the desktop queue
  "capture-bing": ["work"],                      // the request gave wrong data
  "capture-directories": ["work"],    // Zillow by request; the rest in the work browser
  "capture-google": ["desktop"],
  "capture-index": ["work", "desktop"],          // the Bing site: check in the work browser, the Google part in the desktop queue
  "capture-maps": ["desktop", "request"],        // Bing Maps by request (head 00:28); Google Maps keeps its desktop entry but waits for AUDIT-MAPS (owner M370): the proof run says "NOT MEASURED, waits AUDIT-MAPS"
  "capture-reputation": ["work"],
  "capture-social": ["request", "work"],         // the YouTube channel by request
  "capture-trends": ["desktop"],                 // 429 by request
};
// the one desktop queue, in the order the head ruled
export const DESKTOP_QUEUE = ["capture-trends"];   // owner M373 then M380: Google Trends only through the proven US exit; no assistant is asked a search phrase
// the 40 Google results searches and the Google site: check wait for the program reader of the job RESULTS-READER: NOT MEASURED here
export const WAITS_RESULTS_READER = ["capture-google", "capture-index"];
export const ID_ALIASES = { "capture-ai": "ai-ask" };   // the id the 2026-11-14 record used
// the ONE client name of every request of the request lane (head 2026-12-01 00:50: curl's or Node's default name gets 204 with 0 bytes, this name gets content). Set here only.
export const CLIENT_NAME = "site-audit/1.0";
export const FIRST_ANSWER_MIN = 10, LANE_MIN = 30;
export const laneOf = (id) => (CAPTURE_LANES[ID_ALIASES[id] || id] || [null])[0];

// ---------------------------------------------------------------- the record
const ms = (t) => Date.parse(t);
const mins = (a, b) => Math.round(((ms(b) - ms(a)) / 60000) * 10) / 10;
// record: { runStartedAt, firstAnswerAt?, lanes?: { <lane>: { startedAt, endedAt, state?, steps } }, stops?: [], steps?: [{ id, startedAt, endedAt }] (the old record) }
// -> { ok, problems: [text], firstAnswerMin, laneMin: { lane: minutes } }
export function judgeRecord(record) {
  const problems = [], r = record || {}, start = r.runStartedAt;
  const laneMin = {};
  if (!start || Number.isNaN(ms(start))) return { ok: false, problems: ["the record has no runStartedAt"], firstAnswerMin: null, laneMin };
  // first answer (decision 6/7): written before the lanes end, within 10 min. The old record has no such field: the site snapshot's end is the first thing it wrote.
  // a step that ended on its time bound is NOT done (send-back 2): the first answer is then NOT MET, never a time
  const bounded = (r.steps || []).filter((s) => s.endedOnBound).map((s) => s.id);
  const fa = bounded.length ? null : r.firstAnswerAt || (r.steps || []).find((s) => s.id === "snapshot")?.endedAt;
  const firstAnswerMin = fa ? mins(start, fa) : null;
  if (bounded.length) problems.push("first answer NOT MET: " + bounded.join(", ") + " ended on its time bound, not done");
  else if (firstAnswerMin === null) problems.push("no first answer: the record has no firstAnswerAt");
  else if (firstAnswerMin > FIRST_ANSWER_MIN) problems.push("first answer after " + firstAnswerMin + " min, limit " + FIRST_ANSWER_MIN + " min");
  if (!r.lanes) problems.push("no lanes in the record: every capture waited in one queue");
  // wall clock per lane: from the lane block, else from the old record's steps (a waiting step is waiting from the start of the run until it ended)
  const walls = {};
  if (r.lanes) for (const [lane, v] of Object.entries(r.lanes)) { if (v?.startedAt && v?.endedAt) walls[lane] = mins(v.startedAt, v.endedAt); }
  else for (const s of r.steps || []) { const l = laneOf(s.id); if (l && s.endedAt) walls[l] = Math.max(walls[l] || 0, mins(start, s.endedAt)); }
  for (const lane of LANES) if (walls[lane] !== undefined) laneMin[lane] = walls[lane];
  for (const lane of ["request", "work"]) if (laneMin[lane] > LANE_MIN) problems.push("the " + lane + " lane took " + laneMin[lane] + " min, limit " + LANE_MIN + " min");
  if (r.lanes) {
    const on = Object.entries(r.lanes).filter(([, v]) => v?.startedAt && v?.endedAt);
    const overlap = on.length < 2 || on.some(([, a], i) => on.some(([, b], k) => k !== i && ms(a.startedAt) < ms(b.endedAt) && ms(b.startedAt) < ms(a.endedAt)));
    if (!overlap) problems.push("the lanes ran one after another, not side by side");
    for (const [lane, v] of Object.entries(r.lanes)) if (v?.endedOnBound) problems.push("the " + lane + " lane ended on its time bound, not done");
    if (!r.lanes.desktop) problems.push("the desktop queue has no entry (write its state and its wall clock, or BLOCKED with what unblocks it)");
    if (!Array.isArray(r.stops)) problems.push("the record has no stops list (write [] when no host stopped)");
  }
  return { ok: problems.length === 0, problems, firstAnswerMin, laneMin };
}

// ---------------------------------------------------------------- content checks: a reader passes on what the page says, never on HTTP 200
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } };
export const ROBOT_PAGE = /unusual traffic|captcha|are you a robot|verify you are human|confirm you are human|access denied|automated queries/i;
// site:<site> results: every result address must sit on that site. "blocked" = the page answered with other sites' results (Bing gave 10 github.com results for site:amritre.com); "none" = a page with no result at all.
export function siteResultsVerdict(site, urls) {
  const want = String(site).toLowerCase().replace(/^www\./, ""), hosts = (urls || []).map(hostOf).filter(Boolean);
  if (!hosts.length) return { verdict: "none", reason: "no result address on the page" };
  const off = hosts.filter((h) => h !== want && !h.endsWith("." + want));
  if (off.length) return { verdict: "blocked", reason: off.length + " of " + hosts.length + " results are not on " + want + " (first: " + off[0] + "): the page answered another question" };
  return { verdict: "ok", reason: hosts.length + " results, all on " + want };
}
// a results page must hold the query's own words (at least half of those longer than 2 letters)
export function queryWordsVerdict(query, text) {
  const words = [...new Set(String(query).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))], t = String(text).toLowerCase();
  if (ROBOT_PAGE.test(t.slice(0, 20000))) return { verdict: "blocked", reason: "a robot page" };
  const hit = words.filter((w) => t.includes(w));
  return hit.length * 2 >= words.length && words.length ? { verdict: "ok", reason: hit.length + " of " + words.length + " words" } : { verdict: "blocked", reason: "the page holds " + hit.length + " of the query's " + words.length + " words" };
}
// suggestions: the answer must echo the typed seed and every suggestion shares a word with it
export function suggestVerdict(seed, echoed, list) {
  if (String(echoed ?? seed).toLowerCase().trim() !== String(seed).toLowerCase().trim()) return { verdict: "blocked", reason: "the answer is for another query: " + echoed };
  const words = String(seed).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const bad = (list || []).filter((s) => !words.some((w) => String(s).toLowerCase().includes(w)));
  return bad.length ? { verdict: "blocked", reason: bad.length + " suggestions share no word with the seed" } : { verdict: (list || []).length ? "ok" : "none", reason: (list || []).length + " suggestions" };
}

// ---------------------------------------------------------------- a host in the request lane
// makeHost({ host, pauseMs, fetchFn, now, sleep }) -> { get(url, init), stopped, stops }. One request at a time, a fixed pause per host, every fetch with
// signal: AbortSignal.timeout; the first 429, 403, 999 or robot page stops the host: it is written to stops and every later call returns { stopped: true } without a request.
// ONE GOOGLE BUDGET PER ADDRESS (head 2026-12-01 00:20): every Google host an address talks to shares one guard. At most max requests to www.google.com a run
// (the seeds past that go to the desktop queue, not a wall), those 4 s +/-30% apart; the FIRST wall on any Google host stops every Google host on the address for
// 24 h, no retry; the wall is kept in guard.wall (and in guard.file when given, so a later run on the same address starts stopped).
export const GOOGLE_HOST = /(^|\.)(google\.com|googleapis\.com|youtube\.com|gstatic\.com|ggpht\.com)$/i;
export const GOOGLE_WALL_MS = 24 * 3600 * 1000, GOOGLE_MAX = 20, GOOGLE_HOUR_MAX = 120, GOOGLE_GAP_MS = 4000;
// head 2026-12-01 00:47: every Google host is paced 4 s +/-30% (one shared gate per address) and ONE hourly counter (120 requests and searches) covers every Google host and the desktop queue (guard.note).
const pathDir = (p) => String(p).replace(/[\\/][^\\/]*$/, "");
export function makeGoogleGuard({ max = GOOGLE_MAX, file = null, now = () => Date.now(), fs: fsm = null, hourFile = null, hourMax = GOOGLE_HOUR_MAX, gapMs = GOOGLE_GAP_MS } = {}) {
  const g = { gapMs, max, count: 0, wall: null, file, hourMax, stamps: [], last: 0, gate: Promise.resolve() };
  if (hourFile && fsm) { try { const s = JSON.parse(fsm.readFileSync(hourFile, "utf8")); if (Array.isArray(s)) g.stamps = s.filter((x) => Number.isFinite(x?.t)); } catch {} }
  const keep = () => { const cut = now() - 3600e3; g.stamps = g.stamps.filter((x) => x.t > cut); };
  const save = () => { if (hourFile && fsm) { try { fsm.mkdirSync(pathDir(hourFile), { recursive: true }); fsm.writeFileSync(hourFile, JSON.stringify(g.stamps) + "\n"); } catch {} } };
  g.note = (n = 1, host = "desktop", tag = null) => { keep(); for (let i = 0; i < n; i++) g.stamps.push({ t: now(), host, ...(tag ? { tag } : {}) }); save(); };
  g.counter = () => { keep(); const byHost = {}; for (const s of g.stamps) byHost[s.host] = (byHost[s.host] || 0) + 1; return { perRun: g.count, wwwGoogleMax: g.max, lastHour: g.stamps.length, hourMax: g.hourMax, byHost }; };
  if (file && fsm) { try { const w = JSON.parse(fsm.readFileSync(file, "utf8")); if (w?.until && Date.parse(w.until) > now()) g.wall = w; } catch {} }
  g.hit = (stop) => { if (g.wall) return; g.wall = { ...stop, until: new Date(now() + GOOGLE_WALL_MS).toISOString() }; if (file && fsm) { try { fsm.writeFileSync(file, JSON.stringify(g.wall, null, 1) + "\n"); } catch {} } };
  return g;
}
export function makeHost({ host, pauseMs = 1500, timeoutMs = 20000, fetchFn = globalThis.fetch, sleep = (n) => new Promise((r) => setTimeout(r, n)), stops = [], now = () => new Date().toISOString(), guard = null, rand = Math.random } = {}) {
  let last = 0, stop = null, chain = Promise.resolve();
  const google = GOOGLE_HOST.test(host), metered = google && host === "www.google.com";
  if (google && !guard) throw new Error("a Google host needs the address's Google guard (makeGoogleGuard): one budget and one wall per address");
  const get = (url, init = {}) => (chain = chain.then(async () => {
    if (stop) return { stopped: true, status: stop.status, stop };
    if (google && guard.wall) { stop = { host, status: guard.wall.status, at: now(), url: String(url).slice(0, 160), reason: "stopped: " + guard.wall.host + " walled this address (" + guard.wall.reason + ") until " + guard.wall.until, viaGuard: true }; return { stopped: true, status: stop.status, stop }; }
    if (metered && guard.count >= guard.max) return { stopped: true, budget: true, status: 0, stop: { host, reason: "budget of " + guard.max + " requests to " + host + " is used; the rest goes to the desktop queue" } };
    if (google) {
      // one gate per address: every Google host waits 4 s +/-30% after the last Google request of any host, then is counted
      let hourly = false;
      await (guard.gate = guard.gate.then(async () => {
        if (guard.counter().lastHour >= guard.hourMax) { hourly = true; return; }
        const wait = guard.last + Math.max(pauseMs, guard.gapMs) * (0.7 + 0.6 * rand()) - Date.now(); if (wait > 0) await sleep(wait);
        guard.last = Date.now(); guard.note(1, host);
      }));
      if (hourly) return { stopped: true, budget: true, hourly: true, status: 0, stop: { host, reason: "the hourly limit of " + guard.hourMax + " Google requests and searches is used; the rest waits" } };
    } else { const wait = last + pauseMs - Date.now(); if (wait > 0) await sleep(wait); }
    if (metered) guard.count++;
    last = Date.now();
    let res, text = "";
    try { res = await fetchFn(url, { ...init, headers: { ...Object.fromEntries(Object.entries(init.headers || {}).filter(([k]) => k.toLowerCase() !== "user-agent")), "user-agent": CLIENT_NAME }, signal: AbortSignal.timeout(timeoutMs) }); text = await res.text(); }
    catch (e) { return { ok: false, status: 0, text: "", error: String(e.message || e).slice(0, 120) }; }
    if ([429, 403, 999].includes(res.status) || (google && res.status >= 300 && res.status < 400 && /\/sorry\//i.test(text.slice(0, 5000))) || (res.status === 200 && ROBOT_PAGE.test(text.slice(0, 5000)) && !/^\s*[\[{)]/.test(text))) {
      stop = { host, status: res.status, at: now(), url: String(url).slice(0, 160), reason: res.status === 200 ? "a robot page" : res.status < 400 ? "a redirect to the robot page (HTTP " + res.status + ")" : "HTTP " + res.status };
      stops.push(stop); if (google) guard.hit(stop); return { stopped: true, status: res.status, stop };
    }
    return { ok: res.ok, status: res.status, text };
  }));
  return { get, get stopped() { return stop; }, stops };
}
