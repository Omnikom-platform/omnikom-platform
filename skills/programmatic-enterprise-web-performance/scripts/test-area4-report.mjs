// Usage: node --import <netguard-import.mjs> test-area4-report.mjs [--scripts <dir>]
// Test of the report path stops (AREA4-REPORT): client-profile, judge, audit-writer, analysis-copy, client-copy-pdf, plan-site.
//  case 1: every line that stops a step (blocked, needs, held, BLOCKED:, NEEDS-INPUT) is in STOPS with the Run page button that answers it (Run, Resume, Approve) or "none";
//          a "none" stop is a fault that waits for the owner's ruling (OWNER_DECISION), and the list of them is pinned, so a new stop with no button turns this red.
//  case 2: audit-writer leaves no older answer when it stops before it asks (no profile): writer.json, writer.sheet.json, writer.answer.json hold {}.
//  case 3: judge leaves no older checked analysis when it stops before it asks (no profile; a profile older than the judge).
//  case 4: judge: a check that refused with no words still gives the model one line to change (checkLines).
//  case 5: client-copy-pdf stops the browser it started when the print fails or never ends.
// No network, no browser, no model: fake io for the writer and the judge, a fake spawn for the print. Exit 0 = all pass, 1 = a case failed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?t=" + Date.now());
const results = [];
const check = (name, ok, why = "") => { results.push(ok); console.log((ok ? "ok " : "NOT OK ") + name + (ok ? "" : ": " + why)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "area4-"));

// ---- case 1 ----
const RE = /\b(blocked|needs|held|failedWith|failed)\(|BLOCKED:|NEEDS-INPUT/;
const FILES = ["client-profile", "judge", "audit-writer", "analysis-copy", "client-copy-pdf", "plan-site"];
// [file, text the stop line holds, the Run page button that answers it]: Run (start again), Resume (the page's press after a person's answer or a re-run), Approve, none (a command in a terminal: no button)
const STOPS = [["client-profile","catch (e) { throw new Stop(e?.name === \"HomeError\"","none"],
  ["client-profile","\"no run log at \"","Run"],
  ["client-profile","\"no sheet of the stations at \"","Resume"],
  ["client-profile","\" is not a sheet of the stations\"","Resume"],
  ["client-profile","\"the sheet is older than the run log (","Resume"],
  ["client-profile","\"the sheet lacks the station\"","Resume"],
  ["client-profile","throw needs(\"station \"","Resume"],
  ["client-profile","\" is not an object of step id to ruling\"","none"],
  ["client-profile","throw blocked(e.message, \"repair that file","none"],
  ["client-profile","\" cannot be read as halves of the mixed steps\"","Resume"],
  ["client-profile","throw blocked(e.message, \"repair schemas/engine-parts.json\")","none"],
  ["judge","schemas/models.json has no model","none"],
  ["judge","\"client-copy/fixes.json: \" + fixProblem","none"],
  ["judge","there is no profile","Resume"],
  ["judge","older than the judge","Resume"],
  ["judge","return failedWith(\"claude not signed in","none"],
  ["judge","return failedWith(\"rate limited","Resume"],
  ["judge","return failedWith(\"the answer was not usable","Resume"],
  ["judge","return failed(","Resume"],
  ["judge","refused twice","none"],
  ["audit-writer","schemas/models.json has no model","none"],
  ["audit-writer","\"client-copy/fixes.json: \" + fixProblem","none"],
  ["audit-writer","there is no profile","Resume"],
  ["audit-writer","older than the writer","Resume"],
  ["audit-writer","return failedWith(\"claude not signed in","none"],
  ["audit-writer","return failedWith(\"rate limited","Resume"],
  ["audit-writer","return failedWith(\"the answer was not usable","Resume"],
  ["audit-writer","return failed(","Resume"],
  ["audit-writer","refused twice","none"],
  ["audit-writer","held: the second reader gave no usable answer","Resume"],
  ["audit-writer","held for a person: the second reader","Resume"],
  ["analysis-copy","held(heldWhy(pewp))","Resume"],
  ["analysis-copy","held(\"no second reader passed this answer","Resume"],
  ["client-copy-pdf","BLOCKED: no Chrome or Edge found","none"],
  ["plan-site","BLOCKED: targets.json or business.json not found","Resume"],
  ["plan-site","BLOCKED: business.json is not the approved one","Approve"],
  ["plan-site","BLOCKED: no authority.json","Resume"],
  ["plan-site","console.log(`BLOCKED: ${why} | unblocks: ${unblock}`)","Resume"],
  ["plan-site","`BLOCKED: ${why} | unblocks: gather the ${asked} searches listed above this line","Resume"]];
const OWNER_DECISION = ["client-profile: catch (e) { throw new Stop(e?.name === \"HomeError\"",
  "client-profile: \" is not an object of step id to ruling\"",
  "client-profile: throw blocked(e.message, \"repair that file",
  "client-profile: throw blocked(e.message, \"repair schemas/engine-parts.json\")",
  "judge: schemas/models.json has no model",
  "judge: \"client-copy/fixes.json: \" + fixProblem",
  "judge: return failedWith(\"claude not signed in",
  "judge: refused twice",
  "audit-writer: schemas/models.json has no model",
  "audit-writer: \"client-copy/fixes.json: \" + fixProblem",
  "audit-writer: return failedWith(\"claude not signed in",
  "audit-writer: refused twice",
  "client-copy-pdf: BLOCKED: no Chrome or Edge found"];
{
  const lines = [];
  for (const f of FILES) fs.readFileSync(path.join(dir, f + ".mjs"), "utf8").split("\n").forEach((l, i) => { if (!/^\s*\/\//.test(l) && RE.test(l) && !/^\s*const (blocked|needs|held|failed|failedWith) = /.test(l)) lines.push({ f, n: i + 1, l }); });
  const loose = lines.filter((x) => !STOPS.some(([f, t]) => f === x.f && x.l.includes(t)));
  check("1a every stop line names the Run page button that answers it", loose.length === 0, loose.length + " stop line(s) not in STOPS, first " + (loose[0] ? loose[0].f + ":" + loose[0].n : ""));
  const none = STOPS.filter((s) => s[2] === "none").map((s) => s[0] + ": " + s[1]).sort();
  check("1b the stops with no Run page button are exactly the owner-decision list", JSON.stringify(none) === JSON.stringify([...OWNER_DECISION].sort()), "got " + JSON.stringify(none));
  check("1c every row of STOPS names a button the Run page has", STOPS.every((s) => ["Run", "Resume", "Approve", "none"].includes(s[2])));
}

// ---- case 6: the held copy and the header of analysis-copy ----
{
  const C = await imp("analysis-copy.mjs");
  let err = null;
  const empty = path.join(tmp, "held"); fs.mkdirSync(empty, { recursive: true });
  try { C.build({ pewp: empty, name: "x", wordsDir: path.join(dir, "..", "client-copy"), assetsDir: path.join(dir, "..", "assets", "client-copy"), bookAbs: path.join(dir, "..", "..", "..", "docs", "product", "1-product.md") }); } catch (e) { err = e; }
  check("6a analysis-copy: a held copy says Resume (the Run page press), not a step to run", !!err && err.isHeld === true && /unblocks: press Resume on the Run page/.test(err.message) && !/run audit-writer/.test(err.message), err ? err.message.slice(-160) : "no stop");
  const head = fs.readFileSync(path.join(dir, "analysis-copy.mjs"), "utf8").split("\n").slice(0, 3).join("\n");
  check("6b analysis-copy: the header says 5 to 8 pages (the owner's rule)", /5 to 8 pages/.test(head) && !/6 to 8 pages/.test(head), head.slice(0, 120));
}

// ---- cases 2 and 3 ----
const KEY = "https://stale.example.test/";
const pewpOf = (cwd) => path.join(cwd, "site-checks", "stale.example.test", ".pewp");
const mkRun = (name, profile) => { const cwd = path.join(tmp, name), pewp = pewpOf(cwd); fs.mkdirSync(pewp, { recursive: true }); if (profile) fs.writeFileSync(path.join(pewp, "profile.json"), JSON.stringify(profile)); return { cwd, pewp }; };
const OLD = JSON.stringify({ sections: [{ topic: "site" }] }) + "\n";
const logs = [];
{
  const W = await imp("audit-writer.mjs");
  const mk = (name, profile) => { const r = mkRun(name, profile); for (const f of ["writer.json", "writer.sheet.json", "writer.answer.json"]) fs.writeFileSync(path.join(r.pewp, f), OLD); return r; };
  const io = { log: (l) => logs.push(l), now: () => 0, brief: () => "", playbook: () => "", fixes: () => JSON.parse(fs.readFileSync(path.join(dir, "..", "client-copy", "fixes.json"), "utf8")), ask: async () => { throw new Error("no model call"); } };
  for (const [label, profile] of [["no profile", null], ["a profile older than the writer", { stations: [{ id: "site", steps: [{ id: "s", bucket: "gathered" }] }, { id: "local", steps: [{ id: "t", bucket: "gathered", jsonFiles: [] }] }, { id: "rivals", steps: [{ id: "u", bucket: "gathered", jsonFiles: [] }] }] }]]) {
    const r = mk("w-" + label.replace(/\W+/g, "-"), profile);
    const code = await W.write(io, [KEY, "--cwd", r.cwd]);
    const left = ["writer.json", "writer.sheet.json", "writer.answer.json"].filter((f) => fs.readFileSync(path.join(r.pewp, f), "utf8").trim() !== "{}");
    check("2 audit-writer, " + label + ": exit 3 and no older answer left", code === 3 && left.length === 0, "exit " + code + ", still holding an answer: " + left.join(", "));
  }
}
{
  const J = await imp("judge.mjs");
  const mk = (name, profile) => { const r = mkRun(name, profile); for (const f of ["analysis.checked.json", "analysis.sheet.json"]) fs.writeFileSync(path.join(r.pewp, f), OLD); return r; };
  const io = { log: (l) => logs.push(l), now: () => 0, brief: () => "", fixes: () => JSON.parse(fs.readFileSync(path.join(dir, "..", "client-copy", "fixes.json"), "utf8")), model: {} };
  for (const [label, profile] of [["no profile", null], ["a profile older than the judge", { stations: [{ id: "site", steps: [{ id: "s", bucket: "gathered" }] }, { id: "local", steps: [{ id: "t", bucket: "gathered", jsonFiles: [] }] }, { id: "rivals", steps: [{ id: "u", bucket: "gathered", jsonFiles: [] }] }] }]]) {
    const r = mk("j-" + label.replace(/\W+/g, "-"), profile);
    const code = await J.judge(io, [KEY, "--cwd", r.cwd]);
    const left = ["analysis.checked.json", "analysis.sheet.json"].filter((f) => fs.existsSync(path.join(r.pewp, f)));
    check("3 judge, " + label + ": exit 3 and no older checked analysis left", code === 3 && left.length === 0, "exit " + code + ", left: " + left.join(", "));
  }
  // ---- case 4 ----
  const cl = J.checkLines;
  check("4a judge: a check that said nothing still gives a refusal line", typeof cl === "function" && cl("", 1).length === 1 && cl(" \n", 1)[0].length > 10, "checkLines is " + typeof cl);
  check("4b judge: a check that spoke gives its own lines", typeof cl === "function" && JSON.stringify(cl("a\n\nb\r\n", 1)) === JSON.stringify(["a", "b"]));
}

// ---- case 5 ----
{
  const P = await imp("client-copy-pdf.mjs");
  const html = path.join(tmp, "copy.html"); fs.writeFileSync(html, '<section class="cover"></section><section class="pg"></section>');
  const run = async (name, onChild, waitMs) => {
    const kills = []; let t = 0;
    const io = { now: () => t, nap: async (ms) => { t += ms; }, spawn: () => { const c = new EventEmitter(); c.exitCode = null; c.killed = false; c.kill = () => { c.killed = true; kills.push(1); return true; }; onChild(c); return c; } };
    const r = await P.printCopy({ htmlPath: html, outPath: path.join(tmp, name + ".pdf"), exe: "x.exe", profileDir: path.join(tmp, "prof-" + name), waitMs }, io);
    return { r, kills: kills.length };
  };
  const never = await run("never", () => {}, 3000);
  check("5a pdf: no print in time: FAILED and the browser stopped", never.r.state === "failed" && never.kills === 1, never.r.state + ", kills " + never.kills);
  const bad = await run("bad", () => { const part = path.join(tmp, "bad.part.pdf"); fs.writeFileSync(part, "not a pdf"); }, 5000);
  check("5b pdf: an unsound print: FAILED and the browser stopped", bad.r.state === "failed" && bad.kills === 1, bad.r.state + ", kills " + bad.kills);
  const gone = await run("gone", (c) => { c.exitCode = 0; }, 3000);
  check("5c pdf: a browser that already ended is not killed", gone.kills === 0, "kills " + gone.kills);
}
fs.rmSync(tmp, { recursive: true, force: true });
const bad = results.filter((x) => !x).length;
console.log(bad ? bad + " case(s) NOT OK" : "ALL OK: " + results.length + " checks");
process.exit(bad ? 1 : 0);
