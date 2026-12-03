// test-store: the one store resolver (CLIENT-DATA-STORE job A, scripts/lib-store.mjs). Offline: every case runs on a throwaway git checkout in the temp
// folder (a copy of these scripts, the CLI and the collector's source), so nothing is written into this repository or its real store.
// Usage: node test-store.mjs [--no-mutants] [--mutant <part of a name>] [--json]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker, J, W, mkTmp, rmTmp, walk, main } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL_REL = "skills/programmatic-enterprise-web-performance";
const realSkill = path.resolve(here, "..");
const realRepo = path.resolve(realSkill, "..", "..");
const n = (p) => { const s = String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, ""); return process.platform === "win32" ? s.toLowerCase() : s; };
const under = (p, dir) => n(p).startsWith(n(dir) + "/");
const exists = (p) => fs.existsSync(p);
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const json = (p) => { try { return J(p); } catch { return null; } };
const DAY = "\\d{4}-\\d{2}-\\d{2}";

// ---- the rule "no tool of ours runs git clean with -x or -X" (it would delete the ignored store)
const CLEAN = "cle" + "an";
export function cleanHits(text) {
  const hits = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const re = new RegExp("\\bgit\\b[^\\n]*?\\b" + CLEAN + "\\b|[\"'\`]" + CLEAN + "[\"'\`]", "gi");
    for (let m; (m = re.exec(line));) {
      for (const tok of line.slice(m.index + m[0].length).split(/[\s,\[\]"'`()]+/).filter(Boolean)) {
        if (!tok.startsWith("-")) break;
        if (/^-[a-zA-Z]*[xX][a-zA-Z]*$/.test(tok)) { hits.push({ line: i + 1, text: line.trim().slice(0, 160) }); return; }
      }
    }
  });
  return hits;
}
const codeFiles = (dir) => {
  const out = [];
  const go = (d) => { if (!exists(d)) return; for (const x of fs.readdirSync(d, { withFileTypes: true })) { if (x.name === "node_modules" || x.name.startsWith(".")) continue; const p = path.join(d, x.name); if (x.isDirectory()) go(p); else if (/\.(mjs|js|cjs|ts|ps1|sh|cmd|bat|json)$/.test(x.name)) out.push(p); } };
  go(dir); return out;
};

// ---- the throwaway world
const FX_STEP = `// a step of the fixture manifest: a child writer of the run that holds the lock
import fs from "node:fs";
import path from "node:path";
const pewp = path.resolve(process.argv[2]);
let child = "ok";
try { const S = await import("./lib-store.mjs"); S.lockRun(path.dirname(pewp)).release(); } catch (e) { child = "REFUSED " + e.message; }
fs.mkdirSync(pewp, { recursive: true });
fs.writeFileSync(path.join(pewp, "one.json"), JSON.stringify({ pewp, child, at: Date.now() }));
if (child !== "ok") { console.log(child); process.exit(1); }
console.log("OK one");
`;
const PROBE = `// asks the libs of this copy; prints one JSON line
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.dirname(here);
const [cmd, a, b] = process.argv.slice(2);
const out = (o) => console.log("PROBE " + JSON.stringify(o));
const state = () => import("./state.mjs");
if (cmd === "locate") { const S = await state(); const l = S.locate(a, { cwd: b || S.SKILL_HOME }); const m = S.locate(a, { cwd: b || S.SKILL_HOME }); out({ ...l, again: m.pewp }); }
if (cmd === "peek") { const S = await state(); out(S.locate(a, { cwd: S.SKILL_HOME, claim: false })); }
if (cmd === "vars") { const P = await import("./lib-pipeline.mjs"); out(P.makeVars({ url: a, client: "x", skillDir: skill, data: b || skill })); }
if (cmd === "lock" || cmd === "hold") {
  const L = await import("./lib-store.mjs");
  try {
    const l = L.lockRun(a);
    if (cmd === "hold") {   // the holder starts a child that locks the same run, and a child that looks the site up after CURRENT moved on
      const env = { ...process.env, ...l.env };
      const kid = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "lock", a], { env, encoding: "utf8" });
      const current = path.join(path.dirname(a), "CURRENT"), was = fs.readFileSync(current, "utf8");
      fs.mkdirSync(path.join(path.dirname(a), "2030-01-01-other"), { recursive: true });
      fs.writeFileSync(current, "2030-01-01-other");
      const look = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "locate", b], { env, encoding: "utf8" });
      fs.writeFileSync(current, was);
      const file = JSON.parse(fs.readFileSync(path.join(a, "RUN.lock"), "utf8"));
      l.release();
      out({ ok: true, pid: process.pid, file, kid: kid.status, kidOut: kid.stdout + kid.stderr, look: look.stdout, after: fs.existsSync(path.join(a, "RUN.lock")) });
    } else { l.release(); out({ ok: true }); }
  } catch (e) { out({ ok: false, code: e.exitCode ?? null, message: e.message }); process.exitCode = e.exitCode || 1; }
}
if (cmd === "profile") { const P = await import("../collector/src/profiles.mjs"); out(P.getProfile(a, "us")); }
`;
const step = (id, over = {}) => ({ id, module: "m", what: "step " + id, script: "scripts/fx-step.mjs", args: ["{pewp}", "--cwd", "{skill}"], inputs: [], outputs: ["{pewp}/one.json"], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 1, evidence: ["{pewp}/one.json"], kind: "derived", maxAgeDays: 30, ...over });
const CLI_RUN = `// calls this checkout's own CLI with a skill check that passes (a test never reads the real skills folder)
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const repo = path.dirname(fileURLToPath(import.meta.url));
const { main } = await import(pathToFileURL(path.join(repo, "tools", "omnikom-cli", "omnikom.mjs")).href);
const r = await main(process.argv.slice(2), { env: { ...process.env }, seo: { skillCheck: () => ({ ok: true, problems: [] }) } });
console.log("CLI " + JSON.stringify(r));
`;

function world(sdir, extra = []) {
  const tmp = fs.realpathSync.native(mkTmp("store"));
  const repo = path.join(tmp, "main"), skill = path.join(repo, SKILL_REL), scripts = path.join(skill, "scripts"), home = path.join(tmp, "home");
  fs.mkdirSync(home, { recursive: true });
  fs.cpSync(sdir, scripts, { recursive: true });
  fs.cpSync(path.join(realSkill, "collector", "src"), path.join(skill, "collector", "src"), { recursive: true });
  const cli = path.join(realRepo, "tools", "omnikom-cli");
  fs.cpSync(cli, path.join(repo, "tools", "omnikom-cli"), { recursive: true, filter: (s) => !/[\\/](test|node_modules)$/.test(s.slice(cli.length)) });
  fs.cpSync(path.join(realRepo, "tools", "proc-guard"), path.join(repo, "tools", "proc-guard"), { recursive: true });
  fs.copyFileSync(path.join(realRepo, "tools", "with-env.mjs"), path.join(repo, "tools", "with-env.mjs"));
  fs.copyFileSync(path.join(realRepo, ".gitignore"), path.join(repo, ".gitignore"));
  fs.mkdirSync(path.join(repo, "factory", "worker"), { recursive: true });
  fs.copyFileSync(path.join(realRepo, "factory", "worker", "lead-endpoint.mjs"), path.join(repo, "factory", "worker", "lead-endpoint.mjs"));   // the CLI imports it when it starts
  W(path.join(skill, "pipeline.json"), { version: 1, name: "t", what: "t", steps: [step("one")] });
  W(path.join(scripts, "fx-step.mjs"), FX_STEP);
  W(path.join(scripts, "probe.mjs"), PROBE);
  W(path.join(repo, "cli-run.mjs"), CLI_RUN);
  W(path.join(repo, "clients", "acme", "board.json"), { host: "www.Acme.example" });
  W(path.join(repo, "clients", "TEMPLATE", "board.json"), { host: "template.example" });
  W(path.join(repo, "test-sites", "demo-site", "board.json"), { kind: "test-site", host: "demo.example", name: "Demo" });
  for (const p of extra) {
    const f = path.join(repo, p.file), src = fs.readFileSync(f, "utf8");
    if (src.split(p.from).length !== 2) throw new Error("the patch target is not there exactly once in " + p.file + " (the patch did not apply)");
    fs.writeFileSync(f, src.replace(p.from, () => p.to));
  }
  const clean = { ...process.env, USERPROFILE: home, HOME: home, LOCALAPPDATA: path.join(home, "local"), PEWP_NETGUARD_LOG: path.join(tmp, "net.log"), NODE_OPTIONS: "", GIT_CONFIG_NOSYSTEM: "1" };
  for (const k of Object.keys(clean)) if (/^(OMNIKOM_|OMNIFRAME_|DATA_POOL$|READER_HOME$|GIT_DIR$|GIT_WORK_TREE$|GIT_COMMON_DIR$|GIT_INDEX_FILE$)/.test(k)) delete clean[k];
  const git = (dir, ...a) => { const r = spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-c", "core.hooksPath=.nohooks", ...a], { encoding: "utf8", env: clean, timeout: 60000 }); if (r.status !== 0) throw new Error("git " + a.join(" ") + ": " + r.stderr); return r.stdout.trim(); };
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "fixture");
  const wt = path.join(tmp, "builder-one");
  git(repo, "worktree", "add", "-q", "-b", "builder", wt);
  const node = (file, argv = [], { env = {}, cwd = repo } = {}) => {
    const r = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(scripts, "netguard-import.mjs")).href, file, ...argv], { cwd, env: { ...clean, ...env }, encoding: "utf8", timeout: 120000, windowsHide: true });
    return { code: r.status, so: r.stdout || "", se: r.stderr || "", out: (r.stdout || "") + (r.stderr || "") };
  };
  const probe = (argv, o = {}) => { const r = node(path.join(o.scripts || scripts, "probe.mjs"), argv, o); const l = r.so.split("\n").filter((x) => x.startsWith("PROBE ")).pop(); return { ...r, j: l ? JSON.parse(l.slice(6)) : {} }; };
  const start = (argv, o = {}) => node(path.join(o.scripts || scripts, "start.mjs"), argv, o);
  const omni = (argv, o = {}) => { const r = node(path.join(repo, "cli-run.mjs"), [...argv, "--json"], o); const l = r.so.split("\n").filter((x) => x.startsWith("CLI ")).pop(); const res = l ? JSON.parse(l.slice(4)) : {}; let obj = null; try { obj = JSON.parse(res.stdout ?? res.out); } catch {} return { ...r, exit: res.code ?? res.exit, res, obj, text: JSON.stringify(res) + r.se }; };
  const store = path.join(repo, "client-data");
  const runsDir = (slug, host, root = store) => path.join(root, ...slug.split("/"), "runs", host);
  const current = (slug, host, root = store) => (read(path.join(runsDir(slug, host, root), "CURRENT")) || "").trim();
  const runs = (slug, host) => { try { return fs.readdirSync(runsDir(slug, host), { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort(); } catch { return []; } };
  return { tmp, repo, skill, scripts, wt, store, node, probe, start, omni, git, runsDir, current, runs, clean };
}

// a process id that is certainly dead: a child that has ended
const deadPid = () => spawnSync(process.execPath, ["-e", ""], { timeout: 30000 }).pid;

async function scenarios(sdir, mu) {
  const results = [], ok = checker(results);
  const w = world(sdir, mu?.extra || []);
  const part = async (label, fn) => { if (mu?.parts && !mu.parts.includes(label)) return; try { await fn(); } catch (e) { ok(label + " ran to its end", false, e.stack || e.message); } };

  await part("rule 1", () => {
    const env = path.join(w.tmp, "elsewhere");
    const a = w.probe(["locate", "https://other.example/"], { env: { OMNIKOM_CLIENT_DATA: env } });
    ok("1 root: the env OMNIKOM_CLIENT_DATA is the store's root", under(a.j.pewp, env) && !exists(w.store), a.out);
    const b = w.probe(["locate", "https://other.example/"]);
    ok("1 root: without the env the store is client-data beside the checkout's git folder", under(b.j.pewp, w.store), b.out);
    const c = w.probe(["locate", "https://other.example/"], { scripts: path.join(w.wt, SKILL_REL, "scripts") });
    ok("1 root: a worktree of the checkout resolves the same store and the same current run", c.j.pewp !== undefined && n(c.j.pewp) === n(b.j.pewp) && !exists(path.join(w.wt, "client-data")), c.out);
    const bare = path.join(w.tmp, "no-git", "skill");
    fs.cpSync(w.scripts, path.join(bare, "scripts"), { recursive: true });
    const d = w.probe(["locate", "https://other.example/"], { scripts: path.join(bare, "scripts"), cwd: bare });
    const said = d.se.split("\n").filter((l) => /not in a git repository/.test(l));
    ok("1 outside a git repository the run stays in <skill>/site-checks/<host> and one printed line says so", n(d.j.pewp) === n(path.join(bare, "site-checks", "other.example", ".pewp")) && said.length === 1 && !exists(path.join(bare, "client-data")) && !exists(path.join(w.tmp, "no-git", "client-data")), d.out);
  });

  await part("rule 2", () => {
    const wtScripts = path.join(w.wt, SKILL_REL, "scripts");
    const a = w.probe(["locate", "https://www.acme.example/page"]);
    const id = w.current("acme", "acme.example");
    ok("2 layout: a client's host runs in <root>/<slug>/runs/<host>/<runid> with .pewp and snapshots in it", new RegExp("^" + DAY + "-main$").test(id) && n(a.j.pewp) === n(path.join(w.runsDir("acme", "acme.example"), id, ".pewp")) && n(a.j.snapshots) === n(path.join(w.runsDir("acme", "acme.example"), id, "snapshots")), a.out + " CURRENT=" + id);
    const v = w.probe(["vars", "https://www.acme.example/"]);
    const run = path.join(w.runsDir("acme", "acme.example"), id);
    ok("2 layout: makeVars gives the same run: {runDir}, {pewp} and {work}", n(v.j.runDir) === n(run) && n(v.j.pewp) === n(run + "/.pewp") && n(v.j.work) === n(run + "/work"), v.out);
    const t = w.probe(["locate", "https://demo.example/"]);
    ok("2 slug: a test site's host goes to test-sites/<slug>", under(t.j.pewp, w.runsDir("test-sites/demo-site", "demo.example")), t.out);
    const u = w.probe(["locate", "https://template.example/"]);
    ok("2 slug: an unknown host (TEMPLATE's board is not a client) goes to _unassigned", under(u.j.pewp, w.runsDir("_unassigned", "template.example")), u.out);
    const p = w.probe(["locate", "profile:foo"]);
    ok("2 slug: profile:<slug> runs under that slug", under(p.j.pewp, w.runsDir("foo", "foo")) && p.j.kind === "profile", p.out);
    const code = path.join(w.tmp, "codebase"); fs.mkdirSync(code);
    const r = w.probe(["locate", code]);
    ok("2 a codebase target keeps .pewp in the codebase", r.j.kind === "repo" && n(r.j.pewp) === n(path.join(code, ".pewp")), r.out);
    const cmp = w.start(["compare", "https://a.example/", "https://b.example/"]);
    ok("2 compare keeps its home under <skill>/site-checks", exists(path.join(w.skill, "site-checks", "compare-a.example-vs-b.example", ".pewp", "state.json")), cmp.out);
    const k = w.probe(["locate", "https://wt.example/"], { scripts: wtScripts });
    ok("2 a run made from a worktree is named <date>-<worktree>", new RegExp("^" + DAY + "-builder-one$").test(w.current("_unassigned", "wt.example")), k.out);
  });

  await part("rule 3", () => {
    const s = w.node(path.join(w.scripts, "state.mjs"), ["https://three.example/", "--init", "audit-live", "--cwd", w.skill]);
    const id = w.current("_unassigned", "three.example");
    ok("3 state.mjs with --cwd <the skill> (as a manifest step calls it) writes into the store", Boolean(id) && exists(path.join(w.runsDir("_unassigned", "three.example"), id, ".pewp", "state.json")) && !exists(path.join(w.skill, "site-checks", "three.example")), s.out);
    const show = w.node(path.join(w.scripts, "state.mjs"), ["https://look.example/", "--show", "--cwd", w.skill]);
    ok("3 state.mjs --show only reads: no run folder is made", !exists(w.runsDir("_unassigned", "look.example")), show.out);
    const a = w.start(["audit-live", "https://start.example/"]);
    const sid = w.current("_unassigned", "start.example");
    ok("3 start.mjs keeps its run in the store", a.code === 0 && Boolean(sid) && exists(path.join(w.runsDir("_unassigned", "start.example"), sid, ".pewp", "state.json")) && !exists(path.join(w.skill, "site-checks", "start.example")), a.out.slice(-1500));
    const own = path.join(w.tmp, "own"); fs.mkdirSync(own);
    const b = w.start(["audit-live", "https://mine.example/", "--cwd", own]);
    ok("3 an explicit --cwd wins, with today's shape", b.code === 0 && exists(path.join(own, "site-checks", "mine.example", ".pewp", "state.json")) && !exists(w.runsDir("_unassigned", "mine.example")), b.out.slice(-1500));
    const st = w.omni(["seo", "status", "https://seo.example/"]);
    ok("3 seo status only reads: no run folder is made", st.obj !== null && !exists(w.runsDir("_unassigned", "seo.example")), st.text);
    const r = w.omni(["seo", "run", "https://seo.example/", "--client", "demo"]);
    const rid = w.current("_unassigned", "seo.example"), pewp = path.join(w.runsDir("_unassigned", "seo.example"), rid, ".pewp");
    ok("3 seo run keeps its log and its steps' files in the store", r.exit === 0 && Boolean(rid) && exists(path.join(pewp, "seo-run.json")) && exists(path.join(pewp, "one.json")) && !exists(path.join(w.skill, "site-checks", "seo.example")), r.text.slice(-1500));
    const s2 = w.omni(["seo", "status", "https://seo.example/"]);
    ok("3 seo status reads that run", Boolean(rid) && s2.obj !== null && n(JSON.stringify(s2.obj)).includes(rid.toLowerCase()), s2.text.slice(-1500));
    ok("5 a step of the run that holds the lock may write it", json(path.join(pewp, "one.json"))?.child === "ok", read(path.join(pewp, "one.json")) || r.text.slice(-1500));
    ok("5 seo run releases its lock when it ends", Boolean(rid) && !exists(path.join(w.runsDir("_unassigned", "seo.example"), rid, "RUN.lock")), r.text.slice(-800));
    const rec = json(path.join(w.runsDir("_unassigned", "seo.example"), rid, "run.json"));
    ok("6 run.json of the run records the code sha and the worktree that wrote it", rec?.sha === w.git(w.repo, "rev-parse", "HEAD") && n(rec?.worktree) === n(w.repo) && rec?.id === rid, JSON.stringify(rec));
  });

  await part("rule 4", () => {
    const host = "four.example", dir = w.runsDir("_unassigned", host);
    W(path.join(dir, "2025-05-05-imported", ".pewp", "state.json"), { imported: true });
    const a = w.probe(["locate", "https://four.example/"]);
    const id = w.current("_unassigned", host);
    ok("4 a run that was only put there (imported) is never made CURRENT: a new one is made", Boolean(id) && id !== "2025-05-05-imported" && under(a.j.pewp, path.join(dir, id)), a.out);
    ok("4 the same run is found again", n(a.j.again) === n(a.j.pewp) && w.runs("_unassigned", host).length === 2, a.out + w.runs("_unassigned", host));
    W(path.join(dir, "2020-01-01-main", "keep.txt"), "x");
    fs.writeFileSync(path.join(dir, "CURRENT"), "2020-01-01-main");
    const s = w.start(["audit-live", "https://four.example/", "--exclude", "^/private/"]);
    const oldState = path.join(dir, "2020-01-01-main", ".pewp", "state.json");
    ok("4 start resumes the CURRENT run, whatever its date", s.code === 0 && exists(oldState) && w.current("_unassigned", host) === "2020-01-01-main" && w.runs("_unassigned", host).length === 3, s.out.slice(-1500));
    const before = read(oldState), count = w.runs("_unassigned", host).length;
    const p = w.start(["audit-live", "https://four.example/", "--fresh", "doctor"]);
    ok("4 --fresh <step> redoes a step of the current run: no new run", p.code === 0 && w.current("_unassigned", host) === "2020-01-01-main" && w.runs("_unassigned", host).length === count, p.out.slice(-1500));
    const kept = read(oldState);
    const f = w.start(["audit-live", "https://four.example/", "--new-run"]);
    const id2 = w.current("_unassigned", host);
    ok("4 start --new-run makes a new dated run and makes it CURRENT", f.code === 0 && id2 !== "2020-01-01-main" && new RegExp("^" + DAY + "-main(-\\d+)?$").test(id2) && w.runs("_unassigned", host).length === count + 1, f.out.slice(-1500) + id2);
    ok("4 nothing of the old run is overwritten", before !== null && read(oldState) === kept, "state.json of the old run changed or is gone");
    const ns = json(path.join(dir, id2, ".pewp", "state.json"));
    ok("4 a new run keeps the remembered options (an --exclude is never forgotten)", JSON.stringify(ns?.start?.options || {}).includes("^/private/"), JSON.stringify(ns?.start));
    const g = w.start(["audit-live", "https://four.example/", "--fresh"]);
    const id3 = w.current("_unassigned", host);
    ok("4 start --fresh makes a new run", g.code === 0 && id3 !== id2 && w.runs("_unassigned", host).length === count + 2, g.out.slice(-1500) + id3);
    // seo run
    const h = "five.example", d5 = w.runsDir("_unassigned", h), url = "https://five.example/";
    const r1 = w.omni(["seo", "run", url, "--client", "demo"]), a1 = w.current("_unassigned", h), one = read(path.join(d5, a1, ".pewp", "one.json"));
    const r2 = w.omni(["seo", "run", url, "--client", "demo"]);
    ok("4 seo run resumes the CURRENT run", r1.exit === 0 && r2.exit === 0 && w.current("_unassigned", h) === a1 && w.runs("_unassigned", h).length === 1 && read(path.join(d5, a1, ".pewp", "one.json")) === one, r2.text.slice(-1500));
    const r3 = w.omni(["seo", "run", url, "--client", "demo", "--fresh", "--only", "one"]);
    ok("4 seo run --fresh --only <step> redoes the step in the current run", r3.exit === 0 && w.current("_unassigned", h) === a1 && w.runs("_unassigned", h).length === 1, r3.text.slice(-1500));
    const mid = read(path.join(d5, a1, ".pewp", "one.json"));
    const r4 = w.omni(["seo", "run", url, "--client", "demo", "--fresh"]), a2 = w.current("_unassigned", h);
    ok("4 seo run --fresh makes a new run and leaves the old one", r4.exit === 0 && a2 !== a1 && w.runs("_unassigned", h).length === 2 && read(path.join(d5, a1, ".pewp", "one.json")) === mid && exists(path.join(d5, a2, ".pewp", "one.json")), r4.text.slice(-1500));
    const r5 = w.omni(["seo", "run", url, "--client", "demo", "--new-run"]), a3 = w.current("_unassigned", h);
    ok("4 seo run --new-run makes a new run", r5.exit === 0 && a3 !== a2 && w.runs("_unassigned", h).length === 3 && exists(path.join(d5, a3, ".pewp", "one.json")), r5.text.slice(-1500));
    const r6 = w.omni(["seo", "resume", url, "--new-run"]);
    ok("4 seo resume takes no --new-run", r6.exit === 2 && w.runs("_unassigned", h).length === 3, r6.text.slice(-800));
  });

  await part("rule 5", () => {
    const host = "six.example", url = "https://six.example/";
    const first = w.omni(["seo", "run", url, "--client", "demo"]);
    const id = w.current("_unassigned", host), run = path.join(w.runsDir("_unassigned", host), id), lock = path.join(run, "RUN.lock");
    const h = w.probe(["hold", run, url]);
    ok("5 RUN.lock names the holder: pid, worktree, time", h.j.file?.pid === h.j.pid && n(h.j.file?.worktree) === n(w.repo) && !Number.isNaN(Date.parse(h.j.file?.time)), h.out);
    ok("5 a child of the holder is not refused", h.j.kid === 0, h.j.kidOut || h.out);
    ok("5 a child of the holder stays in the held run even when CURRENT moves", Boolean(id) && n(h.j.look).includes("probe {") && n(h.j.look).includes(id.toLowerCase()) && !n(h.j.look).includes("2030-01-01-other"), h.j.look || h.out);
    ok("5 the holder's release removes the lock", h.j.after === false, h.out);
    const mine = { pid: process.pid, worktree: "E:/somewhere/else", time: new Date().toISOString(), token: "t1" };
    const state = path.join(run, ".pewp", "seo-run.json"), was = read(state);
    W(lock, mine);
    const a = w.probe(["lock", run]);
    ok("5 a second writer is refused with exit 3 naming the holder", a.code === 3 && a.j.message?.includes(String(process.pid)) && a.j.message.includes("E:/somewhere/else"), a.out);
    const b = w.start(["audit-live", url]);
    ok("5 start.mjs exits 3 naming the holder and writes nothing", b.code === 3 && b.out.includes(String(process.pid)) && !exists(path.join(run, ".pewp", "state.json")), b.out.slice(-1200));
    const c = w.omni(["seo", "run", url, "--client", "demo", "--fresh", "--only", "one"]);
    ok("5 seo run exits 3 naming the holder and writes nothing", c.exit === 3 && c.text.includes(String(process.pid)) && read(state) === was, c.text.slice(-1200));
    const count = w.runs("_unassigned", host).length;
    const d = w.start(["audit-live", url, "--new-run"]);
    ok("5 --new-run does not move CURRENT away from a run that is being written", d.code === 3 && w.current("_unassigned", host) === id && w.runs("_unassigned", host).length === count, d.out.slice(-1200));
    ok("5 the holder's lock is left as it was", json(lock)?.token === "t1", read(lock));
    const gone = deadPid();
    W(lock, { ...mine, pid: gone });
    const e = w.start(["audit-live", url]);
    const said = e.out.split("\n").filter((l) => /RUN\.lock/.test(l) && l.includes(String(gone)));
    ok("5 a dead holder is taken over with one printed line", e.code === 0 && said.length === 1, e.out.slice(-1500));
    ok("5 start.mjs releases its lock when it ends", !exists(lock), read(lock) + e.out.slice(-600));
  });

  await part("rule 7", () => {
    const fake = "console.log('POOL ' + process.env.DATA_POOL);\n";
    const home = path.join(w.tmp, "collector-home");
    W(path.join(home, "src", "collect-amrit.mjs"), fake); fs.mkdirSync(path.join(home, "node_modules", "patchright"), { recursive: true });
    const run = path.join(w.tmp, "seven", "run"), pewp = path.join(run, ".pewp"); fs.mkdirSync(pewp, { recursive: true });
    const a = w.node(path.join(w.scripts, "capture-collect.mjs"), [pewp], { env: { OMNIFRAME_COLLECTOR_HOME: home, DATA_POOL: path.join(w.tmp, "stray") } });
    const pool = (r) => n((r.so.split("\n").find((l) => l.startsWith("POOL ")) || "").slice(5).trim());
    ok("7 capture-collect hands the collector DATA_POOL=<run folder>/datapool", pool(a) === n(path.join(run, "datapool")), a.out);
    W(path.join(w.skill, "collector", "src", "collect-maps.mjs"), fake); fs.mkdirSync(path.join(w.skill, "collector", "node_modules", "patchright"), { recursive: true });
    W(path.join(pewp, "captures", "local", "grid", "requests.json"), { requests: [] });
    const b = w.node(path.join(w.scripts, "capture-collect.mjs"), [pewp, "--only", "maps"]);
    ok("7 capture-collect --only hands it too", pool(b) === n(path.join(run, "datapool")), b.out);
    const cwd = path.join(w.tmp, "collector-cwd"), profiles = path.join(w.tmp, "profiles");
    W(path.join(cwd, ".profiles", "keep.txt"), "x");
    const c = w.probe(["profile", "p1"], { cwd, env: { OMNIKOM_COLLECTOR_PROFILES: profiles, READER_HOME: cwd } });
    ok("7 browser profiles go to the folder OMNIKOM_COLLECTOR_PROFILES names", n(c.j.dir) === n(path.join(profiles, "p1")), c.out);
    ok("7 a profile is seeded (Local State) before any launch", json(path.join(profiles, "p1", "Local State"))?.password_manager?.os_password_blank === false, c.out);
    const local = path.join(w.tmp, "local-app-data");
    const d = w.probe(["profile", "p2"], { cwd, env: { LOCALAPPDATA: local } });
    ok("7 without it they go to %LOCALAPPDATA%/omnikom-collector-profiles", n(d.j.dir) === n(path.join(local, "omnikom-collector-profiles", "p2")), d.out);
    ok("7 an existing .profiles folder stays as it was", JSON.stringify(walk(path.join(cwd, ".profiles")).map((f) => path.basename(f))) === '["keep.txt"]', walk(path.join(cwd, ".profiles")).join(" "));
  });

  await part("rule 8", () => {
    const g = spawnSync("git", ["-C", w.repo, "check-ignore", "-q", "client-data/acme/runs/acme.example/CURRENT"], { env: w.clean, timeout: 30000 });
    ok("8 client-data/ is git-ignored at the repository root", g.status === 0 && w.git(w.repo, "status", "--porcelain", "--", "client-data") === "", "git check-ignore exit " + g.status);
    const list = path.join(w.tmp, "ci-list"), seen = path.join(w.tmp, "seen.txt");
    W(path.join(list, "ci-tests.json"), [{ file: "test-seen.mjs", plain: [], mutants: [] }]);
    W(path.join(list, "test-seen.mjs"), 'import fs from "node:fs";\nfs.writeFileSync(process.env.SEEN_FILE, String(process.env.OMNIKOM_CLIENT_DATA || ""));\n');
    const named = path.join(w.tmp, "a-real-store");
    const r = w.node(path.join(w.scripts, "ci-tests.mjs"), ["--scripts", list], { env: { SEEN_FILE: seen, OMNIKOM_CLIENT_DATA: named } });
    const got = read(seen) || "";
    ok("8 the suite sets OMNIKOM_CLIENT_DATA to a temp store of its own for every test", r.code === 0 && got !== "" && n(got) !== n(named) && under(got, fs.realpathSync.native(os.tmpdir())) | under(got, os.tmpdir()), r.out + " seen=" + got);
    ok("8 this test is in the suite's list", J(path.join(sdir, "ci-tests.json")).some((e) => e.file === "test-store.mjs"), "test-store.mjs is not in ci-tests.json");
    const planted = ["git " + CLEAN + " -fdx", "git -C x " + CLEAN + " --force -d -X", "spawnSync('git', ['" + CLEAN + "', '-fdx'])", 'run(["' + CLEAN + '", "-q", "-x"])'];
    const fine = ["git " + CLEAN + " -fd", "the working tree is " + CLEAN + " -x", "git status # " + CLEAN, "['" + CLEAN + "', '-n']"];
    ok("8 the scan sees git " + CLEAN + " with -x or -X, and nothing else", planted.every((l) => cleanHits(l).length === 1) && fine.every((l) => cleanHits(l).length === 0), JSON.stringify([planted.map((l) => cleanHits(l).length), fine.map((l) => cleanHits(l).length)]));
    const files = [...codeFiles(path.join(realRepo, "tools")), ...codeFiles(path.join(realRepo, "scripts")), ...codeFiles(sdir)];
    const hits = files.flatMap((f) => cleanHits(fs.readFileSync(f, "utf8")).map((h) => f + ":" + h.line + " " + h.text));
    ok("8 no tool of ours runs git " + CLEAN + " with -x or -X (tools/ and scripts/)", files.length > 100 && hits.length === 0, files.length + " files; " + hits.join(" | "));
  });

  rmTmp(w.tmp);
  return results;
}

const M = (name, parts, file, from, to, expect) => ({ name, parts, patches: [{ file, from, to }], expect });
const X = (name, parts, file, from, to, expect) => ({ name, parts, patches: [], extra: [{ file, from, to }], expect });   // a file of the fixture repository outside scripts/
const PROFILES = SKILL_REL + "/collector/src/profiles.mjs";
const MUTANTS = [
  M("the env does not name the root", ["rule 1"], "lib-store.mjs", 'const named = String(env[STORE_ENV] ?? "").trim();', 'const named = "";', [/1 root: the env/]),
  M("outside a repository nothing is said", ["rule 1"], "lib-store.mjs", "if (saidNoGit) return;", "return;", [/1 outside a git repository/]),
  M("the boards are not asked for the slug", ["rule 2"], "lib-store.mjs", "=== bare(host)) return prefix + name;", "=== bare(host)) continue;", [/2 layout: a client's host/, /2 slug: a test site/]),
  M("state.mjs picks the folder itself", ["rule 3"], "state.mjs", "const s = storeRun({ ...who, folder: cwd });", "const s = null;", [/3 state\.mjs with --cwd/, /3 start\.mjs keeps/]),
  M("makeVars picks the folder itself", ["rule 2", "rule 3"], "lib-pipeline.mjs", "const run = runOf({ url, skillDir: skill, data, env, claim });", "const run = null;", [/2 layout: makeVars/]),
  M("the newest folder is the current run", ["rule 4"], "lib-store.mjs", ": readCurrent(hostDir);", ': (fs.existsSync(hostDir) ? fs.readdirSync(hostDir).filter((x) => x !== "CURRENT").sort().pop() ?? null : null);', [/never made CURRENT/, /start resumes the CURRENT run/]),
  M("start.mjs never starts a new run", ["rule 4"], "start.mjs", 'const newRun = flag("--new-run") || (bareFresh && mode !== "measure" && !flag("--stage"));', "const newRun = false;", [/start --new-run makes/, /start --fresh makes a new run/]),
  M("a new run forgets the options", ["rule 4"], "lib-store.mjs", "if (was) carryOver(path.join(hostDir, was), path.join(hostDir, id));", "", [/keeps the remembered options/]),
  X("seo run --fresh redoes in place", ["rule 4"], "tools/omnikom-cli/lib/seo-run.mjs", "const startNew = !o.resume && wholeFresh;", "const startNew = false;", [/seo run --fresh makes a new run/, /seo run --new-run makes/]),
  M("the lock is not exclusive", ["rule 5"], "lib-store.mjs", "if (!createFile(file, text)) takeOver(file, text, say);", "fs.writeFileSync(file, text);", [/a second writer is refused/, /start\.mjs exits 3/, /seo run exits 3/]),
  M("a takeover says nothing", ["rule 5"], "lib-store.mjs", "    say(`RUN.lock: the holder pid", "    void (`RUN.lock: the holder pid", [/a dead holder is taken over/]),
  M("the hold is not handed to children", ["rule 3", "rule 5"], "lib-store.mjs", "env: { [HELD_ENV]: JSON.stringify([...list, { dir, token }]) }, release };", "env: {}, release };", [/a child of the holder is not refused/, /a step of the run that holds the lock/]),
  M("run.json says no sha", ["rule 3"], "lib-store.mjs", "createdAt: old?.createdAt ?? at, sha, worktree,", "createdAt: old?.createdAt ?? at, worktree,", [/6 run\.json/]),
  M("capture-collect names no data pool", ["rule 7"], "capture-collect.mjs", "DATA_POOL: path.join(path.dirname(path.resolve(pewp)), 'datapool'), ", "", [/hands the collector DATA_POOL/, /--only hands it too/]),
  X("profiles are not seeded", ["rule 7"], PROFILES, "seedProfile(dir);", "", [/a profile is seeded/]),
  X("profiles stay in the collector's folder", ["rule 7"], PROFILES, "const ROOT = process.env.OMNIKOM_COLLECTOR_PROFILES ||", "const ROOT = path.join(process.env.READER_HOME || process.cwd(), '.profiles') ||", [/browser profiles go to/, /without it they go to/]),
  X("client-data is not ignored", ["rule 8"], ".gitignore", "\nclient-data/", "\n", [/is git-ignored/]),
  M("the suite hands the tests no store", ["rule 8"], "ci-tests.mjs", "const env = { ...process.env, OMNIKOM_CLIENT_DATA: store };", "const env = { ...process.env };", [/the suite sets OMNIKOM_CLIENT_DATA/]),
  M("a tool runs git " + CLEAN + " -fdx", ["rule 8"], "ci-tests.mjs", "const red = [];", 'const tidy = ["git ' + CLEAN + ' -fdx"]; const red = [];', [/no tool of ours runs/]),
];

if (isMain(import.meta.url)) {
  if (process.argv.includes("--help")) console.log("Usage: node test-store.mjs [--no-mutants] [--mutant <part of a name>] [--json]");
  else process.exit(await main({ label: "STORE", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
}
