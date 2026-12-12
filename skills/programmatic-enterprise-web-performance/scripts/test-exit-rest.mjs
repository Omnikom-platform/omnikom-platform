#!/usr/bin/env node
// Usage: node test-exit-rest.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// ENGINE-F4-REST commit 1 (owner 2026-12-11, fix 4): an exit whose wall held rests 2, then 4, then 8 minutes (at most 15) inside the run while the other exits carry its jobs.
// The rest lives in memory only. Stub reads, a fake clock and invented queries: no network, no Edge, no client data.
// makeExitRest comes from lib-pace.mjs of the folder under test (so a mutant of it is seen); runStage2 is the real one next to the real scripts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const WALL = { result: "BLOCK", status: 429, wall: "throttled", wallText: "x" };
const job = (query, egress) => ({ type: "serp", s: { query, canonical: query + ",X" }, city: "Austin", egress });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const pace = await import(pathToFileURL(path.join(dir, "lib-pace.mjs")).href + "?" + Math.random());
  const sm = await import(pathToFileURL(path.join(here, "..", "collector", "src", "stage2.mjs")).href + "?" + Math.random());
  const paceDir = fs.mkdtempSync(path.join(os.tmpdir(), "rest-pace-"));
  process.env.OMNIKOM_PACE_DIR = paceDir;
  const lim = (p) => Promise.race([p, new Promise((res) => setTimeout(() => res("HUNG"), 8000))]);
  const make = () => { const c = { t: 0 }; const sleep = async (ms) => { const target = c.t + ms; await Promise.resolve(); c.t = Math.max(c.t, target); }; return { c, now: () => c.t, sleep }; };
  const have = typeof pace.makeExitRest === "function";
  async function stage(jobs, wallsOn, { exits } = {}) {   // wallsOn(job, nth read of its exit) -> true: that read ends in a wall
    const { c, now, sleep } = make(), reads = [], lines = [], seen = {};
    const rest = have ? pace.makeExitRest({ now }) : undefined;
    const out = await lim(sm.runStage2({ jobs, concurrency: jobs.length, rest, now, sleep, exits, minGapMs: 0, jobTimeoutMs: 5000, swap: (fn, e) => fn(e), log: (l) => lines.push(l),
      browserJob: async (j) => { seen[j.egress] = (seen[j.egress] || 0) + 1; reads.push({ e: j.egress, at: c.t, q: j.s.query }); const w = wallsOn(j, seen[j.egress]); return w ? (w === true ? WALL : w) : { result: "PASS", status: 200 }; } }).catch((e) => "ERR " + e.message));
    return { out, reads, lines, c, rest };
  }
  // R1
  const r1 = await stage([job("a", "us"), job("b", "us2"), job("c", "us3"), job("d", "us"), job("e", "us2"), job("f", "us3"), job("g", "us3")], (j, n) => j.egress === "us3" && n === 1);
  const us3 = r1.reads.filter((r) => r.e === "us3");
  check("R1: a held wall on us3: us3 gets no other read while it rests, and the other exits read its jobs", r1.out !== "HUNG" && have && us3.length === 1 && us3[0].q === "c" && r1.reads.filter((r) => ["f", "g"].includes(r.q) && r.e !== "us3").length === 2, JSON.stringify({ out: r1.out === "HUNG" ? "HUNG" : "ok", have, reads: r1.reads.map((r) => r.e + ":" + r.q).join(",") }));
  // R2
  const q = have ? pace.makeExitRest({ now: () => 0 }) : null;
  const seq = q ? [q.hold("us3"), q.hold("us3"), q.hold("us3"), q.hold("us3"), q.hold("us3")] : [];
  q?.clean("us3");
  const after = q ? q.hold("us3") : null;
  check("R2: the rest grows 2, 4, 8 and stops at 15; a clean read resets it to 2", seq.join(",") === "2,4,8,15,15" && after === 2, JSON.stringify({ seq, after }));
  // R3
  const files = fs.readdirSync(paceDir);
  const again = have ? pace.makeExitRest().hold("us3") : null;
  const r3 = await stage([job("a", "us"), job("b", "us3")], (j) => j.egress === "us3");
  const r3b = await stage([job("c", "us3")], () => false);
  check("R3: nothing is written (no file in the pace folder), and a second run starts every exit at zero (first hold 2 min, its read goes to us3)", files.length === 0 && fs.readdirSync(paceDir).length === 0 && again === 2 && r3b.reads.length === 1 && r3b.reads[0].e === "us3" && r3b.reads[0].at === 0, JSON.stringify({ files, now: fs.readdirSync(paceDir), again, r3b: r3b.reads }));
  // R4
  const r4 = await stage([job("a", "us"), job("b", "us2"), job("c", "us"), job("d", "us2")], (j) => ["a", "b"].includes(j.s.query));
  const later = r4.reads.filter((r) => ["c", "d"].includes(r.q));
  check("R4: all exits resting: the run waits for the first wake (2 min) and goes on; no stop, no 24 h mark", r4.out !== "HUNG" && typeof r4.out === "object" && later.length === 2 && later.every((r) => r.at >= 120000 && r.at < 3600000) && r4.lines.filter((l) => /^job /.test(l)).length === 4, JSON.stringify({ out: r4.out === "HUNG" ? "HUNG" : typeof r4.out, later, t: r4.c.t }));
  // R5
  const held = r1.lines.find((l) => /^job serp "c" /.test(l)) || "";
  check("R5: the held job's outcome line says BLOCKED: WALL_HELD us3 rest=2m", /outcome=wall .*BLOCKED: WALL_HELD us3 rest=2m$/.test(held), held);
  // R6 (HEAD 23:11): an exit rests after ANY wall it could not clear, an image grid included (a grid is the strongest sign an exit is watched)
  const GRID = { result: "BLOCK", status: 200, wall: "image-challenge", wallText: "x" };
  const r6 = await stage([job("a", "us"), job("b", "us3"), job("c", "us"), job("d", "us3")], (j, n) => (j.egress === "us3" && n === 1 ? GRID : false));
  const r6us3 = r6.reads.filter((r) => r.e === "us3");
  const r6line = r6.lines.find((l) => /^job serp "b" /.test(l)) || "";
  check("R6: an image-grid wall (status 200, BLOCK) rests its exit too: us3 gets no second read and the line says WALL_HELD us3 rest=2m", r6.out !== "HUNG" && r6us3.length === 1 && / wall=image-challenge .*BLOCKED: WALL_HELD us3 rest=2m$/.test(r6line), JSON.stringify({ reads: r6.reads.map((r) => r.e + ":" + r.q).join(","), r6line }));
  // R8 (WALL-GRID-DETECT): an image grid on a 429 page (wall image-challenge) rests its exit 2 min, and 4 min on its second grid
  const GRID429 = { result: "BLOCK", status: 429, wall: "image-challenge", wallText: "x" };
  const r8 = await stage([job("a", "us3"), job("b", "us3"), job("c", "us3")], (j, n) => (n <= 2 ? GRID429 : false));
  const r8l = r8.lines.filter((l) => /^job /.test(l) && /WALL_HELD/.test(l)).map((l) => (/wall=image-grid|wall=image-challenge/.test(l) ? "grid " : "x ") + (l.match(/rest=\d+m/) || [""])[0]);
  check("R8: a grid on a 429 page rests its exit: rest=2m, then rest=4m on its second grid", r8.out !== "HUNG" && r8l.length === 2 && /rest=2m/.test(r8l[0]) && /rest=4m/.test(r8l[1]), JSON.stringify({ r8l, lines: r8.lines.filter((l) => /^job /.test(l)) }));
  // R7: the rule text says what the code does (CLAUDE.md rule 4 and its copy in docs/product/11-rules.md rule 28): any wall, never only a 429/403/503
  const repo = path.resolve(here, "..", "..", "..");
  const flat = (f) => fs.readFileSync(path.join(repo, f), "utf8").replace(/\s+/g, " ");
  const texts = ["CLAUDE.md", "docs/product/11-rules.md"].map((f) => [f, flat(f)]);
  const bad = texts.filter(([, t]) => !t.includes("An exit rests after any wall it could not clear") || t.includes("A 429/403/503 that the refresh and restart did not clear rests")).map(([f]) => f);
  check("R7: CLAUDE.md rule 4 and 11-rules.md rule 28 say an exit rests after any wall it could not clear", bad.length === 0, "text differs from code in: " + bad.join(", "));
  return results;
}

const LP = "lib-pace.mjs";
const MUTANTS = [
  { name: "the rest is skipped (an exit never rests)", patches: [{ file: LP, from: "resting(e) { return now() < get(e).until; },", to: "resting(e) { return false; }," }], expect: [/^R1:/, /^R4:/] },
  { name: "the rest is not capped at 15", patches: [{ file: LP, from: "Math.min(REST_CAP_MIN, 2 * 2 ** (s.holds - 1))", to: "2 * 2 ** (s.holds - 1)" }], expect: [/^R2:/] },
  { name: "the rest is written to disk", patches: [{ file: LP, from: "s.until = now() + m * 60000;", to: "s.until = now() + m * 60000; fs.mkdirSync(paceDir(), { recursive: true }); fs.writeFileSync(path.join(paceDir(), \"rest-\" + e + \".json\"), String(s.until));" }], expect: [/^R3:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-exit-rest.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "EXIT REST", scenarios, MUTANTS, scriptsDir, argv: A }));
}
