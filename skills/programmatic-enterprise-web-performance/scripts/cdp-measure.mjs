// Browser half of snapshot-site.mjs: drives a real headless Chrome over the DevTools protocol (Node's
// built-in WebSocket, no installs) and measures one page the way a lab test does: phone screen, slow
// network and 4x slower CPU applied, cache off. Returns lab vitals (LCP, CLS, TBT, FCP, TTFB), every
// network request (status, type, bytes, host), console errors, any 429, and a summary of the rendered
// page (title, meta, headings, images, links, structured data, forms, iframes, accessibility basics).
// Read-only: it loads pages, never clicks, types or submits.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { spawnBrowser } from "./lib-browser-profile.mjs";
import { chromeExe } from "./lib-main.mjs";   // CHROME-SWAP: Google Chrome, never Edge

const CHROME = (() => { try { return chromeExe(); } catch { return ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p)); } })();   // Windows Chrome or CHROME_PATH, else Linux/mac Chrome; never Edge
export const CHROME_PATH = CHROME;

export const PROFILES = {
  // Lighthouse's mobile preset values (slow 4G, 4x CPU), applied in the browser rather than simulated.
  mobile: { width: 412, height: 823, dpr: 1.75, mobile: true, latency: 150, down: (1.6 * 1024 * 1024) / 8, up: (750 * 1024) / 8, cpu: 4 },
  desktop: { width: 1350, height: 940, dpr: 1, mobile: false, latency: 40, down: (10 * 1024 * 1024) / 8, up: (10 * 1024 * 1024) / 8, cpu: 1 },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A dead browser's profile folder: its process may still hold handles on the folder's files (a signal can lag the exit code by 120 s under load, PROC-C3-SIGNAL-MEASURE),
// so removal retries EBUSY/EPERM/ENOTEMPTY until the folder is gone or the limit passes, then names the folder (stderr and the return value). Synchronous: it also runs in process.on("exit").
export const PROFILE_REMOVE_LIMIT_MS = 120000;
// The exit path (process.on("exit"), a signal) runs synchronously in a dying process, and its parent may wait a bounded time for it (heavy.mjs, the train):
// it retries only 10 s, then names the folder and ends (HEAD 20:23).
export const PROFILE_EXIT_REMOVE_LIMIT_MS = 10000;
// The exit path first waits for its own browser tree to be dead: the exit code is set (GetExitCodeProcess is not 259) AND the process has signalled
// (WaitForSingleObject on a SYNCHRONIZE handle; the kernel releases the file handles only at the signal), both inside ONE budget of at most 64 s
// (HEAD 21:41; HEAD 18:33: the longest measured exit code 42699 ms x 1.5). Only then it removes the folder.
export const PROFILE_EXIT_WAIT_LIMIT_MS = 64000;
// How long a RUNNING browser has to write DevToolsActivePort (UNIFY fix "sm", 2026-12-21: GitHub's runner failed case a of test-browser-leftovers at exactly 10 s,
// "Chrome did not open its DevTools port", a cold Chrome on a busy runner; the wait was a fixed 10 s). A browser that has ENDED is not waited for: it fails at once with its exit code.
export const DEVTOOLS_PORT_WAIT_MS = 60000;
// The ONE test seam (set by test-browser-leftovers.mjs only): PEWP_TEST_EXIT_WAIT_PID=<pid[,pid]> adds pids to what the exit path waits for;
// an entry <pid>:<ms> also holds that pid's signal for <ms> after the wait starts (a pid with an exit code that has not signalled yet). Off when unset.
function seamEntries() {
  return String(process.env.PEWP_TEST_EXIT_WAIT_PID ?? "").split(",").map((s) => s.trim().split(":")).map(([p, h]) => [Number(p), Number(h ?? 0)])
    .filter(([p, h]) => Number.isInteger(p) && p > 0 && Number.isFinite(h) && h >= 0);
}
export function exitWaitPids(pids) {
  return [...new Set([...pids, ...seamEntries().map(([p]) => p)])];
}
// Waits up to limitMs from the call (powershell's start included), in ONE powershell call, until every pid has an exit code (not 259) and has signalled. Windows only (POSIX: nothing left).
// Returns { left: [{ pid, code }] for each pid not dead and signalled in time (code 259 = still running), signalMs: the slowest signal seen, or null,
// exitCodeMs: when the last pid that got an exit code got it (ms from the start of the wait), or null }.
export function waitTreeDeadDetail(pids, limitMs) {
  if (process.platform !== "win32" || !pids.length) return { left: [], signalMs: null, exitCodeMs: null };
  const start = Date.now(); // the ONE budget starts here: powershell's own start and Add-Type count inside limitMs (HEAD 23:05: 4-7 s over 64 s measured)
  const holds = Object.fromEntries(seamEntries().filter(([, h]) => h > 0));
  const ps = [
    "Add-Type -Namespace W -Name K -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern IntPtr OpenProcess(uint a, bool i, int p); [DllImport(\"kernel32.dll\")] public static extern bool GetExitCodeProcess(IntPtr h, out uint c); [DllImport(\"kernel32.dll\")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);'",
    `$t0 = [DateTimeOffset]::FromUnixTimeMilliseconds(${start}).UtcDateTime; $end = $t0.AddMilliseconds(${Number(limitMs)}); $h = @{}; $sig = @{}; $hold = ConvertFrom-Json '${JSON.stringify(holds)}'`,
    `foreach ($p in @(${pids.map(Number).join(",")})) { $x = [W.K]::OpenProcess(0x101000, $false, [int]$p); if ($x -ne [IntPtr]::Zero) { $h[$p] = $x } }`,
    "$ec = @{}", "while ($true) { $left = @(); $ms = ([DateTime]::UtcNow - $t0).TotalMilliseconds",
    "  foreach ($k in @($h.Keys)) { if ($sig.ContainsKey($k)) { continue }; [uint32]$c = 0; [void][W.K]::GetExitCodeProcess($h[$k], [ref]$c); if ($c -ne 259 -and -not $ec.ContainsKey($k)) { $ec[$k] = [int]$ms }",
    "    $held = $hold.PSObject.Properties[[string]$k]; $isHeld = ($held -and $ms -lt [double]$held.Value)",
    "    if ($c -ne 259 -and -not $isHeld -and [W.K]::WaitForSingleObject($h[$k], 0) -eq 0) { $sig[$k] = [int]$ms } else { $left += ('' + $k + ':' + $c) } }",
    "  if ($left.Count -eq 0 -or [DateTime]::UtcNow -ge $end) { break }; Start-Sleep -Milliseconds 100 }",
    "$ecm = 0; foreach ($v in $ec.Values) { if ($v -gt $ecm) { $ecm = $v } }", "$slow = 0; foreach ($v in $sig.Values) { if ($v -gt $slow) { $slow = $v } }",
    "Write-Output ('LEFT ' + ($left -join ',')); Write-Output ('SIGMS ' + $slow); Write-Output ('ECMS ' + $ecm)",
  ].join("\n");
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")],
    { encoding: "utf8", timeout: Math.max(Number(limitMs) + 1000, 30000), windowsHide: true }); // a hang guard; a probe with limit 0 still gets its one pass
  const m = /LEFT ([\d:,]*)/.exec(String(r.stdout));
  if (!m) return { left: pids.map((pid) => ({ pid, code: 259 })), signalMs: null, exitCodeMs: null }; // the probe did not answer: never report "dead" without proof
  const left = m[1].split(",").filter(Boolean).map((e) => { const [pid, code] = e.split(":"); return { pid: Number(pid), code: Number(code) }; });
  const sm = /SIGMS (\d+)/.exec(String(r.stdout));
  const em = /ECMS (\d+)/.exec(String(r.stdout));
  return { left, signalMs: sm ? Number(sm[1]) : null, exitCodeMs: em ? Number(em[1]) : null };
}
// The pids of waitTreeDeadDetail that are not dead and signalled after up to limitMs.
export function waitTreeDead(pids, limitMs) { return waitTreeDeadDetail(pids, limitMs).left.map((e) => e.pid); }
export function imageOf(pid) {
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 10000, windowsHide: true });
  const m = /^"([^"]+)"/m.exec(String(r.stdout));
  return m ? m[1] : "unknown image";
}
export function removeProfileDir(dir, { limitMs = PROFILE_REMOVE_LIMIT_MS, delayMs = 200 } = {}) {
  const end = Date.now() + limitMs;
  let code = "UNKNOWN";
  for (;;) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return null; }
    catch (e) {
      code = e?.code ?? "UNKNOWN";
      if (!["EBUSY", "EPERM", "ENOTEMPTY"].includes(code) || Date.now() >= end) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
    }
  }
  const left = `profile folder left: ${dir} (${code})`;
  process.stderr.write(left + "\n");
  return left;
}

export async function launchBrowser() {
  if (!CHROME) throw new Error("no Chrome or Edge found (set CHROME_PATH)");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-chrome-"));
  // spawnBrowser seeds the new profile's Local State first: a fresh profile otherwise makes the browser try the Windows account with an empty password (lib-browser-profile.mjs)
  const proc = spawnBrowser({ exe: CHROME, dir, args: ["--headless=new", "--remote-debugging-port=0", "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--mute-audio", "about:blank"],
    options: { stdio: "ignore", windowsHide: true, detached: process.platform !== "win32" }, job: true }); // Windows: inside a kill-on-close job object (lib-browser-job.mjs), so an orphan the tree kill cannot reach ends too. POSIX: its own process group, as run-group.mjs does, so killTree can stop every helper
  // Chrome may hold its profile files after it exits: removeProfileDir retries up to 120 s (10 s on the exit path), then names the folder.
  const removeDir = () => { removeProfileDir(dir); };
  let startError = null;
  proc.on("error", (e) => { startError = e; }); // a start failure (ENOENT, EACCES) shows as "no DevTools port" below, never as an unhandled error event; it ends the wait at once
  // The whole browser tree goes on every path (2026-11-01: 149 pewp-chrome-* profiles were left in %TEMP%; proc.kill()
  // stops only the browser process on Windows, its children keep the profile locked, so removeDir failed silently).
  // A process.on("exit") guard stops the tree and removes the profile if this process ends without close() (an error,
  // process.exit, Ctrl-C); a hard kill runs no handler, and the machine reaper (~/.claude/hooks/reap-orphans.mjs)
  // stops an orphaned pewp-chrome-* browser on its next pass.
  // Returns the pids taskkill named (the first "PID n" of each SUCCESS or ERROR line) plus the started pid; never by name. POSIX: [].
  let killRaw = ""; // taskkill's own lines (stdout and stderr) of the exit-path kill, for the "exit phases" line
  const killTree = () => {
    if (process.platform === "win32") {
      if (proc.exitCode !== null || proc.signalCode !== null) return [];
      const r = spawnSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], { encoding: "utf8", timeout: 10000, windowsHide: true });
      killRaw = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
      const named = String(r.stdout ?? "").split(/\r?\n/).filter((l) => /^(SUCCESS|ERROR)/.test(l)).map((l) => /PID (\d+)/.exec(l)?.[1]).filter(Boolean).map(Number);
      return [...new Set([proc.pid, ...named])];
    } else { // POSIX: the whole group (helpers outlive the main pid and keep writing into the profile); run-group.mjs does the same
      try { process.kill(-proc.pid, "SIGKILL"); } catch { try { proc.kill("SIGKILL"); } catch {} }
    }
    return [];
  };
  // Exit path: kill OWN tree, wait for exit code and signal (64 s in all), remove the folder (10 s), name what is left. Runs once.
  let exited = false;
  const onExit = () => {
    if (exited) return;
    exited = true;
    const t0 = Date.now();
    const killed = killTree();
    const t1 = Date.now();
    const { left, signalMs, exitCodeMs } = waitTreeDeadDetail(exitWaitPids(killed), PROFILE_EXIT_WAIT_LIMIT_MS);
    const t2 = Date.now();
    if (signalMs !== null) process.stderr.write(`browser tree signalled: slowest pid ${signalMs} ms after the kill\n`);
    removeProfileDir(dir, { limitMs: PROFILE_EXIT_REMOVE_LIMIT_MS });
    const t3 = Date.now();
    const rawLines = killRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const notes = [];
    for (const { pid, code } of left) {
      process.stderr.write(`browser process left: PID ${pid} ${imageOf(pid)} (exit code ${code}, not signalled after ${PROFILE_EXIT_WAIT_LIMIT_MS / 1000} s)\n`);
      const tk = rawLines.find((l) => new RegExp(`process with PID ${pid}\\b`).test(l));
      notes.push(killed.includes(pid) ? `PID ${pid} in the kill list, taskkill: ${tk ?? "no line for it"}` : `PID ${pid} not in the kill list${tk ? `, taskkill: ${tk}` : ""}`);
    }
    const t4 = Date.now();
    // Information only (HEAD 22:35): the phase times of this exit path, and per pid left the kill-list fact with taskkill's line.
    process.stderr.write(`exit phases (ms): kill ${t1 - t0}, exit-code wait ${exitCodeMs ?? "n/a"}, signal wait ${signalMs ?? "n/a"} (both of the wait of ${t2 - t1}), folder retry ${t3 - t2}, listing ${t4 - t3}; pids left: ${notes.join(" | ") || "none"}\n`);
  };
  const onSignal = (sig) => { onExit(); if (process.listenerCount(sig) === 0) process.exit(sig === "SIGTERM" ? 143 : 130); };
  process.on("exit", onExit);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const unguard = () => { process.off("exit", onExit); process.off("SIGINT", onSignal); process.off("SIGTERM", onSignal); };
  const giveUp = async (msg) => { killTree(); await sleep(300); removeDir(); unguard(); throw new Error(msg); };
  let port;
  // DEVTOOLS_PORT_WAIT_MS (60 s) for the browser to write its port; while the job holder is still starting (powershell, 2 to 10 s under load) the wait has not begun, at most 120 s in all.
  // A browser that ENDED without a port fails at once (no waiting out the clock), naming its exit code; one that is still running at the limit says so.
  const inJob = proc.job !== undefined, startedAt = Date.now();
  let until = Date.now() + DEVTOOLS_PORT_WAIT_MS;
  while (!port && Date.now() < until) {
    await sleep(100);
    try { port = fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0].trim(); } catch {}
    if (!port && inJob && !proc.job && proc.exitCode === null) until = Math.min(Date.now() + DEVTOOLS_PORT_WAIT_MS, startedAt + 120000);
    if (!port && inJob && proc.exitCode !== null) await giveUp(`the job holder ended before the browser opened its DevTools port (exit ${proc.exitCode}${proc.holderErr ? ", " + proc.holderErr.trim().slice(0, 200) : ""})`);
    if (!port && !inJob && (proc.exitCode !== null || proc.signalCode !== null || startError)) break;
  }
  if (!port) {
    // the message stays one fixed text (test-reports.mjs reads it whole); what happened goes to stderr
    process.stderr.write(`browser start: no DevTools port after ${Date.now() - startedAt} ms; ${startError ? "the browser did not start (" + (startError.code ?? startError.message) + ")" : proc.exitCode !== null || proc.signalCode !== null ? "the browser had ended (" + (proc.signalCode ? "signal " + proc.signalCode : "exit " + proc.exitCode) + ")" : "the browser was still running"}\n`);
    await giveUp("Chrome did not open its DevTools port");
  }
  // The handshake is bounded too (every Chrome command has a time limit; so does opening the connection).
  let ver;
  try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(15000) })).json(); }
  catch (e) { await giveUp(`Chrome did not answer /json/version within 15 s (${e.message})`); }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  let opened = true;
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("DevTools socket did not open within 15 s")), 15000);
    ws.onopen = () => { clearTimeout(t); res(); };
    ws.onerror = () => { clearTimeout(t); rej(new Error("DevTools socket failed")); };
  }).catch((e) => { opened = e.message; });
  if (opened !== true) { try { ws.close(); } catch {} await giveUp(opened); }
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (m) => {
    let msg;
    try { msg = JSON.parse(typeof m.data === "string" ? m.data : Buffer.from(m.data).toString("utf8")); } catch { return; } // one unreadable frame is dropped, not a crash
    if (!msg) return;
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(`${msg.error.message}`)) : res(msg.result);
    } else if (msg.method) for (const l of listeners) l(msg);
  };
  // Nothing may wait forever: every command has a time limit, and a dropped connection fails everything pending.
  let dead = null;
  const HOLDER_MSG = "Chrome exited or its job holder ended (the job closes with the holder, so the browser ends with it)";
  const failAll = (why) => { if (dead !== HOLDER_MSG) dead = why; for (const [, p] of pending) p.rej(new Error(dead)); pending.clear(); };
  ws.onclose = () => failAll("Chrome connection closed");
  ws.onerror = () => failAll("Chrome connection error");
  proc.on("exit", () => failAll(inJob ? HOLDER_MSG : "Chrome exited"));
  const send = (method, params = {}, sessionId, timeoutMs = 45000) => new Promise((res, rej) => {
    if (dead) return rej(new Error(dead));
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`Chrome did not answer ${method} within ${timeoutMs / 1000} s`)); }, timeoutMs);
    pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
    try { ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); } catch (e) { clearTimeout(timer); pending.delete(id); rej(e); }
  });
  const close = async () => {
    try { await send("Browser.close", {}, undefined, 5000); } catch {}
    try { ws.close(); } catch {}
    await sleep(500);
    killTree();
    await sleep(300);
    removeDir();
    unguard();
  };
  return { send, listeners, close, version: ver.Browser, userAgent: ver["User-Agent"], holderPid: inJob ? proc.pid : undefined }; // holderPid: the one pid to end (our own spawn)
}

// Installed before any page script runs; collects the paint and layout entries the page produces.
const OBSERVERS = `(() => {
  const s = window.__pewp = { lcp: null, lcpEl: null, lcpUrl: null, cls: 0, longtasks: [], fcp: null };
  let win = 0, winStart = 0, last = 0;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { s.lcp = e.startTime; s.lcpUrl = e.url || null;
    const el = e.element; s.lcpEl = el ? (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')) : null; } })
    .observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue;
    if (win && e.startTime - last < 1000 && e.startTime - winStart < 5000) win += e.value; else { win = e.value; winStart = e.startTime; }
    last = e.startTime; if (win > s.cls) s.cls = win; } }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) s.longtasks.push([e.startTime, e.duration]); })
    .observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') s.fcp = e.startTime; })
    .observe({ type: 'paint', buffered: true }); } catch {}
})();`;

// Runs in the page after it settles: what a crawler and an auditor need from the rendered page.
const SUMMARY = `(() => {
  const q = (s) => [...document.querySelectorAll(s)];
  const attr = (s, a) => { const e = document.querySelector(s); return e ? e.getAttribute(a) : null; };
  const text = (e) => (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim();
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return u; } };
  const host = location.hostname.replace(/^www\\./, '');
  const links = q('a[href]').map((a) => ({ href: abs(a.getAttribute('href')), text: text(a).slice(0, 80), rel: a.rel || '',
    named: !!(text(a) || a.getAttribute('aria-label') || a.querySelector('img[alt]:not([alt=""])')) }));
  const internal = links.filter((l) => { try { return new URL(l.href).hostname.replace(/^www\\./, '') === host; } catch { return false; } });
  const ld = q('script[type="application/ld+json"]').map((s) => { try { const j = JSON.parse(s.textContent); return { ok: true, types: [].concat(j).flatMap((x) => x['@graph'] ? x['@graph'].map((g) => g['@type']) : [x['@type']]).flat(), bytes: s.textContent.length, json: s.textContent.length < 20000 ? j : '(over 20 KB, not copied)' }; } catch (e) { return { ok: false, error: String(e).slice(0, 120), bytes: s.textContent.length }; } });
  const imgs = q('img');
  const labelled = (el) => !!(el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || !!el.closest('label') || !!el.getAttribute('aria-label') || !!el.getAttribute('aria-labelledby') || !!el.getAttribute('title');
  return {
    url: location.href, lang: document.documentElement.getAttribute('lang'), title: document.title,
    metaDescription: attr('meta[name="description"]', 'content'), canonical: attr('link[rel="canonical"]', 'href'),
    robotsMeta: q('meta[name="robots"],meta[name="googlebot"]').map((m) => m.name + ': ' + m.content),
    viewport: attr('meta[name="viewport"]', 'content'),
    hreflang: q('link[rel="alternate"][hreflang]').map((l) => l.hreflang + ' ' + l.href),
    og: Object.fromEntries(q('meta[property^="og:"],meta[name^="twitter:"]').map((m) => [m.getAttribute('property') || m.name, (m.content || '').slice(0, 200)])),
    headings: q('h1,h2,h3').slice(0, 60).map((h) => h.tagName + ' ' + text(h).slice(0, 120)),
    h1Count: q('h1').length, words: text(document.body || document.documentElement).split(' ').length,
    images: { count: imgs.length, missingAlt: imgs.filter((i) => !i.hasAttribute('alt')).length,
      noSize: imgs.filter((i) => !i.getAttribute('width') || !i.getAttribute('height')).length,
      lazy: imgs.filter((i) => i.loading === 'lazy').length,
      sample: imgs.slice(0, 40).map((i) => ({ src: (i.currentSrc || i.src || '').slice(0, 200), alt: i.getAttribute('alt'), w: i.getAttribute('width'), h: i.getAttribute('height'),
        loading: i.getAttribute('loading'), fetchpriority: i.getAttribute('fetchpriority'), natural: i.naturalWidth + 'x' + i.naturalHeight, shown: Math.round(i.getBoundingClientRect().width) + 'x' + Math.round(i.getBoundingClientRect().height) })) },
    links: { total: links.length, internal: internal.length, external: links.length - internal.length, unnamed: links.filter((l) => !l.named).length,
      nofollow: links.filter((l) => /nofollow/.test(l.rel)).length, internalSample: [...new Set(internal.map((l) => l.href))].slice(0, 80) },
    structuredData: ld,
    forms: q('form').map((f) => ({ action: f.getAttribute('action'), method: f.getAttribute('method'),
      fields: [...f.elements].filter((e) => e.name || e.id).slice(0, 25).map((e) => ({ tag: e.tagName.toLowerCase(), type: e.type, name: e.name || e.id, required: e.required, autocomplete: e.getAttribute('autocomplete'), labelled: labelled(e) })) })),
    unlabelledInputs: q('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea').filter((e) => !labelled(e)).length,
    unnamedButtons: q('button,[role=button]').filter((b) => !text(b) && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby') && !b.getAttribute('title')).length,
    landmarks: { header: q('header,[role=banner]').length, nav: q('nav,[role=navigation]').length, main: q('main,[role=main]').length, footer: q('footer,[role=contentinfo]').length },
    iframes: q('iframe').map((f) => ({ src: (f.src || '').slice(0, 160), title: f.title || null, w: f.getAttribute('width'), h: f.getAttribute('height'), loading: f.getAttribute('loading') })),
    videos: q('video').map((v) => ({ src: (v.currentSrc || '').slice(0, 160), autoplay: v.autoplay, muted: v.muted, poster: !!v.poster, w: v.getAttribute('width'), h: v.getAttribute('height') })),
    scripts: { inline: q('script:not([src])').length, external: q('script[src]').map((s) => s.src.slice(0, 200)) },
    fonts: [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')))],
    domNodes: document.getElementsByTagName('*').length, htmlBytes: document.documentElement.outerHTML.length,
  };
})()`;

export async function measurePage(browser, url, { profile = "mobile", timeoutMs = 60000, quietMs = 3000 } = {}) {
  const P = PROFILES[profile];
  const { send, listeners } = browser;
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const reqs = new Map();
  const errors = [];
  let loaded = false;
  let lastNet = Date.now();
  const on = (msg) => {
    if (msg.sessionId !== sessionId) return;
    const p = msg.params;
    switch (msg.method) {
      case "Network.requestWillBeSent":
        lastNet = Date.now();
        reqs.set(p.requestId, { url: p.request.url, method: p.request.method, type: p.type, start: p.timestamp, redirectedFrom: p.redirectResponse ? p.redirectResponse.status : undefined, done: false });
        break;
      case "Network.responseReceived": {
        const r = reqs.get(p.requestId); if (!r) break;
        Object.assign(r, { status: p.response.status, mime: p.response.mimeType, protocol: p.response.protocol, fromCache: p.response.fromDiskCache || p.response.fromServiceWorker,
          encoding: (p.response.headers["content-encoding"] || p.response.headers["Content-Encoding"] || "") || undefined,
          cacheControl: p.response.headers["cache-control"] || p.response.headers["Cache-Control"] });
        if (p.type === "Document" && !r.headers) r.headers = p.response.headers;
        lastNet = Date.now(); break;
      }
      case "Network.loadingFinished": { const r = reqs.get(p.requestId); if (r) { r.bytes = p.encodedDataLength; r.done = true; } lastNet = Date.now(); break; }
      case "Network.loadingFailed": { const r = reqs.get(p.requestId); if (r) { r.failed = p.errorText; r.blocked = p.blockedReason; r.done = true; } lastNet = Date.now(); break; }
      case "Page.loadEventFired": loaded = true; break;
      case "Runtime.exceptionThrown": errors.push({ kind: "exception", text: (p.exceptionDetails.exception?.description || p.exceptionDetails.text || "").slice(0, 300) }); break;
      case "Runtime.consoleAPICalled": if (p.type === "error") errors.push({ kind: "console.error", text: p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300) }); break;
      case "Log.entryAdded": if (p.entry.level === "error") errors.push({ kind: `log.${p.entry.source}`, text: `${p.entry.text} ${p.entry.url || ""}`.slice(0, 300) }); break;
    }
  };
  listeners.add(on);
  const t0 = Date.now();
  try {
    for (const d of ["Network.enable", "Page.enable", "Runtime.enable", "Log.enable"]) await send(d, {}, sessionId);
    await send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width: P.width, height: P.height, deviceScaleFactor: P.dpr, mobile: P.mobile }, sessionId);
    if (P.mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true }, sessionId);
    if (P.mobile) await send("Network.setUserAgentOverride", { userAgent: browser.userAgent.replace(/\(Windows[^)]*\)|\(Macintosh[^)]*\)|\(X11[^)]*\)/, "(Linux; Android 11; moto g power (2022))") + " Mobile" }, sessionId);
    await send("Network.emulateNetworkConditions", { offline: false, latency: P.latency, downloadThroughput: P.down, uploadThroughput: P.up }, sessionId);
    await send("Emulation.setCPUThrottlingRate", { rate: P.cpu }, sessionId);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVERS }, sessionId);
    await send("Page.navigate", { url }, sessionId);
    while (Date.now() - t0 < timeoutMs) {
      await sleep(250);
      const inflight = [...reqs.values()].filter((r) => !r.done).length;
      if (loaded && inflight <= 2 && Date.now() - lastNet > quietMs) break;
    }
    const timedOut = !loaded;
    await send("Emulation.setCPUThrottlingRate", { rate: 1 }, sessionId);
    const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true }, sessionId, 20000)).result.value;
    const v = await ev(`(() => { const s = window.__pewp || {}; const n = performance.getEntriesByType('navigation')[0] || {};
      const fcp = s.fcp || 0; const tbt = (s.longtasks || []).filter(([st]) => st >= fcp).reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
      return { lcpMs: s.lcp, lcpElement: s.lcpEl, lcpUrl: s.lcpUrl, cls: s.cls, tbtMs: Math.round(tbt), fcpMs: s.fcp, longTasks: (s.longtasks || []).length,
        ttfbMs: n.responseStart ? Math.round(n.responseStart - (n.startTime || 0)) : null, domContentLoadedMs: Math.round(n.domContentLoadedEventEnd || 0), loadMs: Math.round(n.loadEventEnd || 0) }; })()`);
    const page = await ev(SUMMARY);
    // Service workers the page registered (REF-013 needs them; a call inside a bundle is invisible to static reading).
    let serviceWorkers = [];
    try {
      serviceWorkers = (await send("Runtime.evaluate", { expression: "navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((rs) => rs.map((r) => ({ scope: r.scope, scriptURL: (r.active || r.waiting || r.installing || {}).scriptURL || null }))) : []", awaitPromise: true, returnByValue: true }, sessionId, 20000)).result.value || [];
    } catch {}
    const list = [...reqs.values()];
    const docHost = new URL(page.url).hostname.replace(/^www\./, "");
    const isThird = (u) => { try { const h = new URL(u).hostname.replace(/^www\./, ""); return !(h === docHost || h.endsWith("." + docHost)); } catch { return false; } };
    const byType = {};
    for (const r of list) { const k = r.type || "Other"; byType[k] = byType[k] || { count: 0, bytes: 0 }; byType[k].count++; byType[k].bytes += r.bytes || 0; }
    const thirdHosts = {};
    for (const r of list.filter((r) => isThird(r.url))) { const h = new URL(r.url).hostname; thirdHosts[h] = (thirdHosts[h] || 0) + (r.bytes || 0); }
    const doc = list.find((r) => r.type === "Document");
    return {
      url, finalUrl: page.url, profile, conditions: P, measuredAt: new Date().toISOString(), timedOut, wallMs: Date.now() - t0,
      vitals: v,
      document: doc ? { status: doc.status, protocol: doc.protocol, encoding: doc.encoding, bytes: doc.bytes, headers: doc.headers } : null,
      totals: { requests: list.length, bytes: list.reduce((a, r) => a + (r.bytes || 0), 0), thirdPartyRequests: list.filter((r) => isThird(r.url)).length,
        thirdPartyBytes: list.filter((r) => isThird(r.url)).reduce((a, r) => a + (r.bytes || 0), 0), byType, thirdPartyHosts: thirdHosts },
      status429: list.filter((r) => r.status === 429).map((r) => r.url),
      failed: list.filter((r) => r.failed || r.status >= 400).map((r) => ({ url: r.url.slice(0, 200), status: r.status, failed: r.failed, blocked: r.blocked })).slice(0, 60),
      uncompressedText: list.filter((r) => /Script|Stylesheet|Document|XHR|Fetch/.test(r.type || "") && r.status === 200 && !r.encoding && (r.bytes || 0) > 1400 && !r.fromCache).map((r) => r.url.slice(0, 200)).slice(0, 40),
      noCacheStatic: list.filter((r) => /Script|Stylesheet|Image|Font/.test(r.type || "") && r.status === 200 && !/max-age=[1-9]|immutable/.test(r.cacheControl || "")).map((r) => r.url.slice(0, 200)).slice(0, 40),
      // The 150 heaviest requests (the rest are counted in totals).
      requests: [...list].sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, 150).map((r) => ({ url: r.url.slice(0, 200), type: r.type, status: r.status, bytes: r.bytes, protocol: r.protocol, encoding: r.encoding, cache: r.cacheControl, third: isThird(r.url) })),
      requestsOmitted: Math.max(0, list.length - 150),
      errors: errors.slice(0, 50),
      page,
      serviceWorkers,
    };
  } finally {
    listeners.delete(on);
    try { await send("Target.closeTarget", { targetId }, undefined, 10000); } catch {}
  }
}
