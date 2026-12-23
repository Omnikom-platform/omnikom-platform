// plan/site.json, the file the site is built from (order: HEAD 2026-12-23, chain-4 and chain-6; its shape is format-site.md of PLAN-ROWS, agreed with SITES), and what it asks of the plan:
// 1 the business's own live pages that no search took stay in the plan at their own address; 2 every distinct fact of the business has ONE home, the page it fits best, and the other
// pages link to it; 3 a NEW page with too few facts of its own is left out by name, before links, menu and briefs are made. The facts are the business's own sentences on its own pages
// (the newest complete snapshot) and the dated town facts the run holds. Nothing is invented: what is not held is null or [].
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { existingPages } from "./research.mjs";
import { tokens, overlap, slugify, THRESHOLD } from "./lib-text.mjs";
import { normPath } from "./lib-site.mjs";
import { servicesOf } from "./lib-phrase-sheet.mjs";
import { GENERAL, tradeOf } from "./lib-industry.mjs";

export const SITE_FILE = "site.json"; // in plan/
// HEAD's signing rule of 2026-12-23: a new page has 3 facts of its own (2 for about), a page of the business's own 1; at most 60 pages
export const NEW_PAGE_FACTS = 3, NEW_ABOUT_FACTS = 2, OWN_PAGE_FACTS = 1, MAX_PAGES = 60, MAX_FACTS = 24, MAX_ALSO = 6;
const seg = (words) => new RegExp("(?:^|/)(?:" + words + ")(?:-|/|$)");
// what a page is for, by its address: the words its facts use (talk), the kinds of fact it collects, its schema and its length
export const PURPOSE = {
  legal: { at: /privacy|terms|cookie|disclaimer|disclosure|accessibility|refund-policy|(?:^|\/)legal\/?$|legal-notice/, schema: ["WebPage"], range: [150, 4000] },
  contact: { at: seg("contact|contact-us|get-in-touch|book|booking|schedule|apply|quote|request|demo|consultation"), schema: ["ContactPage"], range: [60, 700] },
  about: { at: seg("about|about-us|our-story|who-we-are|our-team|meet"), schema: ["AboutPage"], range: [250, 1500], talk: "founded founder owner owned family team since started years story company licensed", kinds: ["person", "law"] },
  pricing: { at: /(?:^|\/)(?:pric|costs?|fees|rates|plans|packages)/, talk: "price pricing cost fee pay paid charge month deposit refund free", kinds: ["price"] },
  guarantee: { at: /guarantee|warranty/, talk: "guarantee warranty replace replacement refund credit cover free charge return fix month year", kinds: ["proof"] },
  process: { at: /how-it-works|how-we-work|process/, talk: "step first then next after before day hour book call confirm schedule start", kinds: ["process"] },
  proof: { at: seg("reviews?|testimonials?|case-stud(?:y|ies)|results|portfolio|gallery|our-work"), talk: "review rated customer result award case", kinds: ["proof"] },
  questions: { at: /faq|questions/, schema: ["FAQPage"], kinds: [] },
  guide: { at: seg("blog|news|articles?|guides?|resources?|learn|tips"), schema: ["Article"] },
};
const ALWAYS = new Set(["home", "about", "contact", "pricing", "questions", "legal"]); // the business's own page of this kind stays also when no fact is given to it
const NO_FACTS = new Set(["contact", "legal"]);
const NOT_A_PAGE = /\.(?:pdf|xml|txt|jpe?g|png|webp|zip)$|\/(?:page|tag|category|author|search|cart|checkout|login|404|thank-you|thanks)(?:\/|$)/i;
// how a page of the business's own is searched for and named in a link, when no search took it: by what it is for, else by the words of its address
const CALLED = { about: (b) => ["about " + b, "about us"], pricing: (b) => [b + " pricing", "pricing"], guarantee: (b) => [b + " guarantee", "our guarantee"], process: (b) => ["how " + b + " works", "how it works"], questions: (b) => [b + " questions", "questions and answers"], contact: (b) => ["contact " + b, "contact us"] };
const lastWords = (p) => p.split("/").filter(Boolean).at(-1)?.replace(/-/g, " ") || "";
const ASKS = [["pricing", /\b(?:costs?|prices?|pricing|rates|fees|how much)\b/i], ["guarantee", /\b(?:guarantees?|warranty)\b/i], ["proof", /\breviews?\b/i], ["process", /\bhow (?:does|do|it)\b.*\bworks?\b/i]];
const askOf = (phrase) => ASKS.find(([, re]) => re.test(phrase))?.[0] || null;
export const purposeOf = (p) => (p === "/" ? "home" : Object.keys(PURPOSE).find((k) => PURPOSE[k].at.test(p.toLowerCase())) || "service");

// ---- the business's own pages ----
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const ENT = { nbsp: " ", amp: "&", quot: '"', ldquo: '"', rdquo: '"', rsquo: "'", lsquo: "'", mdash: "\u2014", ndash: "\u2013", hellip: "...", lt: "<", gt: ">", trade: "", reg: "", copy: "" };
const plain = (h) => h.replace(/(\d)(?:<[^>]+>)+(?=(?!(?:st|nd|rd|th)\b)[a-z])/gi, "$1 ").replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (_, n) => ENT[n.toLowerCase()] ?? " ")
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const BLOCK = /<\/?(?:p|li|ul|ol|div|section|article|header|table|tr|td|th|dt|dd|dl|blockquote|figure|figcaption|summary|details|br|hr|button|label)\b[^>]*>/gi;
const ENDS = /(?<!\b(?:St|Mt|Ft|Dr|Mr|Mrs|Ms|Jr|Sr|Inc|Co|No|vs)\.)(?<=[.!?])\s+(?=[A-Z0-9"$])/;
// the page's own words: [{ text, head }], a heading or one sentence each; the menu, the foot, forms and quoted people are not the page speaking
export function sentencesOf(html) {
  const main = (html.match(/<main\b[\s\S]*<\/main>/i) || [html.replace(/<header\b[\s\S]*?<\/header>/gi, "\n")])[0];
  return main.replace(/<(script|style|svg|template|noscript|nav|footer|form|iframe|blockquote)\b[\s\S]*?<\/\1>/gi, "\n").replace(/<(h[1-6]|summary)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, h, x) => "\n\u0001" + (h.toLowerCase() === "h1" ? "\u0002" : "") + plain(x) + "\n").replace(BLOCK, "\n").split("\n")
    .flatMap((l) => { const head = l.startsWith("\u0001"), top = l.startsWith("\u0001\u0002"), t = plain(l.replace("\u0001", "").replace("\u0002", "")); return head ? [{ text: t, head, top }] : t.split(ENDS).map((text) => ({ text: text.trim(), head })); }).filter((s) => s.text);
}
export function livePages(pewp) {
  const snapshots = path.join(pewp, "..", "snapshots"), out = new Map();
  for (const x of existingPages({ loc: { snapshots } })) {
    const at = normPath(x.path); if (out.has(at) || NOT_A_PAGE.test(x.path) || !(x.title || x.h1)) continue;
    const dir = path.join(snapshots, x.snapshot, "pages", x.slug), head = read(path.join(dir, "head.html")), sentences = sentencesOf(read(path.join(dir, "body.html")));
    const body = read(path.join(dir, "body.html")), links = (scheme) => [...new Set([...body.matchAll(new RegExp("href=[\"']" + scheme + ":([^\"'?]+)", "gi"))].map((m) => decodeURIComponent(m[1]).trim()).filter(Boolean))];
    const description = plain((head.match(/<meta\b[^>]*name=["']description["'][^>]*>/i) || [""])[0].match(/content=(["'])([\s\S]*?)\1/i)?.[2] || "");
    out.set(at, { path: at, snapshot: path.join(snapshots, x.snapshot), url: x.url, date: x.snapshot.slice(0, 10), title: plain(x.title), h1: plain(x.h1), description, purpose: purposeOf(at), sentences, contacts: { tel: links("tel"), mail: links("mailto") },
      headings: sentences.filter((s) => s.head).map((s) => s.text), questions: purposeOf(at) === "legal" ? [] : [...new Set(sentences.filter((s) => s.text.endsWith("?") && s.text.split(" ").length >= 3 && (s.head || purposeOf(at) === "questions")).map((s) => s.text))] });
  }
  return [...out.values()];
}

// ---- the facts ----
const CALL = /^(?:book|call|get|start|see|learn|read|click|contact|schedule|apply|request|talk|ask|discover|explore|join|sign|try|let|find|tell|stop|imagine|ready|view|browse|download|subscribe|follow|share|submit|enter|choose|select|check|visit|meet|welcome|thank|skip|back|home)\b/i;
const KINDS = [
  ["price", /\$\s?\d/], ["proof", /\b(?:guaranteed?|warranty|refund(?:ed|s)?|covered for|free of charge|at no (?:extra |additional )?(?:cost|charge)|make it right)\b/i],
  ["price", /\b(?:no|free|flat|set-?up|monthly|hourly|per)\b[^.]{0,40}\b(?:fees?|costs?|charges?|month|hour|visit|appointment|retainers?|contracts?)\b|\bfree (?:estimates?|quotes?|inspections?|consultations?)\b/i],
  ["law", /\b(?:licen[sc]ed?|insured|bonded|certified|accredited|registered)\b/i], ["person", /\b(?:founded|founders?|family[- ]owned|owned|owner|led by|our team|team of)\b/i],
  ["proof", /\b(?:reviews?|rated|awards?|since (?:19|20)\d\d|years (?:of|in))\b/i], ["process", /\b(?:first|then|next|after|before|within|step|until|once|same day|as soon as)\b/i], ["number", /\d/],
];
const names = (text, name) => !!name && new RegExp("(?<![\\p{L}\\p{N}])" + name.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "iu").test(text);
function kindOfFact(text, { brand, towns, services }) {
  const k = KINDS.find(([, re]) => re.test(text)); if (k) return k[0];
  if (towns.some((t) => names(text, t))) return "place";
  return /^(?:we|our|you|your|every|each|all|no)\b/i.test(text) || names(text, brand) || services.some((s) => overlap(s, text) >= THRESHOLD) ? "service" : null; // else it says nothing about this business
}
const HANGS = /^(?:this|that|these|those|it|they|then|and|but|so|or|both|also)\b|\b(?:for|of|to|with|make|do) (?:them|that|those)\b(?! \w+ing)/i; // it leans on the sentence before it: alone it says nothing
// What a page states, in its own order: { text, say (its words on the page), form }. A sentence stands alone; an answer keeps its question, a list its heading, and a short line under a label
// ("Held appointments") that label: alone they say nothing. Buttons, slogans and lines that lean on the one before are no statements.
const count = (t) => t.split(" ").length;
const isItem = (s) => !!s && !s.head && !/[.!?:]$/.test(s.text) && !/\d/.test(s.text) && s.text.length > 3 && count(s.text) <= 8 && !CALL.test(s.text);
const isLabel = (h) => !!h && !h.top && count(h.text) <= 5 && !/[.!?]$/.test(h.text);
export function statementsOf({ sentences: S }) {
  const out = []; let head = null;
  for (let i = 0; i < S.length; i++) {
    const s = S[i];
    if (s.head) {
      head = s; if (!s.text.endsWith("?")) continue;
      const says = []; while (S[i + 1] && !S[i + 1].head && /[.!]$|\d/.test(S[i + 1].text) && count(says.join(" ")) < 45) says.push(S[++i].text);
      if (count(says.join(" ")) >= 3) out.push({ text: s.text + " " + says.join(" "), say: says.join(" "), form: "answer" });
      continue;
    }
    if (isItem(s)) {
      const items = [s.text]; while (isItem(S[i + 1])) items.push(S[++i].text);
      if (items.length >= 3 && head && !head.text.endsWith("?")) out.push({ text: head.text.replace(/[.!:]$/, "") + ": " + items.slice(0, 12).join("; ") + ".", say: items.join(" "), form: "list" });
      continue;
    }
    const say = s.text.replace(/^(?:yes|no)[.,]\s+(?=[A-Z0-9$])/, "").replace(/^(?:then|and|but|so|also),?\s+(\w)/i, (_, c) => c.toUpperCase()), n = count(say), num = /\d/.test(say);
    if (n < 3 || n > 45 || /[?:]$|^"/.test(say) || HANGS.test(say) || /^(?:call|text|e-?mail|phone)\b/i.test(say) || (CALL.test(say) && n < 8 && !num) || (!/[.!]$/.test(say) && !num) || (n < 5 && !num && !/^(?:no|never|all|every|only|free)\b/i.test(say))) continue;
    out.push({ text: isLabel(head) && n < 8 && !/^no\b/i.test(say) && !tokens(head.text).every((w) => tokens(say).includes(w)) ? head.text + ": " + say : say, say, form: "sentence" });
  }
  return out;
}
const digits = (s) => (s.match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[,.]+$/, "")).sort().join("|");
const alike = (a, b) => { if ((a.form === "answer") !== (b.form === "answer") || digits(a.text) !== digits(b.text)) return false; let n = 0; for (const w of a.words) if (b.words.has(w)) n++; return n / (a.words.size + b.words.size - n || 1) >= 0.75; };
// one row per distinct fact: { text, kind, weak (it does not name the business, its service or a number: true of its own page only), form, words, at (the pages it stands on), town, page (a fact of the record or the run belongs to its page), source }
export function factsOf(live, { brand, towns = [], services = [], records = {} }) {
  const out = [];
  for (const p of live) if (p.purpose !== "legal") for (const { text, say, form } of statementsOf(p)) {
    const kind = kindOfFact(say, { brand, towns, services });
    const f = { text, kind: kind || "service", weak: !kind, form, words: new Set(tokens(form === "answer" ? text : say)), at: new Set([p.path]), town: towns.find((t) => names(say, t)) || null, page: null, source: { what: "the client's own page", url: p.url, date: p.date } };
    const known = out.find((x) => alike(x, f)); if (known) known.at.add(p.path); else out.push(f);
  }
  for (const [at, r] of Object.entries(records)) for (const f of r?.facts || []) {
    const text = [f.label || f.name, f.text || f.value].filter((x) => x !== undefined && x !== null && x !== "").join(": ");
    if (text && f.source && f.date) out.push({ text, kind: "number", weak: false, form: "record", words: new Set(tokens(text)), at: new Set(), town: null, page: at, source: { what: String(f.source), ...(f.url ? { url: f.url } : { file: "plan/programmatic-data.json" }), date: String(f.date).slice(0, 10) } });
  }
  return out;
}
// What the signed record says stands first on the home page, in the record's own words: what the business does, for whom, where (HEAD, 2026-12-23 4:18 AM: one refused home page and no plan is signed)
export function recordFacts(business, { places = [], audience = null, date = null } = {}) {
  const b = business.name, stop = (t) => { const x = String(t || "").replace(/\s+/g, " ").trim(); return x && !/[.!?]$/.test(x) ? x + "." : x; };
  const where = places.map((p) => [p.city, p.state].filter(Boolean).join(", ")), sells = (Array.isArray(business.services) ? business.services : []).map((s) => String(s?.name ?? s).trim()).filter(Boolean);
  return [["What " + b + " does: " + stop(business.offer), "service", business.offer], ["Services of " + b + ": " + sells.slice(0, 20).join("; ") + ".", "service", sells.length > 1],
    ["Who " + b + " serves: " + stop(audience), "service", audience], ["Where " + b + " works: " + where.slice(0, 20).join("; ") + ".", "place", where.length]]
    .filter(([, , held]) => held).map(([text, kind]) => ({ text, kind, weak: false, form: "record", words: new Set(tokens(text)), at: new Set(["/"]), town: null, page: "/", source: RECORD(date) }));
}

// Each fact goes to the page it fits best: shared words count, those of the page's main search three times, a word many pages use counts less. A word only this page is about (crown, liner)
// decides before the general ones (cost, free, first). What the business says stays on ONE of the pages that say it, or goes to a NEW page on that very subject; the home page keeps what the record
// says and what it alone says.
const TALK = new Set(Object.values(PURPOSE).flatMap((p) => tokens(p.talk || "")));
function give(facts, list) {
  const df = new Map(), mains = new Map(); for (const p of list) { p.facts = []; for (const w of p.words) df.set(w, (df.get(w) || 0) + 1); for (const w of p.main) if (!TALK.has(w)) mains.set(w, (mains.get(w) || 0) + 1); }
  const holds = new Set(list.filter((p) => !NO_FACTS.has(p.purpose)).map((p) => p.path));
  const fit = (f, p) => {
    if (f.page) return f.page === p.path ? 99 : 0;
    const said = f.at.has(p.path), homes = [...f.at].filter((x) => holds.has(x)).length;
    if (p.purpose === "legal" || (p.purpose === "contact" && !(said && f.at.size === 1)) || (p.path === "/" && homes > 1)) return 0; // a contact page keeps what it alone says and needs no more
    if (!said && (f.weak || f.form !== "sentence" || (homes > 0 && !p.isNew))) return 0;
    if (f.town && p.town && f.town !== p.town) return 0;
    let s = [...f.words].some((w) => p.main.has(w) && mains.get(w) === 1) ? 2.5 : 0;
    for (const w of f.words) if (p.words.has(w)) s += (p.main.has(w) && mains.has(w) ? 3 : 1) / Math.sqrt(df.get(w));
    if (PURPOSE[p.purpose]?.kinds?.includes(f.kind)) s += 1.5;
    if (f.form === "answer" && p.purpose === "questions") s += 4;
    if (f.town && f.town === p.town) s += 3;
    if (f.at.has(p.path)) s += f.at.size === 1 ? 1 : 0.5;
    return p.path === "/" ? s - 0.5 : s;
  };
  const order = (a, b) => b.s - a.s || a.p.path.localeCompare(b.p.path);
  const fits = facts.map((f) => ({ f, by: list.map((p) => ({ p, s: fit(f, p) })).filter((x) => x.s > 0).sort(order) }));
  for (const x of fits) { x.now = x.by[0]?.p || null; x.now?.facts.push(x.f); }
  // a page of the business that is left with none takes the one that fits it best from a page that can spare it
  for (const p of list) if (!p.isNew && !p.facts.length && !NO_FACTS.has(p.purpose)) {
    const spare = fits.filter((x) => x.now && x.now.facts.length > Math.max(x.now.need, 1)).map((x) => ({ x, p: x.now, s: x.by.find((y) => y.p === p)?.s || 0 })).filter((y) => y.s > 0).sort(order)[0];
    if (spare) { const { x } = spare; x.now.facts.splice(x.now.facts.indexOf(x.f), 1); x.now = p; p.facts.push(x.f); }
  }
}
const viewOf = (pg, town) => {
  const c = pg.cluster, o = pg.own || pg.live, said = [...(c ? [c.primaryQuery, ...(c.queries || []), ...(c.secondaryQueries || [])] : []), ...(o ? [o.h1, o.title, ...o.headings] : []), pg.head || ""];
  const purpose = pg.path === "/" ? "home" : (c && askOf(c.primaryQuery)) || purposeOf(pg.path);
  const main = new Set(tokens(c ? c.primaryQuery : o ? o.h1 + " " + pg.path.replace(/[/-]+/g, " ") : pg.head || ""));
  const need = pg.kind === "hub" || purpose === "home" || NO_FACTS.has(purpose) ? 0 : pg.isNew ? (purpose === "about" ? NEW_ABOUT_FACTS : NEW_PAGE_FACTS) : OWN_PAGE_FACTS;
  return { pg, path: pg.path, purpose, isNew: !!pg.isNew, need, town, main, words: new Set([...main, ...said.flatMap(tokens), ...tokens(PURPOSE[purpose]?.talk || "")]), facts: [] };
};

// What plan-site.mjs calls once it has chosen its pages. pages: its own page objects. floor: a page with too few facts of its own leaves (the signing rule); without it nothing leaves.
// -> { pages, leftOut: [{ id, phrase, kind, reason }], kept (own pages that stay) }; each page now holds facts, purpose and, for the business's own, own
export function settle({ business, pages, live, chosen, places = [], records = {}, audience = null, day = null, floor = false, rowIdOf = () => undefined, no = () => false }) {
  const at = new Map(pages.map((p) => [p.path, p])), towns = places.map((p) => p.city), leftOut = [], townOf = (pg) => (pg.cluster?.location ? towns.find((t) => names(pg.cluster.location, t)) || null : null);
  // A search the business has a page for already is that page's search ("sweep cost" is /pricing/, "chimney repair springfield" is /chimney-repair/), never a new page beside it
  for (const pg of [...pages].filter((p) => p.isNew && p.cluster).sort((a, b) => (b.cluster.priority || 0) - (a.cluster.priority || 0))) {
    const c = pg.cluster, main = new Set(tokens(c.primaryQuery)), known = new Set([...towns.flatMap(tokens), ...tokens(business.offer), ...tokens(business.kind)]), asks = askOf(c.primaryQuery);
    const asked = [...main].filter((w) => !towns.flatMap(tokens).includes(w));
    const its = (l) => { if (asks) return l.purpose === asks; if (l.purpose !== "service") return false; const slug = tokens(lastWords(l.path)), head = new Set(tokens(l.h1 + " " + l.title));
      return (slug.length > 0 && slug.every((w) => main.has(w)) && [...main].filter((w) => !slug.includes(w) && !known.has(w)).length <= 1 && !(slug.length === 1 && main.size > 2 && known.has(slug[0]))) || (asked.length > 1 && asked.every((w) => head.has(w))); };
    const l = live.filter(its).sort((a, b) => tokens(lastWords(b.path)).length - tokens(lastWords(a.path)).length)[0], host = l && at.get(l.path);
    if (!l || (host && (host.townOf0 !== townOf(pg) || !host.cluster))) continue;
    at.delete(pg.path);
    if (!host) { pg.path = l.path; pg.isNew = false; pg.townOf0 = townOf(pg); at.set(l.path, pg); continue; }
    pages = pages.filter((x) => x !== pg); host.cluster.secondaryQueries = [...new Set([...(host.cluster.secondaryQueries || []), c.primaryQuery])];
    for (const m of chosen?.merged || []) if (m.into === c.id) m.into = host.cluster.id;
    chosen?.merged?.push({ id: c.id, phrase: c.primaryQuery, into: host.cluster.id, reason: "the business's own page answers both" });
  }
  for (const l of live) { const pg = at.get(l.path); if (pg) { pg.isNew = false; pg.live = l; } }
  const own = live.filter((l) => !at.has(l.path)).map((l) => ({ cluster: null, path: l.path, kind: "money", isNew: false, own: l, rowId: rowIdOf(l.path) })).filter((pg) => !no(pg.rowId)); // a person's No holds here too
  const facts = [...recordFacts(business, { places, audience, date: day }), ...factsOf(live, { brand: business.name, towns, services: servicesOf(business).map((s) => s.value), records })];
  let list = [...pages, ...own].map((pg) => viewOf(pg, townOf(pg)));
  const leave = (v, reason) => {
    list = list.filter((x) => x !== v); const c = v.pg.cluster;
    leftOut.push({ id: c ? c.id : (v.pg.own ? "own" : "page") + "-" + (slugify(v.path) || "home"), phrase: c ? c.primaryQuery : v.pg.own?.h1 || v.pg.own?.title || v.pg.head || v.path, kind: v.pg.own ? "own-page" : "no-facts", reason, ...(v.pg.own ? { row: v.pg.rowId } : {}) });
    for (const m of (chosen?.merged || []).filter((m) => c && m.into === c.id)) { chosen.merged.splice(chosen.merged.indexOf(m), 1); leftOut.push({ id: m.id, phrase: m.phrase, kind: "no-facts", reason }); }
  };
  for (;;) { // the weakest leaves first and its facts go to the pages that stay
    give(facts, list);
    if (!floor) break;
    const weak = list.filter((v) => v.facts.length < v.need && !(!v.isNew && ALWAYS.has(v.purpose)));
    const v = weak.filter((x) => x.isNew).sort((a, b) => a.facts.length - b.facts.length || b.path.localeCompare(a.path))[0] || weak[0];
    if (v) { leave(v, v.isNew ? "only " + v.facts.length + " fact(s) of its own with a source, a new page needs " + v.need : "the business's own page, but all it says stands on another page of the plan: send its address there"); continue; }
    if (list.length <= MAX_PAGES) break;
    const worth = (x) => (x.path === "/" || (!x.isNew && ALWAYS.has(x.purpose)) ? 1e6 : 0) + (x.pg.cluster ? 1e3 + (x.pg.cluster.priority || 0) : 0) + x.facts.length;
    leave([...list].sort((a, b) => worth(a) - worth(b) || b.path.localeCompare(a.path))[0], "above the " + MAX_PAGES + " pages of one plan: the pages with more to say go first" );
  }
  const paths = new Set(list.map((v) => v.path));
  for (const v of list) {
    Object.assign(v.pg, { facts: v.facts.slice(0, MAX_FACTS), purpose: v.purpose, townOf: v.town });
    v.pg.also = v.isNew || NO_FACTS.has(v.purpose) ? [] : facts.filter((f) => f.form === "sentence" && f.at.has(v.path) && list.some((x) => x !== v && x.facts.includes(f))).slice(0, MAX_ALSO); // said here today, at home elsewhere: the page may name it and links there
    v.pg.factLinks = [...new Set([...v.pg.also.map((f) => list.find((x) => x.facts.includes(f))), ...list.filter((x) => x !== v && x.facts.some((f) => f.at.has(v.path)))].map((x) => x.path))].slice(0, MAX_ALSO);
    if (v.pg.own) v.pg.own = { ...v.pg.own, questions: v.pg.own.questions.filter((q) => { const said = facts.filter((f) => f.form === "answer" && f.text.startsWith(q)); return !said.length || said.some((f) => v.facts.includes(f)); }) }; // a question whose answer stands on another page is asked there
    if (v.pg.own) { let up = v.path; do up = up.replace(/[^/]+\/?$/, ""); while (up.length > 1 && !paths.has(up)); v.pg.parentPath = up.length > 1 ? up : "/"; }
  }
  return { pages: list.map((v) => v.pg), leftOut, kept: own.filter((pg) => paths.has(pg.path)) };
}

// the business's own page keeps its own title, heading, description and outline
export function dress(pg) {
  const o = pg.own, P = PURPOSE[pg.purpose] || {}, [min, max] = P.range || [250, 1600];
  Object.assign(pg, { pretty: CALLED[pg.purpose]?.("")[1] || lastWords(pg.path) || o.h1, title: o.title || o.h1, h1: o.h1 || o.title, metaDescription: o.description || pg.metaDescription, questions: o.questions, outline: o.headings.slice(1, 13).length ? o.headings.slice(1, 13) : pg.outline,
    schema: P.schema || pg.schema, wordRange: { min, max, source: "the client's own page" } });
}

// ---- the file ----
const RECORD = (date) => ({ what: "the client's record", file: "business.json", date });
const bare = (text, brand) => text.replace(new RegExp("\\s*[|\u2013\u2014-]\\s*" + brand.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + ".*$", "i"), "").trim();
// look: what SITES' reader of the saved pages found (siteLook in lib-page-facts.mjs: { logo, colours, fonts, services }), or null; it fills only what the record does not hold
const stem = (s) => tokens(s).map((w) => w.replace(/(?:ing|ers?|s)$/, "")).sort().join(" ");
export function siteDoc({ business, pages, links = [], places = [], live = [], audience = null, planId = null, madeAt, readAt = null, rowOf = () => null, look = null }) {
  const day = String(readAt || madeAt).slice(0, 10), record = RECORD(day), brand = business.name, idOf = (pg) => pg.rowId || "p-" + pg.slug, ids = new Map(pages.map((pg) => [pg.path, idOf(pg)]));
  const facts = pages.flatMap((pg) => pg.facts || []), said = (name) => facts.filter((f) => f.form !== "record" && overlap(name, f.text) >= THRESHOLD).sort((a, b) => a.text.length - b.text.length)[0] || null;
  const held = servicesOf(business), own = (held.length ? held : (Array.isArray(business.services) ? business.services : []).map((s) => ({ value: String(s?.name ?? s).trim() })).filter((s) => s.value)).filter((s, i, l) => l.findLastIndex((x) => stem(x.value) === stem(s.value)) === i), seen = (l) => (Array.isArray(l) ? l : []);
  const services = own.length ? own.map((s) => { const f = said(s.value); return { id: "s-" + slugify(s.value), name: s.value, text: f?.text ?? null, source: f?.source ?? record }; })
    : seen(look?.services).filter((s) => s?.name && s.source?.what).map((s) => ({ id: "s-" + slugify(s.name), name: s.name, text: s.text ?? null, source: s.source }));
  const towns = places.map((p) => ({ id: "t-" + slugify(p.city), name: p.city, region: p.state || null }));
  const used = new Set(), search = (pg) => { // the main search; no two pages share one
    const c = pg.cluster, sib = pages.filter((x) => x.parent === pg.path && x.cluster), shared = sib.length ? [...sib[0].cluster.primaryQuery.toLowerCase().split(/\s+/)].filter((w) => sib.every((x) => x.cluster.primaryQuery.toLowerCase().split(/\s+/).includes(w))).join(" ") : "";
    const h = pg.own ? bare(pg.own.h1 || pg.own.title, brand) : "", about = h && h.split(" ").length <= 5 && !/[.!?,]/.test(h) ? h : pg.own ? lastWords(pg.path) : ""; // a slogan is no search: then the words of its address
    const [phrase, source] = c ? [c.primaryQuery, "searches people make" + (c.support?.length ? " (" + c.support.join(", ") + ")" : "")] : pg.path === "/" ? [brand, "the client's record"]
      : pg.own ? [CALLED[pg.purpose]?.(brand)[0] || (names(about, brand) ? about : brand + " " + about), "the client's own page"] : pg.promptRow ? [pg.head, "a question people ask the assistants"] : [shared ? shared + " areas we serve" : brand + " areas we serve", "the pages below it"];
    let one = phrase.trim(); for (let n = pg.path.split("/").filter(Boolean); used.has(one.toLowerCase()) && n.length; n = n.slice(0, -1)) one = phrase.trim() + " " + n.at(-1).replace(/-/g, " ");
    used.add(one.toLowerCase()); return { phrase: one, source, others: c?.secondaryQueries || [] };
  };
  const P = pages.map((pg) => {
    const s = search(pg), text = [s.phrase, pg.title, pg.h1].join(" "), row = rowOf(pg), svc = services.find((x) => overlap(x.name, text) >= THRESHOLD), asked = pg.own ? { what: "the client's own page", url: pg.own.url, date: pg.own.date } : { what: "what people ask in this search", url: null, date: day };
    return { id: idOf(pg), address: pg.path, kept: !pg.isNew, role: pg.role, kind: ["home", "city-landing", "hub", "situation", "comparison"].includes(pg.kind) ? pg.kind : Object.hasOwn(PURPOSE, pg.purpose) ? pg.purpose : !pg.isNew || pg.kind === "money" ? "service" : pg.kind,
      title: pg.title, h1: pg.h1, metaDescription: pg.metaDescription, search: s, audience: pg.audienceUnsure ? null : audience, service: svc?.id ?? null, town: pg.townOf ? "t-" + slugify(pg.townOf) : null, parent: pg.parent ? ids.get(pg.parent) ?? null : null,
      questions: (pg.questions || []).map((q) => ({ text: q, source: asked })), links: links.filter((l) => l.from === pg.path && ids.has(l.to)).map((l) => ({ to: ids.get(l.to), words: l.anchor })),
      facts: [...(pg.facts || []).map((f) => [f, true]), ...(pg.also || []).map((f) => [f, false])].map(([f, own]) => ({ text: f.text, kind: f.kind, own, source: f.source })), green: row?.green ?? false, note: row?.note?.text ?? null };
  });
  const cr = business.credentials || {}, line = (f) => ({ kind: "line", text: f.text, source: f.source }), found = (re) => { const n = new Map(); for (const l of live) for (const m of l.contacts?.[re] || []) n.set(m, (n.get(m) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
  const B = { name: brand, trade: { file: business.industry || GENERAL, words: String(tradeOf(business) || "").replace(/-/g, " ") || null }, services, towns,
    legal: [...(cr.licenseNumber ? [{ kind: "licence", text: [cr.state, "licence", cr.licenseNumber].filter(Boolean).join(" "), source: record }] : []), ...facts.filter((f) => f.kind === "law").map(line)],
    brand: { colours: business.brand?.colours || business.brand?.colors || seen(look?.colours), logo: look?.logo?.file && look.logo.source ? look.logo : null, fonts: business.brand?.fonts || seen(look?.fonts) }, phone: business.phone || found("tel"), email: business.email || found("mail"), hours: business.hours || null,
    address: (business.locations || []).map((l) => l.address).find(Boolean) || null, social: (business.existing?.socials || []).map((url) => ({ name: (String(url).match(/^https?:\/\/(?:www\.)?([^./]+)/i) || [])[1] || String(url), url, source: record })), pictures: [] };
  return { version: 1, planId: planId || "plan-" + crypto.createHash("sha256").update(JSON.stringify(P)).digest("hex").slice(0, 12), madeAt, business: B, pages: P };
}

// The facts of its own a page of this file needs before a rule signs it (HEAD, 2026-12-23 3:27 AM): sign-by-rule.mjs asks here, so the plan and the signature follow one rule. A new
// page 3 (about 2), a page of the business's own 1, the home page 1 (the record gives it); a list of pages, contact and legal pages none, nor its own about, pricing and questions pages.
export const factsNeeded = (p) => (p.kind === "hub" || NO_FACTS.has(p.kind) ? 0 : p.role === "home" ? 1 : p.kept ? (ALWAYS.has(p.kind) ? 0 : OWN_PAGE_FACTS) : p.kind === "about" ? NEW_ABOUT_FACTS : NEW_PAGE_FACTS);
export function pageProblems(p, all = []) {
  const own = (p.facts || []).filter((f) => f.own).length, need = factsNeeded(p), out = [];
  if (!p.search?.phrase || !p.search.source) out.push("no main search with a source");
  if (all.some((x) => x !== p && x.search?.phrase?.toLowerCase() === p.search?.phrase?.toLowerCase())) out.push("another page has the same main search");
  if (own < need) out.push(own + " fact(s) of its own, " + need + " needed");
  if ((p.facts || []).some((f) => !f.source?.what || !(f.source.url || f.source.file || f.source.date))) out.push("a fact with no source");
  return out;
}
