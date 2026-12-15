// test-grid-solver.mjs — unit tests + mutants for the pure grid-solver loop. Offline: fake io + scripted classify.
//   node test-grid-solver.mjs
import assert from "node:assert";
import { solveGrid } from "./lib-grid-solver.mjs";

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("  ok  " + name); } catch (e) { fail++; console.log("FAIL  " + name + " :: " + e.message); } };

// A scripted fake io. `grids` is a queue of readGrid() results; `clicks` records every click.
function fakeIo(grids) {
  const clicks = [];
  let i = 0;
  return {
    clicks,
    readGrid: async () => grids[Math.min(i, grids.length - 1)],
    advance: () => { i++; },
    capture: async () => Buffer.from("png"),
    click: async (x, y) => { clicks.push({ x, y }); },
    sleep: async () => {},
  };
}
const tile = (x, y, selected = false) => ({ x, y, selected });
const gridOpen = (over) => ({ open: true, walled: true, expired: false, prompt: "Select all images with cars Click verify once there are none left", grid: "3x3", nTiles: 9, button: "VERIFY", buttonCenter: { x: 421, y: 561 }, tiles: [tile(150, 201), tile(280, 201), tile(410, 201), tile(150, 331), tile(280, 331), tile(410, 331), tile(150, 461), tile(280, 461), tile(410, 461)], ...over });
const budget = { maxRounds: 20, maxMs: 120000 };

// 1. Dynamic 3x3: round1 classify picks [0,2]; io then advances to a swapped grid where classify finds none -> press VERIFY -> closed+unwalled => cleared.
await t("dynamic grid: clicks matches then verifies, reports cleared", async () => {
  const io = fakeIo([gridOpen(), gridOpen(), { open: false, walled: false }]);
  let call = 0;
  const classify = async () => { call++; io.advance(); return call === 1 ? { tiles: [0, 2], action: "verify" } : { tiles: [], action: "verify" }; };
  const r = await solveGrid({ io, classify, budget });
  assert.strictEqual(r.cleared, true, "should be cleared");
  // tile 0 (150,201) and tile 2 (410,201) clicked, then VERIFY at (421,561)
  assert.deepStrictEqual(io.clicks.map((c) => `${c.x},${c.y}`), ["150,201", "410,201", "421,561"], "click sequence wrong: " + JSON.stringify(io.clicks));
});

// 2. Skip: no tile matches -> action 'skip' -> press the button once, never a tile.
await t("skip grid: presses button, clicks no tile", async () => {
  const io = fakeIo([gridOpen({ button: "SKIP", buttonCenter: { x: 421, y: 561 } }), { open: false, walled: false }]);
  const classify = async () => { io.advance(); return { tiles: [], action: "skip" }; };
  const r = await solveGrid({ io, classify, budget });
  assert.strictEqual(r.cleared, true);
  assert.deepStrictEqual(io.clicks, [{ x: 421, y: 561 }], "should press only the button once");
});

// 3. Already-selected guard: classify returns [0] but tile 0 is already selected -> do NOT re-click it; go straight to verify.
await t("selected guard: never re-clicks an already-selected tile", async () => {
  const sel = gridOpen({ tiles: [tile(150, 201, true), tile(280, 201), tile(410, 201), tile(150, 331), tile(280, 331), tile(410, 331), tile(150, 461), tile(280, 461), tile(410, 461)] });
  const io = fakeIo([sel, { open: false, walled: false }]);
  const classify = async () => { io.advance(); return { tiles: [0], action: "verify" }; };
  const r = await solveGrid({ io, classify, budget });
  assert.strictEqual(r.cleared, true);
  assert.deepStrictEqual(io.clicks, [{ x: 421, y: 561 }], "only verify, no tile re-click");
});

// 4. Still-walled after close is NOT a solve.
await t("closed but still walled => not cleared", async () => {
  const io = fakeIo([gridOpen(), { open: false, walled: true }]);
  const classify = async () => { io.advance(); return { tiles: [], action: "verify" }; };
  const r = await solveGrid({ io, classify, budget });
  assert.strictEqual(r.cleared, false, "walled close must not count as cleared");
  assert.strictEqual(r.reason, "verify-still-walled");
});

// 5. Budget: grid never closes -> stops at maxRounds, not cleared.
await t("budget: stops at maxRounds without solving", async () => {
  const io = fakeIo([gridOpen()]); // never advances to closed
  const classify = async () => ({ tiles: [], action: "verify" });
  const r = await solveGrid({ io, classify, budget: { maxRounds: 3, maxMs: 120000 } });
  assert.strictEqual(r.cleared, false);
  assert.strictEqual(r.reason, "maxRounds");
  assert.ok(r.rounds <= 3, "rounds capped");
});

// 6. Expired grid => bail with reason 'expired' (so the warmer can reopen).
await t("expired grid => reason expired, not cleared", async () => {
  const io = fakeIo([gridOpen({ expired: true })]);
  const classify = async () => ({ tiles: [], action: "verify" });
  const r = await solveGrid({ io, classify, budget });
  assert.strictEqual(r.cleared, false);
  assert.strictEqual(r.reason, "expired");
});

console.log(`\nGRID-SOLVER: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
