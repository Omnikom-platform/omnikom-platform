// lib-writer-check.mjs: which topics the report can hold, and the check of one answer of the audit writer (audit-writer.mjs), pure but for reading the gathered files under pewp.
// checkWriter({ pewp, profile, answer, fixIds, fixEvidence, fileTopics, gatheredStations }) returns { lines, checked, rows, pages }: lines = the refusals, one per fault (empty = the answer passes).
// What it holds to, rule by rule of the playbook (audit-writer-playbook.md): the shape of the analysis (analysis-shape.mjs, with its floor of 2 pages at least half full: the copy builder stops on less);
// T2 every lede, point, back line, reason and "have" line holds a pointer (a claim with no number is not written); T1, T3, T5 every pointer resolves to a number or a text of a gathered
// file, no digit and no number word outside a pointer (analysis-check.mjs checkAnalysis, the same guard the judge uses); P1 the report is 5 to 8 pages (four fixed pages and the
// analysis pages); S4/S5 no gap word (status words, words in capitals, code and file names; the gate words of client-copy-gates.mjs); V1 to V7 the charts: one of four kinds, each once,
// only for a kind that was gathered and has a section of its own, 2 to 12 items, every label and value a whole pointer.
import fs from "node:fs";
import path from "node:path";
import { checkShape, pagesOf, writerTopicsOf, TOPICS, WRITER_TOPICS, RATINGS_FILE, SITE_REPORT, WRITER_MAX_SECTIONS, WRITER_MAX_PLAN, minSectionsFor, minPagesFor } from "./analysis-shape.mjs";
import { checkAnalysis } from "./analysis-check.mjs";
import { gapWord } from "./client-copy-gates.mjs";
import { buildPlaces, mapPoints } from "./lib-read-area.mjs";
import { CHART_KINDS as CHART_TOPIC } from "./client-copy-charts.mjs";
import { notOwnLines, ownCards, truthOwnLines } from "./lib-own-facts.mjs";
import { wrongCounts } from "./lib-recount.mjs";

const EXCUSE = /\b(?:no data|we have no\b|(?:not enough|too little|insufficient|missing|limited) data|data (?:is|are|was|were) (?:missing|limited|not)|not (?:yet )?(?:gathered|measured|checked|collected|available|analy[sz]ed|assessed)|(?:(?:could|did|can)(?: not|n't)|cannot) (?:be )?(?:check(?:ed)?|measure(?:d)?|gather(?:ed)?|collect(?:ed)?|verif(?:y|ied)|access(?:ed)?)|(?:was|were) (?:unable|not able) to|we do(?: not|n't) have|unavailable)\b/i;
export const MIN_REPORT_PAGES = 5, MAX_REPORT_PAGES = 8, FIXED_PAGES = 4;   // the cover, the summary, the plan and the pipeline page are fixed
const POINTER = /\{\{[^{}]+#[^{}]+\}\}|\{place:[^{}]+\}/, WHOLE = /^\{\{[^{}]+#[^{}]+\}\}$/;
const CLAIM = "a claim with no pointer: a sentence about the business holds a figure or a name from a gathered file as a pointer, or it is left out (T2)";
const COVER = ["search", "local", "rivals", "demand", "assistants", "reviews"];   // each of these that holds data has a section of its own
// REPORT-ONE-PASS 7: keys that say how a file was made, never what was found
const BOOKKEEPING = new Set(["step", "status", "generatedAt", "fetchedAt", "date", "market", "dir", "dirs", "notes", "note", "rejected", "blocked", "pending", "superseded", "counts", "maxAgeDays", "seeds", "inputs", "thresholds", "module", "source", "promptHash", "askedOn", "audited", "skippedSeeds", "droppedOffTopic", "deviceMismatch", "readPerFile", "error", "reason", "unblock", "callBudget", "calls", "budgetStopped", "topicFilter", "version", "n", "limit", "seconds", "paceSeconds", "spacingKm", "maxCaptures", "queryTemplates", "cities", "point", "viewport", "lat", "lng"]);
const ASKING_STEPS = new Set(["ai-prompt", "ai-lock", "ai-ask"]);   // they hold questions and replies, nothing counted (REPORT-ONE-PASS 3)
const TOOL_STEPS = new Set(["doctor", "vantage"]);   // they look at our own machine, never at the business
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Does a gathered file hold something found: a list that is not empty, a number above nothing, or (a file with no list at all) a value. A walled capture and an empty import do not. */
export function holdsData(json) {
  if (json === null || typeof json !== "object" || json.blocked || /^blocked/i.test(String(json.status ?? ""))) return false;
  let lists = 0, rows = false, values = false;
  (function walk(v) {
    if (Array.isArray(v)) { lists++; if (v.some((x) => x !== null && x !== "")) rows = true; v.forEach(walk); }
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!BOOKKEEPING.has(k)) walk(x); }
    else if (typeof v === "number" && v > 0) rows = true;
    else if (v !== null && v !== "") values = true;
  })(json);
  return rows || (!lists && values);
}
/** { topics, left: [{ topic, why }] }: the topics the report can hold, from the gathered files under pewp; and each other one with its reason, for the internal sheet (REPORT-ONE-PASS 3, 4, 7). */
export function reportTopics(pewp, profile) {
  const read = (file) => { try { return JSON.parse(fs.readFileSync(path.join(pewp, file), "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
  const stations = Array.isArray(profile?.stations) ? profile.stations : [];
  const doneOf = (st) => (Array.isArray(st?.steps) ? st.steps : []).filter((sp) => sp?.bucket === "gathered" && !TOOL_STEPS.has(sp.id));
  const filesOfSteps = (steps) => steps.flatMap((sp) => (Array.isArray(sp.jsonFiles) ? sp.jsonFiles : []));
  const topics = [], left = [];
  for (const t of TOPICS) {
    const done = doneOf(stations.find((s) => s?.id === t));
    const files = filesOfSteps(t === "assistants" ? done.filter((sp) => !ASKING_STEPS.has(sp.id)) : done);
    if (t === "site" && done.length && fs.existsSync(path.join(pewp, SITE_REPORT))) files.push(SITE_REPORT);
    if (files.some((file) => holdsData(read(file)))) topics.push(t);
    else left.push({ topic: t, why: !done.length ? "no step of it was gathered" : t === "assistants" ? "no counted answers were gathered" : "the steps ran and their files hold nothing" });
  }
  const rated = filesOfSteps(stations.flatMap(doneOf)).includes(RATINGS_FILE) && (read(RATINGS_FILE)?.rows || []).some((r) => r?.listed && Number.isFinite(r.rating) && r.reviewCount > 0);
  if (rated) topics.push("reviews"); else left.push({ topic: "reviews", why: "no ratings were gathered" });
  // the approved list of rivals is there and empty: nobody to compare with, so the report has no part about rivals (Rock City, 2026-12-23: the writer had to write one, and the gate refused it twice)
  const signed = read("approved/competitors.json");
  if (topics.includes("rivals") && Array.isArray(signed?.rows) && !signed.rows.length) { topics.splice(topics.indexOf("rivals"), 1); left.push({ topic: "rivals", why: "no rival was approved" }); }
  // a business that names no town (reach: the whole country) has no local part: a check of the name and phone on its own pages says nothing about a place (Omnikom, 2026-12-23)
  const biz = read("business.json");
  if (topics.includes("local") && Array.isArray(biz?.locations) && !biz.locations.length && ![].concat(biz.serviceArea ?? []).length) { topics.splice(topics.indexOf("local"), 1); left.push({ topic: "local", why: "the business names no town" }); }
  return { topics, left };
}

/** The pages of the report: the four fixed pages and the analysis pages the sections fill. */
export const pagesFor = (sections) => FIXED_PAGES + pagesOf(sections).length;

/** The topics a plan row's reason rests on: those of the files it points into (only the fix's own kinds of evidence when they are given). */
const planTopics = (why, fix, fixEvidence, fileTopics) => {
  const into = [...String(why ?? "").matchAll(/\{\{([^{}#]*)#[^{}]*\}\}/g)].flatMap((m) => fileTopics?.[m[1].trim().replace(/\\/g, "/")] || []);
  // the ratings are gathered at "standing" and printed on their own page: a row that may rest on standing may rest on them
  return fixEvidence?.[fix] ? into.filter((t) => fixEvidence[fix].includes(t) || (t === "reviews" && fixEvidence[fix].includes("standing"))) : into;
};
/** The index of the section whose page a plan row comes from, or -1. */
export const planSection = (row, sections, fixEvidence, fileTopics) => {
  for (const t of planTopics(row?.why, row?.fix, fixEvidence, fileTopics)) { const i = sections.findIndex((s) => s?.topic === t); if (i >= 0) return i; }
  return -1;
};

// WRITER-TRUTH (HEAD 2026-12-23): only what was counted is said. A "people search for X" needs X's own count, a search holds a word of the business's trade, and no number stands twice in a line or a card.
const TYPED = /\b(buyers?|people|customers|homeowners|residents|searchers|locals)\s+(who\s+)?([\w'-]+\s+){0,5}?(types?|typed|typing|search(es|ed)?\s+for|googles?|look(s|ed|ing)?\s+for|asks?\s+for)\b/i;
const COUNT_KEY = /search|volume|count|month|times|impression|click|views|asked/i;
const LOOKED = /\b(checks?|tests?|audit|we) (looked at|looks at|examined|reviewed)\b/i;
const PHRASE_KEY = /^(phrase|query|search|keyword|term)$/i;
const NOT_TRADE = new Set(["and", "the", "for", "with", "near", "local", "firm", "business", "company", "service", "services", "repair", "repairs", "cleaning", "install", "installation", "replacement", "inspection", "maintenance", "general", "home", "shop", "your", "other"]);
const words = (s) => String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// writer-truth 2 (UNIFY's end check 10, 11, 13): who shows up is not picked by the model, a search said to be made was run, a count says whose, a line about a rival says something for the client.
const SAID_SEARCH = /\b(?:a|an|the|one|this|that|our|your|we|i)\s+(?:(?!(?:who|that|to|can|would|will|when|which|they|you|buyers|people)\b)[a-z-]+\s+){0,2}?search(?:ed|es)?\s+(?:(?:google|bing|the web)\s+)?(?:for|about)\s+/gi;
const NO_WHOSE = /\b(?:by (?:our |an |a )?estimates?|(?:in|over) (?:the )?(?:recent|last few|past few) (?:months?|weeks?))\b/i;
const TO_DO = /^(add|build|write|put|make|name|list|show|answer|say|fix|start|give)\b|,\s*so (add|build|write|put|make|name|list|show|answer|say|fix|start|give)\b/i;
const MOST = /\b(?:more than any(?:thing)? (?:other|else)|the most\b|most (?:often|searched|asked)|(?:search(?:es|ed)?|types?|typed)\b[^.]{0,80}?\bmost\b(?! (?:buyers|people|of))|(?:biggest|largest|highest) (?:search|number|count))/i;
const ANSWERS = /\banswer(s|ing|ed)?\b/i;
const hostOf = (s) => String(s || "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
const siteOf = (row) => hostOf(row?.domain || row?.url);
const sameSite = (host, domain) => !!host && !!domain && (host === domain || host.endsWith("." + domain));
const sameSearch = (a, b) => words(a).join(" ") === words(b).join(" ");
export function truthLines({ pewp, answer }) {
  const out = [], files = new Map();
  const read = (file) => { if (!files.has(file)) { let j = null; try { j = JSON.parse(fs.readFileSync(path.join(pewp, file), "utf8").replace(/^\uFEFF/, "")); } catch { /* none */ } files.set(file, j); } return files.get(file); };
  const business = read("approved/business.json") || read("business.json") || {};
  const trade = new Set([business.offer, business.industry === "general" ? "" : business.industry, business.kind, business.vocabulary].flat().flatMap((x) => words(typeof x === "string" ? x : "")).filter((w) => w.length > 2 && !NOT_TRADE.has(w)).map((w) => w.replace(/s$/, "")));
  const own = words(business.name).filter((w) => w.length > 2 && !NOT_TRADE.has(w));
  const pointers = (s) => [...String(s).matchAll(/\{\{([^{}#]+)#([^{}]+)\}\}/g)].map((m) => {
    const file = m[1].trim(), segs = m[2].trim().split(/[.[\]]+/).filter(Boolean), key = segs[segs.length - 1], walk = (to) => segs.slice(0, to).reduce((x, k) => x?.[k], read(file));
    const holder = walk(segs.length - 1), o = segs.lastIndexOf("organic"), search = o >= 0 && segs.length === o + 3 ? walk(o) : null, result = search?.organic?.[segs[o + 1]];
    return { raw: m[0], file, segs, key, holder, value: holder?.[key], counted: Object.entries(holder || {}).some(([k, v]) => COUNT_KEY.test(k) && Number(v) > 0),
      pick: result ? { search, place: Number(segs[o + 1]) + 1, of: search.organic.length, host: siteOf(result) } : null };
  });
  const mine = hostOf(business.domain), signed = (read("approved/competitors.json")?.rows || []).map(siteOf).filter(Boolean), firms = read("research/web-rivals.json")?.showing?.firms || [];
  // the searches that were run: every list of results held, and the searches a directory named a firm for
  const serp = read("research/serp.json") || {}, ran = [...(serp.captures || []), ...(serp.forDemand || []), ...(read("research/web-rivals.json")?.directories || [])].map((c) => c?.query).filter(Boolean);
  const wasRun = (p) => Array.isArray(p.holder?.organic) || p.counted || (typeof p.value === "string" && ran.some((q) => sameSearch(q, p.value)));
  const isFirm = (p) => p.file === "research/web-rivals.json" && p.segs[1] === "firms";
  // a named rival: a signed one, or a firm of the counted list
  const namedSite = (p) => (p.file === "approved/competitors.json" && p.segs[0] === "rows") || (isFirm(p) && /^(name|domain)$/.test(p.key)) ? siteOf(p.holder) : "";
  const printed = (cell) => { let s = String(cell ?? ""); for (const p of pointers(s)) s = s.split(p.raw).join(p.value === undefined || p.value === null ? "" : String(p.value)); return s.trim(); };
  // the list a pointed number comes from (file#list[i].path) and every row of it that could be shown; null when it is no list of search counts
  const listOf = (p) => {
    const i = p.segs.findLastIndex((s) => /^\d+$/.test(s)); if (i < 0 || !/impressions|searches|volume|showings|clicks/i.test(p.segs.join("."))) return null;
    const rows = p.segs.slice(0, i).reduce((x, k) => x?.[k], read(p.file)), of = (row) => Number(p.segs.slice(i + 1).reduce((x, k) => x?.[k], row));
    if (!Array.isArray(rows)) return null;
    const shown = rows.filter((row) => !Object.entries(row || {}).some(([key, value]) => offTrade({ key, value }))).map(of).filter((n) => n > 0);
    return { id: p.file + "#" + p.segs.slice(0, i).join(".") + "#" + p.segs.slice(i + 1).join("."), at: Number(p.segs[i]), value: of(rows[p.segs[i]]), shown };
  };
  // "most" is said only of the highest of its list
  const most = (text, at) => {
    if (!MOST.test(text)) return;
    const ps = pointers(text), numbers = ps.map(listOf).filter(Boolean);
    let high = numbers.length ? numbers.some((n) => n.value >= Math.max(...n.shown)) : ps.some((p) => {
      const i = p.segs.findLastIndex((s) => /^\d+$/.test(s)), rows = i < 0 ? null : p.segs.slice(0, i).reduce((x, k) => x?.[k], read(p.file));
      const count = (row) => Math.max(0, ...Object.entries(row || {}).map(([k, v]) => (COUNT_KEY.test(k) ? Number(v?.value ?? v) || 0 : 0)));
      return Array.isArray(rows) && count(rows[p.segs[i]]) > 0 && count(rows[p.segs[i]]) >= Math.max(...rows.map(count));
    });
    if (!high) out.push(at + ': this says "most" or "more than any other", and the value it points to is not the highest of its list: point to the highest, or leave these words out');
  };
  // counts set side by side hold the highest rows of their list, so none that is higher is left out
  const highest = (cells, at) => {
    const lists = new Map();
    for (const n of cells.flatMap((c) => pointers(c)).map(listOf).filter(Boolean)) { if (!lists.has(n.id)) lists.set(n.id, { shown: n.shown, held: new Map() }); lists.get(n.id).held.set(n.at, n.value); }
    for (const { shown, held } of lists.values()) {
      const had = [...held.values()].filter((v) => v > 0).sort((x, y) => y - x), top = [...shown].sort((x, y) => y - x).slice(0, had.length);
      if (had.length > 1 && had.some((v, k) => v < top[k])) out.push(at + ": higher rows of the same list are left out: show the highest rows of the list (the highest is " + top[0] + "), or leave this out");
    }
  };
  const table = (t, at) => {
    const cols = t.columns.map(String), rows = t.rows.map((r) => (Array.isArray(r) ? r : [])), cells = rows.map((r) => cols.map((_, k) => printed(r[k])));
    const sites = cols.map((_, k) => rows.map((r) => pointers(r[k] ?? "").map((p) => p.pick?.host || namedSite(p)).find(Boolean) || ""));
    const shows = cols.some((c) => /show|come|appear/i.test(c)) || sites.some((s) => s.some(Boolean));
    const numeric = cols.map((_, k) => cells.filter((r) => /^[\d.,]+%?$/.test(r[k])).length > 0);
    cols.forEach((c, k) => {
      if (rows.length > 1 && cells[0][k] && cells.every((r) => r[k].toLowerCase() === cells[0][k].toLowerCase())) out.push(at + ".columns[" + k + "]: every row says the same in this column, so it is no column: leave it out");
      if (ANSWERS.test(c) && sites.some((s) => s.some(Boolean))) out.push(at + ".columns[" + k + ']: a site in these results is one that shows up, not one known to answer: the column says "site that shows up"');
    });
    rows.forEach((r, i) => {
      if (cols.some((_, k) => !cells[i][k] || (numeric[k] && !/^[\d.,]+%?( |$)/.test(cells[i][k])))) out.push(at + ".rows[" + i + "]: this row has an empty cell or no number under a number: leave the row out");
      const twice = shows && sites.map((s) => s[i] && s.indexOf(s[i]) < i && s[i]).find(Boolean);
      if (twice) out.push(at + ".rows[" + i + "]: " + twice + " already stands in this table: name each firm once, with its count");
    });
    highest(rows.flat(), at + ".columns[0]");
  };
  // one unit is what a reader reads together: a line, a row of a table under its headings, a card
  const who = (text, at, columns = []) => {
    const ps = pointers(text), picks = ps.filter((p) => p.pick), searches = ps.filter((p) => !p.pick && PHRASE_KEY.test(p.key) && typeof p.value === "string");
    for (const { pick } of picks) {
      if (searches.length && !searches.some((q) => sameSearch(q.value, pick.search.query))) out.push(at + ": " + pick.host + " was read in the results of another search: point to the search whose results hold it");
      const own = sameSite(pick.host, mine), rival = signed.some((d) => sameSite(pick.host, d)), firm = ps.some((p) => isFirm(p) && p.key === "searches" && sameSite(pick.host, siteOf(p.holder)));
      const line = at + ": " + pick.host + " is result " + pick.place + " of " + pick.of + " for this search: name only the first result, a firm of showing.firms with its count (showing.firms[].searches) or a signed rival that stands in these results";
      if (pick.place > 1 && !own && !rival && !firm && !out.includes(line)) out.push(line);
    }
    const lists = searches.map((q) => q.holder?.organic).filter(Array.isArray), counted = ps.some((p) => COUNT_KEY.test(p.key) && Number(p.value) > 0);
    if (!lists.length || counted) return;
    for (const p of ps) {
      const site = namedSite(p), says = columns.some((c) => /show|come|appear/i.test(c)) || text.split(p.raw).slice(1).some((after) => /^[^.{}]{0,20}\b(shows? up|comes? up|appears)\b/i.test(after));
      if (site && says && !lists.some((list) => list.some((r) => sameSite(siteOf(r), site)))) out.push(at + ": " + site + " stands in none of this search's results, so it is not said to show up for it");
    }
  };
  const offTrade = (p) => trade.size && PHRASE_KEY.test(p.key) && typeof p.value === "string" && words(p.value).length > 1 && !words(p.value).some((w) => trade.has(w.replace(/s$/, "")) || own.includes(w));
  (Array.isArray(answer?.charts) ? answer.charts : []).forEach((c, i) => highest((Array.isArray(c?.items) ? c.items : []).map((it) => it?.value ?? ""), "$.charts[" + i + "].items"));
  (function walk(v, at, inUnit) {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, at + "[" + i + "]", inUnit));
    if (isObj(v)) {
      const card = typeof v.value === "string" && /^\$\.(numbers|have)\[\d+\]$/.test(at);
      if (card) who([v.value, v.label, v.text].filter(Boolean).join(" "), at);
      if (Array.isArray(v.columns) && Array.isArray(v.rows)) { table(v, at); v.rows.forEach((row, i) => { if (Array.isArray(row)) who(row.join(" | "), at + ".rows[" + i + "]", v.columns.map(String)); }); }
      if (card) most([v.value, v.label, v.text].filter(Boolean).join(" "), at);
      return Object.entries(v).forEach(([k, x]) => walk(x, at + "." + k, inUnit || card || (k === "rows" && Array.isArray(v.columns))));
    }
    if (typeof v !== "string") return;
    if (!inUnit) { who(v, at); most(v, at); }
    const ps = pointers(v);
    // a search is said to be made only with the pointer of one that was run
    for (const m of v.matchAll(SAID_SEARCH)) {
      if (/searches\s+for\s+$/i.test(m[0]) && /^what\b/i.test(v.slice(m.index + m[0].length))) continue;   // "the searches for what you sell" names no one search
      const rest = v.slice(m.index + m[0].length), next = /^["'\u201c\u2018\s]*\{/.test(rest) ? ps.find((p) => rest.indexOf(p.raw) >= 0 && rest.indexOf(p.raw) < 3) : null;
      if (!rest.replace(/^["'\u201c\u2018\s]+/, "").startsWith("{place:") && !(next && wasRun(next))) out.push(at + ": this says a search was made: say only a search that was run, as the pointer to it, never in your own words");
    }
    const vague = NO_WHOSE.exec(v);
    if (vague) out.push(at + ': "' + vague[0] + '" does not say whose count or how long: leave these words out (the program says it under a count from a search engine)');
    if (/^\$(\.verdict|\.sections\[\d+\]\.lede)$/.test(at)) {
      const t = v.replace(/\b(your|our)\s+(rivals?|competitors?)(?=(?:'s|')?\s+(?:have|has|pages?|sites?|websites?)\b)/gi, "$2"), aboutUs = /\b(you|your|yours|we|our|us)\b/i.test(t) || /\{place:/.test(v) || ps.some((p) => /(^|\/)business\.json$/.test(p.file));
      const onlyRival = ps.length ? ps.every((p) => /competitor|rival/i.test(p.file) || (p.pick && !sameSite(p.pick.host, mine))) : /\b(rivals?|competitors?|their)\b/i.test(v);
      if (!aboutUs && !TO_DO.test(v.trim()) && onlyRival && /\bpages?\b/i.test(v)) out.push(at + ": this speaks only of a rival's page: say what it means for the business or what to do, or leave it out");
    }
    if (TYPED.test(v) && ps.length && !ps.some((p) => p.counted)) out.push(at + ': no count in the data for this search, so nobody is said to type or search it: write "a search we would build a page for"');
    for (const p of ps.filter(offTrade)) out.push(at + ': the search "' + p.value + '" holds no word of the trade of this business: leave it out');
    if (ps.some((p) => Number(p.value) <= 1 && p.value !== null && p.value !== "" && new RegExp(p.raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+(different|spellings|versions)\\b", "i").test(v))) out.push(at + ": with one there is no difference to tell: leave this out");
    if (LOOKED.test(v)) out.push(at + ": this says what was looked at, which is no finding: say what was found, or leave it out");
    if (new Set(ps.map((p) => p.raw)).size < ps.length) out.push(at + ": the same number or name stands twice in one line: say it once");
  })(answer, "$");
  for (const [list, key, text] of [["numbers", "value", "label"], ["have", "value", "text"]]) (Array.isArray(answer?.[list]) ? answer[list] : []).forEach((c, i) => {
    const a = pointers(c?.[key]).map((p) => p.raw);
    if (pointers(c?.[text]).some((p) => a.includes(p.raw))) out.push("$." + list + "[" + i + "]: the same number stands twice in one card: say it once");
  });
  (Array.isArray(answer?.have) ? answer.have : []).forEach((c, i) => { if (pointers(c?.value).some((p) => p.value !== null && p.value !== "" && typeof p.value !== "object" && Number(p.value) === 0)) out.push("$.have[" + i + "]: a zero is nothing the business already has: leave this card out"); });
  return out;
}

// OWN-NUMBERS: none of the model's numbers stands (a rival's, or refused for any other reason): the code's cards of the business's own numbers take their place
export function standOwn({ pewp, profile, answer, lines }) {
  const numbers = Array.isArray(answer?.numbers) ? answer.numbers : [];
  if (!numbers.length || !numbers.every((_, i) => lines.some((l) => l.includes("$.numbers[" + i + "]")))) return null;
  const cards = ownCards(pewp).filter((c) => !checkAnalysis({ pewp, profile, analysis: { numbers: [c] } }).problems.length).slice(0, 3);
  return cards.length ? { ...answer, numbers: cards } : null;
}

export function checkWriter({ pewp, profile, answer, fixIds = [], fixEvidence = null, fileTopics = null, gatheredStations = [] }) {
  const lines = [], say = (at, what) => { const l = at + ": " + what; if (!lines.includes(l)) lines.push(l); };
  if (!isObj(answer)) return { lines: ["$: the answer is not a JSON object"], checked: null, rows: [], pages: 0 };
  const { charts = [], ...base } = answer;
  for (const l of checkShape(base, { gatheredStations, fixIds, floor: true, fixEvidence, fileTopics, maxSections: WRITER_MAX_SECTIONS, maxPlan: WRITER_MAX_PLAN, topics: WRITER_TOPICS, minSections: minSectionsFor(gatheredStations), minPages: minPagesFor(gatheredStations) })) say("shape", l);
  // coverage (HEAD for the owner 2026-12-13): a gathered topic among these has a section of its own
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

  for (const l of [...truthLines({ pewp, answer }), ...notOwnLines(pewp, answer), ...truthOwnLines(pewp, answer)]) if (!lines.includes(l)) lines.push(l);

  // T1, T3, T5: every pointer resolves, no digit outside one
  const r = checkAnalysis({ pewp, profile, analysis: answer });
  for (const p of r.problems) say(p.at, p.what + ": " + p.reason);
  for (const x of wrongCounts(pewp, r.rows)) say(x.at, "prints " + x.printed + ", and the raw pages and answers hold " + x.raw + " (" + x.file + "#" + x.where + "): leave it out");

  // REPORT-ONE-PASS 7: no excuse either. What was not gathered stays on the internal sheet, so the report does not speak of it (read before the values are filled: a gathered title is not our excuse)
  (function walk(v, at) {
    if (typeof v === "string") { const m = EXCUSE.exec(v.replace(/\{\{[^{}]*\}\}/g, "x")); if (m) say(at, '"' + m[0] + '" is an excuse: what was not gathered is left out of the report, with no word about it'); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, at + "[" + i + "]"));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, at + "." + k);
  })(answer, "$");

  // S4, S5: no gap word in what the reader will see
  (function walk(v, at) {
    if (typeof v === "string") { const gw = gapWord(v); if (gw) say(at, 'the word "' + gw + '" is not allowed in the report (a status word, a word in capitals, a code or a file name)'); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, at + "[" + i + "]"));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, at + "." + k);
  })(r.checked, "$");
  return { lines, checked: r.problems.length ? null : r.checked, rows: r.rows, pages };
}

export { TOPICS };
