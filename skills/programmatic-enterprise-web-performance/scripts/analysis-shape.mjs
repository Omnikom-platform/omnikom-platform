// The shape of the report's analysis (AB-6, the correction of 2026-11-22): the one JSON object the judge's model writes, checked for its form before analysis-check.mjs
// looks at its numbers and names. Pure: no model, no file read; the caller hands in the two lists.
//   checkShape(obj, { gatheredStations, fixIds }) -> a list of refusal lines ("$.path: what is wrong"); an empty list is fine.
// The keys, exactly: business, verdict, numbers, have, back, sections, plan. Bounds (counts and lengths of the texts) are in the code below, one line each.
// Not here: the 200 character limit, the pointer rules, digits outside a pointer: those are analysis-check.mjs's.
export const MIN_SECTIONS = 2;   // the floor: fewer gathered kinds of source than this and judge.mjs asks no model (exit 4)
export const MAX_SECTIONS = 4;   // the judge's own limit
export const WRITER_MAX_PLAN = 10;   // the audit writer's plan (REPORT-ONE-PASS 5)
export const WRITER_MAX_SECTIONS = 7;   // the audit writer's limit: one section per gathered topic (HEAD for the owner, 2026-12-13 14:30); seven since the ratings have one of their own, beside the five a report must hold and the website's
// The size of a page, in lines (AB-8c; measured on the printed bakery: a section of 13 lines takes about 30 percent of the page's height)
export const PAGE_LINES = 40;
export const GAP_LINES = 2;    // between two sections on one page
export const HALF_LINES = 20;
export const MIN_PAGES = 2;    // the floor (owner, M247): analysis pages at least half full beside the four fixed pages
// REPORT-ONE-PASS 7: a business of which only its own site was read still gets its report. One kind of source fills one section, and a section never fills two pages
export const minSectionsFor = (topics) => (topics.length === 1 && topics[0] === "site" ? 1 : MIN_SECTIONS);
export const minPagesFor = (topics) => (topics.includes("site") && topics.length < 4 ? 1 : MIN_PAGES);   // four fixed pages and one analysis page are the owner's 5
export const TOPICS = ["site", "demand", "search", "assistants", "local", "rivals", "standing"];
// the writer's report has one topic more: the ratings, which are no station of the run (REPORT-ONE-PASS 4); the judge keeps the stations' list
export const WRITER_TOPICS = [...TOPICS, "reviews"];
export const RATINGS_FILE = "research/reputation.json";

const KEYS = ["business", "verdict", "numbers", "have", "back", "sections", "plan"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const POINTER = /\{\{[^{}]*\}\}/;
const WHOLE_POINTER = /^\{\{[^{}]+\}\}$/;
// the word page right before a figure reads as a page of the report itself, and the copy's gate stops on it (seen 2026-11-22: "your implants page 80")
const PAGE_FIGURE = /\bpages?\s+(\{\{|\d)/i;

const flat = (t) => String(t).replace(/\{\{[^{}]*\}\}/g, "x".repeat(6)); // a pointer counts as six characters
/** The size of a section in lines, as the model wrote it: 5 for its label, title and lede, a point 1 (2 when longer than 95 characters), a table 2 plus its rows. */
export function linesOf(s) {
  const points = Array.isArray(s?.points) ? s.points : [];
  const rows = Array.isArray(s?.table?.rows) ? s.table.rows.length : 0;
  return 5 + points.map(flat).reduce((n, p) => n + (p.length > 95 ? 2 : 1), 0) + (isObj(s?.table) ? 2 + rows : 0);
}
/** The sections packed onto pages, in their order: [{ sections: [index, ...], lines }]. A section is a section object or its size in lines. */
export function pagesOf(sections) {
  const pages = [];
  sections.forEach((s, i) => {
    const n = typeof s === "number" ? s : linesOf(s), cur = pages[pages.length - 1];
    if (cur && cur.lines + GAP_LINES + n <= PAGE_LINES) { cur.sections.push(i); cur.lines += GAP_LINES + n; }
    else pages.push({ sections: [i], lines: n });
  });
  // one balancing step, once: a last page under half takes the last section of the page before it, when that leaves both pages right
  const last = pages[pages.length - 1], prev = pages[pages.length - 2];
  if (last && prev && last.lines < HALF_LINES && prev.sections.length > 1) {
    const at = prev.sections[prev.sections.length - 1], n = typeof sections[at] === "number" ? sections[at] : linesOf(sections[at]);
    if (last.lines + GAP_LINES + n <= PAGE_LINES && prev.lines - GAP_LINES - n >= HALF_LINES) {
      prev.sections.pop(); prev.lines -= GAP_LINES + n;
      last.sections.unshift(at); last.lines += GAP_LINES + n;
    }
  }
  return pages;
}
/** How many pages the sections fill at least half. */
export const fullPages = (sections) => pagesOf(sections).filter((p) => p.lines >= HALF_LINES).length;
const FLOOR_AT = "$.sections: the sections fill ";
/** True for the refusal line of the floor of pages (judge.mjs: only this line left over means SKIPPED, not BLOCKED). */
export const isFloorLine = (l) => String(l).startsWith(FLOOR_AT);

/** The plain words of a topic, wherever a topic is said to a person or to the model. */
export const PLAIN_TOPIC = { site: "your website", demand: "what buyers search for", search: "the search results", assistants: "the AI answers", local: "the map listing", rivals: "what rivals do", standing: "who links to you", reviews: "your reviews" };
const plainList = (ts) => ts.map((t) => PLAIN_TOPIC[t] || t).join(", ");
const slash = (p) => String(p).replace(/\\/g, "/");

// report.json is the report station's own file (never gathered as a topic): its first question holds the facts of the site (the AI robots shut out, wrong page addresses, missing descriptions),
// so those are site evidence when the site was gathered; nothing else in it may be pointed to (it holds research estimates and ranks)
// the two files the writer's step makes from the raw pages (lib-own-facts.mjs, lib-site-causes.mjs): site evidence like the facts below
export const OWN_PAGES = "research/own-pages.json", SITE_CAUSES = "site-causes.json";
export const SITE_REPORT = "report.json", SITE_REPORT_PATH = /^questions\[0\]\.facts\./;
export const siteGathered = (profile) => (Array.isArray(profile?.stations) ? profile.stations : []).some((st) => st?.id === "site" && (Array.isArray(st.steps) ? st.steps : []).some((sp) => sp?.bucket === "gathered"));

/** { "<file>": [topics] }: for each .json file (jsonFiles) of a gathered step, the topic stations whose gathered steps name it. A step that gathered nothing and a station that is not a topic give nothing. */
export function fileTopicsOf(profile) {
  const map = {};
  for (const st of Array.isArray(profile?.stations) ? profile.stations : []) {
    if (!TOPICS.includes(st?.id)) continue;
    for (const sp of Array.isArray(st.steps) ? st.steps : []) {
      if (sp?.bucket !== "gathered") continue;
      for (const f of Array.isArray(sp.jsonFiles) ? sp.jsonFiles : []) {
        if (typeof f !== "string" || !/\.json$/i.test(f)) continue;
        const k = slash(f);
        if (!map[k]) map[k] = [];
        if (!map[k].includes(st.id)) map[k].push(st.id);
      }
    }
  }
  return map;
}
/** fileTopicsOf and the facts of the site in report.json: what the writer's answer is checked and printed by. */
export const writerTopicsOf = (profile) => {
  const map = fileTopicsOf(profile);
  if (map[RATINGS_FILE]) map[RATINGS_FILE] = ["reviews", ...map[RATINGS_FILE]];
  return { ...map, ...(siteGathered(profile) ? { [SITE_REPORT]: ["site"], [OWN_PAGES]: ["site"], [SITE_CAUSES]: ["site"] } : {}) };
};

/** The fixes' own check: every row names its evidence (a list of topics, not empty, every one a topic). Returns the first problem as a text, or "". */
export function fixesProblem(fixes) {
  for (const f of Array.isArray(fixes) ? fixes : []) {
    if (!Array.isArray(f?.evidence) || !f.evidence.length || !f.evidence.every((t) => TOPICS.includes(t))) return "the fix " + f?.id + " names no evidence";
  }
  return "";
}

// floor: false leaves the floor of pages to the caller (analysis-copy.mjs stops on it in its own words)
// fixEvidence ({ fix id: [topics] }) and fileTopics (fileTopicsOf) together switch on the check that a plan row rests on its own kind of evidence
export function checkShape(obj, { gatheredStations = [], fixIds = [], floor = true, fixEvidence = null, fileTopics = null, maxSections = MAX_SECTIONS, maxPlan = 8, topics = TOPICS, minSections = MIN_SECTIONS, minPages = MIN_PAGES } = {}) {
  const bad = [];
  const say = (at, what) => bad.push(at + ": " + what);
  // a text: not empty, no space at its start or end, within bounds; returns whether it is a usable text
  const text = (v, at, min = 1, max = Infinity, pointerAs = 0) => { // pointerAs: in a figure a pointer counts as that many characters, not as its typed length
    if (typeof v !== "string") { say(at, "must be a text"); return false; }
    if (v === "") { say(at, "is empty"); return false; }
    if (v !== v.trim()) say(at, "has a space at its start or its end");
    const n = pointerAs ? v.replace(/\{\{[^{}]*\}\}/g, "x".repeat(pointerAs)).length : v.length;
    if (n < min || n > max) say(at, "must be " + min + (max === Infinity ? " or more" : " to " + max) + " characters" + (pointerAs ? ", a pointer counting as " + pointerAs : "") + " (it has " + n + ")");
    if (PAGE_FIGURE.test(v)) say(at, "the word page stands right before a figure, which reads as a page of this report: write \"your page has {{...}} words\", never \"page {{...}}\"");
    return true;
  };
  const list = (v, at, min, max) => {
    if (!Array.isArray(v)) { say(at, "must be a list"); return false; }
    if (v.length < min || v.length > max) say(at, "must hold " + min + " to " + max + " items (it holds " + v.length + ")");
    return true;
  };
  const keys = (o, at, want, optional = []) => {
    if (!isObj(o)) { say(at, "must be an object"); return false; }
    for (const k of Object.keys(o)) if (!want.includes(k) && !optional.includes(k)) say(at + "." + k, "is not a key here (the keys are " + want.concat(optional).join(", ") + ")");
    for (const k of want) if (!(k in o)) say(at + "." + k, "is missing");
    return true;
  };
  if (!keys(obj, "$", KEYS)) return bad;

  if ("business" in obj && text(obj.business, "$.business") && !WHOLE_POINTER.test(obj.business)) say("$.business", "must be one pointer and nothing else");
  if ("verdict" in obj) text(obj.verdict, "$.verdict", 20, 140);

  if ("numbers" in obj && list(obj.numbers, "$.numbers", 1, 3)) obj.numbers.forEach((n, i) => {
    const at = "$.numbers[" + i + "]";
    if (!keys(n, at, ["value", "label"])) return;
    if ("value" in n && text(n.value, at + ".value", 1, 40, 6) && !POINTER.test(n.value)) say(at + ".value", "must hold at least one pointer");
    if ("label" in n) text(n.label, at + ".label", 5, 90);
  });
  if ("have" in obj && list(obj.have, "$.have", 0, 5)) obj.have.forEach((h, i) => {
    const at = "$.have[" + i + "]";
    if (!keys(h, at, ["value", "text"])) return;
    if ("value" in h) text(h.value, at + ".value", 1, 40, 6);
    if ("text" in h) text(h.text, at + ".text");
  });
  if ("back" in obj && list(obj.back, "$.back", 1, 5)) obj.back.forEach((b, i) => text(b, "$.back[" + i + "]"));

  if ("sections" in obj && list(obj.sections, "$.sections", minSections, maxSections)) {
    const seen = new Set();
    obj.sections.forEach((s, i) => {
      const at = "$.sections[" + i + "]";
      if (!keys(s, at, ["topic", "title", "lede", "points"], ["table"])) return;
      if (text(s.topic, at + ".topic")) {
        if (!topics.includes(s.topic)) say(at + ".topic", "must be one of " + topics.join(", "));
        else if (seen.has(s.topic)) say(at + ".topic", "the topic " + s.topic + " is already used by an earlier section");
        else { seen.add(s.topic); if (!gatheredStations.includes(s.topic)) say(at + ".topic", "nothing was gathered at the station " + s.topic); }
      }
      if ("title" in s) text(s.title, at + ".title", 5, 70);
      if ("lede" in s) text(s.lede, at + ".lede", 20, 200);
      if ("points" in s && list(s.points, at + ".points", 1, 6)) s.points.forEach((p, j) => text(p, at + ".points[" + j + "]"));
      if ("table" in s && keys(s.table, at + ".table", ["columns", "rows"])) {
        const t = s.table, ta = at + ".table";
        const colsOk = "columns" in t && list(t.columns, ta + ".columns", 2, 5);
        if (colsOk) t.columns.forEach((c, j) => text(c, ta + ".columns[" + j + "]"));
        if ("rows" in t && list(t.rows, ta + ".rows", 1, 12)) t.rows.forEach((row, j) => {
          const ra = ta + ".rows[" + j + "]";
          if (!Array.isArray(row)) { say(ra, "must be a list of cells"); return; }
          if (colsOk && Array.isArray(t.columns) && row.length !== t.columns.length) say(ra, "must hold " + t.columns.length + " cells, one per column (it holds " + row.length + ")");
          row.forEach((c, k) => text(c, ra + "[" + k + "]"));
        });
      }
    });
  }

  if (floor && Array.isArray(obj.sections) && obj.sections.length >= minSections && obj.sections.length <= maxSections && obj.sections.every(isObj)) {
    const k = fullPages(obj.sections);
    if (k < minPages) say("$.sections", "the sections fill " + k + " page(s) at least half full and the report needs " + minPages + " (a page is about " + PAGE_LINES + " lines: a section's heading and lede 5, a point 1 or 2, a table 2 plus its rows): use more of what the files hold");
  }

  if ("plan" in obj && list(obj.plan, "$.plan", 1, maxPlan)) {
    const seen = new Set();
    obj.plan.forEach((p, i) => {
      const at = "$.plan[" + i + "]";
      if (!keys(p, at, ["fix", "why"])) return;
      if (text(p.fix, at + ".fix")) {
        if (!fixIds.includes(p.fix)) say(at + ".fix", "is not one of the listed fixes");
        else if (seen.has(p.fix)) say(at + ".fix", "the fix " + p.fix + " is already in the plan");
        else seen.add(p.fix);
      }
      if ("why" in p) text(p.why, at + ".why");
      if (fixEvidence && fileTopics && typeof p.fix === "string" && typeof p.why === "string" && fixEvidence[p.fix]) {
        const files = [...p.why.matchAll(/\{\{([^{}]*)\}\}/g)].map((m) => slash(m[1].split("#")[0].trim()));
        if (!files.length) say(at + ".why", "a reason needs at least one figure or name from a gathered file");
        else {
          const into = [...new Set(files.flatMap((f) => fileTopics[f] || []))];
          if (!into.some((t) => fixEvidence[p.fix].includes(t))) say(at, "the fix \"" + p.fix + "\" may rest only on " + plainList(fixEvidence[p.fix]) + ", and its reason points only into " + (into.length ? plainList(into) : "files no gathered step names") + ": take the fix that this evidence calls for, or leave the row out");
        }
      }
    });
  }
  return bad;
}
