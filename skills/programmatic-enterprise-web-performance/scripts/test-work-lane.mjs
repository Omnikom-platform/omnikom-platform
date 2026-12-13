// Tests for work-lane.mjs (AUDIT-MINUTES): every unread source has a BLOCKED line (the typed Bing suggestions are tested in test-browse-lanes.mjs). Stubs only: no browser, no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";   // --mutants, --mutant-child, --targets-only (below)
const HERE = path.dirname(fileURLToPath(import.meta.url));
// --mutants (CHROME-SWAP-2 review): watched-fail through lib-test-kit's main. Each fault patches a copy of scripts/; this file is started again with
// WORK_LANE_UNDER_TEST at the copy's work-lane.mjs and the named cases must go red. --targets-only: the landing-time count (mutant-targets.mjs).
export const MUTANTS = [
  { name: "the related searches skip the pool lease (a fixed port, the work browser's way)", patches: [{ file: "work-lane.mjs", from: "d.launch({}, async (_c, { port, exit, runId }) => {", to: "(async (_o, w) => w(null, { port: 9222 }))({}, async (_c, { port, exit, runId }) => {" }], expect: [/lease a pool profile/] },
  { name: "workPort put back into the related searches", patches: [{ file: "work-lane.mjs", from: "const V = await d.vantage(); let cdp = null, tab = null; const opened = [];", to: "if (d.workPort) port = Number(await d.workPort()) || port; const V = await d.vantage(); let cdp = null, tab = null; const opened = [];" }], expect: [/lease a pool profile/, /no search-engine part of work-lane\.mjs names the work browser/] },
  { name: "the pool tab is left open", patches: [{ file: "work-lane.mjs", from: "if (tab) await V.closePage(cdp, tab.targetId);", to: "if (tab && false) await V.closePage(cdp, tab.targetId);" }], expect: [/lease a pool profile/] },
  { name: "no warm profile: the BLOCKED line sends the owner to the work browser", patches: [{ file: "work-lane.mjs", from: '"a warm Chrome profile in the pool (omnikom warm), then run again"', to: '"node work-browser.mjs open, then run again"' }], expect: [/names the pool, not the work browser/] },
  { name: "the work lane line drops the pool exit and profile", patches: [{ file: "work-lane.mjs", from: '" exit=" + r.exit + " profile=" + r.profile', to: '" "' }], expect: [/names the Chrome pool exit and profile/] },
];
if (["--mutants", "--mutant-child", "--targets-only"].some((f) => process.argv.includes(f))) {
  const { spawnSync } = await import("node:child_process");
  const scenarios = async (dir) => {
    const c = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(HERE, "netguard-import.mjs")).href, fileURLToPath(import.meta.url)], { env: { ...process.env, WORK_LANE_UNDER_TEST: path.join(dir, "work-lane.mjs") }, encoding: "utf8", timeout: 120000, windowsHide: true });
    const rows = String(c.stdout || "").split(/\r?\n/).map((l) => /^(ok   |FAIL )(.*)$/.exec(l)).filter(Boolean).map((m) => ({ name: m[2], ok: m[1] === "ok   ", detail: m[2] }));
    return rows.length ? rows : [{ name: "crashed: test-work-lane gave no case line (exit " + c.status + ")", ok: false, detail: String(c.stderr || "").slice(0, 400) }];
  };
  process.exit(await main({ label: "WORK LANE", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) }));
}
const W = await import(process.env.WORK_LANE_UNDER_TEST ? pathToFileURL(process.env.WORK_LANE_UNDER_TEST).href : new URL("./work-lane.mjs", import.meta.url).href);
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const nap = async () => {};

await t("every source with no reader has a BLOCKED line with what unblocks it; none is a Google page", () => {
  eq(W.NO_READER.length >= 7, true);
  for (const [what, why, unb] of W.NO_READER) { const l = W.blockedLine(what, why, unb); eq(/^BLOCKED: .+ \| unblocks: .+/.test(l), true, what); eq(/google/i.test(l), false, what); }
});

await t("station rows: two stations of a fake run give two rows with ms, phrases and walls; a walled station shows blocked (BROWSE-TIMING2)", async () => {
  let clock = Date.parse("2026-01-01T00:00:00.000Z"); const now = () => clock, stops = [], rows = [];
  const a = await W.runStation("bing suggestions", async () => { clock += 4000; return { asked: 3, wrote: 3 }; }, { now, stops }); rows.push(a.row);
  const b = await W.runStation("google suggestions", async () => { clock += 2500; stops.push({ host: "google", reason: "a robot page" }); return { asked: 2, wrote: 0 }; }, { now, stops }); rows.push(b.row);
  eq(a.result, { asked: 3, wrote: 3 });
  eq(rows, [
    { station: "bing suggestions", phrases: 3, started: "2026-01-01T00:00:00.000Z", ended: "2026-01-01T00:00:04.000Z", ms: 4000, walls: 0, exit: 0, blocked: false },
    { station: "google suggestions", phrases: 2, started: "2026-01-01T00:00:04.000Z", ended: "2026-01-01T00:00:06.500Z", ms: 2500, walls: 1, exit: 0, blocked: true }]);
});
await t("a station that throws still leaves a row: exit 1, blocked, and the error is passed on as a result", async () => {
  let clock = 0; const x = await W.runStation("ads", async () => { clock += 10; throw new Error("tab failed"); }, { now: () => clock, stops: [] });
  eq([x.row.exit, x.row.blocked, x.row.ms, x.row.phrases], [1, true, 10, 0]); eq(x.error, "tab failed");
});
await t("the lane file written by main is the object that holds the stations list, and every typed station goes through the timer", () => {
  const src = fs.readFileSync(path.join(HERE, "work-lane.mjs"), "utf8");
  eq(/const out = \{[^\n]*stations: \[\]/.test(src) && /writeFileSync\(path\.join\(lanes, "work\.json"\), JSON\.stringify\(out/.test(src), true);
  for (const s of ["bing related searches", "ads library", "bing results"]) eq(src.includes('station("' + s + '"'), true, s);
});
for (const [station, host] of [["bing suggestions", "www.bing.com"], ["google suggestions", "www.google.com"], ["ads library", "adstransparency"]]) {
  await t("BROWSE-TMF2: " + station + " after a robot page: the row shows walls 1 and blocked, the wall is in the lane's stops once", async () => {
    const stops = []; let clock = 0;
    const x = await W.runStation(station, async () => { clock += 5; return { asked: 2, wrote: 0, rows: [], set: [], stops: [{ host, reason: "a robot page" }] }; }, { now: () => clock, stops });
    eq([x.row.walls, x.row.blocked, x.row.exit], [1, true, 0]); eq(stops.length, 1);
  });
}
await t("BROWSE-TMF2: main does not add a typed station's stops after its timer stopped", () => {
  const src = fs.readFileSync(process.env.WORK_LANE_UNDER_TEST || path.join(HERE, "work-lane.mjs"), "utf8");
  eq(/out\.stops\.push\(\.\.\.(s|g|a)\.stops\)/.test(src), false);
});
await t("CHROME-SWAP-2: the Bing related searches lease a pool profile (launch) and never ask workPort; the lane reads through the pool fake", async () => {
  const os = await import("node:os"); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wl-")); const log = { launch: 0, port: null, typed: [], closed: 0 };
  const d = { workPort: async () => { throw new Error("workPort asked"); }, launch: async (o, work) => { log.launch++; return work(null, { port: 9333 }); },
    vantage: async () => ({ connect: async (p) => { log.port = p; return { close() {} }; }, openPlain: async () => ({ sessionId: "s", targetId: "t" }), tabConn: () => ({}), closePage: async () => { log.closed++; } }) };
  const rel = { reach: async () => ({ ok: true }), type: async (c, q) => { log.typed.push(q); return { ok: true, matched: true }; }, read: async () => ({ text: "results", list: [] }), sleep: async () => {}, pauseMs: 0 };
  const out = { parts: {}, blocked: [], stops: [], stations: [] };
  const station = async (name, fn) => { const x = await W.runStation(name, fn, { stops: out.stops }); out.stations.push(x.row); if (x.error) throw new Error(x.error); return x.result; };
  await W.relatedInPool({ ctx: { pewp: tmp, business: { market: { language: "en" } } }, seeds: ["plumber near me"], station, deadline: Infinity, out, lanes: tmp, d, rel });
  eq([log.launch, log.port, log.typed, log.closed], [1, 9333, ["plumber near me"], 1]); eq(out.stations.map((r) => r.station), ["bing related searches"]); eq(out.parts.bingRelated.seeds, 1, JSON.stringify(out.blocked));
  fs.rmSync(tmp, { recursive: true, force: true });
});
await t("CHROME-SWAP-2: a pool with no warm profile gives a BLOCKED line that names the pool, not the work browser", async () => {
  const out = { parts: {}, blocked: [], stops: [], stations: [] };
  await W.relatedInPool({ ctx: { pewp: "x" }, seeds: ["a"], station: async (n, fn) => fn(), deadline: Infinity, out, lanes: "x", d: { launch: async () => { throw new Error("no exit has a warm profile"); }, vantage: async () => ({}) } });
  eq(out.blocked.length, 1); eq(/work-browser|Edge/i.test(out.blocked[0]), false, out.blocked[0]);
});
await t("CHROME-SWAP-2: no search-engine part of work-lane.mjs names the work browser (only the ads library asks workPort)", () => {
  const src = fs.readFileSync(process.env.WORK_LANE_UNDER_TEST || path.join(HERE, "work-lane.mjs"), "utf8").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "")).join("\n");
  const a = src.indexOf('if (argv.includes("--ads"))'), b = src.indexOf("if (Date.now() < deadline)", a);
  eq(a > 0 && b > a, true, "anchors");
  eq(/workPort|work-browser\.mjs|omnikom-audit-browser/.test(src.slice(0, a) + src.slice(b)), false);
});
await t("CHROME-SWAP-2 review: the work lane line names the Chrome pool exit and profile the related searches leased", async () => {
  const os = await import("node:os"); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wl-"));
  const d = { launch: async (o, work) => work(null, { port: 9333, exit: "us-3", runId: "chrome-us-3-b" }),
    vantage: async () => ({ connect: async () => ({ close() {} }), openPlain: async () => ({ sessionId: "s", targetId: "t" }), tabConn: () => ({}), closePage: async () => {} }) };
  const rel = { reach: async () => ({ ok: true }), type: async () => ({ ok: true, matched: true }), read: async () => ({ text: "results", list: [] }), sleep: async () => {}, pauseMs: 0 };
  const out = { parts: {}, blocked: [], stops: [], stations: [] };
  await W.relatedInPool({ ctx: { pewp: tmp, business: { market: { language: "en" } } }, seeds: ["plumber near me"], station: async (nm, fn) => fn(), deadline: Infinity, out, lanes: tmp, d, rel });
  fs.rmSync(tmp, { recursive: true, force: true });
  eq([out.parts.bingRelated.exit, out.parts.bingRelated.profile], ["us-3", "chrome-us-3-b"]);
  eq(/^WORK LANE: .*Chrome pool exit=us-3 profile=chrome-us-3-b/.test(W.workLaneLine(out, 5)), true, W.workLaneLine(out, 5));
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
