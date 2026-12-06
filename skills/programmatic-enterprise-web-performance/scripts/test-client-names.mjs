// Usage: node test-client-names.mjs [--scripts <dir>] [--quiet] [--fixture-only] [--mutants] [--only <id>]
// Guard: no client name in the public repository. Every tracked text file under skills/programmatic-enterprise-web-performance/ and tools/
// (any path with an icm folder, and binary files, are left out) is split on every non-letter, each word lower-cased, HMAC-SHA256 with the key
// in CLIENT_NAMES_GUARD_KEY, and looked up in client-names-guard.json (a sorted array of hex HMACs; the word list itself is not in the repository).
// Key missing: in CI (env CI set) FAIL; elsewhere "SKIP: no CLIENT_NAMES_GUARD_KEY", exit 0. A hit prints file:line and group, never a word or a hash.
// An allowed hit is one line of client-names-allow.txt: "<file>:<line> <hmac> <reason>" (no patterns); the test counts them and fails on a stale one.
// Cases 1 to 4 run on an invented key and an invented word in memory; they need no key and no repository file.
// --fixture-only: only cases 1 to 4. --mutants: watched-fail (copies the skill, breaks the HMAC compare, requires case 1 to go red).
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
const groupOf = (f) => (f.startsWith("tools/omnikom-cli/") ? "C" : f.startsWith("skills/programmatic-enterprise-web-performance/") ? "S" : "other");
// files: [{path, text}]; allow: [{file, line, hmac}]. Returns the hits not allowed, the allowed count and the stale allow lines.
function guard({ key, list, files, allow }) {
  const known = (h) => list.has(h);
  const found = [];
  for (const f of files) {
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
  return { hits, allowed: used.size, stale };
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); if (!quiet) console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " :: " + String(detail).slice(0, 400))); else if (!ok) console.log("FAIL " + name + " :: " + String(detail).slice(0, 200)); };
const CASE = (name, fn) => { try { const bad = fn().filter(Boolean); check(name, bad.length === 0, bad.join(" | ")); } catch (e) { check(name, false, e.stack || String(e)); } };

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

// ---------------------------------------------------------------- the real tree
const failed = () => results.filter((r) => !r.ok);
if (!args.includes("--fixture-only")) {
  const key = process.env.CLIENT_NAMES_GUARD_KEY;
  if (!key) {
    if (process.env.CI) { console.log("CLIENT-NAMES: CLIENT_NAMES_GUARD_KEY missing in CI"); process.exit(1); }
    console.log("SKIP: no CLIENT_NAMES_GUARD_KEY");
    process.exit(failed().length ? 1 : 0);
  }
  const top = spawnSync("git", ["-C", here, "rev-parse", "--show-toplevel"], { encoding: "utf8", timeout: 30000 }).stdout.trim();
  const ls = spawnSync("git", ["-C", top, "ls-files", "-z", "--", "skills/programmatic-enterprise-web-performance", "tools"], { encoding: "buffer", timeout: 60000, maxBuffer: 256 * 1024 * 1024 });
  const own = ["client-names-guard.json", "client-names-allow.txt"].map((n) => "skills/programmatic-enterprise-web-performance/scripts/" + n);
  const names = ls.stdout.toString("utf8").split("\0").filter((p) => p && !p.split("/").includes("icm") && !own.includes(p));
  const files = [];
  for (const p of names) {
    let buf; try { buf = fs.readFileSync(path.join(top, p)); } catch { continue; }
    if (buf.subarray(0, 8000).includes(0)) continue;
    files.push({ path: p, text: buf.toString("utf8") });
  }
  const list = new Set(JSON.parse(fs.readFileSync(path.join(dir, "client-names-guard.json"), "utf8")));
  const allow = [];
  for (const l of fs.readFileSync(path.join(dir, "client-names-allow.txt"), "utf8").split("\n")) {
    if (!l.trim() || l.startsWith("#")) continue;
    const m = /^(\S+):(\d+) ([0-9a-f]{64}) \S/.exec(l);
    if (!m) { console.log("CLIENT-NAMES: allow line badly formed"); process.exitCode = 1; continue; }
    allow.push({ file: m[1], line: Number(m[2]), hmac: m[3] });
  }
  const r = guard({ key, list, files, allow });
  for (const h of r.hits) console.log("CLIENT-NAMES: " + h.file + ":" + h.line + " (group " + groupOf(h.file) + ")");
  for (const s of r.stale) console.log("CLIENT-NAMES: allow line stale: " + s.file + ":" + s.line);
  console.log("CLIENT-NAMES: " + r.hits.length + " hits in " + new Set(r.hits.map((h) => h.file)).size + " files");
  console.log("CLIENT-NAMES: allowed " + r.allowed);
  if (r.hits.length || r.stale.length) process.exitCode = 1;
}
if (failed().length) process.exitCode = 1;
if (!quiet) console.log((results.length - failed().length) + "/" + results.length + " cases passed");
process.exit(process.exitCode || 0);
