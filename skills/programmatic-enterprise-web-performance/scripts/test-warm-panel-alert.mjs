// test-warm-panel-alert.mjs -- PANEL-ALERT: the call when a profile turns needs-check (ringtone, red pulse, window raised). Usage: node --import <netguard-import.mjs url> test-warm-panel-alert.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Fakes for the probe, trace, spawn, kill, the clock, the window raise and the Windows Media folder; the root is a temp folder. No sound, no window, no browser, no internet.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-warm-panel-alert.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const T0 = Date.UTC(2026, 11, 13, 20, 0, 0);
const GET = (port, url) => new Promise((ok) => { const r = http.request({ host: "127.0.0.1", port, path: url, method: "GET", headers: { host: "127.0.0.1:" + port } }, (res) => { const b = []; res.on("data", (d) => b.push(d)); res.on("end", () => ok({ status: res.statusCode, type: res.headers["content-type"], body: Buffer.concat(b) })); }); r.on("error", () => ok({ status: 0, body: Buffer.alloc(0) })); r.end(); });
const POST = (port, url, obj) => new Promise((ok) => { const s = JSON.stringify(obj); const r = http.request({ host: "127.0.0.1", port, path: url, method: "POST", headers: { host: "127.0.0.1:" + port, "x-requested-with": "panel", "content-type": "application/json", "content-length": Buffer.byteLength(s) } }, (res) => { const b = []; res.on("data", (d) => b.push(d)); res.on("end", () => ok({ status: res.statusCode, json: (() => { try { return JSON.parse(Buffer.concat(b).toString()); } catch { return null; } })() })); }); r.on("error", () => ok({ status: 0, json: null })); r.end(s); });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const panelM = await imp(dir, "lib-warm-panel.mjs");
  const poolM = await imp(dir, "lib-warm-pool.mjs");
  const NAME = poolM.profileName;
  const tmp = mkTmp("warmalert");
  let n = 0;
  try {
    const media = path.join(tmp, "Media"); fs.mkdirSync(media, { recursive: true });
    for (const f of ["Ring01.wav", "Ring02.wav", "Ring03.wav", "chimes.wav", "Windows Notify Calendar.wav", "secret.wav"]) fs.writeFileSync(path.join(media, f), "RIFF-" + f);
    const mkRoot = () => path.join(tmp, "r" + n++);
    const dirOf = (root, e, s) => path.join(root, NAME(e, s));
    const seed = (root, e, s, state) => writeFile(path.join(dirOf(root, e, s), "profile.json"), { state, exit: e, side: s });
    const settingsOf = (root) => path.join(root, "omnikom-warm-panel.json");
    function mk(root, over = {}) {
      const c = { t: T0, raised: [], spawned: [], kill: [] };
      const deps = { root, now: () => c.t, pidAlive: () => false, probe: async () => true, trace: async () => ({ ip: "1.2.3.4", loc: "US" }), spawnChrome: (exe, args) => { c.spawned.push(args); return { pid: 9001 }; }, kill: (p) => c.kill.push(p), raise: (title) => { c.raised.push(title); }, mediaDir: media, ...over };
      return { p: panelM.makeWarmPanel(deps), c };
    }
    const greenAll = (root) => { for (const e of ["us", "us2", "us3", "us4"]) for (const s of ["a", "b"]) seed(root, e, s, "warm"); };

    // (a) a profile turns needs-check: the call starts once
    { const root = mkRoot(); greenAll(root); const { p, c } = mk(root);
      const s0 = await p.status();
      check("(a) all green: no call, no raise", !(s0.alert && s0.alert.on) && !(s0.alert && s0.alert.ring) && c.raised.length === 0, JSON.stringify(s0.alert));
      seed(root, "us3", "a", "needs-check"); c.t += 5000;
      const s1 = await p.status();
      check("(a) a new needs-check starts the call: alert on, the ringtone is due", s1.alert && s1.alert.on === true && s1.alert.ring === true, JSON.stringify(s1.alert));
      check("(a) the server raises the panel window once, by its title", c.raised.length === 1 && /Omnikom profiles/.test(c.raised[0]), JSON.stringify(c.raised));
      c.t += 5000; await p.status();
      check("(a) the same red row does not raise the window again", c.raised.length === 1, JSON.stringify(c.raised));
      const log = fs.existsSync(path.join(root, "alerts.log")) ? fs.readFileSync(path.join(root, "alerts.log"), "utf8") : "";
      check("(a) alerts.log holds one line for the call", log.trim().split(/\r?\n/).filter(Boolean).length === 1 && /us3/.test(log), JSON.stringify(log)); }
    { const lib = fs.readFileSync(path.join(dir, "lib-warm-panel.mjs"), "utf8"), cli = fs.readFileSync(path.join(dir, "warm-panel.mjs"), "utf8");
      const ps = fs.existsSync(path.join(dir, "raise-window.ps1")) ? fs.readFileSync(path.join(dir, "raise-window.ps1"), "utf8") : "";
      const PAGE = (lib.match(/const PAGE = [\s\S]*$/) || [""])[0];
      check("(a) the page pulses red on the row and the page edge, one second period, opacity only", /@keyframes/.test(PAGE) && /\b1s\b/.test(PAGE) && /opacity/.test(PAGE) && /alerting/.test(PAGE), "css");
      check("(a) the real raise is a powershell -File call with a timeout; the script uses SetForegroundWindow, ShowWindow and FlashWindowEx", /raise-window\.ps1/.test(cli) && /timeout/.test(cli) && /SetForegroundWindow/.test(ps) && /ShowWindow/.test(ps) && /FlashWindowEx/.test(ps), "ps1");
      const psCode = ps.split(/\r?\n/).map((l) => l.replace(/#.*$/, "")).join("\n");
      check("(a) the raise picks only the window whose title IS the panel's title, never a prefix match (a Chrome tab window 'Omnikom profiles - Google Chrome' is another window)", /MainWindowTitle\s+-c?eq\s+\$Title\b/.test(psCode) && !/MainWindowTitle\s+-[ci]?(like|match)/.test(psCode), "ps1 title");
      check("(a) the raise joins the input of the window in front (AttachThreadInput) before SetForegroundWindow and leaves it after: Windows refuses a background process otherwise", /AttachThreadInput\(\$me, \$them, \$true\)[\s\S]*SetForegroundWindow\(\$h\)[\s\S]*AttachThreadInput\(\$me, \$them, \$false\)/.test(psCode), "ps1 foreground"); }

    // (b) the ring: one every 30 s until green or "I'm here"; one sound at a time
    { const root = mkRoot(); greenAll(root); const { p, c } = mk(root); await p.status();
      seed(root, "us", "b", "needs-check");
      const r = []; r.push((await p.status()).alert.ring);
      for (const dt of [5000, 10000, 14000]) { c.t += dt; r.push((await p.status()).alert.ring); }   // 5, 15, 29 s
      c.t += 1000; r.push((await p.status()).alert.ring);     // 30 s
      c.t += 10000; r.push((await p.status()).alert.ring);    // 40 s
      c.t += 20000; r.push((await p.status()).alert.ring);    // 60 s
      check("(b) one ring, then 30 s quiet, repeated", JSON.stringify(r) === JSON.stringify([true, false, false, false, true, false, true]), JSON.stringify(r));
      const a = await p.ack(); c.t += 60000; const s = await p.status();
      check("(b) I'm here stops the sound but keeps the red rows", a && a.ok === true && s.alert.ring === false && s.alert.acked === true && s.exits.find((x) => x.exit === "us").profiles.b.state === "needs-check", JSON.stringify(s.alert));
      seed(root, "us", "b", "warm"); c.t += 5000; const g = await p.status();
      check("(b) every row green ends the call", g.alert.on === false && g.alert.ring === false, JSON.stringify(g.alert));
      seed(root, "us2", "a", "needs-check"); c.t += 5000; const again = await p.status();
      check("(b) a later needs-check calls again after an ack", again.alert.on === true && again.alert.ring === true && c.raised.length === 2, JSON.stringify([again.alert, c.raised.length])); }
    { const lib = fs.readFileSync(path.join(dir, "lib-warm-panel.mjs"), "utf8");
      const PAGE = (lib.match(/const PAGE = [\s\S]*$/) || [""])[0];
      check("(b) the page owns ONE Audio object and plays a new ring only when it is not already playing", (PAGE.match(/new Audio\(/g) || []).length === 1 && /paused|ended/.test(PAGE), "audio");
      check("(b) the page has an I'm here button", /I\\?'m here/.test(PAGE), "ack button"); }

    // (c) the Sound choice
    { const root = mkRoot(); greenAll(root); const { p } = mk(root);
      const s = await p.status();
      check("(c) default sound Ring01.wav at 40% volume", s.alert && s.alert.sound === "Ring01.wav" && s.alert.volume === 0.4, JSON.stringify(s.alert));
      check("(c) the list holds only files that exist in the Media folder and are on the allowed list (no secret.wav)", JSON.stringify(s.sounds) === JSON.stringify(["Ring01.wav", "Ring02.wav", "Ring03.wav", "chimes.wav", "Windows Notify Calendar.wav"]), JSON.stringify(s.sounds));
      const saved = await p.saveSettings({ sound: "Ring03.wav", volume: 0.7 });
      check("(c) a choice is saved in omnikom-warm-panel.json as {sound, volume}", saved.ok === true && JSON.stringify(readJ(settingsOf(root))) === JSON.stringify({ sound: "Ring03.wav", volume: 0.7 }), JSON.stringify(readJ(settingsOf(root))));
      const bad1 = await p.saveSettings({ sound: "secret.wav", volume: 0.5 }), bad2 = await p.saveSettings({ sound: "../x.wav", volume: 0.5 });
      check("(c) a sound off the list is refused and the saved file is unchanged", bad1.ok === false && bad2.ok === false && readJ(settingsOf(root)).sound === "Ring03.wav", JSON.stringify([bad1, bad2]));
      await p.saveSettings({ sound: "chimes.wav", volume: 5 });
      check("(c) volume is clamped to 0..1", readJ(settingsOf(root)).volume === 1, JSON.stringify(readJ(settingsOf(root)))); }
    { const root = mkRoot(); greenAll(root); writeFile(settingsOf(root), { sound: "chimes.wav", volume: 0.2, auto: false }); const { p } = mk(root);
      const s = await p.status();
      check("(c) a saved choice is used (and the auto key is kept when a choice is saved)", s.alert.sound === "chimes.wav" && s.alert.volume === 0.2, JSON.stringify(s.alert));
      writeFile(settingsOf(root), { sound: "chimes.wav", volume: 0.2, auto: true }); await p.saveSettings({ sound: "Ring02.wav", volume: 0.3 });
      check("(c) saving a choice keeps the auto key", readJ(settingsOf(root)).auto === true, JSON.stringify(readJ(settingsOf(root)))); }
    { const lib = fs.readFileSync(path.join(dir, "lib-warm-panel.mjs"), "utf8");
      const PAGE = (lib.match(/const PAGE = [\s\S]*$/) || [""])[0];
      check("(c) the page has a Sound list, a Test button and a volume slider", /<select|el\("select"\)/.test(PAGE) && /Test/.test(PAGE) && /range/.test(PAGE), "controls"); }

    // (d) no Windows notification, no toast, anywhere
    { const root = mkRoot(); greenAll(root); const { p, c } = mk(root); await p.status(); seed(root, "us3", "b", "needs-check"); await p.status();
      check("(d) the call starts no process of its own: only the raise seam is used", c.spawned.length === 0 && c.raised.length === 1, JSON.stringify([c.spawned, c.raised]));
      const bad = /Notification|toast|BurntToast|balloon|NotifyIcon|msg\.exe/i; const hits = [];
      for (const f of ["lib-warm-panel.mjs", "warm-panel.mjs", "raise-window.ps1", "warm-panel.cmd"]) { const t = fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : ""; if (bad.test(t)) hits.push(f); }
      check("(d) no file of the panel names a notification or a toast", hits.length === 0, JSON.stringify(hits)); }

    // (e) AUTO on: no call
    { const root = mkRoot(); greenAll(root); writeFile(settingsOf(root), { auto: true }); const { p, c } = mk(root); await p.status(); seed(root, "us4", "b", "needs-check"); const s = await p.status();
      check("(e) with auto on a new needs-check makes no call: no ring, no raise, no log", !s.alert.on && !s.alert.ring && c.raised.length === 0 && !fs.existsSync(path.join(root, "alerts.log")), JSON.stringify([s.alert, c.raised])); }

    // (f) the server serves only the listed Media files, by name
    { const root = mkRoot(); greenAll(root); const { p } = mk(root); const srv = await panelM.startServer(p, { port: 0 });
      try {
        const ok = await GET(srv.port, "/sound/Ring01.wav"), sp = await GET(srv.port, "/sound/" + encodeURIComponent("Windows Notify Calendar.wav"));
        check("(f) a listed file is served as audio", ok.status === 200 && /audio/.test(ok.type || "") && ok.body.toString() === "RIFF-Ring01.wav" && sp.status === 200, JSON.stringify([ok.status, ok.type, sp.status]));
        const evil = [];
        for (const u of ["/sound/secret.wav", "/sound/..%2Fsecret.wav", "/sound/..%5C..%5Cwindows%5Cwin.ini", "/sound/Ring09.wav", "/sound/Ring01.wav%00.txt", "/sound/" + encodeURIComponent(path.join(media, "secret.wav")), "/sound/C:/Windows/Media/Ring01.wav", "/sound/"]) { const r = await GET(srv.port, u); if (r.status === 200) evil.push(u); }
        check("(f) a name off the list, a path or a traversal is never served", evil.length === 0, JSON.stringify(evil));
        const st = await GET(srv.port, "/api/status"), j = JSON.parse(st.body.toString());
        check("(f) /api/status carries the alert and the sound list", j.alert && Array.isArray(j.sounds), JSON.stringify(Object.keys(j)));
        const sv = await POST(srv.port, "/api/settings", { sound: "Ring02.wav", volume: 0.5 }), ak = await POST(srv.port, "/api/ack", {}), nox = await new Promise((ok2) => { const r = http.request({ host: "127.0.0.1", port: srv.port, path: "/api/settings", method: "POST", headers: { host: "127.0.0.1:" + srv.port } }, (res) => { res.resume(); ok2(res.statusCode); }); r.end("{}"); });
        check("(f) settings and ack are POST routes that need the panel header", sv.json && sv.json.ok === true && ak.json && ak.json.ok === true && nox === 403, JSON.stringify([sv.status, ak.status, nox]));
      } finally { await srv.stop(); } }

    // (g) the panel window launches with the autoplay flag
    { const cmd = fs.readFileSync(path.join(dir, "warm-panel.cmd"), "utf8");
      const line = cmd.split(/\r?\n/).find((l) => /chrome\.exe/i.test(l) && /--app=/.test(l)) || "";
      check("(g) warm-panel.cmd starts the --app window with --autoplay-policy=no-user-gesture-required", /--autoplay-policy=no-user-gesture-required/.test(line), line); }
  } finally { rmTmp(tmp); }
  return results;
}

const L = "lib-warm-panel.mjs";
const MUTANTS = [
  { name: "m1: no raise on a new needs-check", patches: [{ file: L, from: "raise(PANEL_TITLE)", to: "0" }], expect: [/^\(a\) the server raises the panel window/] },
  { name: "m2: the sound repeats with no 30 s gap", patches: [{ file: L, from: "RING_GAP_MS = 30000", to: "RING_GAP_MS = 0" }], expect: [/^\(b\) one ring, then 30 s quiet/] },
  { name: "m3: a toast is sent", patches: [{ file: L, from: "raise(PANEL_TITLE)", to: "raise(PANEL_TITLE), void \"New-BurntToastNotification\"" }], expect: [/^\(d\) no file of the panel names a notification/] },
  { name: "m4: a page-given path is served", patches: [{ file: L, from: "SOUND_NAMES.includes(name)", to: "true" }], expect: [/^\(f\) a name off the list/] },
  { name: "m6: the raise matches the title by prefix", patches: [{ file: "raise-window.ps1", from: "MainWindowTitle -eq $Title", to: "MainWindowTitle -like \"$Title*\"" }], expect: [/^\(a\) the raise picks only the window/] },
  { name: "m7: the raise does not join the input of the window in front", patches: [{ file: "raise-window.ps1", from: "AttachThreadInput($me, $them, $true)", to: "AttachThreadInput($me, $them, $false)" }], expect: [/^\(a\) the raise joins the input/] },
  { name: "m5: the autoplay flag is dropped from the launch", patches: [{ file: "warm-panel.cmd", from: "--autoplay-policy=no-user-gesture-required ", to: "" }], expect: [/^\(g\) warm-panel\.cmd starts/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM PANEL ALERT", scenarios, MUTANTS, scriptsDir, argv: A }));
