// lib-program-lines.mjs: the lines the program says itself on page 1, from the counts (the writer may not say how a business is found). Reads files only.
// programLines({ pewp, profile }) returns { whoComesUp, have, address, notRead, summary }, each a list of { text, values: [{ file, path, value }] } or null.
import fs from "node:fs";
import path from "node:path";
import { reportTopics } from "./lib-writer-check.mjs";
import { domainOf } from "./research-lib.mjs";
import { servicesWithNoPage } from "./lib-actions.mjs";

const RIVALS = "research/web-rivals.json", BUSINESS = "approved/business.json", SIGNED = "approved/competitors.json";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const val = (file, p, value) => ({ file, path: p, value });
const line = (text, ...values) => ({ text, values });
// a fact of page 1: the claim alone, and the number that proves that claim; no claim, no number
// detail: what follows the headline in one short sentence and does not repeat it (HEAD, 2026-12-23 10:02 AM)
const front = (fact, headline, value, label, detail = null) => ({ ...fact, headline: headline || null, figure: headline ? { value, label } : null, detail: headline ? detail : null });
const plain = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// "plumbing company" -> "plumbing", "roofing" stays; a word for a person ("plumber") is no kind of work and is left out
function tradeWords(kind) {
  const k = String(kind || "").trim(), base = k.replace(/\s+(services?|company|firm|business|contractors?|agency|studio)$/i, "");
  return base && (base !== k || /ing$/i.test(k)) ? base : "";
}

// the business's towns as approved, each once, with where it stands
function townsOf(business) {
  const found = new Map();
  (business.locations || []).forEach((l, i) => {
    for (const [p, said] of [["locations[" + i + "].name", l?.name], ...(l?.serviceArea || []).map((s, j) => ["locations[" + i + "].serviceArea[" + j + "]", s])]) {
      const city = String(said || "").split(",")[0].trim();
      if (city && !found.has(city.toLowerCase())) found.set(city.toLowerCase(), { city, value: val(BUSINESS, p, said) });
    }
  });
  return [...found.values()];
}

const signedRows = (read) => read(SIGNED)?.rows || [];
// only a rival of the approved list is named: by its own site when it has one, else by its name
const isSigned = (signed, firm) => signed.some((r) => (firm.domain ? !!r?.domain && domainOf(r.domain) === firm.domain : false) || plain(r?.name) === plain(firm.name));
const townOf = (business) => { const towns = townsOf(business), one = towns.length === 1 ? towns[0] : null; return { one, named: one ? "that named " + one.city : "that named a town you serve" }; };
// a US business gets "December 23", any other "23 December"
const dayOf = (date, business) => { const d = /^\d{4}-(\d\d)-(\d\d)/.exec(date || ""); if (!d) return ""; const day = Number(d[2]), month = MONTHS[d[1] - 1]; return business?.market?.country === "US" ? month + " " + day : day + " " + month; };
const count = (n) => Number(n).toLocaleString("en-US");
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const listed = (items) => (items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items.at(-1));

// who comes up, in one sentence: the client's own count, and the one firm that comes up most; a firm of showing.firms is named (HEAD, 7:57 AM)
function shortWho(read) {
  const s = read(RIVALS)?.showing;
  if (!(s?.searches > 0) || !Number.isInteger(s.ownSite)) return null;
  const business = read(BUSINESS) || {}, n = s.searches, day = dayOf(s.date, business), ran = " we ran" + (day ? " on " + day : "");
  const came = s.ownSite === 0 ? "in none of the " + n + " web searches" : s.ownSite === n ? "in all " + n + " web searches" : "in " + s.ownSite + " of the " + n + " web searches";
  let text = n === 1 ? "Your own website " + (s.ownSite ? "came up" : "did not come up") + " in the one web search" + ran : "Your own website came up " + came + ran;
  let label = (n === 1 ? "web search" : "web searches") + ran + ".";
  const values = [val(RIVALS, "showing.ownSite", s.ownSite), val(RIVALS, "showing.searches", n), ...(day ? [val(RIVALS, "showing.date", s.date)] : [])];
  // no search named a town: showing.firms counts town searches only, so the number is the signed rival's own, over all searches
  const town = s.townSearches > 0, rows = town ? [] : signedRows(read), k = rows.findIndex((r) => r?.name && r.searches > 0 && r.searchesOf > 0 && r.searchesOf === n), rival = rows[k];
  if (rival) {
    const came = " came up in " + rival.searches + " of the " + rival.searchesOf;
    text += "; " + rival.name + came;
    label += " " + rival.name + came + ".";
    values.push(...["name", "searches", "searchesOf"].map((key) => val(SIGNED, "rows[" + k + "]." + key, rival[key])));
  }
  const a = town && s.firms?.[0]?.searches > 0 ? s.firms[0] : null, b = town && s.named?.[0]?.searches > 0 ? s.named[0] : null;
  const top = a && b ? (b.searches > a.searches ? b : a) : a || b;
  if (top) {
    const list = top === a ? "firms" : "named", signedTop = top === a || isSigned(signedRows(read), top), { one, named } = townOf(business);
    const who = signedTop ? top.name : "one other firm", among = " of the " + s.townSearches + " " + named;
    const through = top === a ? "" : ", through a directory page";
    text += "; " + (top === a ? who + "'s" : who) + " came up in " + top.searches + among + through;
    label += " " + capital(who) + " came up in " + top.searches + among + through + ".";
    values.push(val(RIVALS, "showing." + list + "[0].searches", top.searches), ...(signedTop ? [val(RIVALS, "showing." + list + "[0].name", top.name)] : []),
      val(RIVALS, "showing.townSearches", s.townSearches), ...(one ? [one.value] : []));
  }
  // a business with a town: the searches that name it are the ones that count, his own site and the one that comes up most over the same searches (HEAD, 2026-12-23 9:55 AM)
  if (town && Number.isInteger(s.ownSiteTown)) {
    const { one, named } = townOf(business), own = s.ownSiteTown, m = s.townSearches, whose = top ? (top === a ? top.name + "'s" : isSigned(signedRows(read), top) ? top.name : "one other firm") : null, came = top ? " came up in " + top.searches + (top === a ? "" : ", through a directory page") : "";
    const vals = [val(RIVALS, "showing.ownSiteTown", own), ...values.filter((v) => !/^showing\.(ownSite|searches)$/.test(v.path)), ...(top ? [] : [val(RIVALS, "showing.townSearches", m), ...(one ? [one.value] : [])])];
    return front(line("Of the " + m + " web " + (m === 1 ? "search" : "searches") + ran + " " + named + ", your own website came up in " + (own === 0 ? "none" : own === m ? "all" : own) + (top ? "; " + whose + came : "") + ".", ...vals),
      own * 3 < m ? "Searches " + named.replace("named", "name") + (own ? " seldom" : " do not") + " show your website." : null, own + " of " + m, (m === 1 ? "web search" : "web searches") + ran + "." + (top ? " " + capital(whose) + came + "." : ""), top ? capital(whose) + " came up in " + top.searches + " of the " + m + (top === a ? "" : ", through a directory page") + "." : "We ran " + m + " of them" + (day ? " on " + day : "") + ".");
  }
  const headline = s.ownSite === 0 ? "Your own website did not come up in our web searches." : s.ownSite * 3 < n ? "Your own website came up in few of our web searches." : null;
  return front(line(capital(text) + ".", ...values), headline, s.ownSite + " of " + n, label, rival ? rival.name + " came up in " + rival.searches + " of the " + rival.searchesOf + "." : "We ran " + n + (day ? " on " + day : "") + ".");
}

function whoComesUp(read) {
  const s = read(RIVALS)?.showing;
  if (!(s?.searches > 0)) return null;
  // no search named a town: one plain sentence says it (HEAD, 2026-12-23 7:48 AM)
  if (!(s.townSearches > 0)) return [shortWho(read)].filter(Boolean);
  const business = read(BUSINESS) || {}, at = (key) => val(RIVALS, "showing." + key, s[key]), out = [];
  const trade = tradeWords(business.kind), day = dayOf(s.date, business);
  out.push(line("We ran " + s.searches + " web " + (s.searches === 1 ? "search" : "searches") + (trade ? " for " + trade + " work" : "") + (day ? " on " + day : "") + ".",
    at("searches"), ...(trade ? [val(BUSINESS, "kind", business.kind)] : []), ...(day ? [at("date")] : [])));
  if (Number.isInteger(s.ownSite)) {
    const came = s.ownSite === 0 ? "none of them" : s.ownSite === s.searches ? "all " + s.searches + " of them" : s.ownSite + " of them";
    out.push(line("Your own website came up in " + came + ".", at("ownSite"), at("searches")));
  }
  const signed = signedRows(read), { one, named } = townOf(business);
  // the listing is called Google's only when it is Google's
  const key = s.googleListing > 0 ? "googleListing" : s.listing > 0 ? "listing" : null;
  const who = key === "googleListing" ? "Your Google listing" : "A listing of your business";
  const firm = (s.firms || [])[0]?.searches > 0 ? s.firms[0] : null;
  let firmSite = null, firmValues = [];
  if (firm) {
    firmSite = firm.name + "'s own website";
    firmValues = [val(RIVALS, "showing.firms[0].searches", firm.searches), val(RIVALS, "showing.firms[0].name", firm.name)];
  }
  const values = [at("townSearches"), ...(key ? [at(key)] : []), ...firmValues, ...(one ? [one.value] : [])];
  const other = (s.named || [])[0]?.searches > 0 ? s.named[0] : null, before = !!(key || firmSite);
  if (key) out.push(line(who + " came up in " + s[key] + " of the " + s.townSearches + " " + named + (firmSite ? ", and " + firmSite + " in " + firm.searches : "") + ".", ...values));
  else if (firmSite) out.push(line("Of the " + s.townSearches + " searches " + named + ", " + firmSite + " came up in " + firm.searches + ".", ...values));
  // at most one more firm: one with no own site, known through its page on a directory
  if (other) {
    const signedName = isSigned(signed, other);
    const said = signedName ? other.name : firm ? "A second firm" : "One other firm";
    out.push(line(said + " came up in " + other.searches + " of the " + s.townSearches + (before ? "" : " searches " + named) + ", through a directory page.",
      val(RIVALS, "showing.named[0].searches", other.searches), at("townSearches"), ...(signedName ? [val(RIVALS, "showing.named[0].name", other.name)] : []), ...(one && !before ? [one.value] : [])));
  }
  return out;
}

// the first line of what he has going for him: his listing, when it comes up in at least a third of the searches that name his town
function have(read) {
  const s = read(RIVALS)?.showing, key = s?.googleListing > 0 ? "googleListing" : s?.listing > 0 ? "listing" : null;
  if (!key || !(s.townSearches > 0) || s[key] * 3 < s.townSearches) return null;
  const { one, named } = townOf(read(BUSINESS) || {});
  return [line((key === "googleListing" ? "Your Google listing" : "A listing of your business") + " came up in " + s[key] + " of the " + s.townSearches + " web searches " + named + ".", val(RIVALS, "showing." + key, s[key]), val(RIVALS, "showing.townSearches", s.townSearches), ...(one ? [one.value] : []))];
}

const pageName = (p) => { const s = String(p).replace(/index\.html?$/i, ""); return s === "/" || !s ? "the home page" : s; };

// the spellings of the address on the client's own pages, from the newest local day
function spellings(pewp, read) {
  let days = [];
  try { days = fs.readdirSync(path.join(pewp, "local")).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse(); } catch { /* no local day */ }
  const file = days.map((d) => "local/" + d + "/nap.json").find((f) => read(f));
  const said = (file && read(file).site?.addresses) || [];
  return said.length < 2 ? null : { file, said };
}

function address(found) {
  if (!found) return null;
  const { file, said } = found;
  return [line("Your own website writes your address in " + said.length + " ways.", val(file, "site.addresses", said)),
    ...said.map((a, i) => line(a.said + ": on " + listed(a.pages.map(pageName)) + ".", val(file, "site.addresses[" + i + "].said", a.said), val(file, "site.addresses[" + i + "].pages", a.pages)))];
}

// ---- the facts of the summary, each a full sentence with its headline and figure, or null (HEAD, 2026-12-23 7:41 to 7:57 AM)
// sites that link to the business: said only when the look-up finished and found none, with the rivals' counts beside it
// "cc-main-2026-aug-sep-oct" is the link data of August to October 2026
export const linkPeriod = (release) => { const m = /(\d{4})-([a-z]{3})(?:-[a-z]{3})*?(?:-([a-z]{3}))?$/i.exec(String(release || "")), full = (x) => x && MONTHS.find((n) => n.toLowerCase().startsWith(x.toLowerCase())); return !m || !full(m[2]) ? "" : " of " + full(m[2]) + (full(m[3]) ? " to " + full(m[3]) : "") + " " + m[1]; };
function links(read, profile) {
  const doc = read("authority.json"), step = (profile?.stations || []).flatMap((st) => st?.steps || []).find((sp) => sp?.id === "authority");
  if ((step && step.bucket !== "gathered") || !doc?.scan || !Array.isArray(doc.results) || doc.blocked) return null;
  const i = doc.results.findIndex((r) => r?.domain && domainOf(r.domain) === domainOf(doc.target)), me = doc.results[i], own = read(BUSINESS)?.domain;
  if (!me || (own && domainOf(own) !== domainOf(me.domain)) || (me.inGraph !== false && me.linkingDomains !== 0)) return null;
  const rivals = doc.results.map((r, j) => ({ r, j })).filter(({ r }) => r?.role === "competitor" && r.linkingDomains > 0);
  const n = rivals.map(({ r }) => r.linkingDomains), low = Math.min(...n), high = Math.max(...n);
  const have = !n.length ? "" : n.length === 1 ? "the one firm we looked up has " + count(low) : "the " + n.length + " firms we looked up have " + (low === high ? count(low) + " each" : "between " + count(low) + " and " + count(high));
  const said = (me.inGraph === false ? "Your site is not in the public link data" : "No site that links to yours is in the public link data") + linkPeriod(doc.release);
  return front(line(said + (have ? "; " + have : "") + ".",
    val("authority.json", "results[" + i + "].inGraph", me.inGraph), ...rivals.map(({ r, j }) => val("authority.json", "results[" + j + "].linkingDomains", r.linkingDomains))),
    // never a 0: a site that is not in the data was not counted (HEAD, 2026-12-23 9:55 AM); the number is the others'
    n.length ? said + "." : null, low === high ? count(low) : count(low) + " to " + count(high), "websites link to " + (n.length === 1 ? "the one firm we looked up." : "each of the " + n.length + " firms we looked up."), capital(have) + " websites linking to " + (n.length === 1 ? "it" : "them") + ".");
}

const LEADS = 500;   // a word typed this often in the days read opens the report
// words of what the business sells that no page of it holds (research.mjs writes them into bing.json); a number is always that of the very words beside it
// a shop sells things, it does no "work" (HEAD, 2026-12-23 9:43 AM); a repair, body or barber shop does
const isShop = (read) => { const k = String(read("approved/business.json")?.kind || ""); return /\b(shop|store|boutique|retailer|florist|bakery|e-?commerce)\b/i.test(k) && !/\b(repair|body|barber|service)\b/i.test(k); };
function words(read) {
  const file = "research/bing.json", b = read(file), rows = (key) => (Array.isArray(b?.[key]) ? b[key] : []);
  const area = (x) => String(x.area).replace("the United States", "the US");
  const about = (n) => "about " + count(Number(n.toPrecision(2)));
  const counted = (x, n) => n > 0 && x.days > 0 && x.area && x.pagesRead > 0;
  const word = rows("missingWords").map((x, i) => ({ x, i })).filter(({ x }) => x?.word && counted(x, x.impressionsWithTheWord)).sort((p, q) => q.x.impressionsWithTheWord - p.x.impressionsWithTheWord)[0];
  const absent = rows("notOnPages").map((x, i) => ({ x, i })).filter(({ x }) => x?.words && counted(x, x.impressions));   // only measured words stand under what people type
  const phrase = absent.filter(({ x }) => counted(x, x.impressions)).sort((p, q) => q.x.impressions - p.x.impressions)[0];
  const at = (key, row, fields) => fields.filter((k) => row.x[k] !== undefined).map((k) => val(file, key + "[" + row.i + "]." + k, row.x[k]));
  let fact = null;
  if (word) {
    const x = word.x;   // never a share: it would be a share of the phrases WE kept
    const pages = siteFacts(read).pagesChecked?.value === x.pagesRead ? "your " + x.pagesRead + " pages" : "the " + x.pagesRead + " pages of your website we read";
    const on = (x.engine || "Bing") + " in " + area(x);
    fact = line("People on " + on + ' typed "' + x.word + '" ' + about(x.impressionsWithTheWord) + " times in " + x.days + " days, by " + (x.engine || "Bing") + "'s estimate. The word is on none of " + pages + ".",
      ...at("missingWords", word, ["word", "impressionsWithTheWord", "days", "area", "pagesRead"]));
  } else if (absent.length) {
    const found = absent.slice(0, 3), one = found.length === 1 && !found[0].x.words.includes(" ");
    fact = line((one ? "The word " : "The words ") + listed(found.map(({ x }) => '"' + x.words + '"')) + (one ? " stands" : " stand") + " on none of the " + found[0].x.pagesRead + " pages of your website we read.",
      ...found.flatMap((row) => at("notOnPages", row, ["words"])), ...at("notOnPages", found[0], ["pagesRead"]));
  }
  if (!fact) return null;
  // the headline: a phrase with its own count, else the single word with its count
  const row = phrase || word;
  const few = row || absent[0];
  // under LEADS times typed (or with no count at all) the number of his pages is the proof, not the count, and the fact stands behind who comes up and the links (HEAD, 2026-12-23 8:19 AM)
  if (!row || (phrase ? row.x.impressions : row.x.impressionsWithTheWord) < LEADS) {
    const words = few.x.words || few.x.word, key = few.x.words ? "notOnPages" : "missingWords", own = at(key, few, [few.x.words ? "words" : "word", "pagesRead"]);
    return { ...front({ ...fact, values: [...fact.values, ...own.filter((v) => !fact.values.some((o) => o.path === v.path))] }, 'Your website never says "' + words + '".', "0 of " + few.x.pagesRead, 'pages of your website that say "' + words + '".', "It was typed " + about(few.x.words ? few.x.impressions : few.x.impressionsWithTheWord) + " times in " + few.x.days + " days on " + (few.x.engine || "Bing") + " in " + area(few.x) + ", by " + (few.x.engine || "Bing") + "'s estimate."), leads: false };
  }
  const x = row.x, said = phrase ? x.words : x.word;
  const own = phrase ? at("notOnPages", row, ["words", "impressions", "days", "area", "pagesRead"]) : [];
  return front({ ...fact, values: [...fact.values, ...own.filter((v) => !fact.values.some((o) => o.path === v.path))] }, 'People type "' + said + '". Your website never says it.', about(phrase ? x.impressions : x.impressionsWithTheWord),
    "times in " + x.days + " days on " + (x.engine || "Bing") + " in " + area(x) + ", by " + (x.engine || "Bing") + "'s estimate. The " + (said.includes(" ") ? "words stand" : "word stands") + " on none of the " + x.pagesRead + " pages of your website we read.", "It was typed " + about(phrase ? x.impressions : x.impressionsWithTheWord) + " times in " + x.days + " days on " + (x.engine || "Bing") + " in " + area(x) + ", by " + (x.engine || "Bing") + "'s estimate.");
}

const NUMBERS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
// "chimney cleaning, chimney repair" reads "chimney cleaning, repair"
const short = (names) => { const first = names[0].split(" ")[0] + " "; return names.length > 1 && names.every((n) => n.startsWith(first)) ? [names[0], ...names.slice(1).map((n) => n.slice(first.length))] : names; };

// services the plan gives a new page and that have no page of their own today
function services(read) {
  const plan = read("plan/site.json"), pages = Array.isArray(plan?.pages) ? plan.pages : [], known = plan?.business?.services || [];
  const has = new Set(pages.filter((p) => p?.kept === true && p.kind !== "home" && p.kind !== "legal").map((p) => p.service));
  if (!(siteFacts(read).pagesChecked?.value > 0) && !pages.some((p) => p?.kept === true)) return null;   // no page of a website was read: nothing is said to be missing on it
  const lacks = new Set(servicesWithNoPage(plan).filter((x) => !x.on).map((x) => x.name)), found = new Map();   // the same list as the plan rows (lib-actions.mjs)
  pages.forEach((p, i) => {
    const j = known.findIndex((s) => s?.id === p?.service);
    if (p?.kept === false && j >= 0 && !has.has(p.service) && lacks.has(known[j].name) && !found.has(p.service)) found.set(p.service, { name: known[j].name, values: [val("plan/site.json", "pages[" + i + "].service", p.service), val("plan/site.json", "business.services[" + j + "].name", known[j].name)] });
  });
  const all = [...found.values()], shown = all.slice(0, 4), n = all.length;
  if (!n) return null;
  const names = (list) => (n > shown.length ? list.join(", ") + " and " + (n - shown.length) + " more" : listed(list));
  return front(line(capital(names(shown.map((s) => s.name))) + (n === 1 ? " has no page of its own" : " have no page of their own") + " on your website.", ...shown.flatMap((s) => s.values)),
    (NUMBERS[n - 1] || String(n)) + (n === 1 ? " thing you sell has no page of its own." : " things you sell have no page of their own."), String(n), capital(names(short(shown.map((s) => s.name)))) + ".", "They are: ".slice(0, n === 1 ? 0 : undefined) + (n === 1 ? capital(shown[0].name) : names(short(shown.map((s) => s.name)))) + ".");
}

const siteFacts = (read) => read("report.json")?.questions?.[0]?.facts || {};
const factValue = (key, field, value) => val("report.json", "questions[0].facts." + key + "." + field, value);

// Google's own phone test of the home page (psi/<day>.json, the number report.json prints), only over its limit; our lab's numbers hang on how busy this computer was
function phone(pewp, read) {
  let days = [];
  try { days = fs.readdirSync(path.join(pewp, "psi")).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort(); } catch { /* no test */ }
  const file = days.length ? "psi/" + days.at(-1) : null, pages = (file && read(file)?.pages) || [];
  const home = (u) => { try { return new URL(u).pathname === "/"; } catch { return false; } };
  const i = pages.findIndex((p) => p?.strategy === "mobile" && home(p.url)), ms = pages[i]?.lcpMs;
  if (!(ms > 2500)) return null;
  const seconds = (ms / 1000).toFixed(1) + " s";
  return front(line("In Google's phone test, your home page took " + seconds + " to show its main content; the limit is 2.5 s.", val(file, "pages[" + i + "].lcpMs", ms)),
    "Your home page is slow on a phone.", seconds, "to show its main content in Google's phone test. The limit is 2.5 s.", "Its main content showed after " + seconds + " in Google's test; the limit is 2.5 s.");
}

// pages without a description or company details, with the pages the count rests on; none without is no fact here
function pagesShort(read) {
  const facts = siteFacts(read);
  const found = [["pagesWithoutDescription", "description", "no description for search results"], ["pagesWithoutStructuredData", "company details", "no company details that search engines can read"]]
    .map(([key, what, lack]) => ({ key, what, lack, f: facts[key] })).filter(({ f }) => f?.value > 0 && f.of > 0);
  if (!found.length) return null;
  const has = (f) => (f.value === 1 ? " has " : " have "), alone = ({ f, lack }) => f.value + " of the " + f.of + " pages we read" + has(f) + lack;
  const [a, b] = found;
  const text = !b ? alone(a) : a.f.of === b.f.of ? "Of the " + a.f.of + " pages we read, " + a.f.value + has(a.f) + a.lack + " and " + b.f.value + has(b.f) + b.lack : alone(a) + ", and " + alone(b);
  // the claim is made only of all the pages, or of most of them
  const claim = ({ f, what }) => (f.value === f.of ? (what === "description" ? "Search engines get no description of your pages." : "Search engines get no company details from your pages.") : f.value * 2 > f.of ? "Most of your pages give search engines no " + what + "." : null);
  const lead = found.find(claim);
  return front(line(text + ".", ...found.flatMap(({ key, f }) => [factValue(key, "value", f.value), factValue(key, "of", f.of)])),
    lead && claim(lead), lead && lead.f.value + " of " + lead.f.of, "pages we read have none.", capital(text) + ".");
}

function twoSpellings(found, read) {
  if (!found) return null;
  const { file, said } = found, on = new Set(said.flatMap((a) => a.pages)).size, total = read(file).site.pages, ways = "Your website writes your address in " + said.length + " ways";
  return front(line(ways + ": " + listed(said.map((a) => '"' + a.said + '"')) + ".", ...said.map((a, i) => val(file, "site.addresses[" + i + "].said", a.said)), ...(total ? [val(file, "site.pages", total)] : [])),
    ways + ".", String(said.length), "spellings, on " + on + (total ? " of " + total : "") + " pages.", listed(said.map((a) => '"' + a.said + '"')) + ".");
}

// the first three that hold something, in this order
function summary(pewp, read, profile, found) {
  const typed = words(read), late = typed?.leads === false;
  if (typed) delete typed.leads;
  if (read(RIVALS)?.showing?.townSearches > 0) { const facts = [shortWho(read), services(read), links(read, profile), phone(pewp, read), pagesShort(read), twoSpellings(found, read)].filter(Boolean); return facts.length ? facts.slice(0, 3) : null; }   // a town: the town leads, and the count of the whole country stands further back in the report
  const facts = [late ? null : typed, shortWho(read), links(read, profile), late ? typed : null, services(read), phone(pewp, read), pagesShort(read), twoSpellings(found, read)].filter(Boolean);
  return facts.length ? facts.slice(0, 3) : null;
}

// each topic of the report as the owner of the business would call it
const NOT_HELD = { site: "a check of the pages of your website", search: "where you rank on Google and Bing", demand: "how often people search for each kind of work you do", assistants: "what chat assistants answer about businesses like yours", local: "how your business shows on the map near you", rivals: "a comparison with other firms", standing: "what your social profiles or ads show", reviews: "your review ratings" };

function notRead(pewp, profile, read) {
  if (!profile?.stations?.length) return null;
  const left = reportTopics(pewp, profile).left.filter((x) => NOT_HELD[x.topic]);
  if (!left.length) return null;
  const values = left.flatMap((x) => { const i = profile.stations.findIndex((st) => st?.id === x.topic); return i < 0 ? [] : [val("profile.json", "stations[" + i + "].id", x.topic)]; });
  return [line("This report does not hold: " + listed(left.map((x) => (isShop(read) ? NOT_HELD[x.topic].replace("each kind of work you do", "each thing you sell") : NOT_HELD[x.topic]))) + ".", ...values)];
}

export function programLines({ pewp, profile }) {
  const files = new Map();
  const read = (file) => { if (!files.has(file)) { let j = null; try { j = JSON.parse(fs.readFileSync(path.join(pewp, file), "utf8").replace(/^\uFEFF/, "")); } catch { /* none */ } files.set(file, j); } return files.get(file); };
  const found = spellings(pewp, read);
  return { whoComesUp: whoComesUp(read), have: have(read), address: address(found), notRead: notRead(pewp, profile, read), summary: summary(pewp, read, profile, found) };
}
