// Usage: node test-run-order.mjs [--no-mutants]
// Proof of the run order in pipeline.json (BROWSE-LIKE-A-PERSON AREA1-RUNORDER, HEAD 05:30): ONE writer per output path among the steps a default run starts, and each file a step really
// writes is named by that step. A path is "written twice" when one output names the other or a folder that holds it (same rule as lib-pipeline.mjs covers). No network, no browser: it reads
// pipeline.json only. Mutants: the manifest is put back to the broken text in memory and the rule must name the fault.
//   W1 no two default-run steps write the same path, except the pairs in KNOWN (each with its reason; a new pair is a new fault)
//   W2 collect-maps names captures/local/profile.json (collect-maps.mjs writes it: writeMapsCaptures mapsProfile)
//   (citations.json is NOT declared on collect-reviews: it is a conditional half, and a declared output must exist for a step to be adopted: test-pipeline.mjs 'reviews: a not-local collect-reviews ... adoptable')
//   W4 ai-ask names asked.json (its evidence, always written) and never the folder that holds prompt-lock.json (the ai-lock step's file); reply files are optional, a declared output must exist for the step to be adopted
//   W5 capture-maps names the grid captures and profile.json, never the folder that holds cities.json and requests.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stationsOf } from "./lib-stations.mjs";
import { validateManifest } from "./lib-pipeline.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PIPE = process.env.RUN_ORDER_PIPELINE || path.join(here, "..", "pipeline.json");   // the env name lets the builder show the red on an older manifest
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const segs = (s) => String(s).replace(/\\/g, "/").split("/").filter(Boolean);
const segRe = (seg) => new RegExp("^" + seg.split("*").map(esc).join("[^/]*") + "$", "i");
const covers = (a, b) => { const A = segs(a), B = segs(b); return A.length <= B.length && A.every((x, i) => x === B[i] || segRe(x).test(B[i])); };
// the pairs of default-run steps that still write one path, each with why (an owner decision, not a quiet pass)
export const KNOWN = [
  { pair: ["local", "local-grid-import"], why: "alternatives (HEAD 06:06): local-grid-import imports a grid when an import file exists, and local's own runGridImport finds that grid standing (local-grid.mjs:272 'that grid stands'). A skip by exit 4 is refused by the protected test-step-contracts.mjs:98 (import with no captures is exit 3), so the pair stays declared here" },
];
// the pairs a step declares by its key "replaces" (an array of step ids): the step, when it is named, replaces the older step's output; the older step stays the default writer (HEAD 06:06)
export const REPLACES = { "collect-maps": ["capture-maps"], "collect-reviews": ["capture-collect", "capture-directories"], "collect-demand": ["capture-collect"], "collect-serp": ["capture-collect"], "collect-trends": ["capture-collect"], "collect-social": ["capture-collect"], "collect-ads": ["capture-collect"], "collect-index": ["capture-collect"] };
const declared = (a, b) => (a.replaces || []).includes(b.id) || (b.replaces || []).includes(a.id);
export function doubleWriters(manifest) {
  const steps = manifest.steps, out = [];
  for (let i = 0; i < steps.length; i++) for (let j = i + 1; j < steps.length; j++) for (const x of steps[i].outputs) for (const y of steps[j].outputs) {
    if (!covers(x, y) && !covers(y, x)) continue;
    if (declared(steps[i], steps[j])) continue;
    if (KNOWN.some((k) => k.pair.includes(steps[i].id) && k.pair.includes(steps[j].id))) continue;
    out.push(steps[i].id + " + " + steps[j].id + ": " + x + " / " + y);
  }
  return out;
}
const outputsOf = (m, id) => (m.steps.find((s) => s.id === id) || { outputs: [] }).outputs;
export function faults(m) {
  const f = [];
  for (const d of doubleWriters(m)) f.push("W1 " + d);
  if (!outputsOf(m, "collect-maps").includes("{pewp}/captures/local/profile.json")) f.push("W2 collect-maps does not name captures/local/profile.json");
  if (outputsOf(m, "ai-ask").some((o) => covers(o, "{pewp}/captures/ai-oneshot/{sitting}/prompt-lock.json"))) f.push("W4 ai-ask names the folder that holds prompt-lock.json");
  if (!outputsOf(m, "ai-ask").some((o) => /asked\.json$/.test(o))) f.push("W4 ai-ask does not name asked.json");
  if (outputsOf(m, "capture-maps").some((o) => covers(o, "{pewp}/captures/local/grid/cities.json") || covers(o, "{pewp}/captures/local/grid/requests.json"))) f.push("W5 capture-maps names the folder that holds cities.json and requests.json");
  for (const s of m.steps) if ("replaces" in s && !(Array.isArray(s.replaces) && s.replaces.length && s.replaces.every((id) => m.steps.some((x) => x.id === id && x.id !== s.id)))) f.push("R1 " + s.id + ": replaces is not a list of other steps");
  const got = Object.fromEntries(m.steps.filter((s) => s.replaces).map((s) => [s.id, s.replaces]));
  if (JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(REPLACES).sort())) f.push("R2 the steps that declare replaces are not the owner's pairs: " + JSON.stringify(got));
  const dep = (id) => (m.steps.find((s) => s.id === id) || { dependsOn: [] }).dependsOn;
  if (!dep("capture-collect").includes("vantage")) f.push("C1 capture-collect does not depend on vantage");
  // client-profile has no dependsOn (a BLOCKED or HELD dependency would stop it: seo-run.mjs decide()); it has "after" = every default gather step of the other stations, so it starts when they have all ENDED
  if (dep("client-profile").length) f.push("C2 client-profile has dependsOn: a BLOCKED, HELD or WAITING step in it would stop the profile: " + dep("client-profile").slice(0, 3).join(", "));
  const own = stationsOf(m).find((s) => s.steps.includes("client-profile")), want = stationsOf(m).filter((s) => s.id !== own.id).flatMap((s) => s.steps).filter((id) => !(m.steps.find((s) => s.id === id) || {}).onDemand && id !== "authority-anchors");   // the report waits for no unread file (chain-8, 225ab8d55): the slow anchors are listed as not gathered when still running
  const after = (m.steps.find((s) => s.id === "client-profile") || {}).after || [];
  const miss = want.filter((id) => !after.includes(id)), extra = after.filter((id) => !want.includes(id));
  if (miss.length) f.push("C3 client-profile after misses " + miss.length + " steps it reads: " + miss.slice(0, 4).join(", "));
  if (extra.length) f.push("C3 client-profile after names " + extra.length + " steps it does not read: " + extra.slice(0, 4).join(", "));
  return f;
}
const bad = [];
const check = (name, ok, more = "") => { console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " " + more)); if (!ok) bad.push(name); };
const real = JSON.parse(fs.readFileSync(PIPE, "utf8"));
const got = faults(real);
check("W1-W5: the real manifest has no default-run double writer and names the files its steps write", got.length === 0, JSON.stringify(got));
check("KNOWN pairs are real: each pair still overlaps (a pair that no longer does is removed from KNOWN)", KNOWN.every((k) => { const a = real.steps.find((s) => s.id === k.pair[0]), b = real.steps.find((s) => s.id === k.pair[1]); return a.outputs.some((x) => b.outputs.some((y) => covers(x, y) || covers(y, x))); }), "stale KNOWN entry");
// the validator (lib-pipeline.mjs [after]): an id that is no step, and a loop through dependsOn plus after, are refused
{ const rules = (mut) => { const m = JSON.parse(JSON.stringify(real)); mut(m); return validateManifest(m, { scriptExists: () => true }).problems.map((p) => p.rule); };
  check("validator: after names a step that exists", rules((m) => { m.steps.find((s) => s.id === "client-profile").after.push("ghost"); }).includes("after"));
  check("validator: no cycle through dependsOn plus after (doctor after client-profile)", rules((m) => { m.steps.find((s) => s.id === "doctor").after = ["client-profile"]; }).includes("cycle"));
  check("validator: the real manifest has no problem about after", !rules(() => {}).some((r) => r === "after" || r === "cycle")); }
if (!process.argv.includes("--no-mutants")) {
  const clone = () => JSON.parse(JSON.stringify(real));
  const set = (m, id, outputs) => { m.steps.find((s) => s.id === id).outputs = outputs; return m; };
  const MUT = {
    "capture-maps names the whole grid folder": [(m) => set(m, "capture-maps", ["{pewp}/captures/local/grid/", "{pewp}/captures/local/profile.json"]), /W1 .*capture-maps|W5/],
    "ai-ask names the whole ai-oneshot folder": [(m) => set(m, "ai-ask", ["{pewp}/captures/ai-oneshot/"]), /W1 .*ai-ask|W4/],
    "collect-maps forgets profile.json": [(m) => set(m, "collect-maps", ["{pewp}/captures/local/grid/"]), /W2/],
    "collect-maps names the whole grid folder": [(m) => set(m, "collect-maps", ["{pewp}/captures/local/grid/", "{pewp}/captures/local/profile.json"]), /W1 .*collect-maps/],
    "collect-demand stops declaring replaces": [(m) => { delete m.steps.find((s) => s.id === "collect-demand").replaces; return m; }, /W1 .*collect-demand|R2/],
    "capture-collect forgets vantage": [(m) => { const s = m.steps.find((x) => x.id === "capture-collect"); s.dependsOn = s.dependsOn.filter((d) => d !== "vantage"); return m; }, /C1/],
    "client-profile gets a dependsOn": [(m) => { m.steps.find((s) => s.id === "client-profile").dependsOn = ["doctor"]; return m; }, /C2 .*has dependsOn/],
    "client-profile forgets one step in after": [(m) => { const s = m.steps.find((x) => x.id === "client-profile"); s.after = s.after.slice(1); return m; }, /C3 .*misses/],
    "client-profile after names an on-demand step": [(m) => { m.steps.find((x) => x.id === "client-profile").after.push("collect-maps"); return m; }, /C3 .*does not read/],
    "a third step writes requests.json": [(m) => { m.steps.find((s) => s.id === "local-rank-import").outputs.push("{pewp}/captures/local/grid/requests.json"); return m; }, /W1 .*local-rank-import/],
  };
  for (const [name, [fn, want]] of Object.entries(MUT)) { const g = faults(fn(clone())); check("mutant caught: " + name, g.some((x) => want.test(x)), JSON.stringify(g)); }
}
console.log(bad.length ? "FAILED " + bad.length : "PASS");
process.exit(bad.length ? 1 : 0);
