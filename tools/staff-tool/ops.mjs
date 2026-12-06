// ops.mjs: the working side of the staff tool. It starts engine commands of this laptop as child processes (one heavy job at a time),
// keeps the list of jobs, and reads the records a staff person needs: requests, waiting, files, history, alerts, deploys.
// Rules: 127.0.0.1 only (serve.mjs), no key is read here (the engine reads its own env file by name), no tracked repository file is written.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CFG_FILE = process.env.STAFF_TOOL_CONFIG || path.join(ROOT, "config.local.json");
const CFG = Object.assign({ repo: "", envFile: "", ledgers: {}, registers: {}, files: {} }, (() => { try { return JSON.parse(fs.readFileSync(CFG_FILE, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; } })());
const REPO = CFG.repo || path.resolve(ROOT, "../.."), S = REPO + "/skills/programmatic-enterprise-web-performance", CL = REPO + "/clients", CLI = "tools/omnikom-cli/omnikom.mjs";
const DATA = process.env.STAFF_TOOL_DATA || path.join(ROOT, "data"), LOGS = path.join(DATA, "logs"), ANSWERS = path.join(DATA, "answers");
for (const d of [DATA, LOGS, ANSWERS]) fs.mkdirSync(d, { recursive: true });
const R = await import(pathToFileURL(path.join(ROOT, "real.mjs")).href);
const U = (f) => pathToFileURL(S + "/scripts/" + f).href;
const { hidePaths } = await import(U("lib-board.mjs"));
const P = await import(U("lib-position.mjs"));
const PI = await import(U("profile-inputs.mjs"));
const PARTS = P.loadParts(S + "/schemas/engine-parts.json");
const pipeline = JSON.parse(fs.readFileSync(S + "/pipeline.json", "utf8"));
const STEP_IDS = new Set(pipeline.steps.map((s) => s.id));
const stepLabel = (id) => { const st = pipeline.steps.find((s) => s.id === id); return st ? String(st.what).split(/[:;(]/)[0].trim() : id; };

const J = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const T = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const cut = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "..." : s; };
const SECRET = /postgres(ql)?:\/\/\S+|eyJ[A-Za-z0-9_-]{10,}[A-Za-z0-9._-]*|((key|token|secret|password)\s*[=:]\s*)["']?[A-Za-z0-9_\-]{16,}/gi;
export const clean = (s) => hidePaths(String(s == null ? "" : s)).replace(SECRET, "[withheld]").replace(/[A-Z]:[\\/][^\s"')]*/g, (m) => "[" + m.split(/[\\/]/).filter(Boolean).pop() + "]");
const plain = (s) => clean(s).replace(/\x60([^\x60]*)\x60/g, "$1").replace(/\s*\((owner\s+)?M\d+[^)]*\)/gi, "").replace(/\*\*/g, "").replace(/\s{2,}/g, " ").trim();
const cells = (line) => line.split("|").slice(1, -1).map((c) => c.trim());
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const known = (host) => R.hosts().includes(host);
const pewpOf = (host) => S + "/site-checks/" + host + "/.pewp";
const folderOf = (host) => { try { for (const d of fs.readdirSync(CL)) { const b = J(path.join(CL, d, "board.json")); if (b && b.host === host) return path.join(CL, d); } } catch { /* none */ } return null; };
const slugOf = (host) => { const f = folderOf(host); return f ? path.basename(f) : host.replace(/\./g, "-"); };
const seoRun = (host) => J(pewpOf(host) + "/seo-run.json");
const keyOf = (host) => { const r = seoRun(host); return r && r.url ? r.url : "https://" + host + "/"; };
const nameOf = (host) => { const c = R.client(host); return c ? c.name : host; };
class Refused extends Error {}

// ---------- the engine's families and steps ----------
const FAMILY_STEPS = { bing: ["demand-bing", "index-import"], maps: ["local-grid-plan", "capture-maps", "local-grid-import", "local"], reviews: ["capture-directories", "reputation-import"], ai: ["ai-prompt", "ai-lock", "ai-ask", "ai-count", "ai-import"], speed: ["psi", "crux"] };
for (const k of Object.keys(FAMILY_STEPS)) FAMILY_STEPS[k] = FAMILY_STEPS[k].filter((id) => STEP_IDS.has(id));
const nodeEnv = () => CFG.envFile && fs.existsSync(path.resolve(REPO, CFG.envFile)) ? ["--env-file=" + path.resolve(REPO, CFG.envFile)] : [];
const envArgs = () => CFG.envFile && fs.existsSync(path.resolve(REPO, CFG.envFile)) ? ["--env-file", CFG.envFile] : [];
const only = (host, ids) => [CLI, "seo", "resume", keyOf(host), "--only", ids.join(","), ...envArgs()];
const missingFamilies = (host) => { const c = R.client(host); return c ? c.rows.filter((r) => FAMILY_STEPS[r.id] && FAMILY_STEPS[r.id].length && !/^(ok|n\/a)$/i.test(r.state)).map((r) => r.id) : []; };

const KINDS = {
  recordCheck: { label: "Check the client records", global: true, args: () => ["clients/check.mjs"] },
  skillCheck: { label: "Check that the engine is ready", global: true, args: () => [CLI, "skill", "check", "pewp"] },
  vantage: { label: "Check the United States exit", global: true, args: () => [CLI, "seo", "vantage", "status", "--json"] },
  status: { label: "Read the state of the run", args: (h) => [CLI, "seo", "status", keyOf(h)] },
  station: { label: "Write the judge sheet of the run", needsRun: true, args: (h) => [CLI, "seo", "station", keyOf(h)] },
  runAudit: { label: "Run the audit", heavy: true, args: (h) => [CLI, "seo", "run", keyOf(h), "--client", slugOf(h), ...envArgs()] },
  resumeRun: { label: "Resume the audit", heavy: true, needsRun: true, args: (h) => [CLI, "seo", "resume", keyOf(h), ...envArgs()] },
  intake: { label: "Check the business answers", needsRun: true, args: (h) => only(h, ["intake"]) },
  gatherOne: { label: "Gather one data family", heavy: true, needsRun: true, args: (h, x) => { const ids = FAMILY_STEPS[x.family]; if (!ids || !ids.length) throw new Refused("This family has no gather steps on this laptop yet."); return only(h, ids); } },
  gatherMissing: { label: "Gather the missing data", heavy: true, needsRun: true, args: (h) => { const fams = missingFamilies(h); if (!fams.length) throw new Refused("No family that this laptop can gather is short."); return only(h, fams.flatMap((f) => FAMILY_STEPS[f])); } },
  report: { label: "Write the report", heavy: true, needsRun: true, args: (h) => only(h, ["client-profile", "analysis-judge", "report-live"].filter((id) => STEP_IDS.has(id))) },
  pdf: { label: "Make the client PDF", heavy: true, needsRun: true, args: (h) => only(h, ["client-copy", "client-copy-pdf"].filter((id) => STEP_IDS.has(id))) },
  pagePlan: { label: "Write the page plan", heavy: true, needsRun: true, args: (h) => only(h, ["page-plan"]) },
  measureInit: { label: "Set up the measurement", heavy: true, args: (h) => [...nodeEnv(), S + "/scripts/measure.mjs", keyOf(h), "--init", "--cwd", S] },
  measure: { label: "Measure now", heavy: true, args: (h) => [...nodeEnv(), S + "/scripts/measure.mjs", keyOf(h), "--cwd", S] },
  rule: { label: "Rule a step as not gathered", needsRun: true, args: (h, x) => [CLI, "seo", "rule", keyOf(h), x.step, "--why", x.why, "--by", x.by] },
  facts: { label: "Save the business facts", args: (h, x) => [S + "/scripts/position.mjs", "--answers", x.answersFile, "--pewp", pewpOf(h)] },
};

// ---------- jobs ----------
const JF = path.join(DATA, "jobs.json");
const jobs = [];
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const save = () => { const t = JF + ".tmp"; fs.writeFileSync(t, JSON.stringify(jobs.slice(-400), null, 1)); fs.renameSync(t, JF); };
const logOf = (id) => path.join(LOGS, id + ".log");
const tail = (id, n) => { const t = T(logOf(id)); if (t == null) return []; return clean(t).split(/\r?\n/).filter((l) => l.trim()).slice(-n).map((l) => cut(l, 400)); };
const STATE_OF_EXIT = (code) => code === 0 ? "done" : code === 3 ? "blocked" : code === 4 ? "skipped" : code === 75 ? "waiting" : "failed";
const finish = (job, code) => { job.exit = code; job.endedAt = new Date().toISOString(); job.state = code == null ? "ended" : STATE_OF_EXIT(code); job.last = tail(job.id, 1)[0] || null; if (job.host && job.ids) { const r0 = seoRun(job.host), by0 = new Map(((r0 && r0.steps) || []).map((s) => [s.id, s.state])); job.only = job.ids.map((id) => [id, by0.get(id) || "NOT RUN"]); } if (job.kind === "station" || job.kind === "recordCheck") { const t0 = T(logOf(job.id)) || ""; job.count = job.kind === "station" ? [(t0.match(/^STATION [\w-]+: CLOSED/gm) || []).length, (t0.match(/^STATION [\w-]+: OPEN/gm) || []).length] : [(t0.match(/^FAIL /gm) || []).length]; } if (job.host && WHOLE_RUN.includes(job.kind)) { const r = seoRun(job.host); job.steps = r && r.steps ? [r.steps.filter((s) => s.state === "RUN").length, pipeline.steps.length] : null; } save(); };
for (const j of J(JF) || []) jobs.push(j);
for (const j of jobs) if (j.state === "running" && !alive(j.pid)) { j.state = "ended"; j.endedAt = j.endedAt || new Date().toISOString(); j.last = tail(j.id, 1)[0] || "The tool restarted while this job ran. Its exit code was not seen."; }
save();
setInterval(() => { for (const j of jobs) if (j.state === "running" && !j.mine && !alive(j.pid)) finish(j, null); }, 5000).unref();

// ---------- what a job said, in plain words (the engine's own last line stays in the output) ----------
const STEP_SAID = { BLOCKED: "blocked", FAILED: "failed", WAITING: "waiting", PARTIAL: "partly done", SKIPPED: "skipped", "NOT RUN": "not run yet" };
const WHOLE_RUN = ["runAudit", "resumeRun"], SOME_STEPS = ["gatherOne", "gatherMissing", "report", "pdf", "pagePlan"];
function jobView(j) {
  if (j.state === "running") return { state: j.state, said: null };
  const l = String(j.last || ""); let m;
  if ((m = l.match(/^finished: (yes|no)(?: \((.*)\))?/))) {
    if (m[1] === "yes") return { state: "done", said: "The audit is finished." };
    const parts = String(m[2] || "").split(",").map((p) => p.trim().match(/^(\d+) ([A-Z ]+)$/)).filter(Boolean).map((p) => p[1] + " " + (STEP_SAID[p[2]] || p[2].toLowerCase()));
    return { state: j.kind === "status" ? "done" : j.state, said: "The audit is not finished" + (parts.length ? ". Of its steps: " + parts.join(", ") + "." : ".") + " The Audit page says what each one needs." };
  }
  if (WHOLE_RUN.includes(j.kind) && j.exit !== 0 && j.exit != null && /^module [\w-]+: \d+ BLOCKED \(of \d+\)/.test(l)) return { state: "blocked", said: "The audit stopped before its end" + (j.steps ? ": " + j.steps[0] + " of " + j.steps[1] + " steps are done." : ".") + " The Audit page says what stops it." };
  if (j.only && j.only.length) {
    const n = j.only.length, rest = j.only.filter((x) => x[1] !== "RUN" && x[1] !== "SKIPPED");
    if (!rest.length) return { state: "done", said: n === 1 ? "The step \"" + stepPlain(j.only[0][0])[0] + "\" is done." : "All " + n + " steps of this job are done." };
    if (n === 1) return { state: rest[0][1] === "FAILED" ? "failed" : "blocked", said: "The step \"" + stepPlain(rest[0][0])[0] + "\" is not done. It is " + (STEP_SAID[rest[0][1]] || rest[0][1].toLowerCase()) + ". The Audit page says what it needs." };
    return { state: rest.some((x) => x[1] === "FAILED") ? "failed" : "blocked", said: (n - rest.length) + " of " + n + " steps of this job are done. Not done: " + rest.slice(0, 4).map((x) => stepPlain(x[0])[0] + " (" + (STEP_SAID[x[1]] || x[1].toLowerCase()) + ")").join(", ") + (rest.length > 4 ? ", and " + (rest.length - 4) + " more" : "") + ". The Audit page says what each one needs." };
  }
  if (j.kind === "station" && j.count && (j.exit === 0 || j.exit === 1)) return { state: "done", said: "The judge sheet is written. " + j.count[0] + " parts of the audit are closed and " + j.count[1] + " are open. An open part has stopped steps with no ruling." };
  if (j.kind === "vantage") return j.exit === 0 ? { state: "done", said: "The United States exit is ready." } : { state: "blocked", said: "The United States exit check did not pass. Today the engine wants a Google page that reads the city of the client, from a browser that a person started." };
  if (j.kind === "skillCheck" && j.exit === 0) return { state: "done", said: "The engine is ready on this laptop." };
  if (j.kind === "recordCheck" && j.count) return j.exit === 0 ? { state: "done", said: "The client records have no fault." } : { state: "failed", said: "The check found " + j.count[0] + " faults in the client records. The output of this job lists each one." };
  if (SOME_STEPS.includes(j.kind) && (m = l.match(/^module [\w-]+: (\d+) BLOCKED \(of (\d+)\)/))) return { state: "blocked", said: (m[1] === m[2] ? "The steps of this job could not run." : m[1] + " of the last " + m[2] + " steps could not run.") + " Each waits for an earlier step or for something that it needs. The Audit page says what." };
  if (j.kind === "rule" && j.exit === 0) return { state: "done", said: "The ruling is recorded. Resume the audit to go on without this data." };
  if (j.kind === "measure" && j.exit === 0 && (m = l.match(/^measure \d{4}-\d{2}-\d{2}: ([^;]*);/))) { const ps = m[1].trim().split(/\s+/).filter((x) => x.indexOf("=") > 0), got = ps.filter((x) => !/=BLOCKED$/.test(x)).length; return got ? { state: "done", said: "The measurement ran. " + got + " of its " + ps.length + " sources gave data. The Results page says why the others gave none." } : { state: "blocked", said: "The measurement ran, but none of its " + ps.length + " sources gave data. The Results page says why for each one." }; }
  if (j.kind === "measureInit" && j.exit === 0) return { state: "done", said: "The measurement is set up for this client." };
  return { state: j.state, said: null };
}
const pub = (j) => ({ said: jobView(j).said, id: j.id, kind: j.kind, label: j.label, host: j.host, name: j.name, x: j.x || null, by: j.by || null, heavy: j.heavy, startedAt: j.startedAt, endedAt: j.endedAt, state: jobView(j).state, exit: j.exit, last: j.last });
export const jobList = () => jobs.slice().reverse().slice(0, 100).map(pub);
export const job = (id) => { const j = jobs.find((x) => x.id === id); return j ? Object.assign(pub(j), { log: tail(j.id, 40) }) : null; };
const running = () => jobs.filter((j) => j.state === "running");

export function childEnv(env) {
  const e = Object.assign({}, env);
  for (const k of Object.keys(e)) if (/^OMNIKOM_RUN_ID$|DB_URL|DATABASE_URL/i.test(k)) delete e[k];
  return e;
}
function startJob(kind, host, x, by) {
  const K = KINDS[kind];
  if (!K) throw new Refused("No such action.");
  if (!K.global) { if (!known(host) && kind !== "facts") throw new Refused("No such client."); if (K.needsRun && !seoRun(host)) throw new Refused("This client has no audit run yet. Run the audit first."); }
  if (K.heavy) { const r = running().find((j) => j.heavy); if (r) throw new Refused("A heavy job runs now: " + r.label + (r.name ? " for " + r.name : "") + ". Wait for it to end."); }
  if (!K.global && running().some((j) => j.host === host && j.kind === kind)) throw new Refused("This job already runs for this client.");
  const args = K.args(host, x || {});
  const oi = args.indexOf("--only"), ids = oi >= 0 ? String(args[oi + 1] || "").split(",").filter(Boolean) : null;
  const id = Date.now().toString(36) + crypto.randomBytes(3).toString("hex");
  const env = childEnv(Object.assign({}, process.env, { NODE_OPTIONS: "--network-family-autoselection-attempt-timeout=2000" }));
  const fd = fs.openSync(logOf(id), "a");
  const child = spawn(process.execPath, args, { cwd: REPO, env, stdio: ["ignore", fd, fd], windowsHide: true });
  fs.closeSync(fd);
  const j = { id, kind, label: K.label + (kind === "gatherOne" ? ": " + x.family : kind === "rule" ? ": " + stepPlain(x.step)[0] : ""), host: K.global ? null : host, name: K.global ? null : (known(host) ? nameOf(host) : host), x: kind === "gatherOne" ? { family: x.family } : kind === "rule" ? { step: x.step } : null, by: by || null, heavy: !!K.heavy, startedAt: new Date().toISOString(), endedAt: null, state: "running", exit: null, last: null, pid: child.pid, mine: true, ids };
  jobs.push(j); save();
  child.on("error", (e) => { fs.appendFileSync(logOf(id), "could not start: " + e.message + "\n"); finish(j, 1); });
  child.on("exit", (code) => finish(j, code));
  return pub(j);
}

// ---------- business facts (the position) ----------
export function questions() {
  const rows = PI.loadContract().rows.filter((r) => String(r.id).startsWith("position."));
  const opt = (id) => { const r = rows.find((x) => x.id === id); return r && r.question && r.question.options ? r.question.options.filter((o) => o.value != null).map((o) => ({ value: o.value, label: o.label })) : []; };
  let inds = []; try { inds = fs.readdirSync(S + "/rules/industries").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)); } catch { /* none */ }
  return { industries: inds.map((id) => { const t = PI.typeOptions(id); const f = J(S + "/rules/industries/" + id + ".json") || {}; return { id, title: f.title || id.replace(/-/g, " "), types: t.ok && t.options ? t.options : null }; }), reach: opt("position.reach"), serves: opt("position.serves") };
}
export function position(host) { if (!known(host)) return null; const f = J(pewpOf(host) + "/position.json"); return f ? (f.position || f) : {}; }
function buildAnswers(b, by) {
  const at = new Date().toISOString(), src = b.source === "found-on-them" ? "found-on-them" : "told", ev = src === "told" ? null : String(b.evidence || "").slice(0, 300);
  const a = (question, value, item) => ({ question, item: item || "", value, source: src, evidence: ev, by_staff: by, by_step: null, at, confirmed: null });
  const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[\n,]/)).map((s) => String(s).trim()).filter(Boolean);
  const out = [a("position.industry", String(b.industry || "")), a("position.type", String(b.type || "not decided yet")), a("position.site", b.site === "none" ? "none" : String(b.site || "")), a("position.reach", String(b.reach || ""))];
  if (list(b.states).length) out.push(a("position.states", list(b.states).map((s) => s.toUpperCase())));
  if (list(b.cities).length) out.push(a("position.cities", list(b.cities)));
  if (list(b.serves).length) out.push(a("position.serves", list(b.serves)));
  if (b.showsAddress === true || b.showsAddress === false) out.push(a("position.showsAddress", b.showsAddress));
  (Array.isArray(b.places) ? b.places : []).slice(0, 40).forEach((p, i) => out.push(a("position.place", { kind: p.kind === "branch" ? "branch" : "served", city: String(p.city || "").trim(), state: String(p.state || "").trim().toUpperCase(), address: p.kind === "branch" ? String(p.address || "").trim() : null, profile: String(p.profile || "unknown").trim() }, "p" + (i + 1))));
  return out;
}
function saveFacts(host, b, by, isNew) {
  host = String(host || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  if (!HOST.test(host)) throw new Refused("Give the website as a domain, such as example.com.");
  if (isNew && known(host)) throw new Refused("This client is already in the tool.");
  if (!isNew && !known(host)) throw new Refused("No such client.");
  if (!by) throw new Refused("Give your name. The facts are recorded with it.");
  const f = path.join(ANSWERS, host + ".json");
  fs.writeFileSync(f, JSON.stringify(buildAnswers(b, by), null, 1));
  return startJob("facts", host, { answersFile: f }, by);
}

// ---------- engine parts: the manager's switch ----------
function switchPart(host, x, by) {
  if (!known(host)) throw new Refused("No such client.");
  if (!by) throw new Refused("Give your name. The switch is recorded with it.");
  if (!PARTS.some((p) => p.id === x.part)) throw new Refused("No such engine part.");
  if (!["on", "off", "auto"].includes(x.mode)) throw new Refused("Pick on, off or the rule.");
  const reason = String(x.reason || "").trim();
  if (x.mode !== "auto" && (reason.length < 3 || reason.length > 200)) throw new Refused("Give the reason in 3 to 200 characters.");
  const pewp = pewpOf(host);
  if (!fs.existsSync(pewp)) throw new Refused("This client has no run folder yet. Save the business facts first.");
  const f = path.join(pewp, "switches.json"), cur = J(f);
  const rows = (Array.isArray(cur) ? cur : []).filter((r) => r.part !== x.part);
  if (x.mode !== "auto") rows.push({ part: x.part, mode: x.mode, reason, by_staff: by, at: new Date().toISOString() });
  P.validateSwitches(rows, PARTS);
  fs.writeFileSync(f + ".tmp", JSON.stringify(rows, null, 1) + "\n"); fs.renameSync(f + ".tmp", f);
  log({ host, what: "Engine part " + x.part + " set to " + (x.mode === "auto" ? "the rule" : x.mode) + (reason ? ": " + reason : ""), by });
  return { ok: true };
}

// ---------- the tool's own record: deploys and small events ----------
const DEPLOYS = path.join(DATA, "deploys.jsonl"), EVENTS = path.join(DATA, "events.jsonl");
const lines = (f) => (T(f) || "").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const log = (e) => fs.appendFileSync(EVENTS, JSON.stringify(Object.assign({ at: new Date().toISOString() }, e)) + "\n");
function addDeploy(host, x, by) {
  if (!known(host)) throw new Refused("No such client.");
  if (!by) throw new Refused("Give your name.");
  if (!["preview", "live"].includes(x.stage)) throw new Refused("Pick preview or live.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date))) throw new Refused("Give the date as year-month-day.");
  const url = String(x.url || "").trim();
  if (url && !/^https:\/\/[^\s]+$/.test(url)) throw new Refused("Give the address as https://...");
  fs.appendFileSync(DEPLOYS, JSON.stringify({ at: new Date().toISOString(), host, stage: x.stage, date: x.date, url: url || null, note: cut(String(x.note || "").trim(), 300) || null, by }) + "\n");
  return { ok: true };
}
const register = (host) => { const f = CFG.registers && CFG.registers[host]; const t = f ? T(f) : null; if (!t) return []; const L = t.split(/\r?\n/).filter(Boolean), H = L[0].split("\t"); return L.slice(1).map((l) => { const c = l.split("\t"), r = {}; H.forEach((h, i) => { r[h] = c[i]; }); return r; }).filter((r) => r.time_utc); };
export function deploys(host) {
  if (!known(host)) return null;
  const mine = lines(DEPLOYS).filter((d) => d.host === host).reverse();
  const reg = register(host), live = reg.filter((r) => r.stage === "live");
  const lastOf = (rows) => rows.length ? rows[rows.length - 1] : null, l = lastOf(live), any = lastOf(reg);
  return { recorded: mine, goLive: mine.filter((d) => d.stage === "live").map((d) => d.date).sort()[0] || null,
    signed: reg.length ? { count: reg.length, live: live.length, first: (live[0] || reg[0]).time_utc.slice(0, 10), last: (l || any).time_utc.slice(0, 10), lastStage: (l || any).stage, files: Number((l || any).files) || null } : null };
}

// ---------- requests and waiting ----------
const section = (md, re) => { const L = String(md || "").split(/\r?\n/), i = L.findIndex((l) => re.test(l)), out = []; if (i < 0) return out; for (let k = i + 1; k < L.length && !/^## /.test(L[k]); k++) out.push(L[k]); return out; };
const bullets = (ls) => { const out = []; for (const l of ls) { if (/^- /.test(l)) out.push(l.slice(2)); else if (/^\s+\S/.test(l) && out.length) out[out.length - 1] += " " + l.trim(); } return out; };
const WHO = [["owner", /\bowner\b|\babdo\b/i], ["client", /\bvia\b|\bclient\b|\bbroker\b|\bher\b|\bhis\b|\bdave\b|business side/i], ["team", /omnikom|platform|team|audit|engine|reader|tester|collector|build|\bwe\b|step|head/i]];
const whoOf = (t) => { for (const w of WHO) if (w[1].test(t)) return w[0]; return "other"; };
export function requests(host) {
  if (!known(host)) return null;
  const f = CFG.ledgers && CFG.ledgers[host], t = f ? T(f) : null;
  if (!t) return { ledger: false, rows: [] };
  const year = (t.match(/\b(20\d{2})-\d{2}-\d{2}\b/) || [0, String(new Date().getFullYear())])[1];
  const rows = t.split(/\r?\n/).filter((l) => /^\|\s*(R?\d+)\s*\|/.test(l)).map((l) => { const c = cells(l), st = c[4] || "", m = st.match(/^SENT\s+(\d{1,2} [A-Z][a-z]{2})(?: (\d{2}:\d{2}))?/);
    const state = /^ANSWERED/i.test(st) ? "answered" : /^SENT/i.test(st) ? "sent" : /^OPEN/i.test(st) ? "open" : "unknown";
    return { id: c[0], request: plain(c[1]), why: plain(c[2]), askedBefore: plain(c[3]), state, sent: m ? m[1] + " " + year : null, again: /asked again/i.test(st), status: cut(plain(st), 200), answer: plain(c[5]) }; });
  return { ledger: true, changed: fs.statSync(f).mtime.toISOString().slice(0, 10), rows };
}
const openItems = (host) => { const f = folderOf(host), md = f ? T(path.join(f, "status.md")) : null; return bullets(section(md, /^## Open items/)).map((b) => { const m = b.match(/^([^:]{2,60}):\s*(.+)$/); return { holder: m ? plain(m[1]) : "", text: cut(plain(m ? m[2] : b), 300) }; }); };
export function waiting(host) {
  if (!known(host)) return null;
  const out = [], rq = requests(host), s = R.site(host);
  for (const r of rq.rows) if (r.state !== "answered") out.push({ who: r.state === "open" ? "team" : r.state === "sent" ? "client" : "other", what: r.request, since: r.sent, source: "Request " + r.id, note: r.state === "open" ? "Not asked yet. We must send it." : r.state === "sent" ? "Asked" + (r.again ? ", and asked again" : "") + ". No answer yet." : r.status });
  for (const b of openItems(host)) out.push({ who: whoOf(b.holder || b.text), what: b.text, since: null, source: "Open item in the client record", note: b.holder ? "Held by: " + b.holder : "" });
  for (const p of (s && s.phases) || []) if (p.waits && !/^(nothing|none|-|n\/a)?$/i.test(p.waits) && p.tone !== "ok") out.push({ who: whoOf(p.waits), what: p.phase + ": " + (p.state || "open"), since: null, source: "Phase in the client record", note: "Waits on: " + p.waits });
  return out;
}
export function waitingAll() { const out = []; for (const h of R.hosts()) { const n = nameOf(h); for (const w of waiting(h) || []) out.push(Object.assign({ host: h, name: n }, w)); } return out; }

// ---------- files ----------
const fileId = (abs) => crypto.createHash("sha1").update(abs).digest("hex").slice(0, 14);
function fileList(host) {
  const out = [], pewp = pewpOf(host);
  const add = (abs, group, title) => { try { const st = fs.statSync(abs); if (st.isFile()) out.push({ id: fileId(abs), abs, group, name: title || path.basename(abs), ext: path.extname(abs).slice(1).toLowerCase(), changed: st.mtime.toISOString().slice(0, 10), kb: Math.max(1, Math.round(st.size / 1024)) }); } catch { /* not there */ } };
  const dir = (d, re, group) => { try { for (const n of fs.readdirSync(d)) if (re.test(n)) add(path.join(d, n), group); } catch { /* not there */ } };
  add(pewp + "/report.md", "From the audit run", "The report (text)");
  dir(pewp + "/client-copy", /\.(pdf|html)$/i, "From the audit run");
  add(pewp + "/plan/summary.md", "From the audit run", "The page plan (summary)");
  add(pewp + "/plan/sitemap.json", "From the audit run", "The page plan (every page)");
  add(pewp + "/stations/sheet.md", "For our own use", "The judge sheet of the run");
  for (const src of (CFG.files && CFG.files[host]) || []) { const re = new RegExp(src.match || "\\.pdf$", "i"); try { for (const n of fs.readdirSync(src.dir)) if (re.test(n) && /\.(pdf|md|html)$/i.test(n) && !/^INTERNAL-/i.test(n) && !/-draft\.pdf$/i.test(n)) add(path.join(src.dir, n), src.group || "Made by hand"); } catch { /* not there */ } }
  return out.sort((a, b) => a.group.localeCompare(b.group) || b.changed.localeCompare(a.changed));
}
export function files(host) { return known(host) ? fileList(host).map((f) => ({ id: f.id, group: f.group, name: f.name, ext: f.ext, changed: f.changed, kb: f.kb })) : null; }
const FTYPE = { pdf: "application/pdf", md: "text/plain; charset=utf-8", json: "application/json; charset=utf-8", html: "text/html; charset=utf-8" };
export function fileBody(host, id) { if (!known(host)) return null; const f = fileList(host).find((x) => x.id === id); if (!f) return null; try { return { type: FTYPE[f.ext] || "application/octet-stream", name: path.basename(f.abs), body: fs.readFileSync(f.abs) }; } catch { return null; } }

// ---------- history ----------
export function history(host) {
  if (!known(host)) return null;
  const ev = [], run = seoRun(host), byDay = {};
  for (const s of (run && run.steps) || []) { const d = String(s.endedAt || s.startedAt || "").slice(0, 10); if (!d) continue; const b = byDay[d] = byDay[d] || {}; b[s.state] = (b[s.state] || 0) + 1; }
  const W = { RUN: "done", BLOCKED: "blocked", FAILED: "failed", PARTIAL: "partly done", SKIPPED: "skipped", WAITING: "waiting for an answer" };
  for (const d of Object.keys(byDay)) ev.push({ at: d, src: "Audit run", text: "Audit steps ended: " + Object.keys(byDay[d]).map((k) => byDay[d][k] + " " + (W[k] || k.toLowerCase())).join(", ") + "." });
  const reg = {}; for (const r of register(host)) { const d = r.time_utc.slice(0, 10), k = d + "|" + r.stage; reg[k] = (reg[k] || 0) + 1; }
  for (const k of Object.keys(reg)) { const p = k.split("|"); ev.push({ at: p[0], src: "Signed deploy", text: reg[k] + (reg[k] === 1 ? " signed build was" : " signed builds were") + " sent to the " + (p[1] === "live" ? "live project" : p[1] + " stage") + "." }); }
  const f = folderOf(host), st = f ? T(path.join(f, "status.md")) : null;
  for (const b of bullets(section(st, /^## Last updated/))) { const m = b.match(/^(?:HANDOVER\s+)?(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?[:\s]+(.+)$/); if (m) ev.push({ at: m[1] + (m[2] ? "T" + m[2] : ""), src: "Client record", text: cut(plain(m[3]), 260) }); }
  for (const d of lines(DEPLOYS).filter((x) => x.host === host)) ev.push({ at: d.date, src: "This tool", text: "Recorded: the site went to " + (d.stage === "live" ? "live" : "a preview") + (d.url ? " at " + d.url.replace(/^https:\/\//, "") : "") + ".", by: d.by });
  for (const e of lines(EVENTS).filter((x) => x.host === host)) ev.push({ at: e.at, src: "This tool", text: e.what, by: e.by });
  for (const j of jobs.filter((x) => x.host === host)) { const v = jobView(j), w = ({ running: "running now", done: "done", blocked: "blocked", failed: "failed", skipped: "skipped", waiting: "stopped, the machine was busy", ended: "ended, result not seen" })[v.state] || v.state; ev.push({ at: j.startedAt, src: "This tool", text: j.label + ": " + w + ". " + (v.said || (v.state === "done" || v.state === "running" ? "" : "It ended with stopped steps. Its output is on the Activity page.")), by: j.by }); }
  return ev.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150);
}

// ---------- alerts ----------
const splitLine = (l) => { const t = clean(String(l || "")).replace(/^(BLOCKED|FAILED|PARTIAL|NEEDS-INPUT|SKIPPED):?\s*/i, ""), p = t.split(/\s*\|\s*unblocks:\s*/i); return { what: cut(p[0], 220), unblocks: p[1] ? cut(p[1], 220) : null }; };
export function alerts(host) {
  const out = [];
  for (const h of host ? [host] : R.hosts()) {
    const run = seoRun(h); if (!run) continue; const name = nameOf(h);
    let p = null; try { p = progress(h); } catch { p = null; }
    for (const s of (p ? p.stops : [])) out.push({ host: h, name, level: s.state === "FAILED" || s.state === "NOEND" ? "bad" : "short", state: s.state, step: s.name, what: s.what, unblocks: s.unblocks, at: null, id: s.id });
  }
  const since = Date.now() - 48 * 3600000;
  for (const j of jobs) { if ((host && j.host !== host) || !(Date.parse(j.startedAt) > since)) continue; const v = jobView(j); if (v.state !== "failed") continue; out.push({ host: j.host, name: j.name, level: "bad", state: "JOB", step: j.label, what: v.said || "This job of the tool failed. Exit code " + j.exit + ". Its output is on the Activity page.", unblocks: null, at: j.startedAt.slice(0, 10), job: j.id }); }
  return out;
}

// ---------- pages ----------
export function today() { const a = alerts(), w = waitingAll(); return { alerts: a, waiting: w, jobs: jobList().slice(0, 12), overview: R.overview() }; }
export function activity() {
  const ev = [];
  for (const h of R.hosts()) { const n = nameOf(h); for (const e of (history(h) || []).filter((x) => x.src !== "This tool").slice(0, 12)) ev.push(Object.assign({ host: h, name: n }, e)); }
  return { jobs: jobList(), records: ev.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60) };
}

// ---------- a ruling: this data cannot be had (the engine keeps the file; this tool only calls its command) ----------
const RULE_STATES = ["BLOCKED", "WAITING", "PARTIAL", "FAILED", "SKIPPED"];
const canRule = (ps, s) => !!s && !ps.needsPerson && RULE_STATES.includes(s.state) && !(s.state === "SKIPPED" && s.rule);
const ruledOf = (r, s) => (r && r.ruling === "not gathered" && s ? { why: cut(clean(r.why), 300), by: cut(clean(r.by), 60), at: r.at || null, counts: r.state === s.state } : null);
function ruleInput(host, x, by) {
  const step = String(x.step || ""), why = String(x.why || "").replace(/\s+/g, " ").trim();
  const ps = pipeline.steps.find((p) => p.id === step);
  if (!ps) throw new Refused("No such step.");
  if (ps.needsPerson) throw new Refused("This step is an approval. A person signs it. It is never ruled away.");
  const run = seoRun(host), s = ((run && run.steps) || []).find((r) => r.id === step);
  if (!canRule(ps, s)) throw new Refused("Only a step that ended as blocked, failed, partly done, or skipped by its own script can be ruled as not gathered.");
  if (/^(approve|confirm)-/.test(step)) throw new Refused("This step is an approval. It is never ruled away.");
  const shown = progress(host).parts.flatMap((p) => p.steps).find((r) => r.id === step);
  if (!shown || !shown.canRule) throw new Refused("This step only waits for another step. Rule the step that it waits for, or wait for it.");
  if (!by || /^-/.test(by)) throw new Refused("Give your name. A ruling is recorded with the person who made it.");
  if (why.length < 20 || why.length > 300 || /^-/.test(why)) throw new Refused("Say in 20 to 300 letters what was tried and why this data cannot be had.");
  return { step, why, by };
}

// ---------- one door for every action that changes something ----------
export function act(b) {
  const kind = String(b.kind || ""), host = b.host == null ? null : String(b.host), x = b.x && typeof b.x === "object" ? b.x : {}, by = cut(String(b.by || "").trim(), 60);
  try {
    if (kind === "addClient") return { job: saveFacts(x.host, x, by, true) };
    if (kind === "facts") return { job: saveFacts(host, x, by, false) };
    if (kind === "switchPart") return switchPart(host, x, by);
    if (kind === "intakeAnswers") return saveIntake(host, x, by);
    if (kind === "deploy") return addDeploy(host, x, by);
    if (kind === "gatherOne") return { job: startJob(kind, host, { family: String(x.family || "") }, by) };
    if (kind === "rule") return { job: startJob(kind, host, ruleInput(host, x, by), by) };
    if (KINDS[kind] && kind !== "facts") return { job: startJob(kind, host, {}, by) };
    throw new Refused("No such action.");
  } catch (e) { if (e instanceof Refused || e instanceof P.PositionError) return { refused: e.message }; throw e; }
}
export const canGather = () => Object.keys(FAMILY_STEPS).filter((k) => FAMILY_STEPS[k].length);

// ---------- the difference we made: the last read before the go-live date against the newest read after it ----------
const r1 = (v) => Math.round(v * 10) / 10;
const MEASURES = [
  { key: "Speed on a phone", from: "speed", get: (x) => x.mobile, better: "up", unit: "points", show: (x) => x.mobile + " of 100" },
  { key: "Time to main content", from: "speed", get: (x) => (x.lcp == null ? null : r1(x.lcp / 1000)), better: "down", unit: "seconds", show: (x) => r1(x.lcp / 1000) + " seconds" },
  { key: "Google Maps, first 3", from: "maps", get: (x) => (x.points ? r1(100 * x.first3 / x.points) : null), better: "up", unit: "points of 100", show: (x) => x.first3 + " of " + x.points + " test points" },
  { key: "AI answers", from: "ai", get: (x) => (x.asked ? r1(100 * x.named / x.asked) : null), better: "up", unit: "points of 100", show: (x) => x.named + " of " + x.asked + " questions" },
  { key: "Google reviews", from: "reviews", get: (x) => x.count, better: "up", unit: "reviews", show: (x) => x.count + " reviews" + (x.rating != null ? ", " + x.rating + " stars" : "") },
];
export function difference(host) {
  if (!known(host)) return null;
  const p0 = R.perf(host) || {}, d = deploys(host), go = d && d.goLive ? String(d.goLive) : null;
  // AI answers are asked over some days; days less than 7 apart are one read, and a read never spans the go-live date
  const ai = [];
  for (const x of p0.ai || []) { const l = ai[ai.length - 1]; if (l && (Date.parse(x.date) - Date.parse(l.first)) < 7 * 864e5 && !(go && l.date < go && x.date >= go)) { l.asked += x.asked; l.named += x.named; l.date = x.date; } else ai.push({ first: x.date, date: x.date, asked: x.asked, named: x.named }); }
  const p = Object.assign({}, p0, { ai });
  const rows = MEASURES.map((m) => {
    const reads = ((p && p[m.from]) || []).filter((x) => m.get(x) != null);
    let a = null, b = null;
    if (go) { a = reads.filter((x) => x.date < go).pop() || null; b = reads.filter((x) => x.date >= go).pop() || null; }
    else if (reads.length) { a = reads[0]; b = reads[reads.length - 1].date !== a.date ? reads[reads.length - 1] : null; }
    const side = (x) => (x ? { date: x.date, text: m.show(x) } : null);
    let delta = null, verdict = null;
    if (a && b) { delta = r1(m.get(b) - m.get(a)); verdict = delta === 0 ? "same" : (m.better === "up" ? delta > 0 : delta < 0) ? "better" : "worse"; }
    return { key: m.key, unit: m.unit, before: side(a), now: side(b), delta, verdict };
  });
  const n = (v) => rows.filter((r) => r.verdict === v).length;
  return { goLive: go, rows, compared: rows.filter((r) => r.verdict).length, better: n("better"), worse: n("worse"), same: n("same"), hasBefore: rows.some((r) => r.before) };
}
// one short line per client for the lists: the difference, what can be gathered, what is stopped, what is open
export function extras() {
  const o = {};
  for (const h of R.hosts()) {
    const d = difference(h), rq = requests(h);
    let g = 0; try { g = missingFamilies(h).length; } catch { g = 0; }
    o[h] = { diff: { goLive: d.goLive, compared: d.compared, better: d.better, worse: d.worse, same: d.same, hasBefore: d.hasBefore }, gatherable: g, alerts: (alerts(h) || []).length, open: ((rq && rq.rows) || []).filter((r) => r.state === "open" || r.state === "sent").length };
  }
  return o;
}

// ---------- the run in plain words: what runs now, each part of the audit, each step (the live view) ----------
const PART_ORDER = ["setup", "technical", "keywords", "demand", "visibility", "local", "ai", "competitors", "authority", "reputation", "social", "ads", "report"];
const PART_WORD = {
  setup: ["Set-up", "Who the business is, and which data sources this laptop can reach."],
  technical: ["The site and its speed", "How the site is built, and how fast it loads on a phone."],
  keywords: ["Search phrases", "The words people use when they look for this kind of business."],
  demand: ["Search demand", "How many people search those words."],
  visibility: ["Search visibility", "Where the site shows in Google and Bing."],
  local: ["Local and Maps", "Where the business shows on Google Maps."],
  ai: ["AI answers", "Whether ChatGPT and Gemini name the business."],
  competitors: ["Competitors", "Who a customer would pick instead."],
  authority: ["Links and authority", "Who links to the site, and where to earn links."],
  reputation: ["Reviews and listings", "Ratings, reviews and directory listings."],
  social: ["Social", "The public social profiles of the business."],
  ads: ["Ads", "Whether the business runs ads."],
  report: ["The report", "The written audit, its PDF and the page plan."],
};
const STEP_PLAIN = {
  doctor: ["Check the free data sources", "Checks which free data sources this laptop can reach."],
  vantage: ["Check the United States exit", "Makes sure Google is read from a United States address. Without the exit, the Google steps do not run."],
  snapshot: ["Read every page of the site", "Opens each page slowly, as a phone does, and saves a copy. One page each 4 seconds."],
  psi: ["Run Google's speed test", "Runs Google's speed test on a phone and on a desktop, three times each."],
  crux: ["Read the speed for real visitors", "Reads Google's record of how fast the site is for real visitors."],
  checker: ["Check the pages against our rules", "Tests the saved pages against our rule list and writes the root causes."],
  intake: ["Write down who the business is", "What it sells, to whom, where, and what the website must bring. A person gives the answers on the Set up page."],
  "approve-business": ["Sign the business facts", "The business facts are signed before a search is made with them."],
  "city-centres": ["Find the centre of each city", "Reads the centre point of each city the business serves."],
  seeds: ["Propose the first search phrases", "Makes search phrases from the business's own words and places. Nothing is fetched."],
  phrases: ["Add the phrases people really say", "A Claude session adds the phrases people use when they look for this kind of business."],
  "approve-seeds": ["Sign the search phrases", "The phrases are signed before a request is spent on them."],
  "demand-bing": ["Ask Bing how often people search", "Reads Bing's estimate for each phrase, alone and with the city."],
  "search-console": ["Read the site's own search data", "Reads the site's own Google search data. The domain must be in our Search Console account."],
  "research-plan": ["Plan the research", "Lists each page the research will read. Nothing is fetched."],
  "approve-cost": ["Sign the size of the research", "The number of requests is signed. The cost in money is always 0."],
  "capture-collect": ["Collect from Google", "The collector reads Google results, suggestions, trends, social profiles, reviews and ad libraries from the United States exit."],
  "index-import": ["Count the pages the search engines list", "Counts the pages of the site that each search engine lists."],
  "autocomplete-import": ["Count the search suggestions", "Turns Google's suggestions into demand estimates and new phrases."],
  "phrases-check": ["Check the proposed phrases", "Keeps a proposed phrase only when a source shows that people search it."],
  "trends-import": ["Rank the search trends", "Turns Google Trends tables into the rank of the client's state and city."],
  "ai-prompt": ["Write the questions for the AI assistants", "Builds the buyer questions by program from the signed phrases."],
  "ai-lock": ["Freeze the questions", "Freezes the questions, so each assistant gets the same words."],
  "ai-ask": ["Ask ChatGPT and Gemini", "Asks the assistants the buyer questions in the work browser, one assistant at a time."],
  "ai-count": ["Count the AI answers", "Counts by program how often the business is named, and who is named instead."],
  "ai-import": ["Record the AI answers", "Writes the counts for each assistant to the run."],
  research: ["Group the results", "Groups the phrases, finds the competitors and the winning pages, and writes the target list."],
  "targets-validate": ["Check the target list", "Makes sure each target has a source."],
  "local-grid-plan": ["Plan the points on the map", "Sets a grid of points around each city for the Maps reads."],
  "capture-maps": ["Read Google Maps", "Reads Google Maps for each service, at the city centre and at the points around it."],
  "confirm-profile": ["Confirm the Google profile", "A staff person confirms the Google business profile found for each place."],
  competitors: ["Read the competitors' sites", "Reads each competitor site the way a search engine reads it."],
  rivals: ["Find who a customer would pick instead", "A Claude session proposes the rivals a customer would choose."],
  "rivals-check": ["Check each rival", "Checks each proposed rival against the page that shows it."],
  "approve-competitors": ["Sign the competitor list", "The competitor list is signed before the link research."],
  authority: ["Count who links to the site", "Counts the sites that link to the client and to its competitors, from the free Common Crawl web graph."],
  "authority-anchors": ["Read what the links say", "Reads the words of each link, and whether search engines follow it."],
  "authority-classify": ["Rank the places to earn links", "Ranks the link gap into places to earn links and mentions."],
  "authority-vet": ["Visit each link opportunity", "A polite read of each place: can it be listed, is it free."],
  "local-grid-import": ["Work out the positions on the map", "Turns the Maps reads into a position at each point."],
  "capture-directories": ["Read the directory listings", "Reads the listings on Yelp, BBB, Bing Places and others for name, address and phone."],
  local: ["Run the local check", "Checks the Business Profile, the positions on the map, the name, address and phone match, and the review gap."],
  "reputation-import": ["Record ratings and reviews", "Writes ratings, review counts and the newest review. No reviewer name is stored."],
  "social-import": ["Record the social profiles", "Writes followers, posts and the newest post for each profile."],
  "ads-import": ["Record the ads", "Writes whether ads run, how many, and since when."],
  forums: ["Look for mentions on Reddit", "Reads Reddit for the business and for its services in its city."],
  "client-profile": ["Pool everything gathered", "Puts what each part gathered into one file, with a sheet of what was not gathered."],
  "analysis-judge": ["Write the analysis", "One model reads the pooled file and writes the analysis. A number guard checks it."],
  "report-live": ["Write the report", "Writes the six-question report in plain words, each number with its source."],
  verify: ["Check the report's numbers again", "A fresh agent that did not write the report checks each number against its source."],
  "client-copy": ["Make the client's copy", "Prints the client's report of 6 to 8 pages from the analysis."],
  "client-copy-pdf": ["Print the PDF", "Prints the client's copy to a PDF and checks the print."],
  "page-plan": ["Plan the pages of the new site", "Writes the page plan: the number of pages and their titles."],
};
const capFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const stepPlain = (id) => STEP_PLAIN[id] || [capFirst(stepLabel(id)), ""];
const STATE_KEY = { RUN: "done", SKIPPED: "skipped", PARTIAL: "partial", BLOCKED: "stopped", WAITING: "stopped", FAILED: "failed", NOEND: "failed", RUNNING: "running", NONE: "none" };
const STATE_SAID = { "NOT RUN": "not run yet", RUN: "done", SKIPPED: "skipped", PARTIAL: "partly done", BLOCKED: "blocked", WAITING: "waiting for a person", FAILED: "failed", RUNNING: "running" };
// what a step said when it ended, in plain words; the engine's own line stays when no rule fits
const lastLine = (host, id) => { try { const ls = fs.readFileSync(path.join(pewpOf(host), "seo-run", id + ".log"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(heavy:|---|\$ )/.test(l)); return cut(clean(ls[ls.length - 1] || ""), 200); } catch { return ""; } };
const saidOf = (s, host) => {
  const raw = String(s.line || s.reason || "");
  let m;
  if (/names no place/i.test(raw)) return { what: "The business names no city. This step needs a city today, and a business that sells in a whole country has none.", unblocks: "The audit department must change this step. It has the report." };
  if (/no city in business\.json/i.test(raw)) return { what: "The business sells in a whole country, so there is no city directory to read.", unblocks: "Nothing to give. This part does not apply to this client." };
  if (/contract break/i.test(raw)) { const last = host ? lastLine(host, s.id) : ""; return { what: "The step stopped and did not give its reason in the agreed form. This is a fault of the engine, not of the client." + (last ? " Its last line: " + last : ""), unblocks: /deps not installed/i.test(last) ? "Install the collector's parts on this laptop, then resume the audit." : "Report the step to the audit department." }; }
  if (/no query templates/i.test(raw)) return { what: "The map check has no search to run. Nobody chose the 1 to 3 searches that matter most for this client.", unblocks: "Choose the searches. For a client that sells in a whole country, the map part does not apply." };
  if (/token has expired|Search Console property/i.test(raw)) return { what: "The audit step could not sign in to Search Console. Today the engine does not give this step our key. This is a known fault of the engine, in repair. It says nothing about the site.", unblocks: "\"Measure now\" on the Results page reads Search Console with our key. If that also gives no data, the site is not in our Search Console account yet." };
  if ((m = raw.match(/key ([A-Z0-9_]+) not set/))) return { what: "The key " + m[1] + " is not in the key file, so this source is not connected.", unblocks: "Put the key in the key file, then resume the audit." };
  if ((m = raw.match(/station (\S+) is OPEN \((\d+) to judge, (\d+) not run\)/))) return +m[3] > 0 ? { behind: true, what: m[3] + " step" + (m[3] === "1" ? "" : "s") + " of the part before this one " + (m[3] === "1" ? "has" : "have") + " not run yet.", unblocks: "Resume the audit." } : { behind: true, what: m[2] + " stopped step" + (m[2] === "1" ? "" : "s") + " of the part before this one " + (m[2] === "1" ? "has" : "have") + " no ruling. A ruling says: go on without the step, or wait for it.", unblocks: "Clear the stopped step, or give it a ruling." };
  if (/business\.json/i.test(raw) && /^BLOCKED/i.test(raw)) return { what: "The business facts are not on file.", unblocks: "Give the business facts on the Set up page, then resume the audit." };
  if ((m = raw.match(/waits for ([a-z0-9-]+) \(([A-Z ]+)\)/))) return { behind: true, what: "Waits for the step \"" + stepPlain(m[1])[0] + "\", which is " + (STATE_SAID[m[2]] || m[2].toLowerCase()) + ".", unblocks: "That step must end as done." };
  if ((m = raw.match(/missing input .*\(written by ([a-z0-9-]+)\)/))) return { behind: true, what: "Waits for the result of the step \"" + stepPlain(m[1])[0] + "\".", unblocks: "That step must end as done." };
  if (/^(heavy|env):/i.test(raw)) return { what: "", unblocks: "" };
  if (/^SIGNED BY RULE/i.test(raw)) return { what: "Signed by the standing rule.", unblocks: "" };
  if ((m = raw.match(/^-> (\S+)$/))) return { what: "Result saved in " + clean(m[1]) + ".", unblocks: "" };
  if ((m = raw.match(/station (\S+) is OPEN \(([^)]*)\)/))) return { behind: true, what: "The steps that gather the data for this part have not all ended (" + m[2] + ").", unblocks: "Let the gathering steps end, then resume the audit." };
  if (/intake needs/i.test(raw)) return { what: "The audit needs answers about the business from a person: what it sells, to whom, where, and what the website must bring.", unblocks: "Answer the business questions on the Set up page. The tool checks the answers; then resume the audit." };
  if (/no allowed US egress/i.test(raw)) return { what: "No United States exit is connected.", unblocks: "Start the United States exit, then resume the audit." };
  if (/^env: no env file/i.test(raw)) return { what: "It ran without the key file, so only the sources that need no key are connected.", unblocks: "" };
  const t = clean(raw).replace(/^(BLOCKED|SKIPPED|NEEDS-INPUT|FAILED|PARTIAL):\s*/i, ""), i = t.indexOf("| unblocks:");
  return { what: cut((i < 0 ? t : t.slice(0, i)).trim(), 240), unblocks: i < 0 ? "" : cut(t.slice(i + 11).trim(), 240) };
};
export function progress(host) {
  if (!known(host)) return null;
  const run = seoRun(host), by = {}, now = Date.now(), rulings = J(pewpOf(host) + "/stations/rulings.json") || {};
  for (const s of (run && run.steps) || []) by[s.id] = s;
  const job = running().find((j) => j.host === host && j.heavy) || null;
  const lastEnd = Math.max(0, ...jobs.filter((j) => j.host === host && j.endedAt).map((j) => Date.parse(j.endedAt) || 0));
  const liveStep = (s) => now - Date.parse(s.startedAt) < ((s.timeoutMinutes || 60) + 2) * 60000 && (!!job || Date.parse(s.startedAt) > lastEnd);
  const steps = pipeline.steps.filter((ps) => !/^collect-/.test(ps.id) || by[ps.id]).map((ps) => {
    const s = by[ps.id], pl = stepPlain(ps.id), pw = PART_WORD[ps.module] || [capFirst(ps.module), ""];
    const state = !s ? "NONE" : s.state === "RUNNING" ? (liveStep(s) ? "RUNNING" : "NOEND") : s.state;
    const x = s && state !== "RUNNING" ? (state === "NOEND" ? { what: "The step started, and no end is on record. The run stopped before the step ended.", unblocks: "Resume the audit." } : saidOf(s, host)) : { what: "", unblocks: "" };
    return { id: ps.id, part: ps.module, partName: pw[0], name: pl[0], does: pl[1], state, startedAt: (s && s.startedAt) || null, endedAt: (s && s.endedAt) || null, limit: ps.timeoutMinutes || null, person: !!ps.needsPerson, canRule: state !== "NOEND" && canRule(ps, s) && !x.behind, ruled: ruledOf(rulings[ps.id], s), what: x.what, unblocks: x.unblocks, behind: !!x.behind && (state === "BLOCKED" || state === "WAITING") };
  });
  const c = { done: 0, skipped: 0, partial: 0, stopped: 0, behind: 0, failed: 0, running: 0, none: 0 };
  for (const s of steps) { c[STATE_KEY[s.state] || "none"]++; if (s.behind) c.behind++; }
  const total = steps.length, ended = total - c.none - c.running;
  const ids = PART_ORDER.concat([...new Set(steps.map((s) => s.part))].filter((p) => !PART_ORDER.includes(p)));
  const parts = ids.map((p) => {
    const mine = steps.filter((s) => s.part === p); if (!mine.length) return null;
    const n = (list) => mine.filter((s) => list.includes(s.state)).length;
    const runs = n(["RUNNING"]), stop = n(["BLOCKED", "WAITING", "FAILED", "NOEND"]), root = mine.filter((s) => ["BLOCKED", "WAITING", "FAILED", "NOEND"].includes(s.state) && !s.behind).length, bad = n(["FAILED", "NOEND"]), end = mine.length - n(["NONE", "RUNNING"]), ok = n(["RUN", "PARTIAL"]);
    const state = runs ? "running" : root ? (bad ? "failed" : "stopped") : stop ? "waiting" : end === mine.length ? (ok ? "done" : "skipped") : end ? "started" : "none";
    const w = PART_WORD[p] || [capFirst(p), ""];
    return { id: p, name: w[0], finds: w[1], state, ended: end, total: mine.length, stopped: stop, steps: mine };
  }).filter(Boolean);
  const brief = (s) => ({ id: s.id, partName: s.partName, name: s.name, does: s.does, startedAt: s.startedAt, limit: s.limit });
  const nowSteps = steps.filter((s) => s.state === "RUNNING"), next = steps.find((s) => s.state === "NONE");
  return { host, name: nameOf(host), hasRun: !!run, live: nowSteps.length > 0 || !!job, startedAt: run ? run.runStartedAt : null, updatedAt: run ? run.updatedAt : null, total, ended, counts: c,
    now: nowSteps.map(brief), next: next ? brief(next) : null, parts,
    stops: steps.filter((s) => ["BLOCKED", "WAITING", "FAILED", "NOEND"].includes(s.state) && !s.behind && !(s.ruled && s.ruled.counts)).map((s) => ({ id: s.id, partName: s.partName, name: s.name, state: s.state, what: s.what, unblocks: s.unblocks, person: s.person })), job: job ? { id: job.id, label: job.label, startedAt: job.startedAt } : null,
    sig: steps.map((s) => (s.state === "NOEND" ? "x" : s.state.charAt(0) + s.state.charAt(1))).join("") + (job ? job.id : "") };
}
// every client with a run that is live now, in short (the menu, All clients, Today)
export function progressAll() {
  return R.hosts().map((h) => {
    const r = seoRun(h), j = running().find((x) => x.host === h && x.heavy);
    if (!j && !(r && (r.steps || []).some((s) => s.state === "RUNNING"))) return null;
    const p = progress(h);
    return p && p.live ? { host: h, name: p.name, ended: p.ended, total: p.total, counts: p.counts, now: p.now, next: p.next, startedAt: p.startedAt, job: p.job } : null;
  }).filter(Boolean);
}


// ---------- the audit's business questions (the engine's intake step) ----------
const IN_FIELDS = [
  { field: "kind", group: "The business", label: "Kind of business", type: "kind", need: true, hint: "The engine uses its rules for this kind of business." },
  { field: "offer", group: "The business", label: "What it sells, in one line", type: "text", need: true, max: 300 },
  { field: "audience", group: "The business", label: "Who it is for", type: "text", need: true, max: 200, hint: "Such as: households in its area, or businesses of one trade." },
  { field: "notOffer", group: "The business", label: "What the business is not", type: "text", max: 300, hint: "Not needed. It keeps the research away from wrong searches." },
  { field: "market.country", group: "Where it sells", label: "Country of the people who search", type: "country", need: true, hint: "Two letters, such as US. Every search number is for one country." },
  { field: "locations", group: "Where it sells", label: "Main place", type: "places", need: true, hint: "A city and state, or the country when it sells in all of it." },
  { field: "goals", group: "What the website must bring", label: "What the website must bring", type: "goals", need: true },
  { field: "competitors", group: "Its market", label: "Competitors we know", type: "list", need: true, max: 20, noneOk: true, noneLabel: "None known. The research finds them.", hint: "One domain on each line, such as example.com." },
  { field: "vocabulary", group: "Its market", label: "Words the business and its buyers use", type: "list", max: 40, hint: "Not needed. One word or phrase on each line." },
  { field: "brand.constraints", group: "Limits", label: "What the content must say or must not say", type: "list", need: true, max: 30, noneOk: true, noneLabel: "Nothing special.", hint: "One limit on each line." },
  { field: "existing.searchConsole", group: "What we have", label: "Do we have Google Search Console for this site?", type: "bool", need: true },
  { field: "existing.businessProfile", group: "What we have", label: "Google Business Profile", type: "link", need: true },
];
const IN_GOALS = ["leads", "calls", "bookings", "sales"];
const IN_BASIS = { told: "the client told us", site: "read on the client's own site", records: "from our records of the client" };
const inPath = (o, p) => p.split(".").reduce((c, k) => (c && typeof c === "object" ? c[k] : undefined), o);
const inWrapped = (v) => !!v && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, "answeredBy") && Object.hasOwn(v, "value");
const inAnswer = (ans, field) => {
  const raw = Object.hasOwn(ans, field) ? ans[field] : inPath(ans, field);
  if (raw === undefined) return null;
  if (!inWrapped(raw)) return { value: raw, by: null, at: null };
  const a = raw.answeredBy, obj = a && typeof a === "object";
  return { value: raw.value, by: obj ? cut(String(a.by || ""), 160) : String(a), at: obj ? a.at || null : null };
};
const inFound = (accepted, field) => {
  if (!accepted) return undefined;
  let v;
  if (Array.isArray(accepted)) { const r = accepted.find((x) => x && x.field === field); v = r ? r.value : undefined; }
  else v = Object.hasOwn(accepted, field) ? accepted[field] : inPath(accepted, field);
  return v && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, "value") ? v.value : v;
};
export function intake(host) {
  if (!known(host)) return null;
  const pewp = pewpOf(host), facts = J(path.join(pewp, "intake-facts.json")), ans = J(path.join(pewp, "intake-answers.json")) || {};
  const qs = facts && Array.isArray(facts.questions) ? facts.questions : [], missing = facts && Array.isArray(facts.missing) ? facts.missing : [], invalid = facts && Array.isArray(facts.invalid) ? facts.invalid : [];
  const askedAt = facts && facts.generatedAt ? facts.generatedAt : null;
  let kinds = []; try { kinds = fs.readdirSync(S + "/rules/industries").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)); } catch { /* none */ }
  const rows = IN_FIELDS.map((F) => {
    const a = inAnswer(ans, F.field), q = qs.find((x) => x.field === F.field), bad = invalid.find((i) => i && i.field === F.field);
    const listed = missing.includes(F.field) || !!bad;
    let found = F.type === "places" ? (() => { const n = inFound(facts && facts.accepted, "locations.name"), s = inFound(facts && facts.accepted, "locations.serviceArea"); return n || (s && s.length) ? { name: n || null, serviceArea: s || [] } : undefined; })() : inFound(facts && facts.accepted, F.field);
    if (found === undefined) found = null;
    const fresh = !!(a && a.at && askedAt && Date.parse(a.at) > Date.parse(askedAt));
    const state = !facts ? (a ? "unchecked" : F.need ? "open" : "empty") : listed ? (fresh ? "unchecked" : "open") : a ? "ok" : found != null && F.type !== "places" ? "site" : F.need ? "ok" : "empty";
    const opts = q && Array.isArray(q.options) ? q.options.filter((x) => x && typeof x.value === "string" && x.value) : [];
    const row = { field: F.field, group: F.group, label: F.label, type: F.type, need: !!F.need, max: F.max || null, hint: F.hint || null, noneOk: !!F.noneOk, noneLabel: F.noneLabel || null, state, why: bad && bad.why ? cut(String(bad.why), 200) : null, answer: a, found, options: [], site: null };
    if (F.type === "kind") { const seen = new Set(); row.options = opts.map((x) => ({ value: x.value, note: x.description || null })).concat(kinds.map((k) => ({ value: k, note: null }))).filter((x) => (seen.has(x.value) ? false : (seen.add(x.value), true))); }
    if (F.field === "offer") { const s = opts.find((x) => /site/i.test(x.label || "")); row.site = s ? s.value : null; }
    if (F.field === "audience") row.options = opts.map((x) => ({ value: x.value, note: x.description || null }));
    if (F.field === "vocabulary") row.site = opts.length ? opts.map((x) => x.value).join(", ") : null;
    return row;
  });
  return { hasRun: !!seoRun(host), asked: !!facts, askedAt, open: rows.filter((r) => r.need && r.state === "open").length, unchecked: rows.filter((r) => r.state === "unchecked").length, signed: fs.existsSync(path.join(pewp, "business.json")), rows };
}
function inClean(F, v) {
  if (v === undefined || v === null) return undefined;
  const str = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
  if (F.type === "kind") { const s = String(v).trim().toLowerCase().replace(/[\s_]+/g, "-"); if (!s) return undefined; if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(s)) throw new Refused("Give the kind of business as a short name in small letters, such as real-estate-agent."); return s; }
  if (F.type === "text") { const s = String(v).replace(/\s+/g, " ").trim(); if (!s) return undefined; if (s.length > F.max) throw new Refused(F.label + ": use " + F.max + " characters or fewer."); return s; }
  if (F.type === "country") { const s = String(v).trim().toUpperCase(); if (!s) return undefined; if (!/^[A-Z]{2}$/.test(s)) throw new Refused("Give the country as two letters, such as US."); return s; }
  if (F.type === "places") { if (typeof v !== "object") return undefined; const name = str(v.name, 120); if (!name) return undefined; const areas = [...new Set((Array.isArray(v.areas) ? v.areas : []).map((s) => str(s, 80)).filter(Boolean))].slice(0, 40); return [{ name, address: null, serviceArea: areas }]; }
  if (F.type === "goals") { const g = [...new Set((Array.isArray(v) ? v : []).filter((s) => IN_GOALS.includes(s)))]; return g.length ? g : undefined; }
  if (F.type === "list") {
    if (!Array.isArray(v)) return undefined;
    let items = [...new Set(v.map((s) => str(s, 200)).filter(Boolean))].slice(0, F.max);
    if (!items.length) return F.noneOk ? [] : undefined;
    if (F.field === "competitors") { items = [...new Set(items.map((s) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")))]; const bad = items.find((s) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)); if (bad) throw new Refused("\"" + cut(bad, 60) + "\" is not a domain. Give each competitor as a domain, such as example.com."); }
    return items;
  }
  if (F.type === "bool") return v === true || v === false ? v : undefined;
  if (F.type === "link") { if (v === "none") return null; const s = String(v).trim(); if (!s) return undefined; if (!/^https:\/\/\S+$/.test(s) || s.length > 400) throw new Refused("Give the Google profile link as https://..."); return s; }
  return undefined;
}
function saveIntake(host, x, by) {
  if (!known(host)) throw new Refused("No such client.");
  if (!by) throw new Refused("Give your name. The answers are recorded with it.");
  const pewp = pewpOf(host);
  if (!fs.existsSync(pewp)) throw new Refused("This client has no run folder yet. Run the audit first: its first steps read the site and make the questions.");
  const basis = IN_BASIS[x.basis];
  if (!basis) throw new Refused("Pick where the answers come from.");
  const note = String(x.note || "").replace(/\s+/g, " ").trim().slice(0, 200), a = x.answers && typeof x.answers === "object" ? x.answers : {}, out = {};
  for (const F of IN_FIELDS) { if (!Object.hasOwn(a, F.field)) continue; const v = inClean(F, a[F.field]); if (v !== undefined) out[F.field] = v; }
  const keys = Object.keys(out);
  if (!keys.length) throw new Refused("Give one answer or more.");
  const stamp = { by: (by + ", staff tool: " + basis + (note ? " (" + note + ")" : "")).slice(0, 300), delegatedBy: "owner", at: new Date().toISOString() };
  const f = path.join(pewp, "intake-answers.json"), cur = J(f) || {};
  for (const k of keys) cur[k] = { value: out[k], answeredBy: stamp };
  fs.writeFileSync(f, JSON.stringify(cur, null, 1) + "\n");
  log({ host, what: "Business answers saved: " + keys.map((k) => IN_FIELDS.find((F) => F.field === k).label).join("; "), by });
  if (!seoRun(host)) return { ok: true, saved: keys.length };
  return { job: startJob("intake", host, {}, by), saved: keys.length };
}
