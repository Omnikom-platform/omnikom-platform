// Where a run lives: one folder per site. In the client's folder (<workspace>/clients/<client>/site-checks/<key>) when the client has one,
// else in the engine's own (<engine>/site-checks/<key>); the engine writes there and the staff tool reads there. The resolver only looks: it creates nothing.
// A key with two homes is never guessed: HomeError names both. Roots (every one comes through an env object, so a test points them at a temp folder):
//   workspace: PEWP_WORKSPACE_DIR, else "workspaceDir" in the machine file (OMNIKOM_MACHINE_FILE, else ~/.claude/machine.local.json), else none (no client scan)
//   engine:    PEWP_ENGINE_DIR (nothing else sets it; tests only), else the skill folder
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostOf, profileSlug } from "./lib-pipeline.mjs";
export { hostOf };

const here = path.dirname(fileURLToPath(import.meta.url));
export const MERGE_LINE = "merge them with the JOB-13 A3 merge tool; never pick one";
export class HomeError extends Error {
  constructor(key, found) {
    const paths = found.map((f) => f.dir);
    super(`two run folders for ${key}: ${paths.join(" | ")}; ${MERGE_LINE}`);
    this.name = "HomeError"; this.paths = paths;
  }
}

// the machine file is read here, not through tools/omnikom-cli/lib/machine.mjs: that one throws on a missing key, a resolver must not
function machineWorkspace(env) {
  try {
    const j = JSON.parse(fs.readFileSync(env.OMNIKOM_MACHINE_FILE || path.join(os.homedir(), ".claude", "machine.local.json"), "utf8"));
    return j && typeof j.workspaceDir === "string" && j.workspaceDir !== "" ? j.workspaceDir : null;
  } catch { return null; }
}
export function workspaceRoot(env = process.env) {
  if (env.PEWP_WORKSPACE_DIR) return env.PEWP_WORKSPACE_DIR;
  const fromMachine = machineWorkspace(env);
  return fromMachine ?? null;
}
export const engineRoot = (env = process.env) => env.PEWP_ENGINE_DIR || path.resolve(here, "..");

const dirsOf = (d) => { try { return fs.readdirSync(d).sort().filter((n) => { try { return fs.statSync(path.join(d, n)).isDirectory(); } catch { return false; } }); } catch { return []; } };
const isHome = (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;   // an empty folder counts
const real = (p) => fs.realpathSync(p);

// every place a run folder may sit, clients first: { sc: the site-checks folder, data: what {data} would be, home }
function places(env) {
  const root = workspaceRoot(env);
  const out = [];
  if (root) for (const c of dirsOf(path.join(root, "clients"))) out.push({ sc: path.join(root, "clients", c, "site-checks"), data: path.join(root, "clients", c), home: "client" });
  const eng = engineRoot(env);
  out.push({ sc: path.join(eng, "site-checks"), data: eng, home: "engine" });
  return out;
}
// a folder reached by two paths (a junction) is one home
function distinct(list) {
  const seen = new Set(), out = [];
  for (const f of list) { const k = real(f.dir).toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(f); } }
  return out;
}

export function runFolderOf(key, { env = process.env } = {}) {
  const name = profileSlug(key) ?? hostOf(key);
  const found = distinct(places(env).map((p) => ({ ...p, dir: path.join(p.sc, name) })).filter((p) => isHome(p.dir)));
  if (found.length > 1) throw new HomeError(key, found);
  const h = found[0], data = h ? h.data : engineRoot(env), runDir = path.join(data, "site-checks", name);
  return { data, runDir, pewp: path.join(runDir, ".pewp"), home: h ? h.home : "engine", client: h && h.home === "client" ? h.data : null };
}

const repoKind = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, ".pewp", "state.json"), "utf8")).kind === "repo"; } catch { return false; } };
// every key with two homes, as "FAIL <key>: <path> | <path>"
export function homeProblems(env = process.env) {
  const map = new Map(), add = (key, dir) => map.set(key, [...(map.get(key) || []), { dir }]);
  for (const { sc } of places(env)) for (const key of dirsOf(sc)) {
    if (key.startsWith("_") || key.startsWith("compare-") || repoKind(path.join(sc, key))) continue;
    add(key, path.join(sc, key));
    // nested .pewp is never a key: a run inside a run's own store
  }
  const lines = [];
  for (const [key, list] of [...map].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { const d = distinct(list); if (d.length > 1) lines.push(`FAIL ${key}: ${d.map((f) => f.dir).join(" | ")}`); }
  return lines;
}
