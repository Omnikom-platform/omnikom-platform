// warm-profile.mjs -- PROFILE-WARM: the WARM step. A new or worn kept profile is warmed by a few typed searches spread over time at a slow pace
// (HEAD 03:27 (2)); it is marked warm only after clean reads. Google is reached like a person (reachEngine, BROWSE) and the query is typed:
// this file never sends Page.navigate to a google host and never builds a /search URL (CLAUDE.md rule 4). No image grid is solved or clicked.
// warmProfile(dir, exit, { conn, now, sleep, rand, rest, writeState, reach, typeQuery }) -> { state, reads, wall }
// CLI: node warm-profile.mjs <exit> [--dry-run] [--root <dir>]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { isMain } from "./lib-main.mjs";
import { EXPR_RESULTS, EXPR_HTML } from "./lib-google-typed.mjs";
import { reachedConn, RESULTS_MS } from "./lib-reach-engine.mjs";
import { makeExitRest } from "./lib-pace.mjs";

export const SEARCHES = 3;
export const GAP_MIN_MS = 60000, GAP_MAX_MS = 180000;   // between two warm searches
// plain everyday searches: no client name, place or fact, no operators
export const WARM_QUERIES = ["weather tomorrow", "how to boil an egg", "best way to learn guitar", "healthy dinner ideas", "how long to bake potatoes", "easy stretching exercises", "how to remove a coffee stain", "what is a good book to read"];
// the consent page's own "Reject all" button: its centre, or null when the page shows none
export const EXPR_CONSENT = '(function(){var b=[].slice.call(document.querySelectorAll("button")).filter(function(x){return /^\\s*reject all\\s*$/i.test(x.innerText||"");})[0];if(!b)return null;var r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()';
const WALL_RE = /unusual traffic|not a robot|\/sorry\//i;

const evalValue = async (conn, expression) => { try { const r = await conn.send("Runtime.evaluate", { expression, returnByValue: true }); return r && r.result ? r.result.value : null; } catch { return null; } };
async function pressConsent(conn) {
  const at = await evalValue(conn, EXPR_CONSENT);
  if (!at || typeof at.x !== "number") return false;
  await conn.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await conn.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", clickCount: 1 });
  return true;
}
// the default seams: BROWSE's lib-reach-engine.mjs, imported lazily so a test with fakes never needs it
const defaultReach = async (conn, name, o) => (await import("./lib-reach-engine.mjs")).reachEngine(conn, name, o);const defaultType = async (conn, query, o) => (await import("./lib-reach-engine.mjs")).typeQuery(conn, query, o);

export async function warmProfile(dir, exit, { conn, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rand = Math.random, rest = null, writeState = defaultWrite, reach = defaultReach, typeQuery = defaultType } = {}) {
  const start = Math.floor(rand() * WARM_QUERIES.length);
  const queries = Array.from({ length: SEARCHES }, (_, i) => WARM_QUERIES[(start + i) % WARM_QUERIES.length]);
  let reads = 0, cur = conn;   // cur: the tab the lane works in; a result that opens in a new tab becomes it (reachedConn)
  for (let i = 0; i < queries.length; i++) {
    if (i > 0) await sleep(GAP_MIN_MS + rand() * (GAP_MAX_MS - GAP_MIN_MS));
    const at = await reach(cur, "google");
    if (!at || !at.ok) return { state: "cold", reads, wall: false, reason: "google not reached" };
    cur = reachedConn(at, cur);
    await pressConsent(cur);
    await typeQuery(cur, queries[i]);
    let res = null;
    for (let w = 0; w < RESULTS_MS / 500 && !(res && /^\/(search|sorry)/.test(String(res.path))); w++) { res = await evalValue(cur, EXPR_RESULTS); if (!(res && /^\/(search|sorry)/.test(String(res.path)))) await sleep(500); }
    const html = String(await evalValue(cur, EXPR_HTML) || "");
    if (!res || !/^\/(search|sorry)/.test(String(res.path))) return { state: "cold", reads, wall: false, reason: "no result in " + RESULTS_MS / 1000 + " s" };
    if (/^\/sorry/.test(String(res.path)) || WALL_RE.test(html)) { if (rest) rest.hold(exit); return { state: "cold", reads, wall: true }; }
    const rows = (html.match(/<h3[\s>]/g) || []).length;
    if (rows < 1 || res.value !== queries[i]) return { state: "cold", reads, wall: false, reason: "no clean results" };
    reads++;
  }
  const state = { state: "warm", exit, warmedAt: now() };
  writeState(dir, state);   // last: a profile is warm only after every search read clean
  return { state: "warm", reads, wall: false };
}
function defaultWrite(dir, s) { fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify(s), "utf8"); }

export const stateOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "profile.json"), "utf8")).state || "unmarked"; } catch { return "unmarked"; } };
const rootDefault = () => process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");

// seams (tests): withEdge, portForExit, rest, and the warmProfile seams (reach, typeQuery, now, sleep, rand); the exit rest is in memory only (CLAUDE.md rule 4)
export async function main(argv, { withEdge = null, portForExit = null, rest = makeExitRest(), ...seam } = {}) {
  const exit = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--root");
  const root = argv.includes("--root") ? argv[argv.indexOf("--root") + 1] : rootDefault();
  if (!exit) { console.error("usage: warm-profile.mjs <exit> [--dry-run] [--root <dir>]"); return 2; }
  const prefix = "omnikom-chrome-" + exit + "-";
  const listDirs = () => (fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith(prefix)).map((e) => e.name).sort() : []);
  const dirs = listDirs();
  for (const n of dirs) console.log(n + "  " + stateOf(path.join(root, n)));
  if (argv.includes("--dry-run")) { if (!dirs.length) console.log("no profiles for exit " + exit); return 0; }
  const { makeWarmPool } = await import("./lib-warm-pool.mjs");
  withEdge = withEdge || (await import("../collector/src/us-browser-reader.mjs")).withEdge;
  portForExit = portForExit || (await import("../collector/src/exits.mjs")).portForExit;
  const reasons = new Map();
  const pool = makeWarmPool({ root, rest, warm: async (dir, e) => { const r = await withEdge({ socksPort: portForExit(e), profileDir: dir, allowCold: true }, (conn) => warmProfile(dir, e, { conn, rest, ...seam })); if (r && r.reason) reasons.set(path.basename(dir), r.reason); return r; } });
  await pool.ensure(exit); await pool.tick();
  const after = listDirs();   // read again: ensure makes a new exit's -a and -b
  let notWarm = 0;
  for (const n of after) { const s = stateOf(path.join(root, n)); if (s !== "warm") notWarm++; console.log(n + "  now " + s + (reasons.get(n) ? " (" + reasons.get(n) + ")" : "")); }
  return notWarm ? 1 : 0;   // 1: a profile of the exit is not warm after the run (registry "warm" exits)
}
if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
