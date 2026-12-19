// gather-gate.mjs: the ONLY command the Gather agent may run (CLIENT-BOARD-GATHER).
//   node gather-gate.mjs <client> <family> <step-id>
// It trusts nothing the agent types: the client must match ^[a-z0-9-]+$ and be a folder under clients/, the family one of the contract's rows with
// gather {live:true}, the step one of the family's fixedBy ids or the steps they depend on (up to the collecting step). It runs the step through the
// runner (start.mjs --stage <id> --go, an argv array, no shell, output thrown away) so the runner's lock, pace, needsBrowser, dependency check
// apply and are not written again here. It counts again with lib-board's score and prints ONE JSON line {family, step, exit, have, floor, state, reason?}.
// Exit 2 = refused before any spawn. It never retries and has no cooldown. Step output never reaches its stdout, the log or the state (a key can be in it).
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { readClient, clientHostsOf, defaultRecords, recDir } from "./board.mjs";
import { readJson } from "./lib-board.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_CALLS = 30;
// the only reasons a state or a tile may carry (a fixed list: nothing a step printed)
export const REASONS = { exit3: "step blocked (exit 3)", blockedRows: "a source answered blocked", cap: "cap", runFirst: "run the audit first", port: "work browser not open | unblocks: node direct-browser.mjs open", belowFloor: "ended below the floor", noResult: "ended without a result", needsStep: "a step it depends on is not done", needsPerson: "needs a person: ", noReason: "runner exit 3, state.json had no reason", drift: "the contract names a step the pipeline does not hold" };
const FIELDS = ["family", "step", "exit", "have", "floor", "state", "reason"];
const pick = (o) => Object.fromEntries(FIELDS.filter((k) => o && k in o).map((k) => [k, o[k]]));

// The runner's own reason for an exit 3: a structured read of state.json start.{status,stage,message} (setRun in start.mjs writes it), never output matching.
// The message is start.mjs's own text: a URL's query and any key=value are hidden, then it is cut at 400 characters. Only these statuses are a stop.
const CAP_MSG = 400;
export const hide = (s) => String(s ?? "").replace(/(https?:\/\/[^\s?#]*)\?\S*/gi, "$1").replace(/\b(?:bearer|basic)\s+\S+/gi, "[hidden]").replace(/\b([\w-]*(?:key|token|secret|password|auth)[\w-]*)["']?\s*[=:]\s*["']?[^\s"',;}]+["']?/gi, "$1=[hidden]").replace(/\b(?:sk|pk|ghp|gho|xox[a-z])[-_][A-Za-z0-9_-]{8,}/g, "[hidden]").replace(/\b[A-Za-z0-9+/_-]{32,}\b/g, "[hidden]").slice(0, CAP_MSG);
export function exit3Reason(start, step, pipeline, inside) {
  const stage = String(start?.stage || step), msg = hide(start?.message), status = start?.status;
  const none = { state: "BLOCKED", reason: REASONS.noReason + ": " + stage };
  if (status === "adopt-refused") return { state: "BLOCKED", reason: "runner refused to adopt: " + stage + ": " + msg };
  if (status === "needs-input") return { state: "BLOCKED", reason: "needs input: " + stage + ": " + msg };
  if (status === "needs-approval") { const u = msg.match(/unblocks:\s*(.*)$/); return { state: "BLOCKED", reason: REASONS.needsPerson + (/^plan-ok/.test(msg) ? "plan-ok" : stage) + (u ? " | unblocks: " + u[1] : "") }; }
  if (status === "waiting-for-browser") return { state: "BLOCKED", reason: "work browser not open: " + stage };
  if (status === "waiting-for-agent") return { state: "BLOCKED", reason: "waiting for an agent step: " + stage };
  if (status === "waiting-for-dependency") {
    const dep = msg.split(",")[0].trim(), s = (pipeline?.steps ?? []).find((x) => x.id === dep);
    if (!s || !inside.has(dep)) return { state: "BLOCKED", reason: REASONS.runFirst };
    return s.needsPerson === true ? { state: "BLOCKED", reason: REASONS.needsPerson + dep } : { state: "NEEDS", reason: REASONS.needsStep, next: dep };
  }
  return none;
}

export function closureOf(pipeline, ids) {
  const by = new Map((pipeline?.steps ?? []).map((s) => [s.id, s])), out = new Set();
  const walk = (id) => { const s = by.get(id); if (!s || out.has(id)) return; out.add(id); if (/capture-collect\.mjs$/.test(String(s.script))) return; for (const d of s.dependsOn ?? []) walk(d); };
  for (const id of ids ?? []) walk(id);
  return out;
}
// One map of a family: {steps, own} (steps = the closure of own, own = the contract's fixedBy, both in pipeline.steps order), {blocked: reason} for a family
// whose gather is not live, a throw for an unknown family or for a fixedBy id the pipeline does not hold (a contract that drifted is a fault).
export function familySteps(family, { skillDir = path.resolve(here, ".."), contract, pipeline } = {}) {
  contract ??= readJson(path.join(skillDir, "client-board-contract.json")) ?? readJson(path.join(here, "client-board-contract.json"));
  pipeline ??= readJson(path.join(skillDir, "pipeline.json")) ?? readJson(path.join(here, "..", "pipeline.json"));
  const row = (contract?.rows ?? []).find((r) => r.id === family);
  if (!row) throw new Error("not a family of the contract: " + family);
  if (row.gather?.live !== true) return { blocked: row.gather?.reason };
  const held = new Set((pipeline?.steps ?? []).map((s) => s.id)), missing = (row.fixedBy ?? []).filter((id) => !held.has(id));
  if (missing.length) throw new Error("the contract row " + family + " names a step the pipeline does not hold: " + missing.join(", "));
  const order = (ids) => (pipeline?.steps ?? []).map((s) => s.id).filter((id) => ids.has(id));
  const steps = order(closureOf(pipeline, row.fixedBy));
  const own = order(new Set(row.fixedBy));
  return { steps, own };
}
export function gatherFiles(skillDir, client) { const dir = path.join(skillDir, "site-checks", "_gather"); return { dir, state: path.join(dir, client + ".json"), log: path.join(dir, client + ".jsonl") }; }
const logLines = (f) => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return pick(JSON.parse(l)); } catch { return null; } }).filter(Boolean); } catch { return []; } };
export function readStatus(skillDir, client) {
  const f = gatherFiles(skillDir, client), st = readJson(f.state) ?? { status: "idle" }, log = logLines(f.log);
  return { status: st.status, family: st.family ?? null, reason: st.reason ?? null, startedAt: st.startedAt ?? null, endedAt: st.endedAt ?? null, turns: st.turns ?? 0, costUsd: st.costUsd ?? 0, calls: log.length, log: log.slice(-5) };
}

// a path of a contract row or a step output: {pewp}/ already cut; "*" matches inside one name; a folder is walked (200 files at most)
function expand(pewp, spec) {
  let paths = [pewp];
  for (const seg of String(spec).split("/").filter(Boolean)) {
    const next = [];
    for (const p of paths) {
      if (seg.includes("*")) { const re = new RegExp("^" + seg.replace(/[.+^$(){}|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$"); let l = []; try { l = fs.readdirSync(p); } catch { /* none */ } for (const n of l) if (re.test(n)) next.push(path.join(p, n)); } else next.push(path.join(p, seg));
    }
    paths = next;
  }
  return paths;
}
const jsonFiles = (p, n = { c: 0 }) => { let st; try { st = fs.statSync(p); } catch { return []; } if (st.isFile()) return /\.json$/.test(p) ? [p] : []; if (!st.isDirectory() || n.c > 200) return []; return fs.readdirSync(p).flatMap((x) => { n.c++; return jsonFiles(path.join(p, x), n); }); };
const blockedIn = (v) => (v && typeof v === "object" ? (v.blocked || v.status === "blocked" ? 1 : 0) + Object.values(v).reduce((a, x) => a + blockedIn(x), 0) : 0);
export const blockedCount = (pewp, specs) => specs.flatMap((s) => expand(pewp, s)).flatMap((p) => jsonFiles(p)).reduce((a, f) => a + blockedIn(readJson(f)), 0);

async function defaultPortOf() {
  try { const d = Number(await (await import("./direct-browser.mjs")).directPort()) || null; if (d) return d; } catch { /* none */ }
  try { return Number(await (await import("./clean-browser.mjs")).cleanPort()) || null; } catch { return null; }
}

// the strict shape of a call, with no folder looked at: a plain slug for each part, a family of the contract with gather live, a step of its closure.
// runGate and the Bash hook both use it, so there is one place for the rule.
export function checkShape({ client, family, step }, { skillDir = path.resolve(here, "..") } = {}) {
  const slug = (x) => typeof x === "string" && /^[a-z0-9-]+$/.test(x);
  if (!slug(client)) return { error: "the client is not a plain slug" };
  if (!slug(family) || !slug(step)) return { error: "the family or the step is not a plain slug" };
  const contract = readJson(path.join(skillDir, "client-board-contract.json")) ?? readJson(path.join(here, "client-board-contract.json"));
  const pipeline = readJson(path.join(skillDir, "pipeline.json")) ?? readJson(path.join(here, "..", "pipeline.json"));
  const row = (contract?.rows ?? []).find((r) => r.id === family);
  if (!row) return { error: "not a family of the contract" };
  let fam; try { fam = familySteps(family, { skillDir, contract, pipeline }); } catch (e) { return { error: String(e.message) }; }
  if (fam.blocked !== undefined || !fam.steps) return { error: "gather is disabled for this family: " + String(row.gather?.reason ?? "no reason") };
  if (!fam.steps.includes(step)) return { error: "the step is not in this family's closure" };
  return { row, pipeline, contract };
}

// The dependency pre-check: a structured read of <pewp>/state.json (stages[name].doneAt) and pipeline.json (dependsOn, needsPerson); never output matching.
// null = every dependency of the step is done. {need: id} = a missing dependency inside the closure the agent may call next (the deepest one: its own
// dependencies are done). {person: id} = a missing one that needs a person. {outside: id} = a missing one outside the family's closure.
export function pendingDeps(pipeline, row, step, state) {
  const by = new Map((pipeline?.steps ?? []).map((s) => [s.id, s])), inside = closureOf(pipeline, row.fixedBy), done = (id) => Boolean(state?.stages?.[id]?.doneAt), seen = new Set();
  const visit = (id) => {
    for (const d of by.get(id)?.dependsOn ?? []) {
      if (done(d) || seen.has(d)) continue; seen.add(d);
      if (!inside.has(d)) return { outside: d };
      if (by.get(d)?.needsPerson === true) return { person: d };
      const deeper = visit(d); if (deeper) return deeper;
      return { need: d };
    }
    return null;
  };
  return visit(step);
}

export async function runGate({ client, family, step, skillDir = path.resolve(here, ".."), clientsDir, spawnFn = spawn, startScript = path.join(here, "start.mjs"), portOf = defaultPortOf }) {
  const refuse = (error) => ({ code: 2, error, line: null });
  if (typeof client !== "string" || !/^[a-z0-9-]+$/.test(client)) return refuse("the client is not a plain slug");
  // no records folder = BLOCKED (code 3), never "no such client"; the default is every <workspace>/clients/*/record/<slug>
  if (!clientsDir) { try { clientsDir = defaultRecords(); } catch (e) { if (e.exitCode === 3) return { code: 3, error: e.message, line: null }; throw e; } }
  const rec = recDir(clientsDir, client);
  if (!rec || !fs.existsSync(rec) || !fs.statSync(rec).isDirectory()) return refuse("no such client folder");
  const shape = checkShape({ client, family, step }, { skillDir });
  if (shape.error) return refuse(shape.error);
  const { row, pipeline, contract } = shape;
  const hosts = clientHostsOf(skillDir, clientsDir).filter((h) => fs.existsSync(readClient({ skillDir, clientsDir, host: h, contract }).pewp));
  const host = hosts.find((h) => readClient({ skillDir, clientsDir, host: h, contract }).folder === client);
  if (!host) return refuse("no audited site for this client");
  const pewp = readClient({ skillDir, clientsDir, host, contract }).pewp, files = gatherFiles(skillDir, client);
  const count = () => readClient({ skillDir, clientsDir, host, contract }).cov.rows.find((r) => r.id === family);
  const emit = (r, exit, state, reason, nextStep) => {
    const lo = r?.score?.lowest, per = lo?.per === "service";
    const line = { family, step: nextStep ?? step, exit, have: lo ? (per ? lo.atFloor : lo.have) : null, floor: lo ? (per ? lo.services : lo.floor) : null, state, ...(reason ? { reason } : {}) };
    fs.mkdirSync(files.dir, { recursive: true }); fs.appendFileSync(files.log, JSON.stringify(pick(line)) + "\n");
    return { code: 0, line: pick(line) };
  };
  const was = count();
  if (logLines(files.log).length >= MAX_CALLS) return emit(was, null, "BLOCKED", REASONS.cap);
  if (!readJson(path.join(pewp, "seo-run.json"))) return emit(was, null, "BLOCKED", REASONS.runFirst);
  const state = readJson(path.join(pewp, "state.json")), pend = state ? pendingDeps(pipeline, row, step, state) : { outside: "state.json" };
  const own = state?.start;
  if (!own?.mode || !own?.targets?.[0]) return emit(was, null, "BLOCKED", REASONS.runFirst);
  if (pend?.outside) return emit(was, null, "BLOCKED", REASONS.runFirst);
  if (pend?.person) return emit(was, null, "BLOCKED", REASONS.needsPerson + pend.person);
  if (pend?.need) return emit(was, null, "NEEDS", REASONS.needsStep, pend.need);
  if (family === "ai" && step === "ai-ask" && !(await portOf())) return emit(was, null, "BLOCKED", REASONS.port);
  const outs = (pipeline.steps.find((s) => s.id === step)?.outputs ?? []).map((o) => String(o).replace("{pewp}/", "")).filter((o) => !o.includes("{"));
  const specs = [...(row.files ?? []), ...outs], blockedBefore = blockedCount(pewp, specs);
  const spawnedAt = Date.now();
  const exit = await new Promise((res) => {
    const c = spawnFn(process.execPath, [startScript, String(own.mode), String(own.targets[0]), "--stage", step, "--go", "--client", client], { shell: false, stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
    c.on("error", () => res(1)); c.on("close", (code) => res(code ?? 1));
  });
  const now = count();
  if (exit === 3) { const st = readJson(path.join(pewp, "state.json"))?.start, x = exit3Reason(Date.parse(st?.updatedAt) >= spawnedAt ? st : null, step, pipeline, closureOf(pipeline, row.fixedBy)); return emit(now, exit, x.state, x.reason, x.next); }
  if (blockedCount(pewp, specs) > blockedBefore) return emit(now, exit, "BLOCKED", REASONS.blockedRows);
  return emit(now, exit, now?.state === "OK" ? "AT FLOOR" : "GAP");
}

// The hook of the agent's launch (--settings): the allow-list alone let read-only commands through (git status, cat), so every Bash call is judged here
// first. FAIL-CLOSED: every path that is not "one exact gate call" is a DENY (exit 2), and so is a crash: the hook command ends in "|| exit 2".
// Allowed is only one Bash command that is exactly: node "<this gate>" <slug> <family> <step>, one argv, nothing else on the line (no ; && || | backtick
// $( > < & or newline can match the slug pattern), with a family of the contract that is live and a step of its closure.
export const GATE_PATH = fileURLToPath(import.meta.url).replace(/\\/g, "/");
export function pretoolDecision(input, gatePath = GATE_PATH, o = {}) {
  const deny = (why) => ({ allow: false, reason: why });
  try {
    if (!input || typeof input !== "object" || input.tool_name !== "Bash") return deny("only the gather gate may run");
    const cmd = input.tool_input?.command;
    if (typeof cmd !== "string") return deny("only the gather gate may run");
    const esc = gatePath.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
    const m = cmd.match(new RegExp('^node "' + esc + '" ([a-z0-9-]+) ([a-z0-9-]+) ([a-z0-9-]+)$'));
    if (!m) return deny("only the gather gate may run");
    const shape = checkShape({ client: m[1], family: m[2], step: m[3] }, o);
    return shape.error ? deny(shape.error) : { allow: true };
  } catch { return deny("the hook could not judge the call"); }
}

if (isMain(import.meta.url) && process.argv[2] === "--pretool") {
  process.on("uncaughtException", () => process.exit(2));
  let raw = ""; process.stdin.on("data", (d) => (raw += d)); process.stdin.on("error", () => process.exit(2));
  process.stdin.on("end", () => {
    let i = null; try { i = JSON.parse(raw); } catch { /* denied below */ }
    const d = pretoolDecision(i);
    if (!d.allow) { console.error(d.reason); process.exit(2); }
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } })); process.exit(0);
  });
} else if (isMain(import.meta.url)) {
  const [client, family, step, ...rest] = process.argv.slice(2);
  if (!client || !family || !step || rest.length) { console.error("usage: node gather-gate.mjs <client> <family> <step-id>"); process.exit(2); }
  const r = await runGate({ client, family, step });
  if (r.code === 3) { console.error(r.error); process.exit(3); }
  if (r.code === 2) { console.error("refused: " + r.error); process.exit(2); }
  console.log(JSON.stringify(r.line));
  process.exit(0);
}
