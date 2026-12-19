// Usage: node test-page-fill.mjs
// Test of lib-page-fill.mjs (the page-fill measure and its verdict). Synthetic pages are built here as gray images; no browser.
// Real PDFs are measured only when named in the environment (they are client files and never sit in the repo):
//   PEWP_FILL_PASS = reference PDFs that must pass, separated by ;    PEWP_FILL_FAIL = PDFs that must stop (a thin page)
import assert from "node:assert/strict";
import { gate } from "./review-gate.mjs";
import { measureImage, thinPages, pageVerdict, measurePdf, FILL_FLOOR, HARD_FLOOR } from "./lib-page-fill.mjs";

const W = 100, H = 200;
// a page of body height H: white, with ink lines (every 8th row, 2 rows thick) from row y0 to row y1
function page(y0, y1) { const px = new Uint8Array(W * H).fill(255); for (let y = y0; y < y1; y++) if ((y - y0) % 8 < 2) for (let x = 10; x < 90; x++) px[y * W + x] = 0; return { w: W, h: H, px }; }
let n = 0; const ok = (m) => { n++; console.log("ok " + n + " " + m); };

const full = measureImage(page(12, 188)), half = measureImage(page(12, 100)), thin = measureImage(page(12, 40)), empty = measureImage(page(0, 0));
assert.ok(full.fill > 0.9, "full page fill " + full.fill); ok("a page inked top to bottom measures over 90%");
assert.ok(half.fill > 0.4 && half.fill < 0.6, "half " + half.fill); ok("a page inked over half its body measures about half");
assert.ok(thin.fill < 0.25, "thin " + thin.fill); ok("a page with one short block measures under 25%");
assert.equal(empty.fill, 0); ok("a blank page measures 0");
assert.ok(FILL_FLOOR > HARD_FLOOR && HARD_FLOOR > 0); ok("the floors are ordered");

const ps = (...f) => f.map((fill, i) => ({ page: i + 1, fill }));
// a report of 7 pages with two thin pages (the shape of client report E, a draft: 0.59 0.67 0.67 0.96 0.19 0.44 0.82)
const v3 = pageVerdict(ps(0.59, 0.67, 0.67, 0.96, 0.19, 0.44, 0.82));
assert.equal(v3.ok, false); assert.deepEqual(v3.stops.map((s) => s.page), [5, 6]); assert.match(v3.stops[0].why, /^page 5 .*19%/); ok("the v3 shape STOPs pages 5 and 6 with the page number and the reason");
const am = pageVerdict(ps(0.70, 0.76, 0.74, 0.77, 0.73, 0.82, 0.53, 0.51));
assert.equal(am.ok, true); ok("the report A shape passes");
const repD = pageVerdict(ps(0.68, 0.78, 0.88, 0.90, 0.54, 0.64, 0.84, 0.31, 0.77, 0.77, 0.92, 0.87, 0.90, 0.93, 0.34, 0.87, 0.48));
assert.equal(repD.ok, true); ok("the report D shape (two short pages in 17) passes");
assert.equal(pageVerdict(ps(0.8, 0.8, 0.8, 0.8, 0.8, 0.12)).ok, false); ok("one very thin page (under the hard floor) always STOPs");
assert.equal(pageVerdict(ps(0.8, 0.8, 0.8, 0.40)).ok, false); ok("one thin page in 4 STOPs");
assert.equal(pageVerdict(ps(0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.4)).ok, true); ok("one thin page in 8 is allowed");
assert.equal(pageVerdict([]).ok, false); ok("no pages is a STOP");
assert.equal(thinPages(ps(0.5, 0.46)).length, 1); ok("thinPages lists the pages under the floor");

const g = gate("x.pdf", { measure: () => ps(0.59, 0.67, 0.67, 0.96, 0.19, 0.44, 0.82) });
assert.equal(g.ok, false); assert.deepEqual(g.lines.length, 2); assert.match(g.lines[0], /^STOP: page 5 is 19% full/); ok("the review gate prints one STOP line per stopped page");
assert.equal(gate("x.pdf", { measure: () => ps(0.7, 0.8) }).ok, true); ok("the review gate passes a full report");

for (const [env, want] of [["PEWP_FILL_PASS", true], ["PEWP_FILL_FAIL", false]]) {
  for (const f of String(process.env[env] || "").split(";").filter(Boolean)) {
    const v = pageVerdict(measurePdf(f));
    assert.equal(v.ok, want, env + " " + f.split(/[\\/]/).pop() + " " + JSON.stringify(v.stops)); ok(env + " " + f.split(/[\\/]/).pop() + " -> " + (v.ok ? "pass" : "STOP pages " + v.stops.map((s) => s.page).join(",")));
  }
}
console.log("all " + n + " passed");
