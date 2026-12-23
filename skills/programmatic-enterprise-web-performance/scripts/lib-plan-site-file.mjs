// plan/site.json, the file the site is built from (order: HEAD 2026-12-23, chain-4 and chain-6; its shape is format-site.md of PLAN-ROWS, agreed with SITES), and what it asks of the plan:
// 1 the business's own live pages that no search took stay in the plan at their own address; 2 every distinct fact of the business has ONE home, the page it fits best, and the other
// pages link to it; 3 a NEW page with too few facts of its own is left out by name, before links, menu and briefs are made. The facts are the business's own sentences on its own pages
// (the newest complete snapshot) and the dated town facts the run holds. Nothing is invented: what is not held is null or [].
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { existingPages } from "./research.mjs";
import { tokens, overlap, slugify, titleCase, THRESHOLD, ANY, subjectOf, sameWords, typedTimes } from "./lib-text.mjs";
import { pageTitle } from "./lib-plan-data.mjs";
import { carriesQuery } from "./lib-growth.mjs";
import { localeOf } from "./lib-rules.mjs";
import { normPath } from "./lib-site.mjs";
import { servicesOf } from "./lib-phrase-sheet.mjs";
import { GENERAL, tradeOf } from "./lib-industry.mjs";
import { ownAddresses } from "./local-nap.mjs";
import { canonicalNap } from "./local-lib.mjs";

export const SITE_FILE = "site.json"; // in plan/
// HEAD's signing rule of 2026-12-23: a new page has 3 facts of its own (2 for about), a page of the business's own 1; at most 60 pages
// (HEAD, 5:31 AM: a page for a service of the signed record 2, one of them the record's own word for it)
export const NEW_PAGE_FACTS = 3, NEW_ABOUT_FACTS = 2, NEW_SERVICE_FACTS = 2, OWN_PAGE_FACTS = 1, MAX_PAGES = 60, MAX_FACTS = 24, MAX_ALSO = 6, MIN_TYPED = 500;
const seg = (words) => new RegExp("(?:^|/)(?:" + words + ")(?:/|$)"), last = (words) => new RegExp("(?:^|/)(?:" + words + ")/?$"); // whole parts of an address: /privacy-fence-installation/ is no legal page, /costume-rental/ no price page
// what a page is for, by its address: the words its facts use (talk), the kinds of fact it collects, its schema and its length
export const PURPOSE = {
  legal: { at: last("(?:[\\w-]+-)?privacy-(?:policy|notice|statement)|privacy|(?:[\\w-]+-)?terms-(?:of|and)-[\\w-]+|terms(?:-conditions)?|cookies?(?:-(?:policy|notice|settings))?|disclaimer|disclosures?|accessibility(?:-(?:statement|policy))?|(?:refund|return)-policy|legal(?:-[\\w-]+)?|do-not-sell[\\w-]*"), schema: ["WebPage"], range: [150, 4000] },
  contact: { at: last("contact(?:-us)?|get-in-touch|book(?:-(?:now|online|an?-[\\w-]+))?|booking|schedule(?:-[\\w-]+)?|apply(?:-(?:now|online))?|(?:(?:get|request)-a-|free-)?quote|request(?:-[\\w-]+)?|demo|(?:free-)?consultation"), schema: ["ContactPage"], range: [60, 700] },
  about: { at: last("about(?:-[\\w-]+)?|our-story|who-we-are|(?:(?:our|the|meet-the|meet-our)-)?team|meet-[\\w-]+"), schema: ["AboutPage"], range: [250, 1500], talk: "founded founder owner owned family team since started years story company licensed", kinds: ["person", "law"] },
  pricing: { at: last("(?:[\\w-]+-)?(?:prices?|pricing|fees|rates|costs?)(?:-(?:list|guide|plans|page))?|plans|packages|plans-and-[\\w-]+"), talk: "price pricing cost fee pay paid charge month deposit refund free", kinds: ["price"] },
  guarantee: { at: last("(?:[\\w-]+-)?(?:guarantees?|warrant(?:y|ies))"), talk: "guarantee warranty replace replacement refund credit cover free charge return fix month year", kinds: ["proof"] },
  process: { at: last("how-it-works|how-we-work|(?:(?:our|the)-)?process"), talk: "step first then next after before day hour book call confirm schedule start", kinds: ["process"] },
  proof: { at: seg("reviews?|testimonials?|case-stud(?:y|ies)|results|portfolio|gallery|our-work|projects"), talk: "review rated customer result award case", kinds: ["proof"] },
  questions: { at: last("(?:[\\w-]+-)?faqs?|questions(?:-[\\w-]+)?|frequently-asked-questions"), schema: ["FAQPage"], kinds: [] },
  guide: { at: seg("blog|news|articles?|guides?|resources?|learn|tips"), schema: ["Article"] },
};
const ALWAYS = new Set(["home", "about", "contact", "pricing", "questions", "legal"]); // the business's own page of this kind stays also when no fact is given to it
const NO_FACTS = new Set(["contact", "legal"]);
const NOT_A_PAGE = /\.(?:pdf|xml|txt|jpe?g|png|webp|zip)$|\/(?:page|tag|category|author|search|cart|checkout|login|404|thank-you|thanks)(?:\/|$)/i;
// how a page of the business's own is searched for and named in a link, when no search took it: by what it is for, else by the words of its address
const CALLED = { about: (b) => ["about " + b, "about us"], pricing: (b) => [b + " pricing", "pricing"], guarantee: (b) => [b + " guarantee", "our guarantee"], process: (b) => ["how " + b + " works", "how it works"], questions: (b) => [b + " questions", "questions and answers"], contact: (b) => ["contact " + b, "contact us"] };
const lastWords = (p) => p.split("/").filter(Boolean).at(-1)?.replace(/-\d{1,2}$/, "").replace(/-/g, " ") || ""; // "chimney-caps-1" is chimney caps
// what a page of the business is called: its heading, unless that is a greeting or only the business's name; then its title, then the words of its address
const NAMELESS = /^(?:welcome|home|home ?page|untitled|new page|main|page|hello)\b.{0,12}$/i;
const onlyName = (t) => t.replace(/\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, "").replace(/\b(?:llc|inc|ltd|corp|co)\b\.?/gi, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); // "Rock Chimney LLC 555-010-0100" is only the name
const tells = (t, brand) => !!t && !NAMELESS.test(t) && !!onlyName(t) && onlyName(t) !== onlyName(brand);
const nameOf = (o, brand) => { const is = (t) => tells(t, brand), h = bare(o.h1 || "", brand), t = bare(o.title || "", brand); return is(h) ? h : is(t) ? t : lastWords(o.path) || o.h1 || o.title; };
const ASKS = [["pricing", /\b(?:costs?|prices?|pricing|rates|fees|how much|pay[- ]per)\b/i], ["guarantee", /\b(?:guarantees?|warranty)\b/i], ["proof", /\breviews?\b/i], ["process", /\bhow (?:does|do|it)\b.*\bworks?\b/i]];
const ASKED = new Set(tokens("cost costs price prices pricing rate rates fee fees pay how much does do it work works working per average guarantee guarantees warranty review reviews"));
const LEGAL_WORDS = /\b(?:policy|personal (?:information|data)|consent|terms|liability|browser|govern(?:ed|ing|s)?|opt[- ]out|tracking)\b/i; // a bakery's /cookies/ is no legal page
const askOf = (phrase) => ASKS.find(([, re]) => re.test(phrase))?.[0] || null;
export const purposeOf = (p) => (p === "/" ? "home" : Object.keys(PURPOSE).find((k) => PURPOSE[k].at.test(p.toLowerCase())) || "service");

// ---- the business's own pages ----
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const ENT = { nbsp: " ", amp: "&", quot: '"', ldquo: '"', rdquo: '"', rsquo: "'", lsquo: "'", mdash: "\u2014", ndash: "\u2013", hellip: "...", lt: "<", gt: ">", trade: "", reg: "", copy: "" };
const plain = (h) => h.replace(/(\w)(?:<\/(?:span|b|strong|em|i|a)>)+\s*(?:<(?:span|b|strong|em|i|a)\b[^>]*>)+(?=(?!(?:st|nd|rd|th)\b)\w)/gi, "$1 ").replace(/(\d)(?:<[^>]+>)+(?=(?!(?:st|nd|rd|th)\b)[a-z])/gi, "$1 ").replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (_, n) => ENT[n.toLowerCase()] ?? " ")
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const BLOCK = /<\/?(?:p|li|ul|ol|div|section|article|header|table|tr|td|th|dt|dd|dl|blockquote|figure|figcaption|summary|details|br|hr|button|label)\b[^>]*>/gi;
const ENDS = /(?<!\b(?:St|Mt|Ft|Dr|Mr|Mrs|Ms|Jr|Sr|Inc|Co|No|vs|U\.S|[ap]\.m)\.)(?<=[.!?])\s+(?=[A-Z0-9"$])/;
// the page's own words: [{ text, head }], a heading or one sentence each; the menu, the foot, forms and quoted people are not the page speaking
export function sentencesOf(html) {
  const main = (html.match(/<main\b[\s\S]*<\/main>/i) || [html.replace(/<header\b[\s\S]*?<\/header>/gi, "\n")])[0];
  return main.replace(/<(script|style|svg|template|noscript|nav|footer|form|iframe|blockquote)\b[\s\S]*?<\/\1>/gi, "\n").replace(/<(h[1-6]|summary)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, h, x) => "\n\u0001" + (h.toLowerCase() === "h1" ? "\u0002" : "") + plain(x) + "\n")
    .replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_, r) => { const c = [...r.matchAll(/<t([dh])\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)], t = c.map((m) => plain(m[2])).filter(Boolean); return "\n" + (!c.some((m) => m[1].toLowerCase() === "d") ? "" : t.length > 1 ? t[0] + ": " + t.slice(1).join(", ") : t[0] || "") + "\n"; }) // a row of a table is one line
    .replace(/<li\b[^>]*>((?:(?!<li\b)[\s\S])*?)<\/li>/gi, (m, x) => { const t = x.replace(BLOCK, "\n").split("\n").filter((l) => plain(l)); return t.length === 1 && !t[0].startsWith("\u0001") ? "\n\u0003" + t[0] + "\n" : m; }) // an item of a list is marked
    .replace(BLOCK, "\n").split("\n")
    .flatMap((l, b) => { const head = l.startsWith("\u0001"), top = l.startsWith("\u0001\u0002"), li = l.startsWith("\u0003"), t = plain(l.replace(/[\u0001-\u0003]/g, "")); return head ? [{ text: t, head, top, b }] : t.split(ENDS).map((text) => ({ text: text.trim(), head, b, ...(li ? { li } : {}) })); }).filter((s) => s.text);
}
// the opening hours a page holds for search engines: "Monday to Saturday 8 AM to 8 PM and Sunday 9 AM to 6 PM", days with the same hours together; null when it holds none
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const clock = (t) => { const m = /^(\d{1,2}):(\d\d)/.exec(String(t || "")); return m ? ((+m[1] % 12) || 12) + (m[2] === "00" ? "" : ":" + m[2]) + (+m[1] % 24 < 12 ? " AM" : " PM") : null; };
export function hoursOf(html) {
  const by = new Map();
  for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script/gi)) { let j; try { j = JSON.parse(m[1]); } catch { continue; }
    (function walk(v) {
      if (Array.isArray(v)) return v.forEach(walk); if (!v || typeof v !== "object") return;
      for (const s of [].concat(v.openingHoursSpecification || [])) for (const d of [].concat(s?.dayOfWeek || [])) { const day = DAYS.find((x) => String(d).endsWith(x)), a = clock(s.opens), z = clock(s.closes); if (day && a && z && !by.has(day)) by.set(day, /^0?0:00/.test(s.opens) && /^(?:23:59|24:00)/.test(s.closes) ? "24 hours" : a === z ? null : a + " to " + z); }
      Object.values(v).forEach(walk);
    })(j); }
  const runs = []; for (const d of DAYS) { const h = by.get(d), r = runs.at(-1); if (!h) { runs.push(null); continue; } if (r?.h === h) r.to = d; else runs.push({ from: d, to: d, h }); }
  const say = runs.filter(Boolean).map((r) => (r.from === r.to ? r.from : r.from + (DAYS.indexOf(r.to) - DAYS.indexOf(r.from) > 1 ? " to " : " and ") + r.to) + " " + r.h); return say.length ? say.slice(0, -1).join(", ") + (say.length > 1 ? " and " : "") + say.at(-1) : null;
}
// the pictures of the business's own folder: on its own host, or in its account's folder at the maker of its site. Stock, icons, logos and drawings are none; one whose name is only a number is asked about first (HEAD, 2026-12-23 8:15 AM)
const FOLDER = /\/isteam\/ip\/|wixstatic\.com\/media\/|squarespace-cdn\.com\/content\/|\/wp-content\/uploads\/|cdn\.shopify\.com\/s\/files\//i, NO_PICTURE = /\/(?:stock|getty|icons?)\/|shutterstock|istock|gettyimages|unsplash|pexels|pixabay|adobestock|depositphotos|placeholder|sprite|logo|favicon|badge|avatar/i;
export function picturesOf(html, url) {
  const out = new Map(), own = new URL(url).hostname.replace(/^www\./, "");
  for (const m of html.matchAll(/<img\b[^>]*>|(?:https?:)?\/\/[^\s"'()<>,]+?\.(?:jpe?g|png|webp|avif)\b/gi)) {
    const tag = m[0].startsWith("<"), at = tag ? (m[0].match(/(?:https?:)?\/\/[^\s"'()<>,]+?\.(?:jpe?g|png|webp|avif)\b/i) || [])[0] || (m[0].match(/\ssrc=["']([^"']+\.(?:jpe?g|png|webp|avif))["'?]/i) || [])[1] : m[0]; if (!at) continue;
    let u; try { u = new URL(at, url); if (/^https:/i.test(url)) u.protocol = "https:"; } catch { continue; }
    if ((u.hostname.replace(/^www\./, "") !== own && !FOLDER.test(u.href)) || NO_PICTURE.test(u.href)) continue;
    const alt = tag ? plain((m[0].match(/\balt=["']([^"']*)/i) || [])[1] || "") : "", had = out.get(u.href); if (!had) out.set(u.href, { url: u.href, alt, sure: !/^\d+(?:[-_]\w{1,8})?\.\w+$/.test(u.pathname.split("/").pop()) }); else had.alt ||= alt;
  }
  return [...out.values()];
}
export function livePages(pewp) {
  const snapshots = path.join(pewp, "..", "snapshots"), out = new Map(), skipped = [];
  for (const x of existingPages({ loc: { snapshots } })) {
    const at = normPath(x.path); if (out.has(at)) continue;
    if (NOT_A_PAGE.test(x.path) || !(x.title || x.h1)) { skipped.push({ path: at, why: NOT_A_PAGE.test(x.path) ? "a file, an archive or a tool page of the old site" : "a page with no title and no heading, nothing of it could be read" }); continue; }
    const dir = path.join(snapshots, x.snapshot, "pages", x.slug), head = read(path.join(dir, "head.html")), sentences = sentencesOf(read(path.join(dir, "body.html")));
    const by = purposeOf(at), is = by === "legal" && sentences.length && !sentences.some((s) => LEGAL_WORDS.test(s.text)) ? "service" : by;
    const body = read(path.join(dir, "body.html")), links = (scheme) => [...new Set([...body.matchAll(new RegExp("href=[\"']" + scheme + ":([^\"'?]+)", "gi"))].map((m) => decodeURIComponent(m[1]).trim()).filter(Boolean))];
    const description = plain((head.match(/<meta\b[^>]*name=["']description["'][^>]*>/i) || [""])[0].match(/content=(["'])([\s\S]*?)\1/i)?.[2] || "");
    out.set(at, { path: at, snapshot: path.join(snapshots, x.snapshot), url: x.url, date: x.snapshot.slice(0, 10), title: plain(x.title), h1: plain(x.h1), description, purpose: is, sentences, pictures: picturesOf(body, x.url), contacts: { tel: links("tel"), mail: links("mailto"), days: [hoursOf(head + body)].filter(Boolean), texts: sentences.map((s) => s.text).filter((t) => /\bcall\s*(?:\/|or|and|&)\s*text\b|\btext us\b/i.test(t) && t.split(" ").length <= 25 && !/\[/.test(t)), hours: sentences.map((s, i) => s.text.match(/^(?:opening |business )?hours\s*:\s*(.{5,80})$/i)?.[1] || (/^(?:opening |business )?hours$/i.test(sentences[i - 1]?.text || "") && /\d\s*(?:am|pm|:\d\d)/i.test(s.text) ? s.text : null)).filter(Boolean) },
      headings: sentences.filter((s) => s.head).map((s) => s.text), questions: is === "legal" ? [] : [...new Set(sentences.filter((s) => s.text.endsWith("?") && s.text.split(" ").length >= 3 && (s.head || is === "questions")).map((s) => s.text))] });
  }
  return Object.assign([...out.values()], { skipped });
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
// "If damaged, it can lead to leaks.": its "it" is the thing the sentence before names (seen 2026-12-23: said of the flashing, printed of the cap)
// ("When rain falls on the crown, it runs into the house" holds its own subject and stands alone)
const LEANS = /^(?:if|when|once|as|because|without|before|after|until|unless|although|though|while)\s+(?:(?:it|they|this|these|that|those)\b[^,.]{0,60}|[^\s,.]+|(?:not|left|too|in|on|from|by|of|\w+ly|\w+ed|\w+en|\w+ing)\b[^,.]{0,40}),\s*(?:it|they|this|these|that|those)\b|^not only (?:does|do|is|are|can|will|has|have) (?:it|they|this|these|that|those)\b/i, hangs = (t) => HANGS.test(t) || LEANS.test(t);
const TELLS = /\b(?:can|could|may|might|causes?|leads?|means|prevents?|results?|helps?|keeps?|protects?|stops?)\b/i; // a leaning line that tells what the thing before it does or causes
// What a page states, in its own order: { text, say (its words on the page), form }. A sentence stands alone; an answer keeps its question, a list its heading, and a short line under a label
// ("Held appointments") that label: alone they say nothing. Buttons, slogans and lines that lean on the one before are no statements.
const count = (t) => t.split(" ").length;
const isItem = (s) => !!s && !s.head && says0(s.text) && !/[.!?:]$/.test(s.text) && !/\d/.test(s.text) && s.text.length > 3 && count(s.text) <= 8 && !CALL.test(s.text);
const isLabel = (h) => !!h && !h.top && count(h.text) <= 5 && !/[.!?]$/.test(h.text);
export function statementsOf({ sentences: S }) {
  const out = []; let head = null, sub = null; // sub: a short line that names the next one ("Entry offer", then "5 for $750")
  const isNumber = (s) => !!s && !s.head && says0(s.text) && /\d/.test(s.text) && !/[.!?:]$/.test(s.text) && !/^\d{1,4}[.)]?$/.test(s.text) && count(s.text) <= 8 && !CALL.test(s.text);
  const put = (say, least = 3) => {
    const names0 = [isLabel(head) ? head.text : null, sub].filter(Boolean).filter((x) => !tokens(x).every((w) => tokens(say).includes(w))), use = names0.length > 0 && (sub || count(say) < 8) && !/^no\b/i.test(say);
    if (use || count(say) >= least) out.push({ text: use ? names0.join(", ") + ": " + say : say, say, form: "sentence", label: !use ? 0 : sub ? 2 : 1 });
    sub = null;
  };
  for (let i = 0; i < S.length; i++) {
    const s = S[i], asks = s.text.endsWith("?") && count(s.text) >= 3;
    if (s.head || asks) {
      if (s.head) head = s;
      sub = null; if (!asks) continue;
      const says = [], here = !s.head && S[i + 1]?.b === s.b; // asked in the middle of a paragraph: only what follows it there
      while (S[i + 1] && !S[i + 1].head && !S[i + 1].text.endsWith("?") && says0(S[i + 1].text) && /[.!]$|\d/.test(S[i + 1].text) && count(says.join(" ")) < 45 && (s.head || (here ? S[i + 1].b === s.b && says.length < 2 : !says.length || S[i + 1].b === S[i].b))) says.push(S[++i].text);
      if (count(says.join(" ")) >= 3) out.push({ text: s.text + " " + says.join(" "), say: says.join(" "), form: "answer", asks: tokens(s.text) });
      continue;
    }
    if (!says0(s.text) || (head && /^(?:opening |business )?hours$/i.test(head.text) && /\d/.test(s.text))) continue;
    if (isItem(s)) {
      const items = [s.text]; while (isItem(S[i + 1])) items.push(S[++i].text);
      sub = items.length < 3 && count(items.at(-1)) <= 3 && S[i + 1] && !S[i + 1].head ? items.at(-1) : null;
      if (items.length >= 3 && head && !head.text.endsWith("?")) out.push({ text: head.text.replace(/[.!:]$/, "") + ": " + items.slice(0, 12).join("; ") + ".", say: items.join(" "), form: "list" });
      continue;
    }
    if (isNumber(s)) { // prices and terms that stand one under the other belong together: "$750/month", "Total annual commitment: $9,000", "60 booked appointments at $150 each."
      const run = [s.text]; while (isNumber(S[i + 1])) run.push(S[++i].text);
      if (S[i + 1] && !S[i + 1].head && /\d.*[.]$/.test(S[i + 1].text) && count(S[i + 1].text) <= 8 && run.length > 1) run.push(S[++i].text);
      put(run.join("; "), run.length > 1 ? 1 : 3); continue;
    }
    const say = s.text.replace(/^(?:yes|no)[.,]\s+(?=[A-Z0-9$])/, "").replace(/^(?:then|and|but|so|also),?\s+(\w)/i, (_, c) => c.toUpperCase()), n = count(say), num = /\d/.test(say);
    const prev = out.at(-1); // "We also serve Huntsville. These cities include Madison, Decatur ...": names and numbers that lean on the sentence before them stay with it
    if (hangs(say) && s.b !== undefined && prev?.b === s.b && prev.i === i - 1 && (/\d/.test(say) || proper(say) || TELLS.test(say)) && /[.!]$/.test(say) && count(prev.text) + n <= 60) { prev.text += " " + say; prev.say += " " + say; prev.i = i; continue; }
    if (n < 3 || n > 45 || /[?:]$|^"/.test(say) || hangs(say) || (/^(?:I|My)\b/.test(say) && !/\b(?:founder|owner|founded|started|own)\b/i.test(say)) || /^(?:call|text|e-?mail|phone)\b/i.test(say) || (CALL.test(say) && n < 8 && !num) || (!/[.!]$/.test(say) && !num) || (n < 5 && !num && !/^(?:no|never|all|every|only|free)\b/i.test(say))) { sub = null; continue; } // "I had my chimney rebuilt" is a customer speaking
    put(say); if (out.at(-1)?.say === say) Object.assign(out.at(-1), { b: s.b, i });
  }
  return out;
}
// the site's own furniture and a page maker's sample text say nothing about the business; its phone, address and hours stand in the record, not among the facts
const FURNITURE = /\bcookies?\b|\ball rights reserved\b|\bcopyright\b|\u00a9|\bpowered by\b|\bprivacy policy\b|\bterms (?:of|and)\b|\benjoy (?:our|this|the) (?:web ?)?site\b|\bdrop us a line\b|\bmuch to see here\b|\blook around\b|\bsign up to (?:hear|receive|get)\b|\bsubscribe\b|\bjavascript\b|\bfeel free to\b|\[[a-z][\w .-]*\]/i; // "[yourwebsite.com]": a sample text nobody filled in
const CONTACT = /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b|[\w.+-]+@[\w-]+\.\w|^\d+ [A-Z][\w. ]*\b(?:road|rd|street|st|avenue|ave|suite|ste|drive|dr|boulevard|blvd|lane|ln|highway|hwy|way|court|ct)\b|^(?:opening |business )?hours\b/i;
const says0 = (t) => !FURNITURE.test(t) && !CONTACT.test(t);
const digits = (s) => (s.match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[,.]+$/, "")).sort().join("|");
const proper = (t) => (t.match(/(?<=[\p{Ll}\d,;:)] )\p{Lu}\p{L}+/gu) || []).sort().join("|"), money = (t) => (t.match(/\$\s?\d[\d,.]*/g) || []).map((x) => x.replace(/\s|[,.]+$/g, "")).sort().join("|");
// the same fact: the same numbers and names (a town is a name: "all over Springfield" is not "all over Decatur") and nearly the same words; for a price the same subject is enough ("$150 booked", "$150 per booked appointment")
const alike = (a, b) => {
  if ((a.form === "answer") !== (b.form === "answer") || digits(a.say) !== digits(b.say) || proper(a.say) !== proper(b.say)) return false;
  const A = [...a.words], n = A.filter((w) => b.words.has(w)).length; if (n / (a.words.size + b.words.size - n || 1) >= 0.75) return true;
  if (!money(a.say) || a.form === "answer") return false;
  const x = A.filter((w) => !/\d/.test(w)), y = [...b.words].filter((w) => !/\d/.test(w)), m = x.filter((w) => y.includes(w)).length;
  return m / (x.length + y.length - m || 1) >= 0.5 || (m >= 2 && m / Math.min(x.length, y.length) >= 0.66);
};
// one row per distinct fact: { text, kind, weak (it does not name the business, its service or a number: true of its own page only), form, words, at (the pages it stands on), town, page (a fact of the record or the run belongs to its page), source }
export function factsOf(live, { brand, towns = [], services = [], records = {} }) {
  const out = [], flat = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}$]+/gu, " ").trim();
  // a document the client gave is newer than its page: a fact of it takes the place of the lines it names (records[page].facts[].replaces), on every page that says them
  const papers = Object.entries(records).map(([at, r]) => ({ at, list: (r?.facts || []).filter((f) => f.source && f.date) })), gone = new Map(papers.flatMap((g) => g.list.flatMap((f) => f.replaces || [])).map((t) => [flat(t), new Set()]));
  for (const p of live) if (p.purpose !== "legal") for (const { text, say, form, label = 0, asks = null } of statementsOf(p).slice(0, 80)) {
    const kind = kindOfFact(say, { brand, towns, services });
    const f = { text, say, label, asks, kind: kind || "service", weak: !kind, form, words: new Set(tokens(form === "answer" ? text : say)), at: new Set([p.path]), town: towns.find((t) => names(say, t)) || null, page: null, source: { what: "the client's own page", url: p.url, date: p.date } };
    const known = out.find((x) => alike(x, f)); for (const t of [text, say]) gone.get(flat(t))?.add(known || f); // the same line in other words on another page goes with it
    if (!known) { out.push(f); continue; }
    known.at.add(p.path); if (known.say !== say) continue;
    if (label === 2 && known.label !== 2) Object.assign(known, { text, label }); // "Booked appointments, Attendance: ...": the wording that says what it is about stays
    else if (known.label === 1 && !label && !tokens(known.text.slice(0, -say.length)).some((w) => known.words.has(w))) Object.assign(known, { text: say, label: 0 }); // a line another page says without that label was not about it
  }
  for (const g of papers) g.facts = g.list.flatMap((f) => {
    const text = [f.label || f.name, f.text || f.value].filter((x) => x !== undefined && x !== null && x !== "").join(": ");
    const stood = (f.replaces || []).map((t) => [t, [...gone.get(flat(t))]]);
    return text ? [{ text, kind: f.kind || "number", say: text, weak: false, form: "record", given: true, lost: stood.filter(([, s]) => !s.length).map(([t]) => t), old: stood.flatMap(([, s]) => s), words: new Set(tokens(text)), at: new Set(stood.flatMap(([, s]) => s.flatMap((x) => [...x.at]))), town: null, page: g.at, source: { what: String(f.source), ...(f.url ? { url: f.url } : { file: f.file || "plan/programmatic-data.json" }), date: String(f.date).slice(0, 10) } }] : [];
  });
  // what was given for one page stays together, in its order, where the first line it replaces stood; with no such line it comes first
  const old = new Set(papers.flatMap((g) => g.facts.flatMap((f) => f.old))); for (const g of papers) g.i = Math.min(...g.facts.flatMap((f) => f.old).map((x) => out.indexOf(x)));
  return [...papers.filter((g) => g.i === Infinity).flatMap((g) => g.facts), ...out.flatMap((f, i) => [...papers.filter((g) => g.i === i).flatMap((g) => g.facts), ...(old.has(f) ? [] : [f])])];
}
// ... and what it promises about the visitor's data ("We do not sell, rent, or trade your personal information", the right to have it deleted): a promise he made may not disappear with the old page. A line that opens a list keeps its list.
// A legal page of the business keeps, word for word, what it says about text messages: the phone companies ask for these lines and no legal text of ours knows them (seen 2026-12-23: the page "SMS Terms Of Service" was built without one word on texts)
const TEXTS = /\bSMS\b|\btext messag|\bopt(?:ing|ed)?[ -]?(?:in|out)\b|\bmessage (?:frequency|and data)\b/i;
const PROMISES = /\bwe (?:do not|don't|never|will not|won't) (?:\w+ )?(?:sell|rent|trade|share)\b|\b(?:access|correct|delete|remove)\b[^.]{0,40}\b(?:your|personal) (?:personal )?(?:information|data)\b/i;
export function termsOf(l) {
  const blocks = []; for (const s of l.sentences) { const b = blocks.at(-1); if (!s.head && b && !b.head && b.b === s.b) b.lines.push(s.text); else blocks.push({ b: s.b, head: s.head, li: s.li, lines: [s.text] }); }
  for (let i = 0; i < blocks.length; i++) { const x = blocks[i]; if (x.head || !x.lines.at(-1).endsWith(":")) continue; x.items = []; while (blocks[i + 1]?.li && x.items.length < 12) { blocks[++i].listed = true; x.items.push(blocks[i].lines.join(" ")); } }
  const kept = blocks.filter((x) => !x.head && !x.listed).map((x) => ({ lines: x.lines.filter((t) => (count(t) >= 5 || (count(t) >= 3 && /[.!:]$/.test(t))) && !/\[[^\]]*\]/.test(t)), items: x.items || [] })).filter((x) => [...x.lines, ...x.items].some((t) => TEXTS.test(t) || PROMISES.test(t)));
  return kept.map((x) => (x.items.length ? x : { ...x, lines: x.lines.filter((t) => !t.endsWith(":")) })).map((x) => (x.items.length ? x.lines.join(" ") + " " + x.items.map((t) => t.replace(/[\s.,;:]+$/, "")).join("; ") + "." : x.lines.join(" ").replace(/[\s,;:]+$/, "."))).filter((t) => count(t) >= 5).map((text) => ({ text, say: text, kind: "law", weak: false, form: "terms", words: new Set(tokens(text)), at: new Set([l.path]), town: null, page: l.path, source: { what: "the client's own page", url: l.url, date: l.date } }));
}
// What the signed record says stands first on the home page, in the record's own words: what the business does, for whom, where (HEAD, 2026-12-23 4:18 AM: one refused home page and no plan is signed)
export function recordFacts(business, { places = [], audience = null, date = null } = {}) {
  const b = business.name, stop = (t) => { const x = String(t || "").replace(/\s+/g, " ").trim(); return x && !/[.!?]$/.test(x) ? x + "." : x; };
  const where = places.map((p) => [p.city, p.state].filter(Boolean).join(", ")), sells = (Array.isArray(business.services) ? business.services : []).map((s) => String(s?.name ?? s).trim()).filter(Boolean);
  const more = sells.some((s) => !names(String(business.offer || ""), s)); // the offer names them all already: once is enough
  return [["What " + b + " does: " + stop(business.offer), "service", business.offer], ["Services of " + b + ": " + sells.slice(0, 20).join("; ") + ".", "service", sells.length > 1 && more],
    ["Who " + b + " serves: " + stop(audience), "service", audience], ["Where " + b + " works: " + where.slice(0, 20).join("; ") + ".", "place", where.length]]
    .filter(([, , held]) => held).map(([text, kind]) => ({ text, kind, say: text, weak: false, form: "record", words: new Set(tokens(text)), at: new Set(["/"]), town: null, page: "/", source: RECORD(date) }));
}

// What every visitor needs and his pages say beside their sentences: the hours written for search engines, and that the number takes texts. Both stand on the home page.
export function reachFacts(live, business) {
  const first = (k) => { const l = [...live].sort((a, b) => a.path.length - b.path.length).find((x) => x.contacts?.[k]?.length); return l && [l, l.contacts[k][0]]; };
  const H = !business.hours && first("days"), T = first("texts");
  return [H && [H[0], "Open " + H[1] + "."], T].filter(Boolean).map(([l, text]) => ({ text, kind: "service", say: text, weak: false, form: "record", words: new Set(tokens(text)), at: new Set(["/"]), town: null, page: "/", source: { what: "the client's own page", url: l.url, date: l.date } }));
}
const isLogo = (p, brand) => p.alt && tokens(p.alt.replace(/\b(?:llc|inc|ltd|co)\b/gi, "")).join() === tokens(brand.replace(/\b(?:llc|inc|ltd|co)\b/gi, "")).join();
// what a person asks the business once, for the whole site: an address its pages write in two ways, a picture that may not be its own
export function siteQuestions(live, business) {
  const ways = new Map(), canon = (business.locations || []).some((l) => l?.address) ? canonicalNap(business) : null;
  for (const l of canon ? live : []) for (const a of ownAddresses(l.sentences.map((s) => s.text).join(" | "), canon)) if (!ways.has(a.norm)) ways.set(a.norm, [a.said, l.path]);
  const said = [...ways.values()], shots = [...new Map(live.flatMap((l) => (l.pictures || []).filter((p) => !p.sure).map((p) => [p.url, p]))).values()];
  return [said.length > 1 && "Which way is your address written: " + said.map(([x, at]) => '"' + x + '" (on ' + at + ")").join(" or ") + "?", ...shots.slice(0, 5).map((p) => "Is this picture your own, and may we use it: " + p.url + " ?")].filter(Boolean);
}

// Each fact goes to the page it fits best: shared words count, those of the page's main search three times, a word many pages use counts less. A word only this page is about (crown, liner)
// decides before the general ones (cost, free, first). What the business says stays on ONE of the pages that say it, or goes to a NEW page on that very subject; the home page keeps what the record
// says and what it alone says.
const namesOf = (business) => (Array.isArray(business.services) ? business.services : []).map((s) => String(s?.name ?? s).trim()).filter(Boolean);
// The one service a search pays for: the search names it, or the worth check does ("Sweeping is chimney cleaning"); two named is none. judged: phrase -> its row of research/phrase-worth.json
const asKey = (q) => String(q || "").toLowerCase().replace(/\s+/g, " ").trim();
export function paysFor(business, judged) {
  const trade = new Set(tokens(String(tradeOf(business) || ""))), sold = namesOf(business).map((s) => [s, tokens(s).filter((w) => !trade.has(w))]).filter(([, w]) => w.length), one = (t) => { const W = new Set(tokens(t)), hit = sold.filter(([, w]) => w.every((x) => W.has(x))); return hit.length === 1 ? hit[0][0] : null; };
  return (q) => { const r = judged.get(asKey(q)); return r?.sells?.value === "yes" ? one(q) || one(r.sells.reason) : null; };
}
// Which page a search belongs to (HEAD, 2026-12-23 8:35 AM): every service the business sells has a page of its own; the home page is for the trade, by the words people type most for it with the town, never for the
// business's own name. A part of one service's name ("chimney cap") is that service's. A search for the whole trade wins unless hardly anybody types it (under a fifth of the strongest): "chimney sweep", typed 13,026
// times, beats "chimney service", 329. Only for a trade with no file of its own, the others have their own rules. typed: research/bing.json national.
// -> { top: { words, times, top } | null, of: (search) -> the service | "" for the home page | null for any other, rank: (search) -> how well it says what the home page is for }
export function homesOf(business, { places = [], typed = [], judged = new Map() } = {}) {
  if ((business.industry || GENERAL) !== GENERAL) return { top: null, of: () => null, rank: () => 0 };
  const towns = places.map((p) => p.city), about = subjectOf(towns), trade = about(String(tradeOf(business) || "")), sold = namesOf(business), own = sold.map((s) => about(s).filter((w) => !trade.includes(w))), pays = paysFor(business, judged), times = typedTimes(typed, towns);
  const all = [...new Set((typed || []).map((t) => times(t.query)).filter(Boolean))].map((x) => ({ ...x, words: about(x.top.query) })).filter((x) => { const w = x.words.filter((y) => !trade.includes(y)); return !askOf(x.top.query) && !names(x.top.query, business.name) && !(w.length && own.some((o) => w.every((y) => o.includes(y)))); }).sort((a, b) => b.times - a.times);
  const whole = all.find((x) => !pays(x.top.query)), top = (whole && whole.times * 5 >= all[0].times ? whole : all[0]) || null, record = new Set([...trade, ...tokens([business.audience, business.offer, ...sold, ...towns, ...places.map((p) => p.state)].filter(Boolean).join(" "))]);
  const holds = (q) => { const w = about(q); return !!top && top.words.every((x) => w.includes(x)) && w.every((x) => top.words.includes(x) || record.has(x)); };
  const of = (q) => (askOf(q) || names(q, business.name) ? null : sold.find((s) => sameWords(about(s), about(q))) ?? (sameWords(about(q), trade) || holds(q) ? "" : null));
  return { general: true, top, of, rank: (q) => (names(q, business.name) ? -100 : 0) + (holds(q) ? 50 : 0) + (towns[0] && names(q, towns[0]) ? 20 : 0) + about(q).filter((w) => record.has(w)).length };
}
const TALK = new Set(Object.values(PURPOSE).flatMap((p) => tokens(p.talk || "")));
function give(facts, list) {
  const df = new Map(), mains = new Map(); for (const p of list) { p.facts = []; for (const w of p.words) df.set(w, (df.get(w) || 0) + 1); for (const w of p.main) if (!TALK.has(w)) mains.set(w, (mains.get(w) || 0) + 1); }
  const holds = new Set(list.filter((p) => !NO_FACTS.has(p.purpose)).map((p) => p.path));
  for (const p of list) p.full = p.isNew && p.need > 0 && facts.filter((f) => f.page === p.path).length >= p.need; // a new page that was given its own facts leaves those of the other pages where they are
  const fit = (f, p) => {
    if (f.page) return f.page === p.path ? 99 : 0;
    const said = f.at.has(p.path), homes = [...f.at].filter((x) => holds.has(x)).length;
    if (p.purpose === "legal" || (p.purpose === "contact" && !(said && f.at.size === 1)) || (p.path === "/" && homes > 1)) return 0; // a contact page keeps what it alone says and needs no more
    const answers = p.isNew && !p.full && f.asks?.length > 0 && f.asks.every((w) => p.main.has(w)); // "What is a held appointment?" may go to the new page on held and booked appointments
    if (!said && !answers && (f.weak || f.form !== "sentence" || (homes > 0 && (!p.isNew || p.full)))) return 0;
    if (f.town && p.town && f.town !== p.town) return 0;
    let s = [...f.words].some((w) => p.main.has(w) && mains.get(w) === 1) ? 2.5 : 0;
    for (const w of f.words) if (p.words.has(w)) s += (p.main.has(w) && mains.has(w) ? 3 : 1) / Math.sqrt(df.get(w));
    if (PURPOSE[p.purpose]?.kinds?.includes(f.kind)) s += 1.5;
    if (f.form === "answer" && p.purpose === "questions") s += 4;
    if (p.pg.sells) s += 0.5;
    if (answers && !said) s += 3;
    if (f.town && f.town === p.town) s += 3;
    if (f.at.has(p.path)) s += f.at.size === 1 ? 1 : 0.5;
    return p.path === "/" ? s - 0.5 : s;
  };
  const order = (a, b) => b.s - a.s || a.p.path.localeCompare(b.p.path);
  const fits = facts.map((f) => ({ f, by: list.map((p) => ({ p, s: fit(f, p) })).filter((x) => x.s > 0).sort(order) }));
  for (const x of fits) { x.now = x.by[0]?.p || null; x.now?.facts.push(x.f); }
  // a page of the business that is left with none, then a new page below its need, takes what fits it best from a page that can spare it; a new page only what tells of its own subject
  const telling = (f, p) => [...f.words].some((w) => p.main.has(w) && !TALK.has(w) && mains.get(w) <= Math.max(1, Math.floor(list.length / 4)));
  for (const p of [...list.filter((x) => !x.isNew && !x.facts.length && !NO_FACTS.has(x.purpose)), ...list.filter((x) => x.isNew)]) while (p.facts.length < Math.max(p.need, 1)) {
    const spare = fits.filter((x) => x.now && x.now !== p && x.now.facts.length > Math.max(x.now.need, 1) && (!p.isNew || telling(x.f, p))).map((x) => ({ x, p: x.now, s: x.by.find((y) => y.p === p)?.s || 0 })).filter((y) => y.s > 0).sort(order)[0];
    if (!spare) break;
    const { x } = spare; x.now.facts.splice(x.now.facts.indexOf(x.f), 1); x.now = p; p.facts.push(x.f);
  }
}
const viewOf = (pg, town) => {
  const c = pg.cluster, o = pg.own || pg.live, said = [...(c ? [c.primaryQuery, ...(c.queries || []), ...(c.secondaryQueries || [])] : []), ...(o ? [o.h1, o.title, ...o.headings] : []), pg.head || ""];
  const purpose = pg.path === "/" ? "home" : o ? o.purpose : (c && askOf(c.primaryQuery)) || purposeOf(pg.path);
  const main = new Set(tokens(c ? c.primaryQuery : o ? o.name + " " + pg.path.replace(/[/-]+/g, " ") : pg.head || ""));
  const need = pg.kind === "hub" || purpose === "home" || NO_FACTS.has(purpose) ? 0 : pg.isNew ? (purpose === "about" ? NEW_ABOUT_FACTS : pg.sells ? NEW_SERVICE_FACTS : NEW_PAGE_FACTS) : OWN_PAGE_FACTS;
  return { pg, path: pg.path, purpose, isNew: !!pg.isNew, need, town, main, words: new Set([...main, ...said.flatMap(tokens), ...tokens(PURPOSE[purpose]?.talk || "")]), facts: [] };
};

// What plan-site.mjs calls once it has chosen its pages. pages: its own page objects. floor: a page with too few facts of its own leaves (the signing rule); without it nothing leaves.
// -> { pages, leftOut: [{ id, phrase, kind, reason }], kept (own pages that stay) }; each page now holds facts, purpose and, for the business's own, own
export function settle({ business, pages, live, chosen, places = [], records = {}, audience = null, day = null, floor = false, rowIdOf = () => undefined, no = () => false, judged = new Map(), typed = [], missing = [], homes = homesOf(business, { places, typed, judged }) }) {
  const at = new Map(pages.map((p) => [p.path, p])), towns = places.map((p) => p.city), leftOut = [], skipped = live.skipped || [];
  const townOf = (pg) => { const where = pg.cluster?.location || (pg.own ? lastWords(pg.path) + " " + pg.own.name : ""); return where ? towns.find((t) => names(where, t)) || null : null; };
  live = live.map((l) => ({ ...l, name: nameOf(l, business.name) }));
  const home = at.get("/"), about = subjectOf(towns), same = sameWords;
  const join = (c, h, reason) => { h.secondaryQueries = [...new Set([...(h.secondaryQueries || []), c.primaryQuery, ...(c.secondaryQueries || [])])].filter((q) => q !== h.primaryQuery); for (const m of chosen?.merged || []) if (m.into === c.id) m.into = h.id; chosen?.merged?.push({ id: c.id, phrase: c.primaryQuery, into: h.id, reason }); }; // one search joins the page of another
  // What the home page is for (homesOf) and the business's own name are one page; the search that says it best leads, the others are its second searches
  const isName = (q) => q.toLowerCase().trim() === business.name.toLowerCase().trim(); // a business called as its search
  const whole = home ? pages.filter((p) => p !== home && p.isNew && p.cluster && (isName(p.cluster.primaryQuery) || (homes.of(p.cluster.primaryQuery) === "" && [null, towns[0]].includes(townOf(p))))) : [];
  for (const p of whole) { pages = pages.filter((x) => x !== p); at.delete(p.path); }
  const pool = [home?.cluster, ...whole.map((p) => p.cluster)].filter(Boolean).sort((a, b) => homes.rank(b.primaryQuery) - homes.rank(a.primaryQuery));
  if (pool.length) { home.cluster = pool[0]; for (const c of pool.slice(1)) join(c, pool[0], isName(c.primaryQuery) ? "the business's own name finds its home page" : "the trade itself in the main town is the home page's search"); }
  const sans = (t) => String(t || "").replace(new RegExp(business.name.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"), "gi"), " "), wordsOf = (l) => (l.all ||= new Set(tokens([l.name, l.title, l.description, ...l.sentences.map((s) => s.text)].join(" "))));
  const subject = new Set(tokens([String(tradeOf(business) || ""), business.name, audience, ...live.filter((l) => l.path === "/").flatMap((l) => [l.name, l.title, l.description])].join(" "))); // what the whole business is about
  // A search the business has a page for already is that page's search ("sweep cost" is /pricing/, "chimney repair springfield" is /chimney-repair/), never a new page beside it
  for (const pg of [...pages].filter((p) => p.isNew && p.cluster).sort((a, b) => (b.cluster.priority || 0) - (a.cluster.priority || 0))) {
    const c = pg.cluster, main = new Set(tokens(c.primaryQuery)), known = new Set([...towns.flatMap(tokens), ...tokens(business.offer), ...tokens(business.kind)]), asks = askOf(c.primaryQuery);
    const asked = [...main].filter((w) => !towns.flatMap(tokens).includes(w));
    const its = (l) => { if (asks) return l.purpose === asks && asked.every((w) => ANY.has(w) || ASKED.has(w) || subject.has(w) || wordsOf(l).has(w)); // "dental implants cost" is not the page of fees that never names an implant
      if (l.purpose !== "service") return false; const slug = tokens(lastWords(l.path)), head = new Set(tokens(sans(l.name) + " " + sans(l.title)));
      return (slug.length > 0 && slug.every((w) => main.has(w)) && [...main].filter((w) => !slug.includes(w) && !known.has(w)).length <= 1 && !(slug.length === 1 && main.size > 2 && known.has(slug[0]))) || (asked.length > 1 && asked.every((w) => head.has(w))); };
    const rank = (l) => { const slug = tokens(lastWords(l.path)); return (same(slug, about(c.primaryQuery)) ? 100 : 0) + (slug.every((w) => main.has(w)) ? slug.length : 0); }; // the address that says exactly this comes first
    const l = live.filter(its).sort((a, b) => rank(b) - rank(a))[0], host = l && at.get(l.path);
    if (!l || (host && ((asks ? host.townOf0 ?? townOf(host) : host.townOf0) !== townOf(pg) || !host.cluster))) continue;
    at.delete(pg.path);
    if (!host) { pg.path = l.path; pg.isNew = false; pg.townOf0 = townOf(pg); at.set(l.path, pg); continue; }
    pages = pages.filter((x) => x !== pg); const was = host.cluster, near = (x) => ["learning", "choosing", "now"].indexOf(judged.get(asKey(x.primaryQuery))?.near?.value);
    if (asks && (!askOf(was.primaryQuery) || near(c) > near(was))) { host.cluster = c; join(was, c, "the business's own page answers both"); } // the page of prices is led by a search for the price
    else join(c, was, "the business's own page answers both");
  }
  for (const l of live) { const pg = at.get(l.path); if (pg) { pg.isNew = false; pg.live = l; if (Object.hasOwn(PURPOSE, l.purpose)) pg.kind = "money"; } } // a price page is no town page, whatever its search
  // A page for a service of the SIGNED record in the main town, one per service, holds the record's own word for it; what the business should still tell us goes into its brief as questions for a person
  const sold = [...new Set([...(Array.isArray(business.services) ? business.services : []).map((s) => String(s?.name ?? s).trim()), ...servicesOf(business).map((s) => s.value).filter((s) => names(String(business.offer || ""), s))])].filter(Boolean), record = [];
  for (const pg of pages.filter((p) => p.cluster && p.path !== "/").sort((a, b) => (b.cluster.priority || 0) - (a.cluster.priority || 0))) {
    const town = townOf(pg), i = askOf(pg.cluster.primaryQuery) || (town && town !== towns[0]) ? -1 : sold.findIndex((s) => same(about(s), about(pg.cluster.primaryQuery))); if (i < 0) continue;
    const [s] = sold.splice(i, 1), text = business.name + " offers " + s + (town ? " in " + town : "") + "."; pg.sells = s;
    record.push({ text, kind: "service", say: text, weak: false, form: "record", words: new Set(tokens(text)), at: new Set([pg.path]), town: null, page: pg.path, source: RECORD(day) });
  }
  const own = live.filter((l) => !at.has(l.path)).map((l) => ({ cluster: null, path: l.path, kind: "money", isNew: false, own: l, rowId: rowIdOf(l.path) })).filter((pg) => !no(pg.rowId)); // a person's No holds here too
  const room = MAX_PAGES - pages.length, first = (l) => (ALWAYS.has(l.purpose) ? 2 : l.purpose === "service" ? 1 : 0); // a site of 300 pages: the business's main pages first, what is above the limit leaves at once
  const over = own.length <= room ? [] : [...own].sort((a, b) => first(b.own) - first(a.own) || b.own.sentences.length - a.own.sentences.length).slice(Math.max(room, 0)), kept0 = live.filter((l) => !over.some((x) => x.path === l.path));
  const facts = [...recordFacts(business, { places, audience, date: day }), ...reachFacts(live, business), ...record, ...factsOf(kept0, { brand: business.name, towns, services: servicesOf(business).map((s) => s.value), records })];
  let list = [...pages, ...own].map((pg) => viewOf(pg, townOf(pg)));
  const leave = (v, reason, to = null) => {
    list = list.filter((x) => x !== v); const c = v.pg.cluster;
    leftOut.push({ id: c ? c.id : (v.pg.own ? "own" : "page") + "-" + (slugify(v.path) || "home"), phrase: c ? c.primaryQuery : v.pg.own?.h1 || v.pg.own?.title || v.pg.head || v.path, kind: v.pg.own ? "own-page" : "no-facts", reason, ...(to ? { to } : {}), ...(v.pg.own ? { row: v.pg.rowId } : {}) });
    for (const m of (chosen?.merged || []).filter((m) => c && m.into === c.id)) { chosen.merged.splice(chosen.merged.indexOf(m), 1); leftOut.push({ id: m.id, phrase: m.phrase, kind: "no-facts", reason }); }
  };
  for (const x of skipped.slice(0, 40)) leftOut.push({ id: "own-" + (slugify(x.path) || "page"), phrase: x.path, kind: "own-page", reason: x.why + ": not built again, send its address to the page nearest to it" });
  if (skipped.length > 40) leftOut.push({ id: "own-more", phrase: skipped.length - 40 + " more addresses", kind: "own-page", reason: "files, archives and tool pages of the old site: not built again" });
  for (const pg of over) leave(list.find((v) => v.pg === pg), "above the " + MAX_PAGES + " pages of one plan: the business's main pages go first");
  // A page of the business that only names topics ("Flashing", "Stop Sparks") and says nothing about them is not built again: its address goes to the page that explains most of them (HEAD, 2026-12-23 10:06 AM)
  const bareList = (v) => !v.isNew && !!v.pg.own && !v.pg.cluster && v.facts.length > 0 && v.facts.every((f) => f.form === "list" && f.weak) && (v.pg.own.pictures || []).length < 3;
  const explains = (v) => { const topics = v.facts.flatMap((f) => f.text.slice(f.text.indexOf(": ") + 2).split("; ").map(tokens)).filter((t) => t.length); return list.filter((w) => w !== v && (w.pg.own || w.pg.live)).map((w) => ({ path: w.path, n: topics.filter((t) => t.every((x) => wordsOf(w.pg.own || w.pg.live).has(x))).length })).sort((a, b) => b.n - a.n)[0]; };
  // A page about a price holds a price; with none known the question goes to a person (seen 2026-12-23: a page "Chimney Cleaning Cost" with no price on it)
  const noPrice = (v) => v.isNew && v.purpose === "pricing" && !v.facts.some((f) => /[$\u00a3\u20ac]\s?\d|\bfree\b/i.test(f.text));
  // A search that a count of a whole country holds at 0 gets no new page while another one is counted; with a town in it that count says nothing (HEAD, 2026-12-23 8:35 AM)
  const times = typedTimes(typed, towns), counted = typed.length > 0 || pages.some((p) => p.cluster?.volume?.value > 0), nobody = (v) => counted && v.isNew && !!v.pg.cluster && !v.town && v.pg.cluster.volume?.value === 0 && !times(v.pg.cluster.primaryQuery);
  // A search to hire that has nothing of its own to say, or that nobody counted or showed, is a second search of the page that sells it: "chimney leaking when it rains" pays for chimney repair; one that pays for no single
  // service belongs to the home page. A service with too little for a page of its own stands on the business's page whose title names it. (A trade with a file of its own has its own rules.)
  const pays = paysFor(business, judged), rowOf = (v) => judged.get(asKey(v.pg.cluster?.primaryQuery)), hostOf = (v) => {
    const c = homes.general && v.isNew && v.pg.cluster; if (!c || ![null, towns[0]].includes(v.town)) return null;
    const r = rowOf(v), hire = !v.pg.sells && !askOf(c.primaryQuery) && r?.sells?.value === "yes" && r.near?.value === "now", s = v.pg.sells || (hire && pays(c.primaryQuery)), w = v.pg.sells ? about(s) : [];
    return (s && list.find((x) => x !== v && x.pg.cluster && x.pg.sells === s)) || (w.length && list.find((x) => x !== v && !x.isNew && x.path !== "/" && x.pg.cluster && w.every((y) => tokens([x.pg.own?.title, x.pg.live?.title, x.pg.own?.h1, x.pg.live?.h1].filter(Boolean).join(" ")).includes(y))))
      || list.find((x) => x !== v && !x.isNew && x.path !== "/" && !x.pg.cluster && x.purpose === "service" && tokens(lastWords(x.path)).length > 0 && tokens(lastWords(x.path)).every((y) => tokens(c.primaryQuery).includes(y))) // "real estate team not enough listing appointments" is for the page /teams/
      || (hire && list.find((x) => x.path === "/" && x.pg.cluster)) || null;
  };
  const unseen = (v) => { const r = rowOf(v); return !v.pg.sells && !(v.pg.cluster?.volume?.value > 0) && !times(v.pg.cluster?.primaryQuery || "") && !r?.evidence?.length && !(r?.showings > 0) && !!hostOf(v); };
  for (;;) { // the weakest leaves first and its facts go to the pages that stay
    give(facts, list);
    if (!floor) break;
    const weak = list.filter((v) => (v.facts.length < v.need || bareList(v) || noPrice(v) || nobody(v) || unseen(v)) && !(!v.isNew && ALWAYS.has(v.purpose)));
    const v = weak.filter((x) => x.isNew).sort((a, b) => Number(!!a.pg.sells) - Number(!!b.pg.sells) || (b.need - b.facts.length) - (a.need - a.facts.length) || a.facts.length - b.facts.length || b.path.localeCompare(a.path))[0] || weak[0]; // the one that lacks most
    if (v && !v.isNew && !statementsOf(v.pg.own || v.pg.live || { sentences: [] }).length) { leave(v, "the business's own page, but no words of it could be read (pictures, or text a script writes): look at it, then send its address on or build it by hand"); continue; }
    if (v && bareList(v)) { const x = explains(v), to = x?.n ? x.path : null; leave(v, "the business's own page only names topics and says nothing about them: " + (to ? "send its address to " + to + ", which explains " + x.n + " of them" : "send its address to the page nearest to it"), to); continue; }
    const host = v && hostOf(v); if (host && !host.pg.cluster) { const c = v.pg.cluster; list = list.filter((x) => x !== v); (host.pg.answers ||= []).push(c.primaryQuery, ...(c.secondaryQueries || [])); for (const m of chosen?.merged || []) if (m.into === c.id) Object.assign(m, { into: null, intoPath: host.path }); chosen?.merged?.push({ id: c.id, phrase: c.primaryQuery, into: null, intoPath: host.path, reason: "the business's own page is about it" }); continue; }
    if (host) { list = list.filter((x) => x !== v); join(v.pg.cluster, host.pg.cluster, host.pg.sells === v.pg.sells || !host.pg.sells ? host.path === "/" ? "a search to hire for the whole trade: the home page answers it" : "the business's own page names it" : "the page of " + host.pg.sells + " answers it"); continue; }
    if (v) { leave(v, noPrice(v) ? "people ask what it costs and no price of the business is known: ask for it, then plan again" : nobody(v) ? "counted 0 times in the whole country, while other searches are counted: no new page" : v.isNew ? "only " + v.facts.length + " fact(s) of its own with a source, a new page needs " + v.need : "the business's own page, but all it says stands on another page of the plan: send its address there"); continue; }
    if (list.length <= MAX_PAGES) break;
    const worth = (x) => (x.path === "/" || (!x.isNew && ALWAYS.has(x.purpose)) ? 1e6 : 0) + (x.pg.cluster ? 1e3 + (x.pg.cluster.priority || 0) : 0) + x.facts.length;
    leave([...list].sort((a, b) => worth(a) - worth(b) || b.path.localeCompare(a.path))[0], "above the " + MAX_PAGES + " pages of one plan: the pages with more to say go first" );
  }
  const paths = new Set(list.map((v) => v.path));
  // A word people type 500 times or more that stands on no page of the business stands in a page of the plan: its title, its heading and its text (HEAD, 2026-12-23 8:35 AM)
  for (const m of missing.filter((x) => x.impressionsWithTheWord >= MIN_TYPED)) {
    const w = tokens(m.word), in0 = (v) => v.pg.cluster && w.every((x) => tokens(v.pg.cluster.primaryQuery).includes(x)), s = pays(m.query), v = list.find((x) => x.path === "/" && in0(x)) || list.find(in0) || list.find((x) => s && x.pg.sells === s) || list.find((x) => x.path === "/");
    if (v) (v.pg.mustSay ||= []).push({ word: m.word, times: m.impressionsWithTheWord, engine: m.engine, area: m.area, days: m.days, today: "on none of the " + m.pagesRead + " pages read" });
  }
  for (const v of list) {
    Object.assign(v.pg, { facts: v.purpose === "legal" && v.pg.own ? termsOf(v.pg.own) : [...v.facts].sort((a, b) => (v.facts.length > MAX_FACTS ? Number(!!b.given) - Number(!!a.given) : 0)).slice(0, MAX_FACTS), purpose: v.purpose, townOf: v.town });
    v.pg.also = v.isNew || NO_FACTS.has(v.purpose) ? [] : facts.filter((f) => (f.form === "sentence" || (f.given && f.page !== v.path)) && f.at.has(v.path) && list.some((x) => x !== v && x.facts.includes(f))).slice(0, MAX_ALSO); // said here today, at home elsewhere: the page may name it and links there
    v.pg.factLinks = [...new Set([...v.pg.also.map((f) => list.find((x) => x.facts.includes(f))), ...list.filter((x) => x !== v && x.facts.some((f) => f.at.has(v.path)))].map((x) => x.path))].slice(0, MAX_ALSO);
    if (v.pg.sells) v.pg.ask = [v.isNew && "What does your " + v.pg.sells + " include? Name each thing you do.", !v.facts.some((f) => f.kind === "price") && "What does " + v.pg.sells + " cost with you, from and to?", v.isNew && "How long does " + v.pg.sells + " take?", v.isNew && "Tell us one real job of " + v.pg.sells + ": where, what was wrong, what you did."].filter(Boolean);
    if (v.pg.sells || v.path === "/") v.pg.typed = [...typed].filter((t) => { const h = homes.of(t.query); return v.path === "/" ? h === "" : h !== "" && pays(t.query) === v.pg.sells; }).sort((a, b) => b.impressions - a.impressions).slice(0, MAX_ALSO).map((t) => t.query); // what people type most for this service, so that the page says it in their words
    if (v.pg.own) v.pg.own = { ...v.pg.own, questions: v.pg.own.questions.filter((q) => { const said = facts.filter((f) => f.form === "answer" && f.text.startsWith(q)); return said.some((f) => v.facts.includes(f)); }) }; // a question whose answer stands on another page is asked there
    if (v.path === "/") { const q = siteQuestions(live, business); if (q.length) v.pg.ask = q; }
    if (v.pg.own) { let up = v.path; do up = up.replace(/[^/]+\/?$/, ""); while (up.length > 1 && !paths.has(up)); v.pg.parentPath = up.length > 1 ? up : "/"; }
  }
  return { pages: list.map((v) => v.pg), leftOut, kept: own.filter((pg) => paths.has(pg.path)), given: facts.filter((f) => f.given).map((f) => ({ text: f.text, page: f.page, on: list.filter((v) => v.pg.facts.includes(f)).map((v) => v.path), lost: f.lost })) };
}

// ---- the words a page is printed with ----
const lower = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t), upper = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const clip = (t, n) => (t.length <= n ? t : t.slice(0, n + 1).replace(/\s+\S*$/, "").replace(/[\s,;:]+(?:and|or|for|of|in|with|the|a|to)?$/i, ""));
const fitting = (list, n) => list.reduce((all, t) => (all ? (all.length + 1 + t.length <= n ? all + " " + t : all) : t.length <= n ? t : ""), "");
// what the business does in one line: its offer, a long list of services up to where it still fits
function offerLine(offer, n = 80) {
  const all = offer.split(/,\s*(?:and\s+)?|\s+and\s+/).map((p) => p.trim()).filter(Boolean), w = (all[0] || "").split(" ")[0]; // "chimney cleaning, chimney repair, chimney inspection": the word they share is said once
  if (all.length > 2 && all.every((p) => p.includes(" ") && p.split(" ").length <= 4 && p.toLowerCase().startsWith(w.toLowerCase() + " "))) offer = all.slice(0, -1).map((p, i) => (i ? p.slice(w.length + 1) : p)).join(", ") + " and " + all.at(-1).slice(w.length + 1);
  if (all.length > 2 && !/\band\b/.test(offer) && all.every((p) => p.split(" ").length <= 4)) offer = all.slice(0, -1).join(", ") + " and " + all.at(-1);
  if (offer.length <= n) return offer;
  const parts = offer.split(/,\s*(?:and\s+)?/); if (parts.length < 3 || parts.some((p) => p.split(" ").length > 4)) return clip(offer, n);
  const l = []; for (const p of parts) if ([...l, p].join(", ").length <= n) l.push(p); else break;
  return l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l.at(-1) : l[0] || clip(offer, n);
}
// Title, heading and description as SITES prints them: what a live page has today when it says something (it ranks with it), else the plan's title from its search, and sentences of the page's own facts.
// No fixed phrase and no offer nobody made (SITES, 2026-12-23 5:37 AM: "Get a free consultation" stood in no record).
// Title, heading and description hold the page's main search (GT-001 P-006), title and heading also each word the plan gives the page (mustSay). Words of the record take the place of the plan's only when they hold it;
// a live page's own words stay, but for a trade with no file of its own only when they hold it too (HEAD, 2026-12-23 8:35 AM: "sweep" stood in no title of his).
// the home page's search when no signed one says what it is for: the trade in its town, never the business's own name (HEAD, 2026-12-23 8:35 AM)
const homeSearch = (business, places) => { const t = String(tradeOf(business) || "").replace(/-/g, " ").trim(); return t && t + (places[0] ? " " + places[0].city.toLowerCase() : ""); };
const forWhom = (h, audience) => { const A = tokens(audience), w = h.split(" "); let n = w.length; while (n > 1 && tokens(w[n - 1]).length && tokens(w[n - 1]).every((x) => A.includes(x))) n--; const l = w.slice(0, n).join(" "); return n < w.length && n > 1 && !/\b(?:for|in|of|to|with|vs|and|or)$/i.test(l) ? l + " for " + w.slice(n).join(" ") : h; }; // "Pay per Appointment Real Estate" is "... for Real Estate"
const withWords = (h, words) => { const [, l, tail = ""] = h.match(/^(.*?)( in [^,]+(?:, [A-Z]{2})?)?$/) || [null, h], add = words.filter((m) => !tokens(m.word).every((w) => tokens(h).includes(w))).map((m) => titleCase(m.word)); return add.length ? l + " and " + add.join(" and ") + tail : h; };
export function dress(pg, { business, places = [] }) {
  const general = (business.industry || GENERAL) === GENERAL, named = pg.path === "/" && (!pg.cluster || names(pg.cluster.primaryQuery, business.name)), trade = named && general ? homeSearch(business, places) : "", c = trade ? { primaryQuery: trade, location: places[0] ? [places[0].city, places[0].state].filter(Boolean).join(", ") : null } : named ? null : pg.cluster;
  const planned = { title: pg.title, h1: trade ? pageTitle(c, places) : pg.h1 }, locale = localeOf(business.market);
  const holds = (t) => !c || carriesQuery(t || "", general ? { primaryQuery: c.primaryQuery } : c, { locale }), carries = (t) => holds(t) && (pg.mustSay || []).every((m) => tokens(m.word).every((w) => tokens(t).includes(w)));
  const brand = business.name, o = pg.own || pg.live, q = c?.primaryQuery, isHome = pg.path === "/", town = places[0]?.city || "", at = places[0] ? [town, places[0].state].filter(Boolean).join(", ") : "";
  const offer = String(business.offer || "").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim(), kind = String(tradeOf(business) || "").replace(/-/g, " "), says = (t) => tells(bare(t || "", brand), brand) && !/\d{3}[\s.-]\d{4}\b/.test(t);
  if (pg.own) {
    const P = PURPOSE[pg.purpose] || {}, [min, max] = P.range || [250, 1600];
    Object.assign(pg, { pretty: CALLED[pg.purpose]?.("")[1] || lastWords(pg.path) || o.name, title: names(o.name, brand) || (o.name + " | " + brand).length > 60 ? o.name : o.name + " | " + brand, h1: o.name, questions: o.questions, outline: o.headings.slice(1, 13).length ? o.headings.slice(1, 13) : pg.outline,
      schema: P.schema || pg.schema, wordRange: { min, max, source: "the client's own page" } });
  }
  const head = general && q && planned.h1 ? withWords(forWhom(planned.h1, business.audience), pg.mustSay || []) : null, prices = /:\s*([^|]*[$\u00a3\u20ac]\s?\d[^|]*)/.exec(o?.title || "")?.[1].trim(); // "Appointment Pricing: $150 Booked, $250 Held" keeps its prices
  if (head) {
    pg.title = [prices && head + ": " + prices, head + " | " + brand, isHome && titleCase(q) + " | " + brand, head].filter(Boolean).find((t) => t.length <= 60) || clip(head, 60);
    pg.h1 = head; if (isHome) pg.heroLine = upper(offerLine(offer)); // a home headline is one thought; what the business sells stands in the line under it (HEAD, 2026-12-23 9:50 AM)
    // A home page's own headline that says what the business gives stays (the owner, 2026-12-23 9:09 AM: "Your next 120 real estate appointments."): the search stands in the title, in the line under it and in the first sentences
    // a greeting, a bare name and praise of oneself ("the best ...") say nothing of what the business gives: those are replaced
    const sold = new Set(tokens([kind, offer, ...namesOf(business)].join(" ")).filter((w) => !ANY.has(w))), line1 = isHome && o?.h1 ? o.h1.replace(new RegExp(brand.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"), "gi"), " ").trim() : "";
    const own = line1 && !/^\W*welcome\b|\b(?:best|leading|premier|finest|top[- ]rated|number one)\b|#\s?1\b/i.test(line1) && says(o.h1) && line1.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length >= 4 && tokens(line1).some((w) => sold.has(w)) && (pg.mustSay || []).every((m) => tokens(m.word).every((w) => tokens(o.h1).includes(w)));
    if (own) Object.assign(pg, { h1: o.h1, heroLine: head, ownHeadline: true, mustSay: [...(pg.mustSay || []), { word: q.replace(new RegExp("(?: (?:in|near))? " + town.replace(/[^\w ]/g, ".") + "$", "i"), ""), times: null, engine: null, area: null, days: null, today: "the headline is the business's own: the line under it and the first sentences say it" }] });
  } else if (isHome) {
    const first = (Array.isArray(business.services) ? business.services : []).map((s) => titleCase(String(s?.name ?? s).trim())), K = titleCase(kind);
    const fit = [titleCase(offer), first.slice(0, 2).join(", "), first[0] && town && first[0] + " in " + town, K && town && K + " in " + town, K && town && K + " " + town, K && at && K + " in " + at, first[0], K, at, planned.h1].filter(Boolean).filter((t) => (brand + " | " + t).length <= 60 && !names(t, brand));
    const more = fit.find((t) => holds(brand + " | " + t)) ?? (holds(planned.title) ? undefined : fit[0]); // none holds the search and the plan's own title does: that one stays
    if (more) pg.title = brand + " | " + more;
    const line = upper(offerLine(offer)) + (town && !names(offer, town) ? " in " + at : "");
    pg.h1 = holds(line) || !holds(planned.h1) ? line : planned.h1;
  }
  const kept = !!o && says(o.title) && (!q || isHome || bare(o.title, brand).split(/\s+/).length >= 4 || overlap(q, o.title) >= THRESHOLD) && (!general || carries(o.title));
  if (kept) pg.title = o.title;
  if (o && says(o.h1) && !pg.ownHeadline && !(isHome && general && /^\W*welcome\b/i.test(o.h1)) && (kept || isHome || !q) && (!general || carries(o.h1))) pg.h1 = o.h1;
  const facts = (pg.facts || []).filter((f) => f.form === "sentence" || (f.form === "record" && !isHome)).map((f) => (f.text.length > 155 ? f.text.split(/(?<=[.!?]) (?=\p{Lu})/u)[0] : f.text)).map((t) => (/[.!?:;,]$/.test(t) ? t : t + ".")), tel = business.phone || o?.contacts?.tel?.[0];
  const does = brand + " offers " + lower(offerLine(offer, 100)) + (town && !names(offer, town) ? " in " + at : "") + ".";
  pg.metaDescription = o && says(o.description) && o.description.length >= 40 && (!general || holds(o.description)) ? o.description
    : isHome ? fitting([does, ...facts], 155) || clip(does, 155) : pg.purpose === "contact" ? "Contact " + brand + (at ? " in " + at : "") + "." + (tel ? " Phone: " + tel + "." : "") : pg.purpose === "legal" ? pg.h1 + ": " + brand + "."
    : (pg.isNew && !pg.sells && pg.h1.length < 90 && fitting(facts, 153 - pg.h1.length) && pg.h1 + ": " + fitting(facts, 153 - pg.h1.length)) || fitting(facts, 155) || (facts[0] ? clip(facts[0], 155) : fitting((pg.facts || []).filter((f) => f.form === "list").map((f) => f.text), 155) || (pg.own ? pg.h1 + ": " + brand + "." : pg.metaDescription));
  const lead = [head, pg.ownHeadline ? null : pg.h1, planned.h1].find((t) => t && holds(t));
  if (c && lead && !holds(pg.metaDescription) && (general || !(o && o.description === pg.metaDescription))) pg.metaDescription = clip(lead + ": " + (fitting(isHome ? [does, ...facts] : facts, 153 - lead.length) || fitting([does], 153 - lead.length) || brand + "."), 155);
}

// ---- the file ----
const RECORD = (date) => ({ what: "the client's record", file: "business.json", date });
const bare = (text, brand) => text.replace(new RegExp("\\s*[|\u2013\u2014-]\\s*" + brand.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + ".*$", "i"), "").trim();
// look: what SITES' reader of the saved pages found (siteLook in lib-page-facts.mjs: { logo, colours, fonts, services }), or null; it fills only what the record does not hold
const stem = (s) => tokens(s).map((w) => w.replace(/(?:ing|ers?|s)$/, "")).sort().join(" ");
export function siteDoc({ business, pages, links = [], places = [], live = [], audience = null, planId = null, madeAt, readAt = null, rowOf = () => null, look = null, searches = [] }) {
  const day = String(readAt || madeAt).slice(0, 10), record = RECORD(day), brand = business.name, idOf = (pg) => pg.rowId || "p-" + pg.slug, ids = new Map(pages.map((pg) => [pg.path, idOf(pg)]));
  const facts = pages.flatMap((pg) => pg.facts || []), said = (name) => facts.filter((f) => f.form !== "record" && overlap(name, f.text) >= THRESHOLD).sort((a, b) => a.text.length - b.text.length)[0] || null;
  const held = servicesOf(business), own = (held.length ? held : (Array.isArray(business.services) ? business.services : []).map((s) => ({ value: String(s?.name ?? s).trim() })).filter((s) => s.value)).filter((s, i, l) => l.findLastIndex((x) => stem(x.value) === stem(s.value)) === i).filter((s, i, l) => !l.some((x) => x.value.toLowerCase().endsWith(" " + s.value.toLowerCase()))), seen = (l) => (Array.isArray(l) ? l : []);
  const services = own.length ? own.map((s) => { const f = said(s.value); return { id: "s-" + slugify(s.value), name: s.value, text: f?.text ?? null, source: f?.source ?? record }; })
    : seen(look?.services).filter((s) => s?.name && s.source?.what).map((s) => ({ id: "s-" + slugify(s.name), name: s.name, text: s.text ?? null, source: s.source }));
  const towns = places.map((p) => ({ id: "t-" + slugify(p.city), name: p.city, region: p.state || null }));
  const used = new Set(), search = (pg) => { // the main search; no two pages share one
    const c = pg.path === "/" && names(pg.cluster?.primaryQuery || "", brand) ? null : pg.cluster, sib = pages.filter((x) => x.parent === pg.path && x.cluster), shared = sib.length ? [...sib[0].cluster.primaryQuery.toLowerCase().split(/\s+/)].filter((w) => sib.every((x) => x.cluster.primaryQuery.toLowerCase().split(/\s+/).includes(w))).join(" ") : "";
    const h = pg.own?.name || "", about = h && h.split(" ").length <= 5 && !/[.!?,]/.test(h) ? h : pg.own ? lastWords(pg.path) : ""; // a slogan is no search: then the words of its address
    const [phrase, source] = c ? [c.primaryQuery, "searches people make" + (c.support?.length ? " (" + c.support.join(", ") + ")" : "")] : pg.path === "/" ? [homeSearch(business, places) || brand, "the client's record"]
      : pg.own ? [CALLED[pg.purpose]?.(brand)[0] || (names(about, brand) ? about : brand + " " + about), "the client's own page"] : pg.promptRow ? [pg.head, "a question people ask the assistants"] : [shared ? shared + " areas we serve" : brand + " areas we serve", "the pages below it"];
    let one = phrase.trim(); for (let n = pg.path.split("/").filter(Boolean); used.has(one.toLowerCase()) && n.length; n = n.slice(0, -1)) one = phrase.trim() + " " + n.at(-1).replace(/-/g, " ");
    used.add(one.toLowerCase()); return { phrase: one, source, others: [...new Set([...(pg.typed || []), ...(pg.cluster?.secondaryQueries || []), ...(pg.answers || []), ...(c ? [] : [pg.cluster?.primaryQuery].filter(Boolean))])].filter((q) => q.toLowerCase() !== one.toLowerCase() && (askOf(q) !== "pricing" || pg.purpose === "pricing" || (pg.facts || []).some((f) => f.kind === "price"))) }; // a search for a price stands on a page that holds one
  };
  const P = pages.map((pg) => {
    const s = search(pg), text = [s.phrase, pg.title, pg.h1].join(" "), row = rowOf(pg), svc = services.find((x) => x.name === pg.sells) || services.find((x) => overlap(x.name, text) >= THRESHOLD), asked = pg.own ? { what: "the client's own page", url: pg.own.url, date: pg.own.date } : { what: "what people ask in this search", url: null, date: day };
    return { id: idOf(pg), address: pg.path, kept: !pg.isNew, role: pg.role, kind: pg.path === "/" ? "home" : pg.kind === "hub" ? "hub" : pg.isNew && pg.sells ? "service" : pg.isNew && ["city-landing", "hub", "situation", "comparison"].includes(pg.kind) ? pg.kind : !pg.isNew && !Object.hasOwn(PURPOSE, pg.purpose) && pg.kind === "city-landing" ? pg.kind : Object.hasOwn(PURPOSE, pg.purpose) ? pg.purpose : !pg.isNew || pg.kind === "money" ? "service" : pg.kind,
      title: pg.title, h1: pg.h1, metaDescription: pg.metaDescription, search: s, audience: pg.audienceUnsure ? null : s.phrase.match(/\bfor (?!sale\b|rent\b|me\b)([\p{L}][\p{L}' -]{3,})$/iu)?.[1] || audience, service: svc?.id ?? null, town: pg.townOf ? "t-" + slugify(pg.townOf) : null, parent: pg.parent ? ids.get(pg.parent) ?? null : null,
      questions: (pg.questions || []).map((q) => ({ text: q, source: asked })), links: links.filter((l) => l.from === pg.path && ids.has(l.to)).map((l) => ({ to: ids.get(l.to), words: l.anchor })),
      facts: [...(pg.facts || []).map((f) => [f, true]), ...(pg.also || []).map((f) => [f, false])].map(([f, own]) => ({ text: f.text, kind: f.kind, own, source: f.source })), mustSay: pg.mustSay || [], heroLine: pg.heroLine ?? null, green: row?.green ?? false, note: row?.note?.text ?? null };
  });
  const cr = business.credentials || {}, line = (f) => ({ kind: "line", text: f.text, source: f.source }), found = (re) => { const n = new Map(); for (const l of live) for (const m of l.contacts?.[re] || []) n.set(m, (n.get(m) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
  const B = { name: brand, trade: { file: business.industry || GENERAL, words: String(tradeOf(business) || "").replace(/-/g, " ") || null }, services, towns,
    legal: [...(cr.licenseNumber ? [{ kind: "licence", text: [cr.state, "licence", cr.licenseNumber].filter(Boolean).join(" "), source: record }] : []), ...facts.filter((f) => f.kind === "law" && f.form !== "terms").map(line)],
    brand: { colours: business.brand?.colours || business.brand?.colors || seen(look?.colours), logo: look?.logo?.file && look.logo.source ? look.logo : null, fonts: business.brand?.fonts || seen(look?.fonts) }, phone: business.phone || found("tel"), email: business.email || found("mail"), hours: business.hours || found("days") || found("hours"),
    address: (business.locations || []).map((l) => l.address).find(Boolean) || null, social: (business.existing?.socials || []).map((url) => ({ name: (String(url).match(/^https?:\/\/(?:www\.)?([^./]+)/i) || [])[1] || String(url), url, source: record })),
    pictures: [...new Map(live.flatMap((l) => (l.pictures || []).filter((p) => !isLogo(p, brand)).map((p) => [p.url, { address: p.url, page: l.path, alt: p.alt || null, sure: p.sure, owner: brand, licence: null, source: { what: "the client's own page", url: l.url, date: l.date } }]))).values()].slice(0, 12) }; // sure: false is a question for the business, never fetched (HEAD, 2026-12-23 8:15 AM)
  return { version: 1, planId: planId || "plan-" + crypto.createHash("sha256").update(JSON.stringify(P)).digest("hex").slice(0, 12), madeAt, business: B, pages: P, searches: searches.map((s) => ({ ...s, page: ids.get(s.page) ?? null })) };
}

// The facts of its own a page of this file needs before a rule signs it (HEAD, 2026-12-23 3:27 AM): sign-by-rule.mjs asks here, so the plan and the signature follow one rule. A new
// page 3 (about 2; a service of the signed record 2, when it holds the record's own word for it), a page of the business's own 1, the home page 1 (the record gives it); a list of pages, contact and legal pages none, nor its own about, pricing and questions pages.
export const factsNeeded = (p) => (p.kind === "hub" || NO_FACTS.has(p.kind) ? 0 : p.role === "home" ? 1 : p.kept ? (ALWAYS.has(p.kind) ? 0 : OWN_PAGE_FACTS) : p.kind === "about" ? NEW_ABOUT_FACTS : p.service && (p.facts || []).some((f) => f.own && f.source?.file === "business.json") ? NEW_SERVICE_FACTS : NEW_PAGE_FACTS);
export function pageProblems(p, all = []) {
  const own = (p.facts || []).filter((f) => f.own).length, need = factsNeeded(p), out = [];
  if (!p.search?.phrase || !p.search.source) out.push("no main search with a source");
  if (all.some((x) => x !== p && x.search?.phrase?.toLowerCase() === p.search?.phrase?.toLowerCase())) out.push("another page has the same main search");
  if (own < need) out.push(own + " fact(s) of its own, " + need + " needed");
  if ((p.facts || []).some((f) => !f.source?.what || !(f.source.url || f.source.file || f.source.date))) out.push("a fact with no source");
  return out;
}
