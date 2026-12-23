// Usage: node test-confirm-none.mjs
// confirm-profile with NO listing read (the reader is off, or it was walled): nobody is asked, every place is "not sure: no listing was read", nothing is claimed and the step ends 0.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
if (process.argv.includes("--help")) { console.log("usage: node test-confirm-none.mjs"); process.exit(0); }
const HERE = path.dirname(fileURLToPath(import.meta.url)), root = fs.mkdtempSync(path.join(os.tmpdir(), "confirm-none-"));
let bad = 0, n = 0; const check = (name, ok, why) => { n++; if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + why)); };
const J = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const PLACES = [{ id: "p1", kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Street", profile: "unknown" }, { id: "p2", kind: "served", city: "Decatur", state: "IL", profile: "unknown" }];
const folder = (name, capture, answers) => {
  const pewp = path.join(root, name, ".pewp"); fs.mkdirSync(path.join(pewp, "captures", "local"), { recursive: true }); fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
  fs.writeFileSync(path.join(pewp, "position.json"), JSON.stringify({ places: PLACES }));
  if (capture) fs.writeFileSync(path.join(pewp, "captures", "local", "profile.json"), JSON.stringify(capture));
  if (answers) fs.writeFileSync(path.join(pewp, "approved", "profile.json"), JSON.stringify({ answers }));
  return pewp;
};
const run = (pewp) => { const r = spawnSync(process.execPath, [path.join(HERE, "confirm-profile.mjs"), pewp, "--check"], { encoding: "utf8", timeout: 60000 }); return { code: r.status, out: (r.stdout || "") + (r.stderr || ""), ap: J(path.join(pewp, "approved", "profile.json")), pos: J(path.join(pewp, "position.json")) }; };
const quiet = (name, capture) => {
  const r = run(folder(name, capture));
  check(name + ": ends 0 and asks nobody", r.code === 0 && !/NEEDS-INPUT/.test(r.out), "exit " + r.code + " " + r.out.slice(0, 300));
  check(name + ": both places are not sure by rule, no listing was read", ["p1", "p2"].every((p) => r.ap?.answers?.[p]?.answer === "not sure" && r.ap.answers[p].by === "rule" && r.ap.answers[p].why === "no listing was read"), JSON.stringify(r.ap));
  check(name + ": nothing is claimed: no link, no place has a profile", ["p1", "p2"].every((p) => !r.ap?.answers?.[p]?.link) && (r.pos?.places || []).every((p) => p.profile === "unknown"), JSON.stringify(r.pos));
};
quiet("no file", null);
quiet("a walled read", { state: "blocked", blocked: "robot page", name: null });
const LISTING = { state: "read", name: "Invented Loaves Bakery", address: "1 Invented Street", profileUrl: "https://www.google.com/maps?cid=1" };
let r = run(folder("a listing was read", LISTING)); check("a listing was read: it is asked as before", r.code === 3 && /NEEDS-INPUT/.test(r.out), "exit " + r.code + " " + r.out.slice(0, 200));
r = run(folder("read later", LISTING, { p1: { answer: "not sure", by: "rule", why: "no listing was read" }, p2: { answer: "none", by: "staff" } }));
check("a listing read later: the rule's not sure is no answer any more, a person's stays", r.code === 3 && /place p1 /.test(r.out) && !/place p2 /.test(r.out), "exit " + r.code + " " + r.out.slice(0, 300));
r = run(folder("a person first", null, { p1: { answer: "yes", by: "staff", link: "https://g.page/x" } })); check("a person's answer stays above the rule", r.code === 0 && r.ap?.answers?.p1?.by === "staff" && r.ap.answers.p2?.by === "rule", JSON.stringify(r.ap));
console.log(bad ? "CONFIRM NONE TEST FAIL: " + bad + " of " + n : "CONFIRM NONE TEST PASS: " + n + " of " + n); process.exitCode = bad ? 1 : 0;
