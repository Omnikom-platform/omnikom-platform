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
import { CSS } from "./client-copy-design.mjs";
import { gates, visible } from "./client-copy-gates.mjs";
import { writeSign, signProblem, signerProblem, withdrawCopies } from "./client-copy-final.mjs";
import { readerPassed } from "./lib-second-reader.mjs";
import { writeFacts } from "./domain-facts.mjs";
import { draftRefusal } from "./approve.mjs";
import { drawChart, CHART_KINDS } from "./client-copy-charts.mjs";
import { checkAnalysis } from "./analysis-check.mjs";
import { mapPoints, printPlace } from "./lib-read-area.mjs";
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

/** The writer's charts (playbook part 10): each is drawn at the foot of the page of the section whose topic its kind names, from the checked values and the sheet rows of the writer's answer. One row of the copy's sheet for every label and every value. Returns nothing; changes `all` (the pages, cover first) and adds the rows. */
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
    const d = drawChart({ kind: spec.kind, title: plain(String(cs.title)), items, ...(map ? { notes: map.notes } : {}) }, { page: 3 + n });
    if (!d) return;
    for (const row of d.rows) add(row);
    const p = all[2 + n], k = p.lastIndexOf('</div><div class="rf">');
    if (k < 0) return stop("STOP: the page of the chart " + at + " has no foot to put it before");
    all[2 + n] = p.slice(0, k) + '<div class="mt">' + d.html + "</div>" + p.slice(k);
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
  const readAt = (...parts) => { const r = [...new Set(sheetFile.rows.filter((x) => x && typeof x.read === "string" && parts.some((p) => String(x.at).startsWith(p))).map((x) => x.read))]; return r.length ? '<p class="readat">' + esc(r.join("; ")) + "</p>" : ""; };
  const gen = profile.generatedAt, when = new Date(gen);
  if (!isText(gen) || Number.isNaN(when.getTime())) stop("STOP: profile.json has no generatedAt");
  const MONTH = MONTHS[when.getUTCMonth()] + " " + when.getUTCFullYear(), date = when.toISOString().slice(0, 10);
  // the sections are packed onto pages by their size; the floor of 2 analysis pages is counted on pages at least half full
  const packed = pagesOf(analysis.sections), full = fullPages(analysis.sections), printed = packed.length, needs = minPagesFor(gatheredStations);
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
  // a page with little on it (under half of a page's lines) is set larger: class roomy on its inner div (the section keeps class="pg": the page gate of client-copy-gates.mjs counts only that exact form)
  const sheetPage = (n, inner, lines) => { page = n; return '<section class="pg" id="p' + n + '">' + rh() + '<div class="in' + (lines !== undefined && lines < HALF_LINES ? " roomy" : "") + '">' + inner + "</div>" + rf(n) + "</section>"; };
  const head = (label, h, lede) => '<div class="shead"><div class="label">' + label + "</div></div><h2>" + h + "</h2>" + (lede ? '<p class="lede">' + lede + "</p>" : "");
  const { numbers, have, back, sections, plan } = analysis;
  const title = titleOf(sections.map((s) => s.topic));
  const all = [];

  page = 1;
  add([1, "month of the audit", MONTH, "profile.json", "generatedAt", gen, gen, "RUN"]);
  const nums = numbers.map((x, i) => '<div class="num"><b>' + F(x.value, "$.numbers[" + i + "].value") + "</b><span>" + F(x.label, "$.numbers[" + i + "].label") + "</span></div>").join("");
  all.push('<section class="cover" id="p1">\n<img class="logo" src="' + logoUrl + '" alt="Omnikom">\n<div class="title"><p class="caps">Audit</p><h1>' + title + '</h1><p>' + F(analysis.business, "$.business") + "<br>" + esc(MONTH) + "</p></div>\n" +
    '<div class="panel"><p class="caps">What we found</p><p class="lead">' + F(analysis.verdict, "$.verdict") + '</p></div>\n<div class="nums">' + nums + "</div>\n</section>");

  page = 2;   // the rows of the summary page are page 2 also when no line of "have" sets it
  const haveHtml = have.length > 0 ? '<h3 class="m0">What you already have going for you</h3><ul class="have">' + have.map((h, i) => "<li><b>" + (page = 2, F(h.value, "$.have[" + i + "].value")) + "</b><span>" + F(h.text, "$.have[" + i + "].text") + "</span></li>").join("") + "</ul>" : "";
  all.push(sheetPage(2, head("Summary", have.length ? "What works for you today, and what holds you back" : "What holds you back today", "") + haveHtml +
    "<h3" + (have.length ? "" : ' class="m0"') + ">What holds you back</h3><ol class=\"back\">" + back.map((b, i) => "<li><span>" + F(b, "$.back[" + i + "]") + "</span></li>").join("") + "</ol>" + readAt("$.back", "$.have"), 3 + 3 * have.length + 2 * back.length));

  // one section's list of points and its table, every pointer filled
  const bodyOf = (s, at) => '<ul class="draft">' + s.points.map((p, j) => "<li>" + F(p, at + ".points[" + j + "]") + "</li>").join("") + "</ul>" +
    (s.table ? '<div class="mt"><table class="grid"><tr>' + s.table.columns.map((c, j) => "<th>" + F(c, at + ".table.columns[" + j + "]") + "</th>").join("") + "</tr>" +
      s.table.rows.map((row, j) => "<tr>" + row.map((c, k) => "<td>" + F(c, at + ".table.rows[" + j + "][" + k + "]") + "</td>").join("") + "</tr>").join("") + "</table></div>" : "") + readAt(at + ".");
  // a page of one section: its topic's label, its title as the page's heading; a page of several: the labels joined, each section with its own title as a heading of the same element and size (h2; the one after another gets space before it)
  const notes = [];
  packed.forEach((pg, n) => {
    page = 3 + n;
    if (pg.sections.length === 1) {
      const i = pg.sections[0], s = sections[i], at = "$.sections[" + i + "]";
      all.push(sheetPage(page, head(TOPIC_LABEL[s.topic], F(s.title, at + ".title"), F(s.lede, at + ".lede")) + bodyOf(s, at), pg.lines));
    } else {
      const label = joinAnd(pg.sections.map((i, k) => (k ? TOPIC_LABEL[sections[i].topic].replace(/^./, (ch) => ch.toLowerCase()) : TOPIC_LABEL[sections[i].topic])));
      all.push(sheetPage(page, '<div class="shead"><div class="label">' + label + "</div></div>" + pg.sections.map((i, k) => {
        const s = sections[i], at = "$.sections[" + i + "]";
        return "<h2>" + F(s.title, at + ".title") + "</h2>" + (s.lede ? '<p class="lede">' + F(s.lede, at + ".lede") + "</p>" : "") + bodyOf(s, at);
      }).join(""), pg.lines));
    }
    if (pg.lines < HALF_LINES) notes.push("page " + page + " is under half full (" + pg.lines + " of 40 lines)");
  });

  withCharts(all, packed, sections, chartSpecs, checked, byAt, add, now.list);

  page = 3 + printed;
  const planRows = plan.map((p, i) => {
    const fx = fixById.get(p.fix);
    const byPhrases = isText(fx.fixByPhrases) ? phrasedFix(fx.fixByPhrases, pewp) : null;
    const fixText = byPhrases || fx.fix;
    const who = fx.who;
    const si = planSection(p, sections, Object.fromEntries(fixes.map((f) => [f.id, f.evidence])), writerTopicsOf(profile)), from = si < 0 ? "" : String(3 + packed.findIndex((pg) => pg.sections.includes(si)));
    if (from) add([page, "plan row " + fx.id + ", see page", from, "writer.answer.json", "the page of the section this row rests on", from, "(not dated)", "STANDARD COPY"]);
    add([page, "plan row " + fx.id, fixText, byPhrases ? "client-copy/fixes.json + phrases.json + business.json" : "client-copy/fixes.json", byPhrases ? "id=" + fx.id + " fixByPhrases" : "id=" + fx.id, fixText, "(not dated)", "STANDARD COPY"]);
    return "<tr" + (i === 0 ? ' class="first"' : "") + "><td>" + (i + 1) + "</td><td>" + esc(fixText) + "</td><td>" + F(p.why, "$.plan[" + i + "].why") + "</td><td>" + esc(who) + "</td><td>" + from + "</td></tr>";
  }).join("");
  all.push(sheetPage(page, head("Action plan", "What to fix, in this order", "") + '<table class="plan"><tr><th>#</th><th>What to do</th><th>Why</th><th>Who</th><th>See page</th></tr>' + planRows + "</table>" + readAt("$.plan"), 3 + 3 * plan.length));

  // the last page: a line of what is in the draft stands only if every product book row behind it reads WORKS
  page = 4 + printed;
  const works = draftRowsWork(backing, fs.readFileSync(bookAbs, "utf8"));
  for (const k of LINE_KEYS.flat()) if (!(k in works)) stop("STOP: backing.json has no " + k);
  // a line our own product book does not fully back is left out (the report then says less, never more); the run says which, so it is seen
  const stands = LINE_KEYS.map((keys) => keys.every((k) => works[k]));
  const leftOut = LINE_KEYS.map((keys, j) => (stands[j] ? null : "left out of the last page: line " + (j + 1) + " of what is in the draft (the product book rows of " + keys.find((k) => !works[k]) + " do not all read WORKS)")).filter(Boolean);
  std.nextSteps.forEach((s, i) => add([page, "step " + (i + 1) + " title", s[1], "client-copy/how-we-work.json", "nextSteps[" + i + "]", s[1], "(not dated)", "STANDARD COPY"]));
  const steps = std.nextSteps.map((s, i) => '<li><span class="sn">' + (i + 1) + "</span><div><b>" + esc(s[1]) + "</b><p>" + esc(s[2]) + "</p>" + (i === 0 && stands.some(Boolean) ? '<ul class="draft">' + std.draftContainsPlain.filter((_, j) => stands[j]).map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul>" : "") + "</div></li>").join("");
  const rep = '<div class="rep">' + numbers.map((x, i) => "<div><b>" + F(x.value, "$.numbers[" + i + "].value") + "</b><span>" + F(x.label, "$.numbers[" + i + "].label") + "</span></div>").join("") + "</div>";
  // the box "To go ahead" holds the go-ahead line and the promise; the report prints no address and no mail link (owner rule: no contact line)
  const promise = esc(std.promise.replace("{outcome}", "customers"));
  const box = '<div class="goahead"><div><p class="label">To go ahead</p><p class="big">' + esc(std.goAhead) + '</p></div><div><p class="note2">' + promise + "</p></div></div>";
  all.push(sheetPage(page, head("How Omnikom works", "We draft your whole website, you look at it, it goes live, and for " + esc(std.nextSteps[3][1]) + " we keep it in place and report the numbers.", "") +
    '<ol class="steps">' + steps + '</ol><p class="own"><b>Your leads are yours.</b></p><h3>The numbers we report against, as they are today</h3>' + rep +
    box));

  const pages = all.length, total = String(pages);
  const spaced = all.join("\n").replace(/>(?=<(?!\/?(?:i|svg|rect|br)\b))/g, ">\n");
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + F(analysis.business, "$.business") + ": " + title + ", " + esc(MONTH) + ' (draft)</title>\n<link href="' + pathToFileURL(cssFile).href + '" rel="stylesheet"><style>' + CSS + ".goahead a{color:#fff}.pg .in>:not(.shead)+h2{margin-top:20pt}.pg .in.roomy>*:not(.shead):not(h2){zoom:1.3}.readat{margin-top:8pt;font-size:9pt;color:var(--ink-3)}</style></head><body>\n" + spaced.replace(/@@TOTAL@@/g, total) + "\n</body></html>\n";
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
