// US vantage (Sacramento) for human-pace Google and Bing captures. Work order 43.
// Why: this machine is in Egypt, so Google's web results and footer read Egypt. This script keeps ONE dedicated Edge profile
// ("omnikom-us-vantage", never the owner's own profile), tells the browser it is in Sacramento (CDP geolocation override plus
// the geolocation permission for google.com and bing.com), and proves it before any capture. One page at a time at human pace.
// A robot check is recovered by ticking its checkbox up front (lib-wall-clear.mjs); a 429/403 or lingering wall is hard-refreshed and, if that fails, the tab is restarted
// (owner 2026-12-02). Nothing ever writes a 24 h stop; the only wait is the 45 s pace gap between pages.
//
//   node vantage.mjs <start|status|stop|capture> [--json] [--pewp DIR] [--egress codespace] [--out FILE]
//   start [--egress codespace]   launch the profile, set the location, then verify (same checks as status)
//   status                       VERIFY: profile, geolocation read back, (tunnel and its exit region), Google home footer
//   stop                         close the browser (and the codespace if one runs); idempotent; prove both
//   capture <url> --out FILE     ONE page: refuses only inside the 45 s pace gap (no stop files; a wall or 429 is recovered, never stopped)
// Exit codes: 0 ok, 2 usage, 3 BLOCKED (start --egress codespace, capture), 4 SKIPPED (status and start not verified: no allowed US egress).
// State lives in ~/.claude/state/omnikom-us-vantage (VANTAGE_HOME overrides, tests do): state.json, blocked-until.json, the profile.
import { loadTemplates } from "./lib-phrase-sheet.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { spawnBrowser } from "./lib-browser-profile.mjs";
import { KeepError } from "./lib-keep.mjs";
import { randomUUID } from "node:crypto";
import { recoverWall } from "./lib-wall-io.mjs";
import { googleTyped } from "./lib-google-typed.mjs";
import { reachEngine, reachedConn, typeQuery, START_PAGE, ENGINES } from "./lib-reach-engine.mjs";   // every engine is reached by its name from the start page (CLAUDE.md rule 4)
import { signalsFromEnv } from "./lib-signals.mjs";   // Google is read like a person: the query is typed (CLAUDE.md rule 4, owner 2026-12-12)
import { isMain, chromeExe } from "./lib-main.mjs";   // CHROME-SWAP: Google Chrome, never Edge
import { fileURLToPath } from "node:url";
import { knownPlaces } from "./research-lib.mjs";

export const GEO = { lat: 38.5816, lon: -121.4944, accuracy: 100, label: "Sacramento, California" };
// the two hosts whose geolocation permission is granted (a permission target, never a page that is loaded)
const PERMISSION_HOSTS = ["google.com", "bing.com"];
export const ORIGINS = PERMISSION_HOSTS.map((h) => `https://www.${h}`);
export const PROFILE_NAME = "omnikom-us-vantage";
export const GAP_MS = 45_000; // Google, Bing
export const AI_GAP_MS = 60_000; // every other host: per host
export const SETTLE_QUIET_MS = 5000, SETTLE_CAP_MS = 90_000;
export const isAi = (engine) => ["chatgpt", "copilot"].includes(engine);
export const isSearch = (engine) => engine === "google" || engine === "bing";
export const gapFor = (engine) => (isSearch(engine) ? GAP_MS : AI_GAP_MS);
// an address on a search or AI engine is never loaded (CLAUDE.md rule 4): openTab refuses it, the tab is opened on START_PAGE and the engine is reached by name
const ENGINE_HOST = /(^|\.)(google\.[a-z.]+|bing\.com|chatgpt\.com|openai\.com|gemini\.google\.com|perplexity\.ai|copilot\.microsoft\.com|yelp\.com|bbb\.org|trustpilot\.com)$/i;
export const isEngineAddress = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) && (ENGINE_HOST.test(u.hostname) || (/(^|\.)facebook\.com$/i.test(u.hostname) && /^\/ads\/library/.test(u.pathname))); } catch { return false; } };
export const IP_LOOKUP = "https://ipinfo.io/json";
const CHROME = (() => { try { return chromeExe(); } catch { return null; } })();   // read once, at import
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Blocked extends Error {
  constructor(what, unblocks) { super(what); this.what = what; this.unblocks = unblocks; }
}

// ---------- paths and state ----------
export const homeDir = () => process.env.VANTAGE_HOME || path.join(os.homedir(), ".claude", "state", "omnikom-us-vantage");
export const profileDir = (home = homeDir()) => path.join(home, PROFILE_NAME);
const statePath = (home = homeDir()) => path.join(home, "state.json");
export const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + "\n"); };
export const readState = (home) => readJson(statePath(home)) || {};
export const writeState = (s, home) => writeJson(statePath(home), s);

/** The profile must be our own folder: named omnikom-us-vantage and not inside any browser's own "User Data" tree. */
export function assertOwnProfile(dir) {
  const p = path.resolve(dir).replace(/\\/g, "/").toLowerCase();
  if (path.basename(p) !== PROFILE_NAME) throw new Error(`profile folder must be named ${PROFILE_NAME}: ${dir}`);
  if (/\/user data(\/|$)/.test(p) || /\/(microsoft\/edge|google\/chrome)\b/.test(p)) throw new Error(`refusing a browser's own profile tree: ${dir}`);
  return path.resolve(dir);
}

// ---------- pace (no stop files: a wall or 429 is recovered, never stopped — owner 2026-12-02) ----------
/** Milliseconds still to wait before another page from this engine ("google" | "bing"), 0 when free. */
export function gapRemaining(state, engine, now = Date.now()) {
  const last = Number((state.last || {})[engine]) || 0;
  return Math.max(0, last + gapFor(engine) - now);
}
// The only hosts capture will load: the two search engines, the three AI engines, and the public review/social sites WO40 C reads signed out.
const HOSTS = [
  ["google", /(^|\.)google\.[a-z.]+$/i], ["bing", /(^|\.)bing\.com$/i], ["chatgpt", /(^|\.)chatgpt\.com$/i], ["perplexity", /(^|\.)perplexity\.ai$/i],
  ["copilot", /^copilot\.microsoft\.com$/i], ["linkedin", /(^|\.)linkedin\.com$/i], ["facebook", /(^|\.)(facebook|fb)\.com$/i], ["reddit", /(^|\.)reddit\.com$/i],
  ["bbb", /(^|\.)bbb\.org$/i], ["trustpilot", /(^|\.)trustpilot\.com$/i],
];
export const engineOf = (url) => { try { const h = new URL(url).hostname; return (HOSTS.find(([, re]) => re.test(h)) || [null])[0]; } catch { return null; } };

/**
 * Wait until a page's text has stopped changing: `readText()` is polled every pollMs; the text counts as settled once it has been
 * unchanged for quietMs AND `ready(text)` holds (an answer that has not started streaming is not settled), or capMs ends the wait.
 * now and sleep are injectable so a test can drive a fake page on a fake clock.
 */
export async function settle(readText, { quietMs = SETTLE_QUIET_MS, capMs = SETTLE_CAP_MS, pollMs = 1000, ready = () => true, now = Date.now, sleep: nap = sleep } = {}) {
  const start = now();
  let text = await readText(); let changedAt = now();
  for (;;) {
    const t = now();
    if (t - changedAt >= quietMs && ready(text)) return { text, settled: true, capped: false, waitedMs: t - start };
    if (t - start >= capMs) return { text, settled: false, capped: true, waitedMs: t - start };
    await nap(pollMs);
    const next = await readText();
    if (next !== text) { text = next; changedAt = now(); }
  }
}

// A wall on an AI engine page. Page-wide wording is read only when no answer showed (an answer may talk about CAPTCHAs or sign-in).
const WALL_HARD = /captcha|verify you are (a )?human|just a moment|checking your browser|unusual (traffic|activity)|are you a robot|attention required|access denied/i;
const WALL_SIGNIN = /(log in|sign in|sign up) to (continue|chat|see|get|use)|please (log|sign) in|you must (log|sign) in|create (a free )?account to continue|sign in or create an account|log in or sign up to continue/i;
export function aiWallReason(url, text, answerLen = 0) {
  let pathname = ""; try { pathname = new URL(url).pathname; } catch { /* unreadable */ }
  if (/\/sorry\//i.test(url)) return "robot check";
  if (/^\/(auth|login|signin|sign-in)(\/|$)/i.test(pathname)) return "redirected to a sign-in page";
  if (answerLen >= 40) return null;
  if (WALL_HARD.test(text)) return "bot wall or CAPTCHA";
  if (WALL_SIGNIN.test(text)) return "sign-in wall";
  return null;
}
// In-page read of an AI engine's answer and its cited links. The selectors are UNPROVEN until a live read: an empty answer is BLOCKED, never a guess.
export const READ_AI = (engine) => `(() => {
  const sels = ${JSON.stringify({ chatgpt: ['[data-message-author-role="assistant"]'], copilot: ['[data-content="ai-message"]', '[class*="ai-message"]'] })}[${JSON.stringify(engine)}];
  let els = []; for (const s of sels) { els = [...document.querySelectorAll(s)]; if (els.length) break; }
  const last = els[els.length - 1];
  const own = location.hostname.replace(/^www\\./, "");
  const scope = els.length ? els : [];
  const links = new Map();
  const grab = (root) => root.querySelectorAll("a[href^='http']").forEach((a) => { let h; try { h = new URL(a.href).hostname.replace(/^www\\./, ""); } catch { return; }
    if (h === own || h.endsWith("." + own) || /(^|\\.)(microsoft|bing|openai|cloudflare)\\.com$/.test(h)) return; if (!links.has(a.href)) links.set(a.href, (a.innerText || a.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim().slice(0, 120)); });
  scope.forEach(grab);
  document.querySelectorAll('[class*="source" i], [data-testid*="source" i]').forEach(grab);
  return { answer: last ? last.innerText.replace(/[ \\t]+\\n/g, "\\n").trim() : "", matched: els.length, citations: [...links].slice(0, 40).map(([url, text]) => ({ url, text })), body: document.body ? document.body.innerText.slice(0, 1500) : "", url: location.href };
})()`;

// ---------- pure readers ----------
/** Does a footer text read Sacramento or California? */
export const footerIsSacramento = (t) => /sacramento|california/i.test(String(t || ""));
/** True when the read-back position is within ~0.01 degrees (~1 km) of Sacramento. */
export const geoReadsBack = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat - GEO.lat) < 0.01 && Math.abs(p.lon - GEO.lon) < 0.01;
/** West US: a California, Oregon, Washington or Nevada exit counts (a codespace "West US" region lands in Washington or California). */
export const WEST_US = /^(california|oregon|washington|nevada)$/i;

// ---------- CDP over the browser's own websocket ----------
export async function connect(port) {
  const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(10_000) })).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("DevTools socket did not open in 10 s")), 10_000); ws.onopen = () => { clearTimeout(t); res(); }; ws.onerror = () => { clearTimeout(t); rej(new Error("DevTools socket failed")); }; });
  let id = 1; const pending = new Map(); const listeners = new Set(); let dead = null;
  ws.onmessage = (m) => {
    let msg; try { msg = JSON.parse(typeof m.data === "string" ? m.data : Buffer.from(m.data).toString("utf8")); } catch { return; }
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
    else if (msg.method) for (const l of listeners) l(msg);
  };
  ws.onclose = () => { dead = "browser connection closed"; for (const [, p] of pending) p.rej(new Error(dead)); pending.clear(); };
  const send = (method, params = {}, sessionId, ms = 30_000) => new Promise((res, rej) => {
    if (dead) return rej(new Error(dead));
    const i = id++;
    const t = setTimeout(() => { pending.delete(i); rej(new Error(`browser did not answer ${method} in ${ms / 1000} s`)); }, ms);
    pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { send, listeners, version: ver.Browser, userAgent: ver["User-Agent"], close: () => { try { ws.close(); } catch { /* gone */ } } };
}

/** Tracks the main document's real HTTP status from CDP Network events, so recovery can key on a true 429/403/503. Fed every CDP message; the main
 * document loads before any iframe, so the first Document response fixes the main frame and later iframe (e.g. a Cloudflare challenge) documents are ignored; a reload of the main frame updates it. */
export function docStatusTracker() {
  let mainFrame = null, status = null, requestId = null;
  return {
    onEvent(m, sessionId) {
      if (m.sessionId !== sessionId) return;
      if (m.method !== "Network.responseReceived" || m.params?.type !== "Document") return;
      const fid = m.params.frameId;
      if (mainFrame === null) mainFrame = fid;
      if (fid !== mainFrame) return;
      status = m.params.response?.status ?? null; requestId = m.params.requestId ?? null;
    },
    status: () => status, requestId: () => requestId,
  };
}
// The one body of both openers, so that they cannot drift. plain: no permission is granted and no location is set (the work browser's own rule: no geolocation override).
async function openTab(cdp, url, { plain, extraOrigins = [], nap = sleep }) {
  if (isEngineAddress(url)) throw new Error("refused: an engine address is never loaded; open START_PAGE and reach the engine by its name (reachInTab)");
  if (!plain) await cdp.send("Browser.grantPermissions", { origins: [...ORIGINS, ...extraOrigins], permissions: ["geolocation"] });
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Network.enable", {}, sessionId); // read the main document's real HTTP status (recovery keys on a true 429/403/503)
  const track = docStatusTracker();
  const onEvt = (m) => track.onEvent(m, sessionId);
  cdp.listeners.add(onEvt);
  if (!plain) await cdp.send("Emulation.setGeolocationOverride", { latitude: GEO.lat, longitude: GEO.lon, accuracy: GEO.accuracy }, sessionId);
  let timer = null;
  const loaded = new Promise((res) => {
    const l = (m) => { if (m.sessionId === sessionId && m.method === "Page.loadEventFired") { cdp.listeners.delete(l); res(true); } };
    cdp.listeners.add(l); timer = setTimeout(() => { cdp.listeners.delete(l); res(false); }, 30_000);
  });
  await cdp.send("Page.navigate", { url }, sessionId);
  const ok = await loaded;
  clearTimeout(timer);
  await nap(2000); // let the footer and late scripts settle
  return { sessionId, targetId, loaded: ok, status: track.status, requestId: track.requestId, detach: () => cdp.listeners.delete(onEvt) };
}
/** Open a tab, give it the Sacramento location, load `url`, wait for load. Returns { sessionId, targetId }. For the vantage tool's own captures. */
export const openPage = (cdp, url, extraOrigins = []) => openTab(cdp, url, { plain: false, extraOrigins });
/** Open a tab PLAINLY (a script that drives the work browser): no permission granted, no location set; then load `url`, wait for load. Returns { sessionId, targetId, loaded }. nap: the settle wait (a test passes its own). */
export const openPlain = (cdp, url, { sleep: nap = sleep } = {}) => openTab(cdp, url, { plain: true, nap });
export const evalIn = async (cdp, sessionId, expression) => {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId, 20_000);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
/** Reach an engine by NAME from the start page of the open tab (lib-reach-engine.mjs), the tab session's own commands; signals ON by default (PEWP_SIGNALS). opts.reach, opts.env: test seams. -> reachEngine's result with defaultSearchHost. */
export async function reachInTab(cdp, sessionId, engine, opts = {}) {
  const { reach = reachEngine, env = process.env, targetId = null, ...rest } = opts;
  return reach(tabConn(cdp, sessionId, targetId), engine, { signals: signalsFromEnv(env), ...rest });
}
/** The conn of one tab of the browser. A result that opens in a NEW tab is attached by adopt; the tab list and the close go through the browser connection. -> reachEngine's result carries the adopted tab's targetId and sessionId. */
export const tabConn = (cdp, sessionId, targetId = null, opened = []) => ({
  targetId, sessionId,
  send: (m, p) => cdp.send(m, p, sessionId),
  listTargets: () => cdp.send("Target.getTargets", {}),
  closeTab: (id) => cdp.send("Target.closeTarget", { targetId: id }),
  adopt: async ({ targetId: tid }) => { const at = await cdp.send("Target.attachToTarget", { targetId: tid, flatten: true }); opened.push(tid); return tabConn(cdp, at.sessionId, tid, opened); },
});
export const closePage = async (cdp, targetId) => { try { await cdp.send("Target.closeTarget", { targetId }); } catch { /* already gone */ } };
// owner 2026-12-01/02: tick a robot checkbox and bypass; a lingering wall is hard-refreshed (clearWall). Best-effort, never stops the run.
export const tickBoxBypass = (cdp, sessionId) => recoverWall({
  readText: async () => { try { return await evalIn(cdp, sessionId, "document.body ? document.body.innerText.slice(0,2000) : document.title"); } catch { return ""; } },
  evalJS: (expr) => evalIn(cdp, sessionId, expr),
  reload: async () => { await cdp.send("Page.reload", { ignoreCache: true }, sessionId, 20000); await new Promise((r) => setTimeout(r, 2500)); },
  clickXY: async (x, y) => { await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, sessionId, 10000); await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, sessionId, 10000); },
  sleep: () => new Promise((r) => setTimeout(r, 1500)),
});

const READ_GEO = `new Promise((r) => navigator.geolocation.getCurrentPosition(
  (p) => r({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
  (e) => r({ error: e.message }), { timeout: 8000, maximumAge: 0 }))`;
// Google home page footer: the country/location line and the "From your Internet address / Use precise location" row.
export const READ_FOOTER = `(() => { const q = (s) => document.querySelector(s); const t = (e) => e ? e.innerText.replace(/\\s+/g, " ").trim() : "";
  const f = t(q("#fbar")) || t(q(".fbar")) || t(q("[role='contentinfo']")) || t(q("footer")); return { footer: f.slice(0, 300), url: location.href, title: document.title, body: document.body ? document.body.innerText.slice(0, 600) : "" }; })()`;
const ROBOT_RE = /unusual traffic|not a robot|captcha|verify you are (a )?human|before you continue to google|\/sorry\//i;
export const looksLikeRobotCheck = (url, text) => ROBOT_RE.test(`${url}\n${text}`);

// ---------- browser process ----------
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
async function answers(port) { try { await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) }); return true; } catch { return false; } }
/** The running vantage browser's port, or null. A recorded port that does not answer counts as not running. */
export async function runningPort(home) { const s = readState(home); return s.port && alive(s.pid) && await answers(s.port) ? s.port : null; }

// The browser starts through `proc keep` (lib-keep.mjs), outside the session's job object: a detached node spawn would die with the session. io: { run, exists } is the seam of test-browser-keeps.mjs.
const KEEP_EDGE = { name: "pewp-vantage-edge", why: "PEWP vantage browser: US vantage Edge profile with a debugging port on 127.0.0.1" };
export async function launchBrowser({ home, proxy }, io = {}) {
  if (!CHROME) throw new Blocked("Google Chrome not found", "install Chrome or set CHROME_PATH");
  const prof = assertOwnProfile(profileDir(home));
  fs.mkdirSync(prof, { recursive: true });
  try { fs.rmSync(path.join(prof, "DevToolsActivePort"), { force: true }); } catch { /* none */ }
  const args = ["--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check",
    "--disable-sync", "--disable-extensions", "--lang=en-US", "--window-size=1280,900", ...(proxy ? [`--proxy-server=${proxy}`] : []), START_PAGE];
  let child; // seeds Local State first (a first start on a new profile probes the Windows account), then proc keep
  try { child = spawnBrowser({ exe: CHROME, dir: prof, args, keep: KEEP_EDGE }, io); } catch (e) { if (e instanceof KeepError) throw new Blocked(e.what, e.unblocks); throw e; }
  if (child.already) { const p = await runningPort(home); if (p) return { pid: readState(home).pid, port: p, profile: prof }; throw new Blocked("proc keep pewp-vantage-edge is live but its DevTools port does not answer", "proc stop pewp-vantage-edge, then run start again"); }
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(fs.readFileSync(path.join(prof, "DevToolsActivePort"), "utf8").split("\n")[0].trim()) || null; } catch { /* not yet */ } }
  if (!port || !(await answers(port))) throw new Blocked("Chrome did not open its DevTools port", "close other Chrome windows using this profile and run start again");
  return { pid: child.pid, port, profile: prof };
}

export async function killBrowser(home) {
  const s = readState(home);
  const port = await runningPort(home);
  if (port) { try { const c = await connect(port); try { await c.send("Browser.close", {}, undefined, 5000); } catch { /* closing */ } c.close(); } catch { /* gone */ } await sleep(800); }
  if (s.pid && alive(s.pid)) { if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(s.pid)], { stdio: "ignore", timeout: 10_000, windowsHide: true }); else { try { process.kill(s.pid, "SIGKILL"); } catch { /* gone */ } } await sleep(500); }
  return { wasRunning: !!port || !!(s.pid && alive(s.pid)), stillRunning: !!(s.pid && alive(s.pid)) };
}

// ---------- status ----------
const check = (name, ok, detail) => ({ name, ok: !!ok, detail });
export const PROOF_MAX_MS = 12 * 3600 * 1000;
export const FOOTER_QUERY = loadTemplates().probe.vantage; // the fixed proof phrase lives in phrase-templates.json and is named in the sheet footer (PROBE)
export const FOOTER_URL = START_PAGE;   // the page opened; Google is reached by its name from it and FOOTER_QUERY is typed into its box
/** Type FOOTER_QUERY into the google.com page of session sessionId (one key event per character, Enter, results box checked). opts: googleTyped's (rand, sleep: test seams). */
export const typeFooterQuery = (cdp, sessionId, opts = {}) => googleTyped({ send: (m, p) => cdp.send(m, p, sessionId) }, FOOTER_QUERY, { ...opts });

/** Why start's footer proof cannot be relied on now, or null when it can: it exists, passed, is from this browser session, is under 12 h old. */
export function footerProofReason(state, now = Date.now()) {
  const p = state.footerProof;
  if (!p) return "start has not read a Google results-page footer yet";
  if (!state.session || p.session !== state.session) return "the footer proof is from another browser session";
  if (!p.ok) return `the footer proof failed: ${p.why}`;
  if (!(now - Date.parse(p.at) <= PROOF_MAX_MS)) return "the footer proof is older than 12 hours";
  return null;
}
// The footer's place name is what comes before Google's own wording ("From your Internet address", "Using precise location", "Update location"...).
// UNPROVEN against a live results page: tonight's only live results page was a robot check. Tests use synthetic strings, labelled as such.
const FOOTER_WORDING = /\s*(?:[-–—·•|]\s*)?(?:From your Internet address|Based on your (?:past activity|places)|Using precise location|Use precise location|Update location|Learn more|Help\b|Send feedback|Privacy\b|Terms\b|Results are personalized)/i;
export function footerLocationOf(footer, body = "") {
  const text = String(footer || "").replace(/\s+/g, " ").trim();
  const m = FOOTER_WORDING.exec(text);
  const head = (m ? text.slice(0, m.index) : text).replace(/[-–—·•|]\s*$/, "").trim();
  return head && head.length <= 80 && /[A-Za-z]/.test(head) ? head : null;
}
/** Does a footer location read Sacramento or California? Anything else, Egypt included, or no line at all, is a failure with the text quoted. */
export function footerVerdict(location) {
  if (!location) return { ok: false, why: "no location line found in the Google footer" };
  if (footerIsSacramento(location)) return { ok: true, why: "" };
  return { ok: false, why: `the Google footer says "${location}", not Sacramento or California` };
}

/**
 * start's footer proof: ONE Google results page for a fixed neutral query, at the normal pace. Records footer text, the location line,
 * query, url and time under state.footerProof, tied to this browser session. A robot check is recovered by ticking the box; it is recorded but never stops the run.
 */
export async function footerProof(cdp, home, shotDir) {
  const wait = gapRemaining(readState(home), "google"); if (wait) await sleep(wait);
  const st = readState(home); st.last = { ...(st.last || {}), google: Date.now() }; writeState(st, home);
  const g = await openPage(cdp, START_PAGE);   // the tab opens on the start page; Google is reached by its name below
  const reached = await reachInTab(cdp, g.sessionId, "google", { targetId: g.targetId }).catch((e) => ({ ok: false, blocked: String(e.message || e).slice(0, 120), defaultSearchHost: null }));   // never changes a setting; the default search host is recorded
  const tab = reached.sessionId ? { sessionId: reached.sessionId, targetId: reached.targetId } : g;   // the tab the click opened, when it opened one
  await tickBoxBypass(cdp, tab.sessionId).catch(() => {}); // tick a robot checkbox up front and bypass
  const typed = await typeFooterQuery(cdp, tab.sessionId).catch(() => ({ matched: false }));
  const f = await evalIn(cdp, tab.sessionId, READ_FOOTER);
  const proof = { ok: false, at: new Date().toISOString(), session: readState(home).session, query: FOOTER_QUERY, url: f.url, footer: f.footer, footerLocation: null, why: "", defaultSearchHost: reached.defaultSearchHost ?? null, reached: reached.ok === true };
  if (!typed.matched && !looksLikeRobotCheck(f.url, f.body)) { proof.why = `the Google results box did not hold the typed query "${FOOTER_QUERY}" (query-mismatch)`; }
  else if (looksLikeRobotCheck(f.url, f.body)) { proof.why = "Google showed a robot check that did not clear after tick, refresh and tab restart; no stop, the browser stays up for other hosts"; }
  else { proof.footerLocation = footerLocationOf(f.footer, f.body); const v = footerVerdict(proof.footerLocation); proof.ok = v.ok; proof.why = v.why; }
  try {
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" }, tab.sessionId, 20_000);
    const dir = shotDir || home; fs.mkdirSync(dir, { recursive: true });
    proof.screenshot = path.join(dir, `footer-proof-${proof.at.replace(/[:.]/g, "-")}.png`);
    fs.writeFileSync(proof.screenshot, Buffer.from(shot.data, "base64"));
  } catch { /* the proof stands without it */ }
  await closePage(cdp, tab.targetId);
  if (tab.targetId !== g.targetId) await closePage(cdp, g.targetId);
  const s2 = readState(home); s2.footerProof = proof; writeState(s2, home);
  return proof;
}

/**
 * VERIFY the vantage. Loads NO Google page (seo run calls this on every run): it re-reads the geolocation, the exit IP (one polite lookup),
 * the tunnel when used, and that start's footer proof exists, is fresh and is from this browser session.
 */
export async function status({ home = homeDir() } = {}) {
  const checks = []; const out = { profile: null, geo: { lat: GEO.lat, lon: GEO.lon, label: GEO.label }, tunnel: null, footer: null, verifiedAt: new Date().toISOString(), checks };
  let prof = null;
  try { prof = assertOwnProfile(profileDir(home)); out.profile = prof; checks.push(check("profile", fs.existsSync(prof), fs.existsSync(prof) ? prof : `missing ${prof}`)); }
  catch (e) { checks.push(check("profile", false, e.message)); }
  const state = readState(home);
  const port = await runningPort(home);
  checks.push(check("browser", !!port, port ? `DevTools on 127.0.0.1:${port}` : "no vantage browser running (run start)"));
  if (!port) return finish(out, home);
  const cdp = await connect(port);
  try {
    if (state.egress === "codespace") out.tunnel = { used: true, up: false, exitIp: null, region: null };
    // one polite lookup of the exit IP, made by the browser itself so it goes through the tunnel when there is one; the geolocation
    // read-back runs on the same page (its origin is granted the permission for that)
    const ip = await openPage(cdp, IP_LOOKUP, [new URL(IP_LOOKUP).origin]);
    let ipInfo = null;
    try { ipInfo = JSON.parse(await evalIn(cdp, ip.sessionId, "document.body.innerText")); } catch { /* unreadable */ }
    const geo = await evalIn(cdp, ip.sessionId, READ_GEO);
    await closePage(cdp, ip.targetId);
    out.egress = ipInfo ? { ip: ipInfo.ip, country: ipInfo.country, region: ipInfo.region, city: ipInfo.city } : null;
    checks.push(check("egress-ip", !!ipInfo, ipInfo ? `the browser's exit IP is in ${ipInfo.city}, ${ipInfo.region}, ${ipInfo.country} (what Google sees without a tunnel)` : "the IP lookup returned nothing"));
    checks.push(check("geolocation-override", geoReadsBack(geo), geo?.error ? `read-back failed: ${geo.error}` : `browser reads ${geo?.lat}, ${geo?.lon} (accuracy ${geo?.accuracy})`));
    if (out.tunnel) {
      out.tunnel.exitIp = ipInfo?.ip || null; out.tunnel.region = ipInfo?.region || null;
      out.tunnel.up = !!ipInfo;
      checks.push(check("tunnel", out.tunnel.up && ipInfo.country === "US" && WEST_US.test(ipInfo.region || ""), ipInfo ? `exit ${ipInfo.ip} ${ipInfo.city}, ${ipInfo.region}, ${ipInfo.country}` : "tunnel lookup failed"));
    }
    const why = footerProofReason(readState(home));
    const p = readState(home).footerProof;
    if (p) { out.footer = p.footer; out.footerLocation = p.footerLocation; out.query = p.query; out.url = p.url; out.at = p.at; }
    checks.push(check("footer-proof", !why, why || `start read "${p.footerLocation}" on the Google results page for "${p.query}" at ${p.at}`));
  } catch (e) { checks.push(check("verification", false, e.message)); }
  finally { cdp.close(); }
  return finish(out, home);
}
function finish(out, home = homeDir()) {
  out.ok = out.checks.every((c) => c.ok);
  // capture reads this: only a vantage that passed every check may take a page
  const st = readState(home);
  if (out.ok) st.verified = { ok: true, at: out.verifiedAt, egressCountry: out.egress?.country ?? null, footer: out.footer, footerLocation: out.footerLocation ?? null };
  else delete st.verified;
  if (fs.existsSync(home)) writeState(st, home);
  return out;
}

// ---------- commands ----------
export function parseArgs(argv) {
  const a = { cmd: argv[0], json: false, pewp: null, egress: null, out: null, url: null };
  const rest = argv.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i];
    if (x === "--json") a.json = true;
    else if (x === "--pewp") a.pewp = rest[++i];
    else if (x === "--egress") a.egress = rest[++i];
    else if (x === "--out") a.out = rest[++i];
    else if (x === "--city") a.city = rest[++i];
    else if (x === "--query") a.query = rest[++i];
    else if (x === "--settle") a.settle = true;
    else if (x === "--jobs") i++; // accepted and ignored: this script never runs jobs in parallel
    else if (x.startsWith("--")) a.bad = x;
    else if (!a.url) a.url = x;
    else a.bad = x;
  }
  return a;
}

const report = (a, o) => {
  if (a.json) console.log(JSON.stringify(o)); else for (const c of o.checks || []) console.log(`${c.ok ? "OK  " : "FAIL"} ${c.name}: ${c.detail}`);
};
// ---------- national client: the US exit (VANTAGE-US-EXIT) ----------
// A client with no city place is read from the whole United States, so the proof is the exit's own country, not a city footer.
export const US_EXIT = "127.0.0.1:1081";
const SKIPPED_US = "SKIPPED: no allowed US egress";
export const NATIONAL_WORDS = "national US reading, not city-local";
const EXIT_TRACE_URL = "https://www.cloudflare.com/cdn-cgi/trace";
/** The exit's own answer: its country code. VANTAGE_TRACE_FILE (a test seam) replaces the network call with a file's text. -> { loc, source } (never the address) */
export function readUsExit({ curl, env = process.env } = {}) {
  let text = "", source = "exit";
  if (env.VANTAGE_TRACE_FILE) {
    source = "trace-file";
    try { text = fs.readFileSync(env.VANTAGE_TRACE_FILE, "utf8"); } catch { text = ""; }
  } else {
    const run = curl || (() => { const r = spawnSync("curl.exe", ["-s", "-m", "20", "--socks5-hostname", US_EXIT, EXIT_TRACE_URL], { encoding: "utf8", timeout: 25_000 }); return r.status === 0 ? r.stdout : ""; });
    try { text = String(run() || ""); } catch { text = ""; }
  }
  const m = text.match(/^loc=([A-Za-z]{2})\s*$/m);
  return { loc: m ? m[1].toUpperCase() : null, source };
}
export function isNationalClient(pewp) {
  if (!pewp) return false;
  // the collector's one rule: national = no known place at all (collector/src/client-plan.mjs:28); a client naming only a state is not national
  try { const places = knownPlaces(JSON.parse(fs.readFileSync(path.join(pewp, "business.json"), "utf8"))); return places.length === 0; } catch { return false; }
}
function cmdNational(a) {
  const x = readUsExit({});
  const seam = x.source === "trace-file" ? "TEST SEAM: the trace was read from a file" : null;
  if (x.loc === "US") {
    // a reader treats source trace-file as not verified
    writeJson(path.join(a.pewp, "vantage.json"), { reading: "national", source: x.source, exit: { country: "US" }, words: NATIONAL_WORDS });
    console.log(`OK   us-exit: the exit at ${US_EXIT} reads loc=US (${NATIONAL_WORDS})`);
    if (seam) console.log(seam);
    return 0;
  }
  if (seam) console.log(seam);
  console.log(x.loc ? `us-exit: the exit at ${US_EXIT} reads loc=${x.loc}, not US; see: omnikom tunnels status` : `us-exit: no answer from the US exit at ${US_EXIT}; start it with: omnikom tunnels on`);
  console.log(SKIPPED_US);
  return 4;
}
async function cmdStatus(a) {
  if (isNationalClient(a.pewp)) return cmdNational(a);
  const home = homeDir();
  const o = await status({ home });
  if (a.pewp) writeJson(path.join(a.pewp, "vantage.json"), { profile: o.profile, geo: o.geo, tunnel: o.tunnel, footer: o.footer, footerLocation: o.footerLocation ?? null, query: o.query ?? null, url: o.url ?? null, at: o.at ?? null, verifiedAt: o.verifiedAt, checks: o.checks });
  report(a, o);
  if (o.ok) return 0;
  console.log("SKIPPED: no allowed US egress");
  return 4;
}
export const CODESPACE_BLOCKED = "BLOCKED: --egress codespace is not built: GitHub's Codespaces terms (github/docs, fetched 2026-11-11) say \"Additionally, Codespaces should not be used for: ... Any other activity unrelated to the development or testing of the software project associated with the repository where GitHub Codespaces is initiated.\" | unblocks: a US egress we are permitted to use (the owner's own server or VPN)";
async function cmdStart(a) {
  const home = homeDir();
  if (a.egress && a.egress !== "codespace") return usage(`--egress takes "codespace", got "${a.egress}"`);
  if (a.egress === "codespace") { console.log(CODESPACE_BLOCKED); return 3; }
  let port = await runningPort(home);
  if (port) console.log(`already running on 127.0.0.1:${port}`);
  else {
    try {
      const b = await launchBrowser({ home });
      const s = readState(home); delete s.footerProof; delete s.verified;
      writeState({ ...s, pid: b.pid, port: b.port, startedAt: new Date().toISOString(), egress: "none", session: randomUUID() }, home);
      console.log(`started Edge profile ${b.profile}, DevTools 127.0.0.1:${b.port}`);
      port = b.port;
    } catch (e) { if (e instanceof Blocked) { console.log(`BLOCKED: ${e.what} | unblocks: ${e.unblocks}`); return 3; } throw e; }
  }
  // the footer proof: the one Google results page, only here (never in status), only when this session has no passing proof yet
  if (footerProofReason(readState(home))) {
    const cdp = await connect(port);
    try { const p = await footerProof(cdp, home, a.pewp || undefined); console.log(`footer proof: ${p.ok ? `Google's footer reads "${p.footerLocation}"` : p.why}${p.screenshot ? ` (screenshot ${p.screenshot})` : ""}`); }
    finally { cdp.close(); }
  }
  return cmdStatus(a);
}
async function cmdStop(a) {
  const home = homeDir();
  const k = await killBrowser(home);
  const s = readState(home); delete s.pid; delete s.port; delete s.verified; delete s.footerProof; delete s.session; writeState(s, home);
  const o = { stopped: !k.stillRunning, wasRunning: k.wasRunning, checks: [check("browser-stopped", !k.stillRunning, k.wasRunning ? "browser closed" : "nothing was running")] };
  report(a, o);
  if (!o.stopped) { console.log("BLOCKED: the vantage browser is still running after stop | unblocks: close the Edge window titled omnikom-us-vantage by hand"); return 3; }
  if (!a.json) console.log(k.wasRunning ? "stopped" : "nothing was running");
  return 0;
}
// ---------- capture: ONE page the agent asked for ----------
/** The address with the vantage's locale parameters filled in when the agent left them out (Google gl/hl, Bing cc/setlang). */
export function withLocale(url) {
  const u = new URL(url); const e = engineOf(url);
  const set = (k, v) => { if (!u.searchParams.has(k)) u.searchParams.set(k, v); };
  if (e === "google") { set("gl", "us"); set("hl", "en"); } else if (e === "bing") { set("cc", "US"); set("setlang", "en-US"); }
  return u.toString();
}
/** What every capture records about where it was taken. A Google capture also carries its own footer location, so it proves its own vantage. */
export function vantageRecord({ state, footer, url, now = new Date() }) {
  const u = new URL(url);
  return {
    method: state.egress === "codespace" ? "geolocation override (CDP, Sacramento) + codespace egress (West US)" : "geolocation override (CDP, Sacramento)",
    egressCountry: state.verified?.egressCountry ?? null, footer: footer ?? null, footerLocation: footer ? footerLocationOf(footer) : null,
    gl: u.searchParams.get("gl") || u.searchParams.get("cc") || null, hl: u.searchParams.get("hl") || u.searchParams.get("setlang") || null,
    date: now.toISOString(),
  };
}
/**
 * Why a capture may not start now, or null. Order: (Google and Bing only) no verified vantage, then the pace gap.
 * No stop files exist any more: a wall or a 429 is recovered in-place (tick the box, hard-refresh, restart the tab), never stopped.
 */
export function captureRefusal(home, engine, now = Date.now()) {
  const st = readState(home);
  if (isSearch(engine) && (!st.verified || !st.verified.ok)) return new Blocked("the vantage is not verified", "node scripts/vantage.mjs start, until every status check passes");
  const wait = gapRemaining(st, engine, now);
  if (wait) return new Blocked(`${engine} gap: ${Math.ceil(wait / 1000)} s left of the ${gapFor(engine) / 1000} s between pages`, `ask again in ${Math.ceil(wait / 1000)} s`);
  return null;
}
// A wall on any other host (LinkedIn, Facebook, Reddit, BBB, Trustpilot). Only the top of the page is read for wording: an article may talk about CAPTCHAs.
const WALL_URL = /\/(authwall|login|signin|sign-in|checkpoint|uas\/login)(\/|\?|$)/i;
export function pageWallReason(url, text) {
  if (/\/sorry\//i.test(url)) return "robot check";
  try { const u = new URL(url); if (WALL_URL.test(u.pathname + u.search)) return "redirected to a sign-in page"; } catch { /* unreadable */ }
  if (WALL_HARD.test(String(text || "").slice(0, 1500))) return "bot wall or CAPTCHA";
  return null;
}
const READ_PAGE = `(() => { const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim(); const links = new Map();
  document.querySelectorAll("a[href^='http']").forEach((a) => { if (!links.has(a.href)) links.set(a.href, clean(a.innerText || a.getAttribute("aria-label")).slice(0, 120)); });
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { return JSON.parse(s.textContent); } catch { return null; } }).filter(Boolean);
  return { url: location.href, title: document.title, text: document.body ? document.body.innerText.slice(0, 300000) : "", links: [...links].slice(0, 400).map(([url, text]) => ({ url, text })), jsonLd: ld.slice(0, 20) }; })()`;
const slugOf = (s) => String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "") || "x";

async function cmdCapture(a) {
  const home = homeDir();
  if (!a.url || !a.out) return usage("capture needs <engine> (or the address of a non-engine page) and --out FILE.json; a search or AI engine takes --query \"<a plain phrase>\"");
  const byName = Object.prototype.hasOwnProperty.call(ENGINES, String(a.url).toLowerCase()) || a.url === "copilot";   // an engine is named, never addressed
  const engine = byName ? String(a.url).toLowerCase() : engineOf(a.url);
  if (engine === "copilot") { console.log("REFUSED: copilot has no start-page route yet (BLOCKED: no entry in lib-reach-engine.mjs ENGINES | unblocks: add copilot there)"); return 1; }
  if (engine === "perplexity") { console.log("REFUSED: Perplexity is not read by capture: its terms bar any manual or scripted process (owner ruling M332)"); return 1; }
  if (!engine) return usage("capture takes a google, bing, chatgpt.com, copilot.microsoft.com, linkedin.com, facebook.com, reddit.com, bbb.org or trustpilot.com address");
  if (!/\.json$/i.test(a.out)) return usage("--out must end in .json (the html and png go beside it)");
  const refusal = captureRefusal(home, engine);
  if (refusal) { console.log(`BLOCKED: ${refusal.what} | unblocks: ${refusal.unblocks}`); return 3; }
  const port = await runningPort(home);
  if (!port) { console.log("BLOCKED: no vantage browser running | unblocks: node vantage.mjs start"); return 3; }
  const url = byName ? START_PAGE : withLocale(a.url);
  const query = byName ? (a.query || null) : new URL(url).searchParams.get("q");
  if (!byName && isEngineAddress(a.url)) return usage("capture takes an engine NAME and --query, never an engine address");
  if (byName && !query) return usage("a search or AI engine needs --query \"<a plain phrase>\"");
  const st = readState(home); st.last = { ...(st.last || {}), [engine]: Date.now() }; writeState(st, home); // the attempt counts, loaded or not
  const cdp = await connect(port);
  let code = 0;
  try {
    let p = await openPage(cdp, url);
    if (byName) {   // the engine is reached by its name from the start page, then the query is typed in its own box (CLAUDE.md rule 4)
      const reach = await reachInTab(cdp, p.sessionId, engine, { targetId: p.targetId });
      if (!reach.ok) { console.log(`BLOCKED: ${engine} not reached: ${reach.blocked} | unblocks: the start-page search shows the ${engine} result; default search host ${reach.defaultSearchHost || "unknown"}`); return 3; }
      if (reach.sessionId) p = { ...p, sessionId: reach.sessionId, targetId: reach.targetId };   // the click opened the result in a new tab: it is the tab from here on
      const typed = await typeQuery(reachedConn(reach, { send: (m, pp) => cdp.send(m, pp, p.sessionId) }), query);
      if (!typed.ok || !typed.matched) { console.log(`BLOCKED: the ${engine} box did not hold the typed phrase | unblocks: read ${a.out} and retry`); return 3; }
    }
    // owner 2026-12-02: recover the sanctioned way — tick the checkbox, else hard-refresh, else restart the tab, keyed on the real HTTP status from the CDP Network domain. Never a stop.
    const recover = () => recoverWall({
      readText: async () => { try { return await evalIn(cdp, p.sessionId, "document.body ? document.body.innerText.slice(0,2000) : document.title"); } catch { return ""; } },
      evalJS: (expr) => evalIn(cdp, p.sessionId, expr),
      reload: async () => { await cdp.send("Page.reload", { ignoreCache: true }, p.sessionId, 20000); await sleep(2500); },
      clickXY: async (x, y) => { await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, p.sessionId, 10000); await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, p.sessionId, 10000); },
      status: () => p.status(),
      restart: async () => { p.detach(); await closePage(cdp, p.targetId); p = await openPage(cdp, url); if (byName) { const rr = await reachInTab(cdp, p.sessionId, engine, { targetId: p.targetId }); if (rr.sessionId) p = { ...p, sessionId: rr.sessionId, targetId: rr.targetId }; await typeQuery(reachedConn(rr, { send: (m, pp) => cdp.send(m, pp, p.sessionId) }), query); } },
      sleep: () => sleep(1500),
    });
    const recovered = await recover().catch(() => ({ cleared: false }));
    // the raw main-document body the browser received, straight from the CDP Network layer, as wall/throttle evidence (best-effort; the rendered html is still saved below)
    try { const nb = await cdp.send("Network.getResponseBody", { requestId: p.requestId() }, p.sessionId, 10000); if (nb?.body) fs.writeFileSync(a.out.replace(/\.json$/i, "") + ".net.html", nb.base64Encoded ? Buffer.from(nb.body, "base64") : nb.body); } catch { /* body may be evicted */ }
    if (!recovered.cleared && recovered.wall === "throttled") console.log(`NOTE: ${engine} returned an HTTP throttle that survived ${recovered.reloads} refresh(es) and ${recovered.restarts} restart(s); capturing what rendered`);
    const base = a.out.replace(/\.json$/i, "");
    fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
    // answers stream in: wait until the text has stopped changing (always for the AI engines, on request for every other host)
    let settled = null;
    if (a.settle || isAi(engine)) {
      const read = isAi(engine) ? async () => (await evalIn(cdp, p.sessionId, READ_AI(engine))).answer : () => evalIn(cdp, p.sessionId, "document.body ? document.body.innerText : ''");
      settled = await settle(read, { ready: isAi(engine) ? (t) => t.length >= 40 : () => true });
    }
    fs.writeFileSync(`${base}.html`, await evalIn(cdp, p.sessionId, "document.documentElement.outerHTML"));
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" }, p.sessionId, 20_000);
    fs.writeFileSync(`${base}.png`, Buffer.from(shot.data, "base64"));
    const f = await evalIn(cdp, p.sessionId, READ_FOOTER);
    const settleRec = settled && { settled: settled.settled, capped: settled.capped, waitedMs: settled.waitedMs, quietMs: SETTLE_QUIET_MS, capMs: SETTLE_CAP_MS };
    if (isAi(engine)) {
      const r = await evalIn(cdp, p.sessionId, READ_AI(engine));
      const wall = aiWallReason(r.url, r.body, r.answer.length);
      if (wall) { console.log(`BLOCKED: ${engine} ${wall} at ${r.url}, evidence in ${base}.html (robot checkbox ticked, page refreshed, tab restarted; no 24 h stop) | unblocks: a sign-in or image-grid wall is recorded and the run continues`); code = 3; }
      else if (!r.answer) { console.log(`BLOCKED: no ${engine} answer found (selectors matched ${r.matched} element(s); settle ${settled.capped ? "hit the 90 s cap" : "ended"}) | unblocks: read ${base}.html and fix READ_AI in vantage.mjs`); code = 3; }
      else {
        const vantage = vantageRecord({ state: readState(home), footer: null, url });
        const rec = { engine, question: query, prompt: query, model: null, capturedAt: new Date().toISOString(), browser: cdp.version, location: `not stated; signed out, ${vantage.method}`, answer: r.answer, sources: r.citations.map((c) => c.url), citations: r.citations, settle: settleRec, wall: null, vantage };
        fs.writeFileSync(a.out, JSON.stringify(rec, null, 2) + "\n");
        console.log(`saved ${a.out} | answer ${r.answer.length} chars | ${r.citations.length} cited links | settle ${settled.settled ? "settled" : "CAPPED (answer may be incomplete)"} after ${Math.round(settled.waitedMs / 1000)} s`);
      }
    } else if (!isSearch(engine)) {
      const r = await evalIn(cdp, p.sessionId, READ_PAGE);
      const wall = pageWallReason(r.url, r.text);
      if (wall) { console.log(`BLOCKED: ${engine} ${wall} at ${r.url}, evidence in ${base}.html (robot checkbox ticked, page refreshed, tab restarted; no 24 h stop) | unblocks: a sign-in or image-grid wall is recorded and the run continues`); code = 3; }
      else {
        const vantage = vantageRecord({ state: readState(home), footer: null, url });
        fs.writeFileSync(a.out, JSON.stringify({ engine, url: r.url, requestedUrl: a.url, title: r.title, capturedAt: new Date().toISOString(), browser: cdp.version, text: r.text, links: r.links, jsonLd: r.jsonLd, settle: settleRec, wall: null, vantage }, null, 2) + "\n");
        console.log(`saved ${a.out} | "${String(r.title).slice(0, 60)}" | ${r.text.length} chars | ${r.links.length} links${settled ? ` | settle ${settled.settled ? "settled" : "CAPPED"} after ${Math.round(settled.waitedMs / 1000)} s` : ""}`);
      }
    } else if (looksLikeRobotCheck(f.url, f.body)) {
      console.log(`BLOCKED: ${engine} robot check at ${f.url} did not clear after tick, refresh and tab restart, evidence in ${base}.html (no 24 h stop) | unblocks: the run continues; a true image-grid wall needs a residential IP`);
      code = 3;
    } else {
      await evalIn(cdp, p.sessionId, fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "serp-capture.js"), "utf8"));
      const raw = await evalIn(cdp, p.sessionId, `window.__pewpCapture(${JSON.stringify({ query, engine, requested: GEO.label, device: "desktop", post: false })})`);
      if (typeof raw !== "string" || raw.startsWith("ERROR")) { console.log(`BLOCKED: extractor refused the page (${String(raw).slice(0, 160)}) | unblocks: check ${base}.html and the engine's markup in serp-capture.js`); code = 3; }
      else {
        const cap = JSON.parse(raw);
        cap.vantage = vantageRecord({ state: readState(home), footer: cap.location?.footer, url: f.url || url });   // the results page's own address (gl/hl), not START_PAGE (vantage-capture ca01ed2e)
        cap.location.method = `${cap.vantage.method}; ${cap.location.method}`;
        if (settleRec) cap.settle = settleRec;
        fs.writeFileSync(a.out, JSON.stringify(cap, null, 2) + "\n");
        if (cap.robotCheck) { console.log(`BLOCKED: ${engine} robot check in the page did not clear after tick, refresh and tab restart (no 24 h stop) | unblocks: the run continues`); code = 3; }
        else {
          if (a.city && cap.localPack?.length) {
            fs.writeFileSync(`${base}.localpack.json`, JSON.stringify({ query, city: a.city, location: a.city, locationShown: cap.location.footer, device: cap.device, language: cap.language, capturedAt: cap.capturedAt, capturedIn: `omnikom-us-vantage, signed out, ${cap.vantage.method}`, vantage: cap.vantage, pack: cap.localPack.map((x, i) => ({ position: i + 1, name: x.name, rating: x.rating, reviews: x.reviews })) }, null, 2) + "\n");
          }
          console.log(`saved ${a.out} | ${cap.organic.length} results | local pack ${cap.localPack.length} | footer location "${cap.vantage.footerLocation ?? "none found"}" | vantage ${cap.vantage.method}`);
        }
      }
    }
    p.detach(); await closePage(cdp, p.targetId);
  } finally { cdp.close(); }
  return code;
}

function usage(msg) { console.error(`usage error: ${msg}\nnode vantage.mjs <start|status|stop|capture> [--json] [--pewp DIR] [--egress codespace] [--city CITY] [--settle] [--out FILE]`); return 2; }

export async function main(argv) {
  const a = parseArgs(argv);
  if (!["start", "status", "stop", "capture"].includes(a.cmd) || a.bad) return usage(a.bad ? `unknown argument ${a.bad}` : `unknown command ${a.cmd || "(none)"}`);
  if (a.cmd === "status") return cmdStatus(a);
  if (a.cmd === "start") return cmdStart(a);
  if (a.cmd === "stop") return cmdStop(a);
  return cmdCapture(a);
}
if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`ERROR: ${e.message}`); process.exit(1); });
}
