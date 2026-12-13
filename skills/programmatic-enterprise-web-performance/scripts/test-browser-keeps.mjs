// Usage: node test-browser-keeps.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// Proof that the four standing browsers of this skill (work-browser, direct-browser, clean-browser, vantage) and work-browser's ssh tunnel start through
// `proc keep <name> --why <text> -- <command line>` (C:\Users\<user>\.claude\tools\proc\proc.exe, laptop only), not through a detached node spawn.
// WHY: a Claude session on this laptop runs in a Windows job object; when it ends Windows kills every descendant. Node's detached spawn does not leave the job
// (libuv sets no CREATE_BREAKAWAY_FROM_JOB), so a standing browser started that way dies with the session. `proc keep` starts it through WMI, outside every job.
// Proved here, with a fake `run` (the spawnSync seam of lib-keep.mjs) so no browser, no tunnel and no proc.exe is ever started: the exact keep args of each target,
// the pid the state file keeps is the one `kept <name> pid N` printed, and a missing proc.exe or a failed keep is a loud BLOCKED naming what unblocks it, with NO fallback
// to a detached spawn. A guard over the four scripts fails on any `detached` spawn in code. PATH is emptied while the scenarios run, so even a script that ignored the seam
// could not find ssh.exe. Mutants patch a temp copy of the scripts folder and must turn the named assertions red.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

const PROC = path.join(os.homedir(), ".claude", "tools", "proc", "proc.exe");
const BUILD = path.join(os.homedir(), ".claude", "tools", "proc", "build.cmd");
const EDGE = "C:\\no-such-folder\\Edge\\msedge.exe"; // never a real path: an old script that ignored the seam would get ENOENT, not a window
const CHROME = "C:\\no-such-folder\\Chrome\\chrome.exe"; // CHROME-SWAP: the clean lane's browser; never a real path
const SSH = "C:\\Windows\\System32\\OpenSSH\\ssh.exe";
const KEY = "C:\\Users\\x\\.ssh\\omnikom-us-vantage";
const IP = "192.0.2.10"; // TEST-NET-1: nothing answers there
const TRACE_US = `fl=1\nip=${IP}\nloc=US\ncolo=SJC\n`;
const PID = { "pewp-work-edge": 5151, "pewp-work-ssh": 6161, "pewp-direct-edge": 5252, "pewp-clean-edge": 5353, "pewp-vantage-edge": 5454 }; // distinct, so a crossed wire shows
const WHY = {
  "pewp-work-edge": "PEWP work browser: audit profile Edge on the US tunnel, debugging port on 127.0.0.1",
  "pewp-work-ssh": "PEWP work browser: ssh SOCKS tunnel to the US vantage machine (127.0.0.1:1081)",
  "pewp-direct-edge": "PEWP direct browser: audit profile Edge, no proxy, debugging port on 127.0.0.1",
  "pewp-clean-edge": "PEWP clean browser: logged-out ai-clean profile Edge, no proxy, debugging port on 127.0.0.1",
  "pewp-vantage-edge": "PEWP vantage browser: US vantage Edge profile with a debugging port on 127.0.0.1",
};
const COMMON = ["--disable-features=msImplicitSignin", "--disable-sync", "--no-first-run", "--no-default-browser-check", "--new-window", "--window-size=1300,900", "edge://newtab/"];   // work and direct stay Edge on its own start page, as on 2cfb091a (AUDIT head 20:33)
const WORK_ARGS = ["--remote-debugging-port=0", "--proxy-server=socks5://127.0.0.1:1081", ...COMMON];
const DIRECT_ARGS = ["--remote-debugging-port=0", ...COMMON];
const CLEAN_ARGS = DIRECT_ARGS.filter((a) => !/msImplicitSignin/.test(a)).map((a) => (a === "edge://newtab/" ? "chrome://newtab/" : a));   // Chrome has no Edge sign-in flag; it opens on its own start page
const SSH_ARGS = ["-i", KEY, "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-D", "127.0.0.1:1081", "-N", `vantage@${IP}`];
const VANTAGE_ARGS = ["--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--lang=en-US", "--window-size=1280,900", "chrome://newtab/"];
const keepArgs = (name, exe, args) => ["keep", name, "--why", WHY[name], "--", exe, ...args];

// The fake `run`: records every call, answers `kept <name> pid N`. o.exit2: names answered "is already kept"; o.fail: names answered exit 1; o.onKeep(name): a side effect (the world reacts).
const fakeRun = (w, o = {}) => (cmd, args, opts) => {
  w.runs.push({ cmd, args: [...args], opts });
  const name = args[1];
  if ((o.exit2 || []).includes(name)) { if ((o.alreadyUp || []).includes(name)) o.onKeep?.(name, args); return { status: 2, stdout: "", stderr: `refused: ${name} is already kept\n` }; }
  if ((o.fail || []).includes(name)) return { status: 1, stdout: "", stderr: "boom: WMI Create returned 8\n" };
  o.onKeep?.(name, args);
  return { status: 0, stdout: `kept ${name} pid ${PID[name]}\n`, stderr: "" };
};
const noSpawn = () => ({ pid: -1 }); // io.spawn of lib-browser-profile: a fake, so a mutant that ignored keep starts nothing either
const procMissing =(p) => !/proc\.exe$/i.test(p);

// A world for the three launchers that run a real realIo(env, seam) for spawnBrowser and startSsh and fake everything else.
function world(mod, tmp, label, o = {}) {
  const w = { T: 1_000_000, runs: [], lines: [], tunnel: o.tunnel ?? false, answering: new Set(), keptAt: undefined };
  const home = path.join(tmp, label + "-home"), prof = path.join(tmp, label + "-profile");
  const env = { SystemRoot: "C:\\Windows", OMNIKOM_US_VANTAGE_IP: IP, WORK_BROWSER_HOME: home, DIRECT_BROWSER_HOME: home, CLEAN_BROWSER_HOME: home, OMNIKOM_AUDIT_BROWSER_DIR: prof, OMNIKOM_AI_CLEAN_DIR: prof, LOCALAPPDATA: tmp };
  const onKeep = (name) => { if (/-edge$/.test(name)) { w.keptAt = w.T; w.answering.add(9222); } if (name === "pewp-work-ssh") w.tunnel = true; };
  const real = mod.realIo(env, { run: fakeRun(w, { ...o, onKeep }), exists: o.exists || (() => true), spawn: noSpawn });
  w.io = {
    ...real, env, fs,
    now: () => w.T, sleep: async (ms) => { w.T += ms; }, log: (l) => w.lines.push(l),
    edgeExe: () => EDGE, chromeExe: () => CHROME, keyPath: () => KEY, keyExists: () => true, seed: (d) => fs.mkdirSync(d, { recursive: true }),
    listProcs: async () => [], kill: async () => {},
    portOpen: async (p) => (p === 1081 ? w.tunnel : w.answering.has(p)),
    exitTrace: async () => TRACE_US,
    fetchJson: async (url) => { const m = /127\.0\.0\.1:(\d+)\/json\/version/.exec(url); if (m && w.answering.has(Number(m[1]))) return { Browser: "Edg/1" }; throw new Error("no answer"); },
    activePort: async () => (w.keptAt === undefined ? { port: 1111, mtimeMs: w.T - 99999 } : { port: 9222, mtimeMs: w.keptAt + 500 }),
    failedLogons: async () => 0, listenerAddresses: async () => ["127.0.0.1"], browserClose: async () => {},
  };
  w.home = home; w.prof = prof;
  w.state = () => { try { return JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")); } catch { return null; } };
  w.last = () => w.lines[w.lines.length - 1];
  w.keep = (name) => w.runs.find((r) => r.args[1] === name);
  return w;
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("browserkeeps");
  const savedPath = process.env.PATH, savedChrome = process.env.CHROME_PATH;
  const emptyBin = path.join(tmp, "emptybin"); fs.mkdirSync(emptyBin);
  process.env.PATH = emptyBin; // nothing can be found by name: a script that ignored the seam and spawned ssh.exe or a browser would only get ENOENT
  // work-browser reads the exit registry from ../collector/src/exits.mjs; a mutant copy of scripts/ has no collector/ beside it (lib-test-kit copies rules, playbooks, schemas only), so its import crashed all 29 mutants with "Cannot find module": the seam PEWP_EXITS names the real file
  const savedExits = process.env.PEWP_EXITS;
  if (!savedExits && !fs.existsSync(path.join(dir, "..", "collector", "src", "exits.mjs"))) process.env.PEWP_EXITS = path.join(scriptsDir, "..", "collector", "src", "exits.mjs");
  const dummyChrome = path.join(tmp, "chrome.exe"); fs.writeFileSync(dummyChrome, ""); process.env.CHROME_PATH = dummyChrome; // vantage.mjs reads CHROME_PATH once, at import (CHROME-SWAP)
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
  try {
    // ---- lib-keep.mjs: the one place that runs proc keep ----
    let lk = null; try { lk = await imp("lib-keep.mjs"); } catch (e) { check("lib-keep.mjs: exists and exports keepProcess", false, e.message); }
    if (lk) {
      let w = { runs: [] };
      lk.keepProcess({ name: "pewp-work-edge", why: "a why", exe: "C:\\a b\\x.exe", args: ["--flag", "v w"] }, { run: fakeRun(w), exists: () => true });
      check("keepProcess: runs proc.exe from ~/.claude/tools/proc with `keep <name> --why <text> -- <exe> <args>` exactly", w.runs.length === 1 && w.runs[0].cmd === PROC && JSON.stringify(w.runs[0].args) === JSON.stringify(["keep", "pewp-work-edge", "--why", "a why", "--", "C:\\a b\\x.exe", "--flag", "v w"]), JSON.stringify(w.runs));
      w = { runs: [] };
      const r2 = lk.keepProcess({ name: "pewp-work-edge", why: "w", exe: "e", args: [] }, { run: fakeRun(w), exists: () => true });
      check("keepProcess: returns { pid: N, already: false } taken from the output, and runs with windowsHide", r2.pid === 5151 && r2.already === false && w.runs[0].opts.windowsHide === true, JSON.stringify({ r2, o: w.runs[0].opts }));
      w = { runs: [] }; let e3 = null; try { lk.keepProcess({ name: "pewp-x", why: "w", exe: "e" }, { run: fakeRun(w), exists: procMissing }); } catch (e) { e3 = e; }
      check("keepProcess: proc.exe missing throws, runs nothing, and names `build <...>\\build.cmd` as what unblocks", e3 && w.runs.length === 0 && e3.message.includes("proc.exe") && String(e3.unblocks).includes(BUILD) && /^build /.test(e3.unblocks), String(e3?.message) + " | " + e3?.unblocks);
      w = { runs: [] }; let r4; try { r4 = lk.keepProcess({ name: "pewp-direct-edge", why: "w", exe: "e" }, { run: fakeRun(w, { exit2: ["pewp-direct-edge"] }), exists: () => true }); } catch (e) { r4 = { threw: e.message }; }
      check("keepProcess: exit 2 with `is already kept` is { already: true, pid: null }, not an error", r4.already === true && r4.pid === null, JSON.stringify(r4));
      const bad = (label, run) => { let e = null; try { lk.keepProcess({ name: "pewp-x", why: "w", exe: "e" }, { run, exists: () => true }); } catch (x) { e = x; } return { label, e }; };
      const bads = [
        bad("exit 2 usage error", () => ({ status: 2, stdout: "", stderr: "usage: proc contain ..." })),
        bad("exit 1", () => ({ status: 1, stdout: "", stderr: "boom" })),
        bad("exit 0 without a kept line", () => ({ status: 0, stdout: "started\n", stderr: "" })),
        bad("kept line of another name", () => ({ status: 0, stdout: "kept other pid 7\n", stderr: "" })),
        bad("proc did not run (error)", () => ({ error: new Error("spawn EPERM"), status: null })),
      ];
      check("keepProcess: a usage error (exit 2 that is not `already kept`), any other exit, an exit 0 with no `kept <name> pid N` line and a proc that did not run each throw with build.cmd or the proc text",
        bads.every((b) => b.e && b.e.unblocks), JSON.stringify(bads.map((b) => [b.label, b.e?.message])));
      // lib-browser-profile.spawnBrowser with keep
      const ldir = path.join(tmp, "lib-prof"); w = { runs: [] }; let k = null, ev = "";
      try { const lb = await imp("lib-browser-profile.mjs"); k = lb.spawnBrowser({ exe: "E.exe", dir: ldir, args: ["a"], keep: { name: "pewp-work-edge", why: WHY["pewp-work-edge"] } }, { keepState: true, run: fakeRun(w), exists: () => true, spawn: () => ({ pid: -1 }) }); } catch (e) { ev = e.message; } // io.spawn: a fake, so a version that ignored keep would start nothing
      check("spawnBrowser with keep: Local State first, then `proc keep` with <exe> --user-data-dir=<dir> <args>, returns the keep's pid; no node spawn", k?.pid === 5151 && fs.existsSync(path.join(ldir, "Local State")) && JSON.stringify(w.runs[0]?.args) === JSON.stringify(keepArgs("pewp-work-edge", "E.exe", [`--user-data-dir=${ldir}`, "a"])), ev + JSON.stringify(w.runs));
    }

    // ---- work-browser.mjs ----
    const safe = (m) => ({ ...m, run: async (a, io) => { try { return await m.run(a, io); } catch (e) { return "threw: " + e.message; } } }); // a script that throws instead of printing BLOCKED is a red assertion, not a crash
    const wb = safe(await imp("work-browser.mjs"));
    let w = world(wb, tmp, "w1"); let code = await wb.run(["open"], w.io);
    check("work: open exits 0 and starts exactly two keeps, the ssh tunnel first, then the Edge, and nothing else", code === 0 && w.runs.length === 2 && w.runs[0].args[1] === "pewp-work-ssh" && w.runs[1].args[1] === "pewp-work-edge" && w.runs.every((r) => r.cmd === PROC && r.args[0] === "keep"), JSON.stringify({ code, lines: w.lines, runs: w.runs.map((r) => r.args.slice(0, 2)) }));
    check("work: the ssh keep args are exactly `keep pewp-work-ssh --why <text> -- <ssh.exe> <the tunnel args>`", JSON.stringify(w.keep("pewp-work-ssh")?.args) === JSON.stringify(keepArgs("pewp-work-ssh", SSH, SSH_ARGS)), JSON.stringify(w.keep("pewp-work-ssh")?.args));
    check("work: the Edge keep args are exactly `keep pewp-work-edge --why <text> -- <msedge.exe> --user-data-dir=<audit dir> <the nine args>`", JSON.stringify(w.keep("pewp-work-edge")?.args) === JSON.stringify(keepArgs("pewp-work-edge", EDGE, [`--user-data-dir=${w.prof}`, ...WORK_ARGS])), JSON.stringify(w.keep("pewp-work-edge")?.args));
    check("work: the state file keeps the Edge keep's pid (5151), not the ssh keep's (6161), and the port", w.state()?.pid === 5151 && w.state()?.port === 9222, JSON.stringify(w.state()));
    w = world(wb, tmp, "w2", { tunnel: true }); code = await wb.run(["open"], w.io);
    check("work: a tunnel that is already up starts no ssh keep, only the Edge keep", code === 0 && w.runs.length === 1 && w.runs[0].args[1] === "pewp-work-edge", JSON.stringify({ code, runs: w.runs.map((r) => r.args.slice(0, 2)) }));
    w = world(wb, tmp, "w3", { exists: procMissing }); code = await wb.run(["open"], w.io);
    check("work: proc.exe missing (tunnel down) is BLOCKED, exit 3, the last line names build.cmd, nothing is run and no state is written", code === 3 && /^BLOCKED: .+ \| unblocks: build .*build\.cmd$/.test(w.last()) && w.last().includes(BUILD) && w.runs.length === 0 && w.state() === null, JSON.stringify({ code, last: w.last(), runs: w.runs.length, st: w.state() }));
    w = world(wb, tmp, "w4", { exists: procMissing, tunnel: true }); code = await wb.run(["open"], w.io);
    check("work: proc.exe missing (tunnel up) is BLOCKED for the Edge too, names build.cmd, no state", code === 3 && /^BLOCKED: .+ \| unblocks: build .*build\.cmd$/.test(w.last()) && w.runs.length === 0 && w.state() === null, JSON.stringify({ code, last: w.last(), st: w.state() }));
    w = world(wb, tmp, "w5", { fail: ["pewp-work-edge"], tunnel: true }); code = await wb.run(["open"], w.io);
    check("work: a failed Edge keep is BLOCKED with proc's own words, no state, and no second try", code === 3 && /^BLOCKED: .*boom.* \| unblocks: .+/.test(w.last()) && w.runs.length === 1 && w.state() === null, JSON.stringify({ code, last: w.last(), runs: w.runs.length }));
    w = world(wb, tmp, "w6", { fail: ["pewp-work-ssh"] }); code = await wb.run(["open"], w.io);
    check("work: a failed ssh keep is BLOCKED (tunnel not started), exit 3, no Edge keep", code === 3 && /^BLOCKED: .*boom.* \| unblocks: .+/.test(w.last()) && w.runs.length === 1 && w.keep("pewp-work-edge") === undefined, JSON.stringify({ code, last: w.last(), runs: w.runs.length }));
    w = world(wb, tmp, "w7", { exit2: ["pewp-work-ssh"], alreadyUp: ["pewp-work-ssh"] }); code = await wb.run(["open"], w.io); // alreadyUp: the live keep's tunnel is up, so the port wait sees it
    check("work: an ssh keep that is already live is `already open`: the script goes on to the tunnel check and opens the Edge", code === 0 && w.keep("pewp-work-edge") !== undefined && w.state()?.pid === 5151, JSON.stringify({ code, last: w.last(), runs: w.runs.map((r) => r.args.slice(0, 2)) }));
    w = world(wb, tmp, "w8", { exit2: ["pewp-work-edge"], tunnel: true }); code = await wb.run(["open"], w.io);
    check("work: an Edge keep that is live while its port does not answer is BLOCKED naming `proc stop pewp-work-edge`, no state", code === 3 && /^BLOCKED: .+ \| unblocks: .*proc stop pewp-work-edge/.test(w.last()) && w.state() === null, JSON.stringify({ code, last: w.last(), st: w.state() }));

    // ---- direct-browser.mjs and clean-browser.mjs ----
    for (const [file, label, name, stateHome, profKey] of [["direct-browser.mjs", "direct", "pewp-direct-edge", "DIRECT", "direct"], ["clean-browser.mjs", "clean", "pewp-clean-edge", "CLEAN", "clean"]]) {
      const mod = safe(await imp(file));
      let x = world(mod, tmp, label + "1"); let c = await mod.run(["open"], x.io);
      check(`${label}: open exits 0 and runs exactly one keep with the exact args \`keep ${name} --why <text> -- <msedge.exe> --user-data-dir=<profile> <the eight args, no proxy>\``, c === 0 && x.runs.length === 1 && JSON.stringify(x.runs[0].args) === JSON.stringify(keepArgs(name, label === "clean" ? CHROME : EDGE, [`--user-data-dir=${x.prof}`, ...(label === "clean" ? CLEAN_ARGS : DIRECT_ARGS)])) && x.runs[0].cmd === PROC, JSON.stringify({ c, lines: x.lines, runs: x.runs.map((r) => r.args) }));
      check(`${label}: the state file keeps the pid that keep printed (${PID[name]}) and the port`, x.state()?.pid === PID[name] && x.state()?.port === 9222, JSON.stringify(x.state()));
      x = world(mod, tmp, label + "2", { exists: procMissing }); c = await mod.run(["open"], x.io);
      check(`${label}: proc.exe missing is BLOCKED, exit 3, the last line names build.cmd, nothing is run, no state`, c === 3 && /^BLOCKED: .+ \| unblocks: build .*build\.cmd$/.test(x.last()) && x.last().includes(BUILD) && x.runs.length === 0 && x.state() === null, JSON.stringify({ c, last: x.last(), st: x.state() }));
      x = world(mod, tmp, label + "3", { fail: [name] }); c = await mod.run(["open"], x.io);
      check(`${label}: a failed keep is BLOCKED with proc's own words, no state, one try only`, c === 3 && /^BLOCKED: .*boom.* \| unblocks: .+/.test(x.last()) && x.runs.length === 1 && x.state() === null, JSON.stringify({ c, last: x.last(), runs: x.runs.length }));
      x = world(mod, tmp, label + "4", { exit2: [name] }); c = await mod.run(["open"], x.io);
      check(`${label}: a keep that is live while its port does not answer is BLOCKED naming \`proc stop ${name}\`, no state`, c === 3 && new RegExp(`^BLOCKED: .+ \\| unblocks: .*proc stop ${name}`).test(x.last()) && x.state() === null, JSON.stringify({ c, last: x.last(), st: x.state() }));
    }

    // ---- vantage.mjs: launchBrowser ----
    const va = await imp("vantage.mjs");
    const srv = http.createServer((q, s) => { s.setHeader("content-type", "application/json"); s.end('{"Browser":"Edg/1"}'); });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const srvPort = srv.address().port;
    try {
      const vhome = (n) => path.join(tmp, "v-" + n);
      const vw = (o = {}) => { const x = { runs: [] }; x.run = fakeRun(x, { ...o, onKeep: (name) => { fs.writeFileSync(path.join(x.prof, "DevToolsActivePort"), `${srvPort}\n/devtools/browser/x\n`); } }); return x; };
      let x = vw(); const h1 = vhome("1"); x.prof = va.profileDir(h1); let b = null, err = "";
      try { b = await va.launchBrowser({ home: h1 }, { run: x.run, exists: () => true, spawn: noSpawn }); } catch (e) { err = e.message; }
      const want = keepArgs("pewp-vantage-edge", dummyChrome, [`--user-data-dir=${x.prof}`, ...VANTAGE_ARGS]);
      check("vantage: launchBrowser runs exactly one keep with the exact args `keep pewp-vantage-edge --why <text> -- <msedge.exe> --user-data-dir=<profile> <its args>`", x.runs.length === 1 && x.runs[0].cmd === PROC && JSON.stringify(x.runs[0].args) === JSON.stringify(want), err + JSON.stringify(x.runs.map((r) => r.args)));
      check("vantage: launchBrowser returns the pid keep printed (5454) and the port from DevToolsActivePort", b?.pid === 5454 && b?.port === srvPort, err + JSON.stringify(b));
      x = vw(); const h2 = vhome("2"); x.prof = va.profileDir(h2); let e2 = null;
      try { await va.launchBrowser({ home: h2 }, { run: x.run, exists: procMissing, spawn: noSpawn }); } catch (e) { e2 = e; }
      check("vantage: proc.exe missing throws a Blocked whose unblocks names build.cmd; nothing is run", e2 instanceof va.Blocked && String(e2.unblocks).includes(BUILD) && x.runs.length === 0, String(e2?.message) + " | " + e2?.unblocks);
      x = vw({ fail: ["pewp-vantage-edge"] }); const h3 = vhome("3"); x.prof = va.profileDir(h3); let e3 = null;
      try { await va.launchBrowser({ home: h3 }, { run: x.run, exists: () => true, spawn: noSpawn }); } catch (e) { e3 = e; }
      check("vantage: a failed keep throws a Blocked with proc's own words, one try only", e3 instanceof va.Blocked && /boom/.test(e3.what) && x.runs.length === 1, String(e3?.message));
      x = vw({ exit2: ["pewp-vantage-edge"] }); const h4 = vhome("4"); x.prof = va.profileDir(h4); let e4 = null;
      try { await va.launchBrowser({ home: h4 }, { run: x.run, exists: () => true, spawn: noSpawn }); } catch (e) { e4 = e; }
      check("vantage: a keep that is live while its port does not answer throws a Blocked naming `proc stop pewp-vantage-edge`", e4 instanceof va.Blocked && /proc stop pewp-vantage-edge/.test(e4.unblocks), String(e4?.message) + " | " + e4?.unblocks);
    } finally { srv.close(); srv.closeAllConnections?.(); }

    // ---- guard: no detached spawn is left in the four scripts ----
    const code2 = (f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    const left = ["work-browser.mjs", "direct-browser.mjs", "clean-browser.mjs", "vantage.mjs"].filter((f) => /detached\s*:\s*true/.test(code2(f)) || /\.unref\(\)/.test(code2(f)));
    check("guard: work-browser, direct-browser, clean-browser and vantage have no `detached: true` spawn and no .unref() in code (a detached child stays in the session's job)", left.length === 0, left.join(", "));
    check("guard: work-browser has no spawn of ssh.exe of its own (the tunnel goes through keepProcess)", !/\bspawn\(\s*"ssh\.exe"/.test(code2("work-browser.mjs")), "");
  } finally { if (savedExits === undefined) delete process.env.PEWP_EXITS; else process.env.PEWP_EXITS = savedExits; process.env.PATH = savedPath; if (savedChrome === undefined) delete process.env.CHROME_PATH; else process.env.CHROME_PATH = savedChrome; rmTmp(tmp); }
  return results;
}

const LK = "lib-keep.mjs", LB = "lib-browser-profile.mjs", WB = "work-browser.mjs", DB = "direct-browser.mjs", CB = "clean-browser.mjs", VA = "vantage.mjs";
const PIDW = "writeState(io, { pid: child?.pid ?? null, created, port,", PIDN = "writeState(io, { pid: null, created, port,"; // the second write of each script (the one that holds the port); the first has port: null
const MUTANTS = [
  { name: "keep without --why", patches: [{ file: LK, from: '["keep", name, "--why", why, "--", exe, ...args]', to: '["keep", name, "--", exe, ...args]' }], expect: [/^keepProcess: runs proc.exe/, /^work: the Edge keep args/, /^vantage: launchBrowser runs exactly one keep/] },
  { name: "keep without the -- before the command", patches: [{ file: LK, from: '["keep", name, "--why", why, "--", exe, ...args]', to: '["keep", name, "--why", why, exe, ...args]' }], expect: [/^keepProcess: runs proc.exe/, /^direct: open exits 0 and runs exactly one keep/] },
  { name: "a missing proc.exe is not checked", patches: [{ file: LK, from: "if (!(io.exists || nodeFs.existsSync)(proc)) throw", to: "if (false) throw" }], expect: [/^keepProcess: proc.exe missing/, /^work: proc.exe missing \(tunnel down\)/, /^clean: proc.exe missing/] },
  { name: "a missing proc.exe degrades silently (no throw)", patches: [{ file: LK, from: "throw new KeepError(`proc.exe is missing: ${proc}`, `build ${buildCmd()}`);", to: "return { pid: null, already: false };" }], expect: [/^keepProcess: proc.exe missing/, /^direct: proc.exe missing/, /^vantage: proc.exe missing/] },
  { name: "the pid is not the printed one", patches: [{ file: LK, from: "const pid = line ? Number(line.slice(`kept ${name} pid `.length).trim()) : NaN;", to: "const pid = line ? 1 : NaN;" }], expect: [/^keepProcess: returns \{ pid: N/, /^work: the state file keeps the Edge keep's pid/, /^vantage: launchBrowser returns the pid/] },
  { name: "already kept is an error", patches: [{ file: LK, from: "return { pid: null, already: true };", to: 'throw new KeepError("already", "stop it");' }], expect: [/^keepProcess: exit 2 with `is already kept`/, /^work: an ssh keep that is already live/] },
  { name: "every exit 2 counts as already kept", patches: [{ file: LK, from: "if (r.status === 2 && err.includes(`${name} is already kept`))", to: "if (r.status === 2)" }], expect: [/^keepProcess: a usage error/] },
  { name: "a failed keep is not an error", patches: [{ file: LK, from: "if (r.status === 0) {", to: "if (r.status === 0 || r.status === 1) {" }], expect: [/^work: a failed Edge keep/, /^direct: a failed keep/] },
  { name: "spawnBrowser ignores keep", patches: [{ file: LB, from: "if (keep) return keepProcess({ ...keep, exe, args: full }, io);", to: "if (false) return keepProcess({ ...keep, exe, args: full }, io);" }], expect: [/^spawnBrowser with keep/, /^work: open exits 0 and starts exactly two keeps/] },
  { name: "work Edge keep name wrong", patches: [{ file: WB, from: 'name: "pewp-work-edge"', to: 'name: "pewp-work-edgeX"' }], expect: [/^work: the Edge keep args/] },
  { name: "work ssh keep name wrong", patches: [{ file: WB, from: 'name: "pewp-work-ssh"', to: 'name: "pewp-work-sshX"' }], expect: [/^work: the ssh keep args/] },
  { name: "work ssh runs by bare name", patches: [{ file: WB, from: 'exe: keepSeam.exists(ssh) ? ssh : "ssh.exe"', to: 'exe: "ssh.exe"' }], expect: [/^work: the ssh keep args/] },
  { name: "work state keeps no pid", patches: [{ file: WB, from: PIDW, to: PIDN }], expect: [/^work: the state file keeps the Edge keep's pid/] },
  { name: "work ssh failure is not caught", patches: [{ file: WB, from: 'catch (e) { return blocked(io, `the tunnel was not started: ${e.message}`, e.unblocks || "proc keep working for the ssh tunnel"); }', to: "catch (e) { throw e; }" }], expect: [/^work: proc.exe missing \(tunnel down\)/, /^work: a failed ssh keep/] },
  { name: "work Edge keep failure unblocks text is lost", patches: [{ file: WB, from: "e.unblocks || \"a readable Local State in the audit profile folder (it was not touched)\"", to: '"a readable Local State in the audit profile folder (it was not touched)"' }], expect: [/^work: proc.exe missing \(tunnel up\)/] },
  { name: "work: a live Edge keep is not handled", patches: [{ file: WB, from: "if (child?.already) {", to: "if (false) {" }], expect: [/^work: an Edge keep that is live/] },
  { name: "work: the ssh spawn comes back (detached)", patches: [{ file: WB, from: "keepProcess({ ...KEEP_SSH, exe: keepSeam.exists(ssh) ? ssh : \"ssh.exe\", args }, keepSeam);", to: "const c = spawn(\"ssh.exe\", args, { detached: true, stdio: \"ignore\" }); c.on(\"error\", () => {}); c.unref();" }, { file: WB, from: 'import { spawnSync } from "node:child_process";', to: 'import { spawn, spawnSync } from "node:child_process";' }], expect: [/^guard: work-browser, direct-browser/, /^guard: work-browser has no spawn of ssh.exe/, /^work: open exits 0 and starts exactly two keeps/] },
  { name: "direct Edge keep name wrong", patches: [{ file: DB, from: 'name: "pewp-direct-edge"', to: 'name: "pewp-direct-edgeX"' }], expect: [/^direct: open exits 0 and runs exactly one keep/] },
  { name: "direct state keeps no pid", patches: [{ file: DB, from: PIDW, to: PIDN }], expect: [/^direct: the state file keeps the pid/] },
  { name: "direct: a live keep is not handled", patches: [{ file: DB, from: "if (child?.already) {", to: "if (false) {" }], expect: [/^direct: a keep that is live/] },
  { name: "direct: the detached spawn comes back", patches: [{ file: DB, from: "keep: KEEP_EDGE }, { keepState: true }", to: "keep: KEEP_EDGE, options: { detached: true, stdio: \"ignore\" } }, { keepState: true }" }], expect: [/^guard: work-browser, direct-browser/] },
  { name: "clean Edge keep name wrong", patches: [{ file: CB, from: 'name: "pewp-clean-edge"', to: 'name: "pewp-clean-edgeX"' }], expect: [/^clean: open exits 0 and runs exactly one keep/] },
  { name: "clean state keeps no pid", patches: [{ file: CB, from: PIDW, to: PIDN }], expect: [/^clean: the state file keeps the pid/] },
  { name: "clean: a live keep is not handled", patches: [{ file: CB, from: "if (child?.already) {", to: "if (false) {" }], expect: [/^clean: a keep that is live/] },
  { name: "clean: the keep's unblocks text is lost", patches: [{ file: CB, from: 'e.unblocks || "a writable', to: '"a writable' }], expect: [/^clean: proc.exe missing/] },
  { name: "vantage keep name wrong", patches: [{ file: VA, from: 'name: "pewp-vantage-edge"', to: 'name: "pewp-vantage-edgeX"' }], expect: [/^vantage: launchBrowser runs exactly one keep/] },
  { name: "vantage returns no pid", patches: [{ file: VA, from: "return { pid: child.pid, port, profile: prof };", to: "return { pid: null, port, profile: prof };" }], expect: [/^vantage: launchBrowser returns the pid/] },
  { name: "vantage: a keep error is not a Blocked", patches: [{ file: VA, from: "if (e instanceof KeepError) throw new Blocked(e.what, e.unblocks);", to: "" }], expect: [/^vantage: proc.exe missing/, /^vantage: a failed keep/] },
  { name: "vantage: a live keep is not handled", patches: [{ file: VA, from: "if (child.already) {", to: "if (false) {" }], expect: [/^vantage: a keep that is live/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-browser-keeps.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "BROWSER KEEPS", scenarios, MUTANTS, scriptsDir, argv: A.filter((a) => a !== "--mutants") }));
}
