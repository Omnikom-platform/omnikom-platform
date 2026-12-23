// lib-snapwall.mjs: a site that answers a wall is never a DONE snapshot (BROWSE-LIKE-A-PERSON SNAPWALL; owner priority 1 via HEAD 2026-12-13 04:52).
// wallOf: is this answer a wall? 403/429/503, or a 200 page that is a wall page (Cloudflare "Access denied", "Attention Required", "Just a moment", a captcha).
// snapshotWalled / walledNewest: is a saved snapshot a wall (new shape: _site.json.walled; old shape: the home page status 403/429/503)? latestComplete skips it,
//   lib-pipeline notCurrent refuses evidence that points at it, checker-rules says BLOCKED: ... WALLED.
// pathsFor / gateRead: the read order for the home page: plain, then (US client) each US exit by curl socks 1081..1085, then the warm pool's Edge on the US exit,
//   then the laptop's own Edge with no proxy. The first answer that is no wall reads the whole site; none = WALLED with every path and status.
// readTab: one browser read. "Just a moment" is a wall ONLY if it is still there after a bounded wait (30 s); then clearWall once (a checkbox is ticked, a grid never solved).
// psiWalled: a PageSpeed run whose own browser saw a wall (NOT_HTML, or the main document answered 403/429/503).
// realReaders: the real plain-socks-Edge readers (a test passes its own through PEWP_SNAPWALL_SEAM). A browser read keeps the browser's own user agent.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { WALL_CODES, snapshotWalled, wallLine, readJson } from "./lib-main.mjs";   // live-target.mjs reads them from state.mjs (a protected test copies only a fixed list of helpers)
export { WALL_CODES, snapshotWalled, wallLine };
export const US_PORTS = [1081, 1082, 1083, 1084, 1085];
const textOf = (b) => (b == null ? "" : Buffer.isBuffer(b) ? b.toString("utf8") : String(b));
const CHALLENGE_TITLE = /^\s*(just a moment|checking your browser)/i;
const WALL_TITLE = /^\s*(just a moment|attention required|access denied|are you a robot|security check|verify you are human|checking your browser)/i;
const WALL_TEXT = /Access denied by Cloudflare|Checking your browser before|g-recaptcha|h-captcha|cf-turnstile|captcha-delivery|cf-chl-|Please complete the security check/i;

// NAMED RULE CLOUDFLARE_LOCAL_EDGE (lib-browse-guard.mjs holds its words): a wall that is Cloudflare's is re-read ONLY by the laptop's own Edge, never by a US exit.
const CLOUDFLARE = /cloudflare|cf-chl|cf-ray|just a moment|attention required/i;
export const isCloudflare = ({ headers, text } = {}) => /cloudflare/i.test(String(headers?.server || "")) || CLOUDFLARE.test(String(text || ""));
export function wallOf({ status, body, headers } = {}) {
  const w = wallBase({ status, body });
  return w && { ...w, cloudflare: isCloudflare({ headers, text: textOf(body).slice(0, 4000) }) };
}
function wallBase({ status, body } = {}) {
  const text = textOf(body), st = Number(status);
  if (WALL_CODES.has(st)) return { status: st, kind: "status", text: text.slice(0, 120) };
  if (st >= 200 && st < 300) {
    const title = (text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
    if (WALL_TITLE.test(title)) return { status: st, kind: CHALLENGE_TITLE.test(title) ? "challenge" : "page", text: text.slice(0, 120) };
    if (text.length < 20000 && WALL_TEXT.test(text)) return { status: st, kind: "page", text: text.slice(0, 120) };
  }
  return null;
}

export function walledNewest(snapshotsDir, fsx = fs) {
  let names = [];
  try { names = fsx.readdirSync(snapshotsDir).filter((x) => /^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(x)).sort().reverse(); } catch { return null; }
  for (const d of names) {
    const dir = path.join(snapshotsDir, d);
    if (!readJson(path.join(dir, "_site.json"), fsx)) continue;
    const w = snapshotWalled(dir, fsx);
    return w ? { dir, ...w } : null;   // only the newest snapshot counts
  }
  return null;
}
// the evidence file snapshots/latest.json names a snapshot dir: walled, or not
export function evidenceWalled(file, fsx = fs) {
  if (path.basename(file) !== "latest.json" || path.basename(path.dirname(file)) !== "snapshots") return null;
  const j = readJson(file, fsx);
  return j && typeof j.dir === "string" ? snapshotWalled(j.dir, fsx) : null;
}
// a JSON array of rows that were ALL blocked or errored holds no result (captures/local/citations.json with every row BLOCKED)
export function allRowsBlocked(file, fsx = fs) {
  const j = readJson(file, fsx);
  if (!Array.isArray(j) || !j.length) return false;
  return j.every((r) => r && typeof r === "object" && /^(BLOCKED|ERROR|ERRORED|FAILED)$/i.test(String(r.status ?? r.state ?? "")));
}


// THE READ ORDER of a client's own site, in one place (owner 2026-12-13 05:07/05:08 via HEAD): the plain request is the cheap first try. The laptop's real Edge with NO proxy comes next, because the US exits are
// DATACENTER addresses that the client's firewall denies (a real Edge on the US exit is denied too); the laptop's own address passes the "Just a moment" check and loads the real page. The US exits (curl by socks
// 1081..1085, then the warm Edge on the US exit) are only the FALLBACK, for a US client. A walled answer is never written as the page.
export const pathsFor = (country, wall) => (/^US$/i.test(String(country || "")) && !wall?.cloudflare ? ["plain", "laptop-edge", ...US_PORTS.map((p) => "socks:" + p), "us-edge"] : ["plain", "laptop-edge"]);   // wall?.cloudflare: CLOUDFLARE_LOCAL_EDGE, no US exit

// One read by one path -> { status, headers, body: Buffer, error? } (the readers object: plain, socks, usEdge, laptopEdge, close?)
export async function readBy(readers, p, url) {
  let r;
  try {
    r = p === "plain" ? await readers.plain(url) : p.startsWith("socks:") ? await readers.socks(url, Number(p.slice(6))) : p === "us-edge" ? await readers.usEdge(url) : await readers.laptopEdge(url);
  } catch (e) { return { error: String(e.message || e).slice(0, 200) }; }
  if (!r) return { error: "no answer" };
  return { ...r, body: r.body == null ? undefined : Buffer.isBuffer(r.body) ? r.body : Buffer.from(String(r.body)) };
}

// One browser read. io: { navigate(), look() -> { status, title, text }, clearWall() -> { cleared }, fetchText() -> { status, headers, text }, sleep(ms) }
export async function readTab(io, { waitMs = 30000, pollMs = 1000 } = {}) {
  await io.navigate();
  // Cloudflare's challenge page answers 403 and a real Edge keeps that navigation status after the page clears: judge the title (the challenge marker), not the status; a page with no wall marker is read at 200 and re-checked by fetchText
  const wallNow = async () => {
    const v = await io.look(), challenge = CHALLENGE_TITLE.test(v.title || "");
    const st = challenge ? (v.status || 403) : WALL_CODES.has(Number(v.status)) ? 200 : (v.status || 200);
    const w = wallOf({ status: st, body: "<title>" + (v.title || "") + "</title>" + (v.text || "") });
    return { v, w: challenge && w ? { ...w, kind: "challenge", cloudflare: true } : w };
  };
  let { v, w } = await wallNow(), waited = 0;
  while (w && w.kind === "challenge" && waited < waitMs) { await io.sleep(pollMs); waited += pollMs; ({ v, w } = await wallNow()); }   // a challenge that clears by itself is no wall
  if (w) {
    const c = await io.clearWall();   // a checkbox is ticked, a hard refresh and one tab restart; an image grid is never solved
    if (c && c.cleared) ({ v, w } = await wallNow());
    if (w) return { walled: true, status: w.status, wall: w, text: w.text, cleared: c };
  }
  const f = await io.fetchText();
  const body = Buffer.from(String(f.text ?? ""));
  const w2 = wallOf({ status: f.status, body });
  if (w2) return { walled: true, status: w2.status, wall: w2, text: w2.text };
  return { status: f.status, headers: f.headers || {}, body, ttfbMs: 0 };
}

export function psiWalled(body) {
  const lh = body && body.lighthouseResult;
  if (lh?.runtimeError?.code === "NOT_HTML") return { status: "NOT_HTML", why: "PageSpeed's browser was served something that is not a page (" + String(lh.runtimeError.message || "").slice(0, 100) + ")" };
  const first = lh?.audits?.["network-requests"]?.details?.items?.[0];
  if (first && WALL_CODES.has(Number(first.statusCode))) return { status: Number(first.statusCode), why: "the main document answered " + first.statusCode };
  return null;
}

// ---------------------------------------------------------------- the real readers (never reached by a test: PEWP_SNAPWALL_SEAM replaces them)
const run = (cmd, args, ms) => new Promise((resolve) => execFile(cmd, args, { encoding: "buffer", timeout: ms, maxBuffer: 30 * 1024 * 1024, windowsHide: true }, (err, stdout) => resolve({ err, stdout })));
async function socksCurl(url, port, ua) {
  const { err, stdout } = await run("curl.exe", ["-s", "-i", "--compressed", "-m", "45", "--socks5-hostname", "127.0.0.1:" + port, "-A", ua, url], 50000);
  if (err || !stdout || !stdout.length) return { error: "curl by socks " + port + " failed: " + String(err?.code || err?.message || "no output").slice(0, 80) };
  const cut = stdout.indexOf("\r\n\r\n"), head = stdout.subarray(0, cut < 0 ? stdout.length : cut).toString("latin1").split(/\r\n/);
  const status = Number((head[0].match(/HTTP\/[\d.]+ (\d+)/) || [])[1]) || 0;
  const headers = Object.fromEntries(head.slice(1).map((l) => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()] : null; }).filter(Boolean));
  return { status, headers, body: cut < 0 ? Buffer.alloc(0) : stdout.subarray(cut + 4) };
}
// a browser session: one Edge, one tab, many reads (a new Edge per request would take minutes)
function tabIo(conn, url, wallIo, recoverWall) {
  const ev = async (expr) => { const r = await conn.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : null; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    navigate: async () => {
      await conn.send("Page.navigate", { url });
      for (let i = 0; i < 40; i++) { await sleep(500); const s = await ev("location.href + '|' + document.readyState"); if (s && !/^about:blank/.test(s) && !/\|loading$/.test(s)) break; }
    },
    look: async () => { const s = await ev("JSON.stringify({t:document.title,x:(document.body?document.body.innerText:'').slice(0,2000),s:(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0})"); const o = JSON.parse(s || "{}"); return { status: o.s || 200, title: o.t || "", text: o.x || "" }; },
    clearWall: () => recoverWall(wallIo(conn, url)).catch(() => ({ cleared: false })),
    fetchText: async () => (await ev("fetch(" + JSON.stringify(url) + ",{credentials:'include'}).then(async (r)=>({status:r.status,headers:Object.fromEntries(r.headers.entries()),text:await r.text()})).catch((e)=>({status:0,headers:{},text:'',error:String(e)}))")) || { status: 0, text: "" },
    sleep,
  };
}
function sessionReader(open) {
  let s = null;
  return {
    read: async (url) => {
      s ||= open();
      const ses = await s;
      if (ses.error) return { error: ses.error };
      const r = await readTab(tabIo(ses.conn, url, ses.wallIoFor, ses.recoverWall));
      return r.walled ? { status: r.status, headers: {}, body: Buffer.from(String(r.text || "")) } : r;
    },
    close: async () => { if (s) { const ses = await s.catch(() => null); if (ses && ses.close) await ses.close(); } },
  };
}
export function realReaders({ ua }) {
  const noEdge = process.env.PEWP_NO_REAL_EDGE === "1";
  const here = path.dirname(fileURLToPath(import.meta.url));
  const collector = (f) => pathToFileURL(path.join(here, "..", "collector", "src", f)).href;
  const us = sessionReader(async () => {
    if (noEdge) return { error: "no real Edge in a test" };
    const mod = await import(collector("us-browser-reader.mjs"));
    const { portForExit } = await import(collector("exits.mjs"));
    const { recoverWall } = await import("./lib-wall-io.mjs");
    let ready, fail, end; const connP = new Promise((a, b) => { ready = a; fail = b; }); const done = new Promise((a) => { end = a; });
    const running = mod.withWarmEdge({ socksPort: portForExit("us") }, async (conn) => { ready(conn); await done; return {}; }).catch((e) => fail(e));
    let conn; try { conn = await connP; } catch (e) { return { error: "warm Edge on the US exit: " + String(e.message || e).slice(0, 160) }; }
    return { conn, wallIoFor: mod.wallIoFor, recoverWall, close: async () => { end(); await running; } };
  });
  const laptop = sessionReader(async () => {
    if (noEdge) return { error: "no real Edge in a test" };
    const d = await import("./direct-browser.mjs"), { connect } = await import("./vantage.mjs"), { recoverWall } = await import("./lib-wall-io.mjs");
    const mod = await import(collector("us-browser-reader.mjs"));
    // the debug Edge on 9333 when it is open (the laptop's own address, no proxy): our own new tab only, and only that tab is closed; the browser is never closed or changed. Else the direct browser (a kept profile, seeded, no proxy).
    const io = d.realIo();
    let port = null, opened = false;
    try { await (await fetch("http://127.0.0.1:9333/json/version", { signal: AbortSignal.timeout(3000) })).json(); port = 9333; } catch {}
    if (!port) port = await d.directPort(io);
    if (!port) { opened = true; await d.openBrowser(io); port = await d.directPort(io); }
    if (!port) return { error: "the laptop's own Edge (no proxy) could not be opened" };
    const c = await connect(port), { targetId } = await c.send("Target.createTarget", { url: "about:blank" }), { sessionId } = await c.send("Target.attachToTarget", { targetId, flatten: true });
    const conn = { send: (m, p) => c.send(m, p || {}, sessionId) };
    return { conn, wallIoFor: mod.wallIoFor, recoverWall, close: async () => { try { await c.send("Target.closeTarget", { targetId }); } catch {} c.close(); if (opened) { try { await d.closeBrowser(io); } catch {} } } };   // a browser this reader opened is closed with it (the owner saw an empty window stay for an hour, 2026-12-23); one that was open stays
  });
  return {
    plain: null,   // snapshot-site.mjs reads plain itself (its polite fetch with the gap and the 429 allowance)
    socks: (url, port) => socksCurl(url, port, ua),
    usEdge: (url) => us.read(url),
    laptopEdge: (url) => laptop.read(url),
    close: async () => { await us.close(); await laptop.close(); },
  };
}
