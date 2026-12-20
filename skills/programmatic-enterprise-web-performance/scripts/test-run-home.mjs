// Usage: node test-run-home.mjs [--scripts <dir>] [--no-mutants] [--mutants]
// Proof of lib-home.mjs (where a run lives: the client's folder, else the engine's), of state.mjs locate and its CLI, of doctor --homes
// and of lib-pipeline hostOf over schemas/host-norm-cases.json. Temp folders only; every root comes through an env object.
// Plain run = the checks; --mutants = the checks, then 10 seeded faults, each of which must turn its named check red.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { testTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const opt = (k, d = null) => (A.includes(k) ? A[A.indexOf(k) + 1] : d);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(opt("--scripts", here));
const node = process.execPath;
process.env.PEWP_ENGINE_PARTS ??= path.join(here, "..", "schemas", "engine-parts.json");   // a mutant copy of scripts/ has no schemas/ beside it
const REPO_ROOT = path.resolve(here, "..", "..", "..");   // a "../" mutant target is resolved from here, never from the temp copy
const CLI = process.env.RUN_HOME_CLI || path.join(REPO_ROOT, "tools", "omnikom-cli", "omnikom.mjs");   // a mutant run points this at a patched COPY
const CASES = path.join(here, "..", "schemas", "host-norm-cases.json");
const MERGE_LINE = "merge them with the JOB-13 A3 merge tool; never pick one";
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href);

const mkd = (...p) => { fs.mkdirSync(path.join(...p), { recursive: true }); return path.join(...p); };
const put = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const norm = (p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
const snap = (dir) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); out.push(f + (e.isDirectory() ? "/" : ":" + fs.statSync(f).size)); if (e.isDirectory()) walk(f); } }; walk(dir); return out.sort().join("\n"); };
const newTmp = () => fs.realpathSync(testTmp("pewp-home-"));
// one world: workspace, engine root and a machine-file fixture, each its own folder
function world({ machine = null } = {}) {
  const tmp = newTmp(), ws = mkd(tmp, "ws"), engine = mkd(tmp, "engine"), mfile = path.join(tmp, "machine.json");
  if (machine) put(mfile, JSON.stringify({ workspaceDir: machine === true ? ws : machine }));
  return { tmp, ws, engine, mfile, env: { PEWP_WORKSPACE_DIR: ws, PEWP_ENGINE_DIR: engine, OMNIKOM_MACHINE_FILE: mfile } };
}
const run = (w, id, key, host = "example.com") => mkd(w.ws, "clients", id, "site-checks", key ?? host);
const attempt = (fn) => { try { return { v: fn() }; } catch (e) { return { e }; } };

export async function runChecks(dir) {
  const results = [];
  const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail: ok ? "" : String(detail).slice(0, 400) });
  const H = await imp(dir, "lib-home.mjs"), ST = await imp(dir, "state.mjs"), LP = await imp(dir, "lib-pipeline.mjs");
  const URL1 = "https://www.Example.com/page";
  const SH = newTmp();   // the shell folder of every spawned script: a temp folder, never one inside the repository

  { // T1
    const w = world(); run(w, "acme", "example.com");
    const r = attempt(() => H.runFolderOf(URL1, { env: w.env })).v ?? {};
    const c = path.join(w.ws, "clients", "acme");
    check("T1: a client folder with site-checks/<host> is the home (data = that client folder)", r.home === "client" && norm(r.data ?? "x") === norm(c) && norm(r.client ?? "x") === norm(c) && norm(r.runDir ?? "x") === norm(path.join(c, "site-checks", "example.com")) && norm(r.pewp ?? "x") === norm(path.join(c, "site-checks", "example.com", ".pewp")), JSON.stringify(r));
    const cli = spawnSync(node, [path.join(dir, "state.mjs"), URL1, "--init", "audit-live"], { cwd: SH, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 60_000, windowsHide: true });
    check("T1: state.mjs <url> --init with no --cwd writes the run record into the client home", cli.status === 0 && fs.existsSync(path.join(c, "site-checks", "example.com", ".pewp", "state.json")) && !fs.existsSync(path.join(w.engine, "site-checks")), (cli.stderr || "") + (cli.stdout || ""));
  }
  { // T2
    const w = world(); mkd(w.engine, "site-checks", "example.com");
    const r = attempt(() => H.runFolderOf("https://example.com/", { env: w.env })).v ?? {};
    check("T2: no client holds the key, the engine does: the engine is the home", r.home === "engine" && norm(r.data ?? "x") === norm(w.engine) && r.client === null, JSON.stringify(r));
  }
  { // T3
    const w = world(); mkd(w.ws, "clients", "acme");
    const r = attempt(() => H.runFolderOf("https://nothing.example.org/", { env: w.env })).v ?? {};
    check("T3: nothing holds the key anywhere: the engine's place (a prospect)", r.home === "engine" && norm(r.data ?? "x") === norm(w.engine) && norm(r.runDir ?? "x") === norm(path.join(w.engine, "site-checks", "nothing.example.org")), JSON.stringify(r));
  }
  { // T4
    const w = world(); run(w, "acme", "example.com"); mkd(w.engine);
    const before = snap(w.tmp);
    const r = attempt(() => H.runFolderOf("https://example.com", { env: w.env })).v ?? {};
    check("T4: an EMPTY site-checks/<host> in a client folder is the home, and the resolver creates nothing", r.home === "client" && snap(w.tmp) === before, JSON.stringify(r) + "\n" + before);
  }
  { // T5
    const w = world(); run(w, "acme", "example.com"); mkd(w.engine, "site-checks", "example.com");
    const a = attempt(() => H.runFolderOf("https://example.com/", { env: w.env }));
    const both = (e, x, y) => e instanceof H.HomeError && Array.isArray(e.paths) && e.paths.length === 2 && [x, y].every((p) => e.paths.some((q) => norm(q) === norm(p)) && e.message.replace(/\\/g, "/").toLowerCase().includes(norm(p).slice(-24))) && e.message.includes(MERGE_LINE);
    check("T5: a client AND an engine folder of one key: HomeError names both paths and the merge line", both(a.e, path.join(w.ws, "clients", "acme", "site-checks", "example.com"), path.join(w.engine, "site-checks", "example.com")), a.e?.message ?? JSON.stringify(a.v));
    const w2 = world(); run(w2, "acme", "example.com"); run(w2, "beta", "example.com");
    const b = attempt(() => H.runFolderOf("https://example.com/", { env: w2.env }));
    check("T5: two client folders of one key: HomeError names both paths", both(b.e, path.join(w2.ws, "clients", "acme", "site-checks", "example.com"), path.join(w2.ws, "clients", "beta", "site-checks", "example.com")), b.e?.message ?? JSON.stringify(b.v));
    const cli = spawnSync(node, [path.join(dir, "state.mjs"), "https://example.com/"], { cwd: SH, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 60_000, windowsHide: true });
    check("T5: state.mjs with a double home: exit 3, one line naming both paths", cli.status === 3 && (cli.stderr || "").trim().split(/\r?\n/).length === 1 && /clients/.test(cli.stderr) && /engine/.test(cli.stderr), cli.status + " " + cli.stderr);
    { // G4b: start.mjs itself refuses the double home before any step
      const before = snap(w.tmp), st = spawnSync(node, [path.join(dir, "start.mjs"), "audit-live", "https://example.com/"], { cwd: SH, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 60_000, windowsHide: true });
      const lines = (st.stderr || "").trim().split(/\r?\n/).filter(Boolean), cp = path.join(w.ws, "clients", "acme", "site-checks", "example.com"), ep = path.join(w.engine, "site-checks", "example.com");
      const txt = (st.stderr || "").replace(/\\/g, "/").toLowerCase();
      check("GRID-HOME G4b: start.mjs on a key with a client AND an engine run folder exits 3, one BLOCKED line naming both paths, and starts no step", st.status === 3 && lines.length === 1 && lines[0].startsWith("BLOCKED: ") && txt.includes(norm(cp).slice(-24)) && txt.includes(norm(ep).slice(-24)) && snap(w.tmp) === before, st.status + " " + (st.stderr || "") + (st.stdout || "").slice(0, 200));
    }
  }
  { // T6
    const w = world(); run(w, "acme", "acme-co");
    const r = attempt(() => H.runFolderOf("profile:acme-co", { env: w.env })).v ?? {};
    check("T6: profile:<slug> resolves to <client>/site-checks/<slug>", r.home === "client" && norm(r.runDir ?? "x") === norm(path.join(w.ws, "clients", "acme", "site-checks", "acme-co")), JSON.stringify(r));
  }
  { // T7
    const w = world(); run(w, "acme", "repo-x"); const repo = mkd(w.tmp, "repo-x");
    const l = attempt(() => ST.locate(repo, { env: w.env })).v ?? {};
    check("T7: a repo-kind target (a path) is not resolved: locate keeps <repo>/.pewp", l.kind === "repo" && norm(l.pewp ?? "x") === norm(path.join(repo, ".pewp")), JSON.stringify(l));
  }
  { // T8
    const a = world(), b = world(); run(a, "acme", "example.com");
    const envBoth = { ...a.env, OMNIKOM_MACHINE_FILE: (put(b.mfile, JSON.stringify({ workspaceDir: b.ws })), b.mfile) };
    const r1 = attempt(() => H.runFolderOf("https://example.com/", { env: envBoth })).v ?? {};
    check("T8: PEWP_WORKSPACE_DIR beats the machine file", r1.home === "client" && norm(r1.data ?? "x") === norm(path.join(a.ws, "clients", "acme")), JSON.stringify(r1));
    const m = world({ machine: true }); run(m, "acme", "example.com");
    const envM = { PEWP_ENGINE_DIR: m.engine, OMNIKOM_MACHINE_FILE: m.mfile };
    const r2 = attempt(() => H.runFolderOf("https://example.com/", { env: envM })).v ?? {};
    check("T8: with no env root, the machine file's workspaceDir is the root", r2.home === "client" && H.workspaceRoot(envM) === m.ws, JSON.stringify(r2));
    const n = world(); mkd(n.tmp, "clients", "acme", "site-checks", "example.com");   // a clients folder beside the engine, no root named
    const envN = { PEWP_ENGINE_DIR: n.engine, OMNIKOM_MACHINE_FILE: path.join(n.tmp, "none.json") };
    const r3 = attempt(() => H.runFolderOf("https://example.com/", { env: envN }));
    check("T8: no env root and no machine file key: no client scan (null root, engine home), never a throw", r3.e === undefined && r3.v?.home === "engine" && H.workspaceRoot(envN) === null && H.workspaceRoot({ PEWP_ENGINE_DIR: n.engine, OMNIKOM_MACHINE_FILE: n.tmp + "/none.json" }) === null, r3.e?.message ?? JSON.stringify(r3.v));
    put(path.join(n.tmp, "nokey.json"), "{}");
    check("T8: a machine file without the key gives null", H.workspaceRoot({ OMNIKOM_MACHINE_FILE: path.join(n.tmp, "nokey.json") }) === null);
  }
  { // T9
    const w = world(); run(w, "acme", "example.com"); const other = mkd(w.tmp, "other");
    const l = attempt(() => ST.locate("https://example.com/", { cwd: other, env: w.env })).v ?? {};
    check("T9: an explicit cwd wins over the resolver (locate)", norm(l.root ?? "x") === norm(path.join(other, "site-checks", "example.com")), JSON.stringify(l));
    const cli = spawnSync(node, [path.join(dir, "state.mjs"), "https://example.com/", "--cwd", other], { cwd: SH, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 60_000, windowsHide: true });
    check("T9: state.mjs --cwd wins over the resolver (CLI)", cli.status === 0 && norm(JSON.parse(cli.stdout || "{}").location?.root ?? "x") === norm(path.join(other, "site-checks", "example.com")), cli.stderr + cli.stdout.slice(0, 200));
  }
  { // T10
    const w = world(); run(w, "acme", "example.com");
    const j = attempt(() => fs.symlinkSync(path.join(w.ws, "clients", "acme"), path.join(w.ws, "clients", "acme-link"), "junction"));
    const a = attempt(() => H.runFolderOf("https://example.com/", { env: w.env }));
    check("T10: a junction to a client folder is not a second home (realpath)", j.e === undefined && a.e === undefined && a.v?.home === "client", (j.e?.message ?? "") + (a.e?.message ?? ""));
  }
  { // T11
    const w = world(); run(w, "acme", "dup.example.com"); mkd(w.engine, "site-checks", "dup.example.com");
    run(w, "acme", "_scratch"); mkd(w.engine, "site-checks", "_scratch");
    run(w, "acme", "compare-a-b"); mkd(w.engine, "site-checks", "compare-a-b");
    mkd(w.ws, "clients", "acme", "site-checks", "solo.example.com", ".pewp", "site-checks", "inner.example.org"); mkd(w.engine, "site-checks", "inner.example.org");
    run(w, "acme", "repo.example.com"); mkd(w.engine, "site-checks", "repo.example.com");
    for (const base of [path.join(w.ws, "clients", "acme", "site-checks", "repo.example.com"), path.join(w.engine, "site-checks", "repo.example.com")]) put(path.join(base, ".pewp", "state.json"), JSON.stringify({ kind: "repo" }));
    const lines = attempt(() => H.homeProblems(w.env)).v ?? [];
    check("T11: homeProblems lists the double with both paths and skips _ names, compare-*, nested .pewp and repo-kind runs", lines.length === 1 && /^FAIL dup\.example\.com: /.test(lines[0]) && lines[0].split(" | ").length === 2 && lines[0].includes("clients") && lines[0].includes("engine"), JSON.stringify(lines));
    const doc = (env) => spawnSync(node, [path.join(dir, "doctor.mjs"), "--homes"], { cwd: SH, env: { ...process.env, ...env }, encoding: "utf8", timeout: 120_000, windowsHide: true });
    const d1 = doc(w.env), o1 = (d1.stdout || "").trim().split(/\r?\n/);
    check("T11: doctor --homes exits 1 on a double and its last line is 'homes: 1 FAIL'", d1.status === 1 && o1[o1.length - 1] === "homes: 1 FAIL" && o1.some((l) => l.startsWith("FAIL dup.example.com")), d1.status + " " + d1.stdout + d1.stderr);
    const c = world(); run(c, "acme", "ok.example.com");
    const d2 = doc(c.env), o2 = (d2.stdout || "").trim().split(/\r?\n/);
    check("T11: doctor --homes exits 0 on a clean tree and says 'homes: 0 FAIL'", d2.status === 0 && o2[o2.length - 1] === "homes: 0 FAIL", d2.status + " " + d2.stdout + d2.stderr);
  }
  { // T12 (the state part)
    const w = world(); run(w, "acme", "example.com"); const sh = mkd(w.tmp, "shell");
    const cli = spawnSync(node, [path.join(dir, "state.mjs"), URL1, "--init", "audit-live"], { cwd: sh, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 60_000, windowsHide: true });
    check("T12: state.mjs <url> --init with no --cwd, from a temp shell folder, writes into the client home and leaves the shell folder and the engine empty", cli.status === 0 && fs.existsSync(path.join(w.ws, "clients", "acme", "site-checks", "example.com", ".pewp", "state.json")) && !fs.existsSync(path.join(sh, "site-checks")) && !fs.existsSync(path.join(w.engine, "site-checks")), (cli.stderr || "") + (cli.stdout || "") + "\n" + snap(w.tmp));
  }
  { // T12 (the seo part): the staff tool reads the client home, not the engine folder
    const w = world(); run(w, "acme", "example.com"); const sh = mkd(w.tmp, "shell");
    const cli = spawnSync(node, [CLI, "seo", "status", URL1, "--json"], { cwd: sh, env: { ...process.env, ...w.env }, encoding: "utf8", timeout: 120_000, windowsHide: true });
    let lf = ""; try { lf = norm(String(JSON.parse(cli.stdout).data?.logFile ?? JSON.parse(cli.stdout).logFile ?? "")); } catch { lf = ""; }
    check("T12: omnikom seo status <url>, from a temp shell folder, gives a logFile under the client home and not under the engine", lf.startsWith(norm(path.join(w.ws, "clients", "acme", "site-checks", "example.com", ".pewp"))) && !lf.startsWith(norm(w.engine)), (cli.stdout || "").slice(0, 400) + (cli.stderr || "").slice(0, 400));
  }
  { // T14
    const w = world(); run(w, "acme", "dup.example.com"); mkd(w.engine, "site-checks", "dup.example.com");
    const doc = (env, drop) => { const e = { ...process.env, ...env }; for (const k of drop) delete e[k]; return spawnSync(node, [path.join(dir, "doctor.mjs"), "--homes"], { cwd: SH, env: e, encoding: "utf8", timeout: 120_000, windowsHide: true }); };
    const d1 = doc(w.env, []), o1 = (d1.stdout || "").trim().split(/\r?\n/);
    check("T14: doctor --homes with a workspace prints the line 'workspace: set' (no path) before the FAIL lines, and the last line stays 'homes: 1 FAIL'", o1[0] === "workspace: set" && o1.findIndex((l) => l.startsWith("FAIL ")) === 1 && o1[o1.length - 1] === "homes: 1 FAIL" && !o1[0].includes(path.sep), d1.status + " " + d1.stdout + d1.stderr);
    const n = world(), env2 = { PEWP_ENGINE_DIR: n.engine, OMNIKOM_MACHINE_FILE: path.join(n.tmp, "none.json") };
    mkd(n.engine, "site-checks", "solo.example.com");
    const d2 = doc(env2, ["PEWP_WORKSPACE_DIR"]), o2 = (d2.stdout || "").trim().split(/\r?\n/);
    check("T14: doctor --homes with no workspace prints 'workspace: none, client folders not scanned' first, then 'homes: 0 FAIL'", d2.status === 0 && o2[0] === "workspace: none, client folders not scanned" && o2[o2.length - 1] === "homes: 0 FAIL", d2.status + " " + d2.stdout + d2.stderr);
  }
  { // T13
    const cases = JSON.parse(fs.readFileSync(CASES, "utf8"));
    const bad = cases.filter((c) => attempt(() => LP.hostOf(c.input)).v !== c.expected).map((c) => c.input);
    check("T13: lib-pipeline hostOf gives every expected host of schemas/host-norm-cases.json", cases.length >= 12 && !bad.length, "differ: " + bad.join(" "));
  }
  return results;
}

// ---------------- mutants ----------------
const MUTANTS = [
  { name: "two folders pick the first", file: "lib-home.mjs", from: "if (found.length > 1) throw new HomeError(key, found);", to: "if (false) throw new HomeError(key, found);", expect: [/^T5:/] },
  { name: "the client folder is not looked at", file: "lib-home.mjs", from: "const root = workspaceRoot(env);", to: "const root = null;", expect: [/^T1:/] },
  { name: "a literal root", file: "lib-home.mjs", from: "return fromMachine ?? null;", to: "return fromMachine ?? path.resolve(engineRoot(env), \"..\");", expect: [/^T8:/] },
  { name: "env and machine file swapped", file: "lib-home.mjs", from: "if (env.PEWP_WORKSPACE_DIR) return env.PEWP_WORKSPACE_DIR;\n  const fromMachine = machineWorkspace(env);", to: "const fromMachine = machineWorkspace(env);\n  if (fromMachine) return fromMachine;\n  if (env.PEWP_WORKSPACE_DIR) return env.PEWP_WORKSPACE_DIR;", expect: [/^T8:/] },
  { name: "an empty site-checks/<key> is not a home", file: "lib-home.mjs", from: "?.isDirectory() === true;", to: "?.isDirectory() === true && fs.readdirSync(dir).length > 0;", expect: [/^T4:/] },
  { name: "realpath not compared", file: "lib-home.mjs", from: "const real = (p) => fs.realpathSync(p);", to: "const real = (p) => p;", expect: [/^T10:/] },
  { name: "nested .pewp counted", file: "lib-home.mjs", from: "// nested .pewp is never a key: a run inside a run's own store", to: "for (const n of dirsOf(path.join(sc, key, \".pewp\", \"site-checks\"))) add(n, path.join(sc, key, \".pewp\", \"site-checks\", n));", expect: [/^T11:/] },
  { name: "state.mjs keeps process.cwd() as default", file: "state.mjs", from: 'locate(a[0], { cwd: opt("--cwd") || undefined })', to: 'locate(a[0], { cwd: opt("--cwd") || process.cwd() })', expect: [/^T12:/] },
  { name: "seo.mjs keeps data: skillDir", file: "../../../tools/omnikom-cli/commands/seo.mjs", from: "data: dataOf(url, ctx.env, skillDir), url, client: undefined }));\n  if (verb === 'station'", to: "data: skillDir, url, client: undefined }));\n  if (verb === 'station'", expect: [/^T12:/] },
  { name: "the workspace line is dropped", file: "doctor.mjs", from: 'console.log(workspaceRoot() ? "workspace: set" : "workspace: none, client folders not scanned"); ', to: "", expect: [/^T14:/] },
  { name: "start.mjs picks a double home", file: "start.mjs", from: 'if (e?.name === "HomeError") die("BLOCKED: " + e.message, 3);', to: 'if (false) die("BLOCKED: " + e.message, 3);', expect: [/^GRID-HOME G4b/] },
  { name: "the trailing dot is kept", file: "lib-pipeline.mjs", from: ".replace(/^www\\./, \"\").replace(/\\.$/, \"\")", to: ".replace(/^www\\./, \"\")", expect: [/^T13:/] },
];

const main = async () => {
  const res = await runChecks(scriptsDir);
  for (const r of res) console.log((r.ok ? "ok   " : "FAIL ") + r.name + (r.ok ? "" : "\n     " + r.detail));
  let failed = res.filter((r) => !r.ok).length;
  console.log(failed ? "RUN-HOME TEST FAIL: " + failed + " of " + res.length : "RUN-HOME TEST PASS: " + res.length + " of " + res.length);
  if (!failed && A.includes("--mutants") && !A.includes("--no-mutants")) {
    let caught = 0;
    const only = opt("--only"), picked = only ? MUTANTS.filter((m) => m.name.includes(only)) : MUTANTS;   // --only <part of a name>: run just that mutant
    if (only && !picked.length) { console.log("FAIL --only " + only + ": no mutant has that name"); failed++; }
    for (const mu of picked) {
      const mdir = newTmp(), sdir = path.join(mdir, "scripts");
      fs.cpSync(scriptsDir, sdir, { recursive: true });
      fs.mkdirSync(path.join(mdir, "schemas"), { recursive: true }); fs.copyFileSync(path.join(here, "..", "schemas", "engine-parts.json"), path.join(mdir, "schemas", "engine-parts.json"));   // lib-position.mjs imports ../schemas/engine-parts.json (d2548e63): every mutant copy carries it
      let target = path.join(sdir, mu.file), cliCopy = null;
      if (mu.file.startsWith("../")) {   // a CLI file: patch a copy of tools/omnikom-cli under the temp folder; the repository stays untouched
        const rel = path.relative(REPO_ROOT, path.resolve(here, mu.file));
        fs.cpSync(path.join(REPO_ROOT, "tools", "omnikom-cli"), path.join(mdir, "tools", "omnikom-cli"), { recursive: true, filter: (s) => !/[\\/]test([\\/]|$)/.test(path.relative(path.join(REPO_ROOT, "tools", "omnikom-cli"), s)) });
        target = path.join(mdir, rel); cliCopy = path.join(mdir, "tools", "omnikom-cli", "omnikom.mjs");
      }
      const src = fs.readFileSync(target, "utf8"), count = src.split(mu.from).length - 1;
      if (count !== 1) { console.log("FAIL mutant \"" + mu.name + "\": patch target found " + count + " times in " + mu.file); failed++; continue; }
      fs.writeFileSync(target, src.replace(mu.from, () => mu.to));
      const chk = spawnSync(node, ["--check", target], { encoding: "utf8", timeout: 60_000 });
      if (chk.status) { console.log("FAIL mutant \"" + mu.name + "\": does not parse " + chk.stderr.slice(0, 200)); failed++; continue; }
      const r2 = await (async () => { try { return await runChecksCopy(sdir, cliCopy); } catch (e) { return [{ name: "crashed", ok: false, detail: String(e) }]; } })();
      const red = r2.filter((r) => !r.ok), missing = mu.expect.filter((re) => !red.some((r) => re.test(r.name)));
      const ok = red.length > 0 && !missing.length && !red.some((r) => r.name === "crashed");
      if (ok) caught++; else failed++;
      console.log((ok ? "RED (caught) " : "FAIL (survived) ") + mu.name + ": " + red.length + " red" + (red[0] ? " e.g. " + red[0].name.slice(0, 70) : ""));
    }
    console.log(failed ? "MUTANTS FAIL: " + caught + " of " + picked.length + " caught" : "MUTANTS PASS: " + caught + " of " + picked.length + " caught");
  }
  process.exit(failed ? 1 : 0);
};
// a mutant copy is a different module graph: a child run of this file with --scripts <copy> gives its results
async function runChecksCopy(sdir, cliCopy) {
  const env = cliCopy ? { ...process.env, RUN_HOME_CLI: cliCopy, OMNIKOM_REPO_ROOT: REPO_ROOT } : process.env;
  const r = spawnSync(node, [path.join(here, "test-run-home.mjs"), "--scripts", sdir, "--no-mutants"], { env, encoding: "utf8", timeout: 600_000, windowsHide: true });
  const out = String(r.stdout).split(/\r?\n/).filter((l) => /^(ok   |FAIL )/.test(l)).map((l) => ({ ok: l.startsWith("ok   "), name: l.slice(5) }));
  // a copy that gives no check lines did not run: a harness fault, never a survived mutant
  return out.length ? out : [{ name: "crashed", ok: false, detail: String(r.stderr || r.error || "").slice(-400) }];
}
await main();
