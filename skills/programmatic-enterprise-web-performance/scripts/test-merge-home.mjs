#!/usr/bin/env node
// Usage: node test-merge-home.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Tests merge-home.mjs: two run folders of one site become one home. Temp folders only, invented host example.com.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const A = process.argv.slice(2);
const opt = (f) => { const i = A.indexOf(f); return i >= 0 ? A[i + 1] : null; };
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = opt("--scripts") || here;
const node = process.execPath;
const KEY = "example.com";
const today = new Date().toISOString().slice(0, 10);
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "merge-home-test-"));
let seq = 0;

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
function snap(root) { // rel -> sha (file) or "dir"; never follows a link
  const out = {};
  const go = (d, rel) => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n), r = rel ? rel + "/" + n : n, st = fs.lstatSync(p);
      if (st.isSymbolicLink()) out[r] = "link";
      else if (st.isDirectory()) { out[r] = "dir"; go(p, r); } else out[r] = sha(fs.readFileSync(p));
    }
  };
  go(root, ""); return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const put = (dir, rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const rd = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };

// the fixture: a "from" run and a "to" (home) run of one site; fromLater false makes the home the later run
function mk(o = {}) {
  const root = path.join(tmpRoot, "c" + (++seq));
  const from = path.join(root, "src", KEY), to = path.join(root, "home", KEY);
  const fromLater = o.fromLater !== false;
  const sF = { startedAt: "2026-11-25T09:00:00Z", updatedAt: fromLater ? "2026-12-06T08:00:00Z" : "2026-11-26T08:00:00Z" };
  const sT = { startedAt: "2026-11-28T09:00:00Z", updatedAt: fromLater ? "2026-11-28T13:00:00Z" : "2026-12-06T08:00:00Z" };
  if (o.sameUpdated) sT.updatedAt = sF.updatedAt;
  if (o.noStartTo) delete sT.startedAt;
  if (o.noStartFrom) delete sF.startedAt;
  if (!o.noStateFrom) put(from, ".pewp/state.json", JSON.stringify(sF));
  if (!o.noStateTo) put(to, ".pewp/state.json", JSON.stringify(sT));
  if (o.noStateFrom) put(from, ".pewp/other.json", "{}");
  if (o.noStateTo) put(to, ".pewp/other.json", "{}");
  put(from, "work/same.txt", "same"); put(to, "work/same.txt", "same");
  put(from, "work/a.txt", "from-a"); put(to, "work/a.txt", "to-a");
  put(from, "snapshots/s/b.json", "from-b"); put(to, "snapshots/s/b.json", "to-b");
  put(from, "work/f-only.txt", "from-only"); put(from, "measure/2026-12-06/m.json", "from-m");
  put(to, "work/t-only.txt", "to-only");
  return { root, from, to };
}
let curDir = scriptsDir;
function run(f, extra = [], seam = "", dir = curDir) {
  const r = spawnSync(node, [path.join(dir, "merge-home.mjs"), "--from", f.from, "--to", f.to, ...extra], { encoding: "utf8", timeout: 60_000, env: { ...process.env, MERGE_HOME_TEST_SEAM: seam } });
  const out = (r.stdout || "") + (r.stderr || "");
  return { code: r.status, out, last: out.trim().split(/\r?\n/).pop() || "" };
}
const merged = (f) => path.join(path.dirname(f.from), "_merged-" + KEY + "-" + today);
const counts = (s) => { const m = /(\d+) copied, (\d+) stay, (\d+) live from the source, (\d+) to prev/.exec(s); return m ? m.slice(1).join(",") : null; };

const LEDGER_REQ = "request one\nrequest two\n", LEDGER_REG = "id\tstate\n1\topen\n";
function ledgerSrc(f, o = {}) { // invented ledgers in two folders outside the run folders
  const req = path.join(f.root, "led-req"), reg = path.join(f.root, "led-reg");
  fs.mkdirSync(req, { recursive: true }); fs.mkdirSync(reg, { recursive: true });
  if (!o.noReq) put(req, "REQUESTS.md", LEDGER_REQ);
  put(reg, "register.tsv", LEDGER_REG);
  return { req, reg };
}

const SC = {
  "H1": ["--from later: its bytes are live; the home versions go to prev-<home start date>; one-sided files of both stay", (c) => {
    const f = mk(), r = run(f), P = path.join(f.to, "prev-2026-11-28");
    c("exit 0", r.code === 0);
    c("a.txt live is the from version", rd(path.join(f.to, "work/a.txt")) === "from-a");
    c("b.json live is the from version", rd(path.join(f.to, "snapshots/s/b.json")) === "from-b");
    c("state.json live is the from run's", /2026-12-06/.test(rd(path.join(f.to, ".pewp/state.json")) || ""));
    c("a.txt old version in prev-2026-11-28", rd(path.join(P, "work/a.txt")) === "to-a");
    c("b.json old version in prev, same path", rd(path.join(P, "snapshots/s/b.json")) === "to-b");
    c("state.json old version in prev", /2026-11-28T13/.test(rd(path.join(P, ".pewp/state.json")) || ""));
    c("one-sided from files present", rd(path.join(f.to, "work/f-only.txt")) === "from-only" && rd(path.join(f.to, "measure/2026-12-06/m.json")) === "from-m");
    c("one-sided home file stays", rd(path.join(f.to, "work/t-only.txt")) === "to-only" && rd(path.join(f.to, "work/same.txt")) === "same");
    c("count line", counts(r.last) === "2,1,3,3" && r.last.includes("to prev-2026-11-28"));
  }],
  "H2": ["--to later: the home keeps its bytes; the from versions go to prev-<from start date>", (c) => {
    const f = mk({ fromLater: false }), r = run(f), P = path.join(f.to, "prev-2026-11-25");
    c("exit 0", r.code === 0);
    c("a.txt keeps the home version", rd(path.join(f.to, "work/a.txt")) === "to-a");
    c("b.json keeps the home version", rd(path.join(f.to, "snapshots/s/b.json")) === "to-b");
    c("state.json keeps the home run's", /2026-12-06/.test(rd(path.join(f.to, ".pewp/state.json")) || ""));
    c("a.txt from version in prev-2026-11-25", rd(path.join(P, "work/a.txt")) === "from-a");
    c("b.json from version in prev", rd(path.join(P, "snapshots/s/b.json")) === "from-b");
    c("from-only files copied in", rd(path.join(f.to, "work/f-only.txt")) === "from-only");
    c("count line", counts(r.last) === "2,1,0,3" && r.last.includes("to prev-2026-11-25"));
  }],
  "H2b": ["the run that goes to prev- has no startedAt: exit 3, nothing written", (c) => {
    for (const o of [{ noStartTo: true }, { noStartFrom: true, fromLater: false }]) {
      const f = mk(o), before = snap(f.root), r = run(f);
      c("exit 3 " + JSON.stringify(o), r.code === 3 && /BLOCKED/.test(r.last));
      c("tree equal " + JSON.stringify(o), same(before, snap(f.root)));
    }
  }],
  "H3": ["equal updatedAt: exit 3, both trees byte-equal", (c) => {
    const f = mk({ sameUpdated: true }), before = snap(f.root), r = run(f);
    c("exit 3", r.code === 3);
    c("BLOCKED line", /BLOCKED/.test(r.last));
    c("tree equal", same(before, snap(f.root)));
  }],
  "H4": ["a missing state.json on either side: exit 3, nothing written", (c) => {
    for (const o of [{ noStateFrom: true }, { noStateTo: true }]) {
      const f = mk(o), before = snap(f.root), r = run(f);
      c("exit 3 " + JSON.stringify(o), r.code === 3);
      c("tree equal " + JSON.stringify(o), same(before, snap(f.root)));
    }
  }],
  "H5": ["import-record.json lists every file once with action and sha256, no file content", (c) => {
    const f = mk(), r = run(f), txt = rd(path.join(f.to, ".pewp/import-record.json")) || "{}", rec = JSON.parse(txt);
    const rows = rec.files || [], want = { "work/same.txt": "stays", "work/a.txt": "live-from", "snapshots/s/b.json": "live-from", "work/f-only.txt": "copy", "measure/2026-12-06/m.json": "copy", "work/t-only.txt": "stays", ".pewp/state.json": "live-from" };
    c("exit 0", r.code === 0);
    c("every file once", same(rows.map((x) => x.path).sort(), Object.keys(want).sort()));
    c("actions", rows.every((x) => want[x.path] === x.action));
    c("sha256 is the live file's", rows.length > 0 && rows.every((x) => x.sha256 === sha(fs.readFileSync(path.join(f.to, x.path))) && x.bytes === fs.statSync(path.join(f.to, x.path)).size));
    c("both dates and live side", rec.live === "from" && rec.from && rec.from.updatedAt && rec.to && rec.to.startedAt);
    c("no content, no absolute path", !/from-a|to-a|from-only/.test(txt) && !txt.includes(tmpRoot.replace(/\\/g, "\\\\")) && !txt.includes(tmpRoot));
  }],
  "H6": ["a tampered copy (a sha256 missing at the check): exit 1, the from run is not renamed", (c) => {
    const f = mk(), r = run(f, [], "tamper");
    c("exit 1", r.code === 1);
    c("from not renamed", fs.existsSync(path.join(f.from, ".pewp/state.json")) && !fs.existsSync(merged(f)));
  }],
  "H7": ["after a merge the from run is renamed to _merged-<key>-<date> with MERGED.txt; no file deleted", (c) => {
    const f = mk(), orig = snap(f.from), r = run(f), m = merged(f);
    c("exit 0", r.code === 0);
    c("original folder gone, renamed folder there", !fs.existsSync(f.from) && fs.existsSync(m));
    const after = fs.existsSync(m) ? snap(m) : {}, note = rd(path.join(m, "MERGED.txt")) || "";
    delete after["MERGED.txt"];
    c("count and bytes equal", same(orig, after));
    c("MERGED.txt names import-record.json and the hold", /import-record\.json/.test(note) && /M406/.test(note) && note.includes("merged into"));
    c("last line names the rename", r.last.includes("renamed to _merged-" + KEY + "-" + today));
  }],
  "H8": ["--dry-run: trees byte-equal; its counts equal the real run's counts", (c) => {
    const f = mk(), before = snap(f.root), d = run(f, ["--dry-run"]);
    c("exit 0", d.code === 0);
    c("tree equal", same(before, snap(f.root)));
    c("prints both dates and the live side first", /from: startedAt .* updatedAt/.test(d.out) && /to: startedAt .* updatedAt/.test(d.out) && /live: from/.test(d.out));
    const real = run(f);
    c("counts equal the real run's", counts(d.last) !== null && counts(d.last) === counts(real.last));
  }],
  "H9": ["a rerun on the merged home: nothing to do", (c) => {
    const f = mk(); run(f);
    const before = snap(f.root), r = run(f);
    c("exit 0", r.code === 0);
    c("says nothing to do", /nothing to do/.test(r.last));
    c("tree equal", same(before, snap(f.root)));
  }],
  "H10": ["an existing prev- file with other bytes: exit 3, never overwritten", (c) => {
    const f = mk(); put(f.to, "prev-2026-11-28/work/a.txt", "other bytes");
    const before = snap(f.root), r = run(f);
    c("exit 3", r.code === 3);
    c("tree equal", same(before, snap(f.root)));
    c("prev file untouched", rd(path.join(f.to, "prev-2026-11-28/work/a.txt")) === "other bytes");
  }],
  "H11": ["an interrupted merge is finished by a rerun; every version present once", (c) => {
    const ref = mk(); run(ref);
    const f = mk(), r1 = run(f, [], "stop-after-prev");
    c("stopped half way (exit 9)", r1.code === 9);
    c("live file not replaced yet", rd(path.join(f.to, "snapshots/s/b.json")) === "to-b");
    c("its prev copy is there", rd(path.join(f.to, "prev-2026-11-28/snapshots/s/b.json")) === "to-b");
    c("from not renamed", fs.existsSync(f.from));
    const r2 = run(f);
    c("rerun exit 0", r2.code === 0);
    const a = snap(f.root), b = snap(ref.root);
    for (const x of [a, b]) delete x["src/_merged-" + KEY + "-" + today + "/MERGED.txt"];
    for (const x of [a, b]) for (const k of Object.keys(x)) if (k.startsWith("c")) delete x[k];
    c("end state equals a clean merge", same(a, b));
  }],
  "H12": ["a junction or symlink inside either run folder: exit 3 naming it, nothing written", (c) => {
    for (const side of ["from", "to"]) {
      const f = mk(), out = path.join(f.root, "outside"); put(out, "x.txt", "x");
      let linked = true;
      try { fs.symlinkSync(out, path.join(f[side], "work", "lnk"), "junction"); } catch { linked = false; }
      c("link made on " + side, linked);
      const before = snap(f.root), r = run(f);
      c("exit 3 " + side, r.code === 3);
      c("names the link " + side, r.out.includes("work/lnk"));
      c("tree equal " + side, same(before, snap(f.root)));
    }
  }],
  "H13": ["the older run holds ai-oneshot.json: the whole unit stays live from it, other files follow the run rule", (c) => {
    const f = mk(); // from is the later run
    put(f.to, ".pewp/research/ai-oneshot.json", "{\"sitting\":\"to\"}");
    put(f.from, ".pewp/captures/ai-oneshot/prompt-lock.json", "from-lock"); put(f.to, ".pewp/captures/ai-oneshot/prompt-lock.json", "to-lock");
    put(f.from, ".pewp/captures/ai/same.json", "same-ai"); put(f.to, ".pewp/captures/ai/same.json", "same-ai");
    put(f.from, ".pewp/captures/ai/f-only.json", "from-ai-only");
    put(f.to, ".pewp/captures/ai-oneshot/t-only.json", "to-only-unit");
    const r = run(f);
    c("exit 0", r.code === 0);
    c("run rule says from", r.out.includes("live: from"));
    c("names the unit side", r.out.includes("unit ai-oneshot live: to"));
    const L = (p) => rd(path.join(f.to, p));
    c("unit file stays the older run's bytes", L(".pewp/captures/ai-oneshot/prompt-lock.json") === "to-lock");
    c("newer run's unit file in prev-", L("prev-2026-11-25/.pewp/captures/ai-oneshot/prompt-lock.json") === "from-lock");
    c("from-only unit file only in prev-", L(".pewp/captures/ai/f-only.json") === null && L("prev-2026-11-25/.pewp/captures/ai/f-only.json") === "from-ai-only");
    c("to-only unit file stays", L(".pewp/captures/ai-oneshot/t-only.json") === "to-only-unit");
    c("non-unit file follows the run rule", L("work/a.txt") === "from-a" && L("prev-2026-11-28/work/a.txt") === "to-a");
    const rec = JSON.parse(rd(path.join(f.to, ".pewp/import-record.json")) || "{}"), row = (p) => (rec.files || []).find((x) => x.path === p) || {};
    c("record unit on unit rows", row(".pewp/captures/ai-oneshot/prompt-lock.json").unit === "ai-oneshot" && row(".pewp/captures/ai/f-only.json").unit === "ai-oneshot" && row(".pewp/captures/ai-oneshot/t-only.json").unit === "ai-oneshot");
    c("record unit null elsewhere", row("work/a.txt").unit === null);
    c("t-only unit row says stays", row(".pewp/captures/ai-oneshot/t-only.json").action === "stays");
    c("rerun merged live version kept", L(".pewp/research/ai-oneshot.json") === "{\"sitting\":\"to\"}");
  }],
  "L1": ["ledger flags: both ledgers are byte copies in <home>/ledgers and listed in the record; sources untouched", (c) => {
    const f = mk(), ld = ledgerSrc(f), before = snap(ld.req), beforeR = snap(ld.reg), r = run(f, ["--requests-dir", ld.req, "--register-dir", ld.reg]);
    c("exit 0", r.code === 0);
    c("requests copy is byte-equal", rd(path.join(f.to, "ledgers/REQUESTS.md")) === LEDGER_REQ);
    c("register copy is byte-equal", rd(path.join(f.to, "ledgers/register.tsv")) === LEDGER_REG);
    const rec = JSON.parse(rd(path.join(f.to, ".pewp/import-record.json")) || "{}"), row = (p) => (rec.files || []).find((x) => x.path === p) || {};
    c("record row requests", row("ledgers/REQUESTS.md").action === "copy" && row("ledgers/REQUESTS.md").sha256 === sha(LEDGER_REQ) && row("ledgers/REQUESTS.md").bytes === Buffer.byteLength(LEDGER_REQ));
    c("record row register", row("ledgers/register.tsv").action === "copy" && row("ledgers/register.tsv").sha256 === sha(LEDGER_REG) && row("ledgers/register.tsv").bytes === Buffer.byteLength(LEDGER_REG));
    c("sources unchanged", same(before, snap(ld.req)) && same(beforeR, snap(ld.reg)));
  }],
  "L2": ["a ledger folder without its file: one absent row, nothing copied, exit 0", (c) => {
    const f = mk(), ld = ledgerSrc(f, { noReq: true }), r = run(f, ["--requests-dir", ld.req, "--register-dir", ld.reg]);
    c("exit 0", r.code === 0);
    c("nothing copied for requests", !fs.existsSync(path.join(f.to, "ledgers/REQUESTS.md")));
    c("register still copied", rd(path.join(f.to, "ledgers/register.tsv")) === LEDGER_REG);
    const rec = JSON.parse(rd(path.join(f.to, ".pewp/import-record.json")) || "{}"), rows = (rec.files || []).filter((x) => x.path === "ledgers/REQUESTS.md");
    c("one absent row", rows.length === 1 && rows[0].action === "absent");
  }],
  "L3": ["no ledger flag: no ledgers folder, no ledger rows, same exit and last line", (c) => {
    const f = mk(), r = run(f);
    c("exit 0 and count line", r.code === 0 && counts(r.last) === "2,1,3,3");
    c("no ledgers folder", !fs.existsSync(path.join(f.to, "ledgers")));
    const rec = JSON.parse(rd(path.join(f.to, ".pewp/import-record.json")) || "{}");
    c("no ledger rows", !(rec.files || []).some((x) => x.path.startsWith("ledgers/")));
  }],
  "L4": ["--dry-run with ledger flags: nothing written, the plan names the ledger copies", (c) => {
    const f = mk(), ld = ledgerSrc(f), b = snap(f.root), r = run(f, ["--dry-run", "--requests-dir", ld.req, "--register-dir", ld.reg]);
    c("exit 0", r.code === 0);
    c("nothing written", same(b, snap(f.root)) || (() => { const a = snap(f.root); return Object.keys(a).filter((k) => !(k in b)).length === 0 && Object.keys(b).every((k) => b[k] === a[k]); })());
    c("plan lines name both", r.out.includes("ledger: copy ledgers/REQUESTS.md") && r.out.includes("ledger: copy ledgers/register.tsv"));
  }],
  "L5": ["home already merged: the ledgers are copied and added to the record, the rest stays", (c) => {
    const f = mk(), ld = ledgerSrc(f), r1 = run(f), recP = path.join(f.to, ".pewp/import-record.json"), r0 = JSON.parse(rd(recP) || "{}");
    const homeBefore = snap(f.to);
    const r = run(f, ["--requests-dir", ld.req, "--register-dir", ld.reg]);
    c("first merge exit 0", r1.code === 0);
    c("rerun exit 0", r.code === 0 && r.out.includes("nothing to do"));
    c("both copied", rd(path.join(f.to, "ledgers/REQUESTS.md")) === LEDGER_REQ && rd(path.join(f.to, "ledgers/register.tsv")) === LEDGER_REG);
    const rec = JSON.parse(rd(recP) || "{}"), others = (rec.files || []).filter((x) => !x.path.startsWith("ledgers/"));
    c("two ledger rows added", (rec.files || []).filter((x) => x.path.startsWith("ledgers/") && x.action === "copy" && x.sha256).length === 2);
    c("other rows unchanged", JSON.stringify(others) === JSON.stringify(r0.files));
    const after = snap(f.to);
    c("only ledgers and the record changed", Object.keys(after).every((k) => k.startsWith("ledgers") || k === ".pewp/import-record.json" || after[k] === homeBefore[k]));
  }],
  "L6": ["a ledger folder flag with no value: usage exit 2, nothing written", (c) => {
    const f = mk(), b = snap(f.root), r1 = run(f, ["--requests-dir"]), r2 = run(f, ["--register-dir", "--json"]);
    c("exit 2 for the last flag", r1.code === 2 && r1.out.includes("USAGE"));
    c("exit 2 when the next word is a flag", r2.code === 2);
    c("nothing written", same(b, snap(f.root)));
  }],
};

async function runAll(dir, only) {
  const res = [];
  curDir = dir;
  for (const [id, [title, fn]] of Object.entries(SC)) {
    if (only && !only.includes(id)) continue;
    const bad = [];
    try { await fn((label, ok) => { if (!ok) bad.push(label); }); } catch (e) { bad.push("crashed: " + String(e && e.message).slice(0, 200)); }
    res.push({ name: id + ": " + title, ok: bad.length === 0, detail: bad.join("; ") });
  }
  return res;
}
const re = (id) => new RegExp("^" + id + ":");
const MUTANTS = [
  { name: "the older run is made live", from: "Date.parse(F.updatedAt) > Date.parse(T.updatedAt)", to: "Date.parse(F.updatedAt) < Date.parse(T.updatedAt)", sc: "H1+H2", expect: [re("H1"), re("H2")] },
  { name: "a two-sided file is overwritten without its prev- copy", from: "if (it.prevAbs) writePrev(it);", to: "if (false) writePrev(it);", sc: "H1", expect: [re("H1")] },
  { name: "equal dates pick a side", from: "if (fa === ta) throw new Blocked(", to: "if (false) throw new Blocked(", sc: "H3", expect: [re("H3")] },
  { name: "the source folder is deleted", from: "fs.renameSync(fromDir, mergedDir);", to: "fs.rmSync(fromDir, { recursive: true, force: true });", sc: "H7", expect: [re("H7")] },
  { name: "a dry run writes", from: "if (DRY) {", to: "if (DRY) { fs.mkdirSync(path.join(homeDir, \"prev-x\"), { recursive: true });", sc: "H8", expect: [re("H8")] },
  { name: "an existing prev- file is overwritten", from: "if (fs.existsSync(prevAbs) && sha(prevAbs) !== sha(prevSrc)) throw new Blocked(", to: "if (false) throw new Blocked(", sc: "H10", expect: [re("H10")] },
  { name: "the live file is replaced before its prev- copy is read back", from: "if (it.prevAbs) writePrev(it);", to: "if (it.replace) fs.copyFileSync(it.fromAbs, it.homeAbs); if (SEAM === \"stop-after-prev\" && it.prevAbs) process.exit(9); if (it.prevAbs) writePrev(it);", sc: "H11", expect: [re("H11")] },
  { name: "a missing state.json is read as an old run", from: 'catch { throw new Blocked(label + " run has no readable " + MAIN); }', to: 'catch { return { startedAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }; }', sc: "H4", expect: [re("H4")] },
  { name: "a run without startedAt goes to prev-", from: "if (!dm) throw new Blocked(", to: "if (false) throw new Blocked(", sc: "H2b", expect: [re("H2b")] },
  { name: "the record carries a wrong sha256", from: "sha256: sha(i.src) }; o.unit", to: 'sha256: "0" }; o.unit', sc: "H5", expect: [re("H5")] },
  { name: "the check does not stop on a missing sha256", from: "if (missing.length) throw new Fail(", to: "if (false) throw new Fail(", sc: "H6", expect: [re("H6")] },
  { name: "a rerun on the merged home is refused", from: "if (done && fs.existsSync(path.join(homeDir, \".pewp/import-record.json\")))", to: "if (false && fs.existsSync(path.join(homeDir, \".pewp/import-record.json\")))", sc: "H9", expect: [re("H9")] },
  { name: "a link is followed", from: "if (st.isSymbolicLink()) throw new Blocked(", to: "if (false) throw new Blocked(", sc: "H12", expect: [re("H12")] },
  { name: "a sitting is split", from: 'const uLive = hasU(wf) && !hasU(wt) ? "from" : hasU(wt) && !hasU(wf) ? "to" : liveSide;', to: "const uLive = liveSide;", sc: "H13", expect: [re("H13")] },
  { name: "the ledger copy is dropped", from: "fs.copyFileSync(i.src, i.dst);", to: "void 0;", sc: "L1+L5", expect: [re("L1"), re("L5")] },
  { name: "the ledger rows are left out of the record", from: "}).concat(ledgerRows);", to: "});", sc: "L1", expect: [re("L1")] },
];

const t0 = Date.now();
const main = await runAll(scriptsDir);
for (const r of main) console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : "\n     " + r.detail.slice(0, 700)));
let failed = main.filter((r) => !r.ok).length, caught = 0, ran = 0;
console.log(failed ? "MERGE-HOME TEST FAIL: " + failed + " of " + main.length : "MERGE-HOME TEST PASS: " + main.length + " of " + main.length);
if (!failed && !A.includes("--no-mutants")) {
  for (const mu of MUTANTS.filter((m) => !opt("--mutant") || m.name.includes(opt("--mutant")))) {
    ran++;
    const sdir = path.join(tmpRoot, "mut" + ran); fs.mkdirSync(sdir, { recursive: true });
    const target = path.join(sdir, "merge-home.mjs"), src = fs.readFileSync(path.join(scriptsDir, "merge-home.mjs"), "utf8");
    const n = src.split(mu.from).length - 1;
    if (n !== 1) { console.log("FAIL mutant \"" + mu.name + "\": patch target found " + n + " times"); failed++; continue; }
    fs.writeFileSync(target, src.replace(mu.from, () => mu.to));
    const chk = spawnSync(node, ["--check", target], { encoding: "utf8", timeout: 60_000 });
    if (chk.status) { console.log("FAIL mutant \"" + mu.name + "\": does not parse"); failed++; continue; }
    const red = (await runAll(sdir, mu.sc.split("+"))).filter((r) => !r.ok);
    const missing = mu.expect.filter((x) => !red.some((r) => x.test(r.name)));
    const ok = red.length > 0 && !missing.length;
    if (ok) caught++; else failed++;
    console.log((ok ? "RED (caught) " : "FAIL (survived) ") + mu.name + ": " + red.length + " red" + (missing.length ? "; expected red but green: " + missing.join(" ") : ""));
  }
  console.log(failed ? "MUTANTS FAIL: " + caught + " of " + ran + " caught" : "MUTANTS PASS: " + caught + " of " + ran + " caught");
}
try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 0 }); } catch {}
process.exit(failed ? 1 : 0);
