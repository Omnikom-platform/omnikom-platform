// lib-warm-panel.mjs -- WARM-PANEL: the logic and the local page behind "Omnikom Profiles", the owner's window to warm a profile and clear a robot check.
// Pure of the outside: every outside is an option (probe, trace, spawnChrome, kill, openConn, typeQuery, pidAlive, now). warm-panel.mjs gives the real ones.
// Fields: the panel reads profile.json and writes only state, warmedBy, warmedAt and checkedAt (ROTATE writes lastUsedAt and lastWall).
// A panel lock is the pool's lock file { pid, time } plus by: "panel"; the pool never leases a profile whose lock pid is alive.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { profileName, SIDES } from "./lib-warm-pool.mjs";
import { NAMES, portForExit } from "../collector/src/exits.mjs";
import { typeQuery as realTypeQuery } from "./lib-reach-engine.mjs";
import { spawnBrowser } from "./lib-browser-profile.mjs";

export const CHROME_EXE = "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const READ_QUERY = "weather";
export const PANEL_TITLE = "Omnikom profiles";   // the title of the panel's --app window: the raise finds it by this
export const RING_GAP_MS = 30000;                // one ring, then this much quiet, until every row is green or the owner presses "I'm here"
export const SOUND_NAMES = [..."0123456789".split("").map((d) => "Ring0" + d + ".wav").slice(1), "Ring10.wav", "chimes.wav", "Windows Notify Calendar.wav"];   // the only files the server ever serves, by name
export const MEDIA_DIR = "C:/Windows/Media";
const DEFAULT_SOUND = "Ring01.wav", DEFAULT_VOLUME = 0.4;
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === "EPERM"; } };
const STATES = ["warm", "cold", "worn", "needs-check"];
const US_STATES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia"];
const US_ABBR = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ");

// the place line of the Google footer: "<place> - From your IP address - Update location"
export function footerPlace(text) {
  const t = String(text || "");
  let m = t.match(/^\s*(.+?)\s+[-\u2013\u00b7]\s+(?:From your IP address|Based on your past activity|Using precise location)/im);
  if (!m) m = t.match(/([^\n]+)\n\s*(?:From your IP address|Based on your past activity|Using precise location)/i);
  return m ? m[1].trim() : null;
}
// the laptop's own places (the Giza leak, HEAD 19:51) and every other country: a footer that names one is NOT IN THE US
const NOT_US = ["giza", "al jizah", "cairo", "egypt"].concat("afghanistan,albania,algeria,andorra,angola,argentina,armenia,australia,austria,azerbaijan,bahamas,bahrain,bangladesh,barbados,belarus,belgium,belize,benin,bhutan,bolivia,bosnia,botswana,brazil,brunei,bulgaria,burkina faso,burundi,cambodia,cameroon,canada,cape verde,chad,chile,china,colombia,comoros,congo,costa rica,croatia,cuba,cyprus,czech republic,czechia,denmark,djibouti,dominica,dominican republic,ecuador,el salvador,england,eritrea,estonia,eswatini,ethiopia,fiji,finland,france,gabon,gambia,georgia,germany,ghana,greece,grenada,guatemala,guinea,guyana,haiti,honduras,hong kong,hungary,iceland,india,indonesia,iran,iraq,ireland,israel,italy,ivory coast,jamaica,japan,jordan,kazakhstan,kenya,kiribati,kosovo,kuwait,kyrgyzstan,laos,latvia,lebanon,lesotho,liberia,libya,liechtenstein,lithuania,luxembourg,madagascar,malawi,malaysia,maldives,mali,malta,mauritania,mauritius,mexico,moldova,monaco,mongolia,montenegro,morocco,mozambique,myanmar,namibia,nauru,nepal,netherlands,new zealand,nicaragua,niger,nigeria,north korea,north macedonia,norway,oman,pakistan,palau,palestine,panama,papua new guinea,paraguay,peru,philippines,poland,portugal,qatar,romania,russia,rwanda,samoa,san marino,saudi arabia,scotland,senegal,serbia,seychelles,sierra leone,singapore,slovakia,slovenia,somalia,south africa,south korea,south sudan,spain,sri lanka,sudan,suriname,sweden,switzerland,syria,taiwan,tajikistan,tanzania,thailand,togo,tonga,trinidad,tunisia,turkey,turkiye,turkmenistan,tuvalu,uae,uganda,uk,ukraine,united arab emirates,united kingdom,uruguay,uzbekistan,vanuatu,vatican,venezuela,vietnam,wales,yemen,zambia,zimbabwe".split(","));
// three outcomes (owner order, WARM-PANEL review): "us" (a US state, full name or two letters, or United States), "not-us" (another country or the laptop's
// own places), else "check" (a US city with no state, or anything unknown: the owner looks at the window). null when there is no place.
export function placeClass(place) {
  const parts = String(place || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  for (const raw of parts.slice(-3).reverse()) {
    const s = raw.replace(/\s*\d{5}(-\d{4})?\s*$/, "").trim(), low = s.toLowerCase(), words = s.split(/\s+/);
    if (/^(united states|united states of america|usa|us)$/.test(low)) return "us";
    if (US_STATES.some((st) => low === st || low.endsWith(" " + st))) return "us";
    if ((parts.length > 1 || words.length > 1) && US_ABBR.includes(words[words.length - 1])) return "us";
  }
  const flat = " " + parts.join(" ").toLowerCase().replace(/[^a-z]+/g, " ") + " ";
  if (NOT_US.some((c) => flat.includes(" " + c + " "))) return "not-us";
  return "check";
}
export const isUsPlace = (place) => placeClass(place) === "us";
// what the page evaluates after the typed read
export const EXPR_PAGE = '(function(){var t=document.body?document.body.innerText:"";var f=document.querySelector("#footcnt,[role=contentinfo],footer");return {wall:/^\\/sorry/.test(location.pathname)||/unusual traffic|not a robot/i.test(t),organic:document.querySelectorAll("#search a h3").length,footer:f?f.innerText:t.slice(-600)};})()';

// Local State before the first launch of a new Chrome profile (a fresh one without it locks the account out)
export function seedLocalState(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const ls = path.join(dir, "Local State");
  if (!fs.existsSync(ls)) {
    const micros = String(Math.round((Date.now() + 11644473600000) * 1000));
    fs.writeFileSync(ls, JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: micros }, browser: { has_seen_welcome_page: true } }), "utf8");
  }
}

export function makeWarmPanel({ root, now = Date.now, pidAlive = alive, probe, trace, spawnChrome, kill, openConn, typeQuery = realTypeQuery, chrome = CHROME_EXE, query = READ_QUERY, raise = () => {}, mediaDir = MEDIA_DIR }) {
  const dirOf = (e, s) => path.join(root, profileName(e, s)), lockOf = (e, s) => dirOf(e, s) + ".lock", metaFile = (e, s) => path.join(dirOf(e, s), "profile.json");
  const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  const meta = (e, s) => { const m = readJ(metaFile(e, s)); return m && typeof m === "object" && !Array.isArray(m) ? m : null; };
  const readLock = (e, s) => readJ(lockOf(e, s));
  const liveLock = (e, s) => { const l = readLock(e, s); return l && l.pid && pidAlive(l.pid) ? l : null; };
  const bad = (error) => ({ ok: false, error });
  const check = (e, s) => (!NAMES.includes(e) ? "unknown exit " + e : !SIDES.includes(s) ? "unknown side " + s : null);
  const started = new Set();   // the Chrome pids this panel's own spawn returned: the only pids Close may end (KILL RULE)
  // the lock is taken BEFORE the launch, exclusive-create: a run that took it while the IP check ran keeps it; only a lock whose pid is dead is replaced
  function takeLock(e, s) {
    for (let i = 0; i < 2; i++) {
      try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(lockOf(e, s), JSON.stringify({ pid: process.pid, time: now(), by: "panel" }), { flag: "wx" }); return true; }
      catch (err) { if (err.code !== "EEXIST") throw err; }
      if (liveLock(e, s)) return false;
      try { fs.rmSync(lockOf(e, s), { force: true }); } catch {}
    }
    return false;
  }

  function cell(e, s) {
    const m = meta(e, s), l = liveLock(e, s);
    return { name: profileName(e, s), state: m && STATES.includes(m.state) ? m.state : "missing", warmedAt: (m && m.warmedAt) || null, lastUsedAt: (m && m.lastUsedAt) || null, lastWall: (m && m.lastWall) || null, checkedAt: (m && m.checkedAt) || null, inUse: !!l && l.by !== "panel", openInPanel: !!l && l.by === "panel" };
  }
  // the call (PANEL-ALERT): a profile that turns needs-check starts it; sound and flash are the page's, the window raise is the server's
  const settingsFile = path.join(root, "omnikom-warm-panel.json"), logFile = path.join(root, "alerts.log");
  const sounds = () => SOUND_NAMES.filter((n) => fs.existsSync(path.join(mediaDir, n)));
  function settings() {
    const j = readJ(settingsFile) || {}, list = sounds();
    const v = Number(j.volume);
    return { sound: list.includes(j.sound) ? j.sound : DEFAULT_SOUND, volume: Number.isFinite(v) && j.volume !== null && j.volume !== "" ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME, auto: j.auto === true };
  }
  async function saveSettings(a) {
    a = a || {}; if (!sounds().includes(a.sound)) return bad("that sound is not on the list");
    const v = Number(a.volume); if (!Number.isFinite(v)) return bad("bad volume");
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify({ ...(readJ(settingsFile) || {}), sound: a.sound, volume: Math.min(1, Math.max(0, v)) }), "utf8");
    return { ok: true, message: "sound saved" };
  }
  function soundFile(name) { return SOUND_NAMES.includes(name) && fs.existsSync(path.join(mediaDir, name)) ? fs.readFileSync(path.join(mediaDir, name)) : null; }
  const call = { prev: new Set(), on: false, acked: false, lastRing: null };
  function alertState(exits, set) {
    const red = new Set();
    for (const x of exits) for (const s of SIDES) if (x.profiles[s].state === "needs-check") red.add(x.exit + "-" + s);
    const fresh = [...red].filter((k) => !call.prev.has(k));
    call.prev = red;
    if (set.auto || !red.size) { call.on = false; call.acked = false; call.lastRing = null; }
    else if (fresh.length) {
      if (!call.on) { call.on = true; call.acked = false; call.lastRing = null; }
      call.acked = false;
      raise(PANEL_TITLE);
      try { fs.mkdirSync(root, { recursive: true }); fs.appendFileSync(logFile, new Date(now()).toISOString() + " call " + fresh.join(",") + " needs-check\n", "utf8"); } catch {}
    }
    let ring = false;
    if (call.on && !call.acked && (call.lastRing === null || now() - call.lastRing >= RING_GAP_MS)) { ring = true; call.lastRing = now(); }
    return { on: call.on, ring, acked: call.acked, sound: set.sound, volume: set.volume, auto: set.auto };
  }
  async function ack() { call.acked = true; return { ok: true, message: "I'm here: the sound is stopped, the red rows stay" }; }
  async function status() {
    const exits = [];
    for (const e of NAMES) { const port = portForExit(e); exits.push({ exit: e, port, up: !!(await probe(port)), profiles: { a: cell(e, "a"), b: cell(e, "b") } }); }
    return { at: new Date(now()).toISOString(), exits, alert: alertState(exits, settings()), sounds: sounds() };
  }
  async function open(e, s) {
    const c = check(e, s); if (c) return bad(c);
    const held = liveLock(e, s);
    if (held) return { ok: false, error: held.by === "panel" ? "already open in the panel" : "in use by a run (pid " + held.pid + ")" };
    const port = portForExit(e);
    if (!(await probe(port))) return bad("the tunnel for " + e + " is down (port " + port + ")");
    const t = await trace(port);
    if (!t || t.loc !== "US") return bad("exit " + e + " is not in the US" + (t ? " (loc " + t.loc + ")" : " (the IP check failed)"));
    if (!takeLock(e, s)) { const h = liveLock(e, s); return bad("in use by a run (pid " + (h ? h.pid : "?") + ")"); }
    let child;
    try {
      const dir = dirOf(e, s);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(path.join(dir, "Default"), { recursive: true });
        fs.writeFileSync(path.join(dir, "Default", "Preferences"), JSON.stringify({ profile: { default_content_setting_values: { geolocation: 2 } }, browser: { has_seen_welcome_page: true } }), "utf8");
        fs.writeFileSync(metaFile(e, s), JSON.stringify({ state: "cold", exit: e, side: s, browser: "chrome", made: new Date(now()).toISOString() }), "utf8");
      }
      try { fs.rmSync(path.join(dir, "DevToolsActivePort"), { force: true }); } catch {}
      const args = ["--proxy-server=socks5://127.0.0.1:" + port, "--no-first-run", "--no-default-browser-check", "--disable-sync", "--remote-debugging-port=0", "--window-size=1300,900", "chrome://newtab/"];
      child = spawnBrowser({ exe: chrome, dir, args }, { spawn: spawnChrome }); // the one launcher: it seeds Local State, then runs spawnChrome(exe, args)
    } catch (err) { try { fs.rmSync(lockOf(e, s), { force: true }); } catch {} return bad("could not open: " + err.message); }
    started.add(Number(child.pid));
    fs.writeFileSync(lockOf(e, s), JSON.stringify({ pid: child.pid, time: now(), by: "panel" }), "utf8");
    return { ok: true, message: "opened " + profileName(e, s) + " on " + e + " (ip " + (t.ip || "?") + ")", ip: t.ip || null };
  }
  async function markWarm(e, s) {
    const c = check(e, s); if (c) return bad(c);
    const m = meta(e, s); if (!m) return bad("no profile.json for " + profileName(e, s));
    const at = new Date(now()).toISOString(), was = m.state;
    const next = { ...m, state: "warm", warmedBy: "owner", warmedAt: at };
    if (was === "needs-check") next.checkedAt = at;
    fs.writeFileSync(metaFile(e, s), JSON.stringify(next), "utf8");
    return { ok: true, message: profileName(e, s) + " marked warm" + (was === "needs-check" ? " and the check cleared" : "") };
  }
  async function testRead(e, s) {
    const c = check(e, s); if (c) return bad(c);
    const lock = liveLock(e, s);
    if (!lock || lock.by !== "panel") return bad("open the profile in the panel first");
    let port; try { port = fs.readFileSync(path.join(dirOf(e, s), "DevToolsActivePort"), "utf8").split(/\r?\n/)[0].trim(); } catch { return bad("the window has no debug port yet; wait a few seconds"); }
    const conn = await openConn(port);
    try {
      const typed = await typeQuery(conn, query, { signals: { rhythm: true } });
      const ev = await conn.send("Runtime.evaluate", { expression: EXPR_PAGE, returnByValue: true });
      const v = (ev && ev.result && ev.result.value) || {};
      const t = await trace(portForExit(e)).catch(() => null);
      const place = footerPlace(v.footer);
      const where = place === null ? null : placeClass(place);
      const r = { ok: true, exit: e, ip: (t && t.ip) || null, typed: !!(typed && typed.ok), wall: !!v.wall, results: Number(v.organic) || 0, place, where, notUS: where === null ? null : where === "not-us" };
      if (where === "not-us") r.alert = "NOT IN THE US: the Google footer says " + place + " (exit " + e + ")";
      if (where === "check") r.check = "CHECK: " + place + " (exit " + e + "): the Google footer names no US state; look at the window";
      if (place === null) r.note = "footer place not found on the page";
      r.message = "Read on exit " + e + (r.ip ? " (ip " + r.ip + ")" : "") + ": wall " + (r.wall ? "YES" : "no") + ", " + r.results + " results, footer place " + (place || "not found");
      return r;
    } finally { try { if (conn.close) conn.close(); } catch {} }
  }
  async function close(e, s) {
    const c = check(e, s); if (c) return bad(c);
    const lock = readLock(e, s);
    if (!lock) return bad("not open");
    if (lock.by !== "panel") return bad("not started by the panel: left alone");
    if (!pidAlive(lock.pid)) { try { fs.rmSync(lockOf(e, s), { force: true }); } catch {} return { ok: true, message: profileName(e, s) + " was already closed" }; }
    if (!started.has(Number(lock.pid))) return bad("opened before the panel restarted: close that window by hand");
    started.delete(Number(lock.pid));
    kill(lock.pid);
    try { fs.rmSync(lockOf(e, s), { force: true }); } catch {}
    return { ok: true, message: "closed " + profileName(e, s) };
  }
  return { status, open, markWarm, testRead, close, ack, saveSettings, soundFile };
}

const ACTIONS = { "/api/open": "open", "/api/mark-warm": "markWarm", "/api/test-read": "testRead", "/api/close": "close" };
export async function startServer(panel, { port = 47600 } = {}) {
  const hostOk = (h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(h || ""));
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type) => { res.statusCode = code; res.setHeader("content-type", type || "application/json"); res.setHeader("cache-control", "no-store"); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      if (!hostOk(req.headers.host)) return send(403, { ok: false, error: "bad host" });
      if (req.method === "GET" && req.url === "/") return send(200, PAGE, "text/html; charset=utf-8");
      if (req.method === "GET" && req.url.startsWith("/sound/")) {
        let name = null; try { name = decodeURIComponent(req.url.slice(7)); } catch {}
        const buf = name === null ? null : panel.soundFile(name);
        return buf ? send(200, buf, "audio/wav") : send(404, { ok: false, error: "not found" });
      }
      if (req.method === "POST" && (req.url === "/api/settings" || req.url === "/api/ack")) {
        if (req.headers["x-requested-with"] !== "panel") return send(403, { ok: false, error: "bad request" });
        let b = ""; await new Promise((done) => { req.on("data", (d) => (b += d)); req.on("end", done); });
        let a = {}; try { a = JSON.parse(b || "{}"); } catch {}
        return send(200, req.url === "/api/ack" ? await panel.ack() : await panel.saveSettings(a));
      }
      if (req.method === "GET" && req.url === "/api/status") return send(200, await panel.status());
      if (req.method === "POST" && ACTIONS[req.url]) {
        if (req.headers["x-requested-with"] !== "panel") return send(403, { ok: false, error: "bad request" });
        let b = ""; await new Promise((done) => { req.on("data", (d) => (b += d)); req.on("end", done); });
        let a = {}; try { a = JSON.parse(b || "{}"); } catch {}
        return send(200, await panel[ACTIONS[req.url]](String(a.exit || ""), String(a.side || "")));
      }
      return send(404, { ok: false, error: "not found" });
    } catch (e) { return send(500, { ok: false, error: String(e && e.message || e) }); }
  });
  await new Promise((ok, bad) => { server.once("error", bad); server.listen(port, "127.0.0.1", ok); });
  const sockets = new Set(); server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  return { server, host: "127.0.0.1", port: server.address().port, stop: () => new Promise((ok) => { for (const s of sockets) s.destroy(); server.close(ok); }) };
}

const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + PANEL_TITLE + '</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
  ':root{--bg:#f6f7f8;--card:#fff;--line:#d9dde1;--text:#14171a;--text2:#46505a;--muted:#5f6b76;--accent:#1d4ed8;--red:#b3261e;--redbg:#fdecea}' +
  '*{box-sizing:border-box}body{margin:0;padding:24px;background:var(--bg);color:var(--text);font:16px/1.5 "Segoe UI",system-ui,sans-serif}' +
  'h1{font-size:24px;font-weight:600;margin:0 0 4px}p.sub{margin:0 0 24px;color:var(--text2)}' +
  '.exit{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin-bottom:16px}.exit.red{background:var(--redbg);border-color:var(--red)}' +
  '.head{display:flex;align-items:baseline;gap:16px;margin-bottom:12px}.head b{font-size:18px;font-weight:600}.tun{color:var(--text2)}.red .tun{color:var(--red);font-weight:600}' +
  '.cells{display:grid;grid-template-columns:1fr 1fr;gap:16px}.cell{border:1px solid var(--line);border-radius:4px;padding:12px;background:var(--card)}.cell.red{background:var(--redbg);border-color:var(--red)}' +
  '.cell{position:relative}body.alerting .cell.red::before{content:"";position:absolute;inset:0;background:var(--red);pointer-events:none;animation:pulse 1s ease-in-out infinite}#edge{display:none;position:fixed;inset:0;border:8px solid var(--red);pointer-events:none}body.alerting #edge{display:block;animation:pulse 1s ease-in-out infinite}@keyframes pulse{0%,100%{opacity:0}50%{opacity:.18}}body.alerting #edge{animation-name:pulse2}@keyframes pulse2{0%,100%{opacity:0}50%{opacity:1}}' +
  '.sound{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin-bottom:16px}.sound select{min-height:44px;font:inherit;padding:8px}.sound input[type=range]{width:160px}.sound .call{color:var(--red);font-weight:600}' +
  '.state{font-size:18px;font-weight:600;margin-bottom:4px}.red .state{color:var(--red)}.line{color:var(--text2);font-variant-numeric:tabular-nums}.tag{color:var(--muted)}' +
  '.btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}button{min-height:44px;padding:8px 16px;font:inherit;font-weight:600;border:1px solid var(--line);border-radius:4px;background:var(--card);color:var(--text);cursor:pointer}' +
  'button.main{background:var(--accent);border-color:var(--accent);color:#fff}button:disabled{color:var(--muted);cursor:default;opacity:.6}' +
  '#msg{position:sticky;bottom:0;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:12px 16px;min-height:48px;color:var(--text2)}#msg .alert{display:block;color:#fff;background:var(--red);padding:8px 12px;border-radius:4px;font-weight:600;margin-top:8px}#msg .check{display:block;color:#fff;background:#b45309;padding:8px 12px;border-radius:4px;font-weight:600;margin-top:8px}' +
  '</style></head><body><div id="edge"></div><h1>Omnikom profiles</h1><p class="sub">Open a profile, warm it by hand, do the robot check, then mark it warm. The list refreshes every 5 seconds.</p><div class="sound" id="snd"></div><div id="list"></div><div id="msg">Ready</div><script>' +
  'var WORDS={warm:"Warm","cold":"Cold (new)",worn:"Worn out","needs-check":"Needs the robot check",missing:"Not made yet"};' +
  'function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}' +
  'function when(v){return v?new Date(v).toLocaleString("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"never"}' +
  'function say(r){var m=document.getElementById("msg");m.textContent=r.message||r.error||"done";if(r.alert){m.appendChild(el("span","alert",r.alert))}else if(r.check){m.appendChild(el("span","check",r.check))}else if(r.ok===false){m.style.color="#b3261e"}else{m.style.color=""}}' +
  'function act(path,e,s){var m=document.getElementById("msg");m.style.color="";m.textContent="Working on "+e+"-"+s+"...";fetch(path,{method:"POST",headers:{"content-type":"application/json","x-requested-with":"panel"},body:JSON.stringify({exit:e,side:s})}).then(function(r){return r.json()}).then(function(r){say(r);load()}).catch(function(x){say({ok:false,error:String(x)})})}' +
  'function btn(label,path,e,s,off,main){var b=el("button",main?"main":"",label);b.disabled=!!off;b.onclick=function(){act(path,e,s)};return b}' +
  'function draw(st){var list=document.getElementById("list");list.textContent="";st.exits.forEach(function(x){var bad=!x.up||x.profiles.a.state==="needs-check"||x.profiles.b.state==="needs-check";var box=el("div","exit"+(bad?" red":""));var h=el("div","head");h.appendChild(el("b","","Exit "+x.exit));h.appendChild(el("span","tun",x.up?"Tunnel up (port "+x.port+")":"Tunnel down (port "+x.port+")"));box.appendChild(h);var cells=el("div","cells");["a","b"].forEach(function(s){var p=x.profiles[s];var c=el("div","cell"+(p.state==="needs-check"?" red":""));c.appendChild(el("div","state","Profile "+s+": "+WORDS[p.state]));' +
  'if(p.inUse)c.appendChild(el("div","line","In use by a run"));if(p.openInPanel)c.appendChild(el("div","line","Open in this window"));' +
  'c.appendChild(el("div","line","Warmed: "+when(p.warmedAt)));c.appendChild(el("div","line","Last used: "+when(p.lastUsedAt)));c.appendChild(el("div","line","Last wall: "+(p.lastWall?p.lastWall.kind+" at "+when(p.lastWall.at):"none")));' +
  'var bt=el("div","btns");bt.appendChild(btn("Open","/api/open",x.exit,s,!x.up||p.inUse||p.openInPanel,true));bt.appendChild(btn("Test read","/api/test-read",x.exit,s,!p.openInPanel));bt.appendChild(btn("Mark warm","/api/mark-warm",x.exit,s,p.state==="missing"||p.inUse));bt.appendChild(btn("Close","/api/close",x.exit,s,!p.openInPanel));c.appendChild(bt);cells.appendChild(c)});box.appendChild(cells);list.appendChild(box)})}' +
  'var snd=new Audio(),cfg={sound:"Ring01.wav",volume:0.4},names=[],built=false;' +
  'function post(p,o){return fetch(p,{method:"POST",headers:{"content-type":"application/json","x-requested-with":"panel"},body:JSON.stringify(o||{})}).then(function(r){return r.json()})}' +
  'function play(){if(!snd.paused&&!snd.ended)return;snd.src="/sound/"+encodeURIComponent(cfg.sound);snd.volume=cfg.volume;var q=snd.play();if(q&&q.catch)q.catch(function(){})}' +
  'function save(){post("/api/settings",{sound:cfg.sound,volume:cfg.volume})}' +
  'function drawSound(st){var box=document.getElementById("snd");if(!built||names.join("|")!==st.sounds.join("|")){built=true;names=st.sounds;box.textContent="";box.appendChild(el("label","","Sound "));var sel=el("select");sel.id="sel";names.forEach(function(n){var o=el("option","",n.replace(/\.wav$/,""));o.value=n;sel.appendChild(o)});sel.onchange=function(){cfg.sound=sel.value;save()};box.appendChild(sel);var vol=el("input");vol.type="range";vol.min="0";vol.max="100";vol.id="vol";vol.oninput=function(){cfg.volume=vol.value/100;snd.volume=cfg.volume};vol.onchange=save;box.appendChild(el("label","","Volume"));box.appendChild(vol);var t=el("button","","Test");t.onclick=function(){snd.pause();play()};box.appendChild(t);var h=el("button","","I\'m here");h.id="here";h.onclick=function(){snd.pause();post("/api/ack").then(load)};box.appendChild(h);box.appendChild(el("span","call","")).id="callmsg"}' +
  'cfg.sound=st.alert.sound;cfg.volume=st.alert.volume;var s=document.getElementById("sel"),v=document.getElementById("vol");if(s&&document.activeElement!==s)s.value=cfg.sound;if(v&&document.activeElement!==v)v.value=Math.round(cfg.volume*100);document.getElementById("here").disabled=!st.alert.on||st.alert.acked;document.getElementById("callmsg").textContent=st.alert.on?(st.alert.acked?"You are here; red rows still need the check":"A profile needs the robot check"):"";document.body.className=st.alert.on&&!st.alert.acked?"alerting":"";if(st.alert.ring)play()}' +
'function load(){fetch("/api/status").then(function(r){return r.json()}).then(function(st){draw(st);drawSound(st)}).catch(function(){document.getElementById("msg").textContent="The panel server does not answer"})}' +
  'load();setInterval(load,5000);</script></body></html>';
