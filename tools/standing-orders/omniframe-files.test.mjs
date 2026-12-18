import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PROTECTED, checkRange, resolveBase } from "./omniframe-files.mjs";

const SRC = "skills/programmatic-enterprise-web-performance/collector/src/";
const EXPECTED = ["bing-local.mjs", "google-local.mjs", "local-requests.mjs", "mapsList.mjs",
  "sources-extra.mjs", "sources.mjs", "stream-collect.mjs"].map((f) => SRC + f);

function sh(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, args.join(" ") + ": " + r.stderr);
}
// Each test gets its own new folder; no test reads another's folder or one left by an earlier run.
// The folders stay in the OS temp folder (the OS clears it); the test deletes nothing.
function repo(seed = []) {
  const d = mkdtempSync(join(tmpdir(), "omf-"));
  sh(d, "init", "-q", "-b", "master");
  sh(d, "config", "user.email", "t@t"); sh(d, "config", "user.name", "t");
  sh(d, "config", "commit.gpgsign", "false");
  writeFileSync(join(d, "a.txt"), "a");
  for (const f of seed) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), "seed " + f + "\n".repeat(20)); }
  sh(d, "add", "-A"); sh(d, "commit", "-q", "-m", "base");
  sh(d, "checkout", "-q", "-b", "work");
  return d;
}
function commit(d, file, msg) {
  mkdirSync(dirname(join(d, file)), { recursive: true });
  writeFileSync(join(d, file), String(Math.random()));
  sh(d, "add", "-A"); sh(d, "commit", "-q", "-m", msg);
}

test("f1 a protected file changed without the line fails and names the file", () => {
  const d = repo();
  commit(d, SRC + "google-local.mjs", "change google");
  const r = checkRange(d, "master");
  assert.equal(r.ok, false);
  assert.match(r.message, /google-local\.mjs/);
  assert.match(r.message, /OMNIFRAME: yes/);
});

for (const f of EXPECTED) {
  test("f1 each protected file is covered: " + f.slice(SRC.length), () => {
    const d = repo();
    commit(d, f, "touch");
    assert.equal(checkRange(d, "master").ok, false);
  });
}

test("f1b the list holds exactly the seven files of the order", () => {
  assert.deepEqual([...PROTECTED].sort(), EXPECTED);
});

test("f2 the line with a time in the commit's own message passes, any case, any line", () => {
  const d = repo();
  commit(d, SRC + "google-local.mjs", "change google\n\nreworded\nomniframe: YES 18:29 ok");
  commit(d, "b.txt", "later, no marker");
  const r = checkRange(d, "master");
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.touched, [SRC + "google-local.mjs"]);
});

test("f7 a marker in another commit of the range does not sign the protected commit", () => {
  const d = repo();
  commit(d, SRC + "mapsList.mjs", "commit A: grid point change");
  commit(d, "b.txt", "commit B\n\nOMNIFRAME: yes 18:29");
  const r = checkRange(d, "master");
  assert.equal(r.ok, false);
  assert.match(r.message, /mapsList\.mjs/);
  assert.match(r.message, /commit A/);
});

test("f8 a merge that itself changes a protected file needs the marker; a clean merge does not", () => {
  const d = repo([SRC + "sources.mjs"]);
  sh(d, "checkout", "-q", "-b", "side");
  commit(d, "s.txt", "side work");
  sh(d, "checkout", "-q", "work");
  commit(d, "w.txt", "work");
  sh(d, "merge", "-q", "--no-ff", "-m", "clean merge", "side");
  assert.equal(checkRange(d, "master").ok, true);
  sh(d, "checkout", "-q", "-b", "side2", "master");
  commit(d, "s2.txt", "side2 work");
  sh(d, "checkout", "-q", "work");
  sh(d, "merge", "-q", "--no-ff", "--no-commit", "side2");
  writeFileSync(join(d, SRC + "sources.mjs"), "changed inside the merge");
  sh(d, "add", "-A"); sh(d, "commit", "-q", "-m", "merge with an edit");
  const r = checkRange(d, "master");
  assert.equal(r.ok, false);
  assert.match(r.message, /sources\.mjs/);
});

test("f2b the line with a date before the time passes", () => {
  const d = repo();
  commit(d, SRC + "google-local.mjs", "change google\n\nOMNIFRAME: yes 2026-12-12 18:29");
  assert.equal(checkRange(d, "master").ok, true);
});

test("f3 a change to another file passes", () => {
  const d = repo();
  commit(d, SRC + "other.mjs", "other");
  commit(d, "x/mapsList.mjs", "same name, other folder");
  assert.equal(checkRange(d, "master").ok, true);
});

test("f4 a line with no time fails", () => {
  const d = repo();
  commit(d, SRC + "sources.mjs", "change\n\nOMNIFRAME: yes");
  assert.equal(checkRange(d, "master").ok, false);
  commit(d, "c.txt", "OMNIFRAME: yes soon");
  assert.equal(checkRange(d, "master").ok, false);
  commit(d, "d.txt", "OMNIFRAME: yes 2026-12-12");
  assert.equal(checkRange(d, "master").ok, false);
});

test("f5 a protected file renamed away or deleted without the line fails and names it", () => {
  const d = repo([SRC + "google-local.mjs", SRC + "bing-local.mjs"]);
  sh(d, "mv", SRC + "google-local.mjs", SRC + "google-local-old.mjs");
  sh(d, "commit", "-q", "-m", "rename");
  const r = checkRange(d, "master");
  assert.equal(r.ok, false);
  assert.match(r.message, /google-local\.mjs/);
  const e = repo([SRC + "bing-local.mjs"]);
  sh(e, "rm", "-q", SRC + "bing-local.mjs");
  sh(e, "commit", "-q", "-m", "delete");
  assert.equal(checkRange(e, "master").ok, false);
});

test("f6 no base ref: null outside CI, a named failure in CI (never a silent skip)", () => {
  const d = repo();
  assert.equal(resolveBase(d, {}), null);
  assert.throws(() => resolveBase(d, { CI: "true" }), /D4.*no base ref/);
  assert.equal(resolveBase(d, { CI: "true", OMNIFRAME_BASE: "master" }), "master");
});

test("real tree: this branch's range passes", (t) => {
  const here = dirname(fileURLToPath(import.meta.url));
  const base = resolveBase(here); // throws in CI when no base ref exists
  if (!base) return t.skip("no origin/master or backup-gh/master in this checkout (outside CI only)");
  const r = checkRange(here, base);
  assert.equal(r.ok, true, r.message);
});
