// PROFILE-WARM phase A test (written red first). Usage: node --import <netguard-import.mjs url> test-warm-profile.mjs [--scripts <dir>] [--no-mutants]
// Stub launchers throw; nothing here reaches Edge or the internet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-warm-profile.mjs [--scripts <dir>] [--no-mutants]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const fail = async (p) => { try { await p; return null; } catch (e) { return e; } };
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

import { spawnSync } from "node:child_process";
import * as typed from "./lib-google-typed.mjs";
import { RESULTS_MS } from "./lib-reach-engine.mjs";
import { makeExitRest } from "./lib-pace.mjs";
const SERP = (n) => "<html><body>" + Array.from({ length: n }, (_, i) => "<div class=g><a href='https://r" + i + ".example/'><h3>Result " + i + "</h3></a></div>").join("") + "</body></html>";
const WALL = "<html><title>Sorry</title><body>Our systems have detected unusual traffic from your computer network</body></html>";
const CONSENT = "<html><body><button>Reject all</button><button>Accept all</button></body></html>";
// a fake google.com page over raw CDP: consent first when asked, then one HTML per search
function fakePage(m, { consent = false, serps }) {
  const ev = [], nav = [], clicks = [];
  let search = -1, typedText = "", lastTyped = "", onConsent = consent, onResults = false, reaches = 0;
  const conn = { async send(method, p = {}) {
    ev.push(method);
    if (method === "Page.navigate") { nav.push(p.url); onResults = false; return {}; }
    if (method === "Input.dispatchMouseEvent" && p.type === "mousePressed") clicks.push({ x: p.x, y: p.y, onConsent });
    if (method === "Input.dispatchMouseEvent" && onConsent && p.type === "mouseReleased") onConsent = false;
    if (method === "Input.dispatchKeyEvent" && p.type === "keyDown" && p.key !== "Enter") typedText += p.text;   // one keyDown with text per character, no char event (GOOGLE-KEYS-ONCE)
    if (method === "Input.dispatchKeyEvent" && p.key === "Enter" && p.type === "keyDown") { search++; onResults = true; lastTyped = typedText; typedText = ""; }
    if (method === "Runtime.evaluate") {
      const e = p.expression, cur = serps[Math.min(Math.max(search, 0), serps.length - 1)];
      const val = (v) => ({ result: { value: v } });
      if (m.EXPR_CONSENT && e === m.EXPR_CONSENT) return val(onConsent ? { x: 50, y: 60 } : null);
      if (e === typed.EXPR_BOX) return val(onConsent ? null : { x: 10, y: 10 });
      if (e === typed.EXPR_RESULTS) return val(cur.never ? { path: "/", value: "" } : onResults ? { path: cur.wall ? "/sorry/index" : "/search", value: cur.wall ? null : lastTyped } : { path: "/", value: "" });
      if (e === typed.EXPR_HTML) return val(onConsent ? CONSENT : onResults ? cur.html : "<html>home</html>");
      if (e === typed.EXPR_NEXT) return val(null);
      return val(null);
    }
    return {};
  } };
  // BROWSE seams: reachEngine opens google.com like a person (no Page.navigate), typeQuery types the query one key per character
  const reach = async () => { reaches++; onResults = false; return { ok: true, host: "www.google.com" }; };
  const typeQuery = async (c, q) => { for (const ch of q) await typed.typeKey(c, ch); await typed.pressEnter(c); };
  return { conn, ev, nav, clicks, reach, typeQuery, reaches: () => reaches, typedLog: () => typedText };
}
function clock() { let t = 1_000_000; const sleeps = []; return { now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; }, sleeps }; }
const lowRand = () => 0.5;
async function scenarios(dir) {
  const results = [], check = checker(results);
  const m = await imp(dir, "warm-profile.mjs");
  const tmp = mkTmp("warmprof");
  try {
    const run = async (name, opts) => {
      const d = path.join(tmp, name); writeFile(path.join(d, "profile.json"), { state: "cold", exit: "us" });
      const pg = fakePage(m, opts), ck = clock(), rest = makeExitRest({ now: ck.now }), writes = [], order = [];
      const origSend = pg.conn.send; pg.conn.send = async (a, b) => { order.push("cdp"); return origSend(a, b); };
      const out = await m.warmProfile(d, "us", { conn: pg.conn, reach: pg.reach, typeQuery: pg.typeQuery, now: ck.now, sleep: ck.sleep, rand: lowRand, rest, writeState: (dd, s) => { writes.push(s); order.push("write"); writeFile(path.join(dd, "profile.json"), s); } });
      return { out, pg, ck, rest, writes, order, d };
    };
    // (a) consent
    const a = await run("a", { consent: true, serps: [{ html: SERP(5) }, { html: SERP(5) }, { html: SERP(5) }] });
    const rejectPresses = a.pg.clicks.filter((c) => c.onConsent).length;
    check("(a) a consent page gets exactly one press on its own 'Reject all', then the typed searches", rejectPresses === 1 && a.out && a.out.reads === 3, "consent presses " + rejectPresses + "; out " + JSON.stringify(a.out));
    // (b) three clean searches
    const b = await run("b", { serps: [{ html: SERP(6) }, { html: SERP(7) }, { html: SERP(4) }] });
    const pj = readJ(path.join(b.d, "profile.json"));
    check("(b) 3 typed searches with results: state warm, warmedAt set, profile.json written last", b.out && b.out.state === "warm" && b.out.reads === 3 && pj && pj.state === "warm" && typeof pj.warmedAt === "number" && b.order[b.order.length - 1] === "write" && b.order.filter((x) => x === "write").length === 1, "out " + JSON.stringify(b.out) + "; json " + JSON.stringify(pj) + "; writes " + b.order.filter((x) => x === "write").length);
    // (c) wall on the 2nd
    const c = await run("c", { serps: [{ html: SERP(5) }, { wall: true, html: WALL }, { html: SERP(5) }] });
    const pc = readJ(path.join(c.d, "profile.json"));
    check("(c) the 2nd search hits a wall: stays cold, profile.json not warm, the exit rests 2 min, no grid clicked", c.out && c.out.state === "cold" && c.out.wall && pc && pc.state !== "warm" && c.rest.resting("us") && c.rest.nextWake(["us"]) - c.ck.now() <= 120000 && c.rest.nextWake(["us"]) - c.ck.now() > 100000 && c.pg.clicks.length <= 2, "out " + JSON.stringify(c.out) + "; json " + JSON.stringify(pc) + "; resting " + c.rest.resting("us") + "; clicks " + c.pg.clicks.length);
    // (d) 0 rows, no wall
    const d = await run("d", { serps: [{ html: SERP(0) }, { html: SERP(0) }, { html: SERP(0) }] });
    check("(d) a results page with 0 rows and no wall is not a clean read: stays cold", d.out && d.out.state === "cold" && !d.out.wall && readJ(path.join(d.d, "profile.json")).state !== "warm", "out " + JSON.stringify(d.out));
    // (e) delays and navigation
    const gaps = b.ck.sleeps.filter((ms) => ms >= 30000);
    check("(e) the delays between searches are 60-180 s by the fake clock (2 gaps for 3 searches)", gaps.length === 2 && gaps.every((ms) => ms >= 60000 && ms <= 180000), JSON.stringify(gaps));
    check("(e) no Page.navigate to any google host: google.com is reached like a person (reachEngine), 3 times for 3 searches (m6)", b.pg.nav.filter((u) => /google\./i.test(u)).length === 0 && b.pg.reaches() === 3, "navigates " + JSON.stringify(b.pg.nav) + "; reaches " + b.pg.reaches());
    const q = m.WARM_QUERIES;
    check("the warm queries are a fixed list of >=3 plain everyday searches with no client word", Array.isArray(q) && q.length >= 3 && q.every((s) => typeof s === "string" && s.length > 3 && !/https?:|\.com/.test(s)), JSON.stringify(q));
    // CLI: a dry run prints each profile's state from a temp folder, spawns nothing
    const root = path.join(tmp, "profiles");
    writeFile(path.join(root, "omnikom-chrome-us-a", "profile.json"), { state: "warm", exit: "us", warmedAt: 5 });
    writeFile(path.join(root, "omnikom-chrome-us-b", "profile.json"), { state: "worn", exit: "us" });
    const cli = spawnSync(process.execPath, [path.join(dir, "warm-profile.mjs"), "us", "--dry-run", "--root", root], { encoding: "utf8", timeout: 20000, env: { ...process.env, PEWP_NO_REAL_EDGE: "1" } });
    const out = String(cli.stdout || "");
    check("the warm command with --dry-run prints each profile's state and exits 0", cli.status === 0 && /omnikom-chrome-us-a[^\n]*warm/.test(out) && /omnikom-chrome-us-b[^\n]*worn/.test(out), "exit " + cli.status + "; out " + out.slice(0, 200) + "; err " + String(cli.stderr || "").slice(0, 200));
    // F4: the warm CLI rests the exit after a wall: the other side of the same exit is not warmed in this run
    const root2 = path.join(tmp, "profiles2");
    writeFile(path.join(root2, "omnikom-chrome-us-a", "profile.json"), { state: "cold", exit: "us" });
    writeFile(path.join(root2, "omnikom-chrome-us-b", "profile.json"), { state: "cold", exit: "us" });
    const pg2 = fakePage(m, { serps: [{ wall: true, html: WALL }, { html: SERP(5) }, { html: SERP(5) }] }), ck2 = clock(), rest2 = makeExitRest({ now: ck2.now }), edgeDirs = [];
    const withEdge = async (o, fn) => { edgeDirs.push(path.basename(o.profileDir)); return fn(pg2.conn); };
    const logs = []; const origLog = console.log; console.log = (...x) => logs.push(x.join(" "));
    const mainErr = await fail(typeof m.main === "function" ? m.main(["us", "--root", root2], { withEdge, portForExit: () => 1, rest: rest2, reach: pg2.reach, typeQuery: pg2.typeQuery, now: ck2.now, sleep: ck2.sleep, rand: lowRand }) : Promise.reject(new Error("main is not exported")));
    console.log = origLog;
    check("(f4) the warm CLI: after a wall on profile -a the exit rests and profile -b is never warmed in this run", !mainErr && edgeDirs.length === 1 && edgeDirs[0] === "omnikom-chrome-us-a" && rest2.resting("us"), "err " + (mainErr && mainErr.message) + "; warmed " + JSON.stringify(edgeDirs) + "; resting " + rest2.resting("us"));
    // (g) a result that never comes is "no result in N s", not a wall, and puts no rest.hold; N is the engine reader's own wait
    const g = await run("g", { serps: [{ never: true, html: "<html>home</html>" }] });
    const waited = g.ck.sleeps.filter((ms) => ms <= 1000).reduce((s, x) => s + x, 0);
    check("(g) no result page: wall false, reason 'no result in " + RESULTS_MS / 1000 + " s', no rest.hold", g.out && g.out.wall === false && g.out.reason === "no result in " + RESULTS_MS / 1000 + " s" && !g.rest.resting("us"), "out " + JSON.stringify(g.out) + "; resting " + g.rest.resting("us"));
    check("(g) the wait for the result page equals the reader's RESULTS_MS (imported)", waited >= RESULTS_MS && waited <= RESULTS_MS + 1000, "waited " + waited + " vs " + RESULTS_MS);
    const root3 = path.join(tmp, "profiles3");
    writeFile(path.join(root3, "omnikom-chrome-us-a", "profile.json"), { state: "cold", exit: "us" });
    writeFile(path.join(root3, "omnikom-chrome-us-b", "profile.json"), { state: "worn", exit: "us" });
    const pg3 = fakePage(m, { serps: [{ never: true, html: "<html>home</html>" }] }), ck3 = clock(), rest3 = makeExitRest({ now: ck3.now });
    const logs3 = []; const ol3 = console.log; console.log = (...x) => logs3.push(x.join(" "));
    await fail(m.main(["us", "--root", root3], { withEdge: async (o, fn) => fn(pg3.conn), portForExit: () => 1, rest: rest3, reach: pg3.reach, typeQuery: pg3.typeQuery, now: ck3.now, sleep: ck3.sleep, rand: lowRand }));
    console.log = ol3;
    check("(g) the CLI prints name, now, state and the reason in brackets for a cold profile", logs3.some((l) => /^omnikom-chrome-us-a  now cold \(no result in 15 s\)$/.test(l)), JSON.stringify(logs3));
    // (h) a new exit: ensure makes -a and -b; each is printed after ensure, and a profile left cold makes exit 1 (UNIFY review rows 34, 35)
    const root4 = path.join(tmp, "profiles4"); fs.mkdirSync(root4, { recursive: true });
    const logs4 = []; const ol4 = console.log; console.log = (...x) => logs4.push(x.join(" "));
    let code4 = null; const err4 = await fail((async () => { code4 = await m.main(["us2", "--root", root4], { withEdge: async () => ({ state: "cold", reason: "google not reached" }), portForExit: () => 1082 }); })());
    console.log = ol4;
    check("(h) a new exit: the CLI prints a line for each new profile after ensure", !err4 && logs4.some((l) => /^omnikom-chrome-us2-a  now cold \(google not reached\)$/.test(l)) && logs4.some((l) => /^omnikom-chrome-us2-b  now cold \(google not reached\)$/.test(l)), "err " + (err4 && err4.message) + "; lines " + JSON.stringify(logs4));
    check("(h) a new exit whose profiles stay cold: the CLI returns exit 1", code4 === 1, "code " + code4 + "; err " + (err4 && err4.message));
    const reg = readJ(path.resolve(dir, "../../../tools/omnikom-cli/registry.json"));
    const row = reg && reg.commands && reg.commands.warm;
    check("registry.json has a thin 'warm' row for scripts/warm-profile.mjs and this test", row && /scripts\/warm-profile\.mjs$/.test(row.script) && /test-warm-profile\.mjs$/.test(row.test) && row.summary.length <= 100, JSON.stringify(row));
    check("(h) the registry 'warm' row says what the script does: --root is the profiles folder, exit 1 is a profile not warm, the output names 'now <state>' and the reason", row && !/skill folder/.test(row.usage) && /profiles folder/.test(row.usage) && row.exits && row.exits["1"] && /not warm/.test(row.exits["1"]) && /now <state>/.test(row.output) && /reason/.test(row.output), JSON.stringify(row && { usage: row.usage, exits: row.exits, output: row.output }));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "m8: the result wait is back to 10 s", patches: [{ file: "warm-profile.mjs", from: "w < RESULTS_MS / 500", to: "w < 20" }], expect: [/^\(g\) the wait/] },
  { name: "m9: a missing result is a wall again", patches: [{ file: "warm-profile.mjs", from: 'return { state: "cold", reads, wall: false, reason: "no result in " + RESULTS_MS / 1000 + " s" };', to: '{ if (rest) rest.hold(exit); return { state: "cold", reads, wall: true }; }' }], expect: [/^\(g\) no result page/] },
  { name: "m10: the reason is dropped from the print", patches: [{ file: "warm-profile.mjs", from: "(reasons.get(n) ? \" (\" + reasons.get(n) + \")\" : \"\")", to: "\"\"" }], expect: [/^\(g\) the CLI prints/] },
  { name: "m1: a profile is warm after 1 clean read, not 3", patches: [{ file: "warm-profile.mjs", from: "export const SEARCHES = 3;", to: "export const SEARCHES = 1;" }], expect: [/^\(e\) the delays/] },
  { name: "m6: warmProfile loads google by a Page.navigate", patches: [{ file: "warm-profile.mjs", from: "    const at = await reach(cur, \"google\");", to: "    await cur.send(\"Page.navigate\", { url: \"https://www.google.com/\" });\n    const at = await reach(cur, \"google\");" }], expect: [/^\(e\) no Page\.navigate/] },
  { name: "m11: the CLI prints from the folder list read before ensure", patches: [{ file: "warm-profile.mjs", from: "const after = listDirs();", to: "const after = dirs;" }], expect: [/^\(h\) .*line/] },
  { name: "m12: the CLI returns 0 always", patches: [{ file: "warm-profile.mjs", from: "return notWarm ? 1 : 0;", to: "return 0;" }], expect: [/^\(h\) .*exit 1/] },
  { name: "m7: the warm CLI passes no rest", patches: [{ file: "warm-profile.mjs", from: "warmProfile(dir, e, { conn, rest, ...seam })", to: "warmProfile(dir, e, { conn, ...seam })" }], expect: [/^\(f4\)/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM PROFILE", scenarios, MUTANTS, scriptsDir, argv: A }));
