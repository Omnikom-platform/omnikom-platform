// Where a run keeps its state, and the state file itself. Every stage reads its inputs from files and writes its
// outputs to files, so a run resumes after a compaction or crash and any stage can be re-run alone.
//   URL target  -> <cwd>/site-checks/<host>/.pewp/   (+ snapshots in <cwd>/site-checks/<host>/snapshots/<date>/)
//   repo target -> <repo>/.pewp/                     (research, plan, targets are committed; cache is not)
//   profile:<slug> -> <cwd>/site-checks/<slug>/.pewp/   (a client with no site: nothing of it is committed)
//   With the skill's own folder as <cwd> (the home of a run), lib-store.mjs picks the folder in the client data store instead.
// Usage: node state.mjs <target> [--init <mode>] [--stage <name> --output <path>]... [--show] [--cwd DIR]
import fs from "node:fs";
import { isMain } from "./lib-main.mjs";
import path from "node:path";
import { SKILL_HOME, storeRun } from "./lib-store.mjs";

// The home of a site's run is the skill's own folder (<skill>/site-checks/<host>/.pewp), as the router has it; the shell's working directory decides nothing.
export { SKILL_HOME };
// One line (or null) for a run started with no --cwd from a directory that holds its own, older run folder of the same site.
export function olderRunNote(target, { home = SKILL_HOME, shell = process.cwd() } = {}) {
  try {
    const mine = locate(target, { cwd: home, claim: false }), old = locate(target, { cwd: shell, claim: false });
    if (mine.kind === "repo" || path.resolve(mine.pewp) === path.resolve(old.pewp) || !fs.existsSync(old.pewp)) return null;
    return `NOTE: an older run folder of this site is in the working directory: ${old.pewp} . This run uses ${mine.run ? "the client data store" : "the skill's own folder"}: ${mine.pewp} . To use the older one, add --cwd ${path.resolve(shell)}`;
  } catch { return null; }
}
export const isUrl = (t) => /^https?:\/\//i.test(String(t));
// claim: false only looks (no run is made in the store); newRun: true asks the store for a new dated run.
function homeOf(cwd, name, who) {
  const s = storeRun({ ...who, folder: cwd });
  if (s) return { root: s.root, pewp: s.pewp, snapshots: s.snapshots, run: s.id };
  const root = path.join(cwd, "site-checks", name);
  return { root, pewp: path.join(root, ".pewp"), snapshots: path.join(root, "snapshots") };
}
export function locate(target, { cwd = process.cwd(), claim = true, newRun = false } = {}) {
  const slug = /^profile:([a-z0-9]+(-[a-z0-9]+)*)$/.exec(String(target))?.[1];   // a client with no site (lib-pipeline.mjs profileSlug): the url layout, folder site-checks/<slug>, no host
  if (!slug && /^profile:/i.test(String(target))) throw new Error(`a profile key is profile:<slug> (lowercase words joined by hyphens): ${target}`);   // never the repo kind: a client's research must not land in a committed folder
  if (slug === "localhost") throw new Error(`a profile key cannot be ${target}: localhost is a host name, not a client slug`);   // the same refusal as lib-pipeline.mjs profileSlug: site-checks/localhost is a url run's folder
  if (slug) return { kind: "profile", target: String(target), slug, host: null, ...homeOf(cwd, slug, { profile: slug, claim, newRun }) };
  if (isUrl(target)) {
    const host = new URL(target).hostname.replace(/^www\./, "");
    return { kind: "url", target: new URL(target).origin + "/", host, ...homeOf(cwd, host, { host, claim, newRun }) };
  }
  const root = path.resolve(target);
  return { kind: "repo", target: root, root, pewp: path.join(root, ".pewp") };
}
const file = (loc) => path.join(loc.pewp, "state.json");
export function load(loc) { try { return JSON.parse(fs.readFileSync(file(loc), "utf8")); } catch { return null; } }
export function save(loc, st) {
  fs.mkdirSync(loc.pewp, { recursive: true });
  st.updatedAt = new Date().toISOString();
  fs.writeFileSync(file(loc), JSON.stringify(st, null, 1) + "\n");
  // A run's private files never go to git: cache always, and the whole .pewp for URL targets (client content).
  const gi = path.join(loc.pewp, ".gitignore");
  // Repo targets: research, plan, targets and approved/ are committed; run state, logs and caches never are.
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, loc.kind !== "repo" ? "*\n" : "cache/\ndoctor.json\nstate.json\nguard-before.json\nrefactor/\nmeasure/\n");
  return st;
}
export function init(loc, mode) {
  const prev = load(loc);
  return save(loc, { mode, target: loc.target, kind: loc.kind, startedAt: new Date().toISOString(), stages: {}, history: prev ? [...(prev.history || []), { mode: prev.mode, startedAt: prev.startedAt, stages: Object.keys(prev.stages || {}) }].slice(-20) : [] });
}
export function markStage(loc, stage, outputs = {}, extra = {}) {
  const st = load(loc) || init(loc, "unknown");
  st.stages[stage] = { doneAt: new Date().toISOString(), outputs, ...extra };
  return save(loc, st);
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  if (!a[0] || a[0].startsWith("--")) { console.error("usage: node state.mjs <target> [--init <mode>] [--stage <name> --output <path>]... [--show] [--cwd DIR]"); process.exit(2); }
  let loc; try { loc = locate(a[0], { cwd: opt("--cwd") || process.cwd(), claim: a.includes("--init") || a.includes("--stage") }); } catch (e) { console.error(e.message); process.exit(2); }   // a refused target is a usage error, like the line above
  if (opt("--init")) init(loc, opt("--init"));
  if (opt("--stage")) markStage(loc, opt("--stage"), Object.fromEntries(a.flatMap((x, i) => (x === "--output" ? [[path.basename(a[i + 1]), a[i + 1]]] : []))));
  console.log(JSON.stringify({ location: loc, state: load(loc) }, null, 1));
}
