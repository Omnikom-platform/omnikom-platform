// Usage: node ci-tests.mjs [--list long] [--mutants [--shard i/n | --file NAME ...]] [--scripts <dir>]
// --file NAME (repeatable, only with --mutants, not with --shard): start only the named entries, in list order, each with its own mutants words
// (CI-DIET B2b-1: a landing runs the seeded faults of the tests its change reaches). A NAME that is not in the list is a STOP (exit 1, nothing
// started); an entry whose mutants list is empty is skipped with one line saying so.
// --slice NAME j/s (repeatable, only with --file NAME; UNIFY fix-auditmutants2): NAME is started once per --slice, each time with its mutants words plus
// --mutant-slice j/s (the test runs only its mutants at index x with x mod s = j - 1); the ci.yml matrix "audit engine mutants part k of 18" cuts a
// file too slow for one runner this way (tools/omnikom-cli/lib/select.mjs planSkillParts). A --slice whose NAME has no --file, or a bad j/s, is a wrong argument.
// Runs the tests of this skill that GitHub runs: the list is <dir>/ci-tests.json, every test is <dir>/<file>. <dir> defaults to
// this file's own folder. GitHub (full.yml) starts it in the jobs "search skill (tests)" (no argument: the tests), "search skill long tests" (--list long) and the five jobs "search skill mutants,
// shard i of 5" (--mutants --shard i/5: each test's seeded faults) and "search skill long mutants". Every listed test is started, one after another, each as a
// child (the same node, 256 MB), even when an earlier one was red; only exit code 0 is green.
// --shard i/n (whole numbers, 1 <= i <= n; only with --mutants, once): the entry at index x of the list (0-based) belongs to shard (x mod n) + 1 when no entry has a weight (see WEIGHT-SPLIT below for the rule with weights)
// and a shard starts only its own entries, in list order; GitHub runs the five jobs "search skill mutants, shard i of 5" (CI-SHARD, 2026-11-28). The first line names the shard and its entry count, the last line counts the shard's own
// entries and names it ("ci-tests: 14 of 15 green [shard 2 of 5]"); a shard with no entry (n larger than the list) is a STOP. Without --shard
// every entry is started. An entry may carry weight (seconds, a positive whole number, default 20): see WEIGHT-SPLIT below. The checks of the list below run for every shard. A list that is missing, not JSON,
// empty, wrongly formed, with a repeated name or naming a file that is not there is a STOP: exit 1, no test started.
// --list long (2026-12-07, WIRE-32): the list is <dir>/ci-tests-long.json (the slow tests, run by full.yml only); the same checks run on it, and a file named in both
// lists is a STOP.
// A test-*.mjs in <dir> that is in neither list nor on tools/omnikom-cli/no-test.tsv is a STOP naming it (it would never run on GitHub).
// The rule for the list: a test goes in only when it has been seen green, with its seeded faults, on GitHub's runner.
// Every test is started with --import netguard-import.mjs (TEST-PRELOAD, 2026-12-11): no outside program, no US-exit or debug-Edge socket, no internet.
// Exit 0 = every listed test green; 1 = a red test or a STOP; 2 = a wrong argument.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
let mutantsMode = false;
let shard = null;
const files = [];
const slices = [];
let dir = here;
let listName = "ci-tests.json";
const usage = () => { console.log("Usage: node ci-tests.mjs [--list long] [--mutants [--shard i/n | --file NAME ... [--slice NAME j/s ...]]] [--scripts <dir>]"); process.exit(2); };
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--mutants") mutantsMode = true;
  else if (args[i] === "--file" && i + 1 < args.length) files.push(args[++i]);
  else if (args[i] === "--slice" && i + 2 < args.length) {
    const sm = /^([1-9]\d*)\/([1-9]\d*)$/.exec(args[i + 2]);
    if (!sm || +sm[1] > +sm[2]) usage();
    slices.push({ file: args[i + 1], part: args[i + 2] }); i += 2;
  }
  else if (args[i] === "--list" && args[i + 1] === "long") { listName = "ci-tests-long.json"; i++; }
  else if (args[i] === "--scripts" && i + 1 < args.length) dir = path.resolve(args[++i]);
  else if (args[i] === "--shard" && i + 1 < args.length && shard === null) {
    const m = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(args[++i]);
    if (!m || Number(m[1]) > Number(m[2])) usage();
    shard = { i: Number(m[1]), n: Number(m[2]) };
  }
  else usage();
}
if (shard && !mutantsMode) usage();
if (files.length && (!mutantsMode || shard)) usage();
if (slices.some((s) => !files.includes(s.file))) usage();
const stop = (msg) => { console.log(msg); process.exit(1); };
const NAME = /^test-[a-z0-9-]+\.mjs$/;
const strings = (a) => Array.isArray(a) && a.every((w) => typeof w === "string");

const listFile = path.join(dir, listName);
if (!fs.existsSync(listFile)) stop(`STOP: the list ${listFile} is missing`);
let list;
try { list = JSON.parse(fs.readFileSync(listFile, "utf8")); } catch (e) { stop(`STOP: the list is not JSON (${e.message})`); }
if (!Array.isArray(list) || list.length === 0) stop("STOP: the list is not a non-empty array");
const seen = new Set();
list.forEach((e, i) => {
  if (!e || typeof e !== "object") stop(`STOP: entry ${i + 1} is not an object`);
  if (typeof e.file !== "string" || !NAME.test(e.file)) stop(`STOP: entry ${i + 1} has no file that is a plain test file name`);
  if (!strings(e.plain) || !strings(e.mutants)) stop(`STOP: ${e.file} needs plain and mutants as arrays of strings`);
  if (seen.has(e.file)) stop(`STOP: ${e.file} is listed twice`);
  seen.add(e.file);
  if ("weight" in e && !(Number.isInteger(e.weight) && e.weight > 0)) stop(`STOP: ${e.file} has a weight that is not a positive whole number of seconds`);
});
// a file in both lists would run twice: STOP
const otherFile = path.join(dir, listName === "ci-tests.json" ? "ci-tests-long.json" : "ci-tests.json");
const other = new Set();
if (fs.existsSync(otherFile)) {
  try { for (const e of JSON.parse(fs.readFileSync(otherFile, "utf8"))) if (e && typeof e.file === "string") other.add(e.file); } catch { /* the other list is checked when it is the one run */ }
}
for (const e of list) {
  if (other.has(e.file)) stop(`STOP: ${e.file} is in both ci-tests.json and ci-tests-long.json`);
}
// WEIGHT-SPLIT (2026-12-10): an entry may carry weight (seconds, default 20). With any weight in the list the entries go heaviest first,
// each to the shard with the least load so far (ties: the lower shard, then the lower list index); with none, entry x goes to shard (x mod n) + 1.
// Each shard runs its own entries in list order.
const WEIGHTED = list.some((e) => "weight" in e);
const owners = [];
if (shard) {
  const load = Array(shard.n).fill(0);
  const order = list.map((e, x) => x);
  if (WEIGHTED) order.sort((p, q) => (list[q].weight ?? 20) - (list[p].weight ?? 20) || p - q);
  order.forEach((x, k) => {
    const s = WEIGHTED ? load.indexOf(Math.min(...load)) : x % shard.n;
    owners[x] = s; load[s] += list[x].weight ?? 20;
  });
  shard.load = load[shard.i - 1];
}
let mine = shard ? list.filter((e, x) => owners[x] === shard.i - 1) : list;
for (const e of list) {
  if (!fs.existsSync(path.join(dir, e.file))) stop(`STOP: ${e.file} is listed but is not in ${dir}`);
}

// a test file in this folder that no list names is a STOP: it would never run on GitHub (2026-12-07, WIRE-32)
const longFile = path.join(dir, "ci-tests-long.json");
const noTest = new Set();
try { for (const l of fs.readFileSync(path.join(dir, "..", "..", "..", "tools", "omnikom-cli", "no-test.tsv"), "utf8").split(/\r?\n/)) { const p = l.split("\t")[0].trim(); if (p && !p.startsWith("#")) noTest.add(p); } } catch { /* no no-test.tsv above this folder: no row */ }
const longNames = new Set();
try { for (const e of JSON.parse(fs.readFileSync(longFile, "utf8"))) if (e && typeof e.file === "string") longNames.add(e.file); } catch { /* no long list, or it is checked when it is the one run */ }
const unlisted = fs.readdirSync(dir).filter((n) => NAME.test(n) && !seen.has(n) && !other.has(n) && !longNames.has(n) && !noTest.has(path.relative(path.join(dir, "..", "..", ".."), path.join(dir, n)).split(path.sep).join("/")));
if (unlisted.length) stop(`STOP: ${unlisted.join(", ")} ${unlisted.length === 1 ? "is a test" : "are tests"} in ${dir} that no list runs (ci-tests.json, ci-tests-long.json or no-test.tsv)`);

if (files.length) {
  for (const f of files) if (!seen.has(f)) stop(`STOP: --file ${f} is not in the list`);
  mine = list.filter((e) => files.includes(e.file));
  for (const e of mine.filter((x) => x.mutants.length === 0)) console.log(`ci-tests: ${e.file} has no seeded faults in the list, skipped`);
  mine = mine.filter((e) => e.mutants.length > 0);
  // each --slice of an entry is its own start, with --mutant-slice j/s after its mutants words
  mine = mine.flatMap((e) => { const own = slices.filter((s) => s.file === e.file); return own.length ? own.map((s) => ({ ...e, mutants: [...e.mutants, "--mutant-slice", s.part] })) : [e]; });
}

if (shard && mine.length === 0) stop(`STOP: shard ${shard.i} of ${shard.n} has no entry (the list has ${list.length})`);
if (shard) console.log(`ci-tests: shard ${shard.i} of ${shard.n} runs ${mine.length} of ${list.length} entries`);
if (shard && WEIGHTED) console.log(`ci-tests: shard ${shard.i} of ${shard.n} weight ${shard.load} s (about ${Math.round(shard.load / 60)} min)`);

const red = [];
for (const e of mine) {
  const words = mutantsMode ? e.mutants : e.plain;
  console.log(["ci-tests:", e.file, ...words].join(" "));
  const r = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(here, "netguard-import.mjs")).href, "--max-old-space-size=256", path.join(dir, e.file), ...words], { stdio: "inherit" }); // no-timeout: the seeded faults take minutes; the job's own timeout-minutes ends a hang
  const green = r.status === 0;
  if (!green) red.push(e.file);
}
const g = mine.length - red.length;
console.log(`ci-tests: ${g} of ${mine.length} green${red.length ? "; RED: " + red.join(", ") : ""}${shard ? ` [shard ${shard.i} of ${shard.n}]` : ""}`);
process.exit(red.length ? 1 : 0);
