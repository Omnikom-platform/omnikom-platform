// lib-writer-check.mjs: the check of one answer of the audit writer (audit-writer.mjs), pure but for reading the gathered files under pewp.
// checkWriter({ pewp, profile, answer, fixIds, fixEvidence, fileTopics, gatheredStations }) returns { lines, checked, rows, pages }: lines = the refusals, one per fault (empty = the answer passes).
// What it holds to, rule by rule of the playbook (audit-writer-playbook.md): the shape of the analysis (analysis-shape.mjs, with its floor of 2 pages at least half full: the copy builder stops on less);
// T2 every lede, point, back line, reason and "have" line holds a pointer (a claim with no number is not written); T1, T3, T5 every pointer resolves to a number or a text of a gathered
// file, no digit and no number word outside a pointer (analysis-check.mjs checkAnalysis, the same guard the judge uses); P1 the report is 5 to 8 pages (four fixed pages and the
// analysis pages); S4/S5 no gap word (status words, words in capitals, code and file names; the gate words of client-copy-gates.mjs); V1 to V7 the charts: one of four kinds, each once,
// only for a kind that was gathered and has a section of its own, 2 to 12 items, every label and value a whole pointer.
import { checkShape, pagesOf, writerTopicsOf, TOPICS, WRITER_MAX_SECTIONS, WRITER_MAX_PLAN } from "./analysis-shape.mjs";
import { checkAnalysis } from "./analysis-check.mjs";
import { gapWord } from "./client-copy-gates.mjs";
import { buildPlaces, mapPoints } from "./lib-read-area.mjs";
import { CHART_KINDS as CHART_TOPIC } from "./client-copy-charts.mjs";

export const MIN_REPORT_PAGES = 5, MAX_REPORT_PAGES = 8, FIXED_PAGES = 4;   // the cover, the summary, the plan and the pipeline page are fixed
const POINTER = /\{\{[^{}]+#[^{}]+\}\}|\{place:[^{}]+\}/, WHOLE = /^\{\{[^{}]+#[^{}]+\}\}$/;
const CLAIM = "a claim with no pointer: a sentence about the business holds a figure or a name from a gathered file as a pointer, or it is left out (T2)";
const COVER = ["search", "local", "rivals", "demand"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The pages of the report: the four fixed pages and the analysis pages the sections fill. */
export const pagesFor = (sections) => FIXED_PAGES + pagesOf(sections).length;

/** The topics a plan row's reason rests on: those of the files it points into (only the fix's own kinds of evidence when they are given). */
const planTopics = (why, fix, fixEvidence, fileTopics) => {
  const into = [...String(why ?? "").matchAll(/\{\{([^{}#]*)#[^{}]*\}\}/g)].flatMap((m) => fileTopics?.[m[1].trim().replace(/\\/g, "/")] || []);
  return fixEvidence?.[fix] ? into.filter((t) => fixEvidence[fix].includes(t)) : into;
};
/** The index of the section whose page a plan row comes from, or -1. */
export const planSection = (row, sections, fixEvidence, fileTopics) => {
  for (const t of planTopics(row?.why, row?.fix, fixEvidence, fileTopics)) { const i = sections.findIndex((s) => s?.topic === t); if (i >= 0) return i; }
  return -1;
};

export function checkWriter({ pewp, profile, answer, fixIds = [], fixEvidence = null, fileTopics = null, gatheredStations = [] }) {
  const lines = [], say = (at, what) => { const l = at + ": " + what; if (!lines.includes(l)) lines.push(l); };
  if (!isObj(answer)) return { lines: ["$: the answer is not a JSON object"], checked: null, rows: [], pages: 0 };
  const { charts = [], ...base } = answer;
  for (const l of checkShape(base, { gatheredStations, fixIds, floor: true, fixEvidence, fileTopics, maxSections: WRITER_MAX_SECTIONS, maxPlan: WRITER_MAX_PLAN })) say("shape", l);
  // coverage (HEAD for the owner 2026-12-13): a gathered topic among these four has a section of its own
  const have = new Set((Array.isArray(base.sections) ? base.sections : []).map((s) => s?.topic));
  for (const t of COVER) if (gatheredStations.includes(t) && !have.has(t)) say("$.sections", "a gathered topic has no section: " + t);

  // T2: every claim holds a pointer (the verdict and the titles repeat a finding and may stand without one)
  const claim = (v, at) => { if (typeof v === "string" && v !== "" && !POINTER.test(v)) say(at, CLAIM); };
  if (Array.isArray(base.back)) base.back.forEach((v, i) => claim(v, "$.back[" + i + "]"));
  if (Array.isArray(base.have)) base.have.forEach((h, i) => { if (isObj(h) && !POINTER.test(String(h.value)) && !POINTER.test(String(h.text))) say("$.have[" + i + "]", CLAIM); });
  if (Array.isArray(base.plan)) base.plan.forEach((p, i) => claim(p?.why, "$.plan[" + i + "].why"));
  const sections = Array.isArray(base.sections) ? base.sections.filter(isObj) : [];
  sections.forEach((s, i) => { claim(s.lede, "$.sections[" + i + "].lede"); (Array.isArray(s.points) ? s.points : []).forEach((v, j) => claim(v, "$.sections[" + i + "].points[" + j + "]")); });

  // every row of the plan comes from a page of the report: its reason points into a source one of the sections is about
  const topicsOfFile = fileTopics || writerTopicsOf(profile);
  if (Array.isArray(base.plan)) base.plan.forEach((p, i) => {
    if (!planTopics(p?.why, p?.fix, fixEvidence, topicsOfFile).length) return;
    if (planSection(p, sections, fixEvidence, topicsOfFile) < 0) say("$.plan[" + i + "]", "no page of this report shows what this row rests on: take a row whose evidence has a section, or leave the row out");
  });

  // P1: 5 to 8 pages
  const pages = sections.length ? pagesFor(sections) : 0;
  if (sections.length && Array.isArray(base.sections) && sections.length === base.sections.length) {
    if (pages < MIN_REPORT_PAGES || pages > MAX_REPORT_PAGES) say("$.sections", "the report would be " + pages + " pages (four fixed pages and the analysis pages) and it needs " + MIN_REPORT_PAGES + " to " + MAX_REPORT_PAGES + ": use fewer or shorter sections, or more of what the files hold");
  }

  // V1 to V7: the charts
  const held = new Set(sections.map((s) => s.topic).filter((t) => gatheredStations.includes(t)));
  if (!Array.isArray(charts)) say("$.charts", "must be a list");
  else {
    const seen = new Set();
    if (charts.length > 4) say("$.charts", "holds " + charts.length + " charts; the most is four, one of each kind");
    charts.forEach((c, i) => {
      const at = "$.charts[" + i + "]";
      if (!isObj(c)) { say(at, "must be an object"); return; }
      for (const k of Object.keys(c)) if (!["kind", "title", "items"].includes(k)) say(at + "." + k, "is not a key here (the keys are kind, title, items)");
      if (!(c.kind in CHART_TOPIC)) { say(at + ".kind", "must be one of " + Object.keys(CHART_TOPIC).join(", ")); return; }
      if (seen.has(c.kind)) say(at + ".kind", "the chart " + c.kind + " is already drawn once");
      seen.add(c.kind);
      if (!held.has(CHART_TOPIC[c.kind])) say(at + ".kind", "the chart " + c.kind + " is drawn only for a kind that was gathered and has a section: there is no section about " + CHART_TOPIC[c.kind] + " in this report (not gathered or dropped)");
      if (typeof c.title !== "string" || c.title.trim() === "" || c.title.length > 70) say(at + ".title", "must be a text of 1 to 70 characters");
      if (c.kind === "map") {   // REPORT-ONE-PASS: one mark names the search and the town; the program draws every map point of it that stands on the list of places
        const it = Array.isArray(c.items) && c.items.length === 1 && isObj(c.items[0]) ? c.items[0] : null, m = it && Object.keys(it).join() === "value" && /^\{place:([^{}]+)\}$/.exec(String(it.value));
        if (!m) say(at + ".items", 'a map chart holds one item with one key: { "value": "{place:<id>}" }, a mark the list says may stand in a map chart; the program draws all its points');
        else if (!mapPoints(buildPlaces({ pewp, today: profile?.generatedAt }), m[1])) say(at + ".items[0].value", "this mark has no map points on the list of places: leave this chart out");
        return;
      }
      if (!Array.isArray(c.items) || c.items.length < 2 || c.items.length > 12) { say(at + ".items", "must hold 2 to 12 items"); return; }
      c.items.forEach((it, j) => {
        const ia = at + ".items[" + j + "]";
        if (!isObj(it)) { say(ia, "must be an object"); return; }
        const want = c.kind === "ai" ? ["label", "value", "other"] : ["label", "value"];
        for (const k of Object.keys(it)) if (![...want, "you"].includes(k)) say(ia + "." + k, "is not a key here (the keys are " + want.join(", ") + (c.kind === "ai" ? "" : ", you") + ")");
        for (const k of want) {
          if (typeof it[k] !== "string") say(ia + "." + k, "must be one pointer and nothing else (it is not a text)");
          else if (!WHOLE.test(it[k])) say(ia + "." + k, "must be one pointer and nothing else: every value of a chart is a pointer (V2)");
        }
        if ("you" in it && typeof it.you !== "boolean") say(ia + ".you", "must be true or false");
      });
    });
  }

  // T1, T3, T5: every pointer resolves, no digit outside one
  const r = checkAnalysis({ pewp, profile, analysis: answer });
  for (const p of r.problems) say(p.at, p.what + ": " + p.reason);

  // S4, S5: no gap word in what the reader will see
  (function walk(v, at) {
    if (typeof v === "string") { const gw = gapWord(v); if (gw) say(at, 'the word "' + gw + '" is not allowed in the report (a status word, a word in capitals, a code or a file name)'); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, at + "[" + i + "]"));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, at + "." + k);
  })(r.checked, "$");
  return { lines, checked: r.problems.length ? null : r.checked, rows: r.rows, pages };
}

export { TOPICS };
