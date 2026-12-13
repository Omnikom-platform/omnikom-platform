// test-human-pointer.mjs — proof of lib-human-pointer's humanMove / humanClick (CAPTCHA-1, owner 2026-12-13: a checkbox click with no mouse
// movement is the worst robot signal). Injected io + injected rand + injected sleep: no browser, no network. Exit 0 = all pass.
// Usage: node test-human-pointer.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
const lcg = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };   // seeded: the same numbers every run
// one recorder: io events and sleeps share ONE log so their order can be asserted
function rec(seed) {
  const ev = [];
  return { ev, rand: lcg(seed),
    io: { moveXY: async (x, y) => { ev.push({ k: "move", x, y }); }, pressXY: async (x, y) => { ev.push({ k: "press", x, y }); }, releaseXY: async (x, y) => { ev.push({ k: "release", x, y }); } },
    sleep: async (ms) => { ev.push({ k: "sleep", ms }); } };
}
const moves = (ev) => ev.filter((e) => e.k === "move");
async function scenarios(dir) {
  const results = [], check = checker(results);
  const { humanMove, humanClick } = await import(pathToFileURL(path.join(dir, "lib-human-pointer.mjs")).href + "?" + Math.random());
  const eq = (a, b, m) => check(m, JSON.stringify(a) === JSON.stringify(b), "got " + JSON.stringify(a) + " want " + JSON.stringify(b));
  const from = { x: 100, y: 100 }, to = { x: 500, y: 300 };
  const len = Math.hypot(to.x - from.x, to.y - from.y), ux = (to.x - from.x) / len, uy = (to.y - from.y) / len;
  const along = (p) => (p.x - to.x) * ux + (p.y - to.y) * uy;                 // > 0: beyond the target on the approach axis
  const across = (p) => Math.abs((p.x - from.x) * uy - (p.y - from.y) * ux);   // distance from the straight line from -> to

  for (const seed of [1, 7, 42]) {
    const r = rec(seed); await humanMove(r.io, { from, to, rand: r.rand, sleep: r.sleep });
    const m = moves(r.ev), last = m[m.length - 1];
    // 1 (m1): many small steps, not a jump or a 3-step line
    check("1: at least 8 mouseMoved points before the final one (seed " + seed + ")", m.length - 1 >= 8, "moves " + m.length);
    // 1b: the path curves (a quadratic Bezier), it is not the straight line
    check("1b: the path leaves the straight line (seed " + seed + ")", Math.max(...m.slice(0, -3).map(across)) > 8, "max off-line " + Math.max(...m.map(across)).toFixed(2));
    // 1c: steps take varied time (sleeps between points are not all equal)
    const sl = r.ev.filter((e) => e.k === "sleep").map((e) => e.ms);
    check("1c: step timing varies (seed " + seed + ")", sl.length >= 8 && new Set(sl.map((v) => v.toFixed(3))).size >= 4, "sleeps " + JSON.stringify(sl.slice(0, 6)));
    // 2 (m2): the path goes PAST the target on the approach axis, then settles back onto it
    const iMax = m.reduce((b, p, i) => (along(p) > along(m[b]) ? i : b), 0);
    check("2: a point beyond the target on the approach axis, before the end (seed " + seed + ")", along(m[iMax]) >= 2 && iMax < m.length - 1, "max beyond " + along(m[iMax]).toFixed(2) + " at " + iMax + "/" + m.length);
    eq([last.x, last.y], [to.x, to.y], "2b: the move settles exactly on the target (seed " + seed + ")");
    eq([m[0].x === from.x && m[0].y === from.y], [false], "2c: the first point is a step along the path, not a jump to the start (seed " + seed + ")");
    check("2d: the first point starts near the given start (seed " + seed + ")", Math.hypot(m[0].x - from.x, m[0].y - from.y) < len * 0.25, "first " + JSON.stringify(m[0]));
  }

  // 3 (m3): a dwell (sleep) sits between the final move and the press
  { const r = rec(5); await humanClick(r.io, { to, rand: r.rand, sleep: r.sleep });
    const iLast = r.ev.map((e) => e.k).lastIndexOf("move"), iPress = r.ev.findIndex((e) => e.k === "press");
    const dwell = r.ev.slice(iLast + 1, iPress).filter((e) => e.k === "sleep");
    check("3: a dwell of at least 40 ms between the last move and the press", dwell.length >= 1 && dwell.reduce((s, e) => s + e.ms, 0) >= 40, "events between " + JSON.stringify(r.ev.slice(iLast + 1, iPress)));
    // 4 (m4): order move(s) -> press -> release, ending at `to`
    const kinds = r.ev.filter((e) => e.k !== "sleep").map((e) => e.k); const nMove = kinds.filter((k) => k === "move").length;
    eq([kinds.slice(0, nMove).every((k) => k === "move"), kinds.slice(nMove)], [true, ["press", "release"]], "4: moves, then press, then release (nothing else)");
    const pr = r.ev.find((e) => e.k === "press"), rl = r.ev.find((e) => e.k === "release"), lm = r.ev[iLast];
    eq([lm ? [lm.x, lm.y] : null, [pr.x, pr.y], [rl.x, rl.y]], [[to.x, to.y], [to.x, to.y], [to.x, to.y]], "4b: the last move, the press and the release are all at the target");
    check("4c: the click moved first (at least 8 moves)", nMove >= 8, "moves " + nMove); }

  // 5: the pointer position is remembered per io: a second click starts where the first ended, not at the viewport centre
  { const r = rec(9); const t1 = { x: 200, y: 150 }, t2 = { x: 900, y: 600 };
    await humanClick(r.io, { to: t1, rand: r.rand, sleep: r.sleep }); const n1 = r.ev.length;
    await humanClick(r.io, { to: t2, rand: r.rand, sleep: r.sleep });
    const m2 = moves(r.ev.slice(n1)), d0 = m2.length ? Math.hypot(m2[0].x - t1.x, m2[0].y - t1.y) : Infinity;
    check("5: the second click's first move is near the first click's target (cursor remembered)", d0 < 0.25 * Math.hypot(t2.x - t1.x, t2.y - t1.y), "first move " + JSON.stringify(m2[0]) + " is " + d0.toFixed(1) + " px from the last target"); }
  // 5b: a first move with no from starts at the viewport centre (1300 x 900 window), not at 0,0
  { const r = rec(3); await humanClick(r.io, { to: { x: 640, y: 440 }, rand: r.rand, sleep: r.sleep });
    const m = moves(r.ev); check("5b: a fresh pointer starts near the viewport centre, not the corner", m.length > 0 && Math.hypot(m[0].x - 650, m[0].y - 450) < 120, "first move " + JSON.stringify(m[0])); }
  return results;
}
const MUTANTS = [
  { name: "m0 teleport: the click presses with no move before it", patches: [{ file: "lib-human-pointer.mjs", from: "await humanMove(io, { from: cursorOf(io), to, rand, sleep });", to: "" }], expect: [/^4b:/, /^4c:/] },
  { name: "m1 a 3-step straight line", patches: [{ file: "lib-human-pointer.mjs", from: "const N = 14 + Math.floor(rand() * 8);", to: "const N = 3;" }], expect: [/^1:/, /^1c:/] },
  { name: "m1b no control-point offset (straight)", patches: [{ file: "lib-human-pointer.mjs", from: "const bend = (0.08 + rand() * 0.17) * dist * (rand() < 0.5 ? -1 : 1);", to: "const bend = 0;" }], expect: [/^1b:/] },
  { name: "m1c constant step timing", patches: [{ file: "lib-human-pointer.mjs", from: "await sleep(stepMs(i, N, rand));", to: "await sleep(10);" }], expect: [/^1c:/] },
  { name: "m2 no overshoot", patches: [{ file: "lib-human-pointer.mjs", from: "const over = 4 + rand() * 6;", to: "const over = 0;" }], expect: [/^2:/] },
  { name: "m2b does not settle back on the target", patches: [{ file: "lib-human-pointer.mjs", from: "await io.moveXY(to.x, to.y);", to: "" }], expect: [/^2b:/, /^4b:/] },
  { name: "m3 no dwell before the press", patches: [{ file: "lib-human-pointer.mjs", from: "await sleep(60 + rand() * 90);", to: "" }], expect: [/^3:/] },
  { name: "m4 press beside the target", patches: [{ file: "lib-human-pointer.mjs", from: "await io.pressXY(to.x, to.y);", to: "await io.pressXY(to.x + 6, to.y);" }], expect: [/^4b:/] },
  { name: "m4b release before press", patches: [{ file: "lib-human-pointer.mjs", from: "await io.pressXY(to.x, to.y);", to: "await io.releaseXY(to.x, to.y); await io.pressXY(to.x, to.y);" }], expect: [/^4:/] },
  { name: "m5 the pointer position is forgotten", patches: [{ file: "lib-human-pointer.mjs", from: "cursors.set(io, { x: to.x, y: to.y });", to: "" }], expect: [/^5:/] },
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-human-pointer.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "HUMAN POINTER", scenarios, MUTANTS, scriptsDir, argv: A.filter((a) => a !== "--mutants") }));
}
