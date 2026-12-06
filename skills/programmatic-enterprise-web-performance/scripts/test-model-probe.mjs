// test-model-probe.mjs: unit test for model-probe.mjs with a fake claude (PEWP_CLAUDE_CMD). Mutants: see MUTANTS; run "--mutant <name>" (CI only).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MUTANTS = [
  { name: "set B lacks --setting-sources", from: '[...setA(m), "--setting-sources", ""]', to: "[...setA(m)]" },
  { name: "the prompt goes in the argv", from: "const args = flags;", to: "const args = [...flags, PROMPT];" },
  { name: "a missing field is written as 0", from: 'typeof v === "number" ? String(v) : "absent"', to: "String(v ?? 0)" },
];
const target = process.env.MODEL_PROBE_PATH || path.join(here, "model-probe.mjs");
const mp = await import(pathToFileURL(target).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mprobe-test-"));
const fake = path.join(tmp, "fake-claude.mjs");
fs.writeFileSync(fake, [
  'import fs from "node:fs";',
  'if (process.argv[2] === "--version") { console.log("9.9.9 (fake)"); process.exit(0); }',
  'let stdin = ""; process.stdin.on("data", (d) => { stdin += d; });',
  'process.stdin.on("end", () => {',
  '  const argv = process.argv.slice(2);',
  '  fs.appendFileSync(process.env.FAKE_REC, JSON.stringify({ argv, stdin, hasKey: "ANTHROPIC_API_KEY" in process.env, cwd: process.cwd(), pid: process.pid }) + "\\n");',
  '  if (process.env.FAKE_MODE === "hang") { setInterval(() => {}, 1000); return; }',
  '  const o = { type: "result", result: "{\\"phrases\\":[\\"zzone\\",\\"zztwo\\",\\"zzthree\\",\\"zzfour\\",\\"zzfive\\"]}" };',
  '  if (process.env.FAKE_MODE !== "nousage") { o.usage = { input_tokens: 3, output_tokens: 7, cache_creation_input_tokens: 11, cache_read_input_tokens: 13 }; o.total_cost_usd = 0.0123; }',
  '  if (argv.includes("--json-schema")) o.structured_output = { phrases: ["zzone","zztwo","zzthree","zzfour","zzfive"] };',
  '  console.log(JSON.stringify(o));',
  '});',
].join("\n"));

const KEY = "ANTHROPIC_API_KEY";
async function run(mode, timeoutMs = 20000) {
  const rec = path.join(tmp, "rec-" + Math.random().toString(36).slice(2) + ".jsonl");
  const out = path.join(tmp, "out-" + Math.random().toString(36).slice(2) + ".md");
  const env = { ...process.env, PEWP_CLAUDE_CMD: fake, FAKE_REC: rec, FAKE_MODE: mode, [KEY]: "not-a-real-key-for-test" };
  const rows = await mp.runProbe({ env, out, timeoutMs, model: "m-test" });
  const recs = fs.existsSync(rec) ? fs.readFileSync(rec, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { rows, recs, table: fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "" };
}

const A = ["-p", "--model", "m", "--effort", "medium", "--output-format", "json", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--disable-slash-commands"];
const SCHEMA = JSON.stringify({ type: "object", properties: { phrases: { type: "array", items: { type: "string" }, minItems: 5, maxItems: 5 } }, required: ["phrases"] });
const tests = [
  ["the four sets hold exactly their flags in order", async () => {
    assert.deepEqual(mp.setArgs("A", "m"), A);
    assert.deepEqual(mp.setArgs("B", "m"), [...A, "--setting-sources", ""]);
    assert.deepEqual(mp.setArgs("C", "m"), [...A, "--setting-sources", "", "--system-prompt", "Answer with JSON only."]);
    assert.deepEqual(mp.setArgs("D", "m"), [...A, "--setting-sources", "", "--system-prompt", "Answer with JSON only.", "--json-schema", SCHEMA]);
  }],
  ["the prompt is on stdin and absent from the argv", async () => {
    const { recs } = await run("ok");
    assert.equal(recs.length, 8);
    for (const r of recs) { assert.ok(r.stdin.includes("Example Plumbing"), "stdin holds the ask"); assert.ok(!r.argv.join(" ").includes("Example Plumbing"), "argv holds no ask"); }
  }],
  ["no ANTHROPIC_API_KEY in the child env and the cwd is outside the repo", async () => {
    const { recs } = await run("ok");
    const repo = path.resolve(here, "..", "..", "..", "..").toLowerCase();
    for (const r of recs) { assert.equal(r.hasKey, false); assert.ok(!path.resolve(r.cwd).toLowerCase().startsWith(repo + path.sep), "cwd " + r.cwd + " inside the repo"); }
  }],
  ["a row records cache-write tokens, cost, seconds, exit code and structured output, and no answer text", async () => {
    const { rows, table } = await run("ok");
    assert.equal(rows.length, 8);
    assert.deepEqual(rows.map((r) => r.set + r.n), ["A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2"]);
    const d = rows[6];
    assert.equal(d.cacheWrite, "11"); assert.equal(d.cacheRead, "13"); assert.equal(d.input, "3"); assert.equal(d.output, "7");
    assert.equal(d.cost, "0.0123"); assert.equal(d.exit, 0); assert.ok(d.seconds !== undefined);
    assert.equal(d.structured, "yes"); assert.equal(rows[0].structured, "no"); assert.equal(d.parses, "yes"); assert.equal(d.hookOrMd, "no");
    assert.ok(!table.includes("zz"), "table holds no answer text");
    assert.ok(table.includes("9.9.9 (fake)") && table.includes("m-test"), "head line holds version and model");
  }],
  ["a missing usage field is written as absent, never 0", async () => {
    const { rows, table } = await run("nousage");
    for (const r of rows) for (const k of ["input", "output", "cacheWrite", "cacheRead", "cost"]) assert.equal(r[k], "absent", k);
    assert.ok(table.includes("absent"));
  }],
  ["a timed-out ask is killed and recorded with exit code null", async () => {
    const { rows, recs } = await run("hang", 400);
    assert.equal(rows[0].exit, null);
    await new Promise((r) => setTimeout(r, 800));
    let alive = true; try { process.kill(recs[0].pid, 0); } catch { alive = false; }
    assert.equal(alive, false, "the hung child is dead");
  }],
];

if (process.argv[2] === "--mutant") {
  const m = MUTANTS.find((x) => x.name === process.argv[3]);
  if (!m) { console.log("no such mutant"); process.exit(2); }
  const src = fs.readFileSync(path.join(here, "model-probe.mjs"), "utf8");
  if (src.split(m.from).length !== 2) { console.log("from string count " + (src.split(m.from).length - 1)); process.exit(2); }
  const cp = path.join(tmp, "mutant.mjs");
  fs.writeFileSync(cp, src.replace(m.from, () => m.to));
  const s = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, MODEL_PROBE_PATH: cp }, encoding: "utf8", timeout: 120000 });
  console.log(s.status === 0 ? "MUTANT SURVIVED " + m.name : "MUTANT KILLED " + m.name);
  process.exit(s.status === 0 ? 1 : 0);
}
let ok = 0;
for (const [name, fn] of tests) {
  try { await fn(); ok++; console.log("PASS " + name); } catch (e) { console.log("FAIL " + name + ": " + String(e.message).split("\n")[0]); }
}
console.log("test-model-probe " + ok + "/" + tests.length);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 0 });
process.exit(ok === tests.length ? 0 : 1);
