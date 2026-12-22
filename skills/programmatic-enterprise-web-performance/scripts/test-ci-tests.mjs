// Usage: node test-ci-tests.mjs [--scripts <dir>] [--ci-yml <file>] [--full-yml <file>] [--ruleset <file>] [--seo-doc <file>] [--quiet] [--mutants] [--only <id>] [--mutant-slice j/s] [--list-mutants]
// Test of ci-tests.mjs (the runner of the skill's tests that GitHub runs, list: ci-tests.json).
// Every case makes a temporary folder with STUB tests it writes itself and a list, and starts the runner on that folder with
// --scripts. The real list is only READ (case 6), never run: running it would start this test again, without end.
// --mutants: watched-fail. Copies the skill, breaks one thing at a time in ci-tests.mjs, runs this test against the copy and
//   requires the named case to go red (green = the case measures nothing, or the patch never applied; a `from` that occurs
//   anywhere but once is refused).
// Case 7 reads .github/workflows/full.yml (default: the one two folders above the skill; --full-yml names another) as text: one matrix entry runs the plain
// ci-tests.mjs ("search skill (tests)", no mutants), six entries written out run ci-tests.mjs --mutants --shard i/6 (i = 1 to 6; 5 to 6 on 2026-12-21, UNIFY fix bingb, run 50774891682: shard 4 hit its limit at the measured weights; 3 to 4 on 2026-12-10, NIGHTLY-MUTANTS; 4 to 5 on 2026-12-12, BROWSE-CIRED2), equal but for
// the shard number, each with timeout-minutes 40 or more (2026-11-28, CI-SHARD). Case 11 reads .github/master-ruleset.json (--ruleset names another) and ci.yml (--ci-yml):
// the five job names are required checks and the old name "search skill (tests and mutants)" is gone. Cases 8 to 10 run the runner's --shard on
// stub tests (case 10: the real ci-tests.json too): every entry is started by exactly one of the shards 1/3, 2/3, 3/3.
// Exit 0 = all pass.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : here);
const quiet = args.includes("--quiet");
const skill = path.dirname(dir);
const ciYml = path.resolve(args.includes("--ci-yml") ? args[args.indexOf("--ci-yml") + 1] : path.join(skill, "..", "..", ".github", "workflows", "ci.yml"));
const fullYml = path.resolve(args.includes("--full-yml") ? args[args.indexOf("--full-yml") + 1] : path.join(skill, "..", "..", ".github", "workflows", "full.yml"));
const seoDoc = path.resolve(args.includes("--seo-doc") ? args[args.indexOf("--seo-doc") + 1] : path.join(skill, "..", "..", "docs", "departments", "seo-and-audits.md"));
const rulesetFile = path.resolve(args.includes("--ruleset") ? args[args.indexOf("--ruleset") + 1] : path.join(skill, "..", "..", ".github", "master-ruleset.json"));

// ---------------------------------------------------------------- mutants
if (args.includes("--mutants")) {
  const MUT = [
    { id: "red-child-counted-green", file: "ci-tests.mjs", from: "const green = r.status === 0;", to: "const green = true;", red: "case 2:" },
    { id: "missing-file-skipped", file: "ci-tests.mjs", from: 'if (!fs.existsSync(path.join(dir, e.file))) stop(`STOP: ${e.file} is listed but is not in ${dir}`);', to: "", red: "case 4:" },
    { id: "stops-at-first-red", file: "ci-tests.mjs", from: "if (!green) red.push(e.file);", to: "if (!green) { red.push(e.file); break; }", red: "case 2:" },
    { id: "mutants-words-not-passed", file: "ci-tests.mjs", from: "const words = mutantsMode ? e.mutants : e.plain;", to: "const words = e.plain;", red: "case 3:" },
    { id: "name-pattern-unchecked", file: "ci-tests.mjs", from: "if (typeof e.file !== \"string\" || !NAME.test(e.file)) stop(`STOP: entry ${i + 1} has no file that is a plain test file name`);", to: "", red: "case 5:" },
    { id: "file-starts-every-entry", file: "ci-tests.mjs", from: "mine = list.filter((e) => files.includes(e.file));", to: "mine = list;", red: "case 18:" },
    { id: "file-unknown-name-ignored", file: "ci-tests.mjs", from: "if (!seen.has(f)) stop(", to: "if (false) stop(", red: "case 20:" },
    { id: "file-empty-mutants-started", file: "ci-tests.mjs", from: "mine = mine.filter((e) => e.mutants.length > 0);", to: "", red: "case 19:" },
    { id: "file-without-mutants-accepted", file: "ci-tests.mjs", from: "if (files.length && (!mutantsMode || shard)) usage();", to: "", red: "case 21:" },
    { id: "shard-i-over-n-accepted",file: "ci-tests.mjs",from: " || Number(m[1]) > Number(m[2])",to: "",red: "case 9:" },
    { id: "shard-twice-accepted",file: "ci-tests.mjs",from: " && shard === null",to: "",red: "case 9:" },
    { id: "shard-without-mutants-accepted",file: "ci-tests.mjs",from: "if (shard && !mutantsMode) usage();",to: "",red: "case 9:" },
    { id: "shard-zero-accepted",file: "ci-tests.mjs",from: "/^([1-9][0-9]*)\\/([1-9][0-9]*)$/",to: "/^([0-9]+)\\/([0-9]+)$/",red: "case 9:" },
    { id: "empty-shard-green",file: "ci-tests.mjs",from: "if (shard && mine.length === 0) stop(",to: "if (false) stop(",red: "case 8:" },
    { id: "shard-first-line-missing",file: "ci-tests.mjs",from: "if (shard) console.log(",to: "if (false) console.log(",red: "case 8:" },
    { id: "last-line-counts-whole-list",file: "ci-tests.mjs",from: "${g} of ${mine.length} green",to: "${g} of ${list.length} green",red: "case 8:" },
    { id: "last-line-names-no-shard",file: "ci-tests.mjs",from: "${shard ? ` [shard ${shard.i} of ${shard.n}]` : \"\"}",to: "",red: "case 8:" },
    { id: "no-shard-runs-first-only",file: "ci-tests.mjs",from: "shard.i - 1) : list;",to: "shard.i - 1) : list.slice(0, 1);",red: "case 8:" },
    { id: "stop-only-for-own-entries",file: "ci-tests.mjs",from: "for (const e of list) {\n  if (!fs.existsSync(",to: "for (const e of mine) {\n  if (!fs.existsSync(",red: "case 8:" },
    { id: "shard-entry-in-two",file: "ci-tests.mjs",from: "owners[x] === shard.i - 1)",to: "x % shard.n === shard.i - 1 || x === 0)",red: "case 10:" },
    { id: "shard-entry-in-none",file: "ci-tests.mjs",from: "owners[x] === shard.i - 1)",to: "x % shard.n === shard.i - 1 && x !== 0)",red: "case 10:" },
    { id: "shard-runs-whole-list",file: "ci-tests.mjs",from: "owners[x] === shard.i - 1)",to: "(shard.i === 1 || owners[x] === shard.i - 1))",red: "case 10:" },
    { id: "shard-off-by-one",file: "ci-tests.mjs",from: "owners[x] === shard.i - 1)",to: "owners[x] === shard.i)",red: "case 10:" },
    { id: "full-yml-shard-job-missing",file: "full.yml",full: true,from: "name: search skill mutants, shard 6 of 6\n",to: "name: search skill mutants, shard 6 of 7\n",red: "case 7:" },
    { id: "full-yml-shard-names-other-shard",file: "full.yml",full: true,from: "ci-tests.mjs --mutants --shard 3/6\n",to: "ci-tests.mjs --mutants --shard 2/6\n",red: "case 7:" },
    { id: "full-yml-shard-names-other-n",file: "full.yml",full: true,from: "ci-tests.mjs --mutants --shard 1/6\n",to: "ci-tests.mjs --mutants --shard 1/7\n",red: "case 7:" },
    { id: "full-yml-shards-differ-timeout",file: "full.yml",full: true,from: "search skill mutants, shard 2 of 6\n            timeout: 50\n",to: "search skill mutants, shard 2 of 6\n            timeout: 45\n",red: "case 7:" },
    { id: "full-yml-shard-timeout-under-margin",file: "full.yml",full: true,from: "search skill mutants, shard 1 of 6\n            timeout: 50\n",to: "search skill mutants, shard 1 of 6\n            timeout: 40\n",red: "case 16:" },
    { id: "full-yml-shards-differ-deno",file: "full.yml",full: true,from: "search skill mutants, shard 3 of 6\n            timeout: 50\n            deno: false\n",to: "search skill mutants, shard 3 of 6\n            timeout: 50\n            deno: true\n",red: "case 7:" },
    { id: "full-yml-tests-entry-runs-mutants",file: "full.yml",full: true,from: "              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs\n",to: "              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs\n              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs --mutants\n",red: "case 7:" },
    { id: "full-yml-long-mutants-entry-runs-short-list",file: "full.yml",full: true,from: "ci-tests.mjs --list long --mutants\n",to: "ci-tests.mjs --mutants\n",red: "case 7:" },
    { id: "full-yml-matrix-name-removed",file: "full.yml",full: true,from: "  mutants:\n    name: \"full: ${{ matrix.name }}\"\n",to: "  mutants:\n    name: mutants\n",red: "case 7:" },
    { id: "ci-yml-search-shard-back",file: "ci.yml",yml: true,from: "jobs:\n",to: "jobs:\n  search-skill-mutants:\n    name: search skill mutants, shard 1 of 6\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo shard\n",red: "case 7:" },
    { id: "full-yml-shard-duplicated",file: "full.yml",full: true,from: "          - id: search-skill-mutants-3\n            # owner: seo-and-audits\n            name: search skill mutants, shard 3 of 6\n            timeout: 50\n            deno: false\n            postgres: false\n            command: |\n              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs --mutants --shard 3/6\n",to: "          - id: search-skill-mutants-3\n            # owner: seo-and-audits\n            name: search skill mutants, shard 3 of 6\n            timeout: 50\n            deno: false\n            postgres: false\n            command: |\n              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs --mutants --shard 3/6\n          - id: search-skill-mutants-3b\n            # owner: seo-and-audits\n            name: search skill mutants, shard 3 of 6\n            timeout: 50\n            deno: false\n            postgres: false\n            command: |\n              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs --mutants --shard 3/6\n",red: "case 7:" },
    { id: "ruleset-gets-search-tests-name",file: "master-ruleset.json",rs: true,from: "          { \"context\": \"platform CLI (unit tests; full suite when the change reaches it)\", \"integration_id\": 15368 },\n",to: "          { \"context\": \"search skill (tests)\", \"integration_id\": 15368 },\n          { \"context\": \"platform CLI (unit tests; full suite when the change reaches it)\", \"integration_id\": 15368 },\n",red: "case 11:" },
    { id: "ruleset-gets-a-shard-name",file: "master-ruleset.json",rs: true,from: "          { \"context\": \"platform CLI (unit tests; full suite when the change reaches it)\", \"integration_id\": 15368 },\n",to: "          { \"context\": \"search skill mutants, shard 1 of 4\", \"integration_id\": 15368 },\n          { \"context\": \"platform CLI (unit tests; full suite when the change reaches it)\", \"integration_id\": 15368 },\n",red: "case 11:" },
    { id: "full-yml-key-on-mutants-step",file: "full.yml",full: true,from: "      - name: The entry's commands (unchanged from the old ci.yml job)\n        run: ${{ matrix.command }}\n\n  reports-g-mutants:",to: "      - name: The entry's commands (unchanged from the old ci.yml job)\n        env:\n          CLIENT_NAMES_GUARD_KEY: ${{ secrets.CLIENT_NAMES_GUARD_KEY }}\n        run: ${{ matrix.command }}\n\n  reports-g-mutants:",red: "case 13:" },
    { id: "full-yml-key-step-runs-every-entry",file: "full.yml",full: true,from: "        if: matrix.id == 'search_skill'\n",to: "",red: "case 13:" },
    { id: "full-yml-generic-step-lost-its-if",file: "full.yml",full: true,from: "        if: matrix.id != 'search_skill'\n",to: "",red: "case 13:" },
    { id: "ci-yml-audit-step-lost-the-key",file: "ci.yml",yml: true,from: "        env:\n          CLIENT_NAMES_GUARD_KEY: ${{ secrets.CLIENT_NAMES_GUARD_KEY }}\n        run: node tools/omnikom-cli/omnikom.mjs test --changed --group audit\n",to: "        run: node tools/omnikom-cli/omnikom.mjs test --changed --group audit\n",red: "case 13:" },
    { id: "ci-yml-key-on-the-dashboard-step",file: "ci.yml",yml: true,from: "        run: node tools/omnikom-cli/omnikom.mjs test --changed --group dashboard\n",to: "        env:\n          CLIENT_NAMES_GUARD_KEY: ${{ secrets.CLIENT_NAMES_GUARD_KEY }}\n        run: node tools/omnikom-cli/omnikom.mjs test --changed --group dashboard\n",red: "case 13:" },
    { id: "full-yml-key-lost-from-search-step",file: "full.yml",full: true,from: "        env:\n          CLIENT_NAMES_GUARD_KEY: ${{ secrets.CLIENT_NAMES_GUARD_KEY }}\n        run: ${{ matrix.command }}\n\n  mutants:",to: "        run: ${{ matrix.command }}\n\n  mutants:",red: "case 13:" },
    { id: "full-yml-sixth-shard-docs-unchanged",file: "full.yml",full: true,from: "ci-tests.mjs --mutants --shard 6/6\n",to: "ci-tests.mjs --mutants --shard 6/6\n          - id: search-skill-mutants-7\n            # owner: seo-and-audits\n            name: search skill mutants, shard 7 of 7\n            timeout: 50\n            deno: false\n            postgres: false\n            command: |\n              node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs --mutants --shard 7/7\n",red: "case 17:" },
    { id: "seo-doc-names-ci-yml-again",file: "seo-and-audits.md",doc: true,from: "the six jobs of full.yml \"search skill mutants",to: "the six jobs of ci.yml \"search skill mutants",red: "case 17:" },
    { id: "slice-ignored", file: "ci-tests.mjs", from: "const own = slices.filter((s) => s.file === e.file);", to: "const own = [];", red: "case 22:" },
    { id: "slice-file-unchecked", file: "ci-tests.mjs", from: "if (slices.some((s) => !files.includes(s.file))) usage();", to: "", red: "case 22:" },
    { id: "slice-bad-part-accepted", file: "ci-tests.mjs", from: "if (!sm || +sm[1] > +sm[2]) usage();", to: "", red: "case 22:" },
    { id: "duplicate-file-accepted", file: "ci-tests.mjs", from: 'if (seen.has(e.file)) stop(`STOP: ${e.file} is listed twice`);', to: "", red: "case 5:" },
    { id: "mutants-file-check-off", file: "test-ci-tests.mjs", from: "if (!runs) out" + ".push(mf);", to: "if (false) out" + ".push(mf);", red: "case 12:" },
    { id: "unlisted-test-allowed", file: "ci-tests.mjs", from: "if (unlisted.length) stop(", to: "if (false) stop(", red: "case 14:" },
    { id: "empty-list-counted-green", file: "ci-tests.mjs", from: "if (!Array.isArray(list) || list.length === 0) stop(\"STOP: the list is not a non-empty array\");", to: "", red: "case 5:" },
  ];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "citests-mut-"));
  let ok = 0;
  const runOne = (m) => new Promise((resolve) => {
    const copy = path.join(root, m.id);
    fs.cpSync(skill, copy, { recursive: true, filter: (s) => !/[\\/](runs|site-checks|\.git)([\\/]|$)/.test(s) });
    const f = m.full ? path.join(copy, "full.yml") : m.yml ? path.join(copy, "ci.yml") : m.rs ? path.join(copy, "master-ruleset.json") : m.doc ? path.join(copy, "seo-and-audits.md") : path.join(copy, "scripts", m.file);
    if (m.full) fs.copyFileSync(fullYml, f);
    if (m.yml) fs.copyFileSync(ciYml, f);
    if (m.rs) fs.copyFileSync(rulesetFile, f);
    if (m.doc) fs.copyFileSync(seoDoc, f);
    const src = fs.readFileSync(f, "utf8");
    const hits = src.split(m.from).length - 1;
    if (hits !== 1) return resolve({ good: false, line: `MUTANT ${m.id}: PATCH DID NOT APPLY (target text found ${hits} times in ${m.file})` });
    fs.writeFileSync(f, src.replace(m.from, () => m.to));
    const c = spawn(process.execPath, ["--max-old-space-size=256", path.join(copy, "scripts", "test-ci-tests.mjs"), "--scripts", path.join(copy, "scripts"), "--ci-yml", m.yml ? f : ciYml, "--full-yml", m.full ? f : fullYml, "--ruleset", m.rs ? f : rulesetFile, "--seo-doc", m.doc ? f : seoDoc, "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    let killed = false; const t = setTimeout(() => { killed = true; c.kill(); }, 600000); // 600 s: one plain run took 176 s idle and over 300 s beside other heavy jobs (NIGHTLY-DOCS review 2)
    c.on("close", (code) => {
      clearTimeout(t);
      const failed = (out.match(/^FAIL .*$/gm) || []).map((l) => l.slice(5).split(" :: ")[0]);
      const hit = failed.some((n) => n.startsWith(m.red));
      resolve({ good: code !== 0 && hit, line: `MUTANT ${m.id}: ${code === 0 ? "STAYED GREEN (case measures nothing)" : hit ? "red for the right reason" : killed ? "KILLED at the 600 s limit before the expected case" : "red, but NOT the expected case"} | expected "${m.red}" | failed: ${failed.join(" ; ").slice(0, 160) || "(none)"}` });
    });
  });
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const queue = MUT.filter((m) => !only || m.id === only);
  // --mutant-slice j/s (UNIFY fix-auditmutants2): only the mutants at index x with x mod s = j - 1 (ci-tests.mjs --slice; the ci.yml parts cut a slow file this way); --list-mutants names them and runs none
  const sliceArg = args.includes("--mutant-slice") ? String(args[args.indexOf("--mutant-slice") + 1]) : null;
  const sl = sliceArg === null ? null : /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(sliceArg);
  if (sliceArg !== null && (!sl || Number(sl[1]) > Number(sl[2]))) { console.log(`--mutant-slice takes j/s (1 <= j <= s), got ${sliceArg}`); fs.rmSync(root, { recursive: true, force: true }); process.exit(2); }
  if (sl) queue.splice(0, queue.length, ...queue.filter((m) => MUT.indexOf(m) % Number(sl[2]) === Number(sl[1]) - 1));
  const planned = queue.length;
  if (sl || args.includes("--list-mutants")) console.log(`mutant slice ${sl ? sl[1] + " of " + sl[2] : "1 of 1"}: ${planned} of ${MUT.length} mutants: ${queue.map((m) => m.id).join(" ")}`);
  if (args.includes("--list-mutants")) { fs.rmSync(root, { recursive: true, force: true }); process.exit(0); }
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { const r = await runOne(queue.shift()); console.log(r.line); if (r.good) ok++; else process.exitCode = 1; } }));
  console.log(`mutants: ${ok}/${sl ? planned : MUT.length} red for the right reason`);
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}

// ---------------------------------------------------------------- harness
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "citests-"));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); if (!quiet) console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " :: " + String(detail).slice(0, 400)}`); else if (!ok) console.log(`FAIL ${name} :: ${String(detail).slice(0, 200)}`); };
const T = (fn) => { try { const r = fn(); return [r[0], r[1]]; } catch (e) { return [false, e.stack || String(e)]; } };
const runner = path.join(dir, "ci-tests.mjs");
let seq = 0;

// a stub test: appends its own arguments (one JSON line per start) to a .log beside it, then ends as the case needs
const stub = (code) => 'import fs from "node:fs";\nimport { fileURLToPath } from "node:url";\n'
  + 'fs.appendFileSync(fileURLToPath(import.meta.url).replace(/\\.mjs$/, ".log"), JSON.stringify(process.argv.slice(2)) + "\\n");\n'
  + (code === "kill" ? 'process.kill(process.pid, "SIGKILL");\n' : `process.exit(${code});\n`);
// a folder with the stubs {name: exit code or "kill"} and a list (an object to write as JSON, or a string written as is, or null for no list)
function mkdir(stubs, list) {
  const d = path.join(tmp, "c" + (++seq)); fs.mkdirSync(d, { recursive: true });
  for (const [n, code] of Object.entries(stubs)) fs.writeFileSync(path.join(d, n), stub(code));
  if (list !== null) fs.writeFileSync(path.join(d, "ci-tests.json"), typeof list === "string" ? list : JSON.stringify(list));
  return d;
}
const go = (d, extra = []) => {
  const r = spawnSync(process.execPath, ["--max-old-space-size=256", runner, "--scripts", d, ...extra], { encoding: "utf8", timeout: 60000 });
  const out = (r.stdout || "") + (r.stderr || "");
  const lines = out.split(/\r?\n/).filter((l) => l.trim() !== "");
  return { code: r.status, out, lines, last: lines[lines.length - 1] || "" };
};
const started = (d, n) => { const f = path.join(d, n.replace(/\.mjs$/, ".log")); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
const nothingStarted = (d, names) => names.every((n) => started(d, n).length === 0);
const two = (plainA, plainB, mutA = ["--mutants"], mutB = ["--mutants"]) => [
  { file: "test-a.mjs", plain: plainA, mutants: mutA },
  { file: "test-b.mjs", plain: plainB, mutants: mutB },
];

// ---------------------------------------------------------------- the cases
{ const [ok, detail] = T(() => {
  const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0 }, two(["--quiet"], []));
  const r = go(d);
  const sa = started(d, "test-a.mjs"), sb = started(d, "test-b.mjs");
  const ia = r.lines.indexOf("ci-tests: test-a.mjs --quiet"), ib = r.lines.indexOf("ci-tests: test-b.mjs");
  return [r.code === 0 && r.last === "ci-tests: 2 of 2 green" && sa.length === 1 && sb.length === 1
    && JSON.stringify(sa[0]) === JSON.stringify(["--quiet"]) && JSON.stringify(sb[0]) === "[]" && ia >= 0 && ib > ia,
    `code ${r.code}; last "${r.last}"; a ${JSON.stringify(sa)}; b ${JSON.stringify(sb)}; lines at ${ia},${ib}`];
}); check("case 1: two green tests: both started once in list order with their plain words; last line says 2 of 2 green", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = []; let d, r;
  d = mkdir({ "test-a.mjs": 1, "test-b.mjs": 0 }, two([], []));
  r = go(d);
  if (r.code !== 1) bad.push(`exit ${r.code}`);
  if (r.last !== "ci-tests: 1 of 2 green; RED: test-a.mjs") bad.push(`last "${r.last}"`);
  if (started(d, "test-b.mjs").length !== 1) bad.push("second test was not started after the first was red");
  d = mkdir({ "test-a.mjs": 0, "test-b.mjs": "kill" }, two([], []));
  r = go(d);
  if (r.code !== 1 || r.last !== "ci-tests: 1 of 2 green; RED: test-b.mjs") bad.push(`killed child: exit ${r.code}, last "${r.last}"`);
  return [bad.length === 0, bad.join(" | ")];
}); check("case 2: a red test and a killed test are red, every listed test is still started, the last line names them", ok, detail); }

{ const [ok, detail] = T(() => {
  const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0 }, two(["--quiet"], ["--x"], ["--mutants", "--only", "m1"], ["--mutants"]));
  const r = go(d, ["--mutants"]);
  const sa = started(d, "test-a.mjs"), sb = started(d, "test-b.mjs");
  return [r.code === 0 && r.last === "ci-tests: 2 of 2 green" && sa.length === 1 && sb.length === 1
    && JSON.stringify(sa[0]) === JSON.stringify(["--mutants", "--only", "m1"]) && JSON.stringify(sb[0]) === JSON.stringify(["--mutants"]),
    `code ${r.code}; last "${r.last}"; a ${JSON.stringify(sa)}; b ${JSON.stringify(sb)}`];
}); check("case 3: with --mutants each test gets exactly its mutants words and not its plain words", ok, detail); }

{ const [ok, detail] = T(() => {
  const d = mkdir({ "test-a.mjs": 0 }, two([], []));
  const r = go(d);
  return [r.code === 1 && r.lines.some((l) => l.startsWith("STOP: ") && l.includes("test-b.mjs")) && nothingStarted(d, ["test-a.mjs"]),
    `code ${r.code}; out "${r.out.slice(0, 200)}"; a started ${started(d, "test-a.mjs").length}`];
}); check("case 4: a listed file that is not there is a STOP naming it, exit 1, no test started", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = [];
  const e = (o) => Object.assign({ file: "test-a.mjs", plain: [], mutants: [] }, o);
  const noFile = { plain: [], mutants: [] };
  const sets = [
    ["no list file", null],
    ["not JSON", "this is { not json"],
    ["an object, not an array", { file: "test-a.mjs" }],
    ["an empty array", []],
    ["an entry with no file", [noFile]],
    ["a file with a folder in it", [e({ file: "../test-a.mjs" })]],
    ["a file that does not match the pattern", [e({ file: "a.mjs" })]],
    ["the same file twice", [e({}), e({})]],
    ["plain is a string", [e({ plain: "--quiet" })]],
    ["mutants is a string", [e({ mutants: "--mutants" })]],
  ];
  for (const [what, list] of sets) {
    const d = mkdir({ "test-a.mjs": 0 }, list);
    const r = go(d);
    if (r.code !== 1 || !r.lines.some((l) => l.startsWith("STOP: ")) || !nothingStarted(d, ["test-a.mjs"])) bad.push(`${what}: exit ${r.code}, out "${r.out.slice(0, 80)}", started ${started(d, "test-a.mjs").length}`);
  }
  const d = mkdir({ "test-a.mjs": 0 }, [e({})]);
  const r = go(d, ["--colour"]);
  if (r.code !== 2 || !r.lines.some((l) => l.startsWith("Usage: ")) || !nothingStarted(d, ["test-a.mjs"])) bad.push(`unknown argument: exit ${r.code}, out "${r.out.slice(0, 80)}"`);
  return [bad.length === 0, bad.join(" | ")];
}); check("case 5: every bad list is a STOP with exit 1 and no test started; an unknown argument is Usage, exit 2", ok, detail); }

{ const [ok, detail] = T(() => {
  const f = path.join(dir, "ci-tests.json");
  if (!fs.existsSync(f)) return [false, "ci-tests.json is not in " + dir];
  const list = JSON.parse(fs.readFileSync(f, "utf8"));
  const bad = [];
  if (!Array.isArray(list) || list.length === 0) return [false, "the list is not a non-empty array"];
  const seen = new Set();
  list.forEach((e, i) => {
    if (!e || typeof e.file !== "string" || !/^test-[a-z0-9-]+\.mjs$/.test(e.file)) return bad.push(`entry ${i + 1}: bad file`);
    if (seen.has(e.file)) bad.push(`${e.file} twice`); seen.add(e.file);
    for (const k of ["plain", "mutants"]) if (!Array.isArray(e[k]) || e[k].some((w) => typeof w !== "string")) bad.push(`${e.file}: ${k} is not an array of strings`);
    if (!fs.existsSync(path.join(dir, e.file))) bad.push(`${e.file} is listed but missing`);
  });
  for (const must of ["test-ci-tests.mjs", "test-client-copy.mjs", "test-step-gate.mjs", "test-business-shape.mjs"]) if (!seen.has(must)) bad.push(`${must} is not listed`);
  return [bad.length === 0, bad.join(" | ")];
}); check("case 6: the real list is valid by the runner's rules, every file exists, and it holds this test, the client copy test, the step gate test and the business shape test", ok, detail); }

// ci.yml: the jobs are the keys of two spaces under the top-level jobs:; a run line is a line "run: ..." of a step; a job's body is its lines
// without the blank lines and the two-space comments between jobs (those belong to the next job's header)
function parseJobs(file) {
  if (!fs.existsSync(file)) throw new Error(file + " is not there");
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const at = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (at < 0) throw new Error("ci.yml has no jobs: key");
  const jobs = [];
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^\S/.test(l)) break;
    const h = /^ {2}([A-Za-z0-9_-]+):\s*(#.*)?$/.exec(l);
    if (h) jobs.push({ id: h[1], name: null, runs: [], timeout: null, body: [] });
    const j = jobs[jobs.length - 1]; if (!j) continue;
    if (/^\s*$/.test(l) || /^ {2}#/.test(l)) continue;
    j.body.push(l);
    const n = /^ {4}name:\s*(.*?)\s*$/.exec(l); if (n) j.name = n[1];
    const r = /^\s+(?:- )?run:\s*(.*)$/.exec(l); if (r) j.runs.push(r[1].trim());
    const t = /^ {4}timeout-minutes:\s*(\d+)\s*(#.*)?$/.exec(l); if (t) j.timeout = Number(t[1]);
  }
  return jobs;
}
const CI_CMD = "node skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs";
const TESTS_JOB = "search skill (tests)";
const SHARD_JOB = (i) => "search skill mutants, shard " + i + " of 6";
const OLD_JOB = "search skill (tests and mutants)";
const runsCiTests = (j) => j.runs.some((x) => x.includes("ci-tests.mjs"));

// full.yml: the entries of a matrix are the "- id:" lines under "include:"; an entry holds its name, timeout, deno, postgres and its command lines
// (the lines indented 14 spaces after "command: |")
function parseEntries(file) {
  if (!fs.existsSync(file)) throw new Error(file + " is not there");
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const entries = [];
  let inCmd = false;
  for (const l of lines) {
    const h = /^ {10}- id:\s*(\S+)\s*$/.exec(l);
    if (h) { entries.push({ id: h[1], name: null, runs: [], timeout: null, body: [] }); inCmd = false; continue; }
    if (/^\S/.test(l) || /^ {2}\S/.test(l)) { inCmd = false; if (/^  [A-Za-z0-9_-]+:/.test(l)) entries.push(null); continue; }
    const e = entries[entries.length - 1]; if (!e) continue;
    if (/^\s*$/.test(l)) continue;
    if (/^ {12}\S/.test(l)) {
      inCmd = /^ {12}command:\s*\|\s*$/.test(l);
      e.body.push(l);
      const n = /^ {12}name:\s*(.*?)\s*$/.exec(l); if (n) e.name = n[1];
      const t = /^ {12}timeout:\s*(\d+)\s*$/.exec(l); if (t) e.timeout = Number(t[1]);
    } else if (inCmd && /^ {14}\S/.test(l)) { e.runs.push(l.trim()); e.body.push(l); }
  }
  return entries.filter(Boolean);
}
{ const [ok, detail] = T(() => {
  const jobs = parseEntries(fullYml);
  const bad = [];
  const withCi = jobs.filter(runsCiTests);
  const tests = jobs.filter((j) => j.name === TESTS_JOB);
  if (tests.length !== 1) bad.push(tests.length + " jobs are named \"" + TESTS_JOB + "\" (one needed)");
  else {
    const t = tests[0];
    if (t.runs.filter((x) => x === CI_CMD).length !== 1) bad.push("job " + t.id + " must run \"" + CI_CMD + "\" once");
    if (t.runs.some((x) => x.includes("--mutants"))) bad.push("job " + t.id + " (the tests job) runs --mutants");
    if (t.runs.some((x) => x.includes("tools/audit/test/mutate.mjs"))) bad.push("job " + t.id + " also runs tools/audit/test/mutate.mjs");
  }
  const shardJobs = [];
  for (let i = 1; i <= 6; i++) {
    const s = jobs.filter((j) => j.name === SHARD_JOB(i));
    if (s.length !== 1) { bad.push(s.length + " jobs are named \"" + SHARD_JOB(i) + "\" (one needed)"); continue; }
    shardJobs.push(s[0]);
    const cmds = s[0].runs.filter((x) => x.includes("ci-tests.mjs"));
    if (cmds.length !== 1 || cmds[0] !== CI_CMD + " --mutants --shard " + i + "/6") bad.push("job \"" + SHARD_JOB(i) + "\" runs " + JSON.stringify(cmds) + ", it must run only \"" + CI_CMD + " --mutants --shard " + i + "/6\"");
  }
  const LONG = [["search skill long tests", CI_CMD + " --list long"], ["search skill long mutants", CI_CMD + " --list long --mutants"]]; // WIRE-32: the slow tests, from ci-tests-long.json
  const longJobs = [];
  for (const [nm, cmd] of LONG) {
    const s = jobs.filter((j) => j.name === nm);
    if (s.length !== 1) { bad.push(s.length + " jobs are named \"" + nm + "\" (one needed)"); continue; }
    longJobs.push(s[0]);
    const cmds = s[0].runs.filter((x) => x.includes("ci-tests.mjs"));
    if (cmds.length !== 1 || cmds[0] !== cmd) bad.push("job \"" + nm + "\" runs " + JSON.stringify(cmds) + ", it must run only \"" + cmd + "\"");
  }
  for (const j of withCi) if (j.name !== TESTS_JOB && !shardJobs.includes(j) && !longJobs.includes(j)) bad.push("job " + j.id + " (" + j.name + ") runs ci-tests.mjs and is not the tests job or one of the six shards");
  if (shardJobs.length === 6) {
    const norm = (j) => j.body.join("\n").replace(/(search-skill-mutants-)\d+/g, "$1N").replace(/shard [1-6] of 6/g, "shard N of 6").replace(/--shard [1-6]\/6/g, "--shard N/6");
    const bodies = shardJobs.map(norm);
    shardJobs.forEach((j, k) => {
      if (k === 0 || bodies[k] === bodies[0]) return;
      const x = bodies[0].split("\n"), y = bodies[k].split("\n");
      const at = x.findIndex((l, i) => l !== y[i]);
      bad.push("the shard jobs differ in more than the shard number: job " + j.id + " against job " + shardJobs[0].id + " at body line " + (at < 0 ? "after the end" : at + 1) + (at < 0 ? "" : " (\"" + (y[at] || "").trim() + "\")"));
    });
  }
  for (const j of longJobs) if (!(j.timeout >= 30)) bad.push("job " + j.id + " has timeout-minutes " + j.timeout + ", 30 or more needed (long tests)");
  for (const j of withCi.filter((x) => !longJobs.includes(x))) if (!(j.timeout >= 40)) bad.push("job " + j.id + " has timeout-minutes " + j.timeout + ", 40 or more needed");
  const jobTexts = fs.readFileSync(fullYml, "utf8").split(/\r?\n(?=  [A-Za-z0-9_-]+:[ \t]*(?:\r?\n|$))/).filter((t) => /search skill/.test(t) && /^  [A-Za-z0-9_-]+:\s*\n/.test(t));
  if (jobTexts.length !== 2) bad.push(jobTexts.length + " full.yml jobs hold search skill entries (two needed: checks and mutants)");
  for (const t of jobTexts) if (!/^    name: "full: \$\{\{ matrix\.name \}\}"\s*$/m.test(t)) bad.push("full.yml job " + t.split("\n")[0].trim() + " holds search skill entries but has no name: \"full: ${{ matrix.name }}\" (its checks would not carry the entry names)");
  if (/^\s*name:.*search skill/im.test(fs.readFileSync(ciYml, "utf8"))) bad.push("ci.yml holds a search skill job (the search skill checks run in full.yml only)");
  return [bad.length === 0, bad.join(" | ")];
}); check("case 7: full.yml has the search skill tests entry (plain, no mutants) and six written-out shard entries ci-tests.mjs --mutants --shard i/6, equal but for the shard number, each with timeout 40 or more", ok, detail); }

// ---------------------------------------------------------------- --shard (CI-SHARD)
// seven stub tests a..g: the entry at index x belongs to shard (x mod 3) + 1: shard 1 = a, d, g; shard 2 = b, e; shard 3 = c, f
const NAMES7 = ["a", "b", "c", "d", "e", "f", "g"].map((x) => "test-" + x + ".mjs");
const list7 = () => NAMES7.map((n) => ({ file: n, plain: ["--p" + n[5]], mutants: ["--mutants", "--only", "m" + n[5]] }));
const stubs7 = (over = {}) => Object.assign(Object.fromEntries(NAMES7.map((n) => [n, 0])), over);
const MUT_ARGS = (n) => ["--mutants", "--only", "m" + n[5]];

{ const [ok, detail] = T(() => {
  const bad = [];
  const want = { 1: ["test-a.mjs", "test-d.mjs", "test-g.mjs"], 2: ["test-b.mjs", "test-e.mjs"], 3: ["test-c.mjs", "test-f.mjs"] };
  for (const i of [1, 2, 3]) {
    const d = mkdir(stubs7(), list7());
    const r = go(d, ["--mutants", "--shard", i + "/3"]);
    const w = want[i];
    const first = "ci-tests: shard " + i + " of 3 runs " + w.length + " of 7 entries";
    if (r.code !== 0) bad.push("shard " + i + ": exit " + r.code);
    if (r.lines[0] !== first) bad.push("shard " + i + ": first line \"" + r.lines[0] + "\", wanted \"" + first + "\"");
    const last = "ci-tests: " + w.length + " of " + w.length + " green [shard " + i + " of 3]";
    if (r.last !== last) bad.push("shard " + i + ": last line \"" + r.last + "\", wanted \"" + last + "\"");
    for (const n of NAMES7) {
      const s = started(d, n);
      if (w.includes(n) ? (s.length !== 1 || JSON.stringify(s[0]) !== JSON.stringify(MUT_ARGS(n))) : s.length !== 0) bad.push("shard " + i + ": " + n + " started " + JSON.stringify(s));
    }
    const at = w.map((n) => r.lines.indexOf("ci-tests: " + n + " " + MUT_ARGS(n).join(" ")));
    if (at.some((x, k) => x < 0 || (k > 0 && x < at[k - 1]))) bad.push("shard " + i + ": own entries not started in list order (" + at.join(",") + ")");
  }
  // the order of the words does not matter
  { const d = mkdir(stubs7(), list7()); const r = go(d, ["--shard", "3/3", "--mutants"]); if (r.code !== 0 || r.last !== "ci-tests: 2 of 2 green [shard 3 of 3]") bad.push("--shard before --mutants: exit " + r.code + ", last \"" + r.last + "\""); }
  // a red test in a shard: the other entries of the shard are still started, the last line names the red one and the shard
  { const d = mkdir(stubs7({ "test-d.mjs": 1 }), list7()); const r = go(d, ["--mutants", "--shard", "1/3"]);
    if (r.code !== 1 || r.last !== "ci-tests: 2 of 3 green; RED: test-d.mjs [shard 1 of 3]") bad.push("red in shard: exit " + r.code + ", last \"" + r.last + "\"");
    if (started(d, "test-g.mjs").length !== 1) bad.push("red in shard: test-g.mjs (after the red one) was not started"); }
  // without --shard every entry is started, as before, with no shard line
  { const d = mkdir(stubs7(), list7()); const r = go(d, ["--mutants"]);
    if (r.code !== 0 || r.last !== "ci-tests: 7 of 7 green" || r.lines[0] !== "ci-tests: test-a.mjs --mutants --only ma" || NAMES7.some((n) => started(d, n).length !== 1)) bad.push("no shard: exit " + r.code + ", first \"" + r.lines[0] + "\", last \"" + r.last + "\""); }
  // n larger than the list: a shard with no entry is a STOP, never a silent green
  { const d = mkdir(stubs7(), list7()); const r = go(d, ["--mutants", "--shard", "8/8"]);
    if (r.code !== 1 || !r.lines.some((l) => l.startsWith("STOP: ")) || !nothingStarted(d, NAMES7)) bad.push("empty shard: exit " + r.code + ", out \"" + r.out.slice(0, 120) + "\", started " + NAMES7.map((n) => started(d, n).length).join("")); }
  // a bad list stops every shard: a listed file that is missing (it belongs to shard 3) stops shard 1, nothing started; so does a list that is not JSON
  { const s = stubs7(); delete s["test-c.mjs"]; const d = mkdir(s, list7()); const r = go(d, ["--mutants", "--shard", "1/3"]);
    if (r.code !== 1 || !r.lines.some((l) => l.startsWith("STOP: ") && l.includes("test-c.mjs")) || !nothingStarted(d, NAMES7)) bad.push("missing file of another shard: exit " + r.code + ", out \"" + r.out.slice(0, 120) + "\"");
    const d2 = mkdir(stubs7(), "this is { not json"); const r2 = go(d2, ["--mutants", "--shard", "2/3"]);
    if (r2.code !== 1 || !r2.lines.some((l) => l.startsWith("STOP: ")) || !nothingStarted(d2, NAMES7)) bad.push("bad JSON with a shard: exit " + r2.code + ", out \"" + r2.out.slice(0, 120) + "\""); }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 8: --mutants --shard i/3 starts only the entries at index mod 3 = i-1, in list order, with their mutants words; first line says the shard and how many entries, last line counts the shard's own and names it; no shard = all; an empty shard and every bad list are a STOP", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = [];
  const forms = [
    ["0/3", ["--mutants", "--shard", "0/3"]], ["4/3", ["--mutants", "--shard", "4/3"]], ["a/3", ["--mutants", "--shard", "a/3"]],
    ["2", ["--mutants", "--shard", "2"]], ["1/0", ["--mutants", "--shard", "1/0"]], ["-1/3", ["--mutants", "--shard", "-1/3"]],
    ["1.5/3", ["--mutants", "--shard", "1.5/3"]], ["1/3/3", ["--mutants", "--shard", "1/3/3"]], ["empty", ["--mutants", "--shard", ""]],
    ["twice", ["--mutants", "--shard", "1/3", "--shard", "1/3"]], ["no --mutants", ["--shard", "1/3"]], ["no value", ["--mutants", "--shard"]],
    ["value is a flag", ["--shard", "--mutants"]],
  ];
  for (const [what, extra] of forms) {
    const d = mkdir(stubs7(), list7());
    const r = go(d, extra);
    if (r.code !== 2 || !r.lines.some((l) => l.startsWith("Usage: ")) || !nothingStarted(d, NAMES7)) bad.push(what + ": exit " + r.code + ", out \"" + r.out.slice(0, 80) + "\", started " + NAMES7.map((n) => started(d, n).length).join(""));
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 9: a wrong --shard (0/3, 4/3, a/3, 2, 1/0, twice, without --mutants, ...) is the usage line and exit 2, nothing started", ok, detail); }

// every entry of a list is started by exactly one of the shards 1/n .. n/n, and by the shard (index mod n) + 1: read from the .log files the stubs write
function partition(list, n) {
  const names = list.map((e) => e.file);
  const d = mkdir(Object.fromEntries(names.map((x) => [x, 0])), list);
  const bad = [];
  const prev = Object.fromEntries(names.map((x) => [x, 0]));
  const seenBy = Object.fromEntries(names.map((x) => [x, []]));
  for (let i = 1; i <= n; i++) {
    const r = go(d, ["--mutants", "--shard", i + "/" + n]);
    if (r.code !== 0) bad.push("shard " + i + "/" + n + ": exit " + r.code + " \"" + r.last + "\"");
    for (const x of names) { const c = started(d, x).length; for (let k = prev[x]; k < c; k++) seenBy[x].push(i); prev[x] = c; }
  }
  names.forEach((x, idx) => { const s = seenBy[x]; const want = [(idx % n) + 1]; if (list.some((e) => "weight" in e) ? s.length !== 1 : JSON.stringify(s) !== JSON.stringify(want)) bad.push(x + " (index " + idx + ") was started by shards [" + s + "], wanted [" + want + "]"); });
  return bad;
}
{ const [ok, detail] = T(() => {
  const bad = [];
  const made = ["a", "b", "c", "d", "e", "f", "g", "h"].map((x) => ({ file: "test-" + x + ".mjs", plain: [], mutants: ["--mutants"] }));
  for (const m of partition(made, 3)) bad.push("made-up list: " + m);
  const f = path.join(dir, "ci-tests.json");
  if (!fs.existsSync(f)) return [false, "ci-tests.json is not in " + dir];
  const real = JSON.parse(fs.readFileSync(f, "utf8"));
  if (!Array.isArray(real) || real.length < 3) return [false, "the real list is not an array of 3 or more entries"];
  for (const m of partition(real, 3)) bad.push("real list: " + m);
  for (const m of partition(real, 4)) bad.push("real list n=4: " + m);
  // n = 4: every shard's weight is under 40 minutes (the shard time limit), read from the runner's own weight line
  const dw = mkdir(Object.fromEntries(real.map((e) => [e.file, 0])), real);
  for (let i = 1; i <= 6; i++) { const m = /weight (\d+) s/.exec(go(dw, ["--mutants", "--shard", i + "/6"]).out); if (!m || Number(m[1]) > 2400) bad.push("shard " + i + "/6 weight " + (m ? m[1] : "missing") + " s, over 2400"); }
  return [bad.length === 0, bad.slice(0, 6).join(" | ")];
}); check("case 10: for n = 3 every entry of a made-up list and of the REAL ci-tests.json is started by exactly one of the shards 1/3, 2/3, 3/3 (the union is the whole list, none twice, none missing), the shard (index mod 3) + 1", ok, detail); }

{ const [ok, detail] = T(() => {
  if (!fs.existsSync(rulesetFile)) return [false, rulesetFile + " is not there"];
  const rs = JSON.parse(fs.readFileSync(rulesetFile, "utf8")).rules.find((r) => r.type === "required_status_checks");
  if (!rs) return [false, "the ruleset has no required_status_checks rule"];
  const ctx = rs.parameters.required_status_checks.map((c) => c.context);
  const jobs = parseJobs(ciYml);
  const bad = [];
  for (const c of ctx) if (c.startsWith("search skill")) bad.push("the ruleset holds the context \"" + c + "\" (the live ruleset has none that starts with \"search skill\")");
  if (jobs.some((j) => j.name === OLD_JOB)) bad.push("ci.yml still has a job named \"" + OLD_JOB + "\"");
  return [bad.length === 0, bad.join(" | ")];
}); check("case 11: master-ruleset.json mirrors the live GitHub ruleset (9 checks, owner's go needed to change it; omnikom land already requires every job of the run green): no context starts with \"search skill\", and ci.yml has no job with the old name", ok, detail); }

// case 12: every mutants-<x>.mjs file of the scripts folder is reached from a ci-tests.json entry with a non-empty "mutants" array, through the file names the sources hold (3 hops at most)
const mutantsMisses = (d) => {
  const out = [];
  const lf = path.join(d, "ci-tests.json");
  const lst = fs.existsSync(lf) ? JSON.parse(fs.readFileSync(lf, "utf8")) : [];
  // reached: from each entry with a non-empty "mutants" list, follow the test-*.mjs and mutants-*.mjs names a source holds (3 hops at most)
  const reached = new Set();
  let edge = lst.filter((q) => q && Array.isArray(q.mutants) && q.mutants.length > 0 && typeof q.file === "string" && fs.existsSync(path.join(d, q.file))).map((q) => q.file);
  for (let hop = 0; hop <= 3 && edge.length; hop++) {
    const next = [];
    for (const f of edge) {
      if (reached.has(f)) continue;
      reached.add(f);
      for (const n of fs.readFileSync(path.join(d, f), "utf8").match(/(?:test|mutants)-[a-z0-9-]+\.mjs/g) || []) if (n !== f && fs.existsSync(path.join(d, n))) next.push(n);
    }
    edge = next;
  }
  for (const mf of fs.readdirSync(d).filter((n) => /^mutants-[a-z0-9-]+\.mjs$/.test(n))) {
    const runs = reached.has(mf);
    if (!runs) out.push(mf);
  }
  return out;
};
{ const [ok, detail] = T(() => {
  const bad = mutantsMisses(dir).map((mf) => "case 12: " + mf + " is run by no ci-tests.json entry");
  const s = fs.mkdtempSync(path.join(tmp, "m12-"));
  fs.writeFileSync(path.join(s, "mutants-zz.mjs"), "\n");
  fs.writeFileSync(path.join(s, "test-zz.mjs"), "// mutants-zz.mjs\n");
  fs.writeFileSync(path.join(s, "ci-tests.json"), JSON.stringify([{ file: "test-zz.mjs", plain: [], mutants: [] }]));
  if (mutantsMisses(s).join() !== "mutants-zz.mjs") bad.push("a stub folder whose entry has empty mutants is not reported");
  fs.writeFileSync(path.join(s, "ci-tests.json"), JSON.stringify([{ file: "test-zz.mjs", plain: [], mutants: ["--mutants"] }]));
  if (mutantsMisses(s).length !== 0) bad.push("a stub folder with a wired entry is reported");
  fs.writeFileSync(path.join(s, "test-zz.mjs"), "// nothing\n");
  if (mutantsMisses(s).join() !== "mutants-zz.mjs") bad.push("a stub test that does not name its mutants file is not reported");
  const c = fs.mkdtempSync(path.join(tmp, "m12c-"));
  fs.writeFileSync(path.join(c, "mutants-zz.mjs"), "\n");
  fs.writeFileSync(path.join(c, "test-zz.mjs"), "// mutants-zz.mjs\n");
  fs.writeFileSync(path.join(c, "test-zz-mut-1.mjs"), "// test-zz.mjs\n");
  fs.writeFileSync(path.join(c, "ci-tests.json"), JSON.stringify([{ file: "test-zz.mjs", plain: [], mutants: [] }, { file: "test-zz-mut-1.mjs", plain: [], mutants: ["--mutants"] }]));
  if (mutantsMisses(c).length !== 0) bad.push("a stub chain test-zz-mut-1 -> test-zz -> mutants-zz is reported");
  fs.writeFileSync(path.join(c, "ci-tests.json"), JSON.stringify([{ file: "test-zz.mjs", plain: [], mutants: [] }, { file: "test-zz-mut-1.mjs", plain: [], mutants: [] }]));
  if (mutantsMisses(c).join() !== "mutants-zz.mjs") bad.push("a stub chain whose part entry has empty mutants is not reported");
  return [bad.length === 0, bad.join(" | ")];
}); check("case 12: every mutants-<x>.mjs file is run by a ci-tests.json entry test-<x>.mjs with a non-empty mutants list whose source names it", ok, detail); }

// case 13 (2026-12-07, a merge must not widen where a secret is visible): CLIENT_NAMES_GUARD_KEY (the key test-client-names.mjs needs) is read in full.yml on exactly one
// step: the step of the checks job whose `if:` is matrix.id == 'search_skill' and that runs only ${{ matrix.command }}, the command of the plain tests entry
// (CI_CMD, no mutants). The generic step of the checks job (if: matrix.id != 'search_skill') and every step of the mutants job carry no env.
{ const [ok, detail] = T(() => {
  const KEY = "CLIENT_NAMES_GUARD_KEY", bad = [];
  const text = fs.readFileSync(fullYml, "utf8");
  const hits = text.split(/\r?\n/).filter((l) => l.includes(KEY)).length;
  const jobTexts = text.split(/\r?\n(?=  [A-Za-z0-9_-]+:[ \t]*(?:\r?\n|$))/).filter((t) => /^  [A-Za-z0-9_-]+:\s*\n/.test(t));
  const steps = [];
  for (const jt of jobTexts) for (const st of jt.split(/\r?\n(?=      - )/).slice(1)) steps.push({ job: jt.split("\n")[0].trim(), text: st, name: ((/^ {6}- name:\s*(.*)$/m.exec(st)) || [])[1] || "" });
  const holders = steps.filter((s) => s.text.includes(KEY));
  if (hits !== holders.length) bad.push(KEY + " is on " + hits + " lines of full.yml but only " + holders.length + " of them sit inside a step (a job or workflow env widens it)");
  if (holders.length !== 1) bad.push(KEY + " is on " + holders.length + " steps (" + holders.map((s) => s.job + " / " + s.name).join("; ") + "), one step needed");
  else {
    const h = holders[0];
    if (h.job !== "checks:") bad.push(KEY + " is on a step of job " + h.job + " (the checks job only)");
    if (!/^ {8}if:\s*matrix\.id == 'search_skill'\s*$/m.test(h.text)) bad.push("the step with " + KEY + " has not the line \"if: matrix.id == 'search_skill'\" (it would run every entry)");
    if (!/^ {8}run:\s*\$\{\{ matrix\.command \}\}\s*$/m.test(h.text)) bad.push("the step with " + KEY + " does not run only matrix.command");
  }
  const tests = parseEntries(fullYml).filter((j) => j.name === TESTS_JOB);
  if (tests.length === 1 && tests[0].id !== "search_skill") bad.push("the tests entry is called " + tests[0].id + ", the step's if names search_skill");
  const generic = steps.filter((s) => s.job === "checks:" && /^ {8}if:\s*matrix\.id != 'search_skill'\s*$/m.test(s.text) && /^ {8}run:\s*\$\{\{ matrix\.command \}\}\s*$/m.test(s.text));
  if (generic.length !== 1) bad.push(generic.length + " steps of the checks job run the other entries (if: matrix.id != 'search_skill'), one needed");
  return [bad.length === 0, bad.join(" | ")];
}); check("case 13: " + "CLIENT_NAMES_GUARD_KEY" + " sits on one step of full.yml only, the one that runs the search_skill entry alone", ok, detail); }

// case 13, second half (2026-12-08, owner ruling TOOLS_hive 00:43): the key sits on exactly the steps that run test-client-names.mjs, in ci.yml and in full.yml, and on no other
// step. A runner is: in ci.yml a step that runs the audit group (--group audit) or ci-tests.mjs without --mutants; in full.yml a step of the checks job that runs only
// ${{ matrix.command }} and is not cut off the search_skill entry by an if (none, or == 'search_skill'). Red if a runner lacks the key, red if another step holds it.
{ const [ok, detail] = T(() => {
  const KEY = "CLIENT_NAMES_GUARD_KEY", bad = [];
  const stepsOf = (file) => {
    const text = fs.readFileSync(file, "utf8"), out = [];
    const jobTexts = text.split(/\r?\n(?=  [A-Za-z0-9_-]+:[ \t]*(?:\r?\n|$))/).filter((t) => /^  [A-Za-z0-9_-]+:\s*\n/.test(t));
    for (const jt of jobTexts) for (const st of jt.split(/\r?\n(?=      - )/).slice(1)) out.push({ job: jt.split("\n")[0].trim(), text: st, name: ((/^ {6}- name:\s*(.*)$/m.exec(st)) || [])[1] || "(no name)" });
    return out;
  };
  const runsClient = {
    "ci.yml": (s) => /--group audit\b/.test(s.text) || (/ci-tests\.mjs/.test(s.text) && !/--mutants/.test(s.text)),
    "full.yml": (s) => s.job === "checks:" && /^ {8}run:\s*\$\{\{ matrix\.command \}\}\s*$/m.test(s.text) && (!/^ {8}if:/m.test(s.text) || /^ {8}if:\s*matrix\.id == 'search_skill'\s*$/m.test(s.text)),
  };
  for (const [label, file] of [["ci.yml", ciYml], ["full.yml", fullYml]]) {
    const steps = stepsOf(file), want = steps.filter(runsClient[label]);
    if (want.length === 0) bad.push(label + ": no step found that runs test-client-names.mjs (the rule cannot be read)");
    for (const s of want) if (!s.text.includes(KEY)) bad.push(label + ": the step that runs test-client-names.mjs (" + s.job + " / " + s.name + ") lacks " + KEY);
    for (const s of steps) if (s.text.includes(KEY) && !want.includes(s)) bad.push(label + ": " + KEY + " is on a step that does not run test-client-names.mjs (" + s.job + " / " + s.name + ")");
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 13: " + "CLIENT_NAMES_GUARD_KEY" + " sits on exactly the steps that run test-client-names.mjs, in ci.yml and in full.yml, and on no other", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = [];
  // a test file in no list: STOP naming it, exit 1, nothing started
  let d = mkdir({ "test-a.mjs": 0, "test-x.mjs": 0 }, [{ file: "test-a.mjs", plain: [], mutants: [] }]);
  let r = go(d);
  if (r.code !== 1 || !r.lines.some((l) => l.startsWith("STOP: ") && l.includes("test-x.mjs")) || !nothingStarted(d, ["test-a.mjs", "test-x.mjs"])) bad.push("unlisted test: exit " + r.code + ", out \"" + r.out.slice(0, 160) + "\"");
  // a test only in ci-tests-long.json is listed
  d = mkdir({ "test-a.mjs": 0, "test-l.mjs": 0 }, [{ file: "test-a.mjs", plain: [], mutants: [] }]);
  fs.writeFileSync(path.join(d, "ci-tests-long.json"), JSON.stringify([{ file: "test-l.mjs", plain: [], mutants: [] }]));
  r = go(d);
  if (r.code !== 0 || r.last !== "ci-tests: 1 of 1 green") bad.push("test in the long list: exit " + r.code + ", last \"" + r.last + "\"");
  // a test on tools/omnikom-cli/no-test.tsv (path from the repo root, three folders above the scripts folder) is allowed
  const root = fs.mkdtempSync(path.join(tmp, "c14-"));
  const sd = path.join(root, "skills", "s", "scripts");
  fs.mkdirSync(sd, { recursive: true }); fs.mkdirSync(path.join(root, "tools", "omnikom-cli"), { recursive: true });
  for (const n of ["test-a.mjs", "test-n.mjs"]) fs.writeFileSync(path.join(sd, n), stub(0));
  fs.writeFileSync(path.join(sd, "ci-tests.json"), JSON.stringify([{ file: "test-a.mjs", plain: [], mutants: [] }]));
  r = go(sd);
  if (r.code !== 1 || !r.lines.some((l) => l.startsWith("STOP: ") && l.includes("test-n.mjs"))) bad.push("unlisted test under a root with no row: exit " + r.code + ", out \"" + r.out.slice(0, 160) + "\"");
  fs.writeFileSync(path.join(root, "tools", "omnikom-cli", "no-test.tsv"), "path\towner\twhy\nskills/s/scripts/test-n.mjs\tAUDIT\tlocal only\n");
  r = go(sd);
  if (r.code !== 0 || r.last !== "ci-tests: 1 of 1 green") bad.push("test on no-test.tsv: exit " + r.code + ", last \"" + r.last + "\"");
  return [bad.length === 0, bad.join(" | ")];
}); check("case 14: a test-*.mjs in the scripts folder that is in no list (ci-tests.json, ci-tests-long.json, no-test.tsv) is a STOP naming it, nothing started; one in the long list or on no-test.tsv is not", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = [];
  // weights in seconds (WEIGHT-SPLIT, 2026-12-10): one heavy entry (a, 300) is alone in shard 1 of 2; the light ones (100 each) go to shard 2; the plain round robin would give a, c to shard 1
  const four = [["a", 300], ["b", 100], ["c", 100], ["d", 100]].map(([x, wt]) => ({ file: "test-" + x + ".mjs", plain: [], mutants: ["--mutants"], weight: wt }));
  const stubs4 = Object.fromEntries(four.map((e) => [e.file, 0]));
  const d = mkdir(stubs4, four);
  const want = { 1: ["test-a.mjs"], 2: ["test-b.mjs", "test-c.mjs", "test-d.mjs"] };
  for (const i of [1, 2]) {
    const r = go(d, ["--mutants", "--shard", i + "/2"]);
    if (r.code !== 0 || r.lines[0] !== "ci-tests: shard " + i + " of 2 runs " + want[i].length + " of 4 entries") bad.push("shard " + i + ": exit " + r.code + ", first \"" + r.lines[0] + "\"");
  }
  for (const [n, shardsOf] of [["test-a.mjs", [1]], ["test-b.mjs", [2]], ["test-c.mjs", [2]], ["test-d.mjs", [2]]]) { const c = started(d, n).length; if (c !== shardsOf.length) bad.push(n + " was started " + c + " times, wanted " + shardsOf.length); }
  // a weight that is not a positive whole number is a STOP, nothing started
  for (const wt of [0, -5, 1.5, "300", null]) {
    const e2 = four.map((e, k) => (k === 0 ? { ...e, weight: wt } : e)); const d2 = mkdir(stubs4, e2); const r2 = go(d2, ["--mutants", "--shard", "1/2"]);
    if (r2.code !== 1 || !r2.lines.some((l) => l.startsWith("STOP: ") && l.includes("weight")) || !nothingStarted(d2, four.map((e) => e.file))) bad.push("weight " + JSON.stringify(wt) + ": exit " + r2.code + ", out \"" + r2.out.slice(0, 100) + "\"");
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 15: an entry may carry weight (seconds, a positive whole number; default 20): the shards take the entries heaviest first, each to the shard with the least load so far (ties: the lower shard, then the lower list index), and run them in list order; a bad weight is a STOP", ok, detail); }

{ const [ok, detail] = T(() => {
  // WEIGHT-MARGIN (2026-12-11, run 48702490281: shard 2 hit its 40 minute limit while the plan said 1850 s): the heaviest planned shard, times 1.5, must fit under the timeout of its own job in full.yml
  const bad = [];
  const f = path.join(dir, "ci-tests.json");
  if (!fs.existsSync(f)) return [false, "ci-tests.json is not in " + dir];
  const real = JSON.parse(fs.readFileSync(f, "utf8"));
  const dw = mkdir(Object.fromEntries(real.map((e) => [e.file, 0])), real);
  const jobs = parseEntries(fullYml);
  for (let i = 1; i <= 6; i++) {
    const m = /weight (\d+) s/.exec(go(dw, ["--mutants", "--shard", i + "/6"]).out);
    const j = jobs.find((x) => x.name === SHARD_JOB(i));
    if (!m || !j) { bad.push("shard " + i + "/6: " + (m ? "" : "no weight line ") + (j ? "" : "no job in full.yml")); continue; }
    if (Number(m[1]) * 1.5 > j.timeout * 60) bad.push("shard " + i + "/6 plans " + m[1] + " s, times 1.5 = " + Math.round(Number(m[1]) * 1.5) + " s, over its timeout of " + j.timeout + " min (" + j.timeout * 60 + " s)");
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 16: every search skill shard's planned weight (from ci-tests.json) times 1.5 is at or under the timeout-minutes of its job in full.yml", ok, detail); }

// case 17 (2026-12-11, NIGHTLY-DOCS): the texts that say in how many shards the skill's mutants run, and in which workflow, match full.yml. N = the entries of full.yml whose
// command is ci-tests.mjs --mutants --shard i/n (parsed, counted); the doc (--seo-doc, default docs/departments/seo-and-audits.md), the header comment of ci-tests.mjs and
// the header comment of full.yml must each say K = N in every "search skill mutants, shard i of K", "--shard i/K", "search skill K shards" and the example "[shard i of K]", at least once, and a line
// that holds such a count must name no workflow file but full.yml (the doc's line must name full.yml).
{ const [ok, detail] = T(() => {
  const bad = [];
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const shardRuns = parseEntries(fullYml).flatMap((j) => j.runs.map((x) => /ci-tests\.mjs --mutants --shard \d+\/(\d+)$/.exec(x))).filter(Boolean);
  const N = shardRuns.length;
  if (N === 0) return [false, "full.yml holds no entry that runs ci-tests.mjs --mutants --shard i/n"];
  const bn = (f) => path.basename(f);
  const texts = [
    { label: "seo-and-audits.md", file: seoDoc, pick: () => true, needFull: true },
    { label: "ci-tests.mjs header", file: path.join(dir, "ci-tests.mjs"), pick: (l, k, all) => all.slice(0, k + 1).every((x) => x.startsWith("//")) },
    { label: "full.yml header", file: fullYml, pick: (l, k, all) => all.slice(0, k + 1).every((x) => x.startsWith("#")) },
  ];
  for (const t of texts) {
    if (!fs.existsSync(t.file)) { bad.push(t.label + ": " + t.file + " is not there"); continue; }
    const lines = fs.readFileSync(t.file, "utf8").split(/\r?\n/);
    let found = 0, namesFull = false;
    lines.forEach((l, k) => {
      if (!t.pick(l, k, lines)) return;
      const ks = [];
      for (const m of l.matchAll(/search skill mutants, shard (?:\d+|i) of (\d+)/g)) ks.push(Number(m[1]));
      for (const m of l.matchAll(/--shard (?:\d+|i)\/(\d+)/g)) ks.push(Number(m[1]));
      for (const m of l.matchAll(/search skill (\d+) shards/g)) ks.push(Number(m[1]));
      for (const m of l.matchAll(/\[shard (?:\d+|i) of (\d+)\]/g)) ks.push(Number(m[1]));
      for (const m of l.matchAll(/search skill (one|two|three|four|five|six|seven|eight) shards/g)) ks.push(NUM[m[1]]);
      if (ks.length === 0) return;
      found++;
      for (const x of ks) if (x !== N) bad.push(t.label + " line " + (k + 1) + ": says " + x + " shards, full.yml holds " + N);
      for (const w of l.match(/[A-Za-z0-9_.-]+\.yml\b/g) || []) { if (w === "full.yml") namesFull = true; else bad.push(t.label + " line " + (k + 1) + ": names the workflow " + w + " next to the shard count, the mutants run in full.yml"); }
    });
    if (found === 0) bad.push(t.label + ": names no shard count of the search skill mutants (the text cannot be compared with full.yml)");
    else if (t.needFull && !namesFull) bad.push(t.label + ": the line with the shard count does not name full.yml");
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 17: the doc, the ci-tests.mjs header and the full.yml header say the same number of search skill mutant shards as full.yml holds, and name full.yml as the workflow", ok, detail); }

// cases 18 to 21: --file NAME (repeatable, only with --mutants, not with --shard) starts only the named entries, with their mutants words
const three = () => [
  { file: "test-a.mjs", plain: [], mutants: ["--mutants", "--only", "a"] },
  { file: "test-b.mjs", plain: [], mutants: [] },
  { file: "test-c.mjs", plain: [], mutants: ["--mutants"] },
];
const N3 = ["test-a.mjs", "test-b.mjs", "test-c.mjs"];
{ const [ok, detail] = T(() => {
  const bad = [];
  { const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, ["--mutants", "--file", "test-c.mjs"]);
    if (r.code !== 0 || r.last !== "ci-tests: 1 of 1 green" || started(d, "test-c.mjs").length !== 1 || started(d, "test-a.mjs").length !== 0 || started(d, "test-b.mjs").length !== 0) bad.push("one file: exit " + r.code + ", last \"" + r.last + "\""); }
  { const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, ["--mutants", "--file", "test-c.mjs", "--file", "test-a.mjs"]);
    const sa = started(d, "test-a.mjs"), sc = started(d, "test-c.mjs");
    if (r.code !== 0 || r.last !== "ci-tests: 2 of 2 green" || sa.length !== 1 || JSON.stringify(sa[0]) !== JSON.stringify(["--mutants", "--only", "a"]) || sc.length !== 1 || started(d, "test-b.mjs").length !== 0 || r.lines.indexOf("ci-tests: test-a.mjs --mutants --only a") > r.lines.indexOf("ci-tests: test-c.mjs --mutants")) bad.push("two files: exit " + r.code + ", last \"" + r.last + "\""); }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 18: --mutants --file NAME (twice) starts only the named entries, in list order, each with its own mutants words", ok, detail); }
{ const [ok, detail] = T(() => {
  const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, ["--mutants", "--file", "test-b.mjs"]);
  return [r.code === 0 && r.lines.some((l) => l.includes("test-b.mjs") && l.includes("no seeded faults")) && nothingStarted(d, N3), "exit " + r.code + ", out \"" + r.out.slice(0, 160) + "\""];
}); check("case 19: --file naming an entry with an empty mutants list skips it with one line and starts nothing", ok, detail); }
{ const [ok, detail] = T(() => {
  const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, ["--mutants", "--file", "test-a.mjs", "--file", "test-z.mjs"]);
  return [r.code === 1 && r.lines.some((l) => l.startsWith("STOP: ") && l.includes("test-z.mjs")) && nothingStarted(d, N3), "exit " + r.code + ", out \"" + r.out.slice(0, 160) + "\""];
}); check("case 20: --file with a name that is not in the list is a STOP (exit 1), nothing started", ok, detail); }
{ const [ok, detail] = T(() => {
  const bad = [];
  for (const [what, extra] of [["no --mutants", ["--file", "test-a.mjs"]], ["with --shard", ["--mutants", "--shard", "1/3", "--file", "test-a.mjs"]], ["no value", ["--mutants", "--file"]]]) {
    const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, extra);
    if (r.code !== 2 || !r.lines.some((l) => l.startsWith("Usage: ")) || !nothingStarted(d, N3)) bad.push(what + ": exit " + r.code);
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 21: --file without --mutants, with --shard, or with no value is the usage line and exit 2, nothing started", ok, detail); }

{ const [ok, detail] = T(() => {
  const bad = [];
  { const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, ["--mutants", "--file", "test-a.mjs", "--file", "test-c.mjs", "--slice", "test-a.mjs", "1/2", "--slice", "test-a.mjs", "2/2"]);
    const sa = started(d, "test-a.mjs"), sc = started(d, "test-c.mjs");
    if (r.code !== 0 || r.last !== "ci-tests: 3 of 3 green" || JSON.stringify(sa) !== JSON.stringify([["--mutants", "--only", "a", "--mutant-slice", "1/2"], ["--mutants", "--only", "a", "--mutant-slice", "2/2"]]) || sc.length !== 1 || sc[0].includes("--mutant-slice") || started(d, "test-b.mjs").length !== 0) bad.push("two slices: exit " + r.code + " last " + r.last + " a " + JSON.stringify(sa) + " c " + JSON.stringify(sc)); }
  for (const [what, extra] of [["slice of a name with no --file", ["--mutants", "--file", "test-a.mjs", "--slice", "test-c.mjs", "1/2"]], ["slice 3/2", ["--mutants", "--file", "test-a.mjs", "--slice", "test-a.mjs", "3/2"]], ["slice 0/2", ["--mutants", "--file", "test-a.mjs", "--slice", "test-a.mjs", "0/2"]]]) {
    const d = mkdir({ "test-a.mjs": 0, "test-b.mjs": 0, "test-c.mjs": 0 }, three()); const r = go(d, extra);
    if (r.code !== 2 || !r.lines.some((l) => l.startsWith("Usage: ")) || !nothingStarted(d, N3)) bad.push(what + ": exit " + r.code);
  }
  return [bad.length === 0, bad.join(" | ")];
}); check("case 22: --slice NAME j/s starts NAME once per slice with --mutant-slice j/s after its mutants words; a slice of a name with no --file or a bad j/s is the usage line, exit 2", ok, detail); }

fs.rmSync(tmp, { recursive: true, force: true });
const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).map((r) => r.name.split(":")[0]);
console.log(`${passed}/${results.length} passed${failed.length ? "; FAILED: " + failed.join(", ") : ""}`);
process.exit(passed === results.length ? 0 : 1);
