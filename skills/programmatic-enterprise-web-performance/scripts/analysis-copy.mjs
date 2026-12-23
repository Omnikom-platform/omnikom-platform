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
import { drawChart, CHART_KINDS, chartHigh } from "./client-copy-charts.mjs";
import { checkAnalysis } from "./analysis-check.mjs";
import { mapPoints, printPlace, WEB_READ } from "./lib-read-area.mjs";
import { programLines } from "./lib-program-lines.mjs";
import { programTables } from "./lib-program-tables.mjs";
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
const decoded = (h) => h.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");   // a printed text handed to the chart, which escapes it itself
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

/** The figures of the client's market are said the way it says them: places.us (a business in the US): miles and "December 20" in place of kilometres and "20 December". */
const DAY = /(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December)( \d{4})?/g;
const saidIn = (us, t) => (us ? String(t).replace(/^Read in (.+?)(?: on|,) (?=\d)/, "$1, ").replace(DAY, (_, d, m, y) => m + " " + d + (y ? "," + y : "")) : t);
const spotIn = (us, p) => { const m = us && typeof p.row.km === "number" && /^\d+ km (\S+)$/.exec(p.label); if (!m) return p.label; const mi = Math.max(0.5, Math.round(p.row.km * 0.621371 * 2) / 2); return mi + (mi === 1 ? " mile " : " miles ") + m[1]; };
/** What the run says of the page a searched thing has on the client's site: the targetPage of the row its count comes from ("new": none; an address: that page). Null when the row says nothing. */
function pageOfItem(pewp, src) {
  const m = /^(.*\])\.[^\]]*$/.exec(String(src?.where ?? "")); if (!m || !pewp) return null;
  let v; try { v = JSON.parse(fs.readFileSync(path.join(pewp, src.file), "utf8")); } catch { return null; }
  for (const k of m[1].match(/[^.[\]]+/g) || []) v = v?.[k];
  if (!isText(v?.targetPage)) return null;
  const none = v.targetPage.trim().toLowerCase() === "new";
  return { note: none ? "No page" : "Your page", noteOn: !none, noteSrc: { file: src.file, where: m[1] + ".targetPage", value: v.targetPage, measured: src.measured } };
}
/** The table of a section whose rows are the bars of its chart: its other columns stand in the chart, one drawing in place of two lists of the same names. Both as the writer wrote them: the same pointer is the same name. */
export const joins = (s, chart) => Boolean(s?.table && chart?.kind === "rivals" && s.table.columns.length <= 4 && s.table.rows.length === chart.items.length && new Set(s.table.rows.map((r) => String(r[0]))).size === chart.items.length && chart.items.every((it) => s.table.rows.some((r) => String(r[0]) === String(it.label))));

/** The writer's charts (playbook part 10): each is drawn in the frame its section keeps for it (class fig; with no frame, at the foot of the page) on the page of the section whose topic its kind names, from the checked values and the sheet rows of the writer's answer. One row of the copy's sheet for every label and every value. Returns nothing; changes `all` (the pages, cover first) and adds the rows. */
export function withCharts(all, packed, sections, specs, checked, byAt, add, places = { rows: [] }, { us = false, pewp = null, cells = null, heads = null } = {}) {
  (Array.isArray(specs) ? specs : []).forEach((spec, i) => {
    if (spec === null) return;   // its table says it
    const at = "$.charts[" + i + "]", cs = checked?.charts?.[i];
    if (!isObj(spec) || !isObj(cs) || !Array.isArray(spec.items) || !(spec.kind in CHART_KINDS)) return stop("STOP: the chart " + at + " is not in the form the writer's check makes");
    const si = sections.findIndex((s) => s.topic === CHART_KINDS[spec.kind]), n = packed.findIndex((pg) => pg.sections.includes(si));
    if (si < 0 || n < 0) return stop("STOP: the chart " + at + " has no section of its own to stand in");
    const map = spec.kind === "map" ? mapPoints(places, (/^\{place:([^{}]+)\}$/.exec(String(spec.items[0]?.value)) || [])[1]) : null;
    if (spec.kind === "map" && (!map || spec.items.length !== 1)) return stop("STOP: the chart " + at + " is not a mark of the list of places with map points");
    const mapSrc = (p) => ({ file: p.row.file, where: "research/places.json " + p.row.id, value: printPlace(p.row, places.today), measured: p.row.day });
    const src = (item, key, j) => { const m = /^\{\{([^{}]*)\}\}$/.exec(String(item?.[key])); const r = m && byAt.get(at + ".items[" + j + "]." + key + "\u0001" + m[1]); return r ? { file: r.file, where: r.where, value: String(r.value), measured: r.measured } : null; };
    const show = (v) => { const s = String(v); return plain(String(Number(s)) === s ? fmt(Number(s)) : s); };
    const own = sections[si], joined = Boolean(cells) && joins(own, spec);
    const items = map ? map.points.map((p) => ({ label: spotIn(us, p), value: p.place, labelSrc: mapSrc(p), valueSrc: mapSrc(p) })) : spec.items.map((it, j) => { const c = cs.items?.[j] || {}, valueSrc = src(it, "value", j); return { label: plain(String(c.label)), value: show(c.value), labelSrc: src(it, "label", j), valueSrc, ...(spec.kind === "ai" ? { other: show(c.other), otherSrc: src(it, "other", j) } : {}), ...(it.you === true ? { you: true } : {}), ...(spec.kind === "demand" ? pageOfItem(pewp, valueSrc) : {}), ...(joined ? { cells: cells(si, own.table.rows.findIndex((r) => String(r[0]) === String(it.label)), 3 + n) } : {}) }; });
    const p = all[2 + n], slot = new RegExp('<div class="fig( lead)?" data-fig="' + spec.kind + '"></div>').exec(p);
    const d = drawChart({ kind: spec.kind, title: plain(String(cs.title)), items, ...(map ? { notes: map.notes.map((t) => saidIn(us, t)) } : {}), ...(joined ? { heads: heads(si, 3 + n) } : {}) }, { page: 3 + n, lead: Boolean(slot && slot[1]) });
    if (!d) return;
    for (const row of d.rows) add(row);
    const fig = '<div class="fig' + (map ? " still" + (d.field ? " field" : "") : "") + '" style="--h:' + d.min + "pt;--x:" + d.max + 'pt">' + d.html + "</div>" + (d.key || "");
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
/** "/how-it-works" -> "How it works", "/" -> "Home": a client reads a page's name, never its address. */
const pageLabel = (p) => { const s = String(p).replace(/[?#].*$/, "").replace(/\/$/, "").split("/").pop().replace(/\.\w+$/, "").replace(/-\d+$/, "").replace(/[-_]+/g, " ").trim(); return !s ? "Home" : (s.charAt(0).toUpperCase() + s.slice(1)).replace(/\b(?:sms|faqs?|seo|hvac|ac|usa)\b/gi, (w) => (/^faqs$/i.test(w) ? "FAQs" : w.toUpperCase())); }, IS_PATH = /^\/[\w\-./]*$/;
/** The figure of a reason the program says itself: how often a search was typed, on how many pages its words stand, the longest wait, the least and the most of a list, else its first number; a number inside quote marks
 * (a street, a name) is no figure, and a reason that begins with "no" has none. Null: the row stands without one. */
export const figureOf = (why) => {
  const typed = /\babout ([\d,]+) times\b/.exec(why), none = /\bon none of the (\d+) pages\b/.exec(why); if (typed && Number(typed[1].replace(/,/g, "")) >= 500) return [typed[1] + " times"]; if (none) return ["0 of " + none[1]];
  const bare = String(why).replace(/"[^"]*"/g, " "), figs = [...bare.matchAll(/\d[\d,]*(?:\.\d+)?(?: of (?:your )?\d+| seconds?)?/g)].map((x) => [x[0]]), slow = figs.filter((x) => /second/.test(x[0])), many = /(\d+(?:, \d+)* and \d+) ([a-z]+)/.exec(bare), of = many && many[1].match(/\d+/g).map(Number);
  return slow.length ? slow.sort((x, y) => parseFloat(y[0]) - parseFloat(x[0]))[0] : many ? [Math.min(...of) + " to " + Math.max(...of) + " " + many[2]] : /^(?:no|none)\b/i.test(why) ? null : figs[0] || null;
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

// ---- the composition (PDF-DESIGN): what a section is drawn as, and how high it stands on paper, in points, so that a page is packed with its drawings and never runs off the sheet.
// The first section of a page leads it: headline 24, its hero 108 wide open; a section after it is set a step smaller in every part. A letter is about half its size wide.
const WIDTH = 511, ROOM = 650, DENSE = 720, MAX_ANALYSIS_PAGES = 4;   // the text width; what a page holds under its label, and what it holds set closer (class dense); cover, summary, plan and last page leave four of the eight
const linesAt = (t, width, size, k = 0.5) => Math.max(1, Math.ceil((String(t ?? "").length * size * k) / width));
const FIGURE = /^[\d,]+(?:\.\d+)?(?:%| s| ms)?$/;   // a count, a share or a time, as it is printed
const SLOW = /\bseconds?\b|\bms\b|\btime\b|slow|\bwait|\bload/i, NOT_A_COUNT = /position|place|rank|rating|score|stars|year|since|date|day/i;   // the more the worse: never a bar; never a count: never a bar
const figOf = (t) => (FIGURE.test(String(t)) ? Number(String(t).replace(/[^\d.]/g, "")) : null);
/** "3 of 20": { n, all } when the count is a part of the whole. */
const partOf = (t) => { const m = /^([\d,]+) of ([\d,]+)$/.exec(String(t)), n = m && Number(m[1].replace(/,/g, "")), all = m && Number(m[2].replace(/,/g, "")); return m && all > 0 && n <= all ? { n, all } : null; };
/** The column of a table that is drawn as bars: a count of each business, the more the better; the one its title or its first line speaks of comes first. -1: none. */
const barColumn = (s) => {
  if (Number.isInteger(s.table.bars)) return s.table.bars;   // the program's own table says it
  const { columns, rows } = s.table, said = (s.title + " " + s.lede).toLowerCase(), ok = columns.map((h, k) => k > 0 && rows.length > 1 && !NOT_A_COUNT.test(h) && !SLOW.test(h) && rows.every((r) => figOf(r[k]) !== null && !/s$/.test(String(r[k])))).map((v, k) => (v ? k : -1)).filter((k) => k > 0);
  return ok.find((k) => String(columns[k]).toLowerCase().split(/\W+/).some((w) => w.length > 3 && said.includes(w))) ?? ok[0] ?? -1;
};
/** The form a section takes: its chart (with its table joined to it, or under it), its table as a ladder or as figures, or its first line's figures as the hero; its points as facts under a figure, or as text. */
const formOf = (s, chart, joined, lead) => {
  const bars = s.table && !chart ? barColumn(s) : -1, again = !lead && s.table?.rows.some((r) => r.some((c) => figOf(c) !== null && String(s.lede).includes(String(c))));   // a figure its own table prints is no hero of a later section
  const f = { chart: chart?.kind || "", joined, table: s.table && !joined ? (bars > 0 ? "ladder" : "figures") : "", bars, facts: s.points.filter((p) => /^\S*\d\S*(?: of \d\S*| s\b| ms\b)? \S|: \S*\d\S*(?: of \d\S*| s| ms)?\.?$/.test(p)).length * 2 >= s.points.length, hero: lead && !chart && bars < 0 && !again && /\d/.test(String(s.lede)) && (/\d of \d/.test(s.lede) || !/\bwe\b[^.,]*\d|\d \w+ we (?:read|checked|looked)/i.test(s.lede)) };
  return { ...f, words: !chart && !s.table && !f.hero && !f.facts };   // words: sentences only
};
const across = (n) => (n === 1 ? 1 : n === 2 || n === 4 ? 2 : 3), columnsOf = (facts, n) => (facts ? across(n) : n === 1 || n === 3 ? 1 : 2);   // points as text: pairs; one or three of them a row each, so that no cell stands empty
/** The least height of each row of a table that is no ladder: a cell takes the lines its column leaves it. */
const rowsHigh = (rows, columns) => rows.map((r) => Math.max(...r.map((c) => linesAt(c, WIDTH / columns.length - 12, 10.25))) * 14.9 + 11);
/** The least height of a section, in points. lead: the first of its page; open: its page has room, so each of its points is a row across the page, and a section of sentences only is set as large as the first. */
export function heightOf(s, chart, joined, lead, open) {
  const f = formOf(s, chart, joined, lead), n = s.points.length, air = 15, large = lead || (open && f.words), head = lead ? 0 : 49, size = open && large && !chart && !s.table ? 14 : 10.25, step = size === 14 ? 19.4 : 14.9;
  let min = large ? head + linesAt(s.title, 470, 24, 0.55) * 28.4 + 6 + linesAt(s.lede, WIDTH, 14) * 19.6 : 49 + linesAt(s.title, WIDTH, 14, 0.58) * 18.2 + 4 + linesAt(s.lede, WIDTH, 10.25) * 14.9;
  const more = (a) => { min += a + air; };
  if (chart) more(chartHigh({ kind: chart.kind, title: chart.title, n: chart.kind === "map" ? 9 : chart.items.length, heads: f.joined ? s.table.columns.slice(1) : [] }, lead)[0]);
  if (f.hero) { const part = /\d of \d/.test(s.lede); more(lead ? (part ? 130 : 132) : 26); }
  if (f.table === "ladder") more(20 + s.table.rows.length * 29);
  else if (f.table) more(20 + rowsHigh(s.table.rows, s.table.columns).reduce((a, b) => a + b, 0));
  const text = (p, w) => linesAt(p, w, size) * step, marks = (p, w) => { const m = /(\d+) of (\d+)/.exec(p); return m && m[1] !== m[2] ? (Number(m[2]) <= 60 ? Math.ceil((Number(m[2]) * 12) / w) * 12 : 5) + 12 : 0; };
  const inCorner = chart?.kind === "map" && cornerFits(s.points);
  if (inCorner) { /* the facts stand beside the field */ }
  else if (open) more(s.points.reduce((a, p) => a + (f.facts ? Math.max(26, text(p, 350) + marks(p, 350) * 1.5) : text(p, WIDTH)) + 20, 0));
  else { const k = columnsOf(f.facts, n), w = WIDTH / k - 18; let h = 0; for (let i = 0; i < n; i += k) h += Math.max(...s.points.slice(i, i + k).map((p) => text(p, w) + (f.facts ? (lead ? 27 : 18) + marks(p, w) : 0))) + 15; more(h); }
  return Math.round(min);
}
/** The points of the map's section stand beside the field when they are short enough for the corner under the counts. */
const cornerFits = (points) => points.length <= 2 && points.every((p) => String(p).length <= 60);
/** The sections on their pages: the pack rule of analysis-shape.mjs as long as the pages hold their drawings too; when one would run off the sheet, the sections are set on as few more pages as hold them (at most four), evenly, in their order; a page somewhat too full is set closer (class dense) when one page more would leave a hollow one, or when four do not hold them. */
export function layOut(asked, charts, sections = asked) {
  const packed = pagesOf(asked), chartOf = (s) => (Array.isArray(charts) ? charts : []).find((c) => isObj(c) && Array.isArray(c.items) && CHART_KINDS[c.kind] === s.topic);
  const high = (ids, open = false) => ids.map((i, k) => heightOf(sections[i], chartOf(asked[i]), joins(asked[i], chartOf(asked[i])), k === 0, open)).reduce((a, b) => a + b, 0);
  const score = (pages) => pages.reduce((n, ids) => n + Math.max(0, high(ids) - ROOM) * 1e4 + high(ids) ** 2, 0), fits = (pages, room = ROOM) => pages.every((ids) => high(ids) <= room);
  let best = packed.map((p) => p.sections), close = fits(best, DENSE) ? best : null;   // close: the fewest pages that hold the sections when set closer
  if (!fits(best) && best.length < MAX_ANALYSIS_PAGES) {
    for (let k = best.length; k <= Math.min(MAX_ANALYSIS_PAGES, sections.length); k++) {
      let at = null;   // the split into k runs that spreads the sections most evenly
      (function split(from, left, acc) {
        if (left === 1) { const pages = [...acc, Array.from({ length: sections.length - from }, (_, j) => from + j)], o = score(pages); if (!at || o < at.o) at = { o, pages }; return; }
        for (let to = from + 1; to <= sections.length - left + 1; to++) split(to, left - 1, [...acc, Array.from({ length: to - from }, (_, j) => from + j)]);
      })(0, k, []);
      best = at.pages;
      if (fits(best)) break;
      if (!close && fits(best, DENSE)) close = best;
    }
    // one page more would leave a page under two thirds full: the closer setting is the better page
    if (close && best.length > close.length && best.some((ids) => high(ids) < ROOM * 0.66)) best = close;
  }
  return best.map((ids) => ({ sections: ids, lines: (packed.find((p) => p.sections.join() === ids.join()) || { lines: pagesOf(ids.map((i) => asked[i])).reduce((n, p) => n + p.lines, 0) }).lines, high: high(ids), open: high(ids) < ROOM * 0.85 && high(ids, true) <= ROOM * 0.96 }));
}
/** The business is in the US, as its own record says it. */
const inTheUS = (pewp) => { for (const f of ["business.json", "approved/business.json"]) { try { const c = JSON.parse(fs.readFileSync(path.join(pewp, f), "utf8"))?.market?.country; if (isText(c)) return /^(us|usa|united states)$/i.test(c.trim()); } catch { /* none */ } } return false; };

/** Reads everything, builds the pages and runs the gates; returns { html, tsv, name, date, pages }. Writes nothing. */
/** Every page fits its sheet (HEAD, 2026-12-23: two tables ran over the foot of the page and their rows were lost). Run by the browser before it prints: a page that is too full is set closer; then what matters least
 * is left out, whole and from the last on (the list of the pages, points, rows of a table but never the client's own, the fixes after the fifth, with their count in the headline); a page that is still too full is named in
 * the title, and client-copy-pdf.mjs refuses the print. */
export const FIT = '<script>' + String.raw`(function(){
var W=["","One thing holds","Two things hold","Three things hold","Four things hold","Five things hold","Six things hold"],bad=[];
function over(pg){var foot=pg.querySelector(".rf").getBoundingClientRect().top-10,low=0;pg.querySelectorAll(".in *").forEach(function(e){var r=e.getBoundingClientRect();if(r.height&&r.width&&r.bottom>low)low=r.bottom;});
 if(low>foot)return true;if(Array.prototype.some.call(pg.querySelectorAll(".plan td"),function(d){var r=d.closest("tr").getBoundingClientRect(),b=d.getBoundingClientRect();return r.height&&b.height&&b.bottom>r.bottom+3;}))return true;
 return Array.prototype.some.call(pg.querySelectorAll(".grid.ladder tr,.fig .row"),function(r){var b=r.getBoundingClientRect(),v=r.querySelector(".v,b");return v&&v.getBoundingClientRect().bottom>b.bottom+3;});}
function last(list,keep){list=Array.prototype.slice.call(list);return list.length>keep?list[list.length-1]:null;}
function run(){document.querySelectorAll("section.pg").forEach(function(pg,i){
 var box=pg.querySelector(".in"),n=0;if(!over(pg))return;box.classList.add("dense");
 while(over(pg)&&n++<60){
  var toc=pg.querySelector("ul.toc"),x;
  if(toc){if(toc.previousElementSibling&&toc.previousElementSibling.tagName==="H3")toc.previousElementSibling.remove();toc.remove();continue;}
  if(pg.querySelector("ol.back")){x=last(pg.querySelectorAll("ul.have li"),2)||last(pg.querySelectorAll("ol.back li"),3);if(!x)break;var back=x.closest("ol.back");x.remove();if(back&&back.classList.contains("own")){var k=back.children.length;pg.querySelector("h2").textContent=(W[k]||k+" things hold")+" you back";}continue;}
  if(pg.querySelector("table.plan")){var pw=pg.querySelector(".planw"),rp=pg.querySelector(".rep");if(!pw.classList.contains("close")){pw.classList.add("close");continue;}x=rp&&last(rp.children,1);if(x){x.remove();continue;}
   x=last(pg.querySelectorAll("table.plan tr"),6);if(!x)break;x.remove();var left=pg.querySelectorAll("table.plan tr").length-1,h=[pg.querySelector("h2")].concat(Array.prototype.slice.call(document.querySelectorAll("ul.toc li span")));h.forEach(function(e){if(/^\d+ fixes/.test(e.textContent))e.textContent=e.textContent.replace(/^\d+/,left);});continue;}
  var pts=Array.prototype.slice.call(pg.querySelectorAll("ul.pts")).sort(function(a,b){return b.children.length-a.children.length;})[0],rows=Array.prototype.filter.call(pg.querySelectorAll("table.grid tr"),function(r){return r.querySelector("td")&&!r.classList.contains("you");});
  x=pts&&last(pts.children,2)||last(rows,5)||pts&&last(pts.children,0);if(!x)break;x.remove();
 }
 if(over(pg))bad.push(i+2);
});
if(bad.length)document.title+=" TOO-FULL-"+bad.join("-");}
// the size of a line is known only when its typeface is there: the first look at a page asks for it
var f=document.fonts;if(f&&f.ready){document.querySelectorAll("section.pg").forEach(over);f.ready.then(run);}else run();
})();` + "</" + "script>";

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
  const { charts: chartsAll = [], ...analysis } = isObj(analysis0) ? analysis0 : {};
  // a drawing whose every value stands in the table of its own part says the same list twice: the table alone is printed, with that column as bars (Rock City, 2026-12-23: five searches drawn over the ten of the table)
  const inTable = (c) => { const s = isObj(c) && Array.isArray(c.items) && !["map", "ai", "rivals"].includes(c.kind) && analysis.sections?.find((x) => x.topic === CHART_KINDS[c.kind]), cells = s?.table ? s.table.rows.flat().map((x) => String(x).trim()) : null; return Boolean(cells) && c.items.every((it) => cells.includes(String(it?.value).trim())); };
  const chartSpecs = (Array.isArray(chartsAll) ? chartsAll : []).map((c) => (inTable(c) ? null : c));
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
  const full = fullPages(analysis.sections), needs = minPagesFor(gatheredStations);
  if (full < needs) stop("STOP: too little for a client's report: " + full + " analysis page(s) at least half full (it needs " + needs + "); the run stays an internal draft");
  // ---- who comes up, and what people type: the program's own two tables (lib-program-tables.mjs) take the place of the writer's part about the same thing, words and all; a part the writer left out is added
  const made = programTables({ pewp });
  for (const topic of ["search", "demand"]) {
    const m = made[topic]; if (!m || !WRITER_TOPICS.includes(topic)) continue;
    let i = analysis.sections.findIndex((s) => s.topic === topic); if (i < 0) i = analysis.sections.push({ topic }) - 1;
    const at = "$.sections[" + i + "]"; let k = 0;
    for (const key of [...byAt.keys()]) if (key.startsWith(at + ".")) byAt.delete(key);
    now.rows = now.rows.filter((r) => !String(r.at).startsWith(at + "."));
    const put = (where, c) => {
      if (!c.values.length) return c.text;
      const row = { at: at + where, pointer: "program:" + topic + "-" + ++k, value: c.text, file: c.values[0].file, where: c.values.map((v) => v.path).join(" + "), measured: gen, ...(m.read ? { read: m.read } : {}), ...(m.count ? { count: m.count } : {}) };
      byAt.set(row.at + "\u0001" + row.pointer, row); now.rows.push(row); return "{{" + row.pointer + "}}";
    };
    const words = (f) => ({ topic, title: f(".title", m.title), lede: f(".lede", m.lede), table: { columns: m.columns.map((c, j) => f(".table.columns[" + j + "]", c)), rows: m.rows.map((r, j) => r.cells.map((c, x) => f(".table.rows[" + j + "][" + x + "]", c))), bars: m.bars, you: m.rows.map((r) => r.you) }, points: m.points.map((c, j) => f(".points[" + j + "]", c)) });
    analysis.sections[i] = words(put); checked.sections[i] = words((_, c) => (/^\d+$/.test(c.text) ? fmt(Number(c.text)) : c.text));
    chartSpecs.forEach((c, j) => { if (c && CHART_KINDS[c.kind] === topic) chartSpecs[j] = null; });
  }
  // a line under a table or a drawing that only says two or more of its numbers again is left out
  analysis.sections.forEach((s, i) => {
    const c = checked.sections[i], at = "$.sections[" + i + "].points[", held = new Set([...(c.table?.rows || []).flat(), ...(checked.charts || []).flatMap((x, k) => (chartSpecs[k] && CHART_KINDS[x?.kind] === s.topic ? x.items.map((y) => y.value) : []))].map((x) => String(x).replace(/,/g, "")));
    const keep = s.points.map((_, j) => j).filter((j) => { const n = String(c.points[j]).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []; return !(n.length > 1 && n.every((x) => held.has(x))); });
    if (!held.size || keep.length === s.points.length) return;
    keep.forEach((j, n) => { if (j !== n) for (const [key, r] of [...byAt]) if (key.startsWith(at + j + "]")) byAt.set(at + n + "]" + key.slice((at + j + "]").length), r); });
    s.points = keep.map((j) => s.points[j]); c.points = keep.map((j) => c.points[j]);
  });
  const packed = layOut(analysis.sections, chartSpecs, checked.sections), printed = packed.length;

  // ---- the pages
  const sheet = [], seen = new Set();
  let page = 0;
  const add = (row) => { const k = row.join("\u0001"); if (!seen.has(k)) { seen.add(k); sheet.push(row); } };
  // F: a text of the analysis with each pointer filled from its sheet row (a number through fmt, a text as it is), everything escaped; one sheet row for each pointer
  const F = (s, at, as = null) => String(s).split(/(\{\{[^{}]*\}\}|\{place:[^{}]*\})/).map((part) => {
    const m = /^(?:\{\{([^{}]*)\}\}|\{(place:[^{}]*)\})$/.exec(part);
    if (!m) return esc(part);
    const r = byAt.get(at + "\u0001" + (m[1] ?? m[2]));
    if (!r) return stop("STOP: the sheet has no row for " + (m[1] ?? m[2]) + " at " + at);
    const v = String(r.value), printed = as ? as(v) : plain(r.shown ?? (String(Number(v)) === v ? fmt(Number(v)) : v)).replace(/^([\d.,]+) s$/, "$1 seconds");   // a time is said in words
    add([page, at, printed, r.file, r.where, v, r.measured, "RUN"]);
    return esc(printed); // @value
  }).join("");
  const rh = () => '<div class="rh"><span class="nm">' + F(analysis.business, "$.business") + "</span><span>" + title + ", " + esc(MONTH) + "</span></div>";
  const rf = (n) => '<div class="rf"><span>Prepared by Omnikom</span><b>' + n + " / @@TOTAL@@</b></div>";
  // a page with little on it (under half of a page's lines) has more air and larger drawings, never larger text: class roomy on its inner div (the section keeps class="pg": the page gate of client-copy-gates.mjs counts only that exact form)
  const sheetPage = (n, inner, lines, set = "") => { page = n; return '<section class="pg" id="p' + n + '">' + rh() + '<div class="in' + (set ? " " + set : "") + (lines !== undefined && lines < HALF_LINES ? " roomy" : "") + '">' + inner + "</div>" + rf(n) + "</section>"; };
  const head = (label, h, lede) => '<div class="shead"><div class="label">' + label + "</div></div><h2>" + h + "</h2>" + (lede ? '<p class="lede">' + lede + "</p>" : "");
  const { numbers, have, back, sections, plan } = analysis;
  const title = titleOf(sections.map((s) => s.topic)), topicsOf = writerTopicsOf(profile), evidence = Object.fromEntries(fixes.map((f) => [f.id, f.evidence]));
  const all = [];

  // ---- what every page is set with
  // a label is a line of its own: it ends with a full stop, so that "... on your home page" and the figure after it never read as a page of this report
  const line = (s, at) => { const t = F(s, at); return /[\w)"']$/.test(t) ? t + "." : t; };
  // a figure with the small words after it: "3 of 20", "6.8 seconds", "13.8 s"
  const figure = (html) => html.replace(/^([\d.,]+%?) (.+)$/, "$1<small> $2</small>");
  const marksOf = (part, cls = "") => (part && part.n < part.all && part.all <= 60 ? '<span class="marks' + cls + '">' + Array.from({ length: part.all }, (_, i) => (i < part.n ? '<i class="on"></i>' : "<i></i>")).join("") + "</span>" : part && part.n < part.all ? '<span class="track"><i style="width:' + Math.round((part.n / part.all) * 1000) / 10 + '%"></i></span>' : "");
  // the values of a text, without a row on the sheet: to choose by, never to print
  const rowAt = (ptr, at) => byAt.get(at + "\u0001" + ptr), valueOf = (s, at) => String(s).replace(MARK, (_, a, b) => { const r = rowAt(a ?? b, at), v = String(r?.value ?? ""); return plain(r?.shown ?? (String(Number(v)) === v ? fmt(Number(v)) : v)); });
  const rowsIn = (s, at) => [...String(s).matchAll(MARK)].map((m) => rowAt(m[1] ?? m[2], at)).filter(Boolean), sameRow = (a, b) => Boolean(a && b && a.file === b.file && a.where === b.where);
  // a sentence that gives up its figure: "Pages on your site: 9." and "2 of 9 pages have ..." are printed as the figure and the words beside it, so that nothing is said twice; any other sentence is printed as it stands
  const COUNT = "(?:\\{\\{[^{}]*\\}\\}\\s+of\\s+)?\\{\\{[^{}]*\\}\\}%?", TAIL = new RegExp("^([\\s\\S]*\\S):\\s*(" + COUNT + ")\\s*\\.?$"), FRONT = new RegExp("^(" + COUNT + ")\\s+(\\S[\\s\\S]*)$");
  const isFigure = (t) => FIGURE.test(t) || Boolean(partOf(t));
  const split = (s, at) => {
    for (const [re, f, t] of [[TAIL, 2, 1], [FRONT, 1, 2]]) { const m = re.exec(s); if (m && isFigure(valueOf(m[f], at))) return { figure: m[f], text: m[t], part: partOf(valueOf(m[f], at)) }; }
    return { figure: "", text: s, part: null };
  };
  // a sentence that begins with a word of the run ("water heater repair is searched ...") is printed with a capital, by the style only; a name like iFixit keeps its own
  const said = (html) => "<span" + (/^[a-z]+(?=[\s,.-])/.test(html) ? ' class="up"' : "") + ">" + html + "</span>";
  // the strongest rival on the same measure as a figure of the client: from the chart or the table of this report that holds the figure on the client's own row. Null when there is none
  const ME = valueOf(analysis.business, "$.business");
  const against = (value, at) => {
    const mine = rowsIn(value, at); if (mine.length !== 1 || figOf(valueOf("{{" + mine[0].pointer + "}}", at)) === null) return null;
    const best = (rows, slow) => rows.filter((r) => figOf(r.shown) !== null).sort((a, b) => (slow ? 1 : -1) * (figOf(a.shown) - figOf(b.shown)))[0], own = figOf(valueOf("{{" + mine[0].pointer + "}}", at)), done = (r, slow) => (r ? { ...r, slow, share: slow || !own ? 0 : own / Math.max(own, figOf(r.shown)), wide: slow ? 0 : figOf(r.shown) / Math.max(own, figOf(r.shown)) } : null);
    for (const [i, c] of (Array.isArray(chartSpecs) ? chartSpecs : []).entries()) {
      if (c?.kind !== "rivals" || !Array.isArray(c.items)) continue;
      const it = (j, k) => ({ s: c.items[j][k], at: "$.charts[" + i + "].items[" + j + "]." + k }), me = c.items.findIndex((x, j) => x.you === true && sameRow(rowsIn(it(j, "value").s, it(j, "value").at)[0], mine[0]));
      if (me >= 0) return done(best(c.items.map((x, j) => ({ name: it(j, "label"), value: it(j, "value"), shown: valueOf(x.value, it(j, "value").at), me: j === me })).filter((r) => !r.me), false), false);
    }
    for (const [i, s] of sections.entries()) {
      if (!s.table) continue;
      const it = (j, k) => ({ s: s.table.rows[j][k], at: "$.sections[" + i + "].table.rows[" + j + "][" + k + "]" }), me = s.table.rows.findIndex((r, j) => valueOf(r[0], it(j, 0).at) === ME);
      const k = me < 0 ? -1 : s.table.rows[me].findIndex((c, x) => x > 0 && sameRow(rowsIn(c, it(me, x).at)[0], mine[0]));
      if (k > 0) { const slow = SLOW.test(valueOf(s.table.columns[k], "$.sections[" + i + "].table.columns[" + k + "]")); return done(best(s.table.rows.map((r, j) => ({ name: it(j, 0), value: it(j, k), shown: valueOf(r[k], it(j, k).at), me: j === me })).filter((r) => !r.me), slow), slow); }
    }
    return null;
  };
  // the figure of the client and the rival's as two bars (the client's in lime), the rival named with his figure in the same words; where more is worse, no bar
  const beside = (value, at, bars = true) => {
    const r = against(value, at); if (!r) return "";
    const theirs = String(value).replace(MARK, () => "\u0002").split("\u0002").map(esc).join(F(r.value.s, r.value.at));
    return '<div class="vs">' + (bars && r.share ? '<i class="me" style="width:' + Math.round(r.share * 1000) / 10 + '%"></i><i style="width:' + Math.round(r.wide * 1000) / 10 + '%"></i>' : "") + "<p><span>" + F(r.name.s, r.name.at) + "</span> <b>" + theirs + "</b></p></div>";
  };
  // ---- what the program says itself (HEAD, 2026-12-23): the writer may not say how a business is found, so page 1 opens with the program's own facts (lib-program-lines.mjs) and the plan is the list of
  // actions.json in its order (actions.mjs). Without them the report is the writer's alone, as before
  const program = programLines({ pewp, profile }) || {}, told = (program.summary || []).filter((f) => isText(f?.text) && f.values?.length), front = told.filter((f) => isText(f.headline) && isText(f.figure?.value) && isText(f.figure?.label));
  const T = (text, what, f) => { const s = plain(String(text)); add([page, what, s, f.values[0].file, f.values.map((v) => v.path).join("; "), f.values.map((v) => (v.value !== null && typeof v.value === "object" ? JSON.stringify(v.value) : String(v.value))).join("; "), gen, "RUN"]); return esc(s); };
  const bigOf = (text, what, f) => T(String(text).replace(/ s$/, " seconds"), what, f).replace(/^(about )?([\d.,]+%?)( .+)?$/, (_, a, n, rest) => (a ? "<small>" + a + "</small>" : "") + n + (rest ? "<small>" + rest + "</small>" : ""));
  const fileOf = (f) => String(f.values[0].file), TOPIC_OF = { "research/bing.json": ["demand"], "research/web-rivals.json": ["search", "rivals"], "authority.json": ["standing", "rivals"] };
  const pageOfFact = (f) => {
    if (/^plan\//.test(fileOf(f))) return String(3 + packed.length);
    for (const topic of TOPIC_OF[fileOf(f)] || (/^local\//.test(fileOf(f)) ? ["local"] : ["site"])) { const i = sections.findIndex((s) => s.topic === topic); if (i >= 0) return String(3 + packed.findIndex((pg) => pg.sections.includes(i))); }
    return "";
  };
  const seeFact = (f) => { const n = pageOfFact(f); if (n) add([page, "the page that shows more of a fact", n, "writer.answer.json", "the page its part is printed on", n, "(not dated)", "STANDARD COPY"]); return n ? '<span class="see">Page ' + n + "</span>" : ""; };
  // a line of the writer that says a fact of the program again (the same number and two of the same words) is left out
  const wordsIn = (s) => new Set(String(s).toLowerCase().match(/[a-z]{5,}/g) || []), numsIn = (s) => new Set(String(s).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
  const again = (s) => told.some((f) => { const n = numsIn(f.text), w = wordsIn(f.text), low = String(s).toLowerCase(); if ([...(f.headline + " " + f.text).matchAll(/"([^"]{4,})"/g)].some((m) => low.includes(m[1].toLowerCase()))) return true; return [...numsIn(s)].some((x) => n.has(x)) && [...wordsIn(s)].filter((x) => w.has(x)).length >= 2; });
  let acts = null; try { acts = JSON.parse(fs.readFileSync(path.join(pewp, "actions.json"), "utf8")).actions; } catch { /* none: the writer's own rows */ }
  const named = (p) => !/^(top-page|other-pages)$/.test(p.fix) || (isText(fixById.get(p.fix).fixByPhrases) && Boolean(phrasedFix(fixById.get(p.fix).fixByPhrases, pewp)));   // a row that builds pages and names none of them is not printed
  const fixRows = Array.isArray(acts) && acts.length ? acts.flatMap((a, k) => { const i = a.fix ? plan.findIndex((p) => p.fix === a.fix) : -1; return a.required ? [{ a, k, i, p: null }] : i >= 0 && named(plan[i]) ? [{ a: null, k, i, p: plan[i] }] : []; }).slice(0, WRITER_MAX_PLAN) : plan.map((p, i) => ({ a: null, k: -1, i, p }));
  const planTitle = fixRows.length === 1 ? "The fix to make first" : fixRows.length + (fixRows.length > 3 ? " fixes: start with the first three" : " fixes, in this order");
  const NO_UNIT = /^(?:and|or|in|on|of|for|to|from|with|that|when|at|by|as|is|are|than|but|times|before|after|until|while)$/i, unitOf = (rest) => { const u = /^\s+((?:different|separate|other|own|new)\s+[A-Za-z]+|[A-Za-z]+)/.exec(rest)?.[1] || ""; return NO_UNIT.test(u) ? "" : u; };
  // the first figure of a sentence that has a rival's beside it, drawn (bars: only when both can stand as bars)
  const drawnBeside = (s, at, bars = false) => { for (const m of String(s).matchAll(/\{\{[^{}]*\}\}/g)) { const r = against(m[0], at), u = unitOf(s.slice(m.index + m[0].length)); if (r && (!bars || r.share)) return beside(m[0] + (u ? " " + u : ""), at); } return ""; };
  // the page of this report that shows what a sentence rests on: the section that prints the most of its figures (then of its names); without one, the section about the same kind of source
  const holds = sections.map((s, i) => [[s, "$.sections[" + i + "]"], ...(Array.isArray(chartSpecs) ? chartSpecs : []).flatMap((c, k) => (CHART_KINDS[c?.kind] === s.topic ? [[c, "$.charts[" + k + "]"]] : []))].flatMap(([v, at]) => pointersOf(v, at)).map(([at, ptr]) => rowAt(ptr, at)).filter(Boolean));
  const sectionFor = (s, at, fix) => {
    const want = rowsIn(s, at), points = holds.map((rows) => want.reduce((n, w) => n + (rows.some((r) => sameRow(r, w)) ? (figOf(w.shown ?? w.value) !== null ? 10 : 1) : 0), 0)), top = Math.max(...points), by = planSection({ why: s, fix }, sections, evidence, topicsOf);
    return top > 0 && !(by >= 0 && points[by] === top) ? points.indexOf(top) : by;
  };
  const pageOfSection = (si) => (si < 0 ? "" : String(3 + packed.findIndex((pg) => pg.sections.includes(si))));
  // the numbers of the cover: the first that is the client's own leads (what the market searches for is not a result of his); the last page reports against the same
  const market = (x, i) => { const t = rowsIn(x.value, "$.numbers[" + i + "].value").flatMap((r) => topicsOf[r.file] || []); return t.length > 0 && t.every((k) => k === "demand" || k === "rivals"); };
  const order = numbers.map((_, i) => i), mineFirst = order.find((i) => !market(numbers[i], i)) ?? 0;

  page = 1;
  add([1, "month of the audit", MONTH, "profile.json", "generatedAt", gen, gen, "RUN"]);
  const nAt = (i, k) => "$.numbers[" + i + "]." + k, heroText = valueOf(numbers[mineFirst].value, nAt(mineFirst, "value")), heroPart = partOf(heroText), long = !/^[\d.,]+%?( |$)/.test(heroText) || heroText.replace(/ .*$/, "").length > 9;
  const own1 = front[0], hero = own1 ? bigOf(own1.figure.value, "program, the figure of page 1", own1) : figure(F(numbers[mineFirst].value, nAt(mineFirst, "value")));
  const more = own1 ? front.slice(1, 3) : [], left = order.filter((i) => (own1 ? more.length < 2 && !again(valueOf(numbers[i].value, nAt(i, "value")) + " " + valueOf(numbers[i].label, nAt(i, "label"))) : i !== mineFirst)).slice(0, own1 ? 2 - more.length : undefined), restN = more.length + left.length;
  const rest = more.map((f) => '<div class="num"><b>' + bigOf(f.figure.value, "program, a figure of page 1", f) + "</b><span>" + T(f.headline, "program, a line of page 1", f) + "</span></div>").join("") + left.map((i) => '<div class="num"><b>' + figure(F(numbers[i].value, nAt(i, "value"))) + "</b><span>" + line(numbers[i].label, nAt(i, "label")) + "</span>" + beside(numbers[i].value, nAt(i, "value")) + "</div>").join("");
  all.push('<section class="cover" id="p1">\n<div class="cv"><img class="logo" src="' + logoUrl + '" alt="Omnikom">\n<div class="title"><p class="who">' + F(analysis.business, "$.business") + '</p><h1>' + title + '</h1><p class="when">' + esc(MONTH) + "</p></div>\n" +
    '<div class="panel"><p class="caps">What we found</p><p class="lead">' + (own1 ? T(own1.headline, "program, the headline of page 1", own1) : F(analysis.verdict, "$.verdict")) + '</p><div class="hero' + (!own1 && long ? " word" : "") + '"><b>' + hero + '</b><span class="l">' + (own1 ? T(own1.figure.label, "program, the line beside the figure of page 1", own1) : line(numbers[mineFirst].label, nAt(mineFirst, "label"))) + "</span></div>" + (own1 ? marksOf(partOf(own1.figure.value), " big") : marksOf(heroPart, " big") || beside(numbers[mineFirst].value, nAt(mineFirst, "value"))) + "</div>\n" + (rest ? '<div class="nums' + (restN === 1 ? " single" : "") + '">' + rest + "</div>\n" : "") + "</div></section>");

  page = 2;   // the rows of the summary page are page 2 also when no line of "have" sets it
  // the first thing that holds the client back is the headline, with its drawing; the others and what works stand under it, a ruled row each, every finding with the page that shows it
  const see = (s, at, what) => { const n = pageOfSection(sectionFor(s, at)); if (n) add([2, what + ", page", n, "writer.answer.json", "the page that prints its figures", n, "(not dated)", "STANDARD COPY"]); return n ? '<span class="see">Page ' + n + "</span>" : ""; };
  const backAt = (i) => "$.back[" + i + "]", lead = !told.length && valueOf(back[0], backAt(0)).length <= 130, others = told.length ? back.map((b, i) => [b, i]).filter(([b, i]) => !again(valueOf(b, backAt(i)))).slice(0, Math.max(0, (have.length > 2 ? 4 : 5) - told.length)) : back.map((b, i) => [b, i]).slice(lead ? 1 : 0);
  const COUNTED = ["", "One thing holds", "Two things hold", "Three things hold", "Four things hold", "Five things hold", "Six things hold"], found = told.length + others.length;
  const drawn = () => { const p = /\{\{[^{}]*\}\}\s+of\s+\{\{[^{}]*\}\}/.exec(back[0]), part = p && partOf(valueOf(p[0], backAt(0))); if (part) return marksOf(part, " big"); return drawnBeside(back[0], backAt(0), true); };
  const drawing = lead ? drawn() : "";
  const haveHtml = have.length > 0 ? '<h3>What you already have going for you</h3><ul class="have" style="--n:' + have.length + '">' + have.map((h, i) => { const at = "$.have[" + i + "]", v = valueOf(h.value, at + ".value"), cut = TAIL.exec(h.text), same = Boolean(cut) && sameRow(rowsIn(cut[2], at + ".text")[0], rowsIn(h.value, at + ".value")[0]), nil = same && figOf(v) === 0, front = FRONT.exec(h.text), twice = Boolean(front) && valueOf(front[1], at + ".text") === v, text = same && !nil ? cut[1] : twice ? front[2] : h.text; const lot = v.length > 11 && /^(\d[\d,.]*(?: of \d[\d,.]*)?) (\D.+)$/.exec(v); if (lot && /^\{\{[^{}]*\}\}$/.test(h.value)) return "<li><b>" + figure(F(h.value, at + ".value", () => lot[1])) + "</b><span>" + F(h.value, at + ".value", () => lot[2].charAt(0).toUpperCase() + lot[2].slice(1) + ". ") + line(text, at + ".text") + "</span></li>"; return "<li" + (v.length > 11 ? ' class="w"' : "") + "><b>" + (nil ? "" : figure(F(h.value, at + ".value"))) + "</b><span>" + line(text, at + ".text") + "</span></li>"; }).join("") + "</ul>" : "";
  const backHtml = '<ol class="back' + (told.length ? " own" : "") + '" style="--n:' + (told.length + others.length) + '">' + told.map((f, k) => '<li><b class="i">' + (k + 1) + "</b><span>" + T(f.text, "program, fact " + (k + 1), f) + (f.figure ? marksOf(partOf(f.figure.value)) : "") + "</span>" + seeFact(f) + "</li>").join("") + others.map(([b, i], k) => { const n = told.length ? told.length + k + 1 : i + 1; return '<li><b class="i">' + n + "</b><span>" + F(b, backAt(i)) + "</span>" + see(b, backAt(i), "finding " + n) + "</li>"; }).join("") + "</ol>";
  Array.from({ length: Math.max(back.length, found) }, (_, i) => add([2, "number of the finding", String(i + 1), "writer.answer.json", "back[" + i + "]", String(i + 1), "(not dated)", "STANDARD COPY"]));
  // when the findings leave room for it: the pages that follow, each with its own headline
  const listOf = (every) => packed.flatMap((pg, n) => (every ? pg.sections : pg.sections.slice(0, 1)).map((i) => [i, String(3 + n)]));   // the headline of every section, or of every page when that is too much
  const filled = (lead ? linesAt(valueOf(back[0], backAt(0)), 470, 24, 0.55) * 28.4 + 52 : 28.4) + [[...told.map((f) => linesAt(f.text, 330, 14) * 19.4 + 34), ...others.map(([b, i]) => linesAt(valueOf(b, backAt(i)), 330, 14) * 19.4 + 34)], have.map((h, i) => linesAt(valueOf(h.text, "$.have[" + i + "].text"), 380, 14) * 19.4 + 34)].reduce((n, rows) => n + (rows.length ? 47 + rows.reduce((a, b) => a + b, 0) : 0), 0);
  const list = [listOf(true), listOf(false)].find((l) => filled + 47 + (l.length + 2) * 27 <= ROOM);
  const pagesHtml = !list ? "" : '<h3>The pages that follow</h3><ul class="toc" style="--n:' + (list.length + 2) + '">' + list.map(([i, n]) => [F(sections[i].title, "$.sections[" + i + "].title"), n]).concat([[planTitle, String(3 + packed.length)], ["How Omnikom works", String(4 + packed.length)]]).map(([t, n]) => { add([2, "the pages that follow", n, "writer.answer.json", "the page the headline is printed on", n, "(not dated)", "STANDARD COPY"]); return "<li><span>" + t + '</span><span class="see">Page ' + n + "</span></li>"; }).join("") + "</ul>";
  all.push(sheetPage(2, head("Summary", lead ? F(back[0], backAt(0)) : told.length ? (COUNTED[found] || found + " things hold") + " you back" : "What holds you back today", "") + (!lead ? "" : drawing ? '<div class="opener"><b class="i">1</b><div>' + drawing + "</div>" + see(back[0], backAt(0), "finding 1") + "</div>" : '<p class="lede">' + see(back[0], backAt(0), "finding 1") + "</p>") +
    (told.length ? "<h3>" + (found > 1 ? "The biggest first" : "What we found") + "</h3>" + backHtml : others.length ? "<h3>" + (lead ? "What else holds you back" : "What holds you back") + "</h3>" + backHtml : "") + haveHtml + pagesHtml + readAt(...(told.length ? others.map(([, i]) => backAt(i)) : ["$.back"]), "$.have") + (program.notRead?.[0]?.values?.length ? '<p class="readat">' + T(program.notRead[0].text, "program, what this report does not hold", program.notRead[0]) + "</p>" : ""), 3 + 3 * have.length + 2 * found));

  // ---- the analysis pages
  // the figures of the client in the first line of a section (never a rival's, never how much we read), large, each with the word that follows it, and the strongest rival's beside them
  const LEDE = "\u0001lede\u0001";
  const heroOf = (s, at, first) => {
    const found = [...String(s.lede).matchAll(new RegExp("(" + COUNT + ")", "g"))].map((m) => ({ s: m[1], unit: unitOf(s.lede.slice(m.index + m[1].length)), v: valueOf(m[1], at), ours: /\bwe\b[^.,]*$/i.test(s.lede.slice(0, m.index)) || /^\s+\w+ we (?:read|checked|looked)/i.test(s.lede.slice(m.index + m[1].length)) })).filter((x) => isFigure(x.v) && (!x.ours || partOf(x.v)) && !rowsIn(x.s, at).some((r) => (topicsOf[r.file] || []).includes("rivals"))).slice(0, 2);
    if (!found.length) return "";
    const part = found.map((x) => partOf(x.v)).find(Boolean), shown = part ? [found.find((x) => partOf(x.v))] : found;
    const drawings = shown.map((x) => (first && !part ? beside(x.s + (x.unit ? " " + x.unit : ""), at) : ""));
    const bare = !part && !drawings.some(Boolean);   // a figure with nothing to draw stands beside the line it comes from
    return '<div class="hero' + (shown.length > 1 ? " two" : "") + (bare ? " bare" : "") + '">' + shown.map((x, k) => "<div><b>" + figure(F(x.s, at)) + (part || !x.unit ? "" : "<small> " + esc(x.unit) + "</small>") + "</b>" + drawings[k] + "</div>").join("") + (part ? marksOf(part, first ? " big" : "") : "") + (bare && first && shown.length === 1 ? LEDE : "") + "</div>";
  };
  const pointsOf = (s, at, facts, cls) => '<ul class="pts' + (facts ? " facts" : "") + cls + '" style="--n:' + s.points.length + '">' + s.points.map((p, j) => { const a = at + ".points[" + j + "]", x = facts ? split(p, a) : { figure: "", text: p }; return "<li" + (facts && !x.figure ? ' class="t"' : "") + ">" + (x.figure ? '<b class="n">' + figure(F(x.figure, a)) + "</b>" + marksOf(x.part) : "") + said(line(x.text, a)) + (x.figure && !x.part && / rows$/.test(cls) ? beside(x.figure, a) : "") + "</li>"; }).join("") + "</ul>";
  // a table: the business's own row marked; one column of counts drawn as bars, the longest first (ladder), the other figures as they are; a rating has as many decimals as the finest of its column
  const own = (topic) => topic === "reviews";   // the rows of the ratings are the client's own when no row names a business
  const tableOf = (s, at, bars, first) => {
    const cellAt = (j, k) => at + ".table.rows[" + j + "][" + k + "]", v = s.table.rows.map((r, j) => r.map((c, k) => valueOf(c, cellAt(j, k)))), heads = s.table.columns.map((c, k) => F(c, at + ".table.columns[" + k + "]"));
    const deep = heads.map((h, k) => (/rating|score|stars/i.test(h) && v.every((r) => figOf(r[k]) !== null) ? Math.max(...v.map((r) => (r[k].split(".")[1] || "").length)) : 0)), mine = v.map((r, j) => (s.table.you ? s.table.you[j] : r[0] === ME)), named = mine.some(Boolean);
    const most = bars > 0 ? Math.max(1, ...v.map((r) => figOf(r[bars]))) : 1, rows = v.map((_, j) => j); if (bars > 0) rows.sort((a, b) => figOf(v[b][bars]) - figOf(v[a][bars]) || a - b);
    const one = (j, k) => {
      const t = F(s.table.rows[j][k], cellAt(j, k), deep[k] ? (x) => Number(x).toFixed(deep[k]) : k === 0 && IS_PATH.test(v[j][k]) ? pageLabel : null);
      if (k === bars) { const w = Math.round((figOf(v[j][k]) / most) * 1000) / 10; return '<div class="bar">' + (w > 0 ? '<i style="--w:' + w / 100 + '"></i>' : "") + '<b class="v">' + t + "</b></div>"; }
      return k > 0 && figOf(v[j][k]) !== null ? '<b class="v">' + t + "</b>" : /\bpages?$/i.test(t) ? t + ":" : t;   // "Text on the home page: 212" is no page of this report
    };
    return '<div class="tb" style="--x:' + Math.round(22 + (bars > 0 ? s.table.rows.length * (first ? (v.length < 6 ? 72 : 60) : 44) : rowsHigh(v, s.table.columns).reduce((a, b) => a + b + 11, 0))) + 'pt"><table class="grid' + (bars > 0 ? " ladder" : "") + '"><tr>' + heads.map((h, k) => "<th" + (k > 0 && k !== bars && v.every((r) => figOf(r[k]) !== null) ? ' class="r"' : k === bars ? ' class="b"' : "") + ">" + h + "</th>").join("") + "</tr>" + rows.map((j) => "<tr" + (mine[j] ? ' class="you"' : !named && bars > 0 && own(s.topic) ? ' class="yours"' : "") + ">" + v[j].map((_, k) => "<td" + (k > 0 && k !== bars && v.every((r) => figOf(r[k]) !== null) ? ' class="r"' : "") + ">" + one(j, k) + "</td>").join("") + "</tr>").join("") + "</table></div>";
  };
  const chartFor = (s) => (Array.isArray(chartSpecs) ? chartSpecs : []).find((c) => isObj(c) && Array.isArray(c.items) && CHART_KINDS[c.kind] === s.topic);
  // a section under its title: its hero or its drawing across the page, its table, then its points; each part stands between its least and its greatest height (the style), so that a page with room has larger drawings
  const bodyOf = (s, i, first, open) => {
    const at = "$.sections[" + i + "]", vals = checked.sections[i], chart = chartFor(s), f = formOf(vals, chart, joins(s, chart), first), n = s.points.length, corner = chart?.kind === "map" && cornerFits(vals.points);
    const pts = pointsOf(s, at, f.facts, open && !corner ? (first && !chart && !s.table ? " large" : "") + " rows" : " c" + columnsOf(f.facts, n));
    const inner = (f.hero ? heroOf(s, at + ".lede", first) : "") + (chart ? '<div class="fig' + (first ? " lead" : "") + '" data-fig="' + chart.kind + '"></div>' : "") + (corner ? '<div class="corner">' + pts + "</div>" : "") + (f.table ? tableOf(s, at, f.table === "ladder" ? f.bars : -1, first) : "") + (corner ? "" : pts);
    return '<div class="body' + (first ? " lead" : "") + (chart?.kind === "map" ? " map" : "") + '">' + inner + "</div>" + readAt(at + ".");
  };
  const notes = [];
  packed.forEach((pg, n) => {
    page = 3 + n;
    const tight = pg.high > ROOM ? "dense" : "";   // less air, the same sizes of text
    all.push(sheetPage(page, pg.sections.map((i, k) => {
      const s = sections[i], at = "$.sections[" + i + "]", large = k === 0 || (pg.open && formOf(checked.sections[i], chartFor(s), joins(s, chartFor(s)), false).words);
      const label = labelAt(i), told = valueOf(s.title, at + ".title").toLowerCase() === label.toLowerCase();   // a title that says the label's words is printed once
      const lede = s.lede ? '<p class="lede">' + F(s.lede, at + ".lede") + "</p>" : "", body = bodyOf(s, i, large, pg.open);
      return '<div class="shead' + (!k ? "" : large ? " also" : " next") + '">' + (told ? "" : '<div class="label">' + label + "</div>") + "</div><h2>" + F(s.title, at + ".title") + "</h2>" + (body.includes(LEDE) ? body.replace(LEDE, () => lede) : lede + body);
    }).join(""), pg.sections.length === 1 ? pg.lines : undefined, tight));
    if (pg.high > DENSE) notes.push("page " + page + " may run off the sheet (" + pg.high + " of " + DENSE + " points): look at it before it goes out");
    if (pg.lines < HALF_LINES) notes.push("page " + page + " is under half full (" + pg.lines + " of 40 lines)");
  });

  const drawnAlready = (si, k) => { const s = checked.sections[si], c = (checked.charts || []).find((x) => x && CHART_KINDS[x.kind] === s.topic), by = new Map((c?.items || []).map((x) => [String(x.label), String(x.value)])); return s.table.rows.length > 0 && s.table.rows.every((r) => by.get(String(r[0])) === String(r[k])); };
  const cellsFor = (si, j, n) => { page = n; const s = sections[si], at = "$.sections[" + si + "].table.", shown = s.table.columns.map((_, k) => k).filter((k) => k > 0 && !drawnAlready(si, k)); return shown.map((k) => decoded(j < 0 ? F(s.table.columns[k], at + "columns[" + k + "]") : F(s.table.rows[j][k], at + "rows[" + j + "][" + k + "]"))); };
  withCharts(all, packed, sections, chartSpecs, checked, byAt, add, now.list, { us: inTheUS(pewp), pewp, cells: cellsFor, heads: (si, n) => cellsFor(si, -1, n) });

  page = 3 + printed;
  // the plan: the first three stand out, the figure of their reason large; a short plan is set as tall rows, a long one as a table
  const tall = fixRows.length <= 6, reasonFigure = (why, at) => { const m = [...String(why).matchAll(new RegExp(COUNT, "g"))].map((x) => x[0]).filter((x) => isFigure(valueOf(x, at))), x = m.find((y) => !rowsIn(y, at).some((r) => (topicsOf[r.file] || []).includes("rivals"))) ?? m[0]; if (!x) return ""; const unit = unitOf(String(why).slice(String(why).indexOf(x) + x.length)); return '<b class="n">' + figure(F(x, at)) + (unit && !partOf(valueOf(x, at)) ? "<small> " + unit + "</small>" : "") + "</b> "; };
  const reasonDrawn = (why, at) => { const part = [...String(why).matchAll(new RegExp(COUNT, "g"))].map((x) => partOf(valueOf(x[0], at))).find(Boolean); return part ? marksOf(part) : drawnBeside(why, at); };
  const planRows = fixRows.map(({ a, k, i: pi, p }, i) => {
    const row = (what, why, who, from) => "<tr" + (i === 0 ? ' class="first"' : "") + "><td>" + (i + 1) + "</td><td>" + esc(what) + "</td><td>" + why + "</td><td>" + esc(who) + "</td><td" + (from ? "" : ' class="nil"') + ">" + from + "</td></tr>";
    if (a) {   // an action the program names itself: what, why and who in its own words, the figure of its reason large
      for (const key of ["do", "why"]) add([page, "plan row " + a.id + (key === "why" ? ", why" : ""), a[key], "actions.json", "actions[" + k + "]." + key, a[key], "(not dated)", "RUN"]);
      const m = isText(a.figure) ? [a.figure] : figureOf(a.why), topics = a.id === "links" ? ["standing", "rivals"] : /^local\//.test(String(a.fact)) ? ["local", "site"] : /^(?:plan\/|research\/bing)/.test(String(a.fact)) ? ["demand", "site"] : ["site"], at = topics.map((x) => sections.findIndex((s) => s.topic === x)).find((x) => x >= 0) ?? -1, n = at < 0 ? "" : String(3 + packed.findIndex((pg) => pg.sections.includes(at)));
      if (i < 3 && m) add([page, "plan row " + a.id + ", the figure of its reason", m[0].replace("your ", ""), "actions.json", "actions[" + k + "].why", a.why, "(not dated)", "RUN"]);   // "none of the 14 pages" is printed as "0 of 14" (omnikom.io, 2026-12-23: no print)
      if (n) add([page, "plan row " + a.id + ", see page", n, "actions.json", "the page of the part this row rests on", n, "(not dated)", "STANDARD COPY"]);
      return row(a.do, (i < 3 && m ? '<b class="n">' + figure(esc(m[0].replace("your ", ""))) + "</b> " : "") + said(esc(a.why) + "."), a.who, n);
    }
    const fx = fixById.get(p.fix), at = "$.plan[" + pi + "].why";
    const byPhrases = isText(fx.fixByPhrases) ? phrasedFix(fx.fixByPhrases, pewp) : null;
    const fixText = byPhrases || fx.fix;
    const who = fx.who;
    const from = pageOfSection(sectionFor(p.why, at, p.fix));
    if (from) add([page, "plan row " + fx.id + ", see page", from, "writer.answer.json", "the page of the section this row rests on", from, "(not dated)", "STANDARD COPY"]);
    add([page, "plan row " + fx.id, fixText, byPhrases ? "client-copy/fixes.json + phrases.json + business.json" : "client-copy/fixes.json", byPhrases ? "id=" + fx.id + " fixByPhrases" : "id=" + fx.id, fixText, "(not dated)", "STANDARD COPY"]);
    const tail = i < 3 && TAIL.exec(p.why), short = tail && isFigure(valueOf(tail[2], at)) ? tail[1] : p.why;   // "Pages with no description: 5": the figure stands over its words, once
    return "<tr" + (i === 0 ? ' class="first"' : "") + "><td>" + (i + 1) + "</td><td>" + esc(fixText) + "</td><td>" + (i < 3 ? reasonFigure(p.why, at) : "") + said(short === p.why ? F(p.why, at) : line(short, at)) + (fixRows.length <= 3 ? reasonDrawn(p.why, at) : "") + "</td><td>" + esc(who) + "</td><td>" + from + "</td></tr>";
  }).join("");
  // the numbers we report against are the client's own, each beside the strongest rival's; what the market searches for is none of them
  const against3 = order.filter((i) => !market(numbers[i], i)), mine3 = front.filter((f) => !/^(research\/bing\.json|plan\/)/.test(fileOf(f))).slice(0, 3), kept = (against3.length ? against3 : mine3.length ? [] : order).filter((i) => !again(valueOf(numbers[i].value, nAt(i, "value")) + " " + valueOf(numbers[i].label, nAt(i, "label")))).slice(0, told.length ? 3 - mine3.length : undefined), keptN = mine3.length + kept.length;
  const short = fixRows.length <= 2, repOn = () => !keptN ? "" : "<h3>The numbers we report against, as they are today</h3>" + '<div class="rep r' + keptN + '" style="--n:' + keptN + '">' + mine3.map((f) => "<div><b>" + bigOf(f.figure.value, "program, a number we report against", f) + "</b><span>" + T(f.headline, "program, what the number says", f) + "</span></div>").join("") + kept.map((i) => "<div><b>" + figure(F(numbers[i].value, nAt(i, "value"))) + "</b><span>" + line(numbers[i].label, nAt(i, "label")) + "</span>" + beside(numbers[i].value, nAt(i, "value"), short) + "</div>").join("") + "</div>"; // on the page of a plan of one or two fixes, else on the last page
  for (const n of [2, page]) add([n, "how many fixes the plan holds", String(fixRows.length), "writer.answer.json", "plan", String(fixRows.length), "(not dated)", "STANDARD COPY"]);
  all.push(sheetPage(page, head("Action plan", planTitle, "") + '<div class="planw' + (tall ? " tall" : "") + (short ? " short" : "") + '" style="--n:' + fixRows.length + '"><table class="plan"><tr><th>#</th><th>What to do</th><th>Why</th><th>Who</th><th>See page</th></tr>' + planRows + "</table></div>" + readAt(...fixRows.filter((r) => r.p).map((r) => "$.plan[" + r.i + "]")) + (short ? repOn() : ""), 3 + 3 * fixRows.length));

  // the last page: a line of what is in the draft stands only if every product book row behind it reads WORKS
  page = 4 + printed;
  const works = draftRowsWork(backing, fs.readFileSync(bookAbs, "utf8"));
  for (const k of LINE_KEYS.flat()) if (!(k in works)) stop("STOP: backing.json has no " + k);
  // a line our own product book does not fully back is left out (the report then says less, never more); the run says which, so it is seen
  const stands = LINE_KEYS.map((keys) => keys.every((k) => works[k]));
  const leftOut = LINE_KEYS.map((keys, j) => (stands[j] ? null : "left out of the last page: line " + (j + 1) + " of what is in the draft (the product book rows of " + keys.find((k) => !works[k]) + " do not all read WORKS)")).filter(Boolean);
  std.nextSteps.forEach((s, i) => add([page, "step " + (i + 1) + " title", s[1], "client-copy/how-we-work.json", "nextSteps[" + i + "]", s[1], "(not dated)", "STANDARD COPY"]));
  const steps = std.nextSteps.map((s, i) => '<li><span class="sn">' + (i + 1) + "</span><b>" + esc(s[1]) + "</b><div><p>" + esc(s[2]) + "</p>" + (i === 0 && stands.some(Boolean) ? '<ul class="draft">' + std.draftContainsPlain.filter((_, j) => stands[j]).map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul>" : "") + "</div></li>").join("");
  // the box "To go ahead" holds the go-ahead line, our one address and our two plain terms; the one address of the report is ours, as text (how-we-work.json writeTo; owner 2026-11-22, M251): no mail link, no phone, no name
  const promise = esc(std.promise.replace("{outcome}", "customers"));
  const box = '<div class="goahead"><p class="label">To go ahead</p><p class="big">' + esc(std.goAhead) + "</p>" + (isText(std.writeTo) ? '<p class="write">' + esc(std.writeTo) + "</p>" : "") + '<p class="note2"><b>Your leads are yours.</b> ' + promise + "</p></div>";
  all.push(sheetPage(page, head("How Omnikom works", "We draft your whole website, you look at it, it goes live, and for " + esc(std.nextSteps[3][1]) + " we keep it in place and report the numbers.", "") +
    '<ol class="steps">' + steps + "</ol>" + (short ? "" : repOn()) + box));

  const pages = all.length, total = String(pages);
  const spaced = all.join("\n").replace(/>(?=<(?!\/?(?:i|svg|rect|br)\b))/g, ">\n");
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + F(analysis.business, "$.business") + ": " + title + ", " + esc(MONTH) + ' (draft)</title>\n<link href="' + pathToFileURL(cssFile).href + '" rel="stylesheet"><style>' + REPORT_CSS + "</style></head><body>\n" + spaced.replace(/@@TOTAL@@/g, total) + "\n" + FIT + "\n</body></html>\n";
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
