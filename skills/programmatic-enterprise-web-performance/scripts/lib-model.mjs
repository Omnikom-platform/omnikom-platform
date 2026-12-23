// lib-model.mjs: the one Claude CLI ask the AI steps share (AI-STEPS slice 1a). argv by array, no shell; the prompt on stdin; the login is used, never an API key;
// the time limit kills the process tree; the answer is sorted into ok / blocked / timeout with one kind word; the record holds fixed fields, never text.
import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { whichExe, supervised } from "./lib-freshness.mjs";

// slice 3 changes one line here when the CLI shows its real words
export const CUT_OFF_SUBTYPES = ["error_max_turns", "error_max_budget_usd", "error_max_structured_output_retries"];
export const CUT_OFF_REASONS = ["max_turns", "budget_exhausted"];
export const REFUSAL_STOP_REASON = "refusal";   // UNPROVEN: the docs list no refusal value, none seen yet
export const RETRY_KINDS = ["exit", "no-result", "timeout"];
const LOGIN_RE = /not logged in|please run \/login|log in|login|sign in|authenticat|invalid api key/i;
const RATE_RE = /rate.?limit|usage limit|too many requests|429|overloaded/i;
const KILL_GRACE_MS = 5000;

// the one reader of a step's row in schemas/models.json: the model under the step's key, its effort under "<key>.effort" (both plain strings, so every reader of the file still sees strings). null when either is missing: the caller blocks, no built-in default.
export function modelRow(models, key) {
  const m = models && typeof models === "object" ? models : {}, model = m[key], effort = m[key + ".effort"];
  return typeof model === "string" && model && typeof effort === "string" && effort ? { model, effort } : null;
}

const firstLine = (s) => String(s ?? "").split(/\r?\n/).map((x) => x.trim()).find(Boolean)?.slice(0, 200) ?? "";
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function argvOf({ model, effort, tools = [], addDirs = [], systemPrompt, jsonSchema, settingSources, maxBudgetUsd, restricted = false, stream = false, noChrome = false }) {
  const a = ["-p", "--model", model, "--effort", effort, "--output-format", stream ? "stream-json" : "json", "--no-session-persistence", "--tools", tools.join(","), "--strict-mcp-config", "--disable-slash-commands"];
  if (restricted) a.splice(a.indexOf("--tools") + 2, 0, "--allowedTools", tools.join(","));
  if (restricted) a.splice(a.indexOf("--strict-mcp-config") + 1, 0, "--restricted", "--permission-mode", "dontAsk");
  for (const d of addDirs) a.push("--add-dir", d);
  if (systemPrompt !== undefined) a.push("--system-prompt", systemPrompt);
  if (jsonSchema !== undefined) a.push("--json-schema", JSON.stringify(jsonSchema));
  if (settingSources !== undefined) a.push("--setting-sources", settingSources);
  if (maxBudgetUsd !== undefined) a.push("--max-budget-usd", String(maxBudgetUsd));
  if (stream) a.push("--verbose");
  if (noChrome) a.push("--no-chrome");
  return a;
}

// the default tree kill: taskkill /T on Windows, the process group elsewhere (the child is detached there)
export function killTree(pid) {
  if (!Number.isInteger(pid)) return;
  if (process.platform === "win32") { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 15000 }); return; }
  try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ } }
}

function once(opts, n) {
  const { prompt, env = process.env, cwd, timeoutMs, kill = killTree, onSpawn, now = () => Date.now() } = opts;
  const mk = (state, kind, extra = {}) => {
    const cli = extra.cli ?? null, seconds = extra.seconds ?? 0;
    const usage = cli && cli.usage && typeof cli.usage === "object"
      ? { input: num(cli.usage.input_tokens), output: num(cli.usage.output_tokens), cacheWrite: num(cli.usage.cache_creation_input_tokens), cacheRead: num(cli.usage.cache_read_input_tokens) } : null;
    const costUsd = num(cli?.total_cost_usd);
    const structured = cli && cli.structured_output !== undefined && cli.structured_output !== null ? cli.structured_output : null;
    const exitCode = extra.exitCode ?? null, timedOut = !!extra.timedOut;
    return { state, kind, said: extra.said ?? "", cli, answer: cli && typeof cli.result === "string" ? cli.result : null, structured, exitCode, timedOut, seconds, usage, costUsd,
      record: { n, at: new Date(now()).toISOString(), seconds, exitCode, timedOut, usage, costUsd, structured: structured !== null, outcome: state },
      ...(extra.events ? { events: extra.events } : {}) };
  };
  const t0 = now();
  const sort = (r) => {
    const seconds = Math.round((now() - t0) / 1000), base = { seconds, exitCode: r.timedOut ? null : r.code, timedOut: r.timedOut };
    if (r.spawnError) return r.spawnError.code === "ENOENT" ? mk("blocked", "not-found", { ...base, said: "claude command not found" }) : mk("blocked", "spawn", { ...base, said: firstLine(r.spawnError.message) });
    // the stream form (opts.stream): one JSON event a line; the closing "result" event is the answer, the events go back to the caller
    const events = opts.stream ? r.out.split("\n").flatMap((l) => { try { const e = JSON.parse(l); return e && typeof e === "object" ? [e] : []; } catch { return []; } }) : null;
    let cli = null; if (events) cli = events.findLast((e) => e.type === "result") ?? null; else try { cli = JSON.parse(r.out); } catch { /* not JSON */ }
    if (cli === null || typeof cli !== "object") cli = null;
    const said = firstLine((cli && typeof cli.result === "string" ? cli.result : "") || r.err || r.out);
    const b = { ...base, cli, said, events };
    if (r.timedOut) return mk("timeout", "timeout", b);
    if (cli && (CUT_OFF_SUBTYPES.includes(cli.subtype) || CUT_OFF_REASONS.includes(cli.terminal_reason))) return mk("blocked", "cut-off", b);
    if (cli && cli.stop_reason === REFUSAL_STOP_REASON) return mk("blocked", "refusal", b);
    const failed = r.code !== 0 || (cli && cli.is_error === true) || (cli && typeof cli.subtype === "string" && cli.subtype !== "success");
    if (failed) {
      const text = said + " " + r.err;
      if (LOGIN_RE.test(text)) return mk("blocked", "login", b);
      if (RATE_RE.test(text)) return mk("blocked", "rate-limit", b);
      return mk("blocked", "exit", b);
    }
    if (!cli || typeof cli.result !== "string") return mk("blocked", "no-result", b);
    return mk("ok", null, b);
  };
  if (opts.io) {   // the seam: the caller runs the model; its answer is sorted like a spawned one
    return (async () => {
      let r; try { r = await opts.io(prompt, opts); } catch (e) { return mk("blocked", "spawn", { said: firstLine(e?.message) }); }
      return sort({ code: r?.code ?? null, out: r?.stdout ?? "", err: r?.stderr ?? "", timedOut: !!r?.timedOut, spawnError: null });
    })();
  }
  const cmd = env.PEWP_CLAUDE_CMD, args = argvOf(opts);
  let argv;
  if (cmd) argv = fs.existsSync(cmd) ? [process.execPath, cmd, ...args] : null;
  else { const exe = whichExe("claude"); argv = exe ? [exe, ...args] : null; }
  if (!argv) return Promise.resolve(mk("blocked", "not-found", { said: "claude command not found" }));
  const childEnv = { ...env, CLAUDE_SYNC_SKIP: "1", CLAUDE_LEARN_SKIP: "1" };
  delete childEnv.ANTHROPIC_API_KEY;
  return new Promise((resolve) => {
    let out = "", err = "", timedOut = false, done = false, spawnError = null, child, timer = null;
    const end = (code) => { if (done) return; done = true; clearTimeout(timer); resolve(sort({ code, out, err, timedOut, spawnError })); };
    const sup = opts.supervise ? (opts.supervisor ?? supervised)(argv[0], argv.slice(1), { cwd, env: childEnv, timeoutMs: timeoutMs + 30_000 }) : null;
    try { child = spawn(sup ? sup.command : argv[0], sup ? sup.args : argv.slice(1), { cwd, env: sup ? sup.env : childEnv, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" }); } catch (e) { spawnError = e; end(null); return; }
    try { onSpawn?.(child.pid); } catch { /* a caller's note must not stop the ask */ }
    child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
    child.stdin.on("error", () => { /* the child ended before it read the prompt */ });
    child.stdin.end(String(prompt ?? ""));
    child.on("error", (e) => { spawnError = e; end(null); });
    child.on("close", (code) => end(code));
    if (timeoutMs > 0) timer = setTimeout(() => { timedOut = true; kill(child.pid); setTimeout(() => end(null), KILL_GRACE_MS); }, timeoutMs);
  });
}

export async function ask(opts) {
  const retries = Math.max(0, opts.retries ?? 0);
  let r = null;
  for (let n = 1; n <= retries + 1; n++) {
    r = await once(opts, n);
    if (r.state === "ok" || !RETRY_KINDS.includes(r.kind)) break;
  }
  return r;
}
