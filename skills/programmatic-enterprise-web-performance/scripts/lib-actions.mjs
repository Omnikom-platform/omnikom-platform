// What to get done, written by code from the plan and the facts (REPORT-ONE-PASS report-facts, 23 Dec 2026). No model: every action says what, on which page, why (a pointer to the fact) and its order.
// required: the action stands in the report whatever the writer does. The rest the writer may choose; a fix whose fact is false is on neither list (dropped). No imports.
const LIMIT_LCP = 2500, LIMIT_TBT = 200, SHORT_WORDS = 150, MAX_NAMES = 5;
const NOT_A_SERVICE_PAGE = new Set(["home", "hub", "situation", "comparison", "about", "contact", "legal", "pricing", "guarantee", "process", "proof", "questions", "guide"]);
// the Lighthouse audits behind each thing to do; only these are advised, and only with a saving the phone test measured
const PARTS = [
  ["Make the pictures smaller", ["image-delivery-insight", "uses-responsive-images", "uses-optimized-images", "modern-image-formats", "offscreen-images"]],
  ["Load less code when a page opens", ["unused-javascript", "unminified-javascript", "legacy-javascript", "legacy-javascript-insight", "duplicated-javascript", "duplicated-javascript-insight"]],
  ["Let the page show before its style files are all loaded", ["unused-css-rules", "unminified-css", "render-blocking-resources", "render-blocking-insight"]],
  ["Have your web host answer sooner", ["server-response-time", "document-latency-insight"]],
];
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const secs = (ms) => (ms / 1000).toFixed(1) + " seconds";
const joined = (xs) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1));
const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const saving = (a) => (!a || (typeof a.score === "number" && a.score >= 0.9) ? 0 : Math.max(0, num(a.details?.overallSavingsMs), num(a.metricSavings?.LCP), num(a.metricSavings?.FCP), num(a.metricSavings?.TBT)));

/** loads: the Lighthouse audits of the tested pages. The things to do about speed, the biggest measured saving first; a saving of nothing is not named. */
export function speedParts(loads) {
  return PARTS.map(([words, ids]) => { const v = (loads || []).map((audits) => Math.max(0, ...ids.map((id) => saving(audits?.[id])))).sort((a, b) => a - b); return { words, ms: v.length ? v[Math.floor((v.length - 1) / 2)] : 0 }; })
    .filter((p) => p.ms > 0).sort((a, b) => b.ms - a.ms);
}

const PRICE = /\b(?:costs?|prices?|pricing|rates|fees)\b/i;
const stems = (t) => String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w.replace(/(?:ing|ers?|s)$/, ""));

/** The services of the record that the plan builds a page for and the live site has none of their own for, in the record's order. on: the live page that already takes it, if one does. */
export function servicesWithNoPage(site) {
  const pages = Array.isArray(site?.pages) ? site.pages : [], own = (id, kept) => pages.filter((p) => p.service === id && !p.kept === !kept && !NOT_A_SERVICE_PAGE.has(p.kind));
  // a price asked about belongs on the price page there is; a page whose address says the service is its page
  const taken = (name) => pages.find((p) => p.kept && p.address !== "/" && ((p.kind === "pricing" && PRICE.test(name)) || stems(name).every((w) => stems(p.address).includes(w))))?.address || null;
  return (site?.business?.services || []).filter((x) => x?.name && own(x.id, false).length && !own(x.id, true).length).map((x) => ({ name: x.name, page: own(x.id, false)[0].address, on: taken(x.name) }));
}

export function actionsOf({ report, site, signed, google = null, fixes = [], causes = [], ownPages = null, opportunities = null, typed = null, spellings = null, linkData = "" }) {
  const f = report?.questions?.[0]?.facts || {}, out = [], dropped = [], facts = {};
  const fix = (id) => fixes.find((x) => x.id === id), at = (key) => "report.json#questions.0.facts." + key;
  const add = (a) => out.push({ fix: null, required: true, who: "Omnikom, in the site we draft", page: "every page named by the fact", ...a });
  const read = num(f.pagesChecked?.value);

  const pages = Array.isArray(site?.pages) ? site.pages : [], noSite = !read && !pages.some((p) => p.kept), drafted = (n) => "The website we draft holds a page for " + (n === 1 ? "it" : "each");   // no page was read: nothing is said to be missing on a website
  // the words people type for what he sells that stand on none of his pages (research/bing.json notOnPages): the row that wins the most, first
  const norm = (s) => String(s || "").toLowerCase().trim(), counted0 = new Set((typed?.counted0 || []).map(norm));   // a search Bing was asked about and nobody typed: no page is recommended for it
  const words = (typed?.notOnPages || []).filter((x) => x?.words && x.pagesRead > 0 && x.impressions > 0 && x.words.includes(" ")).sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 3);
  if (words.length) {
    const top = words[0], n = top.impressions > 0 && top.days > 0 && top.area ? ' "' + top.words + '": about ' + Number(top.impressions.toPrecision(2)).toLocaleString("en-US") + " searches in " + top.days + " days in " + String(top.area).replace("the United States", "the US") + ", by Bing's estimate" : "";
    add({ id: "typed-words", do: "Say on your pages what people search for: " + joined(words.map((x) => '"' + x.words + '"')), why: (words.length === 1 ? "It stands" : "They stand") + " on none of the " + top.pagesRead + " pages we read" + (n ? ";" + n : ""), page: "the home page first", fact: "research/bing.json#notOnPages" });
  }
  // the services with no page of their own, out of the services he sells: the trade as a whole ("chimney service") stands on the home page and is none of them
  const onHome = new Set(pages.filter((p) => p.kept && p.address === "/" && p.service).map((p) => p.service));
  const found = signed ? servicesWithNoPage(site) : [], missing = found.filter((x) => !x.on), total = (site?.business?.services || []).filter((x) => !onHome.has(x?.id)).length;
  // new pages for searches people make: EVERY new page of the plan that is not one of the services below, with no count of a part of them (HEAD, 2026-12-23 9:55 AM)
  const taken = new Set(found.map((x) => x.page)), want = signed ? pages.filter((p) => !p.kept && /^searches people make/.test(p.search?.source || "") && !taken.has(p.address) && !counted0.has(norm(p.search.phrase))) : [];
  if (want.length) {
    const names = want.slice(0, MAX_NAMES).map((p) => '"' + p.search.phrase + '"'), more = want.length - names.length;
    add({ id: "new-searches", do: (want.length === 1 ? "Build a page for this search: " : "Build a page each for these searches: ") + names.join(", ") + (more > 0 ? " and " + more + " more" : ""), why: noSite ? drafted(want.length) : "Your website has no page for " + (want.length === 1 ? "it" : "any of them"), who: "Omnikom and you", page: want.map((p) => p.address).join(" "), fact: "plan/site.json#pages" });
  }
  if (missing.length) add({ id: "new-pages", do: (missing.length === 1 ? "Build a page for " : "Build a page each for ") + joined(missing.map((x) => x.name)), why: noSite ? drafted(missing.length) : missing.length + " of your " + total + " services " + (missing.length === 1 ? "has no page of its own" : "have no page of their own"), who: "Omnikom and you", page: missing.map((x) => x.page).join(" "), fact: "plan/site.json#pages" });
  for (const x of found.filter((y) => y.on)) add({ id: "on-page", do: "Put " + x.name + " on your page " + x.on, why: "That page is there already and does not take it yet", who: "Omnikom and you", page: x.on, fact: "plan/site.json#pages" });

  // speed comes ONLY from Google's own phone test of the home page (psi), and only over its limit: our lab's numbers hang on how busy this computer was (8:24 AM, 23 Dec)
  const lcp = num(google?.lcpMs), tbt = num(google?.tbtMs);
  if (lcp > LIMIT_LCP) {
    if (tbt > LIMIT_TBT) facts.phoneFrozen = secs(tbt) + " in Google's phone test";
    const parts = speedParts(google.audits ? [google.audits] : []).slice(0, 2), why = [tbt > LIMIT_TBT ? "the page is frozen for " + secs(tbt) + " while it loads" : null, "its main part shows after " + secs(lcp)].filter(Boolean);
    add({ id: "speed", fix: "speed", do: parts.length ? parts.map((p, i) => (i ? lower(p.words) : p.words)).join(", and ") : "Make your pages open faster on a phone", why: "In Google's phone test of your home page " + why.join(" and "), page: "/", fact: "psi/<day>.json" });
  } else dropped.push("speed");

  // pages that sell something and say little: only with the one counter's words (research/own-pages.json)
  const sells = new Set(pages.filter((p) => p.kept && p.address !== "/" && !/location|contact|about/.test(p.address) && (p.kind === "service" || p.kind === "city-landing" || (p.service && !NOT_A_SERVICE_PAGE.has(p.kind)))).map((p) => p.address.replace(/\/$/, "")));
  const short = (ownPages?.rows || []).filter((r) => typeof r.words === "number" && r.words < SHORT_WORDS && sells.has(String(r.path).replace(/\/$/, ""))).slice(0, MAX_NAMES);
  if (short.length) add({ id: "short-pages", do: "Say more on your " + (short.length === 1 ? "page" : "pages") + " for " + joined(short.map((r) => String(r.path).replace(/\/$/, "").split("/").at(-1).replace(/-/g, " ").replace(/^for /, ""))), why: (short.length === 1 ? "It holds " : "They hold ") + joined(short.map((r) => String(r.words))) + " words", who: "Omnikom and you", page: short.map((r) => r.path).join(" "), fact: "research/own-pages.json#rows" });

  // profiles are their own thing, never the reason for "company details": said only when profiles are held and no page has any company details, so none can name them
  const social = (site?.business?.social || []).filter((x) => x?.name), noLd = f.pagesWithoutStructuredData, ldOf = num(noLd?.of) || read;
  if (social.length && ldOf > 0 && noLd?.value === ldOf && fix("card")) add({ id: "card", fix: "card", do: fix("card").fix.replace(/\.$/, ""), why: "No page of your website names your " + (social.length === 1 ? "profile" : "profiles") + " on " + joined(social.map((x) => x.name)) + " for Google", fact: "plan/site.json#business.social" });
  else dropped.push("card");

  const robots = Array.isArray(f.aiCrawlersBlocked?.value) ? f.aiCrawlersBlocked.value : null;
  if (robots?.length && fix("ai-robots")) add({ id: "ai-robots", fix: "ai-robots", do: fix("ai-robots").fix.replace(/\.$/, ""), why: "Your site tells " + robots.length + (robots.length === 1 ? " robot" : " robots") + " of search engines and AI assistants to stay away", fact: at("aiCrawlersBlocked") });
  else if (robots) dropped.push("ai-robots");

  // two spellings of the address on his own pages (local/<day>/nap.json)
  if (spellings?.length > 1) dropped.push("address");   // one finding, one row
  if (spellings?.length > 1) add({ id: "one-address", do: "Write your address the same way on every page", why: 'It stands as "' + spellings[0].said + '" and as "' + spellings[1].said + '"', page: spellings.flatMap((x) => x.pages || []).join(" "), fact: "local/<day>/nap.json#site.addresses" });

  // one finding, one action: "Add" where nothing stands, with the number of pages that lack it, and how many were read
  for (const [id, key, fixId, one, many, lacks] of [
    ["descriptions", "pagesWithoutDescription", null, "Add a short description to the page that has none", (n) => "Add a short description to the " + n + " pages that have none", "no description for Google to show"],
    ["page-addresses", "pagesWithoutCanonical", "page-addresses", "Add the right web address to the page that names none", (n) => "Add the right web address to the " + n + " pages that name none", "not told to Google under one right web address"],
    ["details", "pagesWithoutStructuredData", null, "Put your company details on the page that lacks them", (n) => "Put your company details on the " + n + " pages that lack them", "without your company details in a form Google reads"],
  ]) {
    const n = f[key]?.value, of = num(f[key]?.of) || read;
    if (typeof n !== "number") continue;
    if (n <= 0) { if (fixId) dropped.push(fixId); continue; }
    add({ id, fix: fixId, do: n === 1 ? one : many(n), why: (of ? n + " of " + of + " pages" : "Some pages") + (n === 1 ? (/^no /.test(lacks) ? " has " : " is ") : (/^no /.test(lacks) ? " have " : " are ")) + lacks, fact: at(key) });
  }

  const links = report?.questions?.find((q) => q?.n === 4)?.facts;
  if (links && (links.inGraph?.value === false || links.referringDomains?.value === 0)) {
    const notIn = (links.inGraph?.value === false ? "Your site is not in the public link data" : "No website that links to yours is in the public link data") + linkData;
    const whom = (opportunities?.opportunities || []).filter((o) => o?.domain && o.type && !/^(directory|unclassified)$/.test(o.type) && (o.competitors?.length || 0) >= 3).sort((a, b) => b.competitors.length - a.competitors.length).slice(0, 3);
    add({ id: "links", do: "Get other websites to link to yours" + (whom.length ? ": ask " + joined(whom.map((o) => o.domain)) + " first" : ""), who: "You and Omnikom", page: "the whole website", fact: "report.json#questions.3.facts.inGraph",
      why: whom.length ? notIn + "; " + whom.map((o, i) => o.domain + (i ? " to " + o.competitors.length : " links to " + o.competitors.length + " of your rivals")).join(", ") : notIn });
  }

  // the site checker's serious causes (site-causes.json: the short list HEAD allows into a client's report); one the lines above already say gets no second row
  const saidBy = [["descriptions", /description/i], ["details", /company details/i], ["speed", /slow|speed/i], ["page-addresses", /right (?:web )?address/i]];
  for (const c of Array.isArray(causes) ? causes : []) {
    const sentence = String(c?.sentence || "").trim().replace(/\.$/, "");
    if (!c?.id || !sentence || !/^(critical|high)$/i.test(c.level) || saidBy.some(([id, re]) => re.test(sentence) && out.some((a) => a.id === id))) continue;
    add({ id: "cause-" + c.id, do: "Fix this: " + sentence.charAt(0).toLowerCase() + sentence.slice(1), why: c.count && c.of ? c.count + " of " + c.of + " pages" : "Found on your live pages", fact: "site-causes.json#" + c.id });
  }

  if (read > 0) dropped.push("site");                       // the business has a website
  if (missing.length) dropped.push("other-pages");          // said above, by name
  dropped.push("top-page");                                  // it names no page, service or search: never printed
  for (const x of fixes) if (!dropped.includes(x.id) && !out.some((a) => a.fix === x.id)) out.push({ id: x.id, fix: x.id, required: false, do: null, why: null, who: x.who, page: null, fact: null });
  return { actions: out.map((a, i) => ({ order: i + 1, ...a })), dropped, facts };
}

/** The line the writer's prompt takes about this file (none without it). */
export const writerLines = (doc) => (Array.isArray(doc?.actions) && doc.actions.length
  ? ["- actions.json (the actions the report prints, in its order: choose plan fixes only from their \"fix\" ids and word the why from their facts; say a count of pages as N of OF, never N alone)"] : []);
