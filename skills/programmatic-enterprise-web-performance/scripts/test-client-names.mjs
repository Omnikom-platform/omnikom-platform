// Usage: node test-client-names.mjs [--scripts <dir>] [--quiet] [--fixture-only] [--mutants] [--only <id>]
// Guard: no client name in the public repository. Every tracked text file of the whole repository
// (binary files are left out; the icm index files are read, their client records carry a path and a size only) is split on every non-letter, each word lower-cased, HMAC-SHA256 with the key
// in CLIENT_NAMES_GUARD_KEY, and looked up in client-names-guard.json ({"check": HMAC of a fixed public check word, "names": sorted hex HMACs}; the word list itself is not in the repository).
// Key self-check: before any scan the HMAC of the check word must equal "check", else FAIL "CLIENT-NAMES: the key does not match the list", exit 1 (a wrong key finds nothing).
// Key missing: in CI (env CI set) FAIL; elsewhere "SKIP: no CLIENT_NAMES_GUARD_KEY", exit 0. A hit prints file:line and group, never a word or a hash; a word in a file path (also of a binary file) is a hit at line 0 (allow line "<file>:0 <hmac> <reason>").
// A folder line "dir <prefix>/ <reason> | ends: <end condition>" skips every hit (and path-name hit) under that prefix, counted as "allowed dirs"; a folder line that matches no tracked path FAILS.
// An allowed hit is one line of client-names-allow.txt: "<file>:<line> <hmac> <reason>" (no patterns); the test counts them and fails on a stale one.
// Cases 1 to 5 run on an invented key and an invented word in memory; they need no key and no repository file.
// --fixture-only: only cases 1 to 5. --mutants: watched-fail (copies the skill, breaks the HMAC compare, requires case 1 to go red).
// Exit 0 = all pass.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : here);
const quiet = args.includes("--quiet");
const skill = path.dirname(dir);

// ---------------------------------------------------------------- mutants
if (args.includes("--mutants")) {
  const MUT = [
    { id: "hmac-compare-always-false", file: "test-client-names.mjs", from: "const known = (h) => list" + ".has(h);", to: "const known = (h) => false;", red: "case 1:" },
    { id: "key-check-call-removed", file: "test-client-names.mjs", from: "if (!keyMatches(key, guardJson" + ".check)) {", to: "if (false) {", red: "case 7:" },
    { id: "path-words-skipped", file: "test-client-names.mjs", from: "const ph = [...new Set(wordsOf(f" + ".path)", to: "const ph = [...new Set([]", red: "case 6:" },
    { id: "dir-skip-ignored", file: "test-client-names.mjs", from: "if (dirs.some((p) => f.path.start" + "sWith(p))) {", to: "if (false) {", red: "case 8:" },
    { id: "dir-count-check-off", file: "test-client-names.mjs", from: "n !== DIR_LINES" + "_RULED ?", to: "false ?", red: "case 10:" },
    { id: "count-lower-passes", file: "test-client-names.mjs", from: "if (got " + "< fc.n)", to: "if (false)", red: "case 13:" },
    { id: "count-higher-passes", file: "test-client-names.mjs", from: "if (got " + "> fc.n)", to: "if (false)", red: "case 12:" },
    { id: "icm-skip-back", file: "test-client-names.mjs", from: "const scanPath = (p, own) => !!p " + "&& !own.includes(p);", to: "const scanPath = (p, own) => !!p && !p.split(\"/\").includes(\"icm\") && !own.includes(p);", red: "case 16:" },
    { id: "key-self-check-skipped", file: "test-client-names.mjs", from: "=> hmacOf(key, CHECK_WORD) " + "=== check;", to: "=> true;", red: "case 5:" },
  ];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cnames-mut-"));
  let ok = 0;
  const runOne = (m) => new Promise((resolve) => {
    const copy = path.join(root, m.id);
    fs.cpSync(skill, copy, { recursive: true, filter: (s) => !/[\\/](runs|site-checks|\.git)([\\/]|$)/.test(s) });
    const f = path.join(copy, "scripts", m.file); const src = fs.readFileSync(f, "utf8");
    const hits = src.split(m.from).length - 1;
    if (hits !== 1) return resolve({ good: false, line: "MUTANT " + m.id + ": PATCH DID NOT APPLY (target text found " + hits + " times in " + m.file + ")" });
    fs.writeFileSync(f, src.replace(m.from, () => m.to));
    const env = { ...process.env }; delete env.CLIENT_NAMES_GUARD_KEY;
    const c = spawn(process.execPath, ["--max-old-space-size=256", path.join(copy, "scripts", "test-client-names.mjs"), "--scripts", path.join(copy, "scripts"), "--fixture-only", "--quiet"], { stdio: ["ignore", "pipe", "pipe"], env });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => c.kill(), 120000);
    c.on("close", (code) => {
      clearTimeout(t);
      const failed = (out.match(/^FAIL .*$/gm) || []).map((l) => l.slice(5).split(" :: ")[0]);
      const hit = failed.some((n) => n.startsWith(m.red));
      resolve({ good: code !== 0 && hit, line: "MUTANT " + m.id + ": " + (code === 0 ? "STAYED GREEN (case measures nothing)" : hit ? "red for the right reason" : "red, but NOT the expected case") + " | expected \"" + m.red + "\" | failed: " + (failed.join(" ; ").slice(0, 160) || "(none)") });
    });
  });
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const queue = MUT.filter((m) => !only || m.id === only);
  const total = queue.length;
  while (queue.length) { const r = await runOne(queue.shift()); console.log(r.line); if (r.good) ok++; else process.exitCode = 1; }
  console.log("mutants: " + ok + "/" + total + " red for the right reason");
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}

// ---------------------------------------------------------------- the guard
const hmacOf = (key, word) => crypto.createHmac("sha256", key).update(word).digest("hex");
const wordsOf = (line) => (line.toLowerCase().match(/\p{L}{3,}/gu) || []);
const CHECK_WORD = "guardcheckword";
const keyMatches = (key, check) => hmacOf(key, CHECK_WORD) === check;
const groupOf = (f) => (f.startsWith("skills/programmatic-enterprise-web-performance/") ? "S" : f.startsWith("tools/omnikom-cli/") ? "C" : f.startsWith("tools/") ? "T" : "O");
// Hits (path-name hit and each line hit) a file would give; counted for a file under an allowed folder.
function wordHitCount(f, key, known) {
  let n = wordsOf(f.path).some((w) => known(hmacOf(key, w))) ? 1 : 0;
  for (const line of f.text.split("\n")) if (wordsOf(line).some((w) => known(hmacOf(key, w)))) n++;
  return n;
}
// files: [{path, text}]; allow: [{file, line, hmac}]. Returns the hits not allowed, the allowed count and the stale allow lines.
// The allow text: hit lines "<file>:<line> <hmac> <reason>" and folder lines "dir <prefix>/ <reason> | ends: <end condition>" (a folder line without its end condition is bad).
function parseAllow(text) {
  const hits = [], dirs = [], files = [], bad = [];
  for (const l of text.split("\n")) {
    if (!l.trim() || l.startsWith("#")) continue;
    let m = /^dir (\S+\/) (\S.*) \| ends: (\S.*)$/.exec(l);
    if (m) { dirs.push(m[1]); continue; }
    m = /^file (\S+) (\d+) # (\S.*) head-ruled 2026-12-06$/.exec(l);
    if (m) { if (/:\d+$/.test(m[1])) bad.push(l); else files.push({ file: m[1], n: Number(m[2]) }); continue; }
    m = /^(\S+):(\d+) ([0-9a-f]{64}) \S/.exec(l);
    if (m) hits.push({ file: m[1], line: Number(m[2]), hmac: m[3] }); else bad.push(l);
  }
  return { hits, dirs, files, bad };
}
// Which tracked paths the scan reads: every one but the guard's own two files.
const scanPath = (p, own) => !!p && !own.includes(p);
const DIR_LINES_RULED = 3;
const dirCountLine = (n) => (n !== DIR_LINES_RULED ? "CLIENT-NAMES: " + n + " dir lines, the head ruled " + DIR_LINES_RULED : null);
const fileDriftLine = (d) => "CLIENT-NAMES: file " + d.file + " holds " + d.got + " hits, the head ruled " + d.want;
function guard({ key, list, files, allow, dirs = [], fileCounts = [] }) {
  const known = (h) => list.has(h);
  const found = [];
  let dirSkipped = 0, fileSkipped = 0;
  const fileDrift = [];
  for (const fc of fileCounts) {
    const f = files.find((x) => x.path === fc.file);
    const got = f ? wordHitCount(f, key, known) : 0;
    if (got > fc.n) fileDrift.push({ file: fc.file, got, want: fc.n });
    if (got < fc.n) fileDrift.push({ file: fc.file, got, want: fc.n });
  }
  for (const f of files) {
    if (fileCounts.some((c) => c.file === f.path) && fileDrift.every((d) => d.file !== f.path)) { fileSkipped += wordHitCount(f, key, known); continue; }
    if (dirs.some((p) => f.path.startsWith(p))) { dirSkipped += wordHitCount(f, key, known); continue; }
    const ph = [...new Set(wordsOf(f.path).map((w) => hmacOf(key, w)).filter(known))];
    if (ph.length) found.push({ file: f.path, line: 0, hs: ph });
    const lines = f.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const hs = [...new Set(wordsOf(lines[i]).map((w) => hmacOf(key, w)).filter(known))];
      if (hs.length) found.push({ file: f.path, line: i + 1, hs });
    }
  }
  const used = new Set();
  const hits = [];
  for (const h of found) {
    const a = allow.findIndex((x) => x.file === h.file && x.line === h.line && h.hs.includes(x.hmac));
    if (a >= 0 && h.hs.length === 1) used.add(a); else hits.push(h);
  }
  const stale = allow.filter((_, i) => !used.has(i));
  const dirStale = dirs.filter((p) => !files.some((f) => f.path.startsWith(p)));
  return { hits, allowed: used.size, stale, dirSkipped, dirStale, fileDrift, fileSkipped };
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); if (!quiet) console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " :: " + String(detail).slice(0, 400))); else if (!ok) console.log("FAIL " + name + " :: " + String(detail).slice(0, 200)); };
const realOnly = args.includes("--real-only");
const CASE = (name, fn) => { if (realOnly) return; try { const bad = fn().filter(Boolean); check(name, bad.length === 0, bad.join(" | ")); } catch (e) { check(name, false, e.stack || String(e)); } };

// invented key, invented word, invented files: no client word anywhere in this file
const FK = "fixture-key-not-a-secret";
const FW = "zorblax";
const FL = new Set([hmacOf(FK, FW)]);
const FILES = [{ path: "tools/x/a.mjs", text: "const a = 1;\n// the Zorblax word, here\n" }, { path: "skills/programmatic-enterprise-web-performance/b.md", text: "nothing\nzorblax" }];
CASE("case 1: a planted fixture word is found at its file and line, grouped", () => {
  const r = guard({ key: FK, list: FL, files: FILES, allow: [] });
  return [r.hits.length !== 2 && "hits " + r.hits.length, r.hits[0] && (r.hits[0].file !== "tools/x/a.mjs" || r.hits[0].line !== 2) && "first hit place", r.hits[1] && (groupOf(r.hits[1].file) !== "S" || r.hits[1].line !== 2) && "second hit place"];
});
CASE("case 2: a clean file has no hit, and a wrong key finds nothing", () => {
  const a = guard({ key: FK, list: FL, files: [{ path: "tools/x/c.mjs", text: "alpha beta gamma\nzorblaxes zorb" }], allow: [] });
  const b = guard({ key: "another-key", list: FL, files: FILES, allow: [] });
  return [a.hits.length !== 0 && "whole words only: " + a.hits.length, b.hits.length !== 0 && "wrong key hit"];
});
CASE("case 3: an allow line takes one hit out and is counted", () => {
  const r = guard({ key: FK, list: FL, files: FILES, allow: [{ file: "tools/x/a.mjs", line: 2, hmac: hmacOf(FK, FW) }] });
  return [r.hits.length !== 1 && "hits " + r.hits.length, r.allowed !== 1 && "allowed " + r.allowed, r.stale.length !== 0 && "stale " + r.stale.length];
});
CASE("case 4: an allow line that no longer holds its hmac is stale", () => {
  const r = guard({ key: FK, list: FL, files: FILES, allow: [{ file: "tools/x/a.mjs", line: 1, hmac: hmacOf(FK, FW) }] });
  return [r.stale.length !== 1 && "stale " + r.stale.length, r.hits.length !== 2 && "hits " + r.hits.length];
});

CASE("case 8: a hit under an allowed folder, also a path-name hit, is skipped and counted; others stay", () => {
  const files = [{ path: "clients/x/a.md", text: "zorblax" }, { path: "clients/zorblax/b.md", text: "ok" }, { path: "tools/x/a.mjs", text: "zorblax" }];
  const r = guard({ key: FK, list: FL, files, allow: [], dirs: ["clients/"] });
  const p = parseAllow("# c\ndir clients/ older records | ends: they move out\ndir archive/ frozen | ends: it leaves\n");
  return [r.hits.length !== 1 && "hits " + r.hits.length, r.hits[0] && r.hits[0].file !== "tools/x/a.mjs" && "wrong hit kept", r.dirSkipped !== 2 && "skipped " + r.dirSkipped, r.dirStale && r.dirStale.length !== 0 && "stale dirs " + r.dirStale.length, p.dirs.length !== 2 && "parsed dirs " + p.dirs.length, p.dirs[0] !== "clients/" && "parsed prefix", p.bad.length !== 0 && "bad lines " + p.bad.length];
});
CASE("case 9: a dir line that matches no tracked path fails as stale", () => {
  const r = guard({ key: FK, list: FL, files: FILES, allow: [], dirs: ["gone/"] });
  const p = parseAllow("dir gone/ no reason given\n");
  return [!r.dirStale || r.dirStale.length !== 1 ? "stale dirs " + (r.dirStale && r.dirStale.length) : false, p.bad.length !== 1 && "a dir line without its end condition was accepted"];
});

CASE("case 10: an allow text with a fourth dir line is red, three are not", () => {
  const three = "dir clients/ a | ends: x\ndir tools/ b | ends: y\ndir skills/ c | ends: z\n";
  const p3 = parseAllow(three), p4 = parseAllow(three + "dir tools/x/ d | ends: w\n");
  const r4 = guard({ key: FK, list: FL, files: FILES, allow: [], dirs: p4.dirs.filter((d) => d !== "clients/") });
  return [p4.dirs.length !== 4 && "parsed dirs " + p4.dirs.length, dirCountLine(p3.dirs.length) !== null && "three dir lines were refused", dirCountLine(p4.dirs.length) !== "CLIENT-NAMES: 4 dir lines, the head ruled 3" && "a fourth dir line was accepted", r4.dirSkipped < 1 && "the fourth line did not match a fixture path"];
});
CASE("case 11: a file-count line with exactly its hits lets them pass; the file line does not count as a dir line", () => {
  const files = [{ path: "tools/x/p.mjs", text: "zorblax\nzorblax\nok" }, { path: "tools/x/q.mjs", text: "zorblax" }];
  const p = parseAllow("file tools/x/p.mjs 2 # captured public page head-ruled 2026-12-06\n");
  const r = guard({ key: FK, list: FL, files, allow: [], fileCounts: p.files });
  return [p.files.length !== 1 && "parsed files " + p.files.length, p.bad.length !== 0 && "bad " + p.bad.length, p.dirs.length !== 0 && "a file line parsed as a dir line", r.hits.length !== 1 && "hits " + r.hits.length, r.hits[0] && r.hits[0].file !== "tools/x/q.mjs" && "wrong hit kept", !r.fileDrift && "no fileDrift", r.fileDrift && r.fileDrift.length !== 0 && "drift " + r.fileDrift.length, r.fileSkipped !== 2 && "skipped " + r.fileSkipped];
});
CASE("case 12: one hit more than the file-count line fails, naming the file and both counts", () => {
  const files = [{ path: "tools/x/p.mjs", text: "zorblax\nzorblax\nzorblax" }];
  const r = guard({ key: FK, list: FL, files, allow: [], fileCounts: [{ file: "tools/x/p.mjs", n: 2 }] });
  return [!r.fileDrift || r.fileDrift.length !== 1 ? "drift " + (r.fileDrift && r.fileDrift.length) : fileDriftLine(r.fileDrift[0]) !== "CLIENT-NAMES: file tools/x/p.mjs holds 3 hits, the head ruled 2" && "line: " + fileDriftLine(r.fileDrift[0])];
});
CASE("case 13: one hit fewer than the file-count line fails the same way", () => {
  const files = [{ path: "tools/x/p.mjs", text: "zorblax\nzorblax\nok" }];
  const r = guard({ key: FK, list: FL, files, allow: [], fileCounts: [{ file: "tools/x/p.mjs", n: 3 }] });
  return [!r.fileDrift || r.fileDrift.length !== 1 ? "drift " + (r.fileDrift && r.fileDrift.length) : fileDriftLine(r.fileDrift[0]) !== "CLIENT-NAMES: file tools/x/p.mjs holds 2 hits, the head ruled 3" && "line: " + fileDriftLine(r.fileDrift[0])];
});
CASE("case 14: a file-count line without a reason, or with a line number, is badly formed", () => {
  const p = parseAllow("file tools/x/p.mjs 2\nfile tools/x/p.mjs 2 # head-ruled 2026-12-06\nfile tools/x/p.mjs:7 2 # captured public page head-ruled 2026-12-06\nfile tools/x/p.mjs 2 # captured public page\n");
  return [p.bad.length !== 4 && "bad " + p.bad.length, p.files.length !== 0 && "accepted " + p.files.length];
});
CASE("case 15: the dir-line count still says three beside file lines", () => {
  const t = "dir clients/ a | ends: x\ndir tools/ b | ends: y\ndir skills/ c | ends: z\nfile tools/x/p.mjs 2 # captured public page head-ruled 2026-12-06\n";
  const p = parseAllow(t), p4 = parseAllow(t + "dir tools/x/ d | ends: w\n");
  return [p.dirs.length !== 3 && "dirs " + p.dirs.length, dirCountLine(p.dirs.length) !== null && "three refused", dirCountLine(p4.dirs.length) !== "CLIENT-NAMES: 4 dir lines, the head ruled 3" && "fourth accepted"];
});
CASE("case 5: the key self-check accepts the right key and refuses a wrong one", () => {
  const chk = hmacOf(FK, CHECK_WORD);
  return [!keyMatches(FK, chk) && "right key refused", keyMatches("another-key", chk) && "wrong key accepted"];
});

CASE("case 6: a word in a file path is a hit at line 0, in any file, also an empty one", () => {
  const r = guard({ key: FK, list: FL, files: [{ path: "docs/zorblax/notes.md", text: "" }, { path: "tools/x/zorblax-fixture.json", text: "{}" }, { path: "tools/x/clean.mjs", text: "" }], allow: [] });
  return [r.hits.length !== 2 && "hits " + r.hits.length, r.hits.some((h) => h.line !== 0) && "path hit not at line 0"];
});
CASE("case 7: the real run with a wrong key stops at the self-check, before any scan", () => {
  const env = { ...process.env, CLIENT_NAMES_GUARD_KEY: "another-key" }; delete env.CI;
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--scripts", dir, "--real-only", "--quiet"], { encoding: "utf8", timeout: 120000, env });
  return [r.status !== 1 && "exit " + r.status, !String(r.stdout).includes("CLIENT-NAMES: the key does not match the list") && "no mismatch line"];
});
CASE("case 16: a fixture word in a row of an icm index file is a hit; the guard's own two files are not read", () => {
  const own = ["skills/programmatic-enterprise-web-performance/scripts/client-names-guard.json"];
  const all = [{ path: "icm/INDEX.md", text: "| a.md | 1 |\n| fixdir/r.md | 3 | Zorblax Dental |" }, { path: own[0], text: "zorblax" }, { path: "tools/x/ok.mjs", text: "fine" }];
  const files = all.filter((f) => scanPath(f.path, own));
  const r = guard({ key: FK, list: FL, files, allow: [] });
  return [files.length !== 2 && "read " + files.length, r.hits.length !== 1 && "hits " + r.hits.length, r.hits[0] && (r.hits[0].file !== "icm/INDEX.md" || r.hits[0].line !== 2) && "hit place"];
});

// ---------------------------------------------------------------- the real tree
const failed = () => results.filter((r) => !r.ok);
if (!args.includes("--fixture-only")) {
  const key = process.env.CLIENT_NAMES_GUARD_KEY;
  if (!key) {
    if (process.env.CI) { console.log("CLIENT-NAMES: CLIENT_NAMES_GUARD_KEY missing in CI"); process.exit(1); }
    console.log("SKIP: no CLIENT_NAMES_GUARD_KEY");
    process.exit(failed().length ? 1 : 0);
  }
  const guardJson = JSON.parse(fs.readFileSync(path.join(dir, "client-names-guard.json"), "utf8"));
  if (!keyMatches(key, guardJson.check)) { console.log("CLIENT-NAMES: the key does not match the list"); process.exit(1); }
  const top = spawnSync("git", ["-C", here, "rev-parse", "--show-toplevel"], { encoding: "utf8", timeout: 30000 }).stdout.trim();
  const ls = spawnSync("git", ["-C", top, "ls-files", "-z"], { encoding: "buffer", timeout: 60000, maxBuffer: 256 * 1024 * 1024 });
  const own = ["client-names-guard.json", "client-names-allow.txt"].map((n) => "skills/programmatic-enterprise-web-performance/scripts/" + n);
  const names = ls.stdout.toString("utf8").split("\0").filter((p) => scanPath(p, own));
  const files = [];
  for (const p of names) {
    let buf; try { buf = fs.readFileSync(path.join(top, p)); } catch { continue; }
    files.push({ path: p, text: buf.subarray(0, 8000).includes(0) ? "" : buf.toString("utf8") });
  }
  const list = new Set(guardJson.names);
  const pa = parseAllow(fs.readFileSync(path.join(dir, "client-names-allow.txt"), "utf8"));
  { const msg = dirCountLine(pa.dirs.length); if (msg) { console.log(msg); process.exit(1); } }
  for (const b of pa.bad) { console.log("CLIENT-NAMES: allow line badly formed"); process.exitCode = 1; }
  const allow = pa.hits;
  const r = guard({ key, list, files, allow, dirs: pa.dirs, fileCounts: pa.files });
  for (const d of r.fileDrift) { console.log(fileDriftLine(d)); process.exitCode = 1; }
  for (const s of r.dirStale) console.log("CLIENT-NAMES: allowed folder matches no tracked path: " + s);
  if (r.dirStale.length) process.exitCode = 1;
  for (const h of r.hits) console.log("CLIENT-NAMES: " + h.file + ":" + h.line + " (group " + groupOf(h.file) + ")");
  for (const s of r.stale) console.log("CLIENT-NAMES: allow line stale: " + s.file + ":" + s.line);
  console.log("CLIENT-NAMES: " + r.hits.length + " hits in " + new Set(r.hits.map((h) => h.file)).size + " files");
  console.log("CLIENT-NAMES: allowed " + r.allowed + ", allowed dirs " + pa.dirs.length + " (skipped " + r.dirSkipped + " hits), file lines " + pa.files.length + " (skipped " + r.fileSkipped + " hits)");
  if (r.hits.length || r.stale.length) process.exitCode = 1;
}
if (failed().length) process.exitCode = 1;
if (!quiet) console.log((results.length - failed().length) + "/" + results.length + " cases passed");
process.exit(process.exitCode || 0);
