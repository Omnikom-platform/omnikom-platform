// model-probe.mjs: slice 0 of AI-STEPS. Asks claude the same fixed question with 4 flag sets, twice each, and writes one table of what each costs.
// Run once by hand on the CLI login: node model-probe.mjs --out <file.md>. The answer text is never written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { claudeArgs } from "./phrases-check.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const PROMPT = 'An invented business: Example Plumbing, example.com, a plumber in Springfield. Give 5 search phrases a customer would type, as JSON {"phrases": [5 strings]}.';
const SYSTEM = "Answer with JSON only.";
const SCHEMA = JSON.stringify({ type: "object", properties: { phrases: { type: "array", items: { type: "string" }, minItems: 5, maxItems: 5 } }, required: ["phrases"] });
export const SETS = ["A", "B", "C", "D"];

const setA = (m) => claudeArgs(m);
const setB = (m) => [...setA(m), "--setting-sources", ""];
const setC = (m) => [...setB(m), "--system-prompt", SYSTEM];
const setD = (m) => [...setC(m), "--json-schema", SCHEMA];
export const setArgs = (set, m) => ({ A: setA, B: setB, C: setC, D: setD })[set](m);

const num = (v) => (typeof v === "number" ? String(v) : "absent");
const yn = (b) => (b ? "yes" : "no");
const kill = (pid) => { if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { timeout: 15000, windowsHide: true }); else { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } } };

function resolveClaude(env) {
  if (env.PEWP_CLAUDE_CMD) return [process.execPath, env.PEWP_CLAUDE_CMD];
  const w = spawnSync(process.platform === "win32" ? "where" : "which", ["claude"], { encoding: "utf8", timeout: 15000 });
  const lines = String(w.stdout || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const exe = lines.find((l) => /\.exe$/i.test(l)) || lines[0];
  return exe ? [exe] : null;
}

function phrasesOk(cli) {
  let v = cli?.structured_output;
  if (!v && typeof cli?.result === "string") { const t = cli.result; try { v = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { v = null; } }
  return Array.isArray(v?.phrases) && v.phrases.length === 5 && v.phrases.every((p) => typeof p === "string" && p.trim());
}

function askOnce(base, flags, env, cwd, timeoutMs) {
  const args = flags;
  return new Promise((resolve) => {
    const t0 = Date.now(); let out = "", done = false, timer = null, child, hung = false;
    const end = (code, timedOut) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, timedOut, seconds: Math.round((Date.now() - t0) / 100) / 10 }); };
    try { child = spawn(base[0], [...base.slice(1), ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" }); } catch { end(null, false); return; }
    child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", () => {});
    child.stdin.on("error", () => {}); child.stdin.end(PROMPT);
    child.on("error", () => end(null, false)); child.on("close", (c) => (hung ? end(null, true) : end(c, false)));
    timer = setTimeout(() => { hung = true; kill(child.pid); setTimeout(() => end(null, true), 3000); }, timeoutMs);
  });
}

export function formatTable(head, rows) {
  const cols = ["set", "n", "exit", "seconds", "input", "output", "cache write", "cache read", "cost usd", "structured", "5 phrases", "hook or CLAUDE.md"];
  const keys = ["set", "n", "exit", "seconds", "input", "output", "cacheWrite", "cacheRead", "cost", "structured", "parses", "hookOrMd"];
  const cell = (v) => (v === null ? "null" : String(v));
  return head + "\n\n| " + cols.join(" | ") + " |\n|" + cols.map(() => "---").join("|") + "|\n" + rows.map((r) => "| " + keys.map((k) => cell(r[k])).join(" | ") + " |").join("\n") + "\n";
}

export async function runProbe({ env = process.env, out, timeoutMs = 180000, model } = {}) {
  const base = resolveClaude(env);
  if (!base) throw new Error("claude command not found");
  const m = model || JSON.parse(fs.readFileSync(path.join(here, "..", "schemas", "models.json"), "utf8")).phrases;
  const childEnv = { ...env }; delete childEnv.ANTHROPIC_API_KEY;
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "model-probe-"));
  const v = spawnSync(base[0], [...base.slice(1), "--version"], { encoding: "utf8", timeout: 30000, env: childEnv, cwd });
  const version = String(v.stdout || "").trim().split(/\r?\n/)[0] || "absent";
  const rows = [];
  for (const set of SETS) for (const n of [1, 2]) {
    const r = await askOnce(base, setArgs(set, m), childEnv, cwd, timeoutMs);
    let cli = null; try { cli = JSON.parse(r.out); } catch { /* not JSON */ }
    const u = cli?.usage ?? {};
    const rest = cli ? JSON.stringify({ ...cli, result: undefined, structured_output: undefined }) : "";
    rows.push({ set, n, exit: r.code, seconds: r.seconds, input: num(u.input_tokens), output: num(u.output_tokens), cacheWrite: num(u.cache_creation_input_tokens), cacheRead: num(u.cache_read_input_tokens), cost: num(cli?.total_cost_usd), structured: yn(cli && cli.structured_output !== undefined && cli.structured_output !== null), parses: yn(phrasesOk(cli)), hookOrMd: yn(/hook|CLAUDE\.md/i.test(rest)) });
  }
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, formatTable("Model probe 2026-12-06. CLI " + version + ". Model " + m + ". Effort medium. The same ask for all 8 rows; the answer text is not kept.", rows)); }
  try { fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 0 }); } catch { /* temp */ }
  return rows;
}

if ((() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const i = process.argv.indexOf("--out");
  if (i < 0 || !process.argv[i + 1]) { console.log("usage: node model-probe.mjs --out <file.md>"); process.exit(2); }
  const rows = await runProbe({ out: process.argv[i + 1] });
  console.log("rows " + rows.length + ", exits " + rows.map((r) => r.exit).join(","));
}
