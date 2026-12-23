// Usage: node test-signals.mjs
// Proof of signals.mjs (AUDIT-7AM): one file, every axis gathered | walled | missing with count, date, source, reason and the step that would gather it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
if (process.argv.includes("--help")) { console.log("usage: node test-signals.mjs"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
let bad = 0, n = 0;
const check = (name, ok, got = "") => { n++; if (!ok) { bad++; console.log("FAIL " + name + "  " + String(got).slice(0, 300)); } };
const W = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "signals-"));
const runDir = path.join(tmp, "site-checks", "example.test"), pewp = path.join(runDir, ".pewp"), P = (r) => path.join(pewp, ...r.split("/"));
const cli = () => spawnSync(process.execPath, [path.join(here, "signals.mjs"), "https://example.test/", "--cwd", tmp], { encoding: "utf8", timeout: 60000 });
const OLD = "2026-01-05T10:00:00.000Z", OLDER = "2025-11-01T10:00:00.000Z";

W(P("seo-run.json"), { version: 1, runStartedAt: "2026-12-23T00:00:00.000Z", steps: [
  { id: "forums", state: "RUN" }, { id: "collect-serp", state: "RUN" }, { id: "collect-demand", state: "RUN" },
  { id: "search-console", state: "BLOCKED", reason: "BLOCKED: GSC_TOKEN_FILE not set" },
  { id: "collect-social", state: "FAILED", reason: "exit 1" },
] });
W(P("research/forums.json"), { step: "forums", status: "ok", generatedAt: "2026-12-23T00:05:00.000Z", questions: [] });   // RUN, empty file
W(P("captures/serp/a.google.json"), { query: "a", engine: "google", capturedAt: OLDER, organic: [], blocked: "results page not read: robot check" });
W(P("captures/autocomplete/a.google.json"), { seed: "a", engine: "google", capturedAt: OLDER, suggestions: ["x", "y"] });
W(P("captures/autocomplete/b.google.json"), { seed: "b", engine: "google", capturedAt: OLD, suggestions: ["z"] });
W(P("captures/trends/a.json"), "{ not json");
W(P("captures/local/citations.json"), [{ source: "Yelp", status: "listed", capturedAt: OLD }, { source: "BBB", status: "BLOCKED", capturedAt: OLD }]);
W(path.join(runDir, "snapshots", "latest.json"), { dir: path.join(runDir, "snapshots", "2026-01-05"), finishedAt: OLD });
W(path.join(runDir, "snapshots", "2026-01-05", "_site.json"), { finishedAt: OLD, pages: [{ url: "https://example.test/", status: 200 }, { url: "https://example.test/b", status: 200 }, { url: "https://example.test/c", status: 404 }] });
W(P("plan/programmatic-data.json"), { records: { "/a": { facts: [{ id: "pop", value: 1, date: "2026-01-02" }] } } });

const r = cli();
check("exit 0", r.status === 0, r.status + " " + r.stdout + r.stderr);
let j = null; try { j = JSON.parse(fs.readFileSync(P("signals.json"), "utf8")); } catch {}
check("signals.json at the top of .pewp", !!j);
const AXES = ["site", "speed", "search console", "demand", "suggestions", "trends", "results", "map results", "reviews and listing", "directories", "links", "ai answers", "forums", "social", "ads", "town facts", "competitors' pages"];
const A = Object.fromEntries((j?.axes || []).map((a) => [a.axis, a]));
check("the seventeen axes, in order", JSON.stringify((j?.axes || []).map((a) => a.axis)) === JSON.stringify(AXES), Object.keys(A));
check("run is the run's start", j?.run === "2026-12-23T00:00:00.000Z" && !!Date.parse(j?.at), j?.run);
for (const a of j?.axes || []) check("shape " + a.axis, ["gathered", "walled", "missing"].includes(a.state) && Number.isInteger(a.count) && ["date", "source", "reason", "step"].every((k) => k in a) && (a.state === "gathered" ? a.count > 0 : a.count === 0 && !!a.reason), JSON.stringify(a));
const ids = new Set(JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")).steps.map((s) => s.id));
check("every named step is an id of pipeline.json", !!j && j.axes.every((a) => a.step === null || ids.has(a.step)), j?.axes.filter((a) => a.step && !ids.has(a.step)).map((a) => a.step));
check("an axis with no step says so", A["town facts"]?.step === null);
check("a step RUN with an empty file is missing", A.forums?.state === "missing" && A.forums.count === 0 && /holds nothing/.test(A.forums.reason), JSON.stringify(A.forums));
check("a wall is walled and names by whom", A.results?.state === "walled" && /google/i.test(A.results.reason), JSON.stringify(A.results));
check("rows counted from the files, date = the newest row's own", A.suggestions?.state === "gathered" && A.suggestions.count === 3 && A.suggestions.date === OLD, JSON.stringify(A.suggestions));
check("an unreadable file is missing with its name", A.trends?.state === "missing" && /a\.json/.test(A.trends.reason), JSON.stringify(A.trends));
check("no record: not run", A.ads?.state === "missing" && /not run/.test(A.ads.reason) && A.ads.step === "collect-ads", JSON.stringify(A.ads));
check("a blocked step gives its reason", A["search console"]?.state === "missing" && /GSC_TOKEN_FILE/.test(A["search console"].reason), JSON.stringify(A["search console"]));
check("a failed step gives its reason", A.social?.state === "missing" && /FAILED/.test(A.social.reason), JSON.stringify(A.social));
check("pages held, old date kept", A.site?.state === "gathered" && A.site.count === 2 && A.site.date === OLD, JSON.stringify(A.site));
check("a directory wall beside a reading: gathered, the wall said", A.directories?.state === "gathered" && A.directories.count === 1 && /BBB/.test(A.directories.reason || ""), JSON.stringify(A.directories));
check("town facts counted", A["town facts"]?.count === 1 && A["town facts"].date === "2026-01-02", JSON.stringify(A["town facts"]));
const h = spawnSync(process.execPath, [path.join(here, "signals.mjs"), "--help"], { encoding: "utf8", timeout: 60000 });
check("--help prints the usage", h.status === 0 && /usage: node signals\.mjs/.test(h.stdout), h.stdout + h.stderr);

// ---- the reviewer's faults (AUDIT-7AM fix 2): one folder per case, writeSignals called directly ----
const { writeSignals } = await import("./signals.mjs");
let w = 0;
const world = (files, records = [], opts = {}, name = "w" + w++) => {
  const dir = path.join(tmp, name), p = path.join(dir, ".pewp");
  W(path.join(p, "seo-run.json"), { runStartedAt: "2026-12-23T00:00:00.000Z", steps: records });
  for (const [rel, o] of Object.entries(files)) W(rel.startsWith("snapshots/") ? path.join(dir, ...rel.split("/")) : path.join(p, ...rel.split("/")), o);
  return Object.fromEntries(writeSignals(p, opts).doc.axes.map((a) => [a.axis, a]));
};
const NEW = "2026-12-23T00:05:00.000Z";
const is = (name, a, f) => check(name, !!a && f(a), JSON.stringify(a));

let x = world({ "research/competitors.json": { generatedAt: NEW, sites: [{ domain: "a.test", fetchedAt: OLD, facts: { words: 1 } }, { domain: "b.test", error: "NOT READ: HTTP 500", facts: null }, { domain: "c.test", error: "BLOCKED: bot protection (HTTP 403)" }] } });
is("competitors: only a site that was read counts, the others are in the reason", x["competitors' pages"], (a) => a.count === 1 && a.date === OLD && /c\.test/.test(a.reason) && /2 not read/.test(a.reason));
x = world({ "research/competitors.json": { sites: [{ domain: "b.test", error: "NOT READ: HTTP 500", facts: { words: 1 } }] } });
is("competitors: a site with an error is not gathered", x["competitors' pages"], (a) => a.state === "missing" && a.count === 0 && /b\.test|HTTP 500/.test(a.reason));
x = world({ "authority.json": { generatedAt: OLD, results: [{ domain: "a.test", inGraph: true }, { domain: "b.test", inGraph: false }] }, "authority/anchors.json": { generatedAt: OLD, targets: { "a.test": { inGraph: true, linksFound: 3 }, "b.test": { inGraph: false } } } });
is("links: only what is in the graph, anchors by the links found", x.links, (a) => a.state === "gathered" && a.count === 4);
x = world({ "authority.json": { generatedAt: OLD, results: [{ domain: "b.test", inGraph: false }] }, "authority/anchors.json": { generatedAt: OLD, targets: { "b.test": { inGraph: false } } } });
is("links: nothing in the graph is not gathered", x.links, (a) => a.state === "missing" && a.count === 0 && /link graph/.test(a.reason));
x = world(Object.fromEntries(["google", "bbb", "trustpilot", "yelp"].map((s) => ["captures/reputation/client-" + s + ".json", { subject: "client", site: s, listed: false, capturedAt: OLD }])));
is("reviews: four rows with listed false are not gathered, and the reason says they were not read", x["reviews and listing"], (a) => a.state === "missing" && a.count === 0 && /4 .*not readable/.test(a.reason));
x = world({ "captures/reputation/client-bbb.json": { listed: false, read: true, capturedAt: OLD }, "captures/reputation/client-yelp.json": { listed: true, rating: 4, reviewCount: 2, capturedAt: OLD } });
is("reviews: a listed one counts, a page read without the business does not", x["reviews and listing"], (a) => a.count === 1 && /1 .*not listed/.test(a.reason));
x = world({ "research/bing.json": { generatedAt: NEW, keywords: [{ query: "a", volume: { value: 1, fetchedAt: OLDER }, broad: { value: 2, fetchedAt: OLD } }] }, "psi/2026-12-23.json": { generatedAt: NEW, pages: [{ url: "u", fetchedAt: OLD }, { url: "v", fetchedAt: OLDER }], failures: [] } });
is("demand: the rows' own nested date, not the file's", x.demand, (a) => a.count === 1 && a.date === OLD);
is("speed: psi rows are pages with their own date", x.speed, (a) => a.count === 2 && a.date === OLD);
x = world({ "snapshots/latest.json": { dir: "Q:\\moved\\away\\snapshots\\2026-01-05", finishedAt: OLD }, "snapshots/2026-01-05/_site.json": { finishedAt: OLD, pages: [{ url: "u", status: 200 }] } });
is("site: a latest.json that names a folder that moved is read from the run's own snapshots", x.site, (a) => a.state === "gathered" && a.count === 1);
x = world({ "captures/local/profile.json": { state: "ambiguous", reason: "two listings share the name" } }, [{ id: "collect-maps", state: "RUN" }]);
is("reviews: an ambiguous profile gives its reason", x["reviews and listing"], (a) => a.state === "missing" && /two listings share the name/.test(a.reason));
x = world({ "captures/local/profile.json": { state: "held" } });
is("reviews: a held profile with no reason gives its state", x["reviews and listing"], (a) => a.state === "missing" && /held/.test(a.reason));
x = world({}, [{ id: "capture-maps", state: "BLOCKED", reason: "robot check" }]);
is("reviews: capture-maps speaks for the axis too", x["reviews and listing"], (a) => a.state === "walled");
x = world({ "research/forums.json": { status: "ok", questions: [] } });
is("an empty file with no run record says ran and holds nothing", x.forums, (a) => /holds nothing/.test(a.reason));
x = world({}, [{ id: "forums", state: "BLOCKED", reason: "blog index not found" }]);
is("'blog index' is no login wall", x.forums, (a) => a.state === "missing");
x = world({}, [], { steps: new Set(["web-read"]) });
is("results names web-read when pipeline.json has it", x.results, (a) => a.step === "web-read");
x = world({}, [], { steps: new Set(["collect-serp"]) });
is("results names no step while web-read is not in pipeline.json", x.results, (a) => a.step === null && !!a.reason);

// a run of nothing at all still gets a file
// nothing is deleted: a second, empty folder (the temp folders are left to the machine)
const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), "signals-empty-"));
const e = spawnSync(process.execPath, [path.join(here, "signals.mjs"), "https://example.test/", "--cwd", tmp2], { encoding: "utf8", timeout: 60000 });
let k = null; try { k = JSON.parse(fs.readFileSync(path.join(tmp2, "site-checks", "example.test", ".pewp", "signals.json"), "utf8")); } catch {}
check("an empty run folder: every axis missing", e.status === 0 && k?.run === null && k?.axes.filter((a) => a.state === "missing").length === 17, e.stdout + e.stderr);
console.log(bad ? "FAILED " + bad + " of " + n : "OK " + n + " checks");
process.exit(bad ? 1 : 0);
