// Usage: node analysis-check.mjs <url or profile:slug> [--analysis FILE] [--cwd DIR]
// The number guard (AB-5). The model's analysis is any JSON object (default <pewp>/analysis.json). Every TEXT value in it, at any depth, is checked; keys are not.
// A text may hold slots {{<file>#<path>}}: <file> is relative to the run's .pewp folder, <path> a field path as client-copy-data.mjs reads it (a.b[3].c).
// A slot is allowed only when <file> is a .json file named by the outputs of a step the run's profile.json calls "gathered". Refused: a digit anywhere in a
// text outside a slot, a number typed as a JSON number, a slot with no #, an empty file or path, a {{ never closed, a file that is missing or not JSON, a path
// to nothing, to null, to a list or to an object, a text longer than 200 characters, a file spelled with a backslash, a drive letter, a leading slash, . or ..
// or anything outside A-Z a-z 0-9 . _ - and /. Every refusal is listed, then "REFUSED: <n> problems; nothing was written" (exit 1) and neither output file exists.
// Passed: <pewp>/analysis.checked.json (the same JSON, each slot replaced by its value as text) and <pewp>/analysis.sheet.json (where each value came from);
// last line "ANALYSIS OK: <n> values, each from a gathered file" (exit 0). Exit 3 "BLOCKED: <what> | unblocks: <what>" when profile.json or the analysis is
// missing or not a JSON object; exit 2 usage.
// What this guard does NOT do: it calls no model and judges no sentence: it does not read what a sentence means or implies. It checks numbers and names by
// pointer, nothing else. There is no list of exempt numbers. It writes the two output files (and removes an older copy of them) and the list of the client's places.
// Places (lib-read-area.mjs): a place of the client is written only as {place:<id>}, an id of the list built from the held pages; a pointer to a place, rank or map number, a written answer
// as a source, and typed words that give the client a standing are refused. It also writes research/places.json and internal/places-left-out.json and .md.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";
import { parsePath, walk } from "./client-copy-data.mjs";
import { SITE_REPORT, SITE_REPORT_PATH, OWN_PAGES, SITE_CAUSES, siteGathered } from "./analysis-shape.mjs";
import { buildPlaces, writePlaces, printPlace, clientOf, slotProblem, saidProblem, slotWord, isPageWording, readLine, countLine } from "./lib-read-area.mjs";

const SHORT_COUNTS = "business-read/evidence.json";
const SAFE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const MAX_TEXT = 200;
const KNOWN_ABOVE = /^\.\.\/(snapshots\/[A-Za-z0-9_][A-Za-z0-9._-]*\/_site\.json|work\/checker\/\.checks\/causes\.json)$/, isKnownAbove = (rel) => KNOWN_ABOVE.test(String(rel));   // the only two places above .pewp a profile lists and a slot may use (the same line is in client-profile.mjs; test-client-profile.mjs case 16 pins both)
// a number written in words: refused unless a slot in the same text holds that number ("one" is left out: it is not used as a count)
export { isKnownAbove };   // scripts/verify.mjs reads the same two places
const NUMBER_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, million: 1000000 };
const covers = (out, file) => (out.endsWith("/") ? file.startsWith(out) : file === out);

/** Every output a step of the profile names, with whether its step is gathered. */
export function outputsOf(profile) {
  const outs = [];
  for (const st of Array.isArray(profile?.stations) ? profile.stations : []) for (const sp of Array.isArray(st?.steps) ? st.steps : []) for (const out of Array.isArray(sp?.outputs) ? sp.outputs : []) if (typeof out === "string") outs.push({ step: sp.id, out, gathered: sp.bucket === "gathered", state: sp.state });
  for (const st of Array.isArray(profile?.stations) ? profile.stations : []) for (const sp of Array.isArray(st?.steps) ? st.steps : []) for (const f of Array.isArray(sp?.jsonFiles) ? sp.jsonFiles : []) if (typeof f === "string" && isKnownAbove(f)) outs.push({ step: sp.id, out: f, gathered: sp.bucket === "gathered", state: sp.state });
  if (siteGathered(profile)) outs.push({ step: "report-live", out: SITE_REPORT, gathered: true, state: "RUN" }, { step: "own-pages", out: OWN_PAGES, gathered: true, state: "RUN" }, { step: "site-causes", out: SITE_CAUSES, gathered: true, state: "RUN" });
  return outs;
}

/** { error } or { step }: is this file name one a slot may point to. */
function fileCheck(file, outs) {
  if (file.includes("\\")) return { error: "a backslash is not allowed in the file name" };
  if (/^[A-Za-z]:/.test(file)) return { error: "a drive letter is not allowed in the file name" };
  if (file.startsWith("/")) return { error: "a leading slash is not allowed in the file name" };
  if (isKnownAbove(file) ? false : file.split("/").some((p) => p === "." || p === "..")) return { error: "a . or .. part is not allowed in the file name" };
  if (!isKnownAbove(file) && !SAFE.test(file)) return { error: "the file name has characters outside A-Z a-z 0-9 . _ - and /" };
  if (!file.endsWith(".json")) return { error: "the file is not a .json file" };
  const hit = outs.find((o) => o.gathered && covers(o.out, file));
  if (!hit) {
    const no = outs.find((o) => !o.gathered && covers(o.out, file));
    return { error: no ? "the file belongs to step " + no.step + ", which is not gathered (" + (no.state || "no state") + ")" : "the file lies under no step's outputs" };
  }
  return { step: hit.step };
}

// REPORT-ONE-PASS 6: a value as a person reads it. A time in milliseconds is printed in seconds, a web address as the site's name (and its page); every other value as it is.
const MS_KEY = /Ms$/, TIME_KEY = /^(lcp|fcp|inp|ttfb|tbt|speedIndex)(?![a-z])/, NO_TIME = /(good|poor|improvement|share|score|pct|percent|count|ratio|rating|pages|runs)$/i;
const RATIO_KEY = /^(ctr|citedShare|ourNameMentionedShare|share3)$/;   // our own files hold these as a part of one
// OWN-NUMBERS: how near a search's buyer is to buying, in words; it is our own judgement, and says so
const JUDGED = { now: "ready to buy", later: "still comparing", choosing: "still comparing", learning: "still comparing" };
export function printedForm(value, segs = []) {
  const last = segs[segs.length - 1]?.key, near = last === "near" || (last === "value" && segs[segs.length - 2]?.key === "near");
  if (near && Object.hasOwn(JUDGED, value)) return JUDGED[value] + " (our judgement)";
  const n = Number(value), keys = segs.slice(-2).map((s) => String(s.key ?? ""));
  if (value.trim() !== "" && Number.isFinite(n) && n >= 0) {
    // a name with "Ms" says its unit; a bare measure (lcpWorst) is held in milliseconds too, and a small number under it is a score or a count
    if (!NO_TIME.test(keys[keys.length - 1] || "") && (keys.some((k) => MS_KEY.test(k)) || (n >= 100 && keys.some((k) => TIME_KEY.test(k))))) return n >= 1000 ? (Math.round(n / 100) / 10).toFixed(1) + " s" : Math.round(n) + " ms";
    if (n <= 1 && keys.some((k) => RATIO_KEY.test(k))) return Number((n * 100).toFixed(n < 0.01 ? 2 : 1)) + "%";
  }
  const u = /^(?:https?:\/\/(?:www\.)?|www\.)([^\/?#\s]+)([^?#\s]*)(?:[?#]\S*)?$/i.exec(value);
  return u ? u[1] + u[2].replace(/\/+$/, "") : value;
}
// writer-truth 2: a search inside a sentence stands in quote marks
const SEARCH_KEY = /^(phrase|query|search|keyword)$/i, QUOTE = /["'\u201c\u201d\u2018\u2019]/;
/** { error } or { value, measured }: what a slot's path leads to. */
function valueOf(pewp, file, p, cache) {
  if (!cache.has(file)) {
    const abs = path.join(pewp, file);
    let c;
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) c = { error: "the file does not exist" };
    else { try { c = { json: JSON.parse(fs.readFileSync(abs, "utf8").replace(/^﻿/, "")), measured: fs.statSync(abs).mtime.toISOString() }; } catch { c = { error: "the file is not JSON" }; } }
    cache.set(file, c);
  }
  const c = cache.get(file);
  if (c.error) return c;
  const segs = parsePath(p);
  if (!segs.length) return { error: "the path names no field" };
  const v = walk(c.json, segs);
  if (v === undefined) return { error: "the path leads to nothing" };
  if (v === null) return { error: "the path leads to null" };
  if (Array.isArray(v)) return { error: "the path leads to a list, not a number or a text" };
  if (typeof v === "object") return { error: "the path leads to an object, not a number or a text" };
  if (typeof v === "boolean") return { error: "the path leads to a true or false, not a number or a text" };
  if (typeof v === "string" && v.length > MAX_TEXT) return { error: "the value is a text longer than " + MAX_TEXT + " characters" };
  return { value: String(v), measured: c.measured, segs, json: c.json };
}

const CHART_NUMBER = /^\$\.charts\[\d+\]\.items\[\d+\]\.(value|other)$/, UNIT_AGAIN = /^\s*((ms|s|seconds?|milliseconds?|per ?cent)\b|%)/i, PERCENT = /^\s*(per ?cent\b|%)/i;
/** The whole check: { problems: [{ at, what, reason }], checked, rows }. Pure but for reading the files under pewp. */
export function checkAnalysis({ pewp, profile, analysis }) {
  const outs = outputsOf(profile), cache = new Map(), problems = [], rows = [];
  const bad = (at, what, reason) => problems.push({ at, what, reason });
  // the client's places: built here from the held pages, never read from a file (REPORT-ONE-PASS)
  const list = buildPlaces({ pewp, today: profile?.generatedAt }), client = clientOf(pewp);
  const told = new Map();   // at -> what one text said, for the texts that are read together
  const PART = /\.(value|label|other|columns\[\d+\]|rows\[\d+\]\[\d+\])$|^\$\.(have\[\d+\]\.text|charts\[\d+\]\.title)$/;
  const CODE = /\.(fix|topic|kind)$/;   // an id of our own lists, never a sentence
  function text(s, at) {
    if (s.length > MAX_TEXT) bad(at, "a text of " + s.length + " characters", "longer than " + MAX_TEXT + " characters");
    let i = 0, outside = "", said = "", shape = "", built = "", ok = true;
    const slots = [], marks = [], badPlace = (what, reason) => { bad(at, what, reason); problems[problems.length - 1].place = true; ok = false; };
    const open = /\{\{|\{place:/g;
    for (;;) {
      open.lastIndex = i;
      const m = open.exec(s), a = m ? m.index : -1;
      if (a < 0) { outside += s.slice(i); said += s.slice(i); shape += s.slice(i); built += s.slice(i); break; }
      outside += s.slice(i, a) + " "; said += s.slice(i, a) + " "; shape += s.slice(i, a); built += s.slice(i, a);
      const close = m[0] === "{{" ? "}}" : "}", b = s.indexOf(close, a + m[0].length);
      if (b < 0) { bad(at, s.slice(a, a + 40), m[0] + " is never closed by " + close); ok = false; break; }
      const raw = s.slice(a, b + close.length), body = s.slice(a + m[0].length, b), h = body.indexOf("#");
      i = b + close.length;
      if (m[0] !== "{{") {
        const r = list.rows.find((x) => x.id === body);
        if (!r) { badPlace(raw, "no place with this id is on the list of places"); continue; }
        const value = printPlace(r, list.today);
        marks.push(body); shape += "xplacex";
        built += value;
        rows.push({ at, pointer: "place:" + body, file: r.file, where: "research/places.json " + body, value, measured: r.day, step: "places" });
        continue;
      }
      const slotBad = (reason) => { bad(at, raw, reason); ok = false; };
      if (h < 0) { slotBad("the slot has no #"); continue; }
      const file = body.slice(0, h), p = body.slice(h + 1);
      if (file === "") { slotBad("the file is empty"); continue; }
      if (p === "") { slotBad("the path is empty"); continue; }
      const fc = fileCheck(file, outs);
      if (fc.error) { slotBad(fc.error); continue; }
      if (file === SHORT_COUNTS && /(^|\.)words$/.test(p)) { slotBad("its word counts are of a shortened text: the words of the business's own pages stand in " + OWN_PAGES); continue; }
      if (file === SITE_REPORT && !SITE_REPORT_PATH.test(p)) { slotBad("of report.json only the facts of the site may be used (questions[0].facts)"); continue; }
      const v = valueOf(pewp, file, p, cache);
      if (v.error) { slotBad(v.error); continue; }
      const area = slotProblem({ pewp, client, file, segs: v.segs, json: v.json, value: v.value });
      if (area.refuse) { if (area.place) badPlace(raw, area.refuse); else slotBad(area.refuse); continue; }
      // a chart draws its bars from the number itself; every other place prints the readable form
      let shown = CHART_NUMBER.test(at) ? v.value : printedForm(v.value, v.segs);
      // a search alone in a cell or a label is a name; inside a sentence it is what was typed
      if (SEARCH_KEY.test(String(v.segs[v.segs.length - 1]?.key)) && !CHART_NUMBER.test(at) && s.trim() !== raw && !(QUOTE.test(s[a - 1] ?? "") && QUOTE.test(s[i] ?? ""))) shown = '"' + shown + '"';
      slots.push({ file, segs: v.segs, value: v.value, shown, json: v.json }); shape += slotWord(client, slots[slots.length - 1]);
      if (!isPageWording(file)) said += v.value;
      if (shown === v.value && v.value > 0 && v.value < 1 && PERCENT.test(s.slice(i))) slotBad("this value is a part of one, not a percentage: write no percent after it");
      if (/( m?s|%)$/.test(shown) && shown !== v.value && UNIT_AGAIN.test(s.slice(i))) slotBad("this value is printed with its unit (" + shown + "): write no unit after it");
      built += shown;
      const count = file === "research/bing.json" ? countLine(v.json, v.segs) : "";
      rows.push({ at, pointer: file + "#" + p, file, where: p, value: v.value, ...(shown === v.value ? {} : { shown }), measured: v.measured, step: fc.step, ...(area.outside ? { read: readLine(v.json, v.segs) } : {}), ...(count ? { count } : {}) });
    }
    if (!CODE.test(at)) told.set(at, { said, written: outside, shape, slots, marks });
    const claim = saidProblem({ client, said, written: outside, shape, slots, marks, list, part: PART.test(at) });
    if (claim && !CODE.test(at)) badPlace('the words "' + claim.words + '"', claim.reason);
    const slotNums = rows.filter((r) => r.at === at).map((r) => Number(r.value)), words = (outside.toLowerCase().match(/[a-z]+/g) || []).filter((w) => NUMBER_WORDS[w] !== undefined && !slotNums.includes(NUMBER_WORDS[w]));
    if (words.length) bad(at, 'number word "' + words[0] + '"', "a number in words must match a number of a slot in the same text, never typed");
    const digits = outside.match(/\d+/g);
    if (/\d/.test(outside)) bad(at, "digits " + digits.join(", "), "a number must be a slot, never typed");
    return ok ? built : null;
  }
  function visit(v, at) {
    if (typeof v === "string") return text(v, at);
    if (typeof v === "number") { bad(at, String(v), "a number written as a number; it must be a slot"); return v; }
    if (Array.isArray(v)) return v.map((x, i) => visit(x, at + "[" + i + "]"));
    if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = visit(x, at + (/^[A-Za-z_]\w*$/.test(k) ? "." + k : "[" + JSON.stringify(k) + "]")); return o; }
    return v;
  }
  const checked = visit(analysis, "$");
  // texts a reader reads as one: a number and its label, a row of a table under its headings, a bar of a chart under its title
  const together = (at, keys) => {
    const t = keys.map((k) => told.get(k)).filter(Boolean);
    if (t.length < 2) return;
    const join = (k) => t.map((x) => x[k]).join(" "), claim = saidProblem({ client, said: join("said"), written: join("written"), shape: join("shape"), slots: t.flatMap((x) => x.slots), marks: t.flatMap((x) => x.marks), list });
    if (claim && !problems.some((p) => p.place && keys.includes(p.at))) problems.push({ at, what: 'the words "' + claim.words + '"', reason: claim.reason, place: true });
  };
  (function units(v, at) {
    if (Array.isArray(v)) { v.forEach((x, i) => units(x, at + "[" + i + "]")); return; }
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v.items)) v.items.forEach((it, i) => { const ia = at + ".items[" + i + "]"; for (const k of ["value", "other"]) if (it?.[k] !== undefined) together(ia, [ia + ".label", ia + "." + k, at + ".title"]); });
    else if (typeof v.value === "string") together(at, [at + ".value", at + ".label", at + ".text"]);
    if (Array.isArray(v.columns) && Array.isArray(v.rows)) v.rows.forEach((row, i) => (Array.isArray(row) ? row : []).forEach((c, k) => { const ra = at + ".rows[" + i + "]"; if (k) together(ra + "[" + k + "]", [ra + "[0]", ra + "[" + k + "]", at + ".columns[" + k + "]"]); }));
    for (const [k, x] of Object.entries(v)) units(x, at + "." + k);
  })(analysis, "$");
  return { problems, checked, rows, list };
}

const readJson = (f) => { try { return { json: JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")) }; } catch (e) { return { error: e.code === "ENOENT" ? "is missing" : "is not JSON" }; } };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function main() {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  const pos = a.filter((x, i) => !x.startsWith("--") && !["--analysis", "--cwd"].includes(a[i - 1]));
  const usage = (why) => { console.error((why ? why + "\n" : "") + "usage: node analysis-check.mjs <url or profile:slug> [--analysis FILE] [--cwd DIR]"); process.exit(2); };
  if (pos.length < 1) usage("no run was named");
  let loc; try { loc = locate(pos[0], { cwd: opt("--cwd") || process.cwd() }); } catch (e) { usage(e.message); }
  const pewp = loc.pewp, checkedF = path.join(pewp, "analysis.checked.json"), sheetF = path.join(pewp, "analysis.sheet.json");
  const rmOutputs = () => { fs.rmSync(checkedF, { force: true }); fs.rmSync(sheetF, { force: true }); };
  const blocked = (what, unblocks) => { rmOutputs(); console.log("BLOCKED: " + what + " | unblocks: " + unblocks); process.exit(3); };
  const pf = readJson(path.join(pewp, "profile.json"));
  if (pf.error || !isObj(pf.json)) blocked("profile.json " + (pf.error || "is not a JSON object"), "the client profile step writing " + path.join(pewp, "profile.json"));
  const af = opt("--analysis") ? path.resolve(opt("--analysis")) : path.join(pewp, "analysis.json");
  const an = readJson(af);
  if (an.error || !isObj(an.json)) blocked("the analysis " + af + " " + (an.error || "is not a JSON object"), "a JSON object of the analysis at " + af);
  const r = checkAnalysis({ pewp, profile: pf.json, analysis: an.json });
  writePlaces(pewp, r.list);
  if (r.problems.length) {
    rmOutputs();
    for (const p of r.problems) console.log(p.at + ": " + p.what + ": " + p.reason);
    console.log("REFUSED: " + r.problems.length + " problems; nothing was written");
    process.exit(1);
  }
  fs.writeFileSync(checkedF, JSON.stringify(r.checked, null, 1) + "\n");
  fs.writeFileSync(sheetF, JSON.stringify({ rows: r.rows }, null, 1) + "\n");
  console.log("ANALYSIS OK: " + r.rows.length + " values, each from a gathered file");
}

if (isMain(import.meta.url)) main();
