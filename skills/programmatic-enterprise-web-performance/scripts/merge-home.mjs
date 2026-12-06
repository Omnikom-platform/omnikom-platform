#!/usr/bin/env node
// Usage: node merge-home.mjs --from <runDir> --to <runDir> [--dry-run] [--json] [--requests-dir <dir>] [--register-dir <dir>]
// --requests-dir / --register-dir: the folders that hold the client's REQUESTS.md and register.tsv; each is copied (never moved)
// to <home>/ledgers/ and listed in import-record.json (action "copy", or "absent" when the folder has no such file).
// A runDir is site-checks/<key>/, the folder that holds .pewp; --to is the home (the client's folder).
// One run is live as a whole: the one whose .pewp/state.json updatedAt is later. Nothing is deleted:
// The one-shot AI sitting (the unit "ai-oneshot") is never split: it is live from the side that holds .pewp/research/ai-oneshot.json.
// the other run's versions go to <home>/prev-<its start date>/ (read back before any live file is replaced),
// the source folder is renamed to _merged-<key>-<date>/ (the owner's hold on run data, M406).
// Exit: 0 done or nothing to do, 1 the check failed (no rename), 2 usage, 3 BLOCKED (nothing written).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const A = process.argv.slice(2);
const val = (f) => { const i = A.indexOf(f); return i >= 0 && i + 1 < A.length ? A[i + 1] : null; };
const DRY = A.includes("--dry-run");
const JSON_OUT = A.includes("--json");
const SEAM = process.env.MERGE_HOME_TEST_SEAM || ""; // test seam: "stop-after-prev" | "tamper"
const MAIN = ".pewp/state.json";

class Blocked extends Error {}
class Fail extends Error {}
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const rel2 = (p) => p.split(path.sep).join("/");
const UNIT_RE = /^\.pewp\/(captures\/ai-oneshot\/|captures\/ai\/|research\/ai-oneshot)/;
const UNIT_KEY = ".pewp/research/ai-oneshot.json";
const isUnit = (rel) => UNIT_RE.test(rel);
const skipName = (n) => n.startsWith("prev-") || n.startsWith("_merged-");

function usage(msg) { console.log("merge-home: USAGE: " + msg + " (node merge-home.mjs --from <runDir> --to <runDir> [--dry-run] [--json] [--requests-dir <dir>] [--register-dir <dir>])"); process.exit(2); }

const LEDGERS = [["--requests-dir", "REQUESTS.md"], ["--register-dir", "register.tsv"]];
function ledgerPlan(homeDir) { // the ledger copies asked for; the source files are only read
  return LEDGERS.filter(([flag]) => A.includes(flag)).map(([flag, name]) => {
    const dir = val(flag);
    if (!dir || dir.startsWith("--")) usage(flag + " needs a folder");
    const src = path.join(path.resolve(dir), name), rel = "ledgers/" + name;
    return fs.existsSync(src) && fs.statSync(src).isFile() ? { rel, action: "copy", src, dst: path.join(homeDir, rel) } : { rel, action: "absent" };
  });
}
function ledgerWrite(L) { // copy, read back, return the record rows
  return L.map((i) => {
    if (i.action === "absent") return { path: i.rel, action: "absent" };
    fs.mkdirSync(path.dirname(i.dst), { recursive: true });
    fs.copyFileSync(i.src, i.dst);
    if (sha(i.dst) !== sha(i.src)) throw new Fail("the ledger copy " + i.rel + " does not read back equal");
    return { path: i.rel, action: "copy", bytes: fs.statSync(i.src).size, sha256: sha(i.src) };
  });
}
const ledgerSay = (L) => L.forEach((i) => console.log("ledger: " + i.action + " " + i.rel));

function readState(dir, label) {
  const p = path.join(dir, MAIN);
  let o;
  try { o = JSON.parse(fs.readFileSync(p, "utf8")); } catch { throw new Blocked(label + " run has no readable " + MAIN); }
  if (!o || typeof o !== "object" || Number.isNaN(Date.parse(o.updatedAt))) throw new Blocked(label + " run state.json has no valid updatedAt");
  return { startedAt: typeof o.startedAt === "string" ? o.startedAt : null, updatedAt: o.updatedAt };
}

// every file of a run, relative path -> absolute; never follows a link; skips prev-* and _merged-* folders
function walk(root, label, acc = { files: new Map(), skipped: 0 }, rel = "") {
  for (const n of fs.readdirSync(path.join(root, rel)).sort()) {
    const r = rel ? rel + "/" + n : n, p = path.join(root, r), st = fs.lstatSync(p);
    if (st.isSymbolicLink()) throw new Blocked("a link inside the " + label + " run, not followed: " + r);
    if (st.isDirectory()) { if (skipName(n)) { acc.skipped++; continue; } walk(root, label, acc, r); } else if (st.isFile()) acc.files.set(r, p);
  }
  return acc;
}

function main() {
  const fromArg = val("--from"), toArg = val("--to");
  if (!fromArg || !toArg) usage("both --from and --to are needed");
  const fromDir = path.resolve(fromArg), homeDir = path.resolve(toArg);
  const key = path.basename(fromDir);
  if (key !== path.basename(homeDir)) usage("the two folder names (the keys) differ");
  if (!fs.existsSync(homeDir)) usage("--to folder does not exist");
  const LP = ledgerPlan(homeDir);
  if (!fs.existsSync(fromDir)) { // a rerun after a full merge
    const parent = path.dirname(fromDir);
    const done = fs.existsSync(parent) && fs.readdirSync(parent).some((n) => n.startsWith("_merged-" + key + "-"));
    const recP = path.join(homeDir, ".pewp/import-record.json");
    if (done && fs.existsSync(recP) && LP.length) { // merged already: only the ledgers are added to the record
      ledgerSay(LP);
      if (!DRY) { const rec = JSON.parse(fs.readFileSync(recP, "utf8")), add = ledgerWrite(LP); rec.files = (rec.files || []).filter((x) => !add.some((a) => a.path === x.path)).concat(add); fs.writeFileSync(recP, JSON.stringify(rec, null, 2) + "\n"); }
    }
    if (done && fs.existsSync(path.join(homeDir, ".pewp/import-record.json"))) { console.log("merge-home: nothing to do (already merged; the record is in the home .pewp/import-record.json)"); return 0; }
    usage("--from folder does not exist");
  }
  for (const d of [fromDir, homeDir]) if (!fs.existsSync(path.join(d, ".pewp"))) usage("no .pewp in " + d);
  if (fs.realpathSync(fromDir) === fs.realpathSync(homeDir)) usage("the two folders are the same folder");

  const F = readState(fromDir, "from"), T = readState(homeDir, "to");
  const fa = Date.parse(F.updatedAt), ta = Date.parse(T.updatedAt);
  console.log("from: startedAt " + (F.startedAt || "(none)") + " updatedAt " + F.updatedAt);
  console.log("to: startedAt " + (T.startedAt || "(none)") + " updatedAt " + T.updatedAt);
  const liveSide = Date.parse(F.updatedAt) > Date.parse(T.updatedAt) ? "from" : "to";
  console.log("live: " + liveSide);
  if (fa === ta) throw new Blocked("the two updatedAt are equal: no run is later, nothing written");
  const ST = { from: F, to: T };
  const prevDirOf = (side) => { // the prev- folder that holds the versions of this side
    const dm = /^\d{4}-\d{2}-\d{2}/.exec(ST[side].startedAt || "");
    if (!dm) throw new Blocked("the " + side + " run goes to prev- and has no startedAt: nothing written");
    return path.join(homeDir, "prev-" + dm[0]);
  };
  const prevDir = prevDirOf(liveSide === "from" ? "to" : "from");
  const today = new Date().toISOString().slice(0, 10);
  const mergedDir = path.join(path.dirname(fromDir), "_merged-" + key + "-" + today);
  if (fs.existsSync(mergedDir)) throw new Blocked("the folder " + path.basename(mergedDir) + " exists already");

  const wf = walk(fromDir, "from"), wt = walk(homeDir, "to");
  const skipped = wf.skipped + wt.skipped;
  const hasU = (w) => w.files.has(UNIT_KEY);
  const uLive = hasU(wf) && !hasU(wt) ? "from" : hasU(wt) && !hasU(wf) ? "to" : liveSide;
  console.log("unit ai-oneshot live: " + uLive + " (" + (uLive !== liveSide || hasU(wf) !== hasU(wt) ? "that side holds " + UNIT_KEY : "both or neither side holds " + UNIT_KEY + ": the run rule") + ")");
  const rels = [...new Set([...wf.files.keys(), ...wt.files.keys()])].sort((a, b) => (a === MAIN) - (b === MAIN) || (a < b ? -1 : 1));
  const plan = [];
  for (const rel of rels) {
    const fromAbs = wf.files.get(rel), toAbs = wt.files.get(rel), homeAbs = path.join(homeDir, rel);
    const unit = isUnit(rel) ? "ai-oneshot" : null, side = unit ? uLive : liveSide, pd = prevDirOf(side === "from" ? "to" : "from");
    const guard = (prevAbs, prevSrc) => { if (fs.existsSync(prevAbs) && sha(prevAbs) !== sha(prevSrc)) throw new Blocked("a prev- file exists with other bytes, never overwritten: " + path.basename(pd) + "/" + rel); };
    if (fromAbs && !toAbs) {
      if (!unit || side === "from") { plan.push({ rel, unit, action: "copy", fromAbs, homeAbs, src: fromAbs }); continue; }
      const prevAbs = path.join(pd, rel); guard(prevAbs, fromAbs); // a one-sided unit file of the non-live side: prev- only
      plan.push({ rel, unit, action: "to-prev", fromAbs, homeAbs, prevAbs, prevSrc: fromAbs, replace: false, src: fromAbs, prevRel: path.basename(pd) + "/" + rel });
      continue;
    }
    if (!fromAbs) { plan.push({ rel, unit, action: "stays", fromAbs, homeAbs, src: toAbs }); continue; }
    const shaF = sha(fromAbs), shaT = sha(toAbs), prevAbs = path.join(pd, rel);
    if (shaF === shaT) {
      if (side === "from" && fs.existsSync(prevAbs)) plan.push({ rel, unit, action: "live-from", fromAbs, homeAbs, src: fromAbs, done: true, prevRel: path.basename(pd) + "/" + rel });
      else plan.push({ rel, unit, action: "stays", fromAbs, homeAbs, src: toAbs });
      continue;
    }
    const prevSrc = side === "from" ? toAbs : fromAbs;
    guard(prevAbs, prevSrc);
    plan.push({ rel, unit, action: side === "from" ? "live-from" : "to-prev", fromAbs, homeAbs, prevAbs, prevSrc, replace: side === "from", src: side === "from" ? fromAbs : toAbs, prevRel: path.basename(pd) + "/" + rel });
  }
  const n = (f) => plan.filter(f).length;
  const counts = { copied: n((i) => i.action === "copy"), stay: n((i) => i.action === "stays" && i.fromAbs), homeOnly: n((i) => !i.fromAbs), liveFrom: n((i) => i.action === "live-from"), toPrev: n((i) => i.prevRel), skipped };
  const byPrev = {};
  for (const i of plan) if (i.prevRel) { const d = i.prevRel.split("/")[0]; byPrev[d] = (byPrev[d] || 0) + 1; }
  const prevTail = Object.keys(byPrev).length ? Object.entries(byPrev).map(([d, k]) => k + " to " + d).join(", ") : "0 to " + path.basename(prevDir);
  const tail = counts.copied + " copied, " + counts.stay + " stay, " + counts.liveFrom + " live from the source, " + prevTail + " (" + counts.homeOnly + " only at the home stay; " + skipped + " prev-/_merged- folders skipped)";
  const bytes = (f) => plan.filter(f).reduce((s, i) => s + fs.statSync(i.src).size, 0);

  if (DRY) {
    ledgerSay(LP);
    console.log("plan: copy " + counts.copied + " (" + bytes((i) => i.action === "copy") + " bytes), stay " + counts.stay + " (" + bytes((i) => i.action === "stays" && i.fromAbs) + " bytes), only at the home " + counts.homeOnly + ", live from the source " + counts.liveFrom + " (" + bytes((i) => i.action === "live-from") + " bytes), to prev " + counts.toPrev);
    const last = "merge-home (dry run): " + tail + "; would rename to " + path.basename(mergedDir);
    console.log(JSON_OUT ? JSON.stringify({ dryRun: true, live: liveSide, counts }) : last);
    return 0;
  }

  const writePrev = (it) => {
    if (fs.existsSync(it.prevAbs) && sha(it.prevAbs) === sha(it.prevSrc)) return;
    fs.mkdirSync(path.dirname(it.prevAbs), { recursive: true });
    fs.copyFileSync(it.prevSrc, it.prevAbs);
    if (sha(it.prevAbs) !== sha(it.prevSrc)) throw new Fail("the prev- copy of " + it.rel + " does not read back equal");
  };
  // phase 1: every prev- copy, read back; phase 2: the copies and the live replaces (state.json last)
  for (const it of plan) {
    if (it.prevAbs) writePrev(it);
    if (SEAM === "stop-after-prev" && it.prevAbs) process.exit(9);
  }
  for (const it of plan) {
    if (it.action === "copy") { fs.mkdirSync(path.dirname(it.homeAbs), { recursive: true }); fs.copyFileSync(it.fromAbs, it.homeAbs); } else if (it.replace) fs.copyFileSync(it.fromAbs, it.homeAbs);
  }

  ledgerSay(LP);
  const ledgerRows = ledgerWrite(LP);
  const rows = plan.map((i) => { const o = { path: i.rel, action: i.action, bytes: fs.statSync(i.src).size, sha256: sha(i.src) }; o.unit = i.unit; if (i.prevRel) o.prev = i.prevRel; return o; }).concat(ledgerRows);
  fs.mkdirSync(path.join(homeDir, ".pewp"), { recursive: true });
  fs.writeFileSync(path.join(homeDir, ".pewp/import-record.json"), JSON.stringify({ key, live: liveSide, from: F, to: T, counts: { ...counts, skipped: undefined }, files: rows }, null, 2) + "\n");
  if (SEAM === "tamper") { const c = plan.find((i) => i.action === "copy"); if (c) fs.appendFileSync(c.homeAbs, "x"); }

  const missing = [];
  for (const [rel, abs] of wf.files) {
    const s = sha(abs), a = path.join(homeDir, rel);
    const inPrev = Object.keys(byPrev).some((d) => { const b = path.join(homeDir, d, rel); return fs.existsSync(b) && sha(b) === s; });
    if (!((fs.existsSync(a) && sha(a) === s) || inPrev)) missing.push(rel);
  }
  if (missing.length) throw new Fail(missing.length + " file(s) of the source have no matching sha256 in the home, no rename: " + missing.slice(0, 5).join(", "));

  fs.renameSync(fromDir, mergedDir);
  fs.writeFileSync(path.join(mergedDir, "MERGED.txt"), "merged into " + homeDir + " on " + today + "; the record is " + path.join(homeDir, ".pewp/import-record.json") + "; removal waits for the owner's word (M406)\n");
  console.log(JSON_OUT ? JSON.stringify({ live: liveSide, counts, renamed: path.basename(mergedDir) }) : "merge-home: " + tail + "; renamed to " + path.basename(mergedDir));
  return 0;
}

try { process.exit(main()); } catch (e) {
  if (e instanceof Blocked) { console.log("merge-home: BLOCKED: " + e.message); process.exit(3); }
  if (e instanceof Fail) { console.log("merge-home: FAIL: " + e.message); process.exit(1); }
  throw e;
}
