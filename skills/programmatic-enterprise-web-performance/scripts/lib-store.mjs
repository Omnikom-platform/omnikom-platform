// lib-store.mjs: the ONE place that picks a url or profile run's folder (CLIENT-DATA-STORE job A). Node built-ins only.
//   store root  env OMNIKOM_CLIENT_DATA, else client-data/ in the main checkout: beside the git folder every worktree shares. No git and no env: no store.
//   run folder  <root>/<slug>/runs/<host>/<runid>/{.pewp,snapshots,work,datapool}       runid = <date>-<main or the worktree's name>[-n]
//   CURRENT     <root>/<slug>/runs/<host>/CURRENT names the run that start.mjs and `omnikom seo run` resume. Only a run made here is ever named.
//   RUN.lock    in the run folder: one writer at a time. The holder's children inherit the hold (OMNIKOM_RUN_HELD) and stay in its run.
//   run.json    in the run folder: the code (sha) and the worktree that wrote it.
// slug: the clients/<slug>/board.json of this checkout with the url's host, else test-sites/<slug> the same way, else _unassigned; a profile:<slug> key is its own slug.
// Only the skill's own folder (what a run without --cwd uses, and what the manifest hands its steps) is replaced by the store: a run in any other
// folder keeps <folder>/site-checks/<host>.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SKILL_HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const STORE_ENV = "OMNIKOM_CLIENT_DATA";
export const HELD_ENV = "OMNIKOM_RUN_HELD";
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class RunLockError extends Error { constructor(message, holder) { super(message); this.name = "RunLockError"; this.exitCode = 3; this.holder = holder; } }

const fwd = (p) => String(p).replace(/\\/g, "/");
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const same = (a, b) => { const x = real(a), y = real(b); return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y; };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const readJson = (p) => { try { return JSON.parse(String(fs.readFileSync(p, "utf8")).replace(/^\uFEFF/, "")); } catch { return null; } };
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const replaceFile = (file, text) => {   // never half a file under the final name
  const tmp = `${file}.${process.pid}.${crypto.randomUUID().slice(0, 8)}`;
  fs.writeFileSync(tmp, text);
  for (let t = 0; ; t++) { try { fs.renameSync(tmp, file); return; } catch (e) { if (t >= 20) { fs.rmSync(tmp, { force: true }); throw e; } pause(50); } }
};
const createFile = (file, text) => { try { fs.writeFileSync(file, text, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };

// ---------------------------------------------------------------- the checkout
const gitSeen = new Map();
function gitOf(dir) {
  const key = real(dir);
  if (!gitSeen.has(key)) {
    const env = { ...process.env };
    for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE"]) delete env[k];   // a git hook's variables would name another repository
    const git = (...a) => { const r = spawnSync("git", ["-C", key, ...a], { encoding: "utf8", env, windowsHide: true, timeout: 30000 }); return r.status === 0 ? r.stdout.trim() : null; };
    const found = git("rev-parse", "--git-common-dir", "--show-toplevel");
    let info = null;
    if (found) {
      const [common, top] = found.split(/\r?\n/);
      const main = path.dirname(path.resolve(key, common));
      info = { main, top: path.resolve(top), sha: git("rev-parse", "HEAD"), origin: same(top, main) ? "main" : path.basename(top).replace(/[^A-Za-z0-9._-]+/g, "-") };
    }
    gitSeen.set(key, info);
  }
  return gitSeen.get(key);
}
export function storeRoot(skillDir = SKILL_HOME, env = process.env) {
  const named = String(env[STORE_ENV] ?? "").trim();
  if (named) return path.resolve(skillDir, named);
  const g = gitOf(skillDir);
  return g ? path.join(g.main, "client-data") : null;
}
let saidNoGit = false;
function sayNoGit(skillDir) {
  if (saidNoGit) return;
  saidNoGit = true;
  console.error(`store: ${fwd(skillDir)} is not in a git repository (and ${STORE_ENV} is not set): runs stay in its site-checks, there is no client-data store`);
}

const bare = (h) => String(h ?? "").trim().toLowerCase().replace(/^www\./, "");
export function slugFor(host, skillDir = SKILL_HOME) {
  const repo = path.resolve(real(skillDir), "..", "..");
  for (const [dir, prefix, skip] of [["clients", "", /^(TEMPLATE|test)$|^_/], ["test-sites", "test-sites/", /^_/]]) {
    let names = [];
    try { names = fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).filter((d) => d.isDirectory() && !skip.test(d.name)).map((d) => d.name).sort(); } catch { /* no such folder */ }
    for (const name of names) if (bare(readJson(path.join(repo, dir, name, "board.json"))?.host) === bare(host)) return prefix + name;
  }
  return "_unassigned";
}

// ---------------------------------------------------------------- the lock
const lockFile = (runDir) => path.join(runDir, "RUN.lock");
const heldList = (env) => { try { const j = JSON.parse(env[HELD_ENV] || "[]"); return Array.isArray(j) ? j.filter((h) => h && typeof h.dir === "string" && typeof h.token === "string") : []; } catch { return []; } };
const isMine = (h, env) => Boolean(h?.token) && heldList(env).some((x) => x.token === h.token);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const dead = (h) => Number.isInteger(h?.pid) && h.pid > 0 && !alive(h.pid);   // a lock that does not say its pid is not known to be dead
function holderOf(file) {
  for (let t = 0; ; t++) {
    const text = readText(file);
    if (text === null && !fs.existsSync(file)) return null;
    try { return JSON.parse(text); } catch { if (t >= 10) return {}; pause(50); }   // being written this moment, or unreadable
  }
}
const refuse = (file, h) => { throw new RunLockError(`the run ${fwd(path.dirname(file))} is being written: RUN.lock is held by pid ${h?.pid ?? "unknown"} (worktree ${h?.worktree ?? "unknown"}, since ${h?.time ?? "unknown"})`, h); };
function takeOver(file, text, say) {
  const old = holderOf(file);
  if (old === null) { if (createFile(file, text)) return; return refuse(file, holderOf(file)); }
  if (!dead(old)) refuse(file, old);
  const take = file + ".take";   // one taker at a time: two writers that both saw the dead pid must not both win
  if (!createFile(take, text)) { if (dead(readJson(take))) fs.rmSync(take, { force: true }); if (!createFile(take, text)) refuse(file, readJson(take) ?? old); }
  try {
    const now = holderOf(file);
    if (now !== null && !dead(now)) refuse(file, now);
    fs.rmSync(file, { force: true });
    if (!createFile(file, text)) refuse(file, holderOf(file));
    say(`RUN.lock: the holder pid ${old.pid} (worktree ${old.worktree ?? "unknown"}, since ${old.time ?? "unknown"}) is no longer running; this run takes the lock over`);
  } finally { fs.rmSync(take, { force: true }); }
}
// -> { inherited, env, release() }: env is what a child must get to be of this hold. Throws RunLockError (exit 3) when another live writer holds the run.
export function lockRun(runDir, { env = process.env, skillDir = SKILL_HOME, say = (l) => console.error(l) } = {}) {
  const dir = path.resolve(runDir), file = lockFile(dir), list = heldList(env);
  const there = readJson(file);
  if (there && list.some((h) => h.token === there.token && same(h.dir, dir))) return { inherited: true, env: { [HELD_ENV]: env[HELD_ENV] }, release() {} };
  fs.mkdirSync(dir, { recursive: true });
  const token = crypto.randomUUID();
  const text = JSON.stringify({ pid: process.pid, worktree: fwd(gitOf(skillDir)?.top ?? real(skillDir)), time: new Date().toISOString(), token }, null, 1) + "\n";
  if (!createFile(file, text)) takeOver(file, text, say);
  recordWriter(dir, { skillDir });
  let held = true;
  const release = () => { if (!held) return; held = false; if (readJson(file)?.token === token) fs.rmSync(file, { force: true }); };
  return { inherited: false, env: { [HELD_ENV]: JSON.stringify([...list, { dir, token }]) }, release };
}

// ---------------------------------------------------------------- run.json: which code, from which worktree, wrote this run
export function recordWriter(runDir, { skillDir = SKILL_HOME, slug, host } = {}) {
  const file = path.join(runDir, "run.json"), old = readJson(file), g = gitOf(skillDir);
  const sha = g?.sha ?? null, worktree = fwd(g?.top ?? real(skillDir));
  if (old && old.sha === sha && old.worktree === worktree) return old;
  const at = new Date().toISOString();
  const rec = { id: path.basename(runDir), slug: old?.slug ?? slug ?? null, host: old?.host ?? host ?? null, origin: old?.origin ?? g?.origin ?? "local", createdAt: old?.createdAt ?? at, sha, worktree, writers: [...(old?.writers ?? []), { at, sha, worktree }].slice(-50) };
  fs.mkdirSync(runDir, { recursive: true });
  replaceFile(file, JSON.stringify(rec, null, 1) + "\n");
  return rec;
}

// What a person set for a site stays set in its next run: the remembered start options (a client's --exclude is an off-limits path) and the env file.
function carryOver(oldRun, newRun) {
  const old = readJson(path.join(oldRun, ".pewp", "state.json"));
  const options = old?.start?.options, envFile = typeof old?.envFile === "string" && old.envFile.trim() ? path.resolve(oldRun, old.envFile.trim()) : null;
  if (!options && !envFile) return;
  const pewp = path.join(newRun, ".pewp");
  fs.mkdirSync(pewp, { recursive: true });
  fs.writeFileSync(path.join(pewp, ".gitignore"), "*\n");
  replaceFile(path.join(pewp, "state.json"), JSON.stringify({ carriedFrom: path.basename(oldRun), stages: {}, history: [], ...(options ? { start: { options } } : {}), ...(envFile ? { envFile } : {}) }, null, 1) + "\n");
}

// ---------------------------------------------------------------- runs of one host
function readCurrent(hostDir) {
  const file = path.join(hostDir, "CURRENT");
  for (let t = 0; ; t++) {
    const text = readText(file);
    if (text === null && !fs.existsSync(file)) return null;
    const id = String(text ?? "").trim();
    if (RUN_ID.test(id)) return id;
    if (t >= 10) throw new Error(`${fwd(file)} does not name a run (it holds ${JSON.stringify(id.slice(0, 60))}): write a run's id into it, or remove the file`);
    pause(50);
  }
}
function freeId(hostDir, origin) {
  const stem = `${new Date().toISOString().slice(0, 10)}-${origin}`;
  for (let i = 1; ; i++) { const id = i === 1 ? stem : `${stem}-${i}`; if (!fs.existsSync(path.join(hostDir, id))) return id; }
}
function makeRun(hostDir, origin) {   // never a folder that is already there: nothing is overwritten
  fs.mkdirSync(hostDir, { recursive: true });
  for (;;) { const id = freeId(hostDir, origin); try { fs.mkdirSync(path.join(hostDir, id)); return id; } catch (e) { if (e.code !== "EEXIST") throw e; } }
}
function firstCurrent(hostDir, origin) {   // two writers that start together: one names CURRENT, the other takes that run
  const id = makeRun(hostDir, origin);
  if (createFile(path.join(hostDir, "CURRENT"), id + "\n")) return id;
  fs.rmdirSync(path.join(hostDir, id));   // ours, made a moment ago and still empty
  return readCurrent(hostDir);
}

// The run of a url (host) or profile key whose data folder is `folder`. null: not a run of the store (another folder, or no store), the caller keeps
// <folder>/site-checks/<host>. claim: false only reads (the run that would be used); claim: true makes the first run and names it CURRENT;
// newRun: true makes a new dated run and names it CURRENT (refused while another writer holds the current one).
export function storeRun({ host = null, profile = null, folder, skillDir = SKILL_HOME, claim = false, newRun = false, env = process.env }) {
  if (!same(folder, skillDir)) return null;
  const root = storeRoot(skillDir, env);
  if (!root) { if (claim || newRun) sayNoGit(skillDir); return null; }
  const slug = profile ?? slugFor(host, skillDir), name = profile ?? bare(host);
  const hostDir = path.join(root, ...slug.split("/"), "runs", name);
  const origin = gitOf(skillDir)?.origin ?? "local";
  const held = heldList(env).find((h) => same(path.dirname(h.dir), hostDir) && readJson(lockFile(h.dir))?.token === h.token);
  let id = held ? path.basename(held.dir) : readCurrent(hostDir);
  if (newRun) {
    if (id) { const file = lockFile(path.join(hostDir, id)), h = holderOf(file); if (h !== null && !dead(h) && !isMine(h, env)) refuse(file, h); }
    const was = id;
    id = makeRun(hostDir, origin);
    if (was) carryOver(path.join(hostDir, was), path.join(hostDir, id));
    replaceFile(path.join(hostDir, "CURRENT"), id + "\n");
  } else if (!id && claim) id = firstCurrent(hostDir, origin);
  const run = path.join(hostDir, id ?? freeId(hostDir, origin));
  if (claim || newRun) { const h = holderOf(lockFile(run)); if (h === null || dead(h) || isMine(h, env)) recordWriter(run, { skillDir, slug, host: profile ? null : name }); }   // a run another writer holds is not touched
  return { id: path.basename(run), current: Boolean(id), slug, hostDir, root: run, pewp: path.join(run, ".pewp"), snapshots: path.join(run, "snapshots"), work: path.join(run, "work"), datapool: path.join(run, "datapool") };
}
