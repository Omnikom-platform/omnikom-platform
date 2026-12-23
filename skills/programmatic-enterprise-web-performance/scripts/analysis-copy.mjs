// Usage: node scripts/analysis-copy.mjs <url or profile:slug> --pewp <the run's .pewp folder> --out <folder> [--words <folder>] [--assets <folder>] [--book <file>]
// The client's report of 5 to 8 pages, printed from the audit writer's answer only (AB-8, parts AU.S-4 and AU.D-47; owner via HEAD 19:19: never from the judge's analysis): <stem>.html and numbers-<date>.tsv, the stem always ending
// -draft (a final copy needs a staff sign: --sign-by "<name>" writes it for the draft read, then --final makes the copy without -draft; client-copy-final.mjs). Reads only: <pewp>/writer.answer.json, writer.json, writer.sheet.json, writer/run.json and profile.json (and phrases.json and business.json for the plan row that names the towns, when present; and
// internal/not-gathered.json when there is one), --words (default client-copy/ of the skill: fixes.json, how-we-work.json, backing.json), --assets (default
// assets/client-copy/) and --book (default docs/product/1-product.md of the repository). Pages: the cover, the summary, one page for each section of the analysis
// packed onto pages by their size in lines (analysis-shape.mjs: a page is about 40 lines; sections that fit share a page; at least 2 analysis pages at least half
// full are needed; a page with little on it is set larger, class roomy), the plan, the last page; the title says only what the sections held (SEO, AI search, local; AB-8b); a business with a site and one with none are built the same way. Every pointer is filled from its row of the sheet, every value and
// every text is escaped for html. Starts no model, no browser, makes no network request. Nothing is written before every gate of client-copy-gates.mjs has passed.
// Exit 0 built; 1 a STOP (one line on stderr, nothing written); 2 a usage fault (one line); 3 held: no writer.json, or one that holds no answer (the writer did not run, was skipped or failed), the last line is "BLOCKED: held: <why> | unblocks: <what>", no html and no sheet written.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";
import { stop, fmt } from "./client-copy-data.mjs";
import { REPORT_CSS } from "./client-copy-design.mjs";
import { gates, visible } from "./client-copy-gates.mjs";
import { writeSign, signProblem, signerProblem, withdrawCopies } from "./client-copy-final.mjs";
import { readerPassed } from "./lib-second-reader.mjs";
import { writeFacts } from "./domain-facts.mjs";
import { draftRefusal } from "./approve.mjs";
import { drawChart, CHART_KINDS } from "./client-copy-charts.mjs";
import { checkAnalysis } from "./analysis-check.mjs";
import { mapPoints, printPlace, WEB_READ } from "./lib-read-area.mjs";
import { planSection, reportTopics } from "./lib-writer-check.mjs";
import { checkShape, pagesOf, fullPages, HALF_LINES, writerTopicsOf, fixesProblem, WRITER_MAX_SECTIONS, WRITER_MAX_PLAN, WRITER_TOPICS, minSectionsFor, minPagesFor } from "./analysis-shape.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(here, "..");
// what each of the three lines of what is in the draft rests on: the keys of backing.json whose product book rows must all read WORKS
const LINE_KEYS = [["pages"], ["firstVisit"], ["forms", "crm", "alert"]];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TOPIC_LABEL = { site: "Your website", demand: "What buyers search for", search: "Found in search", assistants: "Named in AI answers", local: "Seen on the map", rivals: "What rivals do", standing: "Who links to you", reviews: "Reviews" };
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const DASHES = new RegExp("[" + String.fromCharCode(8212, 8211) + "]", "g");
const plain = (s) => String(s).replace(DASHES, "-"); // a value read from the run: a dash becomes "-" (the dash gate stops any other)
const escRe = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
const SEO_TOPICS = ["site", "demand", "search", "rivals", "standing"];
// our own words never reach a client's page: a page that holds one of these (case ignored, white space squeezed) is refused before the gates
const OUR_WORDS = ["first response", "words sent", "sends its words"];

/** The title of the report says only what was read: SEO for a section of one of the five topics, AI search for the assistants, local for the local one. */
export function titleOf(topics) {
  const parts = [];
  if (topics.some((t) => SEO_TOPICS.includes(t))) parts.push("SEO");
  if (topics.includes("assistants")) parts.push("AI search");
  if (topics.includes("local") || topics.includes("reviews")) parts.push("local");
  if (!parts.length) return stop("STOP: no section of the analysis gives the report a title");
  const joined = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
  return joined[0].toUpperCase() + joined.slice(1) + " audit";
}
const ourWords = (html) => {
  const re = new RegExp(OUR_WORDS.map(escRe).join("|"), "i");
  (html.match(/<section\b[\s\S]*?<\/section>/g) || []).forEach((s, i) => { const m = re.exec(visible(s)); if (m) stop(`STOP: gate our words: page ${i + 1} prints "${m[0]}"`); });
};

/** The writer's charts (playbook part 10): each is drawn in the frame its section keeps for it (class fig; with no frame, at the foot of the page) on the page of the section whose topic its kind names, from the checked values and the sheet rows of the writer's answer. One row of the copy's sheet for every label and every value. Returns nothing; changes `all` (the pages, cover first) and adds the rows. */
export function withCharts(all, packed, sections, specs, checked, byAt, add, places = { rows: [] }) {
  (Array.isArray(specs) ? specs : []).forEach((spec, i) => {
    const at = "$.charts[" + i + "]", cs = checked?.charts?.[i];
    if (!isObj(spec) || !isObj(cs) || !Array.isArray(spec.items) || !(spec.kind in CHART_KINDS)) return stop("STOP: the chart " + at + " is not in the form the writer's check makes");
    const si = sections.findIndex((s) => s.topic === CHART_KINDS[spec.kind]), n = packed.findIndex((pg) => pg.sections.includes(si));
    if (si < 0 || n < 0) return stop("STOP: the chart " + at + " has no section of its own to stand in");
    const map = spec.kind === "map" ? mapPoints(places, (/^\{place:([^{}]+)\}$/.exec(String(spec.items[0]?.value)) || [])[1]) : null;
    if (spec.kind === "map" && (!map || spec.items.length !== 1)) return stop("STOP: the chart " + at + " is not a mark of the list of places with map points");
    const mapSrc = (p) => ({ file: p.row.file, where: "research/places.json " + p.row.id, value: printPlace(p.row, places.today), measured: p.row.day });
    const src = (item, key, j) => { const m = /^\{\{([^{}]*)\}\}$/.exec(String(item?.[key])); const r = m && byAt.get(at + ".items[" + j + "]." + key + "\u0001" + m[1]); return r ? { file: r.file, where: r.where, value: String(r.value), measured: r.measured } : null; };
    const show = (v) => { const s = String(v); return plain(String(Number(s)) === s ? fmt(Number(s)) : s); };
    const items = map ? map.points.map((p) => ({ label: p.label, value: p.place, labelSrc: mapSrc(p), valueSrc: mapSrc(p) })) : spec.items.map((it, j) => { const c = cs.items?.[j] || {}; return { label: plain(String(c.label)), value: show(c.value), labelSrc: src(it, "label", j), valueSrc: src(it, "value", j), ...(spec.kind === "ai" ? { other: show(c.other), otherSrc: src(it, "other", j) } : {}), ...(it.you === true ? { you: true } : {}) }; });
    const p = all[2 + n], slot = new RegExp('<div class="fig( big)?( side)?" data-fig="' + spec.kind + '"></div>').exec(p);
    const d = drawChart({ kind: spec.kind, title: plain(String(cs.title)), items, ...(map ? { notes: map.notes } : {}) }, { page: 3 + n, big: Boolean(slot && slot[1]), ...(slot && slot[2] ? { chars: 46 } : {}) });
    if (!d) return;
    for (const row of d.rows) add(row);
    const fig = '<div class="fig" style="--h:' + d.min + 'pt">' + d.html + "</div>";
    if (slot) { all[2 + n] = p.slice(0, slot.index) + fig + p.slice(slot.index + slot[0].length); return; }
    const k = p.lastIndexOf('</div><div class="rf">');
    if (k < 0) return stop("STOP: the page of the chart " + at + " has no foot to put it before");
    all[2 + n] = p.slice(0, k) + fig + p.slice(k);
  });
}

/** The old data layer's rule for a line of what is in the draft: { key: true } when every product book row the key names reads WORKS. */
export function draftRowsWork(backing, book) {
  const out = {};
  for (const [k, ids] of Object.entries(backing)) {
    out[k] = ids.every((id) => {
      const m = String(book).match(new RegExp("^\\| " + escRe(String(id)) + " [^|]*\\| ([A-Z]+) \\|", "m"));
      const state = m ? m[1] : undefined;
      return state === "WORKS";
    });
  }
  return out;
}

const readJson = (dir, file, what) => {
  const p = path.join(dir, file);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) stop("STOP: " + file + " is missing" + (what ? " (" + what + ")" : ""));
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return stop("STOP: " + file + " is not JSON"); }
};
/** The copy is held (exit 3): the one BLOCKED line the runner reads. */
/** Why the copy is held: no writer.json, or one that holds no answer (with the writer's outcome from writer/run.json). */
const heldWhy = (pewp) => {
  if (!fs.existsSync(path.join(pewp, "writer.json"))) return "the audit writer has not run for this run (no writer.json); the client copy is printed only from its answer, never from the judge's analysis";
  let oc = "none"; try { oc = String(JSON.parse(fs.readFileSync(path.join(pewp, "writer", "run.json"), "utf8").replace(/^\uFEFF/, "")).outcome); } catch { /* none */ }
  return "the audit writer wrote no client copy in this run (writer/run.json outcome: " + oc + "); the client copy is printed only from its answer, never from the judge's analysis";
};
const held = (why) => { const e = new Error("BLOCKED: held: " + why + " | unblocks: press Resume on the Run page until the audit writer ends WRITER OK"); e.isHeld = true; throw e; };
/** A pointer {{file#path}} or a place mark {place:id} (its sheet row holds the pointer "place:id"). */
const MARK = /\{\{([^{}]*)\}\}|(?<!\{)\{(place:[^{}]*)\}(?!\})/g;
/** Every pointer of the analysis with the path it stands in, as analysis-check.mjs names the path. */
const pointersOf = (v, at, out = []) => {
  if (typeof v === "string") for (const m of v.matchAll(MARK)) out.push([at, m[1] ?? m[2]]);
  else if (Array.isArray(v)) v.forEach((x, i) => pointersOf(x, at + "[" + i + "]", out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) pointersOf(x, at + (/^[A-Za-z_]\w*$/.test(k) ? "." + k : "[" + JSON.stringify(k) + "]"), out);
  return out;
};
const joinAnd = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1] : xs[0]);

/** A plan row that names the pages to build: fills {audiences} ("a buyer page and a seller page") and {towns} from the run's own phrases.json (lines of kind "query", the brand and recruit audiences left out) and business.json audiences (the label word that starts with the phrase's audience, in the singular). No file, no town or no label for an audience: null, and the row keeps its fixed text. */
export function phrasedFix(template, pewp) {
  const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(pewp, f), "utf8")); } catch { return null; } };
  const lines = rd("phrases.json")?.lines, labels = rd("business.json")?.audiences;
  if (!Array.isArray(lines) || !Array.isArray(labels)) return null;
  const keys = [], towns = [];
  for (const l of lines) {
    if (!isObj(l) || l.kind !== "query" || !isText(l.audience) || /^(brand|recruit)$/i.test(l.audience.trim())) continue;
    const k = l.audience.trim().toLowerCase();
    if (!keys.includes(k)) keys.push(k);
    if (isText(l.place) && !towns.includes(l.place.trim())) towns.push(l.place.trim());
  }
  if (!keys.length || !towns.length) return null;
  const words = keys.map((k) => { for (const lb of labels) { const m = typeof lb === "string" ? lb.toLowerCase().match(new RegExp("\\b" + escRe(k) + "[a-z]*", "")) : null; if (m) return m[0].replace(/s$/, ""); } return ""; });
  if (words.some((w) => !w)) return null;
  return plain(template.replace("{audiences}", joinAnd(words.map((w) => "a " + w + " page"))).replace("{towns}", joinAnd(towns)));
}

// ---- the composition (PDF-DESIGN): how high a part stands on paper, in points, so that a page is packed with its drawings and never runs off the sheet. A letter is about half its size wide.
const WIDTH = 511, ROOM = 650, MAX_ANALYSIS_PAGES = 4;   // the text width; what a page holds under its label; cover, summary, plan and last page leave four of the eight
const linesAt = (t, width, size, k = 0.5) => Math.max(1, Math.ceil((String(t ?? "").length * size * k) / width));
/** The parts a section has: its points, its table, its chart, and the form it takes on the page. */
const partsOf = (s, spec, alone) => {
  const cols = s.table ? s.table.columns.length : 0, big = alone && Boolean(spec) && spec.kind !== "ai" && spec.kind !== "map" && spec.items.length <= 5;
  const form = spec && s.table ? "both" : spec ? "chart" : s.table ? (cols > 3 ? "wide" : "table") : "numbers";
  return { form, big };
};
const chartHigh = (spec, big) => (spec.kind === "ai" ? 24 + spec.items.length * 57 : spec.kind === "map" ? 257 : 24 + spec.items.length * (big ? 53 : 38));
/** Few and short points are set one size larger. */
const isLead = (s) => s.points.length <= 3 && s.points.join("").length <= 240;
const HUGE_ROWS = 4;   // up to four figures stand at the size of the cover's
/** The least height of a section, in points; dense: as the page is set when it is fuller than a sheet (the class dense: less air, no smaller text). */
export function heightOf(s, spec, alone, dense = false) {
  const { form, big } = partsOf(s, spec, alone), [size, lead, gap] = isLead(s) && !dense ? [14, 19.6, 23] : [10.25, 14.9, dense ? 14 : 15];
  const one = (p, w) => linesAt(p, w, size) * lead + gap, pts = (w) => s.points.reduce((n, p) => n + one(p, w), 0);
  const half = (w) => { const h = s.points.map((p) => one(p, w)); let n = 0; for (let i = 0; i < h.length; i += 2) n += Math.max(h[i], h[i + 1] || 0); return n; };
  const cols = s.table ? s.table.columns.length : 1, bars = s.table && s.table.rows.every((r) => r.slice(1).some((c) => /^[\d,.]+%?$/.test(String(c)))), pad = dense ? 8.5 : 13;
  const row = (w) => (s.table ? 20 + s.table.rows.reduce((n, r) => n + Math.max(bars ? (dense ? 21 : 24) : 15, linesAt(r[0], (w / cols) * 0.95, 10.25) * 14.9) + pad, 0) : 0);
  const counted = (p, w) => (dense ? 9 : 22) + (/\d/.test(p) ? 33 + (/\d of \d/.test(p) ? 13 : 0) : 0) + linesAt(p, w, 10.25) * 14.9;   // a point with its figure over it
  const fig = spec ? chartHigh(spec, big) * (dense ? 0.86 : 1) : 0, air = dense ? 9 : 14;
  const head = linesAt(s.title, 471, 24, 0.55) * 28.5 + (s.lede ? 7 + linesAt(s.lede, WIDTH, alone ? 14 : 10.25) * (alone ? 19.6 : 14.9) : 0) + air;
  if (form === "chart") return head + (alone ? fig + air + half(245) : Math.max(fig, pts(200)));
  if (form === "table") return head + Math.max(row(285), s.points.reduce((n, p) => n + counted(p, 200), 0));
  if (form === "wide") return head + row(WIDTH) + air + half(245);
  if (form === "both") return head + air + (alone ? fig + (cols > 3 ? row(WIDTH) + air + half(245) : Math.max(row(285), pts(200))) : Math.max(fig, pts(200)) + row(WIDTH));
  if (alone) return head + s.points.reduce((n, p) => n + Math.max(s.points.length <= HUGE_ROWS ? 110 : 40, linesAt(p, 285, 14) * 19.6 + 24), 0);
  const across = s.points.length === 1 ? 1 : s.points.length === 2 || s.points.length === 4 ? 2 : 3;
  let n = head; for (let i = 0; i < s.points.length; i += across) n += Math.max(...s.points.slice(i, i + across).map((p) => counted(p, WIDTH / across - 14)));
  return n;
}
/** The sections on their pages: the pack rule of analysis-shape.mjs as long as the pages hold their drawings too; when one would run off the sheet, the sections are set on as few more pages as hold them (at most four), evenly, in their order. */
export function layOut(asked, specs, sections = asked) {
  const packed = pagesOf(asked), specOf = (s) => (Array.isArray(specs) ? specs : []).find((c) => isObj(c) && Array.isArray(c.items) && CHART_KINDS[c.kind] === s.topic);
  const high = (ids, dense) => ids.reduce((n, i) => n + heightOf(sections[i], specOf(sections[i]), ids.length === 1, dense), 0) + (dense ? 22 : 34) * (ids.length - 1);
  const over = (pages, dense = false) => Math.max(...pages.map((ids) => high(ids, dense)));
  let best = packed.map((p) => p.sections);
  if (over(best, true) > ROOM && best.length < MAX_ANALYSIS_PAGES) {
    for (let k = best.length; k <= Math.min(MAX_ANALYSIS_PAGES, sections.length); k++) {
      let at = null;   // the split into k runs whose highest page is the lowest
      (function split(from, left, acc) {
        if (left === 1) { const pages = [...acc, Array.from({ length: sections.length - from }, (_, j) => from + j)], o = over(pages); if (!at || o < at.o) at = { o, pages }; return; }
        for (let to = from + 1; to <= sections.length - left + 1; to++) split(to, left - 1, [...acc, Array.from({ length: to - from }, (_, j) => from + j)]);
      })(0, k, []);
      best = at.pages;
      if (at.o <= ROOM) break;
    }
  }
  return best.map((ids) => ({ sections: ids, lines: (packed.find((p) => p.sections.join() === ids.join()) || { lines: pagesOf(ids.map((i) => asked[i])).reduce((n, p) => n + p.lines, 0) }).lines, high: high(ids), least: high(ids, true) }));
}

/** Reads everything, builds the pages and runs the gates; returns { html, tsv, name, date, pages }. Writes nothing. */
export function build({ pewp, name, wordsDir, assetsDir, bookAbs }) {
  // ---- the words that are data, the assets
  const std = readJson(wordsDir, "how-we-work.json");
  for (const k of ["goAhead", "promise"]) if (!isText(std[k])) stop("STOP: how-we-work.json has no " + k);
  if (!Array.isArray(std.draftContainsPlain) || std.draftContainsPlain.length !== 3 || !std.draftContainsPlain.every(isText)) stop("STOP: how-we-work.json has no draftContainsPlain as a list of 3 texts");
  if (!Array.isArray(std.nextSteps) || std.nextSteps.length !== 4 || !std.nextSteps.every((s) => Array.isArray(s) && s.length === 3 && s.every(isText))) stop("STOP: how-we-work.json has no nextSteps as 4 of [label, title, text]");
  const fixes = readJson(wordsDir, "fixes.json");
  if (!Array.isArray(fixes) || !fixes.length || !fixes.every((f) => f && isText(f.id) && isText(f.fix) && isText(f.who))) stop("STOP: fixes.json is not a list of { id, fix, who }");
  const fixProblem = fixesProblem(fixes);
  if (fixProblem) stop("STOP: client-copy/fixes.json: " + fixProblem);
  const fixById = new Map(fixes.map((f) => [f.id, f]));
  const backing = readJson(wordsDir, "backing.json");
  if (!isObj(backing) || !Object.values(backing).every((v) => Array.isArray(v))) stop("STOP: backing.json is not an object of lists");
  if (!fs.existsSync(bookAbs) || !fs.statSync(bookAbs).isFile()) stop("STOP: the product book is missing");
  const logoFile = path.join(assetsDir, "omnikom-logo-full.png"), cssFile = path.join(assetsDir, "fonts", "fonts.css");
  if (!fs.existsSync(logoFile)) stop("STOP: assets omnikom-logo-full.png is missing");
  if (!fs.existsSync(cssFile)) stop("STOP: assets fonts/fonts.css is missing");
  for (const m of fs.readFileSync(cssFile, "utf8").matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)) if (!/^(data:|https?:)/.test(m[1]) && !fs.existsSync(path.join(assetsDir, "fonts", m[1]))) stop("STOP: assets fonts/" + m[1] + " is missing");
  const logoUrl = pathToFileURL(logoFile).href;

  // ---- the analysis: the audit writer's answer, in its shape, every pointer with its row
  // the client copy is printed ONLY from the audit writer's answer (owner via HEAD 19:19: no copy from the old path ever goes to the client). No writer.json (a run from before the
  // writer, a hand run) or one with no answer (skipped, failed, refused: the writer leaves {}) holds the copy; the judge's files are never read here. The reason is the run's own line, never the copy's.
  let writerRaw = null; try { writerRaw = JSON.parse(fs.readFileSync(path.join(pewp, "writer.json"), "utf8").replace(/^\uFEFF/, "")); } catch { /* none */ }
  const fromWriter = isObj(writerRaw) && Array.isArray(writerRaw.sections);
  if (!fromWriter) held(heldWhy(pewp));
  const files = ["writer.answer.json", "writer.json", "writer.sheet.json"];
  const analysis0 = readJson(pewp, files[0]);
  const { charts: chartSpecs = [], ...analysis } = isObj(analysis0) ? analysis0 : {};
  const checked = readJson(pewp, files[1]);
  const sheetFile = readJson(pewp, files[2]);
  const profile = readJson(pewp, "profile.json");
  if (!isObj(analysis) || !isObj(checked) || !isObj(sheetFile) || !Array.isArray(sheetFile.rows) || !isObj(profile)) stop("STOP: the analysis files are not of the form analysis-check.mjs writes");
  const gatheredStations = reportTopics(pewp, profile).topics;
  const bad = checkShape(analysis, { gatheredStations, fixIds: fixes.map((f) => f.id), floor: false, fixEvidence: Object.fromEntries(fixes.map((f) => [f.id, f.evidence])), fileTopics: writerTopicsOf(profile), maxSections: WRITER_MAX_SECTIONS, maxPlan: WRITER_MAX_PLAN, topics: WRITER_TOPICS, minSections: minSectionsFor(gatheredStations) }); // the floor of pages is stopped on below, in the copy's own words
  if (bad.length) stop("STOP: the analysis has the wrong shape (" + bad[0] + ")");
  const byAt = new Map();
  for (const r of sheetFile.rows) if (r && typeof r.at === "string" && typeof r.pointer === "string" && !byAt.has(r.at + "\u0001" + r.pointer)) byAt.set(r.at + "\u0001" + r.pointer, r);
  for (const [at, ptr] of pointersOf(analysis, "$")) if (!byAt.has(at + "\u0001" + ptr)) stop("STOP: the sheet has no row for " + ptr + " at " + at);
  // REPORT-ONE-PASS: an answer written before the list of places, or a sheet whose place is no longer what the list says, is not printed
  const now = checkAnalysis({ pewp, profile, analysis: analysis0 });
  const area = now.problems.find((p) => p.place);
  if (area) stop("STOP: " + area.at + ": " + area.what + ": " + area.reason);
  for (const r of now.rows) if (r.pointer.startsWith("place:") && byAt.get(r.at + "\u0001" + r.pointer)?.value !== r.value) stop("STOP: " + r.at + ": the sheet's place differs from the list of places; run the writer again");
  // where the pages behind a part of the report were read, when not in the client's area (the sheet row says it)
  const readAt = (...parts) => {
    const own = now.rows.filter((x) => x && parts.some((p) => String(x.at).startsWith(p))), said = (k) => [...new Map(own.filter((x) => typeof x[k] === "string" && x[k]).map((x) => [x[k], x])).values()];
    const reads = said("read").map((x) => x.read), counts = said("count");
    for (const x of counts) add([page, "source of the search counts", x.count, x.file, x.where.replace(/[^.]*$/, "unit"), x.count, x.measured, "RUN"]);   // the days it names stand on the sheet
    const t = counts.length ? "Search counts: " + counts.map((x) => x.count).join("; ") + (reads.length ? ". Pages: " + reads.join("; ").replace(/^From /, "from ") : "") : reads.join("; ");
    return t ? '<p class="readat">' + esc(t) + "</p>" : "";
  };
  // a part is named for what was read for it: a "local" part that rests on the name-and-address check alone saw no map, and a web search by program is no results page (the first real report of 2026-12-23 said both)
  const NAME_FILE = /(?:^|\/)(?:nap|business)\.json$/i;
  const labelAt = (i) => {
    const topic = analysis.sections[i].topic, r = now.rows.filter((x) => x && String(x.at).startsWith("$.sections[" + i + "]"));
    if (topic === "local" && r.length && r.every((x) => NAME_FILE.test(String(x.file)))) return "Your name, address and phone";
    if (topic === "search" && r.some((x) => x.read === WEB_READ) && !r.some((x) => typeof x.read === "string" && x.read !== WEB_READ)) return "Searches we read";
    return TOPIC_LABEL[topic];
  };
  const gen = profile.generatedAt, when = new Date(gen);
  if (!isText(gen) || Number.isNaN(when.getTime())) stop("STOP: profile.json has no generatedAt");
  const MONTH = MONTHS[when.getUTCMonth()] + " " + when.getUTCFullYear(), date = when.toISOString().slice(0, 10);
  // the sections are packed onto pages by their size; the floor of 2 analysis pages is counted on pages at least half full
  const packed = layOut(analysis.sections, chartSpecs, checked.sections), full = fullPages(analysis.sections), printed = packed.length, needs = minPagesFor(gatheredStations);
  if (full < needs) stop("STOP: too little for a client's report: " + full + " analysis page(s) at least half full (it needs " + needs + "); the run stays an internal draft");

  // ---- the pages
  const sheet = [], seen = new Set();
  let page = 0;
  const add = (row) => { const k = row.join("\u0001"); if (!seen.has(k)) { seen.add(k); sheet.push(row); } };
  // F: a text of the analysis with each pointer filled from its sheet row (a number through fmt, a text as it is), everything escaped; one sheet row for each pointer
  const F = (s, at) => String(s).split(/(\{\{[^{}]*\}\}|\{place:[^{}]*\})/).map((part) => {
    const m = /^(?:\{\{([^{}]*)\}\}|\{(place:[^{}]*)\})$/.exec(part);
    if (!m) return esc(part);
    const r = byAt.get(at + "\u0001" + (m[1] ?? m[2]));
    if (!r) return stop("STOP: the sheet has no row for " + (m[1] ?? m[2]) + " at " + at);
    const v = String(r.value), printed = plain(r.shown ?? (String(Number(v)) === v ? fmt(Number(v)) : v));
    add([page, at, printed, r.file, r.where, v, r.measured, "RUN"]);
    return esc(printed); // @value
  }).join("");
  const rh = () => '<div class="rh"><span class="nm">' + F(analysis.business, "$.business") + "</span><span>" + title + ", " + esc(MONTH) + "</span></div>";
  const rf = (n) => '<div class="rf"><span>Prepared by Omnikom</span><b>' + n + " / @@TOTAL@@</b></div>";
  // a page with little on it (under half of a page's lines) has its text set one size larger: class roomy on its inner div (the section keeps class="pg": the page gate of client-copy-gates.mjs counts only that exact form)
  const sheetPage = (n, inner, lines, set = "") => { page = n; return '<section class="pg" id="p' + n + '">' + rh() + '<div class="in' + (set ? " " + set : "") + (lines !== undefined && lines < HALF_LINES ? " roomy" : "") + '">' + inner + "</div>" + rf(n) + "</section>"; };
  const head = (label, h, lede) => '<div class="shead"><div class="label">' + label + "</div></div><h2>" + h + "</h2>" + (lede ? '<p class="lede">' + lede + "</p>" : "");
  const { numbers, have, back, sections, plan } = analysis;
  const title = titleOf(sections.map((s) => s.topic));
  const all = [];

  page = 1;
  add([1, "month of the audit", MONTH, "profile.json", "generatedAt", gen, gen, "RUN"]);
  // a label is a line of its own: it ends with a full stop, so that "... on your home page" and the figure after it never read as a page of this report
  const line = (s, at) => { const t = F(s, at); return /[\w)"']$/.test(t) ? t + "." : t; };
  // a figure "3 of 20": the count large, the whole small; ofParts gives both when the count is part of the whole
  const ofParts = (html) => { const m = /^([\d,]+) of ([\d,]+)$/.exec(html), n = m && Number(m[1].replace(/,/g, "")), all = m && Number(m[2].replace(/,/g, "")); return m && all > 0 && n <= all ? { n, all } : null; };
  const figure = (html) => html.replace(/^([\d.,]+%?) (.+)$/, "$1<small> $2</small>");
  const hero = F(numbers[0].value, "$.numbers[0].value"), part = ofParts(hero), first = hero.replace(/ .*$/, "");
  const dots = part && part.all <= 40 ? '<div class="dots">' + Array.from({ length: part.all }, (_, i) => (i < part.n ? '<i class="on"></i>' : "<i></i>")).join("") + "</div>" : "";
  const rest = numbers.slice(1).map((x, i) => '<div class="num"><b>' + F(x.value, "$.numbers[" + (i + 1) + "].value") + "</b><span>" + line(x.label, "$.numbers[" + (i + 1) + "].label") + "</span></div>").join("");
  const size = !/^[\d.,]+%?( |$)/.test(hero) ? " word" : first.length + (hero.length - first.length) / 4 > 6 ? " long stack" : !part || part.n > 99 || part.all > 999 ? " stack" : "";
  all.push('<section class="cover" id="p1">\n<img class="logo" src="' + logoUrl + '" alt="Omnikom">\n<div class="title"><p class="who">' + F(analysis.business, "$.business") + '</p><h1>' + title + '</h1><p class="when">' + esc(MONTH) + "</p></div>\n" +
    '<div class="panel' + (rest ? "" : " solo") + '"><div><p class="caps">What we found</p><p class="lead">' + F(analysis.verdict, "$.verdict") + '</p></div><div class="hero' + size + '"><b>' + figure(hero) + '</b><span class="l">' + line(numbers[0].label, "$.numbers[0].label") + "</span>" + dots + "</div></div>\n" + (rest ? '<div class="nums">' + rest + "</div>\n" : "") + "</section>");

  page = 2;   // the rows of the summary page are page 2 also when no line of "have" sets it
  const haveHtml = have.length > 0 ? '<div class="side"><h3>What you already have going for you</h3><ul class="have">' + have.map((h, i) => "<li><b>" + figure(F(h.value, "$.have[" + i + "].value")) + "</b><span>" + line(h.text, "$.have[" + i + "].text") + "</span></li>").join("") + "</ul></div>" : "";
  // under the two columns stands what the pages that follow are about, each with the page it is printed on, when the two columns leave the room for them
  const columnsAt = (large) => Math.max(checked.back.reduce((n, b) => n + (large ? linesAt(b, 240, 24, 0.55) * 31.2 + 34 : linesAt(b, 240, 14) * 19.6 + 28), 0), checked.have.reduce((n, h) => n + (large ? 142 : 58) + linesAt(h.text, 190, 14) * 19.6, 0));
  const where = packed.flatMap((pg, n) => pg.sections.map((i) => [i, 3 + n]));
  const large = 140 + columnsAt(true) + where.length * 34 <= ROOM, tocHtml = 140 + columnsAt(false) + where.length * 29 > ROOM ? "" : '<ul class="toc">' + where.map(([i, n]) => { add([2, "contents, page of section " + (i + 1), String(n), "writer.answer.json", "the page the section is printed on", String(n), "(not dated)", "STANDARD COPY"]); return "<li><span>" + labelAt(i) + "</span><b>" + n + "</b></li>"; }).join("") + "</ul>";
  all.push(sheetPage(2, head("Summary", have.length ? "What works for you today, and what holds you back" : "What holds you back today", "") + '<div class="sum' + (have.length ? "" : " only") + '">' + haveHtml +
    '<div><h3>What holds you back</h3><ol class="back">' + back.map((b, i) => "<li><span>" + F(b, "$.back[" + i + "]") + "</span></li>").join("") + "</ol></div></div>" + tocHtml + readAt("$.back", "$.have"), large ? 3 + 3 * have.length + 2 * back.length : undefined));

  // a sentence that begins with a word of the run ("water heater repair is searched ...") is printed with a capital, by the style only; a name like iFixit keeps its own
  const said = (html) => "<span" + (/^[a-z]+(?=[\s,.-])/.test(html) ? ' class="up"' : "") + ">" + html + "</span>";
  // the figure of a point: the first count its sentence holds ("3 of 20", "46", "38%"), set large before it; a point with none is a sentence only
  const COUNT = /(?:\{\{[^{}]*\}\}\s+of\s+)?\{\{[^{}]*\}\}%?/g;
  const figureOf = (p, at) => {
    for (const m of String(p).matchAll(COUNT)) { const t = F(m[0], at), part = ofParts(t); if (part || /^[\d,]+(?:\.\d+)?%?$/.test(t)) return '<b class="n">' + figure(t) + "</b>" + (part ? '<span class="track"><i style="width:' + Math.round((part.n / part.all) * 1000) / 10 + '%"></i></span>' : ""); }
    return "";
  };
  const pointsOf = (s, at, cls, figures) => '<ul class="pts' + cls + '">' + s.points.map((p, j) => "<li>" + said(line(p, at + ".points[" + j + "]")) + (figures ? figureOf(p, at + ".points[" + j + "]") : "") + "</li>").join("") + "</ul>";
  // a table draws its counts: a bar under each figure of a column of counts (never of a place, a rating or a year), a row of dots for "3 of 9", and the client's own row marked
  const NOT_A_COUNT = /position|place|rank|rating|score|stars|year|since|date|day/i;
  const tableOf = (s, at) => {
    const own = F(analysis.business, "$.business"), cells = s.table.rows.map((row, j) => row.map((c, k) => F(c, at + ".table.rows[" + j + "][" + k + "]"))), heads = s.table.columns.map((c, j) => F(c, at + ".table.columns[" + j + "]"));
    const val = (t) => (/^[\d,]+(?:\.\d+)?%?$/.test(t) ? Number(t.replace(/[,%]/g, "")) : null), max = heads.map((h, k) => { const v = cells.map((r) => val(r[k])); return k > 0 && !NOT_A_COUNT.test(h) && v.length > 1 && v.every((x) => x !== null) ? Math.max(...v) : 0; });
    const cell = (t, k) => { const part = ofParts(t); if (/\bpages?$/i.test(t)) return t + ":";   // "Text on the home page: 212" is no page of this report
      if (max[k] > 0) return '<b class="v">' + t + '</b><i class="b" style="width:' + Math.round((val(t) / max[k]) * 1000) / 10 + '%"></i>'; if (k > 0 && part && part.all <= 14) return '<b class="v">' + t + '</b><span class="dt">' + Array.from({ length: part.all }, (_, i) => (i < part.n ? '<i class="on"></i>' : "<i></i>")).join("") + "</span>"; return k > 0 && val(t) !== null ? '<b class="v">' + t + "</b>" : t; };
    return '<div class="tb"><table class="grid"><tr>' + heads.map((h) => "<th>" + h + "</th>").join("") + "</tr>" + cells.map((r) => "<tr" + (r[0] === own ? ' class="you"' : "") + ">" + r.map((t, k) => "<td>" + cell(t, k) + "</td>").join("") + "</tr>").join("") + "</table></div>";
  };
  // a section under its title: its drawing and its points in the form its data has (partsOf); alone on a page the drawing leads across the page, beside others it stands next to its points, now left, now right
  const specFor = (s) => (Array.isArray(chartSpecs) ? chartSpecs : []).find((c) => isObj(c) && Array.isArray(c.items) && CHART_KINDS[c.kind] === s.topic);
  const bodyOf = (s, at, alone, k, i, full1 = false) => {   // full1: no section of the page has a drawing or a table, so its points take the height
    const spec = specFor(s), { form, big } = partsOf(s, spec, alone), n = s.points.length, high = heightOf(checked.sections[i], spec, alone), lead = isLead(checked.sections[i]) ? " lead" : "", beside = spec && !alone ? " side" : "";
    const fig = spec ? '<div class="fig' + (big ? " big" : "") + beside + '" data-fig="' + spec.kind + '"></div>' : "", two = n > 1 ? " c2" : "", side = k % 2 ? "b75" : "b57";
    const open = (cls, rows = "") => '<div class="body ' + cls + '" style="flex-grow:' + (form === "numbers" && !alone && !full1 ? 0 : Math.round(high)) + (rows ? ";grid-template-rows:" + rows : "") + '">';
    let inner;
    if (form === "chart") inner = alone ? open("b12", "auto min-content") + fig + pointsOf(s, at, two + lead) : open(side) + pointsOf(s, at, lead) + fig;
    else if (form === "table") inner = open(side) + pointsOf(s, at, " num", true) + tableOf(s, at);
    else if (form === "wide") inner = open("b12", "auto min-content") + tableOf(s, at) + pointsOf(s, at, two + lead);
    else if (form === "both" && !alone) inner = open("b75", "auto auto") + fig + pointsOf(s, at, lead) + tableOf(s, at).replace('class="tb"', 'class="tb top"');
    else if (form === "both") inner = s.table.columns.length > 3 ? open("b12", "auto auto min-content") + fig + tableOf(s, at) + pointsOf(s, at, two + lead) : open("b57 lead1", "auto auto") + fig + pointsOf(s, at, lead) + tableOf(s, at);
    else inner = open("b12") + pointsOf(s, at, alone ? " num rows tall" + (n <= HUGE_ROWS ? " huge" : "") : (n === 1 ? " num" : n === 2 || n === 4 ? " num c2" : " num c3") + (full1 ? " tall" : ""), true);
    return inner + "</div>" + readAt(at + ".");
  };
  // a page of one section: its topic's label, its title as the page's heading; a page of several: the labels joined, each section with its own title as a heading of the same element and size (h2; the one after another gets space before it)
  const notes = [];
  packed.forEach((pg, n) => {
    page = 3 + n;
    const tight = pg.high > ROOM ? " dense" : "";   // a page fuller than a sheet is set closer: less air in the tables and drawings, the same sizes of text
    if (pg.sections.length === 1) {
      const i = pg.sections[0], s = sections[i], at = "$.sections[" + i + "]";
      all.push(sheetPage(page, head(labelAt(i), F(s.title, at + ".title"), F(s.lede, at + ".lede")) + bodyOf(s, at, true, n, i), pg.lines, "one" + tight));
    } else {
      const label = joinAnd(pg.sections.map((i, k) => (k ? labelAt(i).replace(/^./, (ch) => ch.toLowerCase()) : labelAt(i))));
      all.push(sheetPage(page, '<div class="shead"><div class="label">' + label + "</div></div>" + pg.sections.map((i, k) => {
        const s = sections[i], at = "$.sections[" + i + "]";
        return "<h2>" + F(s.title, at + ".title") + "</h2>" + (s.lede ? '<p class="lede">' + F(s.lede, at + ".lede") + "</p>" : "") + bodyOf(s, at, false, n + k, i, !pg.sections.some((x) => sections[x].table || specFor(sections[x])));
      }).join(""), undefined, tight.trim()));
    }
    if (pg.least > ROOM) notes.push("page " + page + " may run off the sheet (" + Math.round(pg.least) + " of " + ROOM + " points): look at it before it goes out");
    if (pg.lines < HALF_LINES) notes.push("page " + page + " is under half full (" + pg.lines + " of 40 lines)");
  });

  withCharts(all, packed, sections, chartSpecs, checked, byAt, add, now.list);

  page = 3 + printed;
  // REPORT-FACTS: with actions.json (actions.mjs) the plan is that list in its order: the required actions in the program's own words, a fix the writer chose only when it is listed
  let actions = null; try { actions = JSON.parse(fs.readFileSync(path.join(pewp, "actions.json"), "utf8")).actions; } catch { /* none: the writer's own rows */ }
  const listed = Array.isArray(actions) ? actions.flatMap((a, k) => { const i = a.fix ? plan.findIndex((p) => p.fix === a.fix) : -1; return a.required || i >= 0 ? [{ a, k, i, p: plan[i] || null }] : []; }).slice(0, WRITER_MAX_PLAN) : plan.map((p, i) => ({ a: null, i, p }));
  // a row that builds pages and names none of them is not printed at all (HEAD 23 Dec)
  const shown = listed.filter((r) => !r.a || r.a.required || !/^(top-page|other-pages)$/.test(r.p.fix) || (isText(fixById.get(r.p.fix).fixByPhrases) && phrasedFix(fixById.get(r.p.fix).fixByPhrases, pewp)));
  const planRows = shown.map(({ a, k, i, p }, n) => {
    const own = a?.required ? a : null, id = own ? own.id : p.fix;
    const si = p ? planSection(p, sections, Object.fromEntries(fixes.map((f) => [f.id, f.evidence])), writerTopicsOf(profile)) : -1, from = si < 0 ? "" : String(3 + packed.findIndex((pg) => pg.sections.includes(si)));
    if (from) add([page, "plan row " + id + ", see page", from, "writer.answer.json", "the page of the section this row rests on", from, "(not dated)", "STANDARD COPY"]);
    const row = (what, why, who) => "<tr" + (n === 0 ? ' class="first"' : "") + "><td>" + (n + 1) + "</td><td>" + esc(what) + "</td><td>" + why + "</td><td>" + esc(who) + "</td><td>" + from + "</td></tr>";
    if (own) {
      for (const key of ["do", "why"]) add([page, "plan row " + id + (key === "why" ? ", why" : ""), own[key], "actions.json", "actions[" + k + "]." + key, own[key], "(not dated)", "RUN"]);
      return row(own.do, esc(own.why), own.who);
    }
    const fx = fixById.get(p.fix);
    const byPhrases = isText(fx.fixByPhrases) ? phrasedFix(fx.fixByPhrases, pewp) : null;
    const fixText = byPhrases || fx.fix;
    const who = fx.who;
    add([page, "plan row " + fx.id, fixText, byPhrases ? "client-copy/fixes.json + phrases.json + business.json" : "client-copy/fixes.json", byPhrases ? "id=" + fx.id + " fixByPhrases" : "id=" + fx.id, fixText, "(not dated)", "STANDARD COPY"]);
    return row(fixText, said(F(p.why, "$.plan[" + i + "].why")), who);
  }).join("");
  all.push(sheetPage(page, head("Action plan", "What to fix, in this order", "") + '<div class="planw' + (shown.length > 8 ? " tight" : shown.length <= 3 ? " big3" : "") + '"><table class="plan"><tr><th>#</th><th>What to do</th><th>Why</th><th>Who</th><th>See page</th></tr>' + planRows + "</table></div>" + readAt("$.plan"), 3 + 3 * shown.length));

  // the last page: a line of what is in the draft stands only if every product book row behind it reads WORKS
  page = 4 + printed;
  const works = draftRowsWork(backing, fs.readFileSync(bookAbs, "utf8"));
  for (const k of LINE_KEYS.flat()) if (!(k in works)) stop("STOP: backing.json has no " + k);
  // a line our own product book does not fully back is left out (the report then says less, never more); the run says which, so it is seen
  const stands = LINE_KEYS.map((keys) => keys.every((k) => works[k]));
  const leftOut = LINE_KEYS.map((keys, j) => (stands[j] ? null : "left out of the last page: line " + (j + 1) + " of what is in the draft (the product book rows of " + keys.find((k) => !works[k]) + " do not all read WORKS)")).filter(Boolean);
  std.nextSteps.forEach((s, i) => add([page, "step " + (i + 1) + " title", s[1], "client-copy/how-we-work.json", "nextSteps[" + i + "]", s[1], "(not dated)", "STANDARD COPY"]));
  const steps = std.nextSteps.map((s, i) => '<li><span class="sn">' + (i + 1) + "</span><div><b>" + esc(s[1]) + "</b><p>" + esc(s[2]) + "</p>" + (i === 0 && stands.some(Boolean) ? '<ul class="draft">' + std.draftContainsPlain.filter((_, j) => stands[j]).map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul>" : "") + "</div></li>").join("");
  const rep = '<div class="rep">' + numbers.map((x, i) => "<div><b>" + F(x.value, "$.numbers[" + i + "].value") + "</b><span>" + line(x.label, "$.numbers[" + i + "].label") + "</span></div>").join("") + "</div>";
  // the box "To go ahead" holds the go-ahead line and the promise; the one address of the report is ours, as text (how-we-work.json writeTo; owner 2026-11-22, M251): no mail link, no phone, no name
  const promise = esc(std.promise.replace("{outcome}", "customers"));
  const box = '<div class="goahead"><div><p class="label">To go ahead</p><p class="big">' + esc(std.goAhead) + '</p>' + (isText(std.writeTo) ? '<p class="write">' + esc(std.writeTo) + '</p>' : "") + '</div><div><p class="note2">' + promise + "</p></div></div>";
  all.push(sheetPage(page, head("How Omnikom works", "We draft your whole website, you look at it, it goes live, and for " + esc(std.nextSteps[3][1]) + " we keep it in place and report the numbers.", "") +
    '<ol class="steps">' + steps + '</ol><p class="own"><b>Your leads are yours.</b></p><h3>The numbers we report against, as they are today</h3>' + rep +
    box));

  const pages = all.length, total = String(pages);
  const spaced = all.join("\n").replace(/>(?=<(?!\/?(?:i|svg|rect|br)\b))/g, ">\n");
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + F(analysis.business, "$.business") + ": " + title + ", " + esc(MONTH) + ' (draft)</title>\n<link href="' + pathToFileURL(cssFile).href + '" rel="stylesheet"><style>' + REPORT_CSS + "</style></head><body>\n" + spaced.replace(/@@TOTAL@@/g, total) + "\n</body></html>\n";
  const cell = (x) => plain(String(x).replace(/[\t\r\n]+/g, " "));
  const tsv = [["page", "the text it stands in", "printed", "file", "where in the file", "value there", "measured", "kind"], ...sheet].map((r) => r.map(cell).join("\t")).join("\n") + "\n";
  // the internal sheet of the run (what was not gathered): a page that holds one of its lines is refused
  let internal = [];
  const intFile = path.join(pewp, "internal", "not-gathered.json");
  if (fs.existsSync(intFile)) {
    let ints; try { ints = JSON.parse(fs.readFileSync(intFile, "utf8").replace(/^﻿/, "")); } catch { stop("STOP: internal/not-gathered.json is not JSON"); }
    internal = (Array.isArray(ints?.rows) ? ints.rows : []).map((r) => r?.why).filter((w) => typeof w === "string");
  }
  ourWords(html);
  gates({ html, tsv, pages, logoUrl, internal, title, topics: sections.map((s) => s.topic) });
  // the last word: only an answer the second reader passed, unchanged since, is printed (an older answer on disk was never read by it)
  if (!readerPassed(pewp)) held("no second reader passed this answer (it is older than the second reader, or it was changed after); run the audit writer again");
  const stem = String(name).replace(/[^A-Za-z0-9.-]/g, "-") + "-audit-" + date + "-draft";
  return { html, tsv, pages, date, stem, leftOut, notes };
}

function cli() {
  const usage = (what) => { console.error("analysis-copy: " + what); process.exit(2); };
  const VALUE = ["--pewp", "--out", "--words", "--book", "--assets", "--sign-by"];
  const argv = process.argv.slice(2), opt = {}, pos = [];
  if (argv.includes("--help")) { console.log("Usage: node scripts/analysis-copy.mjs <url or profile:slug> --pewp <the run's .pewp folder> --out <folder> [--words <folder>] [--assets <folder>] [--book <file>]"); process.exit(0); }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE.includes(a)) { if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) usage(a + " needs a value"); opt[a] = argv[++i]; }
    else if (a === "--final") opt.final = true;
    else if (a.startsWith("--")) usage("unknown argument " + a);
    else pos.push(a);
  }
  if (pos.length !== 1) usage("one <url or profile:slug> is needed");
  if (opt.final && "--sign-by" in opt) usage("--final and --sign-by are two steps: sign first, then make the final");
  if ("--sign-by" in opt && !opt["--sign-by"].trim()) usage("--sign-by needs the name of the member of staff who read the draft");
  if ("--sign-by" in opt) { const sp = signerProblem(opt["--sign-by"], path.resolve(opt["--words"] || path.join(skillDir, "client-copy"))); if (sp) usage(sp); }
  for (const k of ["--pewp", "--out"]) if (!opt[k]) usage(k + " is missing");
  let loc; try { loc = locate(pos[0], { cwd: process.cwd() }); } catch (e) { usage(e.message); }
  const outDir = path.resolve(opt["--out"]);
  const draft = opt.final ? draftRefusal(path.resolve(opt["--pewp"])) : null; // the final copy is the one sent to the client
  if (draft) { console.error("STOP: " + draft); process.exit(1); }
  try {
    for (const l of writeFacts(path.resolve(opt["--pewp"]))) console.log(l); // the application form's fields, read from the snapshot the run holds
    const r = build({
      pewp: path.resolve(opt["--pewp"]), name: loc.host || loc.slug || path.basename(loc.root),
      wordsDir: path.resolve(opt["--words"] || path.join(skillDir, "client-copy")), assetsDir: path.resolve(opt["--assets"] || path.join(skillDir, "assets", "client-copy")),
      bookAbs: path.resolve(opt["--book"] || path.join(skillDir, "..", "..", "docs", "product", "1-product.md")),
    });
    const pewpAbs = path.resolve(opt["--pewp"]);
    if ("--sign-by" in opt) { const s = writeSign(pewpAbs, { by: opt["--sign-by"], draftName: r.stem + ".html", draftHtml: r.html }); console.log("signed " + s.draft + " by " + s.by); return; }
    if (opt.final) {
      const bad = signProblem(pewpAbs, r.html);
      if (bad) stop(bad);
      if (!r.html.includes(" (draft)</title>")) stop("STOP: the draft title is not in the form the final rewrites");
      r.html = r.html.replace(" (draft)</title>", "</title>");
      r.stem = r.stem.replace(/-draft$/, "");
    }
    fs.mkdirSync(outDir, { recursive: true });
    const htmlName = r.stem + ".html", tsvName = "numbers-" + r.date + ".tsv";
    fs.writeFileSync(path.join(outDir, htmlName), r.html);
    fs.writeFileSync(path.join(outDir, tsvName), r.tsv);
    for (const l of r.leftOut) console.log(l);
    for (const l of r.notes) console.log(l);
    console.log("wrote " + path.join(opt["--out"], htmlName));
    console.log("wrote " + path.join(opt["--out"], tsvName));
    console.log("sections: " + r.pages);
  } catch (e) {
    if (e && e.isStop) { console.error(e.message); process.exit(1); }
    if (e && e.isHeld) { for (const f of withdrawCopies(path.resolve(opt["--pewp"]))) console.log("NOT WITHDRAWN: an older report is open or locked, close it and delete it by hand: client-copy/" + f); console.log(e.message); process.exit(3); }
    throw e;
  }
}
if (isMain(import.meta.url)) cli();
