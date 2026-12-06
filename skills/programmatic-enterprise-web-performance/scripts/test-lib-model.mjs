// Usage: node test-lib-model.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of AI-STEPS slice 1a: scripts/lib-model.mjs holds the one Claude CLI ask (argv, stdin prompt, env, kill at the time limit, the state words, the record).
// A stub stands in for claude (env PEWP_CLAUDE_CMD). No real claude call. A real refusal is UNPROVEN: the CLI docs list no refusal stop reason yet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (f) => import(pathToFileURL(f).href);

const STUB = String.raw`
const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR, mode = process.env.STUB_MODE || "ok";
fs.mkdirSync(dir, { recursive: true });
fs.appendFileSync(path.join(dir, "calls.txt"), "x\n");
const n = fs.readFileSync(path.join(dir, "calls.txt"), "utf8").split("\n").length - 1;
fs.writeFileSync(path.join(dir, "argv.json"), JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(path.join(dir, "env.json"), JSON.stringify({ key: process.env.ANTHROPIC_API_KEY ?? null, sync: process.env.CLAUDE_SYNC_SKIP ?? null, learn: process.env.CLAUDE_LEARN_SKIP ?? null, pid: process.pid }));
let stdin = "";
process.stdin.on("data", (d) => { stdin += d; });
process.stdin.on("end", () => {
  fs.writeFileSync(path.join(dir, "stdin.txt"), stdin);
  if (mode === "hang") { setInterval(() => {}, 1000); return; }
  const base = { type: "result", subtype: "success", is_error: false, result: "the answer text", usage: { input_tokens: 5, output_tokens: 6, cache_creation_input_tokens: 7, cache_read_input_tokens: 8 }, total_cost_usd: 0.01 };
  const out = (o) => process.stdout.write(JSON.stringify({ ...base, ...o }));
  if (mode === "login") { out({ is_error: true, subtype: "error_during_execution", result: "Not logged in. Please run /login" }); process.exit(1); }
  if (mode === "rate") { out({ is_error: true, subtype: "error_during_execution", result: "API Error: 429 too many requests" }); process.exit(1); }
  if (mode === "refusal") { out({ stop_reason: "refusal", result: "I cannot help with that" }); return; }
  if (mode === "cutoff") { out({ is_error: true, subtype: "error_max_budget_usd", result: "" }); return; }
  if (mode === "turns") { out({ subtype: "success", terminal_reason: "max_turns" }); return; }
  if (mode === "nousage") { out({ usage: { input_tokens: 5 }, total_cost_usd: undefined }); return; }
  if (mode === "structured") { out({ structured_output: { a: 1 } }); return; }
  if (mode === "failfirst" && n === 1) { out({ is_error: true, subtype: "error_during_execution", result: "boom" }); process.exit(1); }
  out({});
});
`;

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("libmodel"); const STUBFILE = path.join(tmp, "stub-claude.cjs"); W(STUBFILE, STUB);
  let L = null, importError = null;
  try { L = await imp(path.join(dir, "lib-model.mjs")); } catch (e) { importError = e; }
  let PH = null; try { PH = await imp(path.join(dir, "phrases-check.mjs")); } catch { /* phrases-check is only read for its argv */ }
  let n = 0; const allPids = [];
  const go = async (mode, opts = {}) => {
    const rec = path.join(tmp, "rec" + (++n));
    const env = { ...process.env, PEWP_CLAUDE_CMD: STUBFILE, STUB_DIR: rec, STUB_MODE: mode, ANTHROPIC_API_KEY: "sk-test-fake-key", ...(opts.env || {}) };
    const o = { prompt: "SECRET-PROMPT-TEXT about Harbor Lane Plumbing", model: "m-test", effort: "low", cwd: tmp, timeoutMs: 20000, kill: () => {}, ...opts, env, onSpawn: (pid) => { allPids.push(pid); if (opts.onSpawn) opts.onSpawn(pid); } };
    const r = L?.ask ? await L.ask(o) : { state: "none", kind: String(importError) };
    const rd = (f) => { try { return fs.readFileSync(path.join(rec, f), "utf8"); } catch { return ""; } };
    const js = (f) => { try { return JSON.parse(rd(f)); } catch { return null; } };
    return { r, rec, argv: js("argv.json"), env: js("env.json"), stdin: rd("stdin.txt"), calls: rd("calls.txt").split("\n").filter(Boolean).length };
  };
  try {
    if (!L?.ask) check("lib-model.mjs exports ask", false, "import: " + String(importError).slice(0, 200));

    { const x = await go("ok", { model: "m1", effort: "high" }); const want = PH?.claudeArgs ? PH.claudeArgs("m1") : null; if (want) want[4] = "high";
      const o = L?.argvOf ? L.argvOf({ model: "m1", effort: "high" }) : null;
      check("with model and effort only the argv equals claudeArgs of phrases-check", !!want && JSON.stringify(o) === JSON.stringify(want) && JSON.stringify(x.argv) === JSON.stringify(want), JSON.stringify(o) + " vs " + JSON.stringify(want)); }

    { const o = L?.argvOf ? L.argvOf({ model: "m1", effort: "low", tools: ["Read", "Grep"], addDirs: ["/d1", "/d2"], systemPrompt: "SYS", jsonSchema: { type: "object" }, settingSources: "", maxBudgetUsd: 0.5 }) : null;
      const want = ["-p", "--model", "m1", "--effort", "low", "--output-format", "json", "--no-session-persistence", "--tools", "Read,Grep", "--strict-mcp-config", "--disable-slash-commands", "--add-dir", "/d1", "--add-dir", "/d2", "--system-prompt", "SYS", "--json-schema", "{\"type\":\"object\"}", "--setting-sources", "", "--max-budget-usd", "0.5"];
      check("each option adds its flags in order", JSON.stringify(o) === JSON.stringify(want), JSON.stringify(o)); }

    { const x = await go("ok");
      check("the prompt is on stdin and absent from the argv", x.stdin.includes("SECRET-PROMPT-TEXT") && !JSON.stringify(x.argv ?? []).includes("SECRET-PROMPT-TEXT"), "stdin=" + x.stdin.slice(0, 40) + " argv=" + JSON.stringify(x.argv)); }

    { const x = await go("ok");
      check("the child env has no ANTHROPIC_API_KEY and the two skip flags", x.env && x.env.key === null && x.env.sync === "1" && x.env.learn === "1", JSON.stringify(x.env)); }

    { const killed = [], spawned = []; const t0 = Date.now(); const x = await go("hang", { timeoutMs: 800, onSpawn: (pid) => spawned.push(pid), kill: (pid) => { killed.push(pid); try { process.kill(pid); } catch { /* gone */ } } });
      check("a timed-out ask is killed and returns timeout with exit code null", x.r.state === "timeout" && x.r.timedOut === true && x.r.exitCode === null && killed.length === 1 && killed[0] === spawned[0] && spawned.length === 1 && Date.now() - t0 < 15000, JSON.stringify({ s: x.r.state, e: x.r.exitCode, killed, spawned })); }

    { const a = await go("login"), b = await go("rate");
      check("a not-signed-in answer is blocked login and a 429 answer is blocked rate-limit", a.r.state === "blocked" && a.r.kind === "login" && b.r.state === "blocked" && b.r.kind === "rate-limit", a.r.state + "/" + a.r.kind + " " + b.r.state + "/" + b.r.kind); }

    { const a = await go("refusal"), b = await go("cutoff"), c = await go("turns");
      check("a refusal and a cut-off are blocked, never ok", a.r.state === "blocked" && a.r.kind === "refusal" && b.r.state === "blocked" && b.r.kind === "cut-off" && c.r.state === "blocked" && c.r.kind === "cut-off", [a.r, b.r, c.r].map((r) => r.state + "/" + r.kind).join(" ")); }

    { const a = await go("nousage"), g = await go("ok"), s = await go("structured");
      const u = a.r.usage;
      check("a missing usage field is null, never 0", u && u.input === 5 && u.output === null && u.cacheWrite === null && u.cacheRead === null && a.r.costUsd === null && g.r.usage?.cacheRead === 8 && g.r.costUsd === 0.01 && s.r.structured?.a === 1 && g.r.answer === "the answer text", JSON.stringify([u, a.r.costUsd, g.r.usage])); }

    { const x = await go("ok"); const rec = x.r.record || {}; const keys = Object.keys(rec).sort().join(",");
      check("the record holds fixed fields only, no prompt or answer text", keys === "at,costUsd,exitCode,n,outcome,seconds,structured,timedOut,usage" && !JSON.stringify(rec).includes("the answer text") && !JSON.stringify(rec).includes("SECRET-PROMPT") && rec.outcome === "ok" && rec.structured === false, keys + " " + JSON.stringify(rec).slice(0, 200)); }

    { const a = await go("failfirst", { retries: 1 }), b = await go("ok", { retries: 1 }), c = await go("failfirst", { retries: 0 });
      check("retries 1 asks again after a failed ask and not after a good one", a.calls === 2 && a.r.state === "ok" && a.r.record?.n === 2 && b.calls === 1 && c.calls === 1 && c.r.state === "blocked", [a.calls, a.r.state, a.r.record?.n, b.calls, c.calls, c.r.state].join(",")); }

    { const x = await go("ok", { env: { PEWP_CLAUDE_CMD: path.join(tmp, "nope.cjs") } });
      check("a PEWP_CLAUDE_CMD that does not exist is blocked not-found", x.r.state === "blocked" && x.r.kind === "not-found" && x.calls === 0, x.r.state + "/" + x.r.kind); }

    { const got = []; const x = await go("ok", { onSpawn: (pid) => got.push(pid) });
      check("onSpawn gets the child pid", got.length === 1 && got[0] === x.env?.pid, JSON.stringify([got, x.env?.pid])); }

    { const o = L?.argvOf ? L.argvOf({ model: "m1", effort: "low", tools: ["Read", "Grep"], restricted: true }) : [];
      const want = ["-p", "--model", "m1", "--effort", "low", "--output-format", "json", "--no-session-persistence", "--tools", "Read,Grep", "--allowedTools", "Read,Grep", "--strict-mcp-config", "--restricted", "--permission-mode", "dontAsk", "--disable-slash-commands"];
      check("restricted adds --allowedTools, --restricted and --permission-mode dontAsk, never bypassPermissions", JSON.stringify(o) === JSON.stringify(want) && !o.includes("bypassPermissions"), JSON.stringify(o)); }

    { const okJson = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "io answer" });
      const a = await go("ok", { io: async () => ({ code: 0, stdout: okJson, stderr: "", timedOut: false }) });
      const b = await go("ok", { io: async () => ({ code: 1, stdout: "Not logged in. Please run /login", stderr: "", timedOut: false }) });
      const c = await go("ok", { io: async () => { throw new Error("no way to start\nsecond line"); } });
      check("an io answer is sorted like a spawned one", a.r?.state === "ok" && a.r?.answer === "io answer" && b.r?.state === "blocked" && b.r?.kind === "login" && c.r?.state === "blocked" && c.r?.kind === "spawn" && c.r?.said === "no way to start" && a.calls + b.calls + c.calls === 0,
        JSON.stringify([a.r?.state, a.r?.answer, b.r?.kind, c.r?.kind, c.r?.said, a.calls, b.calls, c.calls])); }

    { const seen = [];
      const x = await go("ok", { supervise: true, supervisor: (exe, args, o) => { seen.push({ exe, args, ms: o.timeoutMs }); return { command: exe, args, env: o.env, supervised: false }; }, timeoutMs: 5000 });
      check("supervise: true hands the supervisor the claude argv unchanged", seen.length === 1 && JSON.stringify(seen[0].args.slice(1)) === JSON.stringify(x.argv) && seen[0].ms === 35000 && x.r?.state === "ok", JSON.stringify([seen.length, seen[0]?.ms, x.r?.state, seen[0]?.args?.length, x.argv?.length])); }
  } finally {
    for (const pid of allPids) { try { process.kill(pid); } catch { /* gone */ } }
    try { rmTmp(tmp); } catch { /* a child still held the folder on Windows: left for the OS */ }
  }
  return results;
}

const MUTANTS = [
  { name: "the prompt goes in the argv", patches: [{ file: "lib-model.mjs", from: "const cmd = env.PEWP_CLAUDE_CMD, args = argvOf(opts);", to: "const cmd = env.PEWP_CLAUDE_CMD, args = [...argvOf(opts), String(opts.prompt)];" }], expect: [/^the prompt is on stdin/] },
  { name: "the api key is passed on", patches: [{ file: "lib-model.mjs", from: "delete childEnv.ANTHROPIC_API_KEY;", to: "void 0;" }], expect: [/^the child env has no/] },
  { name: "the tree is not killed on a timeout", patches: [{ file: "lib-model.mjs", from: "kill(child.pid); setTimeout", to: "void kill; setTimeout" }], expect: [/^a timed-out ask/] },
  { name: "a cut-off answer is ok", patches: [{ file: "lib-model.mjs", from: "return mk(\"blocked\", \"cut-off\", b);", to: "return mk(\"ok\", null, b);" }], expect: [/^a refusal and a cut-off/] },
  { name: "the record keeps the answer text", patches: [{ file: "lib-model.mjs", from: "structured: structured !== null, outcome: state }", to: "structured: structured !== null, outcome: state, answer: cli?.result }" }], expect: [/^the record holds fixed/] },
  { name: "a restricted ask starts without --restricted", patches: [{ file: "lib-model.mjs", from: '"--restricted", "--permission-mode", "dontAsk"', to: '"--permission-mode", "dontAsk"' }], expect: [/^restricted adds/] },
  { name: "ask ignores the io seam", patches: [{ file: "lib-model.mjs", from: "if (opts.io) {", to: "if (false) {" }], expect: [/^an io answer is sorted/] },
  { name: "the supervise option is ignored", patches: [{ file: "lib-model.mjs", from: "const sup = opts.supervise ?", to: "const sup = false ?" }], expect: [/^supervise: true hands/] },
  { name: "a missing usage field is 0", patches: [{ file: "lib-model.mjs", from: "? v : null);", to: "? v : 0);" }], expect: [/^a missing usage field/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-lib-model.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "LIB-MODEL", scenarios, MUTANTS, scriptsDir, argv: A }));
}
