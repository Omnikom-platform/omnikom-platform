// Usage: node test-pipeline.mjs [--scripts <dir>] [--no-mutants] [--no-scripts] [--mutant <name part>]   (--no-scripts: skip the U: loop that RUNs the real scripts; the CI row uses it)
// Proof of pipeline.json (skill root), the one step list of a full client audit, read by `start.mjs audit-live` and by `omnikom seo run`:
//   V  the validity rules (lib-pipeline.mjs): the real manifest is valid; one broken copy per rule is refused for the named reason
//   O  the run order: every step after the steps it depends on, file order kept where nothing forces a move, a cycle refused
//   E  placeholders and evidence (exists, not empty, written after the step started; a pattern is satisfied by its newest match)
//   S  SAMENESS: `start.mjs audit-live` (the real start.mjs, plan mode) records exactly the manifest's ids, order and dependsOn
//   U  every script step's args are accepted by its script: per step it says whether that was RUN against a fixture pewp (no network:
//      netguard-import.mjs refuses every non-local request) or only CHECKED against the script's usage text (a flag must be in the usage
//      lines; a flag the script reads but its usage text omits is reported as "source only")
// No network, no browser. Mutants (watched-fail, same pattern as test-psi.mjs): break the code each assertion guards in a copy of the scripts
// folder, expect the named assertions red. Exit 0 = every assertion passed and every mutant was caught.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";

const A = process.argv.slice(2);
const opt = (k, d = null) => (A.includes(k) ? A[A.indexOf(k) + 1] : d);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(opt("--scripts", here));
const skillDir = path.resolve(here, "..");
const PIPE = path.join(skillDir, "pipeline.json");
const URL1 = "https://fixture.test/";

// steps that are safe to RUN here: with no key and no network they stop early (BLOCKED, exit 3) or finish (exit 0); what is proven is that
// the script ACCEPTS the manifest's command line (exit 2 = usage = the args do not fit). Everything else is checked against the usage text.
const RUN_STEPS = ["psi", "demand-bing", "search-console", "research-plan", "seeds", "autocomplete-import", "targets-validate", "local-grid-plan", "local-grid-import", "local", "authority-classify", "report-live", "crux", "index-import", "trends-import", "ai-import", "reputation-import", "social-import", "ads-import", "authority-anchors"];

function usageText(file) {
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split("\n");
  const head = lines.slice(0, 60).filter((l) => /^\s*\/\//.test(l));
  const mention = lines.filter((l) => /usage|node [\w-]+\.mjs/i.test(l));
  return { text: [...head, ...mention].join("\n"), src };
}
const flagRe = (f) => new RegExp(`(^|[^\\w-])${f.replace(/[-]/g, "\\-")}($|[^\\w-])`);

// ---------------- U, the part that only reads (no script runs, no network) ----------------
// A script's own minimum for --gap-ms, read from its source: its own "export const MIN_GAP_MS = n", else the MIN_GAP_MS it takes from lib-polite.mjs. null = not found.
const ownMin = (code) => { const m = /export const MIN_GAP_MS\s*=\s*(\d+)/.exec(code); return m ? Number(m[1]) : null; };
function minGapOf(src, file, sdir) {
  const own = ownMin(src); if (own !== null) return own;
  if (!/\bMIN_GAP_MS\b/.test(src) || !/from\s+["']\.\/lib-polite\.mjs["']/.test(src)) return null;
  const lp = importedFile("./lib-polite.mjs", file, sdir);
  return lp ? ownMin(fs.readFileSync(lp, "utf8")) : null;
}
let realRoot = scriptsDir; // a mutant copy of this file sets it to the real tree through uReadRows
// a module path a script imports by a relative path; a mutant copy holds only scripts/, so a path missing there is read from the real tree
function importedFile(spec, file, sdir) {
  for (const base of [file, path.join(realRoot, path.relative(sdir, file))]) { const p = path.resolve(path.dirname(base), spec); if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; }
  return null;
}
// strip // and /* */ comments outside strings, so a word named only in a comment is not a word of the module
function stripComments(code) {
  let out = "", i = 0, q = null;
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (q) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < code.length && code[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = code.indexOf("*/", i + 2); i = e < 0 ? code.length : e + 2; out += " "; continue; }
    out += c; i++;
  }
  return out;
}
// a bare word is known to a module that a script imports by a relative path (one level) when the module has it as a quoted string or as an object key
export function importsKnow(word, file, sdir) {
  const src = fs.readFileSync(file, "utf8");
  const specs = [...stripComments(src).matchAll(/(?:from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)].map((m) => m[1]);
  for (const spec of specs) {
    const p = importedFile(spec, file, sdir); if (!p) continue;
    const code = stripComments(fs.readFileSync(p, "utf8"));
    if (new RegExp(`(["'\`])${word}\\1`).test(code) || new RegExp(`(^|[{,])\\s*${word}\\s*:`, "m").test(code)) return true;
  }
  return false;
}

export async function uReadRows(sdir, manifest, real = null) {
  if (real) realRoot = real;
  const rows = [];
  const add = (name, ok, detail = "", note = "") => rows.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 900), note });
  for (const s of manifest.steps.filter((x) => x.script)) {
    const file = path.join(sdir, path.basename(s.script));
    if (!fs.existsSync(file)) { add(`U: ${s.id}: ${s.script} exists`, false, `${file} missing`); continue; }
    const { text, src } = usageText(file);
    const flags = s.args.filter((a) => /^--[a-z]/.test(a));
    const words = s.args.filter((a) => /^[a-z]+$/.test(a));
    const missing = flags.filter((f2) => !flagRe(f2).test(text));
    const sourceOnly = missing.filter((f2) => src.includes(`"${f2.slice(2)}"`) || src.includes(`"${f2}"`) || src.includes(`'${f2.slice(2)}'`));
    const unknown = missing.filter((f2) => !sourceOnly.includes(f2));
    const lostWords = words.filter((w2) => !src.includes(`"${w2}"`) && !new RegExp(`\\b${w2}\\b`).test(text) && !importsKnow(w2, file, sdir));
    add(`U: ${s.id}: every flag and word of its args is known to ${path.basename(s.script)}`, !unknown.length && !lostWords.length, `not in the usage text or the source: ${[...unknown, ...lostWords].join(" ")}`,
      sourceOnly.length ? `CHECKED against usage text; source only (missing from its usage line): ${sourceOnly.join(" ")}` : "CHECKED against usage text");
    const gi = s.args.indexOf("--gap-ms");
    if (gi >= 0 && /^\d+$/.test(String(s.args[gi + 1]))) {
      const v = Number(s.args[gi + 1]), min = minGapOf(src, file, sdir);
      add(`U: ${s.id}: its --gap-ms ${v} is not below the minimum of ${path.basename(s.script)}${min === null ? "" : ` (${min})`}`, min !== null && v >= min, min === null ? `no MIN_GAP_MS found in ${path.basename(s.script)} or in lib-polite.mjs` : `--gap-ms ${v} is below the script's own minimum of ${min} ms: it exits 2 before any fetch`, "READ from the script's MIN_GAP_MS");
    }
  }
  // the word check reads comment-free code of an imported module: a word only in a comment is NOT known (invented modules, no real script)
  const inv = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-pipeline-inv-"));
  try {
    fs.writeFileSync(path.join(inv, "mod.mjs"), "// the word \"zebra\" and zebra: 1 are only in this comment\n/* \"zebra\" */\nexport const FAM = { quokka: 1, \"okapi\": 2 };\nexport const W = \"tapir\";\n");
    fs.writeFileSync(path.join(inv, "one.mjs"), "import { FAM } from \"./mod.mjs\";\nexport default FAM;\n");
    const one = path.join(inv, "one.mjs");
    add("U: a word found only in a comment of an imported module is NOT known", !importsKnow("zebra", one, inv), "zebra is named only in a comment of mod.mjs and was reported as known");
    add("U: a word that is an object key or a quoted string of an imported module is known", importsKnow("quokka", one, inv) && importsKnow("okapi", one, inv) && importsKnow("tapir", one, inv) && !importsKnow("gnu", one, inv), "an object key, a quoted key and a quoted string of mod.mjs are known; a word it does not hold is not");
  } finally { fs.rmSync(inv, { recursive: true, force: true, maxRetries: 5 }); }
  return rows;
}

// approval parity (case 2 of the PLAN-DOCS order): pipeline.json and start.mjs each list the approve-* stages and what each one signs (its inputs).
// start.mjs does not export its stages (they are built inside a mode function and the file runs as a script), so they are read as text:
// every approvalStage("<name>", "<what>", loc, "<kind>", { inputs: [...] }) call; no options = the default source of its kind (APPROVE_SOURCE).
// Two named lists hold the approval stages that exist on one side only. Each list may only SHRINK: a stage on one side that is in neither list fails naming it,
// and a stage in a list that is on both sides fails ("remove it from <list>").
// MANIFEST_ONLY: the owner rule of 2026-11-21 signs cost in the manifest; start.mjs asks inside research (start.mjs:731).
const MANIFEST_ONLY = ["approve-cost"];
// ITERATE_ONLY: the proposals stages exist for the iterate run only (start.mjs:581-582).
const ITERATE_ONLY = ["approve-proposals-targets", "approve-proposals-plan"];
export function approvalParityRows(sdir, manifest, lists = { MANIFEST_ONLY, ITERATE_ONLY }) {
  const rows = [];
  const add = (name, ok, detail = "", note = "") => rows.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 900), note });
  const src = fs.readFileSync(path.join(sdir, "start.mjs"), "utf8");
  const quoted = (s) => [...String(s).matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  const srcMap = {};
  const sm = src.match(/const APPROVE_SOURCE = \{([^}]*)\}/);
  if (sm) for (const m of sm[1].matchAll(/(\w+):\s*"([^"]*)"/g)) srcMap[m[1]] = m[2];
  const start = new Map();
  for (const m of src.matchAll(/approvalStage\("([\w-]+)",\s*"(?:[^"\\]|\\.)*",\s*loc,\s*"(\w+)"(?:,\s*\{([^}]*)\})?\)/g)) {
    const im = (m[3] || "").match(/inputs:\s*\[([^\]]*)\]/);
    const inputs = im ? quoted(im[1]) : (srcMap[m[2]] ? [srcMap[m[2]]] : null);
    if (!start.has(m[1])) start.set(m[1], []);
    start.get(m[1]).push(inputs);
  }
  add("P: start.mjs approval stages read (a changed call shape must not make this check read nothing)", start.size >= 5 && [...start.values()].flat().every(Boolean), `read ${start.size} stage names from start.mjs: ${[...start.keys()].join(" ")}`, `READ ${start.size} stages: ${[...start.keys()].join(" ")}`);
  const pipe = new Map(manifest.steps.filter((s) => /^approve-/.test(s.id)).map((s) => [s.id, (s.inputs || []).map((i) => String(i).replace(/^\{pewp\}\//, ""))]));
  const names = [...new Set([...start.keys(), ...pipe.keys()])].sort();
  for (const n of names) {
    const inStart = start.has(n), inPipe = pipe.has(n), listName = inPipe ? "MANIFEST_ONLY" : "ITERATE_ONLY", inGap = (lists[listName] || []).includes(n), both = ["MANIFEST_ONLY", "ITERATE_ONLY"].find((l) => (lists[l] || []).includes(n));
    if (inStart && inPipe) {
      if (both) add(`P: ${both} ${n} is still on one side only`, false, `${n} is now in pipeline.json and in start.mjs: remove it from ${both}`);
      const a = JSON.stringify(pipe.get(n));
      add(`P: ${n}: pipeline.json inputs equal start.mjs stage.inputs()`, start.get(n).every((x) => JSON.stringify(x) === a), `${n}: pipeline.json inputs ${a}; start.mjs inputs ${start.get(n).map((x) => JSON.stringify(x)).join(" and ")}`);
    } else add(`P: ${n} is on one side only (${inStart ? "start.mjs" : "pipeline.json"}) and is in ${listName}`, inGap, `${n} is in ${inStart ? "start.mjs" : "pipeline.json"} only and is not in ${listName}`);
  }
  for (const l of ["MANIFEST_ONLY", "ITERATE_ONLY"]) for (const g of lists[l] || []) if (!start.has(g) && !pipe.has(g)) add(`P: ${l} ${g} is still on one side only`, false, `${g} is on neither side: remove it from ${l}`);
  return rows;
}

async function scenarios(sdir, pipeFile = PIPE) {
  const results = [];
  const check = (name, ok, detail = "", note = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 900), note });
  const lib = await import(pathToFileURL(path.join(sdir, "lib-pipeline.mjs")).href + "?" + Math.random());
  const manifest = JSON.parse(fs.readFileSync(pipeFile, "utf8"));
  const clone = () => structuredClone(manifest);
  const val = (m) => lib.validateManifest(m, { skillDir }).problems.map(lib.describe);
  const step = (m, id) => m.steps.find((s) => s.id === id);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-pipeline-"));
  try {
    // ---------------- V: the validity rules ----------------
    const real = val(manifest);
    check("V: the real pipeline.json is valid (the rules below are red only for their own broken copy)", real.length === 0, real.join(" | "));
    { const held = manifest.steps.filter((s) => "hold" in s).map((s) => s.id); check("V: the real manifest holds no step (no 'hold' key): client-copy and client-copy-pdf run; the audit writer holds the copy itself (exit 3 BLOCKED held)", held.length === 0 && !!step(manifest, "client-copy") && !!step(manifest, "client-copy-pdf"), "held: " + held.join(",")); }
    const RULES = [
      ["an unknown top-level key", (m) => { m.extra = 1; }, /unknown key 'extra' at the top level/],
      ["a version other than 1", (m) => { m.version = 2; }, /version must be 1/],
      ["an empty step list", (m) => { m.steps = []; }, /steps must be a non-empty array/],
      ["a duplicate id", (m) => { m.steps.push(structuredClone(m.steps[0])); }, /step id 'doctor' is used twice/],
      ["an unknown step key", (m) => { step(m, "psi").surprise = 1; }, /step psi: unknown key 'surprise'/],
      ["a missing required key", (m) => { delete step(m, "psi").hits; }, /step psi: missing 'hits'/],
      ["needsBrowser outside none, headless, owner, work", (m) => { step(m, "psi").needsBrowser = "both"; }, /needsBrowser must be one of/],
      ["a timeout below 0", (m) => { step(m, "psi").timeoutMinutes = -1; }, /timeoutMinutes is missing or not a number of minutes/],
      ["a key name that is not in capitals", (m) => { step(m, "psi").needsKeys = ["psi_key"]; }, /needsKeys holds 'psi_key'/],
      ["hits that is not none, client or third-party:<name>", (m) => { step(m, "psi").hits = "somewhere"; }, /hits must be client, none or third-party/],
      ["an unknown placeholder in args", (m) => { step(m, "psi").args.push("{nope}"); }, /args uses the placeholder \{nope\}/],
      ["an unknown placeholder in evidence", (m) => { step(m, "psi").evidence.push("{nope}/x.json"); }, /evidence uses the placeholder \{nope\}/],
      ["an unknown placeholder in a brief", (m) => { step(m, "verify-ai").brief += " {nope}"; }, /brief uses the placeholder \{nope\}/],
      ["a dependsOn id that is not a step", (m) => { step(m, "psi").dependsOn.push("ghost"); }, /dependsOn 'ghost' is not a step/],
      ["a step that depends on itself", (m) => { step(m, "psi").dependsOn.push("psi"); }, /dependency cycle: psi -> psi/],
      ["a cycle", (m) => { step(m, "doctor").dependsOn = ["snapshot"]; }, /^dependency cycle: /],
      ["a script that does not exist", (m) => { step(m, "psi").script = "scripts/no-such-step.mjs"; }, /script 'scripts\/no-such-step\.mjs' does not exist/],
      ["script null on a step that is not WAITING", (m) => { step(m, "verify-ai").needsAi = false; }, /a step the runner runs needs a script/],
      ["a WAITING step without a brief", (m) => { delete step(m, "verify-ai").brief; }, /a waiting step needs a brief/],
      ["a WAITING step with args", (m) => { step(m, "verify-ai").args = ["x"]; }, /a WAITING step has no args/],
      ["a script step that needs a person", (m) => { step(m, "psi").needsPerson = true; }, /a waiting step \(owner browser, AI or person\) must have script null, not a script/],
      ["an engines name that lib-engines does not know", (m) => { step(m, "capture-collect").engines = ["nope"]; }, /engines holds 'nope'/],
      ["engines that is not a list of names", (m) => { step(m, "capture-collect").engines = "google"; }, /engines must be a list of strings/],
      ["an exit override that is not a digit 0 to 4", (m) => { step(m, "psi").exit = { 7: "x" }; }, /exit key '7' is not an exit code/],
      ["a partialSettles that is not true or false", (m) => { step(m, "psi").partialSettles = "yes"; }, /partialSettles must be true or false/],
      ["an unknown kind", (m) => { step(m, "psi").kind = "other"; }, /kind must be stable, time-sensitive or derived/],
      ["a step that calls vantage start", (m) => { step(m, "vantage").args = ["start"]; }, /a step must never call vantage start/],
      ["evidence that is neither under an output nor an input", (m) => { step(m, "psi").evidence = ["{pewp}/elsewhere.json"]; }, /evidence '.*elsewhere\.json' is neither inside an output nor an input/],
      ["an input written by a step it does not depend on", (m) => { step(m, "doctor").inputs.push("{pewp}/business.json"); }, /input .*business\.json is written by step intake, which it does not depend on/],
      ["a skipWhen that is a rule the engine does not know", (m) => { step(m, "psi").skipWhen = ["always"]; }, /step psi: skipWhen must be a list of rules/],
      ["a skipWhen that is a bare string, not a list", (m) => { step(m, "psi").skipWhen = "site-none"; }, /step psi: skipWhen must be a list of rules/],
      ["a skipWhen that is an empty list", (m) => { step(m, "psi").skipWhen = []; }, /step psi: skipWhen must be a list of rules/],
      ["a skipWhen that names a rule twice", (m) => { step(m, "psi").skipWhen = ["site-none", "site-none"]; }, /step psi: skipWhen must be a list of rules/],
      ["an unlessSkipped that names an input the step does not have", (m) => { step(m, "report-live").unlessSkipped = { "{pewp}/nothing.json": "snapshot" }; }, /unlessSkipped names '\{pewp\}\/nothing\.json', which is not one of the step's inputs/],
      ["an unlessSkipped that names a step without skipWhen", (m) => { step(m, "report-live").unlessSkipped = { "{pewp}/psi/": "doctor" }; }, /unlessSkipped names step 'doctor', which has no skipWhen/],
      ["a work-browser step that is heavy", (m) => { Object.assign(step(m, "psi"), { needsBrowser: "work", heavy: true, hits: "third-party:x.test" }); }, /drives the work browser never runs through the machine lock/],
      ["a work-browser step with hits none", (m) => { Object.assign(step(m, "psi"), { needsBrowser: "work", heavy: false, hits: "none" }); }, /drives the work browser reaches an outside site: hits must not be none/],
      ["a work-browser step with script null", (m) => { Object.assign(step(m, "psi"), { needsBrowser: "work", heavy: false, hits: "third-party:x.test", script: null }); }, /a step the runner runs needs a script/],
      ["a work-browser step with a timeout of 0", (m) => { Object.assign(step(m, "psi"), { needsBrowser: "work", heavy: false, hits: "third-party:x.test", timeoutMinutes: 0 }); }, /a step a script runs needs a timeout above 0 minutes/],
    ["a needs that is not an object", (m) => { step(m, "psi").needs = "site"; }, /step psi: needs must be an object of state key/],
    ["a needs that is a list", (m) => { step(m, "psi").needs = ["site"]; }, /step psi: needs must be an object of state key/],
    ["a needs with no key", (m) => { step(m, "psi").needs = {}; }, /step psi: needs must be an object of state key -> value or list of values, with at least one key/],
    ["a needs with a key that is no state key", (m) => { step(m, "psi").needs = { weather: "fine" }; }, /step psi: needs names 'weather', which is not a state key \(site, fetch, searchConsole, bingWebmaster, profile, profileGrant\)/],
    ["a needs with a key that each object has", (m) => { step(m, "psi").needs = { constructor: "live" }; }, /step psi: needs names 'constructor', which is not a state key/],
    ["a needs with a value outside the values of its key", (m) => { step(m, "psi").needs = { site: "maybe" }; }, /step psi: needs\.site must be one or more of none, live, ours, other-domain \(got "maybe"\)/],
    ["a needs with a value of another key", (m) => { step(m, "psi").needs = { searchConsole: "live" }; }, /step psi: needs\.searchConsole must be one or more of yes, no \(got "live"\)/],
    ["a needs with a value that is not text", (m) => { step(m, "psi").needs = { site: true }; }, /step psi: needs\.site must be one or more of none, live, ours, other-domain \(got true\)/],
    ["a needs with an empty list", (m) => { step(m, "psi").needs = { site: [] }; }, /step psi: needs\.site must be one or more of none, live, ours, other-domain \(got \[\]\)/],
    ["a needs with one bad value in a list", (m) => { step(m, "psi").needs = { site: ["live", "maybe"] }; }, /step psi: needs\.site must be one or more of none, live, ours, other-domain \(got \["live","maybe"\]\)/],
    ];
    for (const [name, mutate, re] of RULES) {
      const m = clone(); mutate(m);
      let bad; try { bad = val(m); } catch (e) { bad = [`threw: ${e.message}`]; }
      check(`V: ${name} is refused`, bad.some((b) => re.test(b)), `wanted ${re}; got ${bad.join(" | ") || "no problem at all"}`);
    }

    // ---- optionalKeys: the keys a step MAY use (none required; only needsKeys blocks a step)
    const KEYLIKE = /(_KEY|_TOKEN|_SECRET|_JSON|_JSON_B64|_ACCOUNT_FILE|_TOKEN_FILE)$/;
    const noComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    const envReads = (t) => {
      const out = new Set();
      for (const re of [/process\.env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g, /\benv\(\s*["']([A-Z][A-Z0-9_]*)["']\s*\)/g, /ctx\.env\?\.([A-Z][A-Z0-9_]*)/g]) for (const x of noComments(t).matchAll(re)) if (KEYLIKE.test(x[1])) out.add(x[1]);
      return [...out].sort();
    };
    {
      const bad1 = clone(); step(bad1, "psi").optionalKeys = ["bad name"];
      const bad2 = clone(); step(bad2, "psi").optionalKeys = [step(bad2, "psi").needsKeys[0]];
      const ok = clone(); step(ok, "psi").optionalKeys = ["ZQX_OPT_KEY"];
      const typed = (m) => val(m).filter((b) => /optionalKeys/.test(b));
      const p1 = typed(bad1), p2 = typed(bad2), p3 = typed(ok);
      const rules = (m) => lib.validateManifest(m, { skillDir }).problems.filter((p) => /optionalKeys/.test(lib.describe(p))).map((p) => p.rule);
      check("V: optionalKeys with a name that is not a variable name, or a name also in needsKeys, is refused with the rule 'type'; a good list and the real manifest pass",
        rules(bad1).includes("type") && rules(bad2).includes("type") && p3.length === 0 && val(clone()).length === 0, `bad1=${p1.join("|") || "none"} bad2=${p2.join("|") || "none"} ok=${p3.join("|") || "none"}`);
    }
    {
      const want = envReads(fs.readFileSync(path.join(scriptsDir, "lib-google-auth.mjs"), "utf8").replace(/\benv\.([A-Z][A-Z0-9_]*)/g, 'process.env.$1'));
      const got = [...(step(manifest, "search-console").optionalKeys ?? [])].sort();
      check("V: search-console's optionalKeys is exactly the key names lib-google-auth.mjs reads", want.length >= 4 && JSON.stringify(got) === JSON.stringify(want), `wanted ${want.join(",")}; got ${got.join(",")}`);
    }
    {
      const ALLOW = { "report-live.mjs": ["GSC_TOKEN_FILE", "GSC_SERVICE_ACCOUNT_FILE"] };   // a freshness sha of the files, no access
      const lacking = [];
      for (const s of manifest.steps) {
        const file = path.join(skillDir, s.script || "");
        if (!s.script || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
        const named = new Set([...(s.needsKeys ?? []), ...(s.optionalKeys ?? []), ...(ALLOW[path.basename(file)] ?? [])]);
        for (const k of envReads(fs.readFileSync(file, "utf8"))) if (!named.has(k)) lacking.push(`${s.id}:${k}`);
      }
      check("V: every key-like name a step's own script reads from the environment is in that step's needsKeys or optionalKeys", lacking.length === 0, lacking.join(", ") || "all named");
    }
    { const m = clone(); step(m, "psi").partialSettles = true; const ok = val(m); check("V: partialSettles true is accepted", ok.length === 0, ok.join(" | ") || "accepted"); }
    { const m = clone(); step(m, "psi").needs = { site: ["live", "ours"], fetch: "ok" }; step(m, "doctor").needs = { profile: "stated-yes" }; const ok = val(m); check("V: needs is accepted with one value, with a list of values, and beside skipWhen", ok.length === 0, ok.join(" | ") || "accepted"); }
    { const m = clone(); Object.assign(step(m, "psi"), { needsBrowser: "work", heavy: false, hits: "third-party:x.test" }); const ok = val(m); check("V: needsBrowser work is accepted on a step with a script, a timeout, heavy false and hits that is not none, and such a step is not waiting", ok.length === 0 && !lib.isWaiting(step(m, "psi")), ok.join(" | ") || "accepted but waiting"); }

    // ---------------- V (AB-1 stations): the three station rules, each refused on one broken copy of the real manifest, for its own rule id ----------------
    const STATION_RULES = [
      ["a step with no station", "station", (m) => { delete step(m, "psi").station; }, /step psi: has no station/],
      ["a station that is not declared", "station", (m) => { step(m, "psi").station = "nowhere"; }, /step psi: station 'nowhere' is not declared/],
      ["a declared station with no step", "station", (m) => { m.stations.push({ id: "unused", what: "nothing" }); }, /station 'unused' has no step/],
      ["stations that is an empty list", "stations", (m) => { m.stations = []; }, /stations must be a non-empty list/],
      ["two stations with one id", "stations", (m) => { m.stations.push({ id: "site", what: "again" }); }, /station id 'site' is used twice/],
      ["a station object with an extra key", "stations", (m) => { m.stations[0].colour = "red"; }, /stations\[0\] must be an object with exactly id and what/],
      ["a step that depends on a step of a later station", "station-order", (m) => { step(m, "psi").dependsOn.push("forums"); }, /step psi: depends on forums, a step of the later station 'demand'/],
      ["a step 'zq-sign' that runs scripts/sign-by-rule.mjs", "approval-id", (m) => { const c = structuredClone(step(m, "approve-business")); c.id = "zq-sign"; m.steps.push(c); }, /step zq-sign: a step that signs or confirms must have an approve- or confirm- id/],
      ["a step 'zq-sign' that runs scripts/approve.mjs", "approval-id", (m) => { const c = structuredClone(step(m, "approve-business")); c.id = "zq-sign"; c.script = "scripts/approve.mjs"; m.steps.push(c); }, /step zq-sign: a step that signs or confirms must have an approve- or confirm- id/],
      ["a step 'zq-sign' that runs scripts/confirm-profile.mjs", "approval-id", (m) => { const c = structuredClone(step(m, "confirm-profile")); c.id = "zq-sign"; m.steps.push(c); }, /step zq-sign: a step that signs or confirms must have an approve- or confirm- id/],
      ["a manifest with no stations and one step that carries a station", "station", (m) => { delete m.stations; for (const s of m.steps) if (s.id !== "psi") delete s.station; }, /step psi: has a station but the manifest declares no stations/],
    ];
    for (const [name, rule, mutate, re] of STATION_RULES) {
      const m = clone();
      let probs; try { mutate(m); probs = lib.validateManifest(m, { skillDir }).problems; } catch (e) { probs = [{ rule: "threw", step: null, detail: e.message }]; }
      check(`V: ${name} is refused`, probs.some((p) => p.rule === rule && re.test(lib.describe(p))), `wanted rule ${rule} ${re}; got ${probs.map((p) => `[${p.rule}] ${lib.describe(p)}`).join(" | ") || "no problem at all"}`);
    }
    check("V: the real manifest has no [approval-id] problem (every step that signs or confirms is named approve- or confirm-)", !lib.validateManifest(manifest, { skillDir }).problems.some((p) => p.rule === "approval-id") && manifest.steps.filter((s) => /(^|\/)(sign-by-rule|approve|confirm-profile)\.mjs$/.test(s.script || "")).length >= 5, "");
    { const nop = clone(); delete nop.stations; for (const s of nop.steps) delete s.station; const ok = val(nop);
      check("V: a manifest that declares no stations and has no step with a station stays valid (the fixture manifests of other tests)", ok.length === 0, ok.join(" | ")); }
    check("V: the real manifest declares its stations (9, and every one of its steps names one of them)", Array.isArray(manifest.stations) && manifest.stations.length === 9 && manifest.steps.every((s) => manifest.stations.some((x) => x.id === s.station)), JSON.stringify(manifest.stations?.map((x) => x.id)));

    // ---------------- O: the run order ----------------
    const ordered = lib.runOrder(manifest.steps).ids;
    const pos = new Map(ordered.map((id, i) => [id, i]));
    const late = manifest.steps.filter((s) => s.dependsOn.some((d) => pos.get(d) > pos.get(s.id)));
    check("O: every step comes after every step it depends on, and no step is lost or added", late.length === 0 && ordered.length === manifest.steps.length && new Set(ordered).size === ordered.length && manifest.steps.every((s) => pos.has(s.id)), `${late.map((s) => s.id).join(", ")} ${ordered.length}/${manifest.steps.length}`);
    const ref = []; { const left = [...manifest.steps]; while (left.length) { const i = left.findIndex((s) => s.dependsOn.every((d) => ref.includes(d))); ref.push(left.splice(i, 1)[0].id); } }
    check("O: the order is the documented rule: the first step in file order whose dependencies are all placed goes next", ordered.join() === ref.join(), `${ordered.join(" ")} vs ${ref.join(" ")}`);
    const back = [...manifest.steps].reverse(), backIds = lib.runOrder(back).ids, backPos = new Map(backIds.map((id, i) => [id, i]));
    check("O: a manifest listed backwards (every step before the steps it depends on) is still ordered after its dependencies, with no step lost", back.every((x) => x.dependsOn.every((d) => backPos.get(d) < backPos.get(x.id))) && backIds.length === back.length && new Set(backIds).size === back.length, backIds.slice(0, 6).join(" "));
    const cyc = clone(); step(cyc, "doctor").dependsOn = ["snapshot"];
    const thrown = lib.runOrder(cyc.steps).problems[0]?.detail || "";
    check("O: a cycle cannot be ordered (the error names the steps)", /^cycle among: .*doctor/.test(thrown), thrown);

    // ---------------- E: placeholders and evidence ----------------
    const vars = { url: URL1, client: null, host: "fixture.test", skill: "/s", data: "/s", runDir: "/s/site-checks/fixture.test", pewp: "/s/site-checks/fixture.test/.pewp", work: "/s/site-checks/fixture.test/work" };
    // R1 (AI-CITATIONS A2): the evidence of ai-lock and ai-ask is the CURRENT sitting's own files; an old sitting's files never stand in for a new sitting that has none yet
    { const mk = (rel, body) => { const f = path.join(tmp, "r1", ...rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
      const pw = (n) => path.join(tmp, "r1", n, ".pewp").replace(/\\/g, "/"), ev = (id, n) => lib.evidenceState(step(manifest, id), { ...vars, pewp: pw(n) });
      const base = (n) => [n, ".pewp", "captures", "ai-oneshot"];
      mk([...base("two"), "2026-12-09", "asked.json"], "{}"); mk([...base("two"), "2026-12-09", "prompt-lock.json"], "{}"); fs.mkdirSync(path.join(tmp, "r1", ...base("two"), "2026-12-10"), { recursive: true });
      mk([...base("flat"), "asked.json"], "{}"); mk([...base("flat"), "prompt-lock.json"], "{}");
      mk([...base("both"), "2026-12-10", "asked.json"], "{}"); mk([...base("both"), "2026-12-10", "prompt-lock.json"], "{}"); mk([...base("both"), "asked.json"], "{}");
      const a2 = ev("ai-ask", "two"), l2 = ev("ai-lock", "two"), af = ev("ai-ask", "flat"), lf = ev("ai-lock", "flat"), ab = ev("ai-ask", "both"), lb = ev("ai-lock", "both");
      check("R1: an old sitting on file and the current sitting's folder empty: ai-ask and ai-lock evidence is missing (FAILED), not done", a2.state === "missing" && l2.state === "missing", JSON.stringify({ a: a2.state, l: l2.state, f: a2.files.map((f) => f.path) }));
      check("R1: with only the flat files (no dated folder) the evidence resolves to the flat paths and is done; with a dated sitting present it is that sitting's files, never the flat ones", af.state === "done" && lf.state === "done" && ab.state === "done" && ab.files.every((f) => /\/2026-12-10\//.test(f.path)) && lb.files.every((f) => /\/2026-12-10\//.test(f.path)), JSON.stringify({ af: af.state, lf: lf.state, ab: ab.files.map((f) => f.path) })); }
    // R2: importing ai-oneshot.mjs runs no command line (it is a script and a reader, main-guarded)
    { const imp = path.join(tmp, "r2-import.mjs"); fs.writeFileSync(imp, "await import(" + JSON.stringify(pathToFileURL(path.join(here, "ai-oneshot.mjs")).href) + ");\nconsole.log('IMPORTED');\n");
      const r2 = spawnSync(process.execPath, [imp], { encoding: "utf8", windowsHide: true, timeout: 60000 });
      check("R2: importing ai-oneshot.mjs runs nothing: no usage error, exit 0", r2.status === 0 && /IMPORTED/.test(r2.stdout || "") && !/usage:/.test((r2.stdout || "") + (r2.stderr || "")), `exit ${r2.status} ${String((r2.stderr || "") + (r2.stdout || "")).slice(0, 200)}`); }
    check("E: substitute fills every placeholder (one text or a list)", lib.substitute("{pewp}/a/{host}/{work}", vars) === "/s/site-checks/fixture.test/.pewp/a/fixture.test//s/site-checks/fixture.test/work" && lib.substitute(["{host}", "{url}"], vars).join() === "fixture.test," + URL1, lib.substitute("{pewp}/a/{host}/{work}", vars));
    let e1 = null; try { lib.substitute("{nope}", vars); } catch (e) { e1 = e; }
    let e2 = null; try { lib.substitute("x/{client}", vars); } catch (e) { e2 = e; }
    check("E: an unknown placeholder, and one with no value (the client), are typed errors (PlaceholderError: .placeholder, .reason) that say so, never an empty string", e1 instanceof lib.PlaceholderError && e1.reason === "unknown" && e1.placeholder === "nope" && /unknown placeholder \{nope\}/.test(e1.message) && e2 instanceof lib.PlaceholderError && e2.reason === "missing" && /\{client\}.*--client <slug>/.test(e2.message), `${e1?.message} | ${e2?.message}`);
    const ev = path.join(tmp, "ev"); fs.mkdirSync(path.join(ev, "snap", "a"), { recursive: true }); fs.mkdirSync(path.join(ev, "snap", "b"), { recursive: true });
    const f = (p, body, ageMs = 0) => { const full = path.join(ev, p); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, body); const t = new Date(Date.now() - ageMs); fs.utimesSync(full, t, t); return full; };
    const since = Date.now() - 60_000;
    f("ok.json", "{}"); f("empty.json", ""); f("old.json", "{}", 3_600_000);
    const st = (evidence, inputs = []) => ({ evidence, inputs, outputs: evidence.filter((e) => !inputs.includes(e)) }); // a path the step writes (an output) must be new; one it only reads (an input) need only exist
    const es = (p, opts = {}, inputs = []) => lib.evidenceState(st([p], inputs), {}, { since, ...opts });
    const c1 = es(path.join(ev, "ok.json"));
    const c2 = es(path.join(ev, "nope.json"));
    const c3 = es(path.join(ev, "empty.json"));
    const c4 = es(path.join(ev, "old.json"));
    const c5 = es(path.join(ev, "old.json"), {}, [path.join(ev, "old.json")]);
    check("E: evidence that exists, is not empty and is newer than the step's start is done", c1.state === "done" && !c1.problems.length, JSON.stringify(c1));
    check("E: evidence that is missing is missing (the problem says 'no non-empty file')", c2.state === "missing" && /nope\.json \(no non-empty file\)$/.test(c2.problems[0]), JSON.stringify(c2));
    check("E: evidence that is empty is missing (the problem says '1 empty file' and names it)", c3.state === "missing" && /empty\.json \(1 empty file: .*empty\.json\)$/.test(c3.problems[0]), JSON.stringify(c3));
    check("E: evidence older than the step's start is stale (the problem says 'only files older than the step started')", c4.state === "stale" && /old\.json \(only files older than the step started\)$/.test(c4.problems[0]), JSON.stringify(c4));
    check("E: a path the step only reads (also an input) needs to exist and be non-empty, not to be new", c5.state === "done", JSON.stringify(c5));
    f("snap/a/_site.json", "{}", 3_600_000); f("snap/b/_site.json", "{}");
    const c6 = es(path.join(ev, "snap", "*", "_site.json"));
    f("snap/b/_site.json", "{}", 3_600_000);
    const c7 = es(path.join(ev, "snap", "*", "_site.json"));
    f("snap/b/_site.json", "", 0);
    const c8 = es(path.join(ev, "snap", "*", "_site.json"));
    check("E: a pattern with several matches (dated snapshot folders) is satisfied by its newest match, an older one beside it does not fail it", c6.state === "done" && c7.state === "stale" && /older than the step/.test(c7.problems[0]), JSON.stringify([c6, c7]));
    check("E: a pattern's match that is empty still counts as empty", c8.state === "missing" && c8.problems.some((p) => /\(1 empty file: .*_site\.json\)$/.test(p)), JSON.stringify(c8));
    // ---------------- INDEX-LANE-HALF: capture-collect is dated and judged by serp/ alone (an index-off run writes no captures/index/) ----------------
    {
      const stp = step(manifest, "capture-collect"), vi = { ...vars, pewp: path.join(ev, "ilh1-pewp") };
      f("ilh1-pewp/captures/serp/a.json", "{}", 0);
      const ei = lib.evidenceState(stp, vi, { since: Date.now() - 60_000 });
      const oi = lib.stepOutcome(stp, { code: 0, lastLine: "collect: serp read", evidence: ei });
      check("E: capture-collect with captures/serp/ written and no captures/index/ is DONE, not FAILED evidence missing", ei.state === "done" && oi.outcome === "done", JSON.stringify([ei, oi]));
    }
    // the same through an injected file system: no real files (the CLI tests with fakes)
    const NOW = Date.now(), files = { "/r/a.json": { size: 5, mtimeMs: NOW }, "/r/old.json": { size: 5, mtimeMs: NOW - 9e6 }, "/r/zero.json": { size: 0, mtimeMs: NOW } };
    const fake = { existsSync: (p) => p in files, statSync: (p) => ({ ...files[p], isDirectory: () => false }), readdirSync: () => [] };
    const fe = (p) => lib.evidenceState(st([p]), {}, { since: NOW - 1000, io: fake }).state;
    check("E: evidenceState reads the files through an injected io (done / stale / missing / empty = missing)", fe("/r/a.json") === "done" && fe("/r/old.json") === "stale" && fe("/r/none.json") === "missing" && fe("/r/zero.json") === "missing", [fe("/r/a.json"), fe("/r/old.json"), fe("/r/none.json"), fe("/r/zero.json")].join());
    // ---------------- REVIEWS-DIRECTORIES-HALF: collect-reviews is dated and judged by reputation/ alone (a not-local run writes no citations.json) ----------------
    {
      const stp = step(manifest, "collect-reviews"), vv = (n) => ({ ...vars, pewp: path.join(ev, n + "-pewp") });
      const v1 = vv("rdh1"), v2 = vv("rdh2"), v3 = vv("rdh3"), rp = (n, a) => f(n + "-pewp/captures/reputation/r.json", "{}", a);
      rp("rdh1", 0);
      const ev1 = lib.evidenceState(stp, v1, { since: Date.now() - 60_000 });
      const o1 = lib.stepOutcome(stp, { code: 0, lastLine: "collect reviews: 1 read, 0 blocked", evidence: ev1 });
      check("reviews: a not-local run with reputation/ written and no citations.json is DONE, not FAILED evidence missing", ev1.state === "done" && o1.outcome === "done", JSON.stringify([ev1, o1]));
      const r2 = rp("rdh2", 7_200_000); f("rdh2-pewp/captures/local/citations.json", "{}", 0);
      const a2 = lib.adoptStep(stp, { vars: v2, now: Date.now() });
      check("reviews: a local run dates collect-reviews by reputation/ (the citations.json mtime does not date it)", a2.ok === true && a2.at === new Date(fs.statSync(r2).mtimeMs).toISOString(), JSON.stringify(a2));
      rp("rdh3", 3_600_000);
      const a3 = lib.adoptStep(stp, { vars: v3, now: Date.now() });
      check("reviews: a not-local collect-reviews with reputation/ written and no citations.json is adoptable", a3.ok === true && a3.outcome === "adopted", JSON.stringify(a3));
    }
    // ---------------- D2: adoptStep(step, { vars, now, io }) (a run takes over a step's valid existing outputs instead of running it again) ----------------
    {
      const H = 3_600_000, T = Date.now();
      const F = { "/r/in.json": { size: 5, mtimeMs: T - 3 * H }, "/r/newin.json": { size: 5, mtimeMs: T - 600_000 }, "/r/same.json": { size: 5, mtimeMs: T - H }, "/r/out.json": { size: 9, mtimeMs: T - H }, "/r/out2.json": { size: 9, mtimeMs: T - 5 * H }, "/r/zero.json": { size: 0, mtimeMs: T - H } };
      const aio = { existsSync: (p) => p in F, statSync: (p) => ({ ...F[p], isDirectory: () => false }), readdirSync: () => [] };
      const mk = (over) => { const s = { id: "x", module: "m", what: "w", script: "scripts/x.mjs", args: [], inputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 1, evidence: ["/r/out.json"], ...over }; return { ...s, outputs: over && "outputs" in over ? over.outputs : s.evidence.filter((e) => !s.inputs.includes(e)) }; }; // the evidence the step writes is its output; a path it only reads is not
      const ad = (step, vars = {}) => { try { return lib.adoptStep(step, { vars, now: T, io: aio }); } catch (e) { return { ok: null, threw: e.message }; } };
      const a1 = ad(mk({ inputs: ["/r/in.json"] }));
      check("D2: a step whose evidence exists, is not empty and is newer than every input is adopted: ok, outcome 'adopted', exit 0", a1.ok === true && a1.outcome === "adopted" && a1.exit === 0 && a1.id === "x", JSON.stringify(a1));
      check("D2: the adopted step's date is the EVIDENCE's own mtime, not now (at = evidence mtime, adoptedAt = now)", a1.at === new Date(T - H).toISOString() && a1.adoptedAt === new Date(T).toISOString() && a1.at !== a1.adoptedAt, JSON.stringify([a1.at, a1.adoptedAt]));
      const a2 = ad(mk({ inputs: ["/r/in.json", "/r/newin.json"] }));
      check("D2: an input newer than the evidence refuses the adoption and NAMES the input (rule input-newer, with both dates)", a2.ok === false && a2.rule === "input-newer" && /\/r\/newin\.json/.test(a2.reason) && a2.input === "/r/newin.json" && !!a2.inputMtime && !!a2.evidenceMtime, JSON.stringify(a2));
      const a3 = ad(mk({ evidence: ["/r/zero.json"] })), a4 = ad(mk({ evidence: ["/r/none.json"] }));
      check("D2: empty evidence refuses (rule evidence, says empty and names the file); missing evidence refuses too", a3.ok === false && a3.rule === "evidence" && /empty/.test(a3.reason) && /zero\.json/.test(a3.reason) && a4.ok === false && a4.rule === "evidence" && /no non-empty file/.test(a4.reason), JSON.stringify([a3, a4]));
      const a5 = ad(mk({ evidence: [] }));
      check("D2: a step that names no evidence cannot be adopted (nothing to look at): rule no-evidence", a5.ok === false && a5.rule === "no-evidence", JSON.stringify(a5));
      const a6 = ad(mk({ evidence: ["/r/out.json", "/r/out2.json"], inputs: ["/r/in.json"] })), a7 = ad(mk({ evidence: ["/r/out.json", "/r/out2.json"], inputs: ["/r/out2.json"].slice(1) }));
      const a7b = ad(mk({ evidence: ["/r/out.json", "/r/out2.json"], inputs: ["/r/none.json"] }));
      check("D2: with several evidence files the input must be older than the OLDEST (in.json is 3 h old, out2.json 5 h: refused), and the date of an adopted step is the NEWEST evidence", a6.ok === false && a6.rule === "input-newer" && a7b.ok === true && a7b.at === new Date(T - H).toISOString(), JSON.stringify([a6, a7b]));
      const a8 = ad(mk({ inputs: ["/r/out.json"] })), a9 = ad(mk({ inputs: ["/r/same.json"] }));
      check("D2: a path that is both an input and the evidence is not compared with itself; an input exactly as old as the evidence is not newer, so it is adopted", a8.ok === true && a9.ok === true, JSON.stringify([a8, a9]));
      const a10 = ad(mk({ script: null, needsBrowser: "owner", brief: "Capture it.", inputs: ["/r/in.json"] }));
      check("D2: a waiting step (script null: an owner capture, an approval) is adopted the same way when its evidence exists", a10.ok === true && a10.outcome === "adopted", JSON.stringify(a10));
      const a11 = ad(mk({ inputs: ["/r/none.json", "/r/in.json"] }));
      check("D2: an input that does not exist cannot be newer: it is listed under missingInputs, not a refusal", a11.ok === true && JSON.stringify(a11.missingInputs) === JSON.stringify(["/r/none.json"]), JSON.stringify(a11));
      const a12 = ad(mk({ evidence: ["{client}/x.json"] }), { client: null });
      check("D2: a placeholder with no value (a path needing --client) is a refusal with the reason, never a throw", a12.ok === false && a12.rule === "placeholder" && !a12.threw, JSON.stringify(a12));
      // INDEX-LANE-HALF: the other six capture folders are written, captures/index/ is not (index part off): the run is not adopted
      const stI = step(manifest, "capture-collect"), vI = { pewp: path.join(ev, "ilh2-pewp") };
      for (const d of ["serp", "autocomplete", "trends", "social", "reputation", "ads"]) f("ilh2-pewp/captures/" + d + "/a.json", "{}", 0);
      const aI = lib.adoptStep(stI, { vars: vI, now: Date.now() });
      check("D2: an index-off capture-collect (serp written, no captures/index/) is NOT adopted on resume: it runs again, rule output-missing", aI.ok === false && aI.rule === "output-missing" && /captures\/index/.test(String(aI.reason)), JSON.stringify(aI));
    }

    // ---------------- D3: what a resume takes over (SKILL-ADOPT-1): maxAgeDays, an approval by its bytes, a BLOCKED record ----------------
    {
      const H = 3_600_000, D = 86_400_000, T = Date.now();
      const C = { "/r/out.json": [T - H, '{"ok":1}'], "/r/old.json": [T - 2 * D - H, '{"ok":1}'], "/r/apr.json": [T - 2 * H, '{"q":1}'], "/r/same.json": [T - H, '{"q":1}'], "/r/diff.json": [T - H, '{"q":2}'], "/r/rec.json": [T - H, '{"step":"x","status":"blocked","blocked":"set K"}'] };
      const rio = { existsSync: (p) => p in C, statSync: (p) => ({ size: C[p][1].length, mtimeMs: C[p][0], isDirectory: () => false }), readdirSync: () => [], readFileSync: (p) => Buffer.from(C[p][1]) };
      const mk = (over) => ({ id: "x", module: "m", what: "w", script: "scripts/x.mjs", args: [], inputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 1, kind: "time-sensitive", maxAgeDays: null, evidence: ["/r/out.json"], outputs: ["/r/out.json"], ...over });
      const ar = (over) => { try { return lib.adoptStep(mk(over), { vars: {}, now: T, io: rio }); } catch (e) { return { ok: null, threw: e.message }; } };
      const old = { evidence: ["/r/old.json"], outputs: ["/r/old.json"] }, apr = { script: null, needsPerson: true, brief: "Approve it.", evidence: ["/r/apr.json"], outputs: ["/r/apr.json"] };
      const d1 = ar({ ...old, maxAgeDays: 1 }), d2 = ar({ ...old, maxAgeDays: null }), d2b = ar({ ...old, maxAgeDays: 3 }), d3 = ar({ maxAgeDays: 0 });
      check("D3: evidence older than maxAgeDays is not adopted: rule over-age, 'over age: 2.0 days, limit 1'", d1.ok === false && d1.rule === "over-age" && d1.reason === "over age: 2.0 days, limit 1", JSON.stringify(d1));
      check("D3: maxAgeDays null (no limit), or a limit above the age (3 days), adopts the same evidence", d2.ok === true && d2b.ok === true, JSON.stringify([d2, d2b]));
      check("D3: maxAgeDays 0 adopts nothing written before now (verify checks its own run): 'over age: 0.0 days, limit 0'", d3.ok === false && d3.rule === "over-age" && d3.reason === "over age: 0.0 days, limit 0", JSON.stringify(d3));
      const d4 = ar({ ...apr, inputs: ["/r/same.json"] }), d5 = ar({ ...apr, inputs: ["/r/diff.json"] }), d6 = ar({ ...apr, needsPerson: false, needsBrowser: "owner", inputs: ["/r/same.json"] }), d7 = ar({ evidence: ["/r/rec.json"], outputs: ["/r/rec.json"] });
      check("D3: a person approval whose input was saved again, newer but with the approved copy's bytes, is adopted", d4.ok === true, JSON.stringify(d4));
      check("D3: a person approval whose newer input has other bytes is refused, rule input-newer", d5.ok === false && d5.rule === "input-newer", JSON.stringify(d5));
      check("D3: only an approval compares bytes: an owner capture with the same newer input is refused, rule input-newer", d6.ok === false && d6.rule === "input-newer", JSON.stringify(d6));
      check("D3: evidence that is only a BLOCKED record is not a result: rule blocked-record, with its own unblock text", d7.ok === false && d7.rule === "blocked-record" && d7.reason.includes("set K"), JSON.stringify(d7));
      const nc = typeof lib.notCurrent === "function" ? lib.notCurrent : () => "no notCurrent", f = (p) => ({ path: p, mtimeMs: C[p][0], glob: "/r/*.json", out: true });
      const n1 = nc(mk({}), [f("/r/rec.json"), f("/r/out.json")], { now: T, io: rio }), n2 = nc(mk({}), [f("/r/rec.json")], { now: T, io: rio });
      check("D3: notCurrent: a pattern with one BLOCKED record and one real file is a result (null); records only is rule blocked-record", n1 === null && n2?.rule === "blocked-record", JSON.stringify([n1, n2]));
    }

    // ---------------- D4: an evidence file dated by its own field (datedBy): the older of its mtime and the field counts [adopt-dated] ----------------
    {
      const NOW = Date.parse("2026-12-07T12:00:00.000Z"), NS = "2026-12-07T12:00:00.000Z", OLD = "2026-10-28T12:00:00.000Z", D11 = "2026-11-25T12:00:00.000Z";
      const world4 = (mt, body) => ({ existsSync: (p) => p === "/r/ask.json", statSync: () => ({ size: body.length, mtimeMs: Date.parse(mt), isDirectory: () => false }), readdirSync: () => [], readFileSync: () => Buffer.from(body) });
      const st4 = (over) => ({ id: "ai", module: "m", what: "w", script: "scripts/x.mjs", args: [], inputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 1, kind: "time-sensitive", maxAgeDays: 30, evidence: ["/r/ask.json"], outputs: ["/r/ask.json"], datedBy: "askedAt", ...over });
      const r4 = (mt, asked, over = {}) => { const body = asked === undefined ? '{"x":1}' : JSON.stringify({ askedAt: asked }); try { return lib.adoptStep(st4(over), { vars: {}, now: NOW, io: world4(mt, body) }); } catch (e) { return { ok: null, threw: e.message }; } };
      const a = r4(NS, OLD), b = r4(OLD, NS), c1 = r4(NS, undefined), c2 = r4(NS, "2026-11-25T12:00:00"), d1 = r4(NS, "2026-12-07T12:00:02.001Z"), d2 = r4(NS, "2026-12-07T12:00:02.000Z"), e = r4(NS, D11), f = r4(NS, D11, { datedBy: undefined });
      check("D4a: a file written now that says it was asked 40 days ago is over age on the older date: rule over-age, 'over age: 40.0 days, limit 30'", a.ok === false && a.rule === "over-age" && a.reason === "over age: 40.0 days, limit 30", JSON.stringify(a));
      check("D4b: a date in the file later than the file's own mtime is refused: rule dated-after-file", b.ok === false && b.rule === "dated-after-file", JSON.stringify(b));
      check("D4c: a datedBy field that is missing, or has no zone, is refused: rule undated", c1.ok === false && c1.rule === "undated" && c2.ok === false && c2.rule === "undated", JSON.stringify([c1, c2]));
      check("D4d: a date more than 2 s after now is refused (dated-future); exactly 2 s is not", d1.ok === false && d1.rule === "dated-future" && d2.ok === true, JSON.stringify([d1, d2]));
      check("D4e: an adopted step's date is the older date: at = 2026-11-25T12:00:00.000Z, not the mtime", e.ok === true && e.at === D11, JSON.stringify(e));
      check("D4f: a step with no datedBy is dated by the mtime, unchanged", f.ok === true && f.at === NS, JSON.stringify(f));
      const m = clone(), g1 = JSON.stringify(lib.validateManifest(m, { skillDir }).problems), m2 = clone(); step(m2, "ai-ask").datedBy = 5;
      const g2 = lib.validateManifest(m2, { skillDir }).problems;
      check("D4g: datedBy 'askedAt' is a known key on ai-ask, datedBy 5 is refused with rule type", step(m, "ai-ask").datedBy === "askedAt" && !/datedBy/.test(g1) && g2.some((p) => p.rule === "type" && /datedBy/.test(lib.describe(p))), g1 + " | " + JSON.stringify(g2));
    }

    // ---------------- AP: an approval step watches the file its approval covers (SKILL-APPROVE-1 A1): the real manifest's approve-competitors ----------------
    {
      const H = 3_600_000, T = Date.now(), s = { ...step(manifest, "approve-competitors"), script: null, args: [], needsPerson: true }, sOld = { ...s, inputs: ["{pewp}/research/competitors.json"] };
      const AC = `${vars.pewp}/approved/competitors.json`, PR = `${vars.pewp}/research/competitors-proposed.json`, CJ = `${vars.pewp}/research/competitors.json`;
      const L2 = '{"rows":[{"name":"Sample Rival One"},{"name":"Sample Rival Two"}]}', L3 = '{"rows":[{"name":"Sample Rival One"},{"name":"Sample Rival Two"},{"name":"Sample Rival Three"}]}';
      const world = (prAt, prBody) => { const C = { [AC]: [T - 2 * H, L2], [CJ]: [T - H, '{"sites":[{"domain":"rival-one.example"}]}'], [PR]: [prAt, prBody] }; return { existsSync: (p) => p in C, statSync: (p) => ({ size: C[p][1].length, mtimeMs: C[p][0], isDirectory: () => false }), readdirSync: () => [], readFileSync: (p) => Buffer.from(C[p][1]) }; };
      const w1 = world(T - 3 * H, L2), w2 = world(T - H / 2, L2), wb = world(T - H / 2, L3);
      const ad = (st, io) => { try { return lib.adoptStep(st, { vars, now: T, io }); } catch (e) { return { ok: null, threw: e.message }; } };
      const next = (st, io) => { try { const ev = lib.evidenceState(st, vars, { since: 0, allFresh: true, io }); return ev.state === "done" && !lib.inputNewer(st, vars, ev.files, { io }) && !lib.notCurrent(st, ev.files, { now: T, io }); } catch (e) { return `threw: ${e.message}`; } };   // seo run's doneBefore for an adopted waiting step (R5)
      const a1 = ad(s, w1), a2 = ad(s, w2), b = ad(s, wb), c = ad(sOld, w1);
      check("AP: approve-competitors stays adopted when research/competitors.json is rewritten after the approval, while the approved copy has the proposed list's bytes (the list older than the approval, or saved again with the same bytes), on the first run and on the next", a1.ok === true && a2.ok === true && next(s, w1) === true && next(s, w2) === true, JSON.stringify([a1, a2, next(s, w1), next(s, w2)]));
      check("AP: a proposed list changed by one row after the approval makes approve-competitors not current, and says why: rule input-newer, naming research/competitors-proposed.json", b.ok === false && b.rule === "input-newer" && b.input === PR && b.reason.includes("research/competitors-proposed.json") && next(s, wb) === false, JSON.stringify([b, next(s, wb)]));
      check("AP: control: the same world with the step's input before this change (research/competitors.json) refuses the adoption, naming research/competitors.json (the fault A1 removes)", c.ok === false && c.rule === "input-newer" && c.input === CJ, JSON.stringify(c));
    }

    // ---------------- N: needsMet, whether a run may start a step ----------------
    const nm = (s, st) => { try { return JSON.stringify(lib.needsMet(s, st)); } catch (e) { return "threw: " + e.message; } };
    const MET = '{"met":true}', no = (reason) => JSON.stringify({ met: false, reason });
    {
      const S1 = { needs: { site: ["live", "ours"], searchConsole: "yes" } }, OLD = "the client has no site (site: none)";
      const KEYS = { site: ["none", "live", "ours", "other-domain"], fetch: ["ok", "shell", "blocked", "not-tried"], searchConsole: ["yes", "no"], bingWebmaster: ["yes", "no"], profile: ["stated-yes", "stated-no", "unknown"], profileGrant: ["yes", "no"] };
      check("N: the state keys and their values are the six of the design", JSON.stringify(lib.STATE_KEYS) === JSON.stringify(KEYS), JSON.stringify(lib.STATE_KEYS));
      const a = [{}, { site: "none" }, { site: "live" }, null, undefined, "x", []].map((st) => nm(step(manifest, "doctor"), st));
      check("N: a step with no needs and no skipWhen may start in each state", a.every((r) => r === MET), a.join(" "));
      const b = [nm(S1, { site: "live", searchConsole: "yes" }), nm(S1, { site: "ours", searchConsole: "yes", fetch: "blocked" })];
      check("N: a need is met by its one value and by a value of its list", b.every((r) => r === MET), b.join(" "));
      const c = [nm(S1, { site: "none", searchConsole: "yes" }), nm(S1, { site: "live", searchConsole: "no" }), nm(S1, { site: "none", searchConsole: "no" })];
      check("N: a need that the state does not meet gives the reason: the key, the wanted values and the value of the state", c[0] === no('needs site: live or ours; the state says "none"') && c[1] === no('needs searchConsole: yes; the state says "no"') && c[2] === no('needs site: live or ours; the state says "none"'), c.join(" "));
      const d = [{}, { site: "live" }, null, undefined, "x", []].map((st) => nm({ needs: { searchConsole: "yes" } }, st)), dp = nm({ needs: { constructor: "x" } }, {});
      check("N: a key that the state does not hold is not met", d.every((r) => r === no("needs searchConsole: yes; the state does not say")) && dp === no("needs constructor: x; the state does not say"), [...d, dp].join(" "));
      const skipped = manifest.steps.filter((x) => Array.isArray(x.skipWhen) && x.skipWhen.includes("site-none"));
      const e = skipped.flatMap((s) => [nm(s, { site: "none" }) === no(OLD), ...[{ site: "live" }, { site: "other-domain" }, {}, null].map((st) => nm(s, st) === MET)]);
      check("N: skipWhen site-none keeps its old meaning: not met for site none, met for each other state and for no state", skipped.length > 0 && e.every(Boolean), skipped.map((s) => s.id + " " + nm(s, { site: "none" })).join(" "));
      const B = { skipWhen: ["site-none"], needs: { searchConsole: "yes" } };
      const f = [nm(B, { site: "none", searchConsole: "yes" }), nm(B, { site: "none" }), nm(B, { site: "live", searchConsole: "yes" }), nm(B, { site: "live" })];
      check("N: a step with both keys: skipWhen is asked first, then the needs", f[0] === no(OLD) && f[1] === no(OLD) && f[2] === MET && f[3] === no("needs searchConsole: yes; the state does not say"), f.join(" "));
      const g = ["site", null, []].map((needs) => nm({ needs }, { site: "none" }));
      const deep = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deep); Object.freeze(o); } return o; };
      g.push(nm(deep(structuredClone(S1)), Object.freeze({ site: "live", searchConsole: "yes" })));
      check("N: needsMet does not check the step again, and it changes nothing", g.every((r) => r === MET), g.join(" "));
      // the position rules: not-local and profile-none, read from state.position (the one rule module decides)
      const home = { id: "p1", kind: "branch", city: "Fakeville", state: "CA", address: "1 Test Way", profile: "https://maps.test/p1" };
      const POS = (over) => ({ position: { site: "https://n-test.test/", reach: "local", places: [home], ...over } });
      const NL = { skipWhen: ["not-local"] }, NP = { skipWhen: ["profile-none"] }, BOTH = { skipWhen: ["site-none", "not-local"] };
      const away = { ...home, kind: "served", address: null };   // MAPS-PLACE: a branch makes a business local, so a not-local position holds a served city only
      const NL_WHY = "the business is not local (position.reach is not local and it has no branch)", NP_WHY = "the business has no Google business profile (no place has one)";
      check("N: skipWhen not-local is not met when position.reach is not local, and met when it is local, unknown or no position is given", nm(NL, POS({ reach: "country", places: [away] })) === no(NL_WHY) && nm(NL, POS({})) === MET && nm(NL, POS({ reach: undefined })) === MET && nm(NL, { site: "live" }) === MET && nm(NL, {}) === MET, [nm(NL, POS({ reach: "country", places: [away] })), nm(NL, POS({})), nm(NL, {})].join(" "));
      check("N: skipWhen profile-none is not met when no place has a profile, and met when one has, when it is unknown, or no position is given", nm(NP, POS({ places: [{ ...home, profile: "none" }] })) === no(NP_WHY) && nm(NP, POS({})) === MET && nm(NP, POS({ places: [{ ...home, profile: "unknown" }] })) === MET && nm(NP, {}) === MET, [nm(NP, POS({ places: [{ ...home, profile: "none" }] })), nm(NP, POS({})), nm(NP, {})].join(" "));
      check("N: a list of rules is asked in its order: any one that fires makes the step not met, site-none keeps its old reason", nm(BOTH, { ...POS({ site: "none", reach: "country", places: [away] }) }) === no(OLD) && nm(BOTH, POS({ reach: "country", places: [away] })) === no(NL_WHY) && nm(BOTH, POS({})) === MET && nm(BOTH, { site: "none" }) === no(OLD), [nm(BOTH, POS({ site: "none", reach: "country", places: [away] })), nm(BOTH, POS({ reach: "country", places: [away] })), nm(BOTH, POS({}))].join(" "));
    }

    // ---------------- A: the API the CLI imports ----------------
    check("A: the lib exports the API names (loadManifest, validateManifest, runOrder, substitute, evidenceState, stepOutcome, stepKind, describe and the rest the CLI takes) and prints nothing, never exits", ["loadManifest", "validateManifest", "runOrder", "makeVars", "hostOf", "resolveScript", "substitute", "covers", "globPaths", "filesUnder", "evidenceState", "inputNewer", "adoptStep", "notCurrent", "stepOutcome", "outcomeState", "stepKind", "isWaiting", "describe", "PipelineError", "PlaceholderError", "needsMet"].every((k) => typeof lib[k] === "function") && Array.isArray(lib.STEP_KEYS) && Array.isArray(lib.TOP_KEYS) && Array.isArray(lib.PLACEHOLDERS) && Array.isArray(lib.RUN_OPTIONS) && typeof lib.SLACK_MS === "number" && lib.STATE_KEYS !== null && typeof lib.STATE_KEYS === "object" && !/console\.|process\.exit/.test(fs.readFileSync(path.join(sdir, "lib-pipeline.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")), "missing export, or console / process.exit in the code");
    const sf = (...a) => { try { return lib.loadManifest(...a); } catch (e) { return { ok: null, problems: [{ rule: "threw", detail: e.message }], manifest: { steps: [] } }; } }; // a throw is a red assertion, not a crash
    const lm = sf(PIPE), lmBad = sf(path.join(tmp, "no-such.json")), lmJson = sf("x", { io: { readFileSync: () => "{ nope" } }), lmFake = sf("x", { io: { readFileSync: () => '\uFEFF{"version":1}' } });
    check("A: loadManifest returns { ok, manifest, problems } (the real file ok; a missing file and bad JSON are problems with rule 'load', not exceptions; an injected io and a BOM work)", lm.ok && lm.manifest.steps.length === manifest.steps.length && !lmBad.ok && lmBad.problems[0].rule === "load" && !lmJson.ok && /not valid JSON/.test(lmJson.problems[0].detail) && lmFake.ok && lmFake.manifest.version === 1, JSON.stringify([lmBad, lmJson]));
    const vm = lib.validateManifest((() => { const m = clone(); step(m, "psi").surprise = 1; return m; })(), { skillDir });
    check("A: validateManifest returns { ok: false, problems: [{ rule, step, detail }] } (rule 'step-key', step 'psi'); the real manifest is { ok: true, problems: [] }", !vm.ok && vm.problems.length === 1 && vm.problems[0].rule === "step-key" && vm.problems[0].step === "psi" && /unknown key 'surprise'/.test(vm.problems[0].detail) && lib.validateManifest(manifest, { skillDir }).ok === true, JSON.stringify(vm));
    const ro = lib.runOrder(cyc);
    check("A: runOrder returns { ok, steps, ids, problems } and a cycle is a problem value (rule 'cycle'), never a throw", !ro.ok && ro.problems[0].rule === "cycle" && lib.runOrder(manifest).ok && lib.runOrder(manifest).steps.length === manifest.steps.length, JSON.stringify(ro.problems));
    check("A: stepKind says script, person, browser or agent", lib.stepKind(step(manifest, "psi")) === "script" && lib.stepKind(step(manifest, "approve-business")) === "script" && lib.stepKind({ ...step(manifest, "approve-business"), script: null, args: [], needsPerson: true }) === "person" && lib.stepKind({ ...step(manifest, "approve-business"), script: null, args: [], needsBrowser: "owner" }) === "browser" && lib.stepKind(step(manifest, "verify-ai")) === "agent", "");
    const S0 = { exit: {} }, okEv = { state: "done", problems: [] }, badEv = { state: "missing", problems: ["/x (no non-empty file)"] };
    const so = (step2, o) => lib.stepOutcome(step2, o);
    const OUT = [
      ["exit 0 with its evidence is done", so(S0, { code: 0, lastLine: "wrote it", evidence: okEv }), "done", /wrote it/],
      ["exit 0 whose evidence is missing is a failure that lists the problem", so(S0, { code: 0, lastLine: "wrote it", evidence: badEv }), "fail", /^exit 0 but evidence missing: \/x \(no non-empty file\)$/],
      ["exit 3 with a 'BLOCKED: <what> | unblocks: <what would>' last line is blocked, the line quoted without its prefix", so(S0, { code: 3, lastLine: "BLOCKED: no key | unblocks: set it" }), "blocked", /^no key \| unblocks: set it$/],
      ["exit 3 without the BLOCKED line is a failure (a broken contract), not a block", so(S0, { code: 3, lastLine: "something odd" }), "fail", /not "BLOCKED:/],
      ["exit 3 with a NEEDS-INPUT line in the output is needs-input", so(S0, { code: 3, lastLine: "BLOCKED: intake needs the owner's answers | unblocks: answer", output: "NEEDS-INPUT stage=intake: 2 questions\nBLOCKED: intake needs the owner's answers" }), "needs-input", /./],
      ["exit 4 with 'SKIPPED: <reason>' is skipped, the reason quoted", so(S0, { code: 4, lastLine: "SKIPPED: not applicable" }), "skipped", /^not applicable$/],
      ["exit 4 without the SKIPPED line is a failure", so(S0, { code: 4, lastLine: "done something" }), "fail", /not "SKIPPED:/],
      ["exit 0 with a 'PARTIAL: <what is missing>' last line and its evidence is partial, the line quoted without its prefix", so(S0, { code: 0, lastLine: "PARTIAL: read 10 of 25", evidence: okEv }), "partial", /^read 10 of 25$/],
      ["exit 2 is a failure that names the usage error", so(S0, { code: 2, lastLine: "usage: node x" }), "fail", /usage error \(exit 2\)/],
      ["any other exit (1) is a failure", so(S0, { code: 1, lastLine: "crashed" }), "fail", /exit 1: crashed/],
    ];
    for (const [name, got, want, re] of OUT) check(`A: stepOutcome: ${name}`, got.outcome === want && re.test(got.message), JSON.stringify(got));

    // ---------------- L: the ONE engine (P3.4 R2): what `omnikom seo run` takes from this file, the expected values written here ----------------
    try {
    const SN = 1_700_000_000_000;
    const okL = { state: "done", problems: [] }, badL = { state: "missing", problems: ["/x (no non-empty file)"] };
    const pt = so(S0, { code: 0, lastLine: "PARTIAL: read 10 of 25", evidence: okL });
    check("L: exit 0 with a 'PARTIAL: <what is missing>' last line and its evidence is the outcome partial, state PARTIAL, message 'read 10 of 25', the line kept whole", pt.outcome === "partial" && lib.outcomeState(pt) === "PARTIAL" && pt.message === "read 10 of 25" && pt.line === "PARTIAL: read 10 of 25", JSON.stringify(pt));
    const pf = so(S0, { code: 0, lastLine: "PARTIAL: read 10 of 25", evidence: badL });
    check("L: the same PARTIAL line without its evidence is a failure (exit 0 but evidence missing), state FAILED, never a partial", pf.outcome === "fail" && lib.outcomeState(pf) === "FAILED" && pf.message === "exit 0 but evidence missing: /x (no non-empty file)", JSON.stringify(pf));
    const bl = so(S0, { code: 3, lastLine: ["a stderr line that says nothing", "BLOCKED: no key | unblocks: set it"], output: "x" });
    check("L: lastLine as a list (the CLI hands the last stderr line, then the last stdout line): for exit 3 the one that starts BLOCKED: is used, quoted without its prefix", bl.outcome === "blocked" && bl.message === "no key | unblocks: set it" && bl.line === "BLOCKED: no key | unblocks: set it", JSON.stringify(bl));
    const ni = so(S0, { code: 3, lastLine: ["BLOCKED: answers | unblocks: y"], output: "NEEDS-INPUT x\nBLOCKED: answers | unblocks: y" });
    check("L: a NEEDS-INPUT outcome is the state WAITING, and every outcome has its state (done RUN, partial PARTIAL, blocked BLOCKED, skipped SKIPPED, needs-input WAITING, fail FAILED)", ni.outcome === "needs-input" && lib.outcomeState(ni) === "WAITING" && [["done", "RUN"], ["partial", "PARTIAL"], ["blocked", "BLOCKED"], ["skipped", "SKIPPED"], ["needs-input", "WAITING"], ["fail", "FAILED"]].every(([o, st2]) => lib.outcomeState({ outcome: o }) === st2), JSON.stringify([ni, lib.outcomeState(ni)]));
    const fio = (mtimes) => ({ existsSync: (p) => p in mtimes, statSync: (p) => ({ size: 5, mtimeMs: mtimes[p], isDirectory: () => false }), readdirSync: () => [] });
    const stepSl = { evidence: ["/r/a.json"], inputs: [], outputs: ["/r/a.json"] };
    const sl1 = lib.evidenceState(stepSl, {}, { since: SN, io: fio({ "/r/a.json": SN - 1000 }) }), sl3 = lib.evidenceState(stepSl, {}, { since: SN, io: fio({ "/r/a.json": SN - 3000 }) });
    check("L: the file-time slack is 2 s: a file 1 s older than the step's start is done, one 3 s older is stale", lib.SLACK_MS === 2000 && sl1.state === "done" && sl3.state === "stale", JSON.stringify([lib.SLACK_MS, sl1, sl3]));
    const stepIn = { evidence: ["/r/out.json"], inputs: ["/r/in.json"], outputs: ["/r/out.json"] };
    const newer = (ms) => { const io = fio({ "/r/out.json": SN, "/r/in.json": SN + ms }); return lib.inputNewer(stepIn, {}, lib.evidenceState(stepIn, {}, { since: 0, io }).files, { io }); };
    const n1 = newer(1000), n3 = newer(3000);
    check("L: inputNewer: an input 1 s newer than the evidence is null (the slack), one 3 s newer names the input and both times", n1 === null && n3 && n3.input === "/r/in.json" && n3.inputMtime === new Date(SN + 3000).toISOString() && n3.evidenceMtime === new Date(SN).toISOString(), JSON.stringify([n1, n3]));
    const stepSo = { evidence: ["/r/out.json"], inputs: ["/r/in.json"], staleOn: ["/r/an.json", "/r/gone.json"], outputs: ["/r/out.json"] };
    const soNewer = (ms) => { const io = fio({ "/r/out.json": SN, "/r/in.json": SN - 5000, "/r/an.json": SN + ms }); return lib.inputNewer(stepSo, {}, lib.evidenceState(stepSo, {}, { since: 0, io }).files, { io }); };
    const so3 = soNewer(3000), so1 = soNewer(1000), soNone = (() => { const io = fio({ "/r/out.json": SN, "/r/in.json": SN - 5000 }); return lib.inputNewer(stepSo, {}, lib.evidenceState(stepSo, {}, { since: 0, io }).files, { io }); })();
    check("L: inputNewer reads staleOn: a staleOn file 3 s newer than the evidence is named, 1 s newer is null, and staleOn files that are missing give null with no error", so3 && so3.input === "/r/an.json" && so1 === null && soNone === null, JSON.stringify([so3, so1, soNone]));
    const ao = lib.adoptStep({ id: "x", evidence: ["/r/out.json"], inputs: [], outputs: ["/r/made.json"] }, { vars: {}, now: SN, io: fio({ "/r/out.json": SN }) });
    check("L: a step whose output has no non-empty file is not adopted although its evidence is there: rule output-missing, naming the output", ao.ok === false && ao.rule === "output-missing" && /\/r\/made\.json/.test(ao.reason), JSON.stringify(ao));
    const data10 = "/m/clients/demo/private/pewp/example.com/2026-01-01-1";
    const mv = lib.makeVars({ url: "https://www.example.com/x", client: "demo", skillDir: "/s", data: data10 });
    const wa = lib.makeVars({ url: "https://a.example/", client: null, skillDir: "/s", data: data10 }), wb = lib.makeVars({ url: "https://b.example/", client: null, skillDir: "/s", data: data10 });
    check("V: two sites under one data folder get two different {work}", wa.work !== wb.work && wa.work.startsWith(`${wa.runDir}/`) && wb.work.startsWith(`${wb.runDir}/`), JSON.stringify([wa.work, wb.work]));
    check("L: makeVars: {data} is the run's data folder, {runDir}, {pewp} and {work} are under it by host", JSON.stringify(Object.entries(mv).sort()) === JSON.stringify(Object.entries({ url: "https://www.example.com/x", client: "demo", host: "example.com", skill: "/s", data: data10, runDir: `${data10}/site-checks/example.com`, pewp: `${data10}/site-checks/example.com/.pewp`, work: `${data10}/site-checks/example.com/work` }).sort()), JSON.stringify(mv));
    // ---------------- K (NOSITE-1-KEY): the run key profile:<slug> ----------------
    const nkv = (() => { try { return lib.makeVars({ url: "profile:demo", client: "demo", skillDir: "/s", data: data10 }); } catch (e) { return { threw: e.message }; } })();
    let nke = null; try { lib.substitute("{url}", nkv); } catch (e) { nke = e; }
    check("K: makeVars on profile:demo: host and folders are the slug, {key} is the key, {url} has no value (a typed error)", nkv.host === "demo" && nkv.key === "profile:demo" && nkv.url === "" && nkv.runDir === `${data10}/site-checks/demo` && nkv.pewp === `${data10}/site-checks/demo/.pewp` && nkv.work === `${data10}/site-checks/demo/work` && lib.substitute("{key}", nkv) === "profile:demo" && nke instanceof lib.PlaceholderError && nke.reason === "missing", JSON.stringify(nkv));
    let nkb = null; try { lib.makeVars({ url: "profile:Bad Slug", client: "x", skillDir: "/s", data: data10 }); } catch (e) { nkb = e; }
    check("K: a malformed profile key is a typed error naming the form, and a url key is untouched (no key entry)", typeof lib.profileSlug === "function" && nkb instanceof lib.PipelineError && /a profile key is profile:<slug>/.test(nkb.message) && !("key" in mv) && lib.profileSlug("https://a.example/") === null, String(nkb && nkb.message));
    let nkh = null; try { lib.makeVars({ url: "profile:localhost", client: "localhost", skillDir: "/s", data: data10 }); } catch (e) { nkh = e; }
    check("K: a profile key whose slug is localhost is a typed error saying it is a host name (its folder would be a url run's)", nkh instanceof lib.PipelineError && /localhost is a host name/.test(nkh.message), String(nkh && nkh.message));
    const nkd = (() => { try { return [lib.substitute("{key}", vars), lib.substitute(step(manifest, "doctor").args, vars)[0]].join(" "); } catch (e) { return e.message; } })();
    check("E: {key} is {url} when the run's variables carry no key (start.mjs, a url run): the text and the real doctor step's first argument are the url", nkd === `${URL1} ${URL1}`, nkd);
    const nkc = path.join(tmp, "cwdk"); fs.mkdirSync(nkc);
    const nks = spawnSync(process.execPath, [path.join(sdir, "state.mjs"), "profile:demo", "--init", "x", "--cwd", nkc], { cwd: nkc, encoding: "utf8", timeout: 60_000 });
    const nkl = (() => { try { return JSON.parse(nks.stdout).location; } catch { return {}; } })(), nkg = path.join(nkc, "site-checks", "demo", ".pewp", ".gitignore");
    check("K: state.mjs profile:demo (run as a command): kind profile, host null, folder site-checks/demo/.pewp, and its .gitignore is * (a client's research is never committed)", nks.status === 0 && nkl.kind === "profile" && nkl.host === null && nkl.slug === "demo" && nkl.pewp === path.join(nkc, "site-checks", "demo", ".pewp") && fs.existsSync(nkg) && fs.readFileSync(nkg, "utf8") === "*\n", `exit ${nks.status} ${String(nks.stdout).slice(0, 200)}${nks.stderr}`);
    const nkm = path.join(tmp, "cwdm"); fs.mkdirSync(nkm);
    const nkr = spawnSync(process.execPath, [path.join(sdir, "state.mjs"), "profile:Bad Slug", "--init", "x", "--cwd", nkm], { cwd: nkm, encoding: "utf8", timeout: 60_000 });
    check("K: state.mjs refuses a word that starts profile: and is not a whole valid key (exit 2, the form named) and makes no folder: never the repo kind", nkr.status === 2 && /a profile key is profile:<slug>/.test(String(nkr.stderr)) && fs.readdirSync(nkm).length === 0, `exit ${nkr.status} ${String(nkr.stderr).slice(0, 200)}`);
    const nkq = path.join(tmp, "cwdl"); fs.mkdirSync(nkq);
    const nkx = spawnSync(process.execPath, [path.join(sdir, "state.mjs"), "profile:localhost", "--init", "x", "--cwd", nkq], { cwd: nkq, encoding: "utf8", timeout: 60_000 });
    check("K: state.mjs refuses profile:localhost as profileSlug does (exit 2, localhost is a host name, a url run's folder) and makes no folder", nkx.status === 2 && /localhost is a host name/.test(String(nkx.stderr)) && fs.readdirSync(nkq).length === 0, `exit ${nkx.status} ${String(nkx.stderr).slice(0, 200)}`);
    // the validator table of the CLI test (T1): the same changes to the same base manifest, the same rule ids
    const sB = (id, over = {}) => ({ id, module: "m", what: `step ${id}`, script: "scripts/doctor.mjs", args: [], inputs: [], outputs: [`{pewp}/${id}.json`], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 1, evidence: [`{pewp}/${id}.json`], kind: "derived", maxAgeDays: null, ...over });
    const wB = (id, over = {}) => sB(id, { script: null, needsBrowser: "owner", brief: "do it for {host}", timeoutMinutes: 0, outputs: [`{pewp}/captures/${id}.json`], evidence: [`{pewp}/captures/${id}.json`], ...over });
    const TABLE = [
      [1, (m, h) => { h("a").exit = { 4: "partial: r" }; }, "exit"], [2, (m, h) => { h("a").exit = { 5: "failed: x" }; }, "exit"], [3, (m, h) => { h("a").exit = { 3: "blocked: x", 4: "skipped: n" }; }, "ok"],
      [4, (m, h) => { delete h("a").kind; }, "required-key"], [5, (m, h) => { h("a").maxAgeDays = 0; }, "ok"], [6, (m, h) => { h("a").maxAgeDays = -1; }, "type"],
      [7, (m, h) => { h("a").script = "repo:tools/nope.mjs"; }, "script-missing"], [8, (m, h) => { h("a").script = "repo:tools/with-env.mjs"; }, "ok"],
      [9, (m, h) => { h("b").id = "b--x"; }, "id"], [10, (m, h) => { h("a").module = "Alpha"; }, "module"],
      [11, (m, h) => { delete h("a").pace; }, "required-key"], [12, (m) => { delete m.name; }, "top-level"], [13, (m) => { m.vars = { nope: "x" }; }, "vars"],
      [14, (m) => { m.extra = 1; }, "top-level"], [15, (m) => { m.coverage = {}; }, "ok"], [16, (m, h) => { h("a").hits = "third-party:A B"; }, "hits"],
      [17, (m, h) => { h("a").engines = []; }, "engines"], [18, (m, h) => { h("a").engines = ["yahoo"]; }, "engines"], [19, (m, h) => { h("a").engines = ["trustpilot"]; }, "ok"],
      [20, (m, h) => { h("a").evidence = []; }, "evidence"], [21, (m, h) => { h("a").evidence = ["{pewp}/**/a.json"]; }, "evidence"], [22, (m, h) => { h("a").evidence = ["{pewp}/z/a.json"]; }, "evidence"],
      [23, (m, h) => { h("a").outputs = ["{pewp}/d/"]; h("a").evidence = ["{pewp}/d/*.json"]; }, "ok"],
      [24, (m, h) => { h("a").script = "scripts/x.py"; }, "script"], [25, (m, h) => { h("a").script = "../x.mjs"; }, "script"], [26, (m, h) => { h("a").script = "scripts/{host}.mjs"; }, "placeholder"],
      [27, (m, h) => { h("w").args = ["x"]; }, "waiting"], [28, (m, h) => { h("w").outputs = []; }, "waiting"], [29, (m, h) => { h("a").timeoutMinutes = 0; }, "timeout"],
    ];
    const repoRootL = path.resolve(skillDir, "..", ".."), wrongL = [];
    for (const [n, change, verdict] of TABLE) {
      const m = { version: 1, name: "t", what: "t", steps: [sB("a"), sB("b", { dependsOn: ["a"] }), wB("w")] };
      change(m, (id) => m.steps.find((x) => x.id === id));
      let rules; try { rules = lib.validateManifest(m, { skillDir, repoRoot: repoRootL }).problems.map((p) => p.rule); } catch (e) { rules = [`threw: ${e.message}`]; }
      if (verdict === "ok" ? rules.length !== 0 : !rules.includes(verdict)) wrongL.push(`${n}: want ${verdict}, got ${rules.join("+") || "none"}`);
    }
    check("L: the validator table of the CLI test (29 changes to one base manifest): each gives its rule id, and the accepted ones give no problem", TABLE.length === 29 && wrongL.length === 0, wrongL.join("; "));
    } catch (e) { check("L: the engine's cases run without an error (" + e.message + ")", false, String(e.stack)); }

    // ---------------- F: the file is already in run order (nobody is misled reading it top to bottom) ----------------
    const fileIds = manifest.steps.map((s) => s.id), at2 = new Map(fileIds.map((id, i) => [id, i]));
    const forward = manifest.steps.filter((s) => s.dependsOn.some((d) => at2.get(d) > at2.get(s.id)));
    check("F: pipeline.json lists its steps in run order: no step comes before a step it depends on, and runOrder leaves the file order unchanged", forward.length === 0 && lib.runOrder(manifest).ids.join() === fileIds.join(), `steps before their dependencies: ${forward.map((s) => `${s.id} (needs ${s.dependsOn.filter((d) => at2.get(d) > at2.get(s.id)).join("/")})`).join(", ")}`);

    // ---------------- M: what the work order 41 rulings put in the manifest (each fact is also shown RED on a manifest broken that way) ----------------
    // the rule file says which kinds are signed only as a draft (no live door takes a draft) and which as signed
    const signRule = JSON.parse(fs.readFileSync(path.join(sdir, "sign-off-rule.json"), "utf8"));
    const draftKinds = () => (signRule.draft?.words === "draft" ? signRule.draft.kinds : []), ruleKinds = () => signRule.kinds;
    const FACTS = [
      ["approve-targets is signed by the written rule as a DRAFT right after targets-validate: script sign-by-rule.mjs {key} targets, no person, after targets-validate only, reads targets.json, writes and evidences approved/targets.json", (m) => { const s = step(m, "approve-targets"), i = m.steps.findIndex((x) => x.id === "approve-targets"); return m.steps[i - 1]?.id === "targets-validate" && s.script === "scripts/sign-by-rule.mjs" && J(s.args) === J(["{key}", "targets", "--cwd", "{data}"]) && draftKinds().includes("targets") && !ruleKinds().includes("targets") && s.needsPerson === false && s.needsBrowser === "none" && s.needsAi === false && J(s.dependsOn) === J(["targets-validate"]) && J(s.inputs) === J(["{pewp}/targets.json"]) && J(s.outputs) === J(["{pewp}/approved/targets.json"]) && J(s.evidence) === J(s.outputs) && s.timeoutMinutes === 2; }, (m) => { const x = m.steps.find((y) => y.id === "approve-targets"); if (x) x.needsPerson = true; }],
      ["approve-plan is signed by the written rule as a DRAFT, the last step: script sign-by-rule.mjs {key} plan, no person, after page-plan and approve-targets, reads plan/digest.json and approved/targets.json, writes and evidences approved/plan/digest.json", (m) => { const s = step(m, "approve-plan"); return m.steps[m.steps.length - 1].id === "approve-plan" && s.script === "scripts/sign-by-rule.mjs" && J(s.args) === J(["{key}", "plan", "--cwd", "{data}"]) && draftKinds().includes("plan") && !ruleKinds().includes("plan") && s.needsPerson === false && s.needsBrowser === "none" && s.needsAi === false && J(s.dependsOn) === J(["page-plan", "approve-targets"]) && J(s.inputs) === J(["{pewp}/plan/digest.json", "{pewp}/approved/targets.json"]) && J(s.outputs) === J(["{pewp}/approved/plan/digest.json"]) && J(s.evidence) === J(s.outputs) && s.timeoutMinutes === 2; }, (m) => { const x = m.steps.find((y) => y.id === "approve-plan"); if (x) x.needsPerson = true; }],
      ["doctor needs no keys (it only reports which are missing); each key sits on the step that uses it: PSI_API_KEY on psi, BING_WEBMASTER_KEY on demand-bing (skipWithoutKey set: it skips without it), BING_WEBMASTER_KEY optional on research (never a research needsKey), CRUX_API_KEY on crux", (m) => step(m, "doctor").needsKeys.length === 0 && step(m, "psi").needsKeys.includes("PSI_API_KEY") && step(m, "demand-bing").needsKeys.includes("BING_WEBMASTER_KEY") && typeof step(m, "demand-bing").skipWithoutKey === "string" && step(m, "demand-bing").skipWithoutKey.trim() !== "" && (step(m, "research").optionalKeys || []).includes("BING_WEBMASTER_KEY") && !step(m, "research").needsKeys.includes("BING_WEBMASTER_KEY") && step(m, "crux").needsKeys.includes("CRUX_API_KEY"), (m) => { step(m, "doctor").needsKeys.push("PSI_API_KEY"); }],
      ["only capture-collect lists vantage in dependsOn (the one step that reads through the US exit; HEAD 06:06), and vantage depends on doctor only", (m) => m.steps.filter((s) => s.dependsOn.includes("vantage")).map((s) => s.id).join() === "capture-collect" && step(m, "vantage").dependsOn.join() === "doctor", (m) => { step(m, "snapshot").dependsOn.push("vantage"); }],
      ["the vantage step is as the head ruled (status no longer loads Google): script vantage.mjs status --json --pewp, needsBrowser headless, heavy, hits third-party:ip-geo, pace null, 2 minutes, evidence vantage.json", (m) => { const v = step(m, "vantage"); return v.script === "scripts/vantage.mjs" && v.args.join(" ") === "status --json --pewp {pewp}" && v.needsBrowser === "headless" && v.heavy === true && v.hits === "third-party:ip-geo" && v.pace === null && v.timeoutMinutes === 2 && v.evidence.join() === "{pewp}/vantage.json"; }, (m) => { step(m, "vantage").hits = "third-party:google.com"; }],
      ["engines are set where the head ruled: google and bing on capture-collect; google on capture-maps; commoncrawl on authority and authority-anchors; NOT on psi, crux or any other step", (m) => { const e = (id) => (step(m, id).engines || []).join(); const want = { "capture-collect": "google,bing", "capture-maps": "google", authority: "commoncrawl", "authority-anchors": "commoncrawl" }; return m.steps.every((s) => (s.engines || []).join() === (want[s.id] || "")); }, (m) => { delete step(m, "capture-collect").engines; }],
      ["the snapshot step's evidence is snapshots/latest.json, the file live-target.mjs writes on every successful run (a reuse too)", (m) => step(m, "snapshot").evidence.join() === "{runDir}/snapshots/latest.json" && /latest\.json/.test(fs.readFileSync(path.join(sdir, "live-target.mjs"), "utf8")), (m) => { step(m, "snapshot").evidence = ["{runDir}/snapshots/*/_site.json"]; }],
      ["each importer depends on its capture step and writes research/<module>.json", (m) => [["index-import", "capture-collect", "index"], ["trends-import", "capture-collect", "trends"], ["ai-import", "ai-count", "ai-answers"], ["reputation-import", "capture-collect", "reputation"], ["social-import", "capture-collect", "social"], ["ads-import", "capture-collect", "ads"]].every(([id, cap, out]) => step(m, id).dependsOn.join() === cap && step(m, id).outputs.join() === `{pewp}/research/${out}.json${id === "ai-import" ? ",{pewp}/research/ai-points/" : ""}` && step(m, id).script === `scripts/import-${id.replace("-import", "")}.mjs`), (m) => { step(m, "ads-import").dependsOn = []; }],
      ["report-live waits for the speed steps and every importer (psi, crux, index, trends, ai, reputation, social, ads)", (m) => ["psi", "crux", "index-import", "trends-import", "ai-import", "reputation-import", "social-import", "ads-import"].every((d) => step(m, "report-live").dependsOn.includes(d)), (m) => { step(m, "report-live").dependsOn = step(m, "report-live").dependsOn.filter((d) => d !== "crux"); }],
      ["report-live reads the checker step's own result: its args end --checks {work}/checker/.checks, the folder of the checker step's evidence (SKILL-REPORT-1 P1)", (m) => { const a = step(m, "report-live").args; return a.join(" ") === "{key} --authority {pewp}/authority.json --cwd {data} --checks {work}/checker/.checks" && step(m, "checker").evidence.join() === `${a[a.indexOf("--checks") + 1]}/causes.json`; }, (m) => { step(m, "report-live").args = step(m, "report-live").args.filter((x) => x !== "--checks" && x !== "{work}/checker/.checks"); }],
      ["a new checker result makes the report stale: report-live's inputs hold {work}/checker/.checks/causes.json, so the engine's inputNewer names it when it is newer than report.json and finds nothing when it is older (SKILL-REPORT-1 P3)", (m) => { const cz = "/s/site-checks/fixture.test/work/checker/.checks/causes.json", rz = "/s/site-checks/fixture.test/.pewp/report.json", s = step(m, "report-live"); const at = (ms) => { const F = { [cz]: ms, [rz]: 1_700_000_000_000 }, io = { existsSync: (p) => p in F, statSync: (p) => ({ size: 5, mtimeMs: F[p], isDirectory: () => false }), readdirSync: () => [] }; return lib.inputNewer(s, vars, lib.evidenceState(s, vars, { since: 0, io }).files, { io }); }; return at(1_700_003_600_000)?.input === cz && at(1_699_996_400_000) === null; }, (m) => { step(m, "report-live").inputs = step(m, "report-live").inputs.filter((i) => i !== "{work}/checker/.checks/causes.json"); }],
      ["city-centres writes captures/local/grid/cities.json and local-grid-plan waits for it", (m) => step(m, "city-centres").outputs.join() === "{pewp}/captures/local/grid/cities.json" && step(m, "local-grid-plan").dependsOn.includes("city-centres") && step(m, "city-centres").dependsOn.join() === "approve-business", (m) => { step(m, "local-grid-plan").dependsOn = step(m, "local-grid-plan").dependsOn.filter((d) => d !== "city-centres"); }],
      ["psi asks for three runs per page and strategy, and demand-bing asks for the client's own site stats (BLOCKED until Omnikom has verified the domain in its Bing account)", (m) => step(m, "psi").args.join(" ").includes("--runs 3") && step(m, "demand-bing").args.includes("--site-stats"), (m) => { step(m, "psi").args = step(m, "psi").args.filter((a, i, arr) => a !== "--runs" && arr[i - 1] !== "--runs"); }],
      ["authority-anchors comes from WO 42 with the head of operations' limits: it depends on authority only, 600 requests and no gap of its own (the script's floor holds the pace, data host only), 60 minutes, and keeps its exit 3 meaning; it has no exit 4 entry (a stop by Common Crawl is exit 0 with a PARTIAL: last line)", (m) => { const s = step(m, "authority-anchors"); return s.dependsOn.join() === "authority" && s.args.join(" ") === "{pewp} --max-requests 600" && s.timeoutMinutes === 60 && /^BLOCKED/.test(s.exit?.[3] || "") && s.exit?.[4] === undefined; }, (m) => { delete step(m, "authority-anchors").exit; }],
      ["approve-competitors' brief names the page the owner reads, {pewp}/research/competitors-proposed.md, and the script that writes it with the proposed list, competitors-discover.mjs as the hand route, the step rivals-check as the one step that writes the list, and that script still writes both files (SKILL-APPROVE-1 A3; 8b)", (m) => { const b = step(m, "approve-competitors").brief, src = fs.readFileSync(path.join(sdir, "competitors-discover.mjs"), "utf8"); return b.includes("{pewp}/research/competitors-proposed.md") && b.includes("`node scripts/competitors-discover.mjs {key} --cwd {data}`") && src.includes('"competitors-proposed.md"') && src.includes('"competitors-proposed.json"') && b.includes("The step rivals-check writes that file") && m.steps.filter((x) => x.outputs.some((o) => o.includes("competitors-proposed"))).map((x) => x.id).join() === "rivals-check"; }, (m) => { step(m, "approve-competitors").brief = "Show the owner the competitor list."; }],
    ];
    FACTS.push(["no step of the manifest takes {url}: a run on profile:<slug> has no url, so every target is {key}", (m) => m.steps.every((x) => !JSON.stringify([x.args, x.inputs, x.outputs, x.evidence, x.brief]).includes("{url}")), (m) => { step(m, "doctor").args.push("{url}"); }]);
    const ASSISTANTS = ["ai-prompt", "ai-lock", "ai-ask", "ai-count", "ai-import"], LOCK_BY = "the audit run: both texts are built by program from the signed seeds and the two fixed prompt files", J = (x) => JSON.stringify(x), any = (m, id) => step(m, id) || m.steps[0];
    FACTS.push(["the assistants station is ai-prompt, ai-lock, ai-ask, ai-count, ai-import in that order, and capture-ai is no step and named by no step", (m) => m.steps.filter((x) => x.station === "assistants").map((x) => x.id).join() === ASSISTANTS.join() && !m.steps.some((x) => x.id === "capture-ai") && !JSON.stringify(m.steps).includes("capture-ai"), (m) => { m.steps.push({ ...structuredClone(m.steps[0]), id: "capture-ai", station: "assistants" }); }]);
    FACTS.push(["ai-prompt builds, ai-lock locks with the program's own --by text, ai-count counts: each runs scripts/ai-oneshot.mjs with its args, needs, outputs, no browser and hits none, one after the other from approve-seeds", (m) => { const P = step(m, "ai-prompt"), L = step(m, "ai-lock"), C = step(m, "ai-count"); return P.script === "scripts/ai-oneshot.mjs" && L.script === P.script && C.script === P.script && J(P.args) === J(["build", "{key}", "--cwd", "{data}"]) && J(L.args) === J(["lock", "{key}", "--by", LOCK_BY, "--cwd", "{data}"]) && J(C.args) === J(["count", "{key}", "--cwd", "{data}"]) && J(P.dependsOn) === J(["approve-seeds"]) && J(L.dependsOn) === J(["ai-prompt"]) && J(C.dependsOn) === J(["ai-ask"]) && J(P.outputs) === J(["{pewp}/research/ai-oneshot-prompt.json"]) && J(L.outputs) === J(["{pewp}/captures/ai-oneshot/{sitting}/prompt-lock.json"]) && J(L.evidence) === J(["{pewp}/captures/ai-oneshot/{sitting}/prompt-lock.json"]) && J(C.outputs) === J(["{pewp}/research/ai-oneshot.json", "{pewp}/captures/ai/"]) && [P, L, C].every((x) => x.needsBrowser === "none" && x.hits === "none" && x.heavy === false && x.needsAi === false && x.needsPerson === false); }, (m) => { any(m, "ai-lock").args = ["lock", "{key}", "--by", "a person", "--cwd", "{data}"]; }]);
    FACTS.push(["ai-ask runs scripts/ai-ask-engine.mjs on the work browser: needsBrowser work, NOT waiting, heavy false, hits third-party:ai-engines, 120 minutes, after ai-lock, its evidence asked.json inside its outputs (its outputs name asked.json only: the folder also holds prompt-lock.json, the ai-lock step's file), and its pace words name the pace block and hold no number", (m) => { const K = step(m, "ai-ask"); return K.script === "scripts/ai-ask-engine.mjs" && J(K.args) === J(["{key}", "--cwd", "{data}"]) && J(K.dependsOn) === J(["ai-lock"]) && K.needsBrowser === "work" && !lib.isWaiting(K) && K.needsAi === false && K.needsPerson === false && K.heavy === false && K.hits === "third-party:ai-engines" && K.timeoutMinutes === 120 && J(K.outputs) === J(["{pewp}/captures/ai-oneshot/{sitting}/asked.json"]) && J(K.evidence) === J(["{pewp}/captures/ai-oneshot/{sitting}/asked.json"]) && J(K.inputs) === J(["{pewp}/captures/ai-oneshot/{sitting}/prompt-lock.json"]) && typeof K.pace === "string" && /pace/.test(K.pace) && !/\d/.test(K.pace) && K.kind === "time-sensitive" && K.module === "ai"; }, (m) => { any(m, "ai-ask").needsBrowser = "owner"; }]);
    FACTS.push(["the live report's gate waits for the assistants' count: verify depends on ai-count and not on capture-ai", (m) => step(m, "verify").dependsOn.includes("ai-count") && !step(m, "verify").dependsOn.includes("capture-ai"), (m) => { const v = any(m, "verify"); v.dependsOn = v.dependsOn.filter((d) => d !== "ai-count"); }]);
    const byRule = (m, r) => m.steps.filter((x) => Array.isArray(x.skipWhen) && x.skipWhen.includes(r)).map((x) => x.id).join();
    FACTS.push(["the nine steps a client with no site cannot have are marked skipWhen [site-none] (the seven of before, google-crawl, which tests the site's own pages, and collect-index, the index part), and no other step is", (m) => byRule(m, "site-none") === "snapshot,psi,crux,google-crawl,checker,search-console,collect-index,index-import,authority-anchors" && m.steps.filter((x) => x.skipWhen !== undefined).every((x) => Array.isArray(x.skipWhen)), (m) => { delete step(m, "index-import").skipWhen; }]);
    FACTS.push(["the seven steps of the local area that a business that is not local does not run are marked skipWhen [not-local]: city-centres, local-grid-plan, capture-maps, collect-maps, local-grid-import, local-rank-import, capture-directories, and no other step is", (m) => byRule(m, "not-local") === "city-centres,local-grid-plan,capture-maps,collect-maps,local-grid-import,local-rank-import,capture-directories", (m) => { delete step(m, "city-centres").skipWhen; }]);
    FACTS.push(["no step is skipped whole by profile-none; capture-maps is skipped by not-local only (its --maps-only run does only the grid, capture-collect.mjs:59-61); the mixed steps local, capture-collect and collect-reviews have no skipWhen: each writes the half it cannot do as not applicable", (m) => byRule(m, "profile-none") === "" && J(step(m, "capture-maps").skipWhen) === J(["not-local"]) && ["local", "capture-collect", "collect-reviews"].every((id) => step(m, id).skipWhen === undefined), (m) => { step(m, "local").skipWhen = ["not-local"]; }]);
    FACTS.push(["capture-maps runs without the grid plan: its grid input is not required when local-grid-plan is skipped", (m) => J(step(m, "capture-maps").unlessSkipped) === J({ "{pewp}/captures/local/grid/requests.json": "local-grid-plan" }), (m) => { delete step(m, "capture-maps").unlessSkipped; }]);
    FACTS.push(["the collector's one capture step is as built (S2 B-WIRE): script capture-collect.mjs, args {pewp} A,B 0 200 us,us2,us3,us4,us5, needsBrowser headless, 150 minutes (the Google queue of 40 phrases on one exit, COLLECT-FIT), NOT waiting, engines google and bing, after research-plan and vantage, inputs the business file and the capture requests, outputs the eight capture folders (the seven and captures/local/rank/, which collect-to-captures.mjs writeLocalCaptures writes), evidence serp", (m) => { const s = step(m, "capture-collect"); return s.script === "scripts/capture-collect.mjs" && J(s.args) === J(["{pewp}", "A,B", "0", "200", "us,us2,us3,us4,us5"]) && s.needsBrowser === "headless" && s.timeoutMinutes === 150 && !lib.isWaiting(s) && J(s.engines) === J(["google", "bing"]) && J(s.dependsOn) === J(["research-plan", "vantage"]) && J(s.inputs) === J(["{pewp}/business.json", "{pewp}/research/capture-requests.json"]) && J(s.outputs) === J(["{pewp}/captures/serp/", "{pewp}/captures/index/", "{pewp}/captures/autocomplete/", "{pewp}/captures/trends/", "{pewp}/captures/social/", "{pewp}/captures/reputation/", "{pewp}/captures/ads/", "{pewp}/captures/local/rank/"]) && J(s.evidence) === J(["{pewp}/captures/serp/"]); }, (m) => { step(m, "capture-collect").needsBrowser = "work"; }]);
    FACTS.push(["confirm-profile waits for capture-maps, which writes the profile file for a local business, and for capture-collect, which reads it for a business that is not local", (m) => J(step(m, "confirm-profile").dependsOn) === J(["capture-maps", "capture-collect"]), (m) => { step(m, "confirm-profile").dependsOn = ["capture-maps"]; }]);
    for (const [name, pred, brk] of FACTS) {
      const broken = clone(); brk(broken);
      let ok = false, red = false;
      try { ok = !!pred(manifest); } catch (e) { ok = false; }
      try { red = !pred(broken); } catch (e) { red = true; }
      check(`M: ${name}`, ok, "the manifest does not say this");
      check(`M: (watched red) the same check fails on a manifest broken that way: ${name.slice(0, 60)}`, red, "the check stays green on a broken manifest: it measures nothing");
    }

    // ---------------- M (SKILL-APPROVE-1 A2): a step whose brief records an approval with approve.mjs reads the file that approval covers ----------------
    let AF = {}; try { AF = (await import(pathToFileURL(path.join(sdir, "lib-approval-files.mjs")).href + "?" + Math.random())).APPROVAL_FILE || {}; } catch { AF = {}; }
    let FK = {}; try { FK = (await import(pathToFileURL(path.join(sdir, "approve.mjs")).href + "?" + Math.random())).FILE_KINDS || {}; } catch { FK = {}; }
    const approvals = (m) => m.steps.flatMap((x) => { const k = /approve\.mjs \{key\} ([a-z-]+)/.exec(x.brief || "")?.[1]; return k ? [`${x.id}:${(FK[k]?.src ?? AF[k]) && x.inputs.includes(`{pewp}/${FK[k]?.src ?? AF[k]}`) ? "ok" : "gap"}`] : []; });
    const apNow = approvals(manifest), apBroken = (() => { const m = clone(); step(m, "approve-seeds").inputs = ["{pewp}/approved/seeds.json"]; return approvals(m); })();
    check("M: every step whose brief records an approval (approve.mjs {url} <kind>) has among its inputs the file approve.mjs approves for that kind, {pewp}/ and FILE_KINDS[kind].src (SKILL-APPROVE-1 A2)", apNow.length >= 3 && apNow.every((x) => x.endsWith(":ok")), apNow.join(" "));
    check("M: (watched red) the approval check fails on a manifest whose approve-seeds reads its own approved copy instead of research/seeds.json", apBroken.includes("approve-seeds:gap"), apBroken.join(" "));

    // ---------------- S: SAMENESS with start.mjs audit-live (the real start.mjs; the manifest passed by path so mutant copies find it) ----------------
    const cwd = path.join(tmp, "cwd"); fs.mkdirSync(cwd);
    const runStart = (args) => spawnSync(process.execPath, [path.join(sdir, "start.mjs"), "audit-live", URL1, "--cwd", cwd, ...args], { encoding: "utf8", timeout: 120_000 });
    const r = runStart(["--pipeline", PIPE]);
    const stFile = path.join(cwd, "site-checks", "fixture.test", ".pewp", "state.json");
    const seq = fs.existsSync(stFile) ? JSON.parse(fs.readFileSync(stFile, "utf8")).start?.sequence || [] : [];
    const want = lib.runOrder(manifest.steps).steps.filter((s) => !s.onDemand);   // a full run never holds an onDemand step
    check("S: start.mjs audit-live in plan mode exits 0 on the real manifest", r.status === 0 && /Plan only/.test(r.stdout || ""), `exit ${r.status} ${(r.stdout || "").slice(-300)}${r.stderr || ""}`);
    check("S: same: the step ids and their order in start.mjs's audit-live sequence are the manifest's", seq.map((s) => s.name).join() === want.map((s) => s.id).join(), `start: ${seq.map((s) => s.name).join(" ")}\nmanifest: ${want.map((s) => s.id).join(" ")}`);
    const backFile = path.join(tmp, "backwards.json"), backM = { ...manifest, steps: [...manifest.steps].reverse() };
    fs.writeFileSync(backFile, JSON.stringify(backM));
    const cwdB = path.join(tmp, "cwd-back"); fs.mkdirSync(cwdB);
    const rb = spawnSync(process.execPath, [path.join(sdir, "start.mjs"), "audit-live", URL1, "--cwd", cwdB, "--pipeline", backFile], { encoding: "utf8", timeout: 120_000 });
    const stB = path.join(cwdB, "site-checks", "fixture.test", ".pewp", "state.json");
    const seqB = fs.existsSync(stB) ? JSON.parse(fs.readFileSync(stB, "utf8")).start?.sequence || [] : [];
    const wantB = lib.runOrder(backM.steps).steps.filter((s) => !s.onDemand).map((s) => s.id);
    check("S: a manifest listed backwards: start.mjs's audit-live sequence is the RUN order (every step after its dependencies), not the file order", rb.status === 0 && seqB.map((x) => x.name).join() === wantB.join() && seqB.length === wantB.length, `exit ${rb.status} start: ${seqB.map((x) => x.name).slice(0, 6).join(" ")} want: ${wantB.slice(0, 6).join(" ")} ${(rb.stderr || "").slice(0, 200)}`);
    const depDiff = want.filter((s) => JSON.stringify(seq.find((x) => x.name === s.id)?.dependsOn ?? null) !== JSON.stringify(s.dependsOn));
    check("S: same: every step's dependsOn in start.mjs's sequence is the manifest's", seq.length === want.length && depDiff.length === 0, `differ: ${depDiff.map((s) => s.id).join(", ") || "(lengths differ)"}`);
    // GRID-HOME G3: the manifest names the client home through {data}; the engine folder never goes in as --cwd
    const skillCwd = []; for (const s of manifest.steps) (s.args || []).forEach((a, i) => { if (s.args[i - 1] === "--cwd" && a === "{skill}") skillCwd.push(s.id); });
    const skillBrief = manifest.steps.filter((s) => typeof s.brief === "string" && s.brief.includes("--cwd {skill}")).map((s) => s.id);
    check("GRID-HOME G3: no step arg pair is --cwd {skill} and no brief holds \"--cwd {skill}\" (the client home is {data})", skillCwd.length === 0 && skillBrief.length === 0, `${skillCwd.length} args (${skillCwd.slice(0, 4).join(",")}...), ${skillBrief.length} briefs (${skillBrief.join(",")})`);
    // SKILL-CWD: validateManifest names a step whose args hold --cwd {skill} while it writes run files
    const scProbs = (edit) => { const m = clone(); edit(step(m, "psi")); return lib.validateManifest(m, { skillDir }).problems.filter((p) => p.rule === "skill-cwd"); };
    const withCwd = (v) => (s) => { s.args = [...s.args.filter((a, i) => a !== "--cwd" && s.args[i - 1] !== "--cwd"), "--cwd", v]; };
    const scA = scProbs((s) => { withCwd("{skill}")(s); s.outputs = ["{pewp}/x.json"]; s.evidence = []; }), scB = scProbs((s) => { withCwd("{data}")(s); s.outputs = ["{pewp}/x.json"]; s.evidence = []; }), scC = scProbs((s) => { withCwd("{skill}")(s); s.outputs = []; s.evidence = []; });
    check("SKILL-CWD: validateManifest names a step whose args hold --cwd {skill} while it writes run files (the step id, and --cwd {data})", scA.length === 1 && scA[0].step === "psi" && /--cwd \{data\}/.test(lib.describe(scA[0])), `got ${scA.map((p) => lib.describe(p)).join(" | ") || "no problem"}`);
    check("SKILL-CWD: the same step with --cwd {data}, or with --cwd {skill} and no outputs or evidence, gives no such problem; the real manifest gives none", scB.length === 0 && scC.length === 0 && !lib.validateManifest(manifest, { skillDir }).problems.some((p) => p.rule === "skill-cwd"), `data: ${scB.length} no-outputs: ${scC.length}`);
    // GRID-HOME G4 (start half): start.mjs fills {data} from the run folder it resolves and holds no --cwd {skill} swap. The two-home key (BLOCKED 3 under start, Blocked under the CLI) is UNPROVEN here.
    const startSrc = fs.readFileSync(path.join(sdir, "start.mjs"), "utf8"), pv = (startSrc.match(/function pipelineVars\(\) \{[\s\S]*?\n\}/) || [""])[0];
    check("GRID-HOME G4: start.mjs pipelineVars carries data, and start.mjs has no {skill} swap on --cwd", /\bdata: cwd\b/.test(pv) && !/"--cwd"[^\n]*"\{skill\}"/.test(startSrc), `pipelineVars: ${pv.slice(0, 160)} | swap: ${/"--cwd"[^\n]*"\{skill\}"/.test(startSrc)}`);
    if (sdir === scriptsDir) {
      const r2 = spawnSync(process.execPath, [path.join(sdir, "start.mjs"), "audit-live", URL1, "--cwd", path.join(tmp, "cwd2")], { encoding: "utf8", timeout: 120_000 });
      check("S: without --pipeline start.mjs reads the skill's own pipeline.json", r2.status === 0 && /PLAN audit-live/.test(r2.stdout || "") && want.every((s) => (r2.stdout || "").includes(` ${s.id} `)), `exit ${r2.status} ${(r2.stdout || "").slice(0, 200)}${r2.stderr || ""}`);
    }

    // ---------------- U: every script step's args are accepted by its script ----------------
    // the part that only READS (flags, words, a --gap-ms under the script's own minimum) runs on every plain run, CI's included;
    // the part that RUNS the scripts stays behind --no-scripts and runs once, on the real tree
    for (const r of await uReadRows(sdir, manifest)) check(r.name, r.ok, r.detail, r.note);
    for (const r of approvalParityRows(sdir, manifest)) check(r.name, r.ok, r.detail, r.note);
    if (sdir === scriptsDir && !A.includes("--no-scripts")) {
      const guard = path.join(sdir, "netguard-import.mjs");
      const netLog = path.join(tmp, "net.log");
      const runIt = (file, args, env) => new Promise((resolve) => {
        const c = spawn(process.execPath, ["--import", pathToFileURL(guard).href, file, ...args], { cwd: tmp, env: { ...process.env, PEWP_NETGUARD_LOG: netLog, USERPROFILE: tmp, HOME: tmp, NODE_OPTIONS: "", PSI_API_KEY: "", BING_WEBMASTER_KEY: "", REDDIT_TOKEN: "", CRUX_API_KEY: "", ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
        let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
        const timer = setTimeout(() => { out += "TIMED OUT"; c.kill(); }, 60_000);
        c.on("close", (code) => { clearTimeout(timer); resolve({ code, out }); });
      });
      const runCwd = path.join(tmp, "run"); fs.mkdirSync(runCwd);
      const pewpDir = path.join(runCwd, "site-checks", "fixture.test", ".pewp");
      fs.mkdirSync(path.dirname(pewpDir), { recursive: true }); fs.cpSync(path.join(skillDir, "fixtures", "pewp"), pewpDir, { recursive: true });
      fs.mkdirSync(path.join(pewpDir, "approved"), { recursive: true }); fs.writeFileSync(path.join(pewpDir, "approved", "seeds.json"), JSON.stringify({ queries: [{ query: "historic homes for sale" }] }));
      const V = { url: URL1, client: "fixture-client", host: "fixture.test", skill: skillDir, data: runCwd, runDir: path.join(runCwd, "site-checks", "fixture.test"), pewp: pewpDir, work: path.join(runCwd, "site-checks", "fixture.test", "work") };
      for (const s of manifest.steps.filter((x) => x.script && RUN_STEPS.includes(x.id))) {
        const file = path.join(sdir, path.basename(s.script));
        if (!fs.existsSync(file)) continue; // the read part has already failed this step
        const args = s.args.map((a) => lib.substitute(a, V)).map((a, i, arr) => (arr[i - 1] === "--cwd" ? runCwd : a));
        fs.rmSync(netLog, { force: true }); // one step that wrongly reaches out must not fail the steps after it
        const res = await runIt(file, args, {});
        const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
        check(`U: ${s.id}: RUN with its manifest args on a fixture pewp, the script accepts them (not exit 2) and makes no non-local request`, res.code !== 2 && !/TIMED OUT/.test(res.out) && !net, `exit ${res.code}; net: ${net}; ${res.out.slice(-400)}`, `RUN against fixtures/pewp, exit ${res.code}${/^BLOCKED:/m.test(res.out) ? " (BLOCKED: " + (res.out.match(/^BLOCKED: (.{0,60})/m)?.[1] || "") + ")" : ""}`);
      }
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
  return results;
}

// ---------------- mutants ----------------
const LP = "lib-pipeline.mjs";
const MUTANTS = [
  { name: "a --cwd {skill} step that writes run files is allowed", patches: [{ file: LP, from: 'if (Array.isArray(s.args) && s.args.some((a, i) => a === "{skill}"', to: 'if (false && Array.isArray(s.args) && s.args.some((a, i) => a === "{skill}"' }], expect: [/^SKILL-CWD: validateManifest names a step/] },
  { name: "start.mjs keeps its own audit-live sequence instead of the manifest's", patches: [{ file: "start.mjs", from: "S.push(...pipelineSequence());", to: "S.push(doctorStage(loc, T1), snapshotStage(loc));" }], expect: [/^S: same: the step ids and their order/, /^S: same: every step's dependsOn/] },
  { name: "start.mjs runs the manifest in file order, not the run order", patches: [{ file: "start.mjs", from: "return runOrder(lm.manifest).steps.map((m) => manifestStage(m, rows.get(m.id) || null));", to: "return lm.manifest.steps.map((m) => manifestStage(m, rows.get(m.id) || null));" }], expect: [/^S: a manifest listed backwards/] },
  { name: "start.mjs drops a step of the manifest", patches: [{ file: "start.mjs", from: "return runOrder(lm.manifest).steps.map((m) => manifestStage(m, rows.get(m.id) || null));", to: "return runOrder(lm.manifest).steps.slice(1).map((m) => manifestStage(m, rows.get(m.id) || null));" }], expect: [/^S: same: the step ids and their order/] },
  { name: "start.mjs does not record dependsOn", patches: [{ file: "start.mjs", from: "...(s.dependsOn ? { dependsOn: s.dependsOn } : {})", to: "...{}" }], expect: [/^S: same: every step's dependsOn/] },
  { name: "no cycle check (runOrder gives up quietly)", patches: [{ file: LP, from: "if (i < 0) return { ok: false, steps: out, ids: out.map((s) => s.id), problems: [problem(\"cycle\", null, `cycle among: ${left.map((s) => s.id).join(\", \")}`)] };", to: "if (i < 0) { out.push(...left); break; }" }], expect: [/^O: a cycle cannot be ordered/, /^A: runOrder returns/] },
  { name: "runOrder ignores dependencies", patches: [{ file: LP, from: "const i = left.findIndex((s) => (s.dependsOn || []).every((d) => placed.has(d) || !ids.has(d)));", to: "const i = 0;" }], expect: [/^O: a manifest listed backwards/] },
  { name: "an unknown engine name is accepted", patches: [{ file: LP, from: "if (!Object.hasOwn(KNOWN_ENGINES, e)) bad(", to: "if (false) bad(" }], expect: [/^V: an engines name that lib-engines does not know/] },
  { name: "engines may be a string", patches: [{ file: LP, from: "if (!Array.isArray(s.engines) || !s.engines.length) bad(", to: "if (false) bad(" }], expect: [/^V: engines that is not a list of names/] },
  { name: "the lib prints something", patches: [{ file: LP, from: "export const describe = ", to: "console.log('hi'); export const describe = " }], expect: [/^A: the lib exports the API names/] },
  { name: "the lib can exit the process", patches: [{ file: LP, from: "export class PipelineError extends Error {}", to: "export class PipelineError extends Error {}\nexport const boom = () => process.exit(9);" }], expect: [/^A: the lib exports the API names/] },
  { name: "stepOutcome believes exit 0 without its evidence", patches: [{ file: LP, from: "if (evidence && evidence.state !== \"done\") return", to: "if (false) return" }], expect: [/^A: stepOutcome: exit 0 whose evidence is missing/] },
  { name: "stepOutcome believes exit 3 without the BLOCKED line", patches: [{ file: LP, from: "return /^BLOCKED:/.test(ll) ? { outcome: \"blocked\"", to: "return true ? { outcome: \"blocked\"" }], expect: [/^A: stepOutcome: exit 3 without the BLOCKED line/] },
  { name: "stepOutcome does not honour a PARTIAL: last line", patches: [{ file: LP, from: "if (code === 0 && /^PARTIAL:/.test(ll)) return", to: "if (false) return" }], expect: [/^A: stepOutcome: exit 0 with a 'PARTIAL/, /^L: exit 0 with a 'PARTIAL/] },
  { name: "stepOutcome loses the NEEDS-INPUT line", patches: [{ file: LP, from: "if (code === 3 && /^NEEDS-INPUT/m.test(output)) return { outcome: \"needs-input\", message: ll };", to: "" }], expect: [/^A: stepOutcome: exit 3 with a NEEDS-INPUT line/] },
  { name: "stepOutcome counts exit 2 as ok", patches: [{ file: LP, from: "if (code === 2) return { outcome: \"fail\"", to: "if (code === 2) return { outcome: \"done\"" }], expect: [/^A: stepOutcome: exit 2 is a failure/] },
  { name: "a missing placeholder value is not a typed error", patches: [{ file: LP, from: "if (v == null || v === \"\") throw new PlaceholderError(k, \"missing\");", to: "if (v == null || v === \"\") return \"\";" }], expect: [/^E: an unknown placeholder, and one with no value/] },
  { name: "evidenceState ignores an injected io", patches: [{ file: LP, from: "const ioOf = (io) => ({ ...IO, ...(io || {}) });", to: "const ioOf = (io) => ({ ...IO });" }], expect: [/^E: evidenceState reads the files through an injected io/, /^A: loadManifest returns/] },
  { name: "loadManifest throws instead of returning problems", patches: [{ file: LP, from: "try { text = ioOf(io).readFileSync(file, \"utf8\"); } catch (e) { return", to: "try { text = ioOf(io).readFileSync(file, \"utf8\"); } catch (e) { throw e; return" }], expect: [/^A: loadManifest returns/] },
  { name: "unknown dependsOn not reported", patches: [{ file: LP, from: "else if (!known.has(d)) bad(\"dependsOn\", at,", to: "else if (false) bad(\"dependsOn\", at," }], expect: [/^V: a dependsOn id that is not a step is refused/] },
  { name: "a step may depend on itself", patches: [{ file: LP, from: "if (d === s.id) bad(\"self-dependency\"", to: "if (false) bad(\"self-dependency\"" }], expect: [/^V: a step that depends on itself/] },
  { name: "duplicate ids allowed", patches: [{ file: LP, from: "for (const id of dup) bad(\"duplicate-id\"", to: "for (const id of []) bad(\"duplicate-id\"" }], expect: [/^V: a duplicate id is refused/] },
  { name: "unknown placeholder in args allowed", patches: [{ file: LP, from: "for (const text of Array.isArray(s[k]) ? s[k] : []) for (const name of placeholdersIn(text)) if (!PLACEHOLDERS.includes(name)) bad(", to: "for (const text of Array.isArray(s[k]) ? s[k] : []) for (const name of placeholdersIn(text)) if (false) bad(" }], expect: [/^V: an unknown placeholder in args/, /^V: an unknown placeholder in evidence/] },
  { name: "unknown placeholder in a brief allowed", patches: [{ file: LP, from: "if (typeof s.brief === \"string\") for (const name of placeholdersIn(s.brief)) if (!PLACEHOLDERS.includes(name)) bad(", to: "if (typeof s.brief === \"string\") for (const name of placeholdersIn(s.brief)) if (false) bad(" }], expect: [/^V: an unknown placeholder in a brief/] },
  { name: "a missing script is not noticed", patches: [{ file: LP, from: "const gone = scriptExists ? !scriptExists(s.script) : file !== null && !ex(file);", to: "const gone = false;" }], expect: [/^V: a script that does not exist is refused/] },
  { name: "an unknown step key is allowed", patches: [{ file: LP, from: "if (!STEP_KEYS.includes(k)) bad(\"step-key\"", to: "if (false) bad(\"step-key\"" }], expect: [/^V: an unknown step key is refused/] },
  { name: 'partialSettles is not a known step key', patches: [{ file: LP, from: '"onDemand", "partialSettles", "skipWhen", "unlessSkipped"', to: '"onDemand", "skipWhen", "unlessSkipped"' }], expect: [/^V: partialSettles true is accepted/] },
  { name: 'partialSettles is not checked as true or false', patches: [{ file: LP, from: '"heavy", "partialSettles"]) if (k in s && typeof s[k] !== "boolean")', to: '"heavy"]) if (k in s && typeof s[k] !== "boolean")' }], expect: [/^V: a partialSettles that is not true or false is refused/] },
  { name: "an unknown top-level key is allowed", patches: [{ file: LP, from: "if (!TOP_KEYS.includes(k)) bad(\"top-level\"", to: "if (false) bad(\"top-level\"" }], expect: [/^V: an unknown top-level key is refused/] },
  { name: "a WAITING step needs no brief", patches: [{ file: LP, from: "if (typeof s.brief !== \"string\" || !s.brief.trim()) bad(\"waiting\"", to: "if (false) bad(\"waiting\"" }], expect: [/^V: a WAITING step without a brief/] },
  { name: "evidence may be anywhere", patches: [{ file: LP, from: "else if (!(s.outputs || []).some((o) => covers(o, e)) && !(s.inputs || []).some((o) => covers(o, e))) bad(\"evidence\"", to: "else if (false) bad(\"evidence\"" }], expect: [/^V: evidence that is neither under an output nor an input/] },
  { name: "an input written by a step that comes later is allowed", patches: [{ file: LP, from: "if (makers.length && !makers.some((w) => anc.has(w.id))) bad(\"input-order\"", to: "if (false) bad(\"input-order\"" }], expect: [/^V: an input written by a step it does not depend on/] },
  { name: "evidence older than the step counts", patches: [{ file: LP, from: "else if (need && Math.max(...found.map((f) => f.mtimeMs)) < since - SLACK_MS) {", to: "else if (false) {" }], expect: [/^E: evidence older than the step's start/, /^E: a pattern with several matches/] },
  { name: "empty evidence counts", patches: [{ file: LP, from: "else if (empty.length) {", to: "else if (false) {" }], expect: [/^E: evidence that is empty/, /^E: a pattern's match that is empty/] },
  { name: "a pattern needs ALL its matches to be new", patches: [{ file: LP, from: "Math.max(...found.map((f) => f.mtimeMs)) < since - SLACK_MS", to: "Math.min(...found.map((f) => f.mtimeMs)) < since - SLACK_MS" }], expect: [/^E: a pattern with several matches/] },
  { name: "exit map: a key whose text does not start with that code's word is accepted", patches: [{ file: LP, from: "if (exitWord(v) !== EXIT_FOR[k]) bad(\"exit\", at,", to: "if (false) bad(\"exit\", at," }], expect: [/^L: the validator table/] },
  { name: "kind and maxAgeDays are not required on a step", patches: [{ file: LP, from: "\"evidence\", \"kind\", \"maxAgeDays\"]", to: "\"evidence\"]" }], expect: [/^V: the real pipeline\.json is valid/, /^L: the validator table/] },
  { name: "sitting token not resolved (the evidence of a sitting reads the flat folder)", patches: [{ file: LP, from: "sittingToken(vars.pewp)", to: "\".\"" }], expect: [/^R1:/] },
  { name: "{work} is under {data}, shared by every site", patches: [{ file: LP, from: "work: `${runDir}/work`", to: "work: `${data}/work`" }], expect: [/^V: two sites under one data folder get two different \{work\}/, /^L: makeVars/] },
  { name: "a step whose output holds no file is adopted", patches: [{ file: LP, from: "if (outputsEmpty.length) return refuse(\"output-missing\",", to: "if (false) return refuse(\"output-missing\"," }], expect: [/^L: a step whose output has no non-empty file is not adopted/] },
  { name: "staleOn not read: inputNewer looks at inputs only", patches: [{ file: LP, from: "for (const i of [...(step.inputs || []), ...(step.staleOn || [])])", to: "for (const i of [...(step.inputs || [])])" }], expect: [/^L: inputNewer reads staleOn/] },
  { name: "the file-time slack is 0", patches: [{ file: LP, from: "export const SLACK_MS = 2000;", to: "export const SLACK_MS = 0;" }], expect: [/^L: the file-time slack is 2 s/] },
  { name: "[seo-run moved] seo modes: an unknown kind is accepted", patches: [{ file: LP, from: "if (\"kind\" in s && !KINDS.includes(s.kind)) bad(", to: "if (false) bad(" }], expect: [/^V: an unknown kind is refused/] },
  { name: "[seo-run moved] seo validator: an unknown key at the top is accepted", patches: [{ file: LP, from: "for (const k of Object.keys(m)) if (!TOP_KEYS.includes(k)) bad(", to: "for (const k of Object.keys(m)) if (false) bad(" }], expect: [/^V: an unknown top-level key is refused/] },
  { name: "[seo-run moved] seo validator: an unknown key in a step is accepted", patches: [{ file: LP, from: "for (const k of Object.keys(s)) if (!STEP_KEYS.includes(k)) bad(", to: "for (const k of Object.keys(s)) if (false) bad(" }], expect: [/^V: an unknown step key is refused/] },
  { name: "[seo-run moved] seo validator: an unknown placeholder is accepted", patches: [{ file: LP, from: "for (const text of Array.isArray(s[k]) ? s[k] : []) for (const name of placeholdersIn(text)) if (!PLACEHOLDERS.includes(name)) bad(", to: "for (const text of Array.isArray(s[k]) ? s[k] : []) for (const name of placeholdersIn(text)) if (false) bad(" }], expect: [/^V: an unknown placeholder in args/, /^V: an unknown placeholder in evidence/] },
  { name: "[seo-run moved] seo validator: a dependsOn id that is no step is accepted", patches: [{ file: LP, from: "else if (!known.has(d)) bad(\"dependsOn\", at,", to: "else if (false) bad(\"dependsOn\", at," }], expect: [/^V: a dependsOn id that is not a step is refused/] },
  { name: "[seo-run moved] seo validator: a dependency cycle is accepted", patches: [{ file: LP, from: "for (const l of loops) bad(\"cycle\", null,", to: "for (const l of []) bad(\"cycle\", null," }], expect: [/^V: a cycle is refused/] },
  { name: "[seo-run moved] seo validator: a script that does not exist is accepted", patches: [{ file: LP, from: "const gone = scriptExists ? !scriptExists(s.script) : file !== null && !ex(file);", to: "const gone = false;" }], expect: [/^V: a script that does not exist is refused/] },
  { name: "[seo-run moved] seo validator: a script on a waiting step is accepted", patches: [{ file: LP, from: "if (waiting) { if (s.script !== null) bad(\"waiting\", at,", to: "if (waiting) { if (false) bad(\"waiting\", at," }], expect: [/^V: a script step that needs a person is refused/] },
  { name: "[seo-run moved] seo validator: a runnable step with no script is accepted", patches: [{ file: LP, from: "else if (typeof s.script !== \"string\" || !s.script) bad(\"script\", at,", to: "else if (false) bad(\"script\", at," }], expect: [/^V: script null on a step that is not WAITING is refused/] },
  { name: "[seo-run moved] seo validator: a bad needsBrowser is accepted", patches: [{ file: LP, from: "if (\"needsBrowser\" in s && !BROWSER.includes(s.needsBrowser)) bad(", to: "if (false) bad(" }], expect: [/^V: needsBrowser outside none, headless, owner, work is refused/] },
  { name: "[seo-run moved] seo validator: a bad hits value is accepted", patches: [{ file: LP, from: "if (\"hits\" in s && !(typeof s.hits === \"string\" && /^(none|client|third-party:[a-z0-9.-]+)$/.test(s.hits))) bad(", to: "if (false) bad(" }], expect: [/^V: hits that is not none, client or third-party:<name> is refused/] },
  { name: "[seo-run moved] seo validator: a missing timeout is accepted", patches: [{ file: LP, from: "if (!(\"timeoutMinutes\" in s) || typeof timeout !== \"number\" || !Number.isFinite(timeout) || timeout < 0) bad(", to: "if (false) bad(" }], expect: [/^V: a timeout below 0 is refused/] },
  { name: "[seo-run moved] seo validator: a step that calls vantage start is accepted", patches: [{ file: LP, from: "Array.isArray(s.args) && s.args.some((a) => /^start$/i.test(String(a)))) bad(", to: "Array.isArray(s.args) && s.args.some((a) => false)) bad(" }], expect: [/^V: a step that calls vantage start is refused/] },
  { name: "[seo-run moved] seo validator: evidence outside every output and input is accepted", patches: [{ file: LP, from: "else if (!(s.outputs || []).some((o) => covers(o, e)) && !(s.inputs || []).some((o) => covers(o, e))) bad(\"evidence\", at,", to: "else if (false) bad(\"evidence\", at," }], expect: [/^V: evidence that is neither under an output nor an input is refused/] },
  { name: "[seo-run moved] seo run: exit 3 is FAILED, not BLOCKED", patches: [{ file: LP, from: "if (code === 3) return /^BLOCKED:/.test(ll) ? { outcome: \"blocked\"", to: "if (code === 3) return /^BLOCKED:/.test(ll) ? { outcome: \"fail\"" }], expect: [/^A: stepOutcome: exit 3 with a 'BLOCKED/] },
  { name: "[seo-run moved] seo run: exit 4 is FAILED, not SKIPPED", patches: [{ file: LP, from: "if (code === 4) return /^SKIPPED:/.test(ll) ? { outcome: \"skipped\"", to: "if (code === 4) return /^SKIPPED:/.test(ll) ? { outcome: \"fail\"" }], expect: [/^A: stepOutcome: exit 4 with 'SKIPPED/] },
  { name: "[seo-run moved] seo run: a failing exit counts as RUN", patches: [{ file: LP, from: "return { outcome: \"fail\", message: `exit ${code}: ${ll || \"(no output)\"}` };", to: "return { outcome: \"done\", message: ll };" }], expect: [/^A: stepOutcome: any other exit \(1\) is a failure/] },
  { name: "[seo-run moved] seo run: the BLOCKED and SKIPPED line is not quoted", patches: [{ file: LP, from: "return { ...judge(code, ll, String(output || \"\"), evidence), line: ll || null };", to: "return { ...judge(code, ll, String(output || \"\"), evidence), line: null };" }], expect: [/^L: exit 0 with a 'PARTIAL/, /^L: lastLine as a list/] },
  { name: "[seo-run moved] seo run: a missing BLOCKED line is replaced by an invented one", patches: [{ file: LP, from: "const ll = (want && cands.find((x) => want.test(x))) || cands[0] || \"\";", to: "const ll = (want && cands.find((x) => want.test(x))) || (want ? \"BLOCKED: reason unknown\" : cands[0]) || \"\";" }], expect: [/^A: stepOutcome: exit 3 without the BLOCKED line/] },
  { name: "[seo-run moved] seo run: exit 0 without evidence is RUN", patches: [{ file: LP, from: "if (evidence && evidence.state !== \"done\") return noEvidence();", to: "if (false) return noEvidence();" }], expect: [/^A: stepOutcome: exit 0 whose evidence is missing/] },
  { name: "[seo-run moved] seo run: evidence written before the step started counts", patches: [{ file: LP, from: "else if (need && Math.max(...found.map((f) => f.mtimeMs)) < since - SLACK_MS) {", to: "else if (false) {" }], expect: [/^E: evidence older than the step's start/] },
  { name: "[seo-run moved] seo run: an empty file among the evidence matches is accepted", patches: [{ file: LP, from: "else if (empty.length) {", to: "else if (false) {" }], expect: [/^E: evidence that is empty/] },
  { name: "[seo-run moved] seo run: one older match fails an evidence glob (the newest must decide)", patches: [{ file: LP, from: "Math.max(...found.map((f) => f.mtimeMs)) < since - SLACK_MS", to: "Math.min(...found.map((f) => f.mtimeMs)) < since - SLACK_MS" }], expect: [/^E: a pattern with several matches/] },
  { name: "[seo-run moved] seo run: exit 3 or 4 without its prefix line is BLOCKED or SKIPPED, not FAILED", patches: [{ file: LP, from: "/^BLOCKED:/.test(ll) ? { outcome: \"blocked\", message: ll.replace(/^BLOCKED:\\s*/, \"\") } : { outcome: \"fail\", message: `exit 3 means", to: "/^BLOCKED:/.test(ll) ? { outcome: \"blocked\", message: ll.replace(/^BLOCKED:\\s*/, \"\") } : { outcome: \"blocked\", message: `exit 3 means" }, { file: LP, from: "/^SKIPPED:/.test(ll) ? { outcome: \"skipped\", message: ll.replace(/^SKIPPED:\\s*/, \"\") } : { outcome: \"fail\", message: `exit 4 means", to: "/^SKIPPED:/.test(ll) ? { outcome: \"skipped\", message: ll.replace(/^SKIPPED:\\s*/, \"\") } : { outcome: \"skipped\", message: `exit 4 means" }], expect: [/^A: stepOutcome: exit 3 without the BLOCKED line/, /^A: stepOutcome: exit 4 without the SKIPPED line/] },
  { name: "[seo-run moved] seo run: the steps are read in file order, not topological order", patches: [{ file: LP, from: "const [s] = left.splice(i, 1); placed.add(s.id); out.push(s);", to: "const [s] = left.splice(0, 1); placed.add(s.id); out.push(s);" }], expect: [/^O: a manifest listed backwards/] },
  { name: "[seo-run moved] seo run: an input newer than the evidence does not make a step stale", patches: [{ file: LP, from: "if (!newest || newest.mtimeMs - evidenceAt <= SLACK_MS) return null;", to: "if (true) return null;" }], expect: [/^L: inputNewer: an input 1 s newer/] },
  { name: "[adopt] maxAgeDays is not read", patches: [{ file: LP, from: "if (typeof step.maxAgeDays === \"number\" && now - newest > step.maxAgeDays * 86400000) return", to: "if (false) return" }], expect: [/^D3: evidence older than maxAgeDays/, /^D3: maxAgeDays 0/] },
  { name: "[adopt] a null maxAgeDays is a limit of 0", patches: [{ file: LP, from: "typeof step.maxAgeDays === \"number\" &&", to: "step.maxAgeDays !== undefined &&" }], expect: [/^D3: maxAgeDays null/] },
  { name: "[adopt] an approval compares write times only", patches: [{ file: LP, from: "const approved = step.needsPerson === true ? files.filter((f) => f.out) : [];", to: "const approved = [];" }], expect: [/^D3: a person approval whose input was saved again/] },
  { name: "[adopt] every step compares bytes", patches: [{ file: LP, from: "const approved = step.needsPerson === true ? files.filter((f) => f.out) : [];", to: "const approved = files.filter((f) => f.out);" }], expect: [/^D3: only an approval compares bytes/] },
  { name: "[adopt] any bytes count as the same", patches: [{ file: LP, from: "return fs.readFileSync(a).equals(fs.readFileSync(b));", to: "return true;" }], expect: [/^D3: a person approval whose newer input has other bytes/] },
  { name: "[adopt] a BLOCKED record is a result", patches: [{ file: LP, from: "if (mine.every((f) => blockedText(f.path, fs) !== null)) return", to: "if (false) return" }], expect: [/^D3: evidence that is only a BLOCKED record/, /^D3: notCurrent:/] },
  { name: "[adopt] one record among real files blocks the pattern", patches: [{ file: LP, from: "mine.every((f) => blockedText(f.path, fs) !== null)", to: "mine.some((f) => blockedText(f.path, fs) !== null)" }], expect: [/^D3: notCurrent:/] },
  { name: "[adopt] adoptStep does not ask notCurrent", patches: [{ file: LP, from: "if (nc) return refuse(nc.rule, nc.message, { notCurrent: true });", to: "if (false) return refuse(nc.rule, nc.message, { notCurrent: true });" }], expect: [/^D3: evidence older than maxAgeDays/, /^D3: evidence that is only a BLOCKED record/] },
  { name: "[approve] competitors-discover.mjs writes the owner's page under another name than the brief gives", patches: [{ file: "competitors-discover.mjs", from: 'outMd = path.join(ctx.rdir, "competitors-proposed.md")', to: 'outMd = path.join(ctx.rdir, "competitors-list.md")' }], expect: [/^M: approve-competitors' brief names/] },
  { name: "[nosite-key] a profile key maps to a made-up host folder", patches: [{ file: LP, from: "const slug = profileSlug(url), host = slug ?? hostOf(url);", to: "const slug = profileSlug(url), host = slug ? slug + \".test\" : hostOf(url);" }], expect: [/^K: makeVars on profile:demo/] },
  { name: "[nosite-key] {url} still holds the key", patches: [{ file: LP, from: "url: slug ? \"\" : url,", to: "url," }], expect: [/^K: makeVars on profile:demo/] },
  { name: "[nosite-key] a malformed profile key is read as a host", patches: [{ file: LP, from: "if (!m) throw new PipelineError(", to: "if (!m) return null; if (false) throw new PipelineError(" }], expect: [/^K: a malformed profile key/] },
  { name: "[nosite-key] a profile key named localhost is accepted", patches: [{ file: LP, from: "if (m[1] === \"localhost\") throw new PipelineError(", to: "if (false) throw new PipelineError(" }], expect: [/^K: a profile key whose slug is localhost/] },
  { name: "[nosite-key] locate puts the slug in another folder", patches: [{ file: "state.mjs", from: "path.join(cwd, \"site-checks\", slug)", to: "path.join(cwd, \"site-checks\", slug + \"-x\")" }], expect: [/^K: state\.mjs profile:demo/] },
  { name: "[nosite-key] a profile key is committed like a repo", patches: [{ file: "state.mjs", from: "loc.kind !== \"repo\" ? \"*\\n\"", to: "loc.kind === \"url\" ? \"*\\n\"" }], expect: [/^K: state\.mjs profile:demo/] },
  { name: "[nosite-key] a malformed profile word falls into the repo kind", patches: [{ file: "state.mjs", from: "if (!slug && /^profile:/i.test(String(target))) throw new Error(", to: "if (false) throw new Error(" }], expect: [/^K: state\.mjs refuses a word that starts profile:/] },
  { name: "[nosite-key] locate takes profile:localhost", patches: [{ file: "state.mjs", from: "if (slug === \"localhost\") throw new Error(", to: "if (false) throw new Error(" }], expect: [/^K: state\.mjs refuses profile:localhost/] },
  { name: "[nosite-key] {key} has no fallback to {url}", patches: [{ file: LP, from: "const v = k === \"key\" ? (vars?.key ?? vars?.url) : k === \"sitting\"", to: "const v = k === \"key\" ? vars?.key : k === \"sitting\"" }], expect: [/^E: \{key\} is \{url\}/] },
  { name: "[nosite-skip] skipWhen accepts any word", patches: [{ file: LP, from: "\"skipWhen\" in s && !(Array.isArray(s.skipWhen)", to: "\"skipWhen\" in s && false && !(Array.isArray(s.skipWhen)" }], expect: [/^V: a skipWhen that is a rule the engine does not know/, /^V: a skipWhen that is a bare string/, /^V: a skipWhen that is an empty list/] },
  { name: "[position] skipWhen may name a rule twice", patches: [{ file: LP, from: "new Set(s.skipWhen).size === s.skipWhen.length", to: "true" }], expect: [/^V: a skipWhen that names a rule twice/] },
  { name: "[nosite-skip] unlessSkipped may name an input the step lacks", patches: [{ file: LP, from: "Array.isArray(s.inputs) && s.inputs.includes(inp)", to: "true" }], expect: [/^V: an unlessSkipped that names an input/] },
  { name: "[nosite-skip] unlessSkipped may name a step without skipWhen", patches: [{ file: LP, from: "x.id === id && skipRules(x).length > 0", to: "x.id === id" }], expect: [/^V: an unlessSkipped that names a step/] },
  { name: "[stations] a station object may hold any key", patches: [{ file: LP, from: 'Object.keys(x).sort().join() !== "id,what"', to: "false" }], expect: [/^V: a station object with an extra key is refused/] },
  { name: "[work-browser] a work step may be heavy", patches: [{ file: LP, from: 'if (s.heavy === true) bad("work-browser", at,', to: 'if (false) bad("work-browser", at,' }], expect: [/^V: a work-browser step that is heavy is refused/] },
  { name: "[work-browser] a work step may hit nothing", patches: [{ file: LP, from: 'if (s.hits === "none") bad("work-browser", at,', to: 'if (false) bad("work-browser", at,' }], expect: [/^V: a work-browser step with hits none is refused/] },
  { name: "[work-browser] work is not a value of needsBrowser", patches: [{ file: LP, from: 'export const BROWSER = ["none", "headless", "owner", "work"];', to: 'export const BROWSER = ["none", "headless", "owner"];' }], expect: [/^V: needsBrowser work is accepted/, /^V: the real pipeline\.json is valid/] },
  { name: "[work-browser] a work step is a waiting step", patches: [{ file: LP, from: 'export const isWaiting = (s) => s.needsBrowser === "owner" ||', to: 'export const isWaiting = (s) => s.needsBrowser === "owner" || s.needsBrowser === "work" ||' }], expect: [/^V: needsBrowser work is accepted/, /^M: ai-ask runs scripts\/ai-ask-engine\.mjs/] },
  { name: "[station] a step may name no station", patches: [{ file: LP, from: 'if (!("station" in s)) bad("station", at,', to: 'if (false) bad("station", at,' }], expect: [/^V: a step with no station is refused/] },
  { name: "[station-order] a step may depend on a later station", patches: [{ file: LP, from: "if (rank.get(dep.station) > rank.get(s.station)) bad(", to: "if (false) bad(" }], expect: [/^V: a step that depends on a step of a later station is refused/] },
  { name: "[nosite-skip] the two keys are unknown to the validator", patches: [{ file: LP, from: "\"partialSettles\", \"skipWhen\", \"unlessSkipped\", \"station\", \"lane\", \"runsClaude\", \"optionalKeys\", \"skipWithoutKey\"", to: "\"partialSettles\", \"station\", \"lane\", \"runsClaude\", \"optionalKeys\", \"skipWithoutKey\"" }], expect: [/^V: the real pipeline\.json is valid/, /^S: start\.mjs audit-live in plan mode exits 0/] },
  { name: "[needs] the key is unknown to the validator", patches: [{ file: LP, from: "\"engines\", \"needs\", \"onDemand\", \"partialSettles\", \"skipWhen\"", to: "\"engines\", \"onDemand\", \"partialSettles\", \"skipWhen\"" }], expect: [/^V: needs is accepted/] },
  { name: "[needs] a needs of any shape is read", patches: [{ file: LP, from: "if (!isObj(s.needs) || Object.keys(s.needs).length === 0)", to: "if (Object.keys(s.needs).length === 0)" }], expect: [/^V: a needs that is not an object is refused/, /^V: a needs that is a list is refused/] },
  { name: "[needs] an empty needs is accepted", patches: [{ file: LP, from: "if (!isObj(s.needs) || Object.keys(s.needs).length === 0)", to: "if (!isObj(s.needs))" }], expect: [/^V: a needs with no key is refused/] },
  { name: "[needs] any key is a state key", patches: [{ file: LP, from: "if (!Object.hasOwn(STATE_KEYS, key)) bad(", to: "if (!Object.hasOwn(STATE_KEYS, key)) continue; else if (false) bad(" }], expect: [/^V: a needs with a key that is no state key is refused/] },
  { name: "[needs] a key that each object has is a state key", patches: [{ file: LP, from: "if (!Object.hasOwn(STATE_KEYS, key))", to: "if (!(key in STATE_KEYS))" }], expect: [/^V: a needs with a key that each object has is refused/] },
  { name: "[needs] any value is accepted", patches: [{ file: LP, from: "!values.every((x) => STATE_KEYS[key].includes(x))", to: "false" }], expect: [/^V: a needs with a value outside the values of its key is refused/, /^V: a needs with a value of another key is refused/, /^V: a needs with a value that is not text is refused/] },
  { name: "[approval-id] a step that signs may have any id", patches: [{ file: LP, from: "&& !/^(approve|confirm)-/.test(String(s.id))) bad(\"approval-id\"", to: "&& false) bad(\"approval-id\"" }], expect: [/^V: a step 'zq-sign' that runs scripts\/sign-by-rule.mjs/, /^V: a step 'zq-sign' that runs scripts\/approve.mjs/, /^V: a step 'zq-sign' that runs scripts\/confirm-profile.mjs/] },
  { name: "[needs] an empty list is accepted", patches: [{ file: LP, from: "!values.length || !values.every(", to: "!values.every(" }], expect: [/^V: a needs with an empty list is refused/] },
  { name: "[needs] only the first value of a list is checked", patches: [{ file: LP, from: "!values.every((x) => STATE_KEYS[key]", to: "!values.slice(0, 1).every((x) => STATE_KEYS[key]" }], expect: [/^V: a needs with one bad value in a list is refused/] },
  { name: "[needs] a need is always met", patches: [{ file: LP, from: "if (says && wanted.includes(have[key])) continue;", to: "continue;" }], expect: [/^N: a need that the state does not meet/, /^N: a key that the state does not hold/] },
  { name: "[needs] a key that the state does not hold is met", patches: [{ file: LP, from: "if (says && wanted.includes(have[key])) continue;", to: "if (!says || wanted.includes(have[key])) continue;" }], expect: [/^N: a key that the state does not hold is not met/] },
  { name: "[needs] only the first value of a list meets a need", patches: [{ file: LP, from: "wanted.includes(have[key])", to: "wanted[0] === have[key]" }], expect: [/^N: a need is met by its one value and by a value of its list/] },
  { name: "[needs] needsMet does not read skipWhen", patches: [{ file: LP, from: "if (rule) return { met: false", to: "if (false) return { met: false" }], expect: [/^N: skipWhen site-none keeps its old meaning/, /^N: a step with both keys/, /^N: skipWhen not-local/, /^N: skipWhen profile-none/, /^N: a list of rules/] },
  { name: "[needs] the needs are asked before skipWhen", patches: [{ file: LP, from: "  if (rule) return { met: false, reason: rule === \"site-none\" ? \"the client has no site (site: none)\" : RULE_TEXT[rule] };\n", to: "" }, { file: LP, from: "  return { met: true };\n", to: "  if (rule) return { met: false, reason: rule === \"site-none\" ? \"the client has no site (site: none)\" : RULE_TEXT[rule] };\n  return { met: true };\n" }], expect: [/^N: a step with both keys/] },
  { name: "[position] needsMet does not read the position", patches: [{ file: LP, from: "rulesOf(have.position).fired", to: "[]" }], expect: [/^N: skipWhen not-local/, /^N: skipWhen profile-none/, /^N: a list of rules/] },
  { name: "[position] needsMet forgets the old state.site none", patches: [{ file: LP, from: "if (have.site === \"none\" && !fired.includes(\"site-none\")) fired.push(\"site-none\");", to: "/* off */" }], expect: [/^N: skipWhen site-none keeps its old meaning/, /^N: a step with both keys/] },
  // via "u": only the read part of U runs, on a COPY of the manifest (m.manifest edits a structuredClone; the real pipeline.json is never written)
  { name: "[gap-floor] 3000 back in the authority-anchors args", via: "u", manifest: (m) => { m.steps.find((x) => x.id === "authority-anchors").args.push("--gap-ms", "3000"); }, patches: [], expect: [/^U: authority-anchors: its --gap-ms 3000 is not below the minimum/] },
  { name: "[gap-floor] a collect step names a family no module knows", via: "u", manifest: (m) => { const a = m.steps.find((x) => x.id === "collect-demand").args; a[a.indexOf("demand")] = "nofamily"; }, patches: [], expect: [/^U: collect-demand: every flag and word of its args is known to capture-collect\.mjs/] },
  { name: "[gap-floor] the word check reads only the script's own file", via: "u", manifest: () => {}, patches: [{ file: "test-pipeline.mjs", from: " && !importsKnow(w2, file, sdir" + "));", to: ");" }], expect: [/^U: collect-demand: every flag and word/, /^U: collect-serp: every flag and word/, /^U: collect-trends: every flag and word/, /^U: collect-social: every flag and word/, /^U: collect-ads: every flag and word/, /^U: collect-index: every flag and word/] },
  { name: "[gap-floor] a comment of an imported module names a word", via: "u", manifest: () => {}, patches: [{ file: "test-pipeline.mjs", from: "function stripComments" + "(code) {", to: "function stripComments" + "(code) { return code;" }], expect: [/^U: a word found only in a comment of an imported module is NOT known/] },
  { name: "[grid-home] local-grid-import takes --cwd {skill} again", via: "g3", manifest: (m) => { const a = m.steps.find((x) => x.id === "local-grid-import").args; a[a.indexOf("--cwd") + 1] = "{skill}"; }, patches: [], expect: [/^GRID-HOME G3:/] },
  { name: "[index-half] the index folder is evidence again", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "capture-collect").evidence.push("{pewp}/captures/index/"); }, patches: [], expect: [/^E: capture-collect with captures\/serp\/ written/, /^D2: an index-off capture-collect/, /^M: the collector's one capture step is as built/] },
  { name: "[index-half] the index folder is no output of capture-collect nor input of index-import", via: "g3", manifest: (m) => { const rm = (a) => { const i = a.indexOf("{pewp}/captures/index/"); if (i >= 0) a.splice(i, 1); }; rm(m.steps.find((x) => x.id === "capture-collect").outputs); rm(m.steps.find((x) => x.id === "index-import").inputs); }, patches: [], expect: [/^D2: an index-off capture-collect/, /^M: the collector's one capture step is as built/] },
  { name: "[rdh] collect-reviews evidence names citations.json again", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "collect-reviews").evidence = ["{pewp}/captures/reputation/", "{pewp}/captures/local/citations.json"]; }, patches: [], expect: [/^reviews: a not-local run/] },
  { name: "[rdh] collect-reviews outputs name citations.json again", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "collect-reviews").outputs = ["{pewp}/captures/reputation/", "{pewp}/captures/local/citations.json"]; }, patches: [], expect: [/^reviews: a not-local collect-reviews with reputation/] },
  { name: "datedAt takes the file's date, not the older of the two [adopt-dated]", patches: [{ file: LP, from: "for (const { t } of dates) if (t < ms) ms = t;", to: "for (const { t } of dates) if (false) ms = t;" }], expect: [/^D4a:/, /^D4e:/] },
  { name: "a file with no dated field is not refused [adopt-dated]", patches: [{ file: LP, from: "if (Number.isNaN(t)) return { rule: \"undated\"", to: "if (false) return { rule: \"undated\"" }], expect: [/^D4c:/] },
  { name: "a date in the future is not refused [adopt-dated]", patches: [{ file: LP, from: "if (t - now > SLACK_MS) return { rule: \"dated-future\"", to: "if (false) return { rule: \"dated-future\"" }], expect: [/^D4d:/] },
  { name: "a date after its file is not refused [adopt-dated]", patches: [{ file: LP, from: "if (t - f.mtimeMs > SLACK_MS) return { rule: \"dated-after-file\"", to: "if (false) return { rule: \"dated-after-file\"" }], expect: [/^D4b:/] },
  { name: "an adopted step is dated by the mtime again [adopt-dated]", patches: [{ file: LP, from: "at: iso(datedAt(step, state.files, { now, fs }).ms)", to: "at: iso(Math.max(...state.files.map((f) => f.mtimeMs)))" }], expect: [/^D4e:/] },
  // via "g3": the manifest is copied, edited and read by scenarios(); [approval-parity] rows are the P: rows of approvalParityRows
  { name: "[approval-parity] business-definition.md dropped from approve-business again", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "approve-business").inputs = ["{pewp}/business.json"]; }, patches: [], expect: [/^P: approve-business:/] },
  { name: "[approval-parity] a listed ITERATE_ONLY stage joins the manifest", via: "g3", manifest: (m) => { m.steps.push({ ...structuredClone(m.steps.find((x) => x.id === "approve-seeds")), id: "approve-proposals-plan", inputs: ["{pewp}/plan/sitemap.json"] }); }, patches: [], expect: [/^P: ITERATE_ONLY approve-proposals-plan/] },
  { name: "[approval-parity] approve-plan asks a person again (N3)", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "approve-plan").needsPerson = true; }, patches: [], expect: [/^M: approve-plan is signed by the written rule/] },
  { name: "[approval-parity] approve-plan drops approved/targets.json from its inputs (N4)", via: "g3", manifest: (m) => { const a = m.steps.find((x) => x.id === "approve-plan"); a.inputs = a.inputs.filter((i) => i !== "{pewp}/approved/targets.json"); }, patches: [], expect: [/^P: approve-plan: pipeline.json inputs equal/] },
  { name: "[approval-parity] approve-targets asks a person again (N1)", via: "g3", manifest: (m) => { m.steps.find((x) => x.id === "approve-targets").needsPerson = true; }, patches: [], expect: [/^M: approve-targets is signed by the written rule/] },
  { name: "[approval-parity] a new approve step is on one side only", via: "g3", manifest: (m) => { m.steps.push({ ...structuredClone(m.steps.find((x) => x.id === "approve-seeds")), id: "approve-zzz" }); }, patches: [], expect: [/^P: approve-zzz is on one side only/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-pipeline.mjs [--scripts <dir>] [--no-mutants] [--no-scripts] [--mutant <name part>]"); process.exit(0); }
  // --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): count each patch's "from" in its file, as the loop below does; starts nothing
  if (A.includes("--targets-only")) {
    let missing = 0;
    for (const mu of MUTANTS) for (const p of mu.patches || []) {
      let src = ""; try { src = fs.readFileSync(path.join(scriptsDir, p.file), "utf8"); } catch { /* counted as 0 times */ }
      const count = src.split(p.from).length - 1;
      if (count !== 1) { missing++; console.log(`MUTANT TARGET MISSING: ${mu.name} (test-pipeline.mjs): ${p.file} found ${count} times`); break; }
    }
    console.log(`TARGETS-ONLY test-pipeline.mjs: ${MUTANTS.length} mutants, ${missing} missing`);
    process.exit(missing ? 1 : 0);
  }
  const t0 = Date.now();
  const main = await scenarios(scriptsDir);
  for (const r of main) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.note ? `\n     [${r.note}]` : ""}${r.ok ? "" : `\n     ${r.detail}`}`);
  let failed = main.filter((r) => !r.ok).length; const mainFailed = failed; let caught = 0, ran = 0;
  console.log(failed ? `PIPELINE TEST FAIL: ${failed} of ${main.length}` : `PIPELINE TEST PASS: ${main.length} of ${main.length}`);
  if (!failed && !A.includes("--no-mutants")) {
    console.log("\nWatched-fail mutants (each must turn the named assertions red; the unmutated tree is green above):");
    for (const mu of MUTANTS.filter((m) => !opt("--mutant") || m.name.includes(opt("--mutant")))) {
      ran++;
      const mdir = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-pipeline-mutant-"));
      const sdir = path.join(mdir, "scripts");
      for (let t = 0; ; t++) { try { fs.mkdirSync(sdir, { recursive: true }); fs.cpSync(scriptsDir, sdir, { recursive: true }); if (fs.existsSync(path.join(scriptsDir, "..", "schemas"))) fs.cpSync(path.join(scriptsDir, "..", "schemas"), path.join(mdir, "schemas"), { recursive: true }); break; } catch (e) { if (t >= 4) throw e; } }
      let applied = true;
      for (const p of mu.patches) {
        const target = path.join(sdir, p.file), src = fs.readFileSync(target, "utf8"), count = src.split(p.from).length - 1;
        if (count !== 1) { console.log(`FAIL mutant "${mu.name}": patch target found ${count} times in ${p.file} (the patch did not apply)`); failed++; applied = false; break; }
        fs.writeFileSync(target, src.replace(p.from, () => p.to));
      }
      if (!applied) { fs.rmSync(mdir, { recursive: true, force: true, maxRetries: 5 }); continue; }
      let res;
      try {
        if (mu.via === "u") { const mod = await import(pathToFileURL(path.join(sdir, "test-pipeline.mjs")).href + "?" + Math.random()); const m2 = JSON.parse(fs.readFileSync(PIPE, "utf8")); mu.manifest(m2); res = await mod.uReadRows(sdir, m2, scriptsDir); } else if (mu.via === "g3") { const m3 = JSON.parse(fs.readFileSync(PIPE, "utf8")); mu.manifest(m3); const pf = path.join(mdir, "pipeline.json"); fs.writeFileSync(pf, JSON.stringify(m3)); res = await scenarios(sdir, pf); } else res = await scenarios(sdir);
      } catch (e) { res = [{ name: `crashed: ${e.message}`, ok: false }]; }
      const red = res.filter((r) => !r.ok);
      const missing = mu.expect.filter((re) => !red.some((r) => re.test(r.name)));
      const ok = red.length > 0 && !missing.length;
      if (ok) caught++; else failed++;
      console.log(`${ok ? "RED (caught)" : "FAIL (survived)"} ${mu.name}: ${red.length} assertion(s) red${red.length ? ` e.g. "${red[0].name.slice(0, 80)}"` : ""}${missing.length ? `; expected red but green: ${missing.map(String).join(" ")}` : ""}`);
      fs.rmSync(mdir, { recursive: true, force: true, maxRetries: 5 });
    }
    console.log(failed ? `MUTANTS FAIL: ${caught} of ${ran} caught` : `MUTANTS PASS: ${caught} of ${ran} caught`);
  }
  if (A.includes("--json")) console.log(JSON.stringify({ suite: "pipeline", ok: !failed, assertions: { total: main.length, failed: mainFailed }, mutants: ran ? { ran, caught, failed: ran - caught } : null, wallMs: Date.now() - t0 }));
  process.exit(failed ? 1 : 0);
}
