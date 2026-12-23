// The step list of a full client audit: pipeline.json (skill root). THIS FILE IS THE ONE RULE ENGINE: `start.mjs audit-live` and `omnikom seo run` (the CLI's lib/seo-manifest.mjs only re-exports it) both take the
// manifest's rules, the variables of its paths, what "done" means for a step, what an exit code amounts to and what a stop is from here; they keep only execution (spawning, locks, printing, state files) on their own
// side. It runs nothing, prints nothing, never exits the process. Built-ins and ./lib-engines.mjs only.
//
// API (named exports; plain inputs; no console, no process.exit; problems come back as values, a bad placeholder or url is a typed error):
//   loadManifest(file, { io })                         -> { ok, manifest, problems }          read + parse pipeline.json
//   validateManifest(manifest, { skillDir, repoRoot, exists, io }) -> { ok, problems: [{ rule, step, detail }] }   every rule below
//   runOrder(manifestOrSteps)                          -> { ok, steps, ids, problems }        the run order (see below); a cycle is a problem
//   makeVars({ url, client, skillDir, data })          -> { url, client, host, skill, data, runDir, pewp, work } (a profile:<slug> key adds key and makes url ""; profileSlug(key) -> null | slug)   the variables of a run's paths; hostOf(url) throws PipelineError
//   resolveScript(script, { skillDir, repoRoot })      -> the file a step's script is, or null when the path leaves the skill folder and the repository (`repo:` = relative to the repository)
//   substitute(textOrList, vars)                       -> string | string[]                   fills {url} {client} {host} {skill} {data} {runDir} {pewp} {work} {key} ({key} is {url} when the run has no key);
//                                                         throws PlaceholderError (.placeholder, .reason "unknown"|"missing") instead of returning an empty string
//   covers(a, b), globPaths(pattern, { io }), filesUnder(path, out, cap, io)                   paths and globs: `*` inside one path segment, a trailing slash is a folder
//   evidenceState(step, vars, { since, allFresh, io }) -> { state: "done"|"stale"|"missing", problems, files: [{ path, mtimeMs, glob, out }] }
//   inputNewer(step, vars, files, { io })              -> null | { input, inputMtime, evidenceMtime }   an input newer than the evidence (the step is stale)
//   adoptStep(step, { vars, now, io })                 -> { ok, ... }                          a run takes over a step's valid existing outputs
//   notCurrent(step, files, { now, io })               -> null | { rule: "over-age" | "blocked-record" | "undated" | "dated-future" | "dated-after-file", message }   evidence there but no result
//   stepOutcome(step, { code, lastLine, output, evidence }) -> { outcome, message, line }      outcome: done | partial | blocked | skipped | needs-input | fail; outcomeState(o) -> RUN | PARTIAL | BLOCKED | SKIPPED | WAITING | FAILED
//   stepKind(step) -> "script" | "person" | "browser" | "agent"; isWaiting(step)
//   needsMet(step, state)                              -> { met: true } | { met: false, reason }   may a run start the step on this state of the client
//   describe(problem)                                  -> one line ("step psi: unknown key 'x'")
//   STEP_KEYS, TOP_KEYS, PLACEHOLDERS, RUN_OPTIONS, STATE_KEYS, SLACK_MS, PipelineError, PlaceholderError
// `io` is an injectable file system ({ existsSync, statSync, readdirSync, readFileSync }; default node:fs) so a reader can test with fake files.
//
// Validity rules (rule ids in brackets; a manifest that breaks one is invalid and neither runner runs it):
//   [top-level] only version (1), name, what, conventions, vars, stations, steps, coverage; a name [vars] vars keys are placeholders [steps] a non-empty list
//   [step-key] a step has exactly the keys in REQUIRED, plus optionally brief, exit, engines, needs, partialSettles, skipWhen, unlessSkipped, station, lane, skipWithoutKey, staleOn (a list of paths: only inputNewer reads it) and onDemand [required-key] [type] every value the right type (kind and maxAgeDays are required on every step)
//   [id] [duplicate-id] ids unique, lower-case words joined by single hyphens [module] the same pattern [kind] stable | time-sensitive | derived [pace] text or null
//   [placeholder] only {url} {client} {host} {skill} {data} {runDir} {pewp} {work} {key}, in args, inputs, outputs, evidence and brief; none in the script path
//   [stations] when present, stations is a non-empty list of objects with exactly id (lower-case letters and hyphens, unique) and what (non-empty text)
//   [station] when stations is declared, every step has a station that is a declared id and every declared station has at least one step; when it is NOT declared, a step with a station key is refused
//   [station-order] no step depends on a step of a LATER station (the stations are in the order the audit goes)
//   [dependsOn] names an id that exists [self-dependency] never itself [cycle] no cycle
//   [script] a node file (.mjs, .cjs, .js) under the skill folder (or `repo:` under the repository): not absolute, no drive letter, no `..`
//   [script-missing] the file exists (a `repo:` path is looked up only when repoRoot is given) [vantage-start] a step never calls `vantage start`
//   [approval-id] a step whose script is sign-by-rule.mjs, approve.mjs or confirm-profile.mjs has an id that starts with approve- or confirm- (lib-stations isApproval reads the id: such a step is signed, never ruled away)
//   [waiting] a step with script null is WAITING: it needs the owner's browser, an agent or a person, carries a brief and outputs and has no args; a step with a script never needs those
//   [timeout] a step a script runs has a timeout above 0 minutes
//   [work-browser] needsBrowser "work" = the step drives the work browser (our own window on a debugging port) by its script: it is NOT waiting, has a script and a timeout above 0, heavy false (the work browser never goes through the machine lock) and hits not none; the runner opens the browser once before the first such step and closes it after the run only when it opened it
//   [exit] keys "0".."4", each a sentence that starts with that code's word (0 ok, 1 and 2 failed, 3 blocked, 4 skipped): the map says what a script says, it never decides a state
//   [evidence] not empty, no `**`, every path is inside one of the step's outputs or inputs (a step that only checks a file)
//   [input-order] an input another step writes must be written by a step this one depends on (directly or through others)
//   [hits] none | client | third-party:<host-or-name>
//   [engines] optional: a non-empty list of engine names known to lib-engines.mjs (google, bing, commoncrawl, ...): metadata naming the hosts a step talks to;
//             the manifest check refuses an unknown name (psi and crux are keyed APIs and carry none). A wall is recovered in place by the capture step, never a stop.
//   [partialSettles] optional true or false (default false): read by omnikom seo run and by start.mjs audit-live. A dependent of a PARTIAL step whose partialSettles is true may run (the step stays PARTIAL in the table, the log and the stage's own record).
//   [on-demand] optional onDemand true or false (default false): such a step runs only when it is named (start.mjs --stage, omnikom seo run --only or --from); no full run starts it, lists it or counts it as open, and only another onDemand step may depend on it
//   [skip-pass] optional skipPassesOn true or false: when the step's own script ends SKIPPED, omnikom seo run waives its outputs for their readers, and a step that depends only on such steps is SKIPPED too (never BLOCKED)
//   [skip-when] optional skipWhen (a non-empty list of rule ids, each one of lib-position.mjs RULE_IDS: site-none, profile-none, not-local; no repeats) and unlessSkipped ({input as written: id of a step with a skipWhen}): read by omnikom seo run, which never starts a step one of whose rules fires for the business position; start.mjs ignores both. The rules live only in lib-position.mjs
//   [lane] optional lane (AUDIT-MINUTES): a non-empty list of lanes (request | work | desktop; lib-lanes.mjs), where the step's sources are read, the first is where it starts; the 11 capture steps in CAPTURE_LANES must carry exactly their row there (a capture step with no lane is a fault: it would wait in one queue)
//   [needs] optional needs ({state key: one value, or a list of values}; the keys and their values are STATE_KEYS): the state of the client that the step needs. needsMet(step, state) answers for a run; no run asks it yet (job J4b)
// Run order: file order, except that a step never comes before a step it depends on (the first step in file order whose dependencies are all placed goes next).
// Outcome of a step that ran (stepOutcome): exit 0 = done (then its evidence must be done, else fail), or partial when its last line is `PARTIAL: <what is missing>` (then run again to continue);
// 3 = blocked, and its last line must be `BLOCKED: <what> | unblocks: <what would>` (that line may end with ` | outside: key`, ` | outside: stop` or ` | outside: source`, which only omnikom seo status reads) (else fail: a broken contract), or needs-input when the output holds a NEEDS-INPUT line; 4 = skipped with a
// `SKIPPED: <reason>` last line (else fail); 2 = fail (usage: the manifest's args do not fit the script); anything else = fail. The step's own `exit` map is not read.
// Evidence (evidenceState): every evidence path exists, is not empty, and (when it is inside an output) was written at or after `since` (ms) less SLACK_MS; of a pattern's matches (dated snapshot
// folders, one capture per search) the newest counts; a path the step only reads (an input) is only checked for existing and not empty. missing = absent or empty, stale = there but older than
// `since`, done = all fine.
import nodeFs from "node:fs";
import path from "node:path";
import { KNOWN_ENGINES } from "./lib-engines.mjs";
import { LANES, CAPTURE_LANES } from "./lib-lanes.mjs";
import { RULE_IDS, RULE_TEXT, rulesOf } from "./lib-position.mjs";
import { sittingToken } from "./lib-sitting.mjs";
import { evidenceWalled, allRowsBlocked } from "./lib-snapwall.mjs";

export const PLACEHOLDERS = ["url", "client", "host", "skill", "data", "runDir", "pewp", "work", "key", "sitting"];
export const TOP_KEYS = ["version", "name", "what", "conventions", "vars", "stations", "steps", "coverage"];
export const REQUIRED = ["id", "module", "what", "script", "args", "inputs", "outputs", "dependsOn", "needsBrowser", "needsAi", "needsPerson", "needsKeys", "heavy", "hits", "pace", "timeoutMinutes", "evidence", "kind", "maxAgeDays"];
export const OPTIONAL = ["brief", "exit", "engines", "needs", "onDemand", "partialSettles", "skipWhen", "unlessSkipped", "station", "lane", "runsClaude", "optionalKeys", "skipWithoutKey", "datedBy", "staleOn", "skipWhenPartOff", "hold", "replaces", "after", "skipPassesOn"];
export const STEP_KEYS = [...REQUIRED, ...OPTIONAL];
export const BROWSER = ["none", "headless", "owner", "work"];
export const KINDS = ["stable", "time-sensitive", "derived"];
// the state of a client that a step can need ([needs]), and the values each key can have
export const STATE_KEYS = {
  site: ["none", "live", "ours", "other-domain"],
  fetch: ["ok", "shell", "blocked", "not-tried"],
  searchConsole: ["yes", "no"],
  bingWebmaster: ["yes", "no"],
  profile: ["stated-yes", "stated-no", "unknown"],
  profileGrant: ["yes", "no"],
};
// the options of `omnikom seo run` (the CLI's allow-list IS this list)
export const RUN_OPTIONS = ["client", "only", "from", "module", "fresh", "env-file", "json"];
export const SLACK_MS = 2000;   // file times are compared with this much give (FAT keeps two seconds; two clocks differ by milliseconds)
const EXIT_FOR = { 0: "ok", 1: "failed", 2: "failed", 3: "blocked", 4: "skipped" };
const ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const KEY_NAME = /^[A-Z][A-Z0-9_]*$/;
const SCRIPT_EXT = /\.(mjs|cjs|js)$/;
const STATION_ID = /^[a-z]+(-[a-z]+)*$/;

export class PipelineError extends Error {}
export class PlaceholderError extends PipelineError {
  constructor(placeholder, reason) {
    super(reason === "unknown" ? `unknown placeholder {${placeholder}}` : `the placeholder {${placeholder}} has no value for this run${placeholder === "client" ? " (pass --client <slug>)" : ""}`);
    this.placeholder = placeholder; this.reason = reason;
  }
}
const IO = { existsSync: nodeFs.existsSync, statSync: nodeFs.statSync, readdirSync: nodeFs.readdirSync, readFileSync: nodeFs.readFileSync };
const ioOf = (io) => ({ ...IO, ...(io || {}) });
const problem = (rule, step, detail) => ({ rule, step: step ?? null, detail });
export const describe = (p) => (p.step ? `step ${p.step}: ${p.detail}` : p.detail);

export function loadManifest(file, { io } = {}) {
  let text;
  try { text = ioOf(io).readFileSync(file, "utf8"); } catch (e) { return { ok: false, manifest: null, problems: [problem("load", null, `cannot read ${file}: ${e.code || e.message}`)] }; }
  try { return { ok: true, manifest: JSON.parse(String(text).replace(/^﻿/, "")), problems: [] }; } catch (e) { return { ok: false, manifest: null, problems: [problem("load", null, `${file} is not valid JSON: ${e.message}`)] }; }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (x) => typeof x === "string" && x.length > 0;
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
export const norm = (p) => String(p).replace(/\\/g, "/");
const exitWord = (text) => String(text).trim().toLowerCase().split(/[^a-z]/)[0];
// a step nobody's script runs: it waits for the owner's browser, an AI agent or a person
// schemas/models.json: one model per step that asks Claude (step id -> model). PEWP_MODELS_FILE points at another file (a test, a copy of the scripts folder).
export function readModels(skillDir) {
  const f = process.env.PEWP_MODELS_FILE || (skillDir ? path.join(skillDir, "schemas", "models.json") : null);
  try { const j = JSON.parse(String(nodeFs.readFileSync(f, "utf8")).replace(/^\uFEFF/, "")); return j !== null && typeof j === "object" && !Array.isArray(j) ? j : null; } catch { return null; }
}
export const isWaiting = (s) => s.needsBrowser === "owner" || s.needsAi === true || s.needsPerson === true;

// may a run start the step on this state of the client? skipWhen first, then the keys of needs in the step's order; a fact nobody gave is not a "yes"
export const skipRules = (step) => (Array.isArray(step && step.skipWhen) ? step.skipWhen : step && step.skipWhen ? [step.skipWhen] : []);
export function needsMet(step, state) {
  const have = isObj(state) ? state : {};
  const fired = [...rulesOf(have.position).fired];   // the rules are lib-position.mjs's; state.site "none" alone is the old run-key form of site-none
  if (have.site === "none" && !fired.includes("site-none")) fired.push("site-none");
  const rule = skipRules(step).find((r) => fired.includes(r));
  if (rule) return { met: false, reason: rule === "site-none" ? "the client has no site (site: none)" : RULE_TEXT[rule] };
  for (const [key, value] of Object.entries(isObj(step.needs) ? step.needs : {})) {
    const wanted = Array.isArray(value) ? value : [value], says = Object.hasOwn(have, key);
    if (says && wanted.includes(have[key])) continue;
    return { met: false, reason: `needs ${key}: ${wanted.join(" or ")}; ${says ? `the state says ${JSON.stringify(have[key])}` : "the state does not say"}` };
  }
  return { met: true };
}

export const placeholdersIn = (s) => [...String(s).matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((m) => m[1]);
export function substitute(x, vars) {
  if (Array.isArray(x)) return x.map((s) => substitute(s, vars));
  return String(x).replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (all, k) => {
    if (!PLACEHOLDERS.includes(k)) throw new PlaceholderError(k, "unknown");
    const v = k === "key" ? (vars?.key ?? vars?.url) : k === "sitting" ? (vars?.sitting ?? (vars?.pewp ? sittingToken(vars.pewp) : null)) : vars?.[k];   // {sitting}: the dated folder of the current AI sitting under captures/ai-oneshot/, or "." for the flat first sitting (lib-sitting.mjs), read when the path is filled   // {key} is {url} for a run whose vars carry no key (start.mjs, a url run)
    if (v == null || v === "") throw new PlaceholderError(k, "missing");
    return v;
  });
}

// ---------------------------------------------------------------- the variables of a run
export function hostOf(url) {
  let u;
  try { u = new URL(url); } catch { throw new PipelineError(`the url is not a url: ${url}`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new PipelineError(`the url must be http or https: ${url}`);
  return u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}
// A run key is a site's url or `profile:<slug>`, a client with no site (its folder is site-checks/<slug>, {key} is the key, {url} has no value). Another `profile:...` is a typed error, never read as a host; so is the slug `localhost` (a host name: its folder would be a url run's).
export function profileSlug(key) {
  if (!/^profile:/i.test(String(key))) return null;
  const m = /^profile:([a-z0-9]+(-[a-z0-9]+)*)$/.exec(String(key));
  if (!m) throw new PipelineError(`a profile key is profile:<slug> (lowercase words joined by hyphens): ${key}`);
  if (m[1] === "localhost") throw new PipelineError(`a profile key cannot be ${key}: localhost is a host name, not a client slug`);
  return m[1];
}
// {data} is the run's data folder (until the run record moves, the skill folder); {runDir} is under it by host, {pewp} and {work} under {runDir} (one site's evidence is never another's)
export function makeVars({ url, client, skillDir, data }) {
  const slug = profileSlug(url), host = slug ?? hostOf(url);
  if (!data) throw new PipelineError("makeVars needs data, the run's data folder");
  const skill = norm(skillDir);
  data = norm(data);
  const runDir = `${data}/site-checks/${host}`;
  return { url: slug ? "" : url, ...(slug ? { key: url } : {}), client, host, skill, data, runDir, pewp: `${runDir}/.pewp`, work: `${runDir}/work` };
}

// `repo:<path>` is relative to the repository root, anything else to the skill folder; a path that leaves both is no script
const scriptRel = (script) => {
  const repo = script.startsWith("repo:"), rel = norm(repo ? script.slice(5) : script);
  return !rel || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.split("/").includes("..") ? null : { repo, rel };
};
export function resolveScript(script, { skillDir, repoRoot }) {
  const r = scriptRel(script);
  return r ? path.join(r.repo ? repoRoot : skillDir, r.rel) : null;
}

// ---------------------------------------------------------------- paths and globs: `*` inside one path segment, nothing deeper; a trailing slash means a folder
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const segRe = (seg) => new RegExp("^" + seg.split("*").map(escapeRe).join("[^/]*") + "$", process.platform === "win32" ? "i" : "");
const segs = (s) => norm(s).split("/").filter(Boolean);
// does path pattern a name b, or a folder that holds b? (the patterns are compared as written, before the variables are filled in)
export function covers(a, b) {
  const A = segs(a), B = segs(b);
  return A.length <= B.length && A.every((x, i) => x === B[i] || segRe(x).test(B[i]));
}
export const hasGlob = (p) => /\*/.test(p);
function walk(base, parts, fs) {
  if (!parts.length) return fs.existsSync(base) ? [base] : [];
  const [head, ...rest] = parts;
  const at = base.endsWith("/") ? base : base + "/";
  if (!head.includes("*")) return walk(at + head, rest, fs);
  let names;
  try { names = fs.readdirSync(base); } catch { return []; }
  const re = segRe(head);
  return names.filter((n) => re.test(n)).sort().flatMap((n) => walk(at + n, rest, fs));
}
// every existing path (file or folder) the pattern names
export function globPaths(pattern, { io } = {}) {
  const fs = ioOf(io), parts = segs(pattern), abs = norm(pattern);
  if (/^[A-Za-z]:$/.test(parts[0] || "")) return walk(parts[0] + "/", parts.slice(1), fs);
  return walk(abs.startsWith("/") ? "/" : ".", parts, fs);
}
// the non-empty files under a path (a folder is read to the bottom): { path, mtimeMs, size }
export function filesUnder(p, out = [], cap = 20000, io) {
  const fs = ioOf(io);
  let st;
  try { st = fs.statSync(p); } catch { return out; }
  if (!st.isDirectory()) { if (st.size > 0) out.push({ path: norm(p), mtimeMs: st.mtimeMs, size: st.size }); return out; }
  let names;
  try { names = fs.readdirSync(p).sort(); } catch { return out; }
  for (const n of names) { if (out.length >= cap) break; filesUnder(norm(p) + "/" + n, out, cap, fs); }
  return out;
}
const liveFiles = (pattern, fs) => globPaths(pattern, { io: fs }).flatMap((p) => filesUnder(p, [], 20000, fs));


export const stepKind = (s) => (s.script !== null ? "script" : s.needsPerson ? "person" : s.needsBrowser === "owner" ? "browser" : "agent");

// The steps in run order. A cycle (or an id that does not exist) is a problem, not an exception.
export function runOrder(m) {
  const steps = Array.isArray(m) ? m : m?.steps;
  if (!Array.isArray(steps)) return { ok: false, steps: [], ids: [], problems: [problem("steps", null, "steps must be a list")] };
  const ids = new Set(steps.map((s) => s.id)), placed = new Set(), out = [], left = [...steps];
  while (left.length) {
    const i = left.findIndex((s) => (s.dependsOn || []).every((d) => placed.has(d) || !ids.has(d)));
    if (i < 0) return { ok: false, steps: out, ids: out.map((s) => s.id), problems: [problem("cycle", null, `cycle among: ${left.map((s) => s.id).join(", ")}`)] };
    const [s] = left.splice(i, 1); placed.add(s.id); out.push(s);
  }
  return { ok: true, steps: out, ids: out.map((s) => s.id), problems: [] };
}
const ancestors = (id, byId, seen = new Set()) => { for (const d of byId.get(id)?.dependsOn || []) if (!seen.has(d)) { seen.add(d); ancestors(d, byId, seen); } return seen; };
const writes = (outs, inp) => outs.some((o) => { const a = norm(o), b = norm(inp); return a === b || (a.endsWith("/") && b.startsWith(a)) || (b.endsWith("/") && a.startsWith(b)); });

// Every rule of both engines, as { rule, step, detail }. `exists` (default: the file system of `io`) says whether a script file is there; `scriptExists(script)` (start.mjs's) replaces the lookup for
// every script (it knows its own stage folder); a `repo:` script is looked up only when repoRoot is given.
export function validateManifest(m, { skillDir = null, repoRoot = null, scriptExists = null, exists, io } = {}) {
  const P = [], bad = (rule, step, detail) => P.push(problem(rule, step, detail)), ex = exists || ioOf(io).existsSync;
  const done = () => ({ ok: P.length === 0, problems: P });
  if (!isObj(m)) { bad("top-level", null, "the manifest is not a JSON object"); return done(); }
  for (const k of Object.keys(m)) if (!TOP_KEYS.includes(k)) bad("top-level", null, `unknown key '${k}' at the top level`);
  if (m.version !== 1) bad("top-level", null, `version must be 1 (got ${JSON.stringify(m.version)})`);
  if (!isStr(m.name)) bad("top-level", null, "name must be a non-empty string");
  if (isObj(m.vars)) for (const k of Object.keys(m.vars)) if (!PLACEHOLDERS.includes(k)) bad("vars", null, `vars: '${k}' is not a placeholder`);
  const declared = "stations" in m, stationIds = new Set();   // [stations]
  if (declared) {
    if (!Array.isArray(m.stations) || m.stations.length === 0) bad("stations", null, "stations must be a non-empty list of { id, what }");
    else m.stations.forEach((x, i) => {
      if (!isObj(x) || Object.keys(x).sort().join() !== "id,what") { bad("stations", null, `stations[${i}] must be an object with exactly id and what`); return; }
      if (!(typeof x.id === "string" && STATION_ID.test(x.id))) bad("stations", null, `stations[${i}]: id must be lower-case letters and hyphens`);
      else if (stationIds.has(x.id)) bad("stations", null, `station id '${x.id}' is used twice`);
      else stationIds.add(x.id);
      if (!isStr(x.what) || !x.what.trim()) bad("stations", null, `stations[${i}]: what must be non-empty text`);
    });
  }
  if (!Array.isArray(m.steps) || m.steps.length === 0) { bad("steps", null, "steps must be a non-empty array"); return done(); }
  const known = new Set(), dup = new Set();
  for (const s of m.steps) if (isObj(s) && typeof s.id === "string") (known.has(s.id) ? dup : known).add(s.id);
  for (const id of dup) bad("duplicate-id", id, `step id '${id}' is used twice`);
  const graph = new Map();
  m.steps.forEach((s, i) => {
    if (!isObj(s)) { bad("type", `#${i + 1}`, `steps[${i}] is not an object`); return; }
    const at = isStr(s.id) ? s.id : `#${i + 1}`;
    for (const k of Object.keys(s)) if (!STEP_KEYS.includes(k)) bad("step-key", at, `unknown key '${k}'`);
    for (const k of REQUIRED) if (!(k in s) && k !== "timeoutMinutes") bad("required-key", at, `missing '${k}'`);   // a missing timeout has its own sentence below
    if ("id" in s && !(typeof s.id === "string" && ID.test(s.id))) bad("id", at, "id must be lowercase words joined by hyphens");
    if ("module" in s && !(typeof s.module === "string" && ID.test(s.module))) bad("module", at, "module must be lowercase words joined by hyphens");
    if ("what" in s && !(typeof s.what === "string" && s.what.trim())) bad("type", at, "what must say, in words, what the step does");
    for (const k of ["args", "inputs", "outputs", "dependsOn", "needsKeys", "optionalKeys", "evidence", "staleOn"]) if (k in s && !isStrings(s[k])) bad("type", at, `${k} must be a list of strings`);
    for (const k of ["needsAi", "needsPerson", "onDemand", "heavy", "partialSettles"]) if (k in s && typeof s[k] !== "boolean") bad("type", at, `${k} must be true or false`);
    if ("runsClaude" in s) {   // the runner starts Claude itself for this step: { playbook (a file of the skill), modelKey (a key of schemas/models.json) }; needsAi stays "an agent outside the runner"
      const rc = s.runsClaude;
      if (!isObj(rc) || !["modelKey,playbook", "modelKey,playbook,runner"].includes(Object.keys(rc).sort().join()) || !isStr(rc.playbook) || !isStr(rc.modelKey) || ("runner" in rc && !isStr(rc.runner))) bad("runs-claude", at, "runsClaude must be { playbook, modelKey } with an optional runner name, all non-empty text");
      else if ("runner" in rc && !["phrases", "rivals", "verify", "business-read"].includes(rc.runner)) bad("runs-claude", at, `runsClaude runner '${rc.runner}' is not a known runner (phrases, rivals, verify, business-read)`);
      else {
        const r = scriptRel(rc.playbook);
        if (!r || r.repo) bad("runs-claude", at, `playbook '${rc.playbook}' must be a file inside the skill folder`);
        else if (skillDir != null && !ex(path.join(skillDir, r.rel))) bad("runs-claude", at, `playbook '${rc.playbook}' does not exist (${norm(path.join(skillDir, r.rel))})`);
        const models = readModels(skillDir);
        if ((skillDir != null || process.env.PEWP_MODELS_FILE) && (!models || !Object.hasOwn(models, rc.modelKey) || !isStr(models[rc.modelKey]))) bad("runs-claude", at, `modelKey '${rc.modelKey}' is not a key of schemas/models.json`);
      }
      if (s.needsAi === true && !(typeof s.timeoutMinutes === "number" && s.timeoutMinutes > 0)) bad("runs-claude", at, "a step the runner starts Claude for needs a timeout above 0 minutes");
    }
    if ("needsBrowser" in s && !BROWSER.includes(s.needsBrowser)) bad("type", at, `needsBrowser must be one of ${BROWSER.join(", ")} (got ${JSON.stringify(s.needsBrowser)})`);
    if ("hits" in s && !(typeof s.hits === "string" && /^(none|client|third-party:[a-z0-9.-]+)$/.test(s.hits))) bad("hits", at, `hits must be client, none or third-party:<name> (got ${JSON.stringify(s.hits)})`);
    if ("pace" in s && s.pace !== null && typeof s.pace !== "string") bad("pace", at, "pace must be a string or null");
    if ("brief" in s && typeof s.brief !== "string") bad("type", at, "brief must be a string");
    if ("kind" in s && !KINDS.includes(s.kind)) bad("kind", at, "kind must be stable, time-sensitive or derived");
    if (!declared) { if ("station" in s) bad("station", at, "has a station but the manifest declares no stations"); }   // [station]
    else if (stationIds.size) {
      if (!("station" in s)) bad("station", at, "has no station (every step names one of the declared stations)");
      else if (!stationIds.has(s.station)) bad("station", at, `station '${s.station}' is not declared`);
    }
    if ("skipWhen" in s && !(Array.isArray(s.skipWhen) && s.skipWhen.length > 0 && s.skipWhen.every((r) => RULE_IDS.includes(r)) && new Set(s.skipWhen).size === s.skipWhen.length)) bad("skip-when", at, `skipWhen must be a list of rules (${RULE_IDS.join(", ")}), each once (got ${JSON.stringify(s.skipWhen)})`);
    if ("skipPassesOn" in s && typeof s.skipPassesOn !== "boolean") bad("type", at, "skipPassesOn must be true or false");
    if ("unlessSkipped" in s) {   // an input the step does not need when a rule skips a step: { input as written: id of a step that has a skipWhen }
      if (!isObj(s.unlessSkipped)) bad("skip-when", at, "unlessSkipped must be an object of input -> step id");
      else for (const [inp, id] of Object.entries(s.unlessSkipped)) {
        if (!(Array.isArray(s.inputs) && s.inputs.includes(inp))) bad("skip-when", at, `unlessSkipped names '${inp}', which is not one of the step's inputs`);
        else if (!m.steps.some((x) => isObj(x) && x.id === id && skipRules(x).length > 0)) bad("skip-when", at, `unlessSkipped names step '${id}', which has no skipWhen`);
      }
    }
    if ("needs" in s) {   // [needs] the state of the client the step needs: { state key: one value, or a list of values }
      if (!isObj(s.needs) || Object.keys(s.needs).length === 0) bad("needs", at, "needs must be an object of state key -> value or list of values, with at least one key");
      else for (const [key, value] of Object.entries(s.needs)) {
        const values = Array.isArray(value) ? value : [value];
        if (!Object.hasOwn(STATE_KEYS, key)) bad("needs", at, `needs names '${key}', which is not a state key (${Object.keys(STATE_KEYS).join(", ")})`);
        else if (!values.length || !values.every((x) => STATE_KEYS[key].includes(x))) bad("needs", at, `needs.${key} must be one or more of ${STATE_KEYS[key].join(", ")} (got ${JSON.stringify(value)})`);
      }
    }
    if ("maxAgeDays" in s && s.maxAgeDays !== null && !(typeof s.maxAgeDays === "number" && Number.isFinite(s.maxAgeDays) && s.maxAgeDays >= 0)) bad("type", at, "maxAgeDays must be null or a number of 0 or more");
    if ("datedBy" in s && !(typeof s.datedBy === "string" && s.datedBy.length > 0)) bad("type", at, "datedBy must be the name of a date field in the evidence files (a non-empty string)");
    if ("engines" in s) {
      if (!Array.isArray(s.engines) || !s.engines.length) bad("engines", at, "engines must be a list of strings (at least one engine name)");
      else for (const e of s.engines) if (!Object.hasOwn(KNOWN_ENGINES, e)) bad("engines", at, `engines holds '${e}', which is not a known engine (${Object.keys(KNOWN_ENGINES).join(", ")})`);
    }
    if ("lane" in s && (!Array.isArray(s.lane) || !s.lane.length || s.lane.some((l) => !LANES.includes(l)))) bad("lane", at, `lane must be a list of ${LANES.join(", ")} (at least one)`);
    else if (isStr(s.id) && Object.hasOwn(CAPTURE_LANES, s.id) && JSON.stringify(s.lane) !== JSON.stringify(CAPTURE_LANES[s.id])) bad("lane", at, `the capture step ${s.id} must carry lane ${JSON.stringify(CAPTURE_LANES[s.id])}, it has ${JSON.stringify(s.lane ?? null)}`);
    if (Array.isArray(s.needsKeys)) for (const k of s.needsKeys) if (!KEY_NAME.test(k)) bad("type", at, `needsKeys holds '${k}', which is not a variable name`);
    if (Array.isArray(s.args) && s.args.some((a, i) => a === "{skill}" && s.args[i - 1] === "--cwd") && [...(Array.isArray(s.outputs) ? s.outputs : []), ...(Array.isArray(s.evidence) ? s.evidence : [])].some((p) => typeof p === "string" && /\{(pewp|runDir|work|data)\}/.test(p))) bad("skill-cwd", at, "args hold --cwd {skill} while the step writes run files: use --cwd {data} (the engine folder never holds a client's run files)");
    if (Array.isArray(s.optionalKeys)) for (const k of s.optionalKeys) {
      if (!KEY_NAME.test(k)) bad("type", at, `optionalKeys holds '${k}', which is not a variable name`);
      else if (Array.isArray(s.needsKeys) && s.needsKeys.includes(k)) bad("type", at, `optionalKeys holds '${k}', which needsKeys already names`);
    }
    if ("hold" in s && (!isStr(s.hold) || !s.hold.trim())) bad("type", at, "hold must be the reason the step is held (text): a held step is never started, it ends HELD with that reason");   // HOLDCOPY: take the key off to run the step
    if ("replaces" in s && !(Array.isArray(s.replaces) && s.replaces.length > 0 && s.replaces.every((r) => isStr(r) && r !== s.id && m.steps.some((x) => isObj(x) && x.id === r)))) bad("type", at, "replaces must be a list of ids of other steps: the step, when it is named, replaces the output of those older steps (they stay the default writers)");
    if ("skipWhenPartOff" in s && (!isStr(s.skipWhenPartOff) || !s.skipWhenPartOff.trim())) bad("type", at, "skipWhenPartOff must be the id of an engine part (text)");   // the step is SKIPPED when that part is off for the run (its own reason)
    if ("skipWithoutKey" in s && (!isStr(s.skipWithoutKey) || !s.skipWithoutKey.trim() || !Array.isArray(s.needsKeys) || !s.needsKeys.length)) bad("type", at, "skipWithoutKey must be a non-empty text, on a step whose needsKeys is not empty");
    for (const k of ["args", "inputs", "outputs", "evidence", "staleOn"]) for (const text of Array.isArray(s[k]) ? s[k] : []) for (const name of placeholdersIn(text)) if (!PLACEHOLDERS.includes(name)) bad("placeholder", at, `${k} uses the placeholder {${name}}, which is not one of ${PLACEHOLDERS.map((v) => `{${v}}`).join(" ")}`);
    if (typeof s.brief === "string") for (const name of placeholdersIn(s.brief)) if (!PLACEHOLDERS.includes(name)) bad("placeholder", at, `brief uses the placeholder {${name}}, which is not one of ${PLACEHOLDERS.map((v) => `{${v}}`).join(" ")}`);
    if (typeof s.script === "string" && placeholdersIn(s.script).length) bad("placeholder", at, "the script path takes no placeholder");
    if ("exit" in s) {
      if (!isObj(s.exit)) bad("exit", at, "exit must be an object of exit code -> text");
      else for (const [k, v] of Object.entries(s.exit)) {
        if (!/^[0-4]$/.test(k)) bad("exit", at, `exit key '${k}' is not an exit code`);
        else if (exitWord(v) !== EXIT_FOR[k]) bad("exit", at, `exit ${k} must start with ${EXIT_FOR[k]} (got ${JSON.stringify(v)})`);
      }
    }
    const waiting = isWaiting(s), timeout = s.timeoutMinutes;
    if (!("timeoutMinutes" in s) || typeof timeout !== "number" || !Number.isFinite(timeout) || timeout < 0) bad("timeoutMinutes" in s ? "type" : "required-key", at, "timeoutMinutes is missing or not a number of minutes");
    else if (!waiting && timeout === 0) bad("timeout", at, "a step a script runs needs a timeout above 0 minutes");
    if ("script" in s) {
      if (waiting) { if (s.script !== null) bad("waiting", at, "a waiting step (owner browser, AI or person) must have script null, not a script"); }
      else if (typeof s.script !== "string" || !s.script) bad("script", at, "a step the runner runs needs a script");
      else if (!SCRIPT_EXT.test(s.script)) bad("script", at, `script '${s.script}' is not a node file (.mjs, .cjs or .js)`);
      else {
        const r = scriptRel(s.script);
        if (!r) bad("script", at, `script '${s.script}' leaves the skill folder and the repository`);
        else if (!placeholdersIn(s.script).length) {
          const base = r.repo ? repoRoot : skillDir, file = base == null ? null : path.join(base, r.rel);
          const gone = scriptExists ? !scriptExists(s.script) : file !== null && !ex(file);
          if (gone) bad("script-missing", at, `script '${s.script}' does not exist${file ? ` (${norm(file)})` : ""}`);
        }
      }
    }
    // `vantage start` opens the owner's browser session: only a person running `node scripts/vantage.mjs start` does that, never a run (the CLI wraps `seo vantage status` only)
    if (typeof s.script === "string" && /(^|\/)vantage\.mjs$/.test(norm(s.script)) && Array.isArray(s.args) && s.args.some((a) => /^start$/i.test(String(a)))) bad("vantage-start", at, "a step must never call vantage start (a run only reads its status)");
    if (typeof s.script === "string" && /(^|\/)scripts\/(sign-by-rule|approve|confirm-profile)\.mjs$/.test(norm(s.script)) && !/^(approve|confirm)-/.test(String(s.id))) bad("approval-id", at, "a step that signs or confirms must have an approve- or confirm- id (lib-stations isApproval reads the id)");
    if (s.needsBrowser === "work") {   // [work-browser]: the script, the timeout and "not waiting" are the rules above
      if (s.heavy === true) bad("work-browser", at, "a step that drives the work browser never runs through the machine lock: heavy must be false");
      if (s.hits === "none") bad("work-browser", at, "a step that drives the work browser reaches an outside site: hits must not be none");
    }
    if (waiting) {
      if (typeof s.brief !== "string" || !s.brief.trim()) bad("waiting", at, "a waiting step needs a brief that says what the agent must do");
      if (Array.isArray(s.outputs) && s.outputs.length === 0) bad("waiting", at, "a waiting step needs outputs: nothing else tells the runner it is done");
      if (Array.isArray(s.args) && s.args.length) bad("waiting", at, "a WAITING step has no args");
    }
    if (Array.isArray(s.evidence)) {
      if (s.evidence.length === 0) bad("evidence", at, "evidence is empty: nothing would show the step did its work");
      for (const e of s.evidence) {
        if (typeof e !== "string") continue;
        if (e.includes("**")) bad("evidence", at, `evidence '${e}' uses **, only * inside one path segment is read`);
        else if (!(s.outputs || []).some((o) => covers(o, e)) && !(s.inputs || []).some((o) => covers(o, e))) bad("evidence", at, `evidence '${e}' is neither inside an output nor an input of the step`);
      }
    }
    if (Array.isArray(s.dependsOn)) {
      for (const d of s.dependsOn) { if (d === s.id) bad("self-dependency", at, `dependency cycle: ${d} -> ${d}`); else if (!known.has(d)) bad("dependsOn", at, `dependsOn '${d}' is not a step`); else if (s.onDemand !== true && m.steps.some((x) => isObj(x) && x.id === d && x.onDemand === true)) bad("on-demand", at, `depends on ${d}, which runs only on demand: no full run would ever reach this step`); }
      if (isStr(s.id)) graph.set(s.id, s.dependsOn.filter((d) => known.has(d) && d !== s.id));
    }
    if ("after" in s) {   // [after] the step starts when each listed step has ENDED in any state (seo-run.mjs scheduler); the ids exist, and no cycle runs through dependsOn plus after
      if (!(Array.isArray(s.after) && s.after.length > 0 && s.after.every(isStr))) bad("type", at, "after must be a non-empty list of step ids");
      else {
        for (const a of s.after) { if (a === s.id) bad("self-dependency", at, `dependency cycle: ${a} -> ${a}`); else if (!known.has(a)) bad("after", at, `after '${a}' is not a step`); }
        if (isStr(s.id)) graph.set(s.id, [...(graph.get(s.id) || []), ...s.after.filter((a) => known.has(a) && a !== s.id)]);
      }
    }
  });
  // a cycle: depth-first, reporting each loop once, as a -> b -> a
  const state = new Map(), loops = new Set();
  const visit = (id, trail) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { const loop = trail.slice(trail.indexOf(id)); loops.add([...loop, id].join(" -> ")); return; }
    state.set(id, 1);
    for (const d of graph.get(id) || []) visit(d, [...trail, id]);
    state.set(id, 2);
  };
  for (const id of graph.keys()) visit(id, []);
  for (const l of loops) bad("cycle", null, `dependency cycle: ${l}`);
  if (!P.some((b) => ["dependsOn", "duplicate-id", "self-dependency", "cycle"].includes(b.rule))) {
    const byId = new Map(m.steps.filter((s) => isObj(s) && isStr(s.id)).map((s) => [s.id, s]));
    for (const s of byId.values()) {
      if (!isStrings(s.inputs)) continue;
      const anc = ancestors(s.id, byId);
      for (const inp of s.inputs) {
        const makers = [...byId.values()].filter((w) => w.id !== s.id && isStrings(w.outputs) && writes(w.outputs, inp));
        if (makers.length && !makers.some((w) => anc.has(w.id))) bad("input-order", s.id, `input ${inp} is written by step ${makers.map((w) => w.id).join(", ")}, which it does not depend on`);
      }
    }
  }
  if (declared) for (const id of stationIds) if (!m.steps.some((x) => isObj(x) && x.station === id)) bad("station", null, `station '${id}' has no step`);
  if (stationIds.size) {   // [station-order]: the stations are in the order the audit goes, so a step never waits for a step of a later one
    const rank = new Map([...stationIds].map((id, i) => [id, i])), byName = new Map(m.steps.filter((x) => isObj(x) && isStr(x.id)).map((x) => [x.id, x]));
    for (const s of byName.values()) for (const d of isStrings(s.dependsOn) ? s.dependsOn : []) {
      const dep = byName.get(d);
      if (dep && rank.has(s.station) && rank.has(dep.station)) {
        if (rank.get(dep.station) > rank.get(s.station)) bad("station-order", s.id, `depends on ${d}, a step of the later station '${dep.station}' (this step is in '${s.station}')`);
      }
    }
  }
  return done();
}

// ---------------------------------------------------------------- evidence
// Evidence of one step (paths filled from vars). `since`: ms; the evidence a step WRITES (a pattern inside an output, or every pattern with allFresh) must be newer than that, less the slack; a pattern
// that is only an input (a step that only checks a file) need only exist. Every match must be non-empty; the NEWEST match is the one that is dated (an older sibling from an earlier run does not matter).
export function evidenceState(step, vars, { since = 0, allFresh = false, io } = {}) {
  const fs = ioOf(io), files = [], problems = [];
  let missing = false, stale = false;
  for (const raw of step.evidence || []) {
    const glob = substitute(raw, vars), need = allFresh || (step.outputs || []).some((o) => covers(o, raw));
    const paths = globPaths(glob, { io: fs });
    const empty = paths.filter((p) => { try { const st = fs.statSync(p); return !st.isDirectory() && st.size === 0; } catch { return false; } });
    const found = paths.flatMap((p) => filesUnder(p, [], 20000, fs));
    if (paths.length === 0) { missing = true; problems.push(`${glob} (no non-empty file)`); }
    else if (empty.length) { missing = true; problems.push(`${glob} (${empty.length} empty file${empty.length === 1 ? "" : "s"}: ${norm(empty[0])})`); }
    else if (found.length === 0) { missing = true; problems.push(`${glob} (no non-empty file)`); }
    else if (need && Math.max(...found.map((f) => f.mtimeMs)) < since - SLACK_MS) { stale = true; problems.push(`${glob} (only files older than the step started)`); }
    files.push(...found.map((f) => ({ ...f, out: need, glob })));
  }
  return { state: missing ? "missing" : stale ? "stale" : "done", problems, files };
}

// An input (or a staleOn file: optional key, read ONLY here, so a missing one is no error and no preflight reads it) newer than the evidence: the newest input file against the oldest of the patterns' newest files (only the evidence the step writes counts), by more than the slack. For a person approval an input with the bytes of one of the step's evidence files is not newer (SKILL-ADOPT-1).
// `files` is evidenceState's. -> null | { input, inputMtime, evidenceMtime } (ISO times)
// month.json (omnikom improve): the files a monthly run made, by their path in the run folder, with their file time. Such a file makes no step of the full run stale
// while its time is that one; any later change counts again.
const monthMade = (vars, fs) => { try { return JSON.parse(fs.readFileSync(path.join(vars.pewp, "month.json"), "utf8")).made || {}; } catch { return {}; } };
export function inputNewer(step, vars, files, { io } = {}) {
  const fs = ioOf(io), newestOf = new Map();
  for (const f of files) if (f.out) newestOf.set(f.glob, Math.max(newestOf.get(f.glob) || 0, f.mtimeMs));
  if (newestOf.size === 0) return null;
  const evidenceAt = Math.min(...newestOf.values());
  const approved = step.needsPerson === true ? files.filter((f) => f.out) : [];   // a person approval: an input with the approved copy's own bytes is not newer
  const made = vars?.pewp ? monthMade(vars, fs) : null, isMade = (f) => !!made && made[path.relative(path.dirname(vars.pewp), f.path).split(path.sep).join("/")] === f.mtimeMs;
  let newest = null;
  for (const i of [...(step.inputs || []), ...(step.staleOn || [])]) for (const f of liveFiles(substitute(i, vars), fs)) if (!isMade(f) && (!newest || f.mtimeMs > newest.mtimeMs) && !approved.some((e) => sameBytes(e.path, f.path, fs))) newest = f;
  if (!newest || newest.mtimeMs - evidenceAt <= SLACK_MS) return null;
  return { input: newest.path, inputMtime: new Date(newest.mtimeMs).toISOString(), evidenceMtime: new Date(evidenceAt).toISOString() };
}

// Evidence that is there but is no result (SKILL-ADOPT-1): its newest file is older than the step's maxAgeDays (null: no limit; 0: nothing written before now counts, so verify
// checks its own run), or every file of one evidence pattern is a BLOCKED record ({ status: "blocked", blocked: "<unblock>" | { unblock } }). `files` is evidenceState's. Pure.
export function notCurrent(step, files, { now = Date.now(), io } = {}) {
  const fs = ioOf(io), d = datedAt(step, files, { now, fs });
  if (d.rule) return d;
  const newest = d.ms;
  if (typeof step.maxAgeDays === "number" && now - newest > step.maxAgeDays * 86400000) return { rule: "over-age", message: `over age: ${(Math.floor((now - newest) / 8640000) / 10).toFixed(1)} days, limit ${step.maxAgeDays}` };
  // SNAPWALL: evidence that names a walled snapshot (latest.json -> a 403/429/503 home page) is no result; a file of rows that were ALL blocked or errored is none either
  for (const f of files) {
    const w = evidenceWalled(f.path, fs);
    if (w) return { rule: "walled-snapshot", message: `${f.path} names a snapshot of a WALLED site (status ${w.status}: ${w.why}): the step runs again` };
  }
  for (const glob of new Set(files.map((f) => f.glob))) {
    const mine = files.filter((f) => f.glob === glob);
    if (mine.length && mine.every((f) => allRowsBlocked(f.path, fs))) return { rule: "all-rows-blocked", message: `${glob} holds only rows that were blocked or errored: no result, the step runs again` };
    if (mine.every((f) => blockedText(f.path, fs) !== null)) return { rule: "blocked-record", message: `${glob} holds only BLOCKED records: ${blockedText(mine[0].path, fs)}` };
  }
  return null;
}
// An ISO date with a zone (Z or +hh:mm), to ms; NaN when it has no zone or is no date.
export const zonedMs = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v) ? Date.parse(v) : NaN);
// The date of evidence: the newest file mtime, or, when the step has datedBy, the older of that and the datedBy field of each file (a saved reply is as old as its own date, never as old as its copy).
// -> { ms } | { rule: "undated" | "dated-future" | "dated-after-file", message }. Order: undated, dated-future, dated-after-file.
export function datedAt(step, files, { now = Date.now(), fs } = {}) {
  let ms = Math.max(...files.map((f) => f.mtimeMs));
  if (typeof step.datedBy !== "string") return { ms };
  const dates = [];
  for (const f of files) {
    let v; try { v = JSON.parse(String(fs.readFileSync(f.path, "utf8")).replace(/^\uFEFF/, ""))?.[step.datedBy]; } catch { v = undefined; }
    const t = zonedMs(v);
    if (Number.isNaN(t)) return { rule: "undated", message: `${f.path} has no ${step.datedBy} date with a zone` };
    dates.push({ f, t });
  }
  for (const { f, t } of dates) if (t - now > SLACK_MS) return { rule: "dated-future", message: `${f.path} ${step.datedBy} ${new Date(t).toISOString()} is in the future` };
  for (const { f, t } of dates) if (t - f.mtimeMs > SLACK_MS) return { rule: "dated-after-file", message: `${f.path} ${step.datedBy} ${new Date(t).toISOString()} is later than the file (${new Date(f.mtimeMs).toISOString()})` };
  for (const { t } of dates) if (t < ms) ms = t;
  return { ms };
}
const blockedText = (p, fs) => { try { const j = JSON.parse(String(fs.readFileSync(p, "utf8")).replace(/^\uFEFF/, "")); return j?.status === "blocked" ? (typeof j.blocked === "string" ? j.blocked : j.blocked?.unblock ?? "no unblock text") : null; } catch { return null; } };
const sameBytes = (a, b, fs) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };

// ---------------------------------------------------------------- ADOPT (work order 41): a run takes over a step's valid existing outputs instead of running it again
// The owner's rule: once an audit has started, a run resumes from where it is, never from scratch. A step is adopted when its evidence exists and is not empty, every output holds a non-empty file AND
// no input is newer than the evidence (more than the slack: an input exactly as old counts as not newer). With several evidence files the inputs are compared with the OLDEST of their newest
// files; the step's date is the NEWEST evidence mtime: the evidence's own date, never now. A path that is both an input and the evidence is not compared with itself; an input that holds no file
// cannot be newer and is listed under missingInputs. Waiting steps (script null: an owner capture, an approval) are adopted the same way. notCurrent refuses evidence over the step's maxAgeDays or holding only BLOCKED records; with datedBy the step's date is the older of the file's mtime and its own date (datedAt), and a file with no dated field, a date in the future or a date after the file is refused.
// Pure: values, never an exception, no output. io (existsSync, statSync, readdirSync) and stat (statSync alone) are injectable for tests.
// -> { ok: true, id, outcome: "adopted", exit: 0, at: <evidence mtime, ISO>, adoptedAt: <now, ISO>, evidence: [{ path, mtime }], inputsChecked, missingInputs }
//  | { ok: false, id, rule: "placeholder" | "no-evidence" | "evidence" | "output-missing" | "input-newer" | "over-age" | "blocked-record" | "undated" | "dated-future" | "dated-after-file", reason, input?, inputMtime?, evidenceMtime?, notCurrent? }
export function adoptStep(step, { vars = {}, now = Date.now(), stat = null, io } = {}) {
  const base = ioOf(io), fs = stat ? { ...base, statSync: stat } : base, id = step?.id ?? null;
  const refuse = (rule, reason, extra = {}) => ({ ok: false, id, rule, reason, ...extra });
  let evPaths, inputs, outputs;
  try { evPaths = substitute(step?.evidence || [], vars); inputs = substitute(step?.inputs || [], vars); outputs = substitute(step?.outputs || [], vars); } catch (e) { return refuse("placeholder", e.message); }
  if (!evPaths.length) return refuse("no-evidence", `step ${id} names no evidence, so there is nothing to adopt`);
  const state = evidenceState(step, vars, { since: 0, io: fs });
  if (state.state !== "done") return refuse("evidence", `the evidence of step ${id} is not valid: ${state.problems.join("; ")}`);
  const outputsEmpty = outputs.filter((o) => liveFiles(o, fs).length === 0);
  if (outputsEmpty.length) return refuse("output-missing", `an output of step ${id} holds no non-empty file (${outputsEmpty.map(norm).join(", ")}), so there is nothing to adopt`);
  const newer = inputNewer(step, vars, state.files, { io: fs });
  if (newer) return refuse("input-newer", `input ${newer.input} (${newer.inputMtime}) is newer than the evidence of step ${id} (${newer.evidenceMtime})`, newer);
  const nc = notCurrent(step, state.files, { now, io: fs });
  if (nc) return refuse(nc.rule, nc.message, { notCurrent: true });
  const iso = (ms) => new Date(ms).toISOString(), byGlob = new Map();
  for (const f of state.files) byGlob.set(f.glob, Math.max(byGlob.get(f.glob) || 0, f.mtimeMs));
  const ev = [...byGlob].map(([p, mtimeMs]) => ({ path: norm(p), mtimeMs })), own = new Set(ev.map((e) => e.path)), missingInputs = [];
  let checked = 0;
  for (const p of inputs) {
    if (own.has(norm(p))) continue;
    if (liveFiles(p, fs).length === 0) missingInputs.push(norm(p)); else checked++;
  }
  return { ok: true, id, outcome: "adopted", exit: 0, at: iso(datedAt(step, state.files, { now, fs }).ms), adoptedAt: iso(now), evidence: ev.map((e) => ({ path: e.path, mtime: iso(e.mtimeMs) })), inputsChecked: checked, missingInputs };
}
// The default of a resumed run, for start.mjs and the CLI's `seo run`: adopt unless the step is to be run fresh (--fresh, --fresh <step>). -> { adopt: boolean, result }
export function adoptDefault(step, { fresh = false, ...opts } = {}) {
  if (fresh) return { adopt: false, result: { ok: false, id: step?.id ?? null, rule: "fresh", reason: "--fresh: discard and run again" } };
  const result = adoptStep(step, opts);
  return { adopt: result.ok, result };
}

// ---------------------------------------------------------------- what a step that ran amounts to
// The line an outcome is read from: of the candidate lines (one line, or a list: the CLI hands the last stderr line, then the last stdout line) the first that starts with the prefix of its exit
// (3 BLOCKED:, 4 SKIPPED:, 0 PARTIAL:), else the first. `evidence` (optional) is evidenceState's answer, looked at only for exit 0. The step's own `exit` map is not read. Pure.
const PREFIX_OF = { 0: /^PARTIAL:/, 3: /^BLOCKED:/, 4: /^SKIPPED:/ };
export function stepOutcome(step, { code, lastLine = "", output = "", evidence = null } = {}) {
  const cands = (Array.isArray(lastLine) ? lastLine : [lastLine]).map((x) => String(x ?? "").trim()).filter(Boolean);
  const want = PREFIX_OF[code];
  const ll = (want && cands.find((x) => want.test(x))) || cands[0] || "";
  return { ...judge(code, ll, String(output || ""), evidence), line: ll || null };
}
function judge(code, ll, output, evidence) {
  const noEvidence = () => ({ outcome: "fail", message: `exit 0 but evidence missing: ${evidence.problems.join("; ")}` });
  if (code === 0 && /^PARTIAL:/.test(ll)) return evidence && evidence.state !== "done" ? noEvidence() : { outcome: "partial", message: ll.replace(/^PARTIAL:\s*/, "") };
  if (code === 0) {
    if (evidence && evidence.state !== "done") return noEvidence();
    return { outcome: "done", message: ll };
  }
  if (code === 3 && /^NEEDS-INPUT/m.test(output)) return { outcome: "needs-input", message: ll };
  if (code === 3) return /^BLOCKED:/.test(ll) ? { outcome: "blocked", message: ll.replace(/^BLOCKED:\s*/, "") } : { outcome: "fail", message: `exit 3 means BLOCKED but the last line is not "BLOCKED: <what> | unblocks: <what would>": ${ll || "(no output)"}` };
  if (code === 4) return /^SKIPPED:/.test(ll) ? { outcome: "skipped", message: ll.replace(/^SKIPPED:\s*/, "") } : { outcome: "fail", message: `exit 4 means SKIPPED but the last line is not "SKIPPED: <reason>": ${ll || "(no output)"}` };
  if (code === 2) return { outcome: "fail", message: `usage error (exit 2): the manifest's args do not fit the script: ${ll}` };
  return { outcome: "fail", message: `exit ${code}: ${ll || "(no output)"}` };
}
// the state a runner shows for an outcome
const STATE_OF = { done: "RUN", partial: "PARTIAL", blocked: "BLOCKED", skipped: "SKIPPED", "needs-input": "WAITING", fail: "FAILED" };
export const outcomeState = (o) => STATE_OF[o?.outcome] ?? "FAILED";
