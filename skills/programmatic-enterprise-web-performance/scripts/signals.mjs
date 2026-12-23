// signals.mjs (AUDIT-7AM): one file that says for every axis of a run: gathered, walled or missing, with the rows really held, their own newest date, the
// source, the reason and the pipeline step that would gather it. Reads only; asks no site. Writes <pewp>/signals.json.
//   node signals.mjs <url> [--cwd DIR]
// omnikom seo run calls writeSignals at the end of every run, also of a failed one (tools/omnikom-cli/lib/seo-run.mjs); it never fails a run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";

const USAGE = "usage: node signals.mjs <url> [--cwd DIR]  (writes <pewp>/signals.json)";
const WALL = /wall|robot|captcha|sorry|unusual traffic|\bsign.?in\b|\blog.?in\b|challenge|forbidden|too many requests|blocked by|\b(403|429|503)\b/i;

// axis, step (an id of pipeline.json, or null), the other steps whose record speaks for it, who walls it, and where its rows are: the first place that holds rows counts
const AXES = [
  ["site", "snapshot", [], "the site", ["SNAPSHOT"]],
  ["speed", "psi", ["crux"], "Google", ["psi/", "crux/"]],
  ["search console", "search-console", [], "Google", ["research/gsc.json"]],
  ["demand", "demand-bing", [], "Bing", ["research/bing.json"]],
  ["suggestions", "collect-demand", ["capture-collect", "autocomplete-import"], "the search engine", ["captures/autocomplete/", "research/autocomplete.json"]],
  ["trends", "collect-trends", ["capture-collect", "trends-import"], "Google", ["captures/trends/", "research/trends.json"]],
  ["results", "web-read", ["capture-collect", "collect-serp"], "Google", ["captures/serp/"]],   // step "web-read" is named only once pipeline.json has it (writeSignals)
  ["map results", "collect-maps", ["capture-maps", "local-rank-import"], "Google", ["captures/local/grid/", "research/local-rank.json"]],
  ["reviews and listing", "collect-reviews", ["capture-collect", "collect-maps", "capture-maps", "reputation-import"], "the review site", ["captures/local/profile.json", "captures/reputation/"]],
  ["directories", "capture-directories", [], "the directory", ["captures/local/citations.json"]],
  ["links", "authority", ["authority-anchors"], "Common Crawl", ["authority.json", "authority/anchors.json"]],
  ["ai answers", "ai-ask", ["ai-count", "ai-import"], "the assistant", ["captures/ai/", "research/ai-answers.json"]],
  ["forums", "forums", [], "the forum", ["research/forums.json"]],
  ["social", "collect-social", ["capture-collect", "social-import"], "the social platform", ["captures/social/", "research/social.json"]],
  ["ads", "collect-ads", ["capture-collect", "ads-import"], "the ad library", ["captures/ads/", "research/ads.json"]],
  ["town facts", null, [], "the source", ["plan/programmatic-data.json"]],
  ["competitors' pages", "competitors", [], "the competitor's site", ["research/competitors.json"]],
];
const NO_STEP = { "town facts": "no step of pipeline.json gathers town facts: town-facts.mjs --import or town-facts-census.mjs" };

const read = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const arr = Array.isArray;
const LISTS = ["rows", "questions", "keywords", "suggestions", "organic", "pack", "regions", "results", "sites", "queries", "citations"];
const isBlocked = (r) => !!r && typeof r === "object" && (!!r.blocked && r.blocked !== true ? true : r.blocked === true || r.walled || /^blocked$/i.test(r.status || r.state || ""));
const why = (r) => String((typeof r.blocked === "string" && r.blocked) || r.walled?.reason || r.reason || r.note || "blocked").replace(/\s+/g, " ").slice(0, 200);
const who = (r, dflt) => r.engine || r.site || r.platform || r.library || r.source || dflt;
const DATES = ["capturedAt", "fetchedAt", "finishedAt", "triedAt", "date"];
const isDate = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const newest = (a, b) => (!a ? b : !b ? a : Date.parse(b) > Date.parse(a) ? b : a);
// a row's own date: on the row, else the newest read date of the figures it holds (volume, broad, score, comments ...: each carries its fetchedAt)
const dateOf = (o) => {
  if (!o || typeof o !== "object") return null;
  const own = DATES.map((k) => o[k]).find(isDate);
  return own || Object.values(o).map((v) => (v && typeof v === "object" && !Array.isArray(v) ? [v.capturedAt, v.fetchedAt].find(isDate) : null)).filter(Boolean).reduce(newest, null);
};

// one record of a file: the rows it holds, their newest own date, and the walls / empty reasons it states
function take(rec, dflt, out, fileDate) {
  if (!rec || typeof rec !== "object") return;
  if (isBlocked(rec)) { out.blocks.push({ who: who(rec, dflt), why: why(rec), status: rec.status || rec.state }); return; }
  const own = dateOf(rec) || fileDate;
  if (arr(rec)) { for (const r of rec) one(r, dflt, out, own); return; }
  const key = LISTS.find((k) => rec[k] && typeof rec[k] === "object");
  if (key) {
    const list = arr(rec[key]) ? rec[key] : Object.values(rec[key]);
    for (const r of list) one(r, dflt, out, own);
    return;
  }
  one(rec, dflt, out, own);
}
function one(r, dflt, out, fallback) {
  if (isBlocked(r)) { out.blocks.push({ who: who(r, dflt), why: why(r), status: r.status }); return; }
  if (r?.listed === false) { if (r.read === true) out.unlisted++; else out.unproven++; return; }   // never a row held: not listed, or (with no proof of a read) not readable
  out.count++; out.date = newest(out.date, dateOf(r) || fallback);
}

// the shapes that are not "a list, or one reading"
function readFileInto(rel, j, dflt, out) {
  const own = dateOf(j) || j?.range?.end || j?.builtAt || j?.generatedAt || null;
  if (rel === "plan/programmatic-data.json") { for (const rec of Object.values(j.records || {})) for (const f of rec.facts || []) one(f, dflt, out, own); return; }
  if (rel === "research/competitors.json") {
    for (const s of j.sites || []) {
      if (s.error) out.blocks.push({ who: s.domain, why: String(s.error).slice(0, 200), status: /BLOCKED/.test(s.error) ? "BLOCKED" : undefined });
      else if (s.facts) one(s, s.domain, out, own);
    }
    return;
  }
  if (rel === "authority.json") {
    for (const r of j.results || []) { if (r.inGraph) one(r, dflt, out, own); else out.outside++; }
    return;
  }
  if (rel === "authority/anchors.json") {   // the rows are the links found on the referring pages of a domain that is in the graph
    for (const t of Object.values(j.targets || {})) {
      if (!t.inGraph) out.outside++;
      else if (t.linksFound > 0) { out.count += t.linksFound; out.date = newest(out.date, dateOf(t) || own); }
    }
    return;
  }
  if (rel.startsWith("psi/") && arr(j.pages)) {
    for (const p of j.pages) one(p, dflt, out, own);
    for (const f of j.failures || []) out.blocks.push({ who: dflt, why: String(f.error || "not measured").slice(0, 200) });
    return;
  }
  if (rel === "captures/local/profile.json" && ((j.state && j.state !== "read" && j.state !== "blocked") || (!j.name && !isBlocked(j)))) {
    out.notes.push("the profile is not held: " + String(j.reason || j.state || "no name read").slice(0, 200));
    return;
  }
  if (rel.startsWith("psi/") && !j.rows && !j.results && !dateOf(j) && !j.generatedAt) return;
  if (rel.startsWith("crux/")) { for (const r of j.rows || []) if (r.status === "data") one(r, dflt, out, own); return; }
  take(j, dflt, out, own);
}

function snapshot(runDir, out) {
  const latest = path.join(runDir, "snapshots", "latest.json");
  if (!fs.existsSync(latest)) return;
  let f = latest;
  try {
    const l = read(latest);
    f = path.join(path.resolve(runDir, "snapshots", l.dir || "."), "_site.json");
    if (!fs.existsSync(f) && l.dir) f = path.join(runDir, "snapshots", path.win32.basename(l.dir), "_site.json");   // latest.json holds the whole path from before the folder moved
    const s = read(f);
    if (s.walled) out.blocks.push({ who: "the site", why: "walled: " + (s.walled.status || s.walled.reason || "wall page") });
    for (const p of s.pages || []) if (p.status === undefined || (p.status >= 200 && p.status < 300)) one({ ...p, status: undefined }, "the site", out, s.finishedAt || l.finishedAt || null);
  } catch { out.unreadable.push(path.basename(f)); }
}

function gather(pewp, runDir, rel, dflt, out) {
  if (rel === "SNAPSHOT") return snapshot(runDir, out);
  const abs = path.join(pewp, ...rel.split("/").filter(Boolean));
  if (!fs.existsSync(abs)) return;
  const files = rel.endsWith("/") ? fs.readdirSync(abs).filter((f) => /\.json$/i.test(f) && (rel !== "captures/local/grid/" || f.includes("__"))).map((f) => [rel + f, path.join(abs, f)]) : [[rel, abs]];
  for (const [name, f] of files) {
    let j; try { j = read(f); } catch { out.unreadable.push(path.basename(f)); continue; }
    out.files.push(name);
    try { readFileInto(name, j, dflt, out); } catch { out.unreadable.push(path.basename(f)); }
  }
}

function axis([name, step, also, dflt, places], pewp, runDir, records) {
  const empty = () => ({ count: 0, date: null, blocks: [], unreadable: [], files: [], notes: [], unlisted: 0, unproven: 0, outside: 0 });
  const all = empty();
  let source = null;
  for (const rel of places) {
    const out = empty();
    gather(pewp, runDir, rel, dflt, out);
    all.blocks.push(...out.blocks); all.unreadable.push(...out.unreadable); all.files.push(...out.files); all.notes.push(...out.notes);
    for (const k of ["unlisted", "unproven", "outside"]) all[k] += out[k];
    if (!out.files.length && !out.count) continue;
    const shown = rel === "SNAPSHOT" ? "snapshots/latest.json" : rel;
    // the listing and the review captures are two parts of one axis; every other second place holds the same rows as the first
    const adds = name === "reviews and listing" || name === "speed" || name === "links";
    if (out.count && (adds || !all.count)) { all.count += out.count; all.date = newest(all.date, out.date); source = source && adds ? source + ", " + shown : shown; }
    else source = source || shown;
  }
  const of = [step, ...also].map((id) => records.get(id)).filter(Boolean);
  const bad = of.find((r) => /^(BLOCKED|FAILED|WAITING|SKIPPED)$/.test(r.state));
  const own = records.get(step);
  const line = (r) => String(r.reason || r.line || r.state).replace(/\s+/g, " ").slice(0, 200);
  const wall = all.blocks.find((b) => WALL.test(b.why) || b.status === "BLOCKED");
  const wallRec = of.find((r) => r.state === "BLOCKED" && WALL.test(line(r)));
  const said = (b) => "walled by " + b.who + ": " + b.why;
  const row = { axis: name, state: "missing", count: all.count, date: all.date, source, reason: null, step };
  const heldBack = [...all.notes, all.unproven && all.unproven + " not readable (no proof the page was read)", all.unlisted && all.unlisted + " read and not listed", all.outside && all.outside + " not in the link graph"].filter(Boolean);
  if (all.count) {
    row.state = "gathered";
    const missed = wall ? "partly " + said(wall) + " (" + all.blocks.length + " not read)" : all.blocks.length && all.blocks.length + " not read: " + all.blocks[0].who + ": " + all.blocks[0].why;
    row.reason = [missed, ...heldBack, all.unreadable.length && "unreadable: " + all.unreadable.join(", ")].filter(Boolean).join("; ") || null;
    return row;
  }
  if (wall) return { ...row, state: "walled", reason: [said(wall), ...heldBack].join("; ") };
  if (wallRec) return { ...row, state: "walled", reason: said({ who: dflt, why: line(wallRec) }) };
  row.reason = all.unreadable.length ? "unreadable file: " + all.unreadable.join(", ")
    : bad && (!own || own.state !== "RUN") ? bad.state + " (" + bad.id + "): " + line(bad)
    : all.blocks.length ? "nothing read: " + all.blocks[0].who + ": " + all.blocks[0].why
    : heldBack.length ? heldBack.join("; ")
    : of.length || all.files.length ? "ran and holds nothing"
    : "not run" + (NO_STEP[name] ? "; " + NO_STEP[name] : "");
  return row;
}

const pipelineSteps = () => { try { return new Set(read(fileURLToPath(new URL("../pipeline.json", import.meta.url))).steps.map((x) => x.id)); } catch { return new Set(); } };

export function writeSignals(pewp, { now = new Date(), steps = pipelineSteps() } = {}) {
  let run = null; try { run = read(path.join(pewp, "seo-run.json")); } catch { /* no run log: every step is "not run" */ }
  const records = new Map((run?.steps || []).map((e) => [e.id, e]));
  const axes = AXES.map((a) => {
    if (a[1] === "web-read" && !steps.has(a[1])) a = [a[0], null, ...a.slice(2)];
    try { return axis(a, pewp, path.dirname(pewp), records); }
    catch (e) { return { axis: a[0], state: "missing", count: 0, date: null, source: null, reason: "could not be read: " + String(e.message).slice(0, 150), step: a[1] }; }
  });
  const doc = { run: run?.runStartedAt || null, at: now.toISOString(), axes };
  fs.mkdirSync(pewp, { recursive: true });
  const file = path.join(pewp, "signals.json");
  fs.writeFileSync(file + ".tmp", JSON.stringify(doc, null, 1) + "\n");
  fs.renameSync(file + ".tmp", file);
  return { file, doc };
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.includes("--help")) console.log(USAGE);
  else if (!a[0] || a[0].startsWith("--")) { console.error(USAGE); process.exitCode = 2; }
  else {
    let loc = null;
    try { loc = locate(a[0], { cwd: a.includes("--cwd") ? a[a.indexOf("--cwd") + 1] : undefined }); } catch (e) { console.error(e.message); process.exitCode = e?.name === "HomeError" ? 3 : 2; }
    if (loc) {
      const { file, doc } = writeSignals(loc.pewp);
      const n = (s) => doc.axes.filter((x) => x.state === s).length;
      console.log("signals: " + n("gathered") + " gathered, " + n("walled") + " walled, " + n("missing") + " missing -> " + file.replace(/\\/g, "/"));
    }
  }
}
