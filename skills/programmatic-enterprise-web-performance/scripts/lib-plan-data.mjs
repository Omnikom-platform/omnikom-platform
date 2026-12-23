// The data rules of the page plan (job PLAN-FROM-DATA; order briefs/ENGINE-TEAM-2026-12-22.md Job 2): which keyword groups become pages. Pure: no file is
// read or written here; plan-site.mjs hands in the groups (targets.json clusters), the data rows, the business's places and the industry's "intents".
// A group is a page when real data stands behind it, one page per intent and town; a rival's name is never a page; every group that makes no page is
// listed with its reason; too little for the first audience stops the plan and names the exact searches to gather.
import { tokens, serviceTokens, placeInQuery, normQuery, domainOf, US_STATE_CODES } from "./research-lib.mjs";
import { normResultUrl } from "./lib-growth.mjs";
import { titleCase, overlap } from "./lib-text.mjs";
import { audienceKey } from "./lib-phrase-sheet.mjs";

export const MIN_AUDIENCE_PAGES = 2; // one page for the first audience is a landing page, not a plan: there is nothing to link it with and nothing to choose between
export const MIN_SHARED_RESULTS = 4; // the same bar clusterByOverlap (lib-growth.mjs) uses: this many shared result pages means the engine answers both searches alike
const TITLE_MAX = 60;

const plain = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const esc = (s) => s.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");
const QUESTION = /^(how(?! to\b)|what|why|when|where|which|who|is|are|can|do|does|should|will)\b/; // "how to ..." is a heading, not a question
const BEST_VERB = /^best (?=(?:how to|sell|buy|find|join|get|choose|hire)\b)/; // "best sell my house" is not English
const STATE_NAMES = Object.fromEntries(Object.entries(US_STATE_CODES).map(([name, code]) => [code, name]));

// "Elmford, ca" or "Elmford, California" -> the city as a person writes it, and the state's code and name
function splitPlace(label) {
  const [city = "", st = ""] = String(label ?? "").split(",").map((s) => s.trim());
  const s = st.toLowerCase(), code = US_STATE_CODES[s] || (STATE_NAMES[s] ? s : "");
  return { city: /[A-Z]/.test(city) ? city : titleCase(city), code, name: STATE_NAMES[code] || "" };
}

// the search's words as a person writes them: a new page's address is made of these, as its title is. People type "near" before a town; the business stands in it ("near me" stays)
export const pageWords = (q) => normQuery(q).replace(BEST_VERB, "").replace(/\bnear(?:by)? (?!me\b|my\b|you\b|an?\b|the\b)/, "");

// The title of a group's page: the search's words, then "in <town>, <ST>" once. A search that names no town keeps its words.
export function pageTitle({ primaryQuery, location }, places = []) {
  const q = normQuery(primaryQuery).replace(/[,?!]+/g, " ").replace(/\s+/g, " ").trim();
  let head = q, tail = "";
  for (const label of [location, placeInQuery(q, places)?.label]) {
    const { city, code, name } = splitPlace(label);
    if (!city) continue;
    const state = code ? "(?: (?:" + code + "|" + name + "))?" : "";
    const re = new RegExp("(^| )(?:(?:in|near|around|at) )?" + esc(city.toLowerCase()) + state + "(?= |$)", "g");
    if (!re.test(q)) continue;
    const where = code ? city + ", " + code.toUpperCase() : city;
    head = q.replace(re, " ").replace(/\s+/g, " ").trim();
    tail = where;
    break;
  }
  head = head.replace(/(?: (?:in|near|around|at))+$/, "").replace(BEST_VERB, "");
  if (tail && !head) return tail;
  const mark = QUESTION.test(head) ? "?" : "", end = (tail ? " in " + tail : "") + mark;
  const words = head.split(" ");
  while (words.length > 1 && titleCase(words.join(" ")).length + end.length > TITLE_MAX) {
    words.pop();
    while (words.length > 1 && /^(a|an|the|and|or|for|to|of|with|in|near|their|your|my)$/.test(words.at(-1))) words.pop();
  }
  return titleCase(words.join(" ")) + end;
}

const phrasesOf = (g) => [...new Set([g.primaryQuery, ...(g.queries || []), ...(g.secondaryQueries || [])].filter(Boolean))];
const volumeOf = (g) => Math.max(0, ...[g.volume?.value ?? g.volume].flat().filter((n) => Number.isFinite(n)));
const isUtility = (g) => /^\/$|^\/[^/]*(contact|about)[^/]*\/?$/i.test(g.targetPage || "");
const isExisting = (g) => !!g.targetPage && g.targetPage !== "new";
const readPage = (r) => !r.blocked && !r.robotCheck && (r.organic || []).length > 0;

function dataIndex(data) {
  const set = (list, key) => new Set((list || []).map((x) => plain(x?.[key] ?? x)));
  const results = new Map();
  for (const r of (data.results || []).filter(readPage)) {
    const k = plain(r.query);
    results.set(k, [...(results.get(k) || []), ...r.organic.map((o) => o.url).filter(Boolean).map(normResultUrl)]);
  }
  return {
    kept: set(data.kept, "phrase"), dropped: set(data.dropped, "phrase"), suggestions: [], console: set(data.searchConsole, "query"),
    notMeasured: new Map((data.notMeasured || []).map((x) => [plain(x.phrase ?? x), x.why || "no source could measure it"])),
    results, readRows: (data.readRows || []).map((r) => new Set(tokens(r))), townFacts: data.townFacts || [],
    failed: (data.results || []).filter((r) => !readPage(r)).length,
  };
}

// The group with what the rules need: its town, its words without the town, its intent (same meaning, or a cue word) and its results pages
function describe(g, ix, places, intents) {
  const named = placeInQuery(g.primaryQuery, places);
  const label = named?.label || g.location || "";
  const town = plain((named?.city || label).split(",")[0]);
  const words = serviceTokens(g.primaryQuery, label);
  const key = [...words].sort().join(" ");
  const state = splitPlace(label).code;
  const service = (" " + plain(g.primaryQuery) + " ").replace(town ? " " + town + " " : " ", " ").replace(state ? " " + state + " " : " ", " ").trim();
  const has = (list) => (list || []).some((c) => new RegExp("\\b" + esc(c) + "\\b").test(service));
  const meaning = meaningOf(words, intents);
  const intent = meaning || Object.keys(intents).find((k) => has(intents[k].cues)) || null;
  const phrases = phrasesOf(g).map(plain);
  return { g, town, state, label, key, words, meaning, intent, phrases, urls: new Set(phrases.flatMap((p) => ix.results.get(p) || [])), protected: false, support: [] };
}

// one search written two ways ("realtor in elmford" and "realtor elmford ca") has one key: the state and "in"/"near" are not the search
const searchKey = (s, state) => plain(s).split(" ").filter((w) => w !== "in" && w !== "near" && (!state || (w !== state && w !== plain(STATE_NAMES[state])))).join(" ");
const sameKey = (words) => words.filter((w) => w !== "best" && w !== "top").sort().join(" "); // "best X" and "top X" are the search for X
const meaningOf = (words, intents) => { const key = sameKey([...words]); return Object.keys(intents).find((k) => (intents[k].phrases || []).some((p) => sameKey([...tokens(p)]) === key)) || null; };
const suggestionsOf = (list, places, intents) => (list || []).map((x) => {
  const raw = x?.suggestion ?? x, named = placeInQuery(raw, places), state = splitPlace(named?.label).code;
  return { raw, key: searchKey(raw, state), town: plain((named?.city || "").split(",")[0]), meaning: named ? meaningOf(serviceTokens(raw, named.label), intents) : null };
});

const forPlan = (table) => Object.fromEntries(Object.entries(table).filter(([, i]) => i.plan !== false));
// what a page is FOR: the need and the town, whatever the words (lib-plan-rows.mjs makes its lasting id from them)
export function needOf(g, places = [], table = {}) {
  const d = describe(g, { results: new Map() }, places, forPlan(table));
  return { need: d.meaning || d.key, town: d.town || null };
}

function supportOf(d, ix, keep) {
  const { g, town, phrases } = d;
  const need = [...d.words, ...tokens(town)];
  return [
    isExisting(g) && "existing page",
    keep.has(g.id) && "signed prompt row",
    ix.signed.has(g.id) && "signed search", // signed by rule or by a person in approved/targets.json: one rule for both signatures (HEAD, 2026-12-23)
    phrases.some((p) => ix.kept.has(p)) && "kept phrase",
    volumeOf(g) > 0 && "volume",
    phrases.some((p) => { const k = searchKey(p, d.state); return ix.suggestions.some((s) => s.key === k || plain(s.raw).startsWith(p + " ") || (!!d.meaning && s.meaning === d.meaning && s.town === d.town)); }) && "suggestion",
    phrases.some((p) => ix.results.has(p)) && "results page", // a page that was read is data, also when its rows hold a domain and a title and no address
    phrases.some((p) => ix.console.has(p)) && "search console",
    d.words.length > 0 && ix.readRows.some((row) => need.every((w) => row.has(w))) && "business read",
    !!town && ix.townFacts.some((f) => plain(String(f.town).split(",")[0]) === town && String(f.source || "").trim()) && "town facts",
  ].filter(Boolean);
}

// A rival's domain, domain stem or name. A word the trade or a town itself uses (homes.com, realtor.com) is never a rival's name.
function rivalFinder(rivals, places, intents) {
  const trade = new Set([...Object.values(intents).flatMap((i) => [...(i.phrases || []), ...(i.cues || [])]), ...places.map((p) => p.city)].flatMap(tokens));
  const own = (name) => tokens(name).some((t) => !trade.has(t));
  const marks = rivals.map((r) => {
    const url = r.domain || (typeof r === "string" && r.includes(".") ? r : "");
    const domain = url ? domainOf(url) : "";
    const stem = plain(domain.split(".").at(-2) || "").replace(/ /g, "");
    const name = plain(typeof r === "string" && !r.includes(".") ? r : r.name);
    return { domain, stem: stem.length >= 4 && own(stem) ? stem : "", name: name && own(name) ? name : "" };
  });
  return (d) => {
    const raw = normQuery(d.g.primaryQuery);
    const words = plain(d.g.primaryQuery).split(" ").filter((w) => !d.town.split(" ").includes(w) && w !== splitPlace(d.label).code);
    return marks.find((m) => (m.domain && raw.includes(m.domain)) || (m.stem && (words.includes(m.stem) || words.join("") === m.stem)) || (m.name && (" " + words.join(" ") + " ").includes(" " + m.name + " ")));
  };
}

const sharedResults = (a, b) => [...a.urls].filter((u) => b.urls.has(u)).length;
// why two groups are one page, or null: one town, and the same meaning, the same words, or shared results with no clash of intent.
// byWords is false for an industry with no intents: there only shared results merge.
function samePage(a, b, byWords) {
  if (a.town !== b.town) return null;
  if (a.meaning && a.meaning === b.meaning) return "the words mean the same thing";
  if (byWords && a.key && a.key === b.key) return "the same words";
  if (a.intent && b.intent && a.intent !== b.intent) return null;
  const n = sharedResults(a, b);
  return n >= MIN_SHARED_RESULTS ? "the results pages share " + n + " pages" : null;
}

function leftOutOf(d, ix) {
  const primary = plain(d.g.primaryQuery);
  const unmeasured = ix.notMeasured.has(primary) ? primary : null;
  const dropped = d.phrases.find((p) => ix.dropped.has(p));
  const later = unmeasured || (!dropped && d.phrases.find((p) => ix.notMeasured.has(p)));
  if (later) return { kind: "unmeasured", reason: "not measured (" + ix.notMeasured.get(later) + ") and no other data stands behind it" };
  if (dropped) return { kind: "dropped", reason: "its phrase \"" + dropped + "\" was dropped (no source) and no other data stands behind it" };
  return { kind: "no-data", reason: "no data behind it: no kept phrase, volume, suggestion, results page, Search Console row, business read row or town fact" };
}

// The intents an audience's words ask for. The industry's audience words first; a short plural the business read writes ("real estate agents") matches
// none of them, so the sheet's own audience key decides then. No intent at all: the caller says so.
const KEY_INTENTS = { buy: ["buy", "agent"], sell: ["sell", "value", "agent"], recruit: ["join"] };
// "people who buy bread" are not home buyers: where the industry names what is bought and sold ("things"), buying or selling another thing asks for no
// intent. A verb with nothing after it, or only words that say when or how ("sell fast"), names no other thing.
const DEAL = /\b(?:buy|buying|purchase|purchasing|sell|selling)\b((?:\s+(?!(?:in|near|around|at|on|from|to|with|for|and|or|who|that|by|through|before|after)\b)[\p{L}\p{N}'-]+)*)/gu;
const NO_THING = /^(a|an|the|their|his|her|its|our|your|my|this|that|next|new|first|second|last|own|one|more|fast|faster|quickly|quick|now|soon|today|early|later|again|here|locally|online|directly|privately|year|month|week|spring|summer|fall|autumn|winter|time)$/;
function ofThisTrade(text, intents) {
  const things = Object.values(intents).flatMap((i) => i.things || []);
  if (!things.length) return text;
  return text.replace(DEAL, (all, object) => {
    const named = plain(object).split(" ").filter((w) => w && !NO_THING.test(w)).join(" ");
    return !named || things.some((x) => (" " + named + " ").includes(" " + x + " ")) ? all : " ";
  });
}
function intentsFor(who, intents) {
  const t = ofThisTrade(String(who || "").toLowerCase(), intents);
  const byWords = Object.keys(intents).filter((k) => (intents[k].audience || []).some((w) => new RegExp("\\b" + esc(w)).test(t)));
  return byWords.length ? byWords : (KEY_INTENTS[audienceKey(t)] || []).filter((k) => intents[k]);
}

function stopFor({ pages, leftOut, audience, places, intents, failed }) {
  const wanted = intentsFor(audience, intents);
  const counted = pages.filter((d) => !isUtility(d.g) && (!wanted.length || wanted.includes(d.intent)));
  if (counted.length >= MIN_AUDIENCE_PAGES) return null;
  const lacking = wanted.filter((k) => !counted.some((d) => d.intent === k));
  const missing = lacking.length ? lacking.map((k) => (failed ? "no results page for " + intents[k].label + ": " + failed + " captures failed" : "no data for " + intents[k].label + ": no kept phrase, volume, suggestion or results page"))
    : ["not enough pages with data behind them" + (failed ? ": " + failed + " captures failed" : "")];
  const asked = wanted.flatMap((k) => (places.length ? places : [null]).flatMap((place) => {
    const town = place ? plain(place.city) : "";
    if (counted.some((d) => d.intent === k && d.town === town)) return [];
    return (intents[k].phrases || []).slice(0, 2).map((p) => [p, town, place?.state].filter(Boolean).join(" ").toLowerCase());
  }));
  const already = leftOut.filter((x) => (x.kind === "no-data" || x.kind === "unmeasured") && (!wanted.length || wanted.includes(x.intent))).map((x) => normQuery(x.phrase));
  const searches = [...new Set([...already, ...asked])];
  const message = ["BLOCKED plan: " + counted.length + " supported page(s) for the first audience (" + (audience || "not named") + "), " + MIN_AUDIENCE_PAGES + " needed",
    ...missing, ...searches.map((s) => "search: " + s)].join("\n");
  return { message, missing, searches };
}

// The groups a plan (plan/sitemap.json) lists without a page of their own, each with its reason: the four plan gates and approve.mjs accept these and no
// others. path: the page a merged group went into (null: left out, no page at all). An entry with no reason, or merged into a group with no page, counts
// as not listed.
export function listedGroups(sm) {
  const out = new Map(), pageOf = (id) => (sm?.pages || []).find((p) => p.cluster === id);
  const said = (x) => !!x?.id && !!String(x.reason || "").trim();
  for (const x of sm?.leftOut || []) if (said(x)) out.set(x.id, { into: null, path: null });
  for (const x of sm?.merged || []) if (said(x) && pageOf(x.into)) out.set(x.id, { into: x.into, path: pageOf(x.into).path });
  return out;
}

// groups: targets.json clusters. data: {kept, dropped, notMeasured, suggestions, results, searchConsole, readRows, townFacts}, each optional.
// places: knownPlaces(business). intents: the industry file's "intents" (none: merge on shared results and same words only). rivals: [{domain, name}].
// audience: the first audience's words. served: every audience of the business read (none: there is no read, nothing is left out for the audience).
// unsure: the read is unsure of the second audience. keep: the ids of the groups a signed prompt-map row names. signed: the ids of the groups in the signed targets.
export function planFromData({ groups, data = {}, places = [], intents: table = {}, rivals = [], audience = "", served = [], unsure = false, keep = [], signed = [], gate = null, serviceOf = null }) {
  // the industry's table also holds needs only the phrase judgments use ("plan": false, job PHRASE-WORTH): they group, count and drop no page here
  const intents = forPlan(table);
  const ix = { ...dataIndex(data), signed: new Set(signed), suggestions: suggestionsOf(data.suggestions, places, intents) }, kept = new Set(keep), rival = rivalFinder(rivals, places, intents);
  const leftOut = [], merged = [], live = [];
  const read = (served || []).filter(Boolean), byIntent = Object.keys(intents).length > 0;
  const unmatched = byIntent ? [...new Set([audience, ...read].filter((w) => w && !intentsFor(w, intents).length))] : [];
  const wantedByRead = new Set(read.flatMap((w) => intentsFor(w, intents)));
  // when no intent matches the first audience, nobody can say which pages are not for it: none is marked
  const outside = (d) => read.length > 0 && !unmatched.includes(read[0]) && !!d.intent && !wantedByRead.has(d.intent);
  // an unsure second audience, or one no intent matches, may be the one a page is for: then nothing is left out, the pages are marked instead
  const narrow = !unsure && !read.some((w) => unmatched.includes(w));
  const out = (d, kind, reason) => leftOut.push({ id: d.g.id, phrase: d.g.primaryQuery, kind, reason, intent: d.intent });
  // gate (lib-plan-worth.mjs): what the worth check says of a group that would be a new page
  groups.forEach((g, at) => {
    const d = { ...describe(g, ix, places, intents), at, service: serviceOf ? serviceOf(g.primaryQuery) : null };
    d.protected = isUtility(g) || isExisting(g) || kept.has(g.id);
    d.support = supportOf(d, ix, kept);
    const worth = d.protected ? null : gate?.(g);
    if (worth?.carry && !d.support.length) d.support = [worth.carry];
    if (!d.protected && rival(d)) out(d, "rival", "a rival's name or domain is never a page");
    else if (!d.protected && narrow && outside(d)) out(d, "audience", "not for the audiences this business serves (" + read.join(", ") + ")");
    else if (worth?.kind) out(d, worth.kind, worth.reason);
    else if (!d.protected && !d.support.length) { const why = leftOutOf(d, ix); out(d, why.kind, why.reason); }
    else live.push(d);
  });
  // the page a group joins: an existing or protected one first, then one whose words name the town, then priority, volume and order
  const hosts = [], byWords = byIntent;
  // serviceOf (lib-plan-site-file.mjs homesOf): a service of the signed record keeps its page whatever its results page shares; what the home page is for ("") never goes into a service's page; any other search joins the page whose words are nearest
  const apart = (h, d) => (d.service ? h.service !== d.service : d.service === "" && !!h.service);
  const rank = (a, b) => b.protected - a.protected || Number(!!b.service) - Number(!!a.service) || (b.town && b.phrases[0].includes(b.town)) - (a.town && a.phrases[0].includes(a.town)) || (b.g.priority || 0) - (a.g.priority || 0) || volumeOf(b.g) - volumeOf(a.g) || a.at - b.at;
  for (const d of [...live].sort(rank)) {
    const fits = d.protected ? [] : hosts.filter((h) => !apart(h, d) && samePage(h, d, byWords));
    const host = (serviceOf ? fits.sort((x, y) => overlap(d.g.primaryQuery, y.g.primaryQuery) - overlap(d.g.primaryQuery, x.g.primaryQuery) || sharedResults(y, d) - sharedResults(x, d)) : fits)[0];
    if (!host) { hosts.push({ ...d, secondary: [] }); continue; }
    merged.push({ id: d.g.id, phrase: d.g.primaryQuery, into: host.g.id, reason: samePage(host, d, byWords) });
    host.secondary.push(...phrasesOf(d.g));
  }
  hosts.sort((a, b) => a.at - b.at);
  merged.sort((a, b) => groups.findIndex((g) => g.id === a.id) - groups.findIndex((g) => g.id === b.id));
  return {
    pages: hosts.map((h) => ({ ...h.g, support: h.support, dataIntent: h.intent, town: h.town, secondaryPhrases: [...new Set(h.secondary)].filter((p) => !phrasesOf(h.g).includes(p)), ...(outside(h) ? { audienceUnsure: true } : {}) })),
    leftOut, merged, unmatched,
    unmeasured: (data.notMeasured || []).map((x) => ({ phrase: x.phrase ?? x, why: x.why || "no source could measure it" })),
    blocked: stopFor({ pages: hosts, leftOut, audience, places, intents, failed: ix.failed }),
  };
}
