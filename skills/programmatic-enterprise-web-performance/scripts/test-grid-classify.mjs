// test-grid-classify.mjs — offline unit tests + mutants for the classifier's pure helpers (targetOf, parseVerdict,
// buildPrompt). The live `claude -p` call is NOT exercised here (it needs the terminal login); it is proven by the
// live grid-solve run. node test-grid-classify.mjs
import assert from "node:assert";
import { targetOf, parseVerdict, buildPrompt } from "./lib-grid-classify.mjs";

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log("  ok  " + name); } catch (e) { fail++; console.log("FAIL  " + name + " :: " + e.message); } };

t("targetOf: dynamic 'with X Click verify' prompt", () => {
  assert.strictEqual(targetOf("Select all images with cars Click verify once there are none left"), "cars");
});
t("targetOf: 'with a bus If there are none' prompt", () => {
  assert.strictEqual(targetOf("Select all squares with a bus If there are none, click skip"), "a bus");
});
t("targetOf: missing -> fallback, never empty", () => {
  assert.ok(targetOf("").length > 0);
});

t("parseVerdict: plain JSON line", () => {
  assert.deepStrictEqual(parseVerdict('{"tiles":[0,2,5],"action":"verify"}'), { tiles: [0, 2, 5], action: "verify" });
});
t("parseVerdict: JSON amid prose, takes the last", () => {
  assert.deepStrictEqual(parseVerdict('thinking...\nhere: {"tiles":[1],"action":"verify"}\n'), { tiles: [1], action: "verify" });
});
t("parseVerdict: skip action preserved", () => {
  assert.deepStrictEqual(parseVerdict('{"tiles":[],"action":"skip"}'), { tiles: [], action: "skip" });
});
t("parseVerdict: drops non-integer / negative indices", () => {
  assert.deepStrictEqual(parseVerdict('{"tiles":[0,-1,"x",3.5,4],"action":"verify"}'), { tiles: [0, 4], action: "verify" });
});
t("parseVerdict: no JSON -> null (solver treats as none)", () => {
  assert.strictEqual(parseVerdict("I could not read the image."), null);
});

t("buildPrompt: names the path, grid size and instruction", () => {
  const p = buildPrompt("C:/x/grid.png", "Select all images with cars Click verify once there are none left", "3x3");
  assert.ok(p.includes("C:/x/grid.png"), "path");
  assert.ok(p.includes("9 photo tiles"), "tile count for 3x3");
  assert.ok(/row-major|left-to-right/.test(p), "row-major rule");
  assert.ok(p.includes("cars"), "target");
});
t("buildPrompt: 4x4 says 16 tiles", () => {
  assert.ok(buildPrompt("C:/x.png", "Select all squares with a bus If there are none, click skip", "4x4").includes("16 photo tiles"));
});

console.log(`\nGRID-CLASSIFY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
