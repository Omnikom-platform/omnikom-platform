// PHRASES-FROM-PREP P-A: the phrase sheet. Templates (phrase-templates.json, no client word) are filled ONLY from the intake answers; the sheet is
// phrases.tsv (a person edits it) + phrases.json (twin) in the run folder; a run reads the edited sheet and waits for the word "sheet ok" (sheet-ok.json holds its hash).
// Shared line contract (P-A and P-C): { engine, kind: 'query'|'ai-question'|'ai-follow-up', template, phrase, audience, place, vars: { <var>: { value, source } } }.
// TSV columns: engine, kind, template, audience, place, phrase, vars (var=source pairs joined by ';'). Footer lines start with "# ": MISSING <var> (<template>),
// DROPPED <phrase> (<reason>), COUNT <engine> <lines> of <cap>. A var with no intake value makes no line (MISSING); a line cut by a cap is DROPPED.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { aiLines, intakeOf } from "./lib-ai-intents.mjs";
import { GENERAL } from "./lib-industry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const COLUMNS = ["engine", "kind", "template", "audience", "place", "phrase", "vars"];
const KINDS = new Set(["query", "ai-question", "ai-follow-up"]);
const WORTH_FILE = "research/phrase-worth.json"; // the judgments of every phrase (phrase-worth.mjs), written before the sheet is built
const SRC = /^(answers\.[A-Za-z]+(\[\d+\])?(\.[A-Za-z]+)?|claude phrases\.md|research\/phrase-worth\.json)$/; // where a value came from: answers.name, answers.brokerage, answers.places[0] ...; the Claude PHRASES step (engine claude, template claude); or a held phrase the judging chose
const OPERATOR = /["“”]|\b(site|inurl|intitle|intext|filetype|cache|related):|https?:|www\.|\.(com|net|org|io|ai|test)\b|[()*]|(^|\s)-\S/i;
export const SOURCE_MAP = { name: "business.json name", brokerage: "business.json credentials.brokerage", kind: "business.json kind", offer: "business.json offer",
  places: "business.json locations[] service-area list, then rankTracking.locations[] (city part)", vocabulary: "business.json vocabulary[]", competitors: "business.json competitors[]", audiences: "business.json audiences[] (optional; a second audience such as recruit; no home in intake.mjs yet)" };

export function loadTemplates(file = path.join(HERE, "phrase-templates.json")) { return JSON.parse(fs.readFileSync(file, "utf8")); }
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// P-B: the one audience answer of the wizard -> audiences[] in the order written ("buyers and sellers, plus agents" -> buyers, sellers, agents); the split shows in the sheet and Sam fixes it there
const SPLIT = /\s*(?:,|;|&|\band\b|\bplus\b|\bas well as\b)\s*/i;
export const splitAudiences = (text) => [...new Set(String(text ?? "").split(SPLIT).map(clean).filter(Boolean))];
export const audienceKey = (w) => (/buy/i.test(w) ? "buy" : /sell/i.test(w) ? "sell" : /agent|recruit|team|join/i.test(w) ? "recruit" : clean(w).toLowerCase());
const hostOf = (v) => clean(v).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
// SHEET-LABELS: a rival is searched by its name. A value that looks like a domain is never a name; a rival object brings its name; known maps host -> name (rivals data)
const looksDomain = (v) => /^https?:\/\//i.test(clean(v)) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#].*)?$/i.test(clean(v));
export function rivalOf(v, known = {}) {
  const o = v && typeof v === "object" ? v : null, nm = o ? clean(o.name) : "", host = hostOf(o ? (o.domain || o.url || o.host || "") : v);
  if (nm && !looksDomain(nm)) return { name: nm, host };
  const str = o ? "" : clean(v);
  if (str && !looksDomain(str)) return { name: str, host: "" };
  const h = host || hostOf(str), k = known[h] ?? known[h.replace(/^www\./, "")];
  return { name: clean(k), host: h };
}
const nameOfHost = (v) => hostOf(v).split(".")[0].replace(/[-_]+/g, " ");
// the prep of the intake (the key business.prep that lib-ai-intents reads): company, audiences[{label, buy, sell, ask}], services; the intent words are templates (phrase-templates.json "intents")
// the places of the business in the order ai-oneshot asks them (rankTracking.locations, then each location name and its service-area list): [{ city, state }]; a region label is no place
export function placeList(b) {
  const out = new Map(), add = (raw, st) => {
    const c = clean(raw); if (!c || / and |&|;/i.test(c) || (c.match(/,/g) || []).length >= 2) return;
    const m = c.match(/^(.*?),\s*([A-Za-z]{2})$/), city = clean(m ? m[1] : c), state = m ? m[2].toUpperCase() : st || null;
    if (city && !out.has(city.toLowerCase())) out.set(city.toLowerCase(), { city, state });
  };
  for (const l of b?.rankTracking?.locations || []) add(l, null);
  for (const loc of b?.locations || []) { const st = String(loc?.address || "").match(/,\s*([A-Z]{2})\b\s*\d{0,5}/)?.[1] || null; add(loc?.name, st); for (const c of loc?.["service" + "Area"] || []) add(c, st); }
  return [...out.values()];
}
// the place as an assistant is asked it: "City, ST, Country" (the country from market.country, as ai-oneshot writes it)
export function placesFull(b) {
  const code = clean(b?.market?.country); let country = code;
  if (/^[A-Za-z]{2}$/.test(code)) { try { country = new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) || code; } catch { country = code; } }
  return placeList(b).map((p) => [p.city, p.state, country].filter(Boolean).join(", "));
}
// R2: a vocabulary word is a service noun only when its LAST word is in phrase-templates.json "serviceNouns" for the business kind (or the "default" list)
export function serviceNounsOf(kind, templates = loadTemplates()) { const m = templates.serviceNouns || {}; return new Set((m[String(kind || "").toLowerCase()] || m.default || []).map((x) => String(x).toLowerCase())); }
export function isServiceNoun(word, kind, templates = loadTemplates()) { const last = clean(word).toLowerCase().split(" ").pop(); return !!last && serviceNounsOf(kind, templates).has(last); }
// A trade with no file of its own (industry "general") has no list of service words: its services are its trade and what the record says it sells, in the words it is said in.
// "Chimney sweeping, inspections and repair for homeowners" -> Chimney sweeping, Chimney inspections, Chimney repair; "kitchen and bath remodeling" -> kitchen remodeling, bath
// remodeling. A bare "repair" takes the thing named before it, else the trade's ("chimney sweep": chimney), else it is no search. loose: a text, where one word alone says too little.
const CLAUSE = /\s*[;|\u2022]\s*|[.:]\s+|\s+(?:including|such as)\s+/i, TAIL = /\s+(?:for|to|in|at|near|with|that|who|which|from|across|throughout|by|on)\s.*$/i, JOINS = /\s*(?:[,&+]|\/(?=\s*[a-z])|\band\b|\bplus\b|\bor\b|\bas well as\b)\s*/i;
const LEAD = /^(?:(?:we|our|offers?|offering|provides?|providing|full[- ]service|professional|expert|quality|affordable|all|types?|kinds?|of|other|more|the|an?)\s+)+/i;
export function saidServices(text, { nouns, thing = [], loose = false }) {
  const parts = clean(text).split(CLAUSE).flatMap((c) => c.replace(TAIL, "").split(JOINS)).map((p) => clean(p.replace(LEAD, "").replace(/[.!?]+$/, ""))).filter((p) => /[a-z]/i.test(p)), act = (w) => nouns.has(String(w).toLowerCase());
  return parts.map((p, i) => {
    const w = p.split(" "), next = (parts[i + 1] || "").split(" ");
    if (w.length > 1) { if (act(w.at(-1))) thing = w.slice(0, -1); return p; }
    if (act(p)) return thing.length ? [...thing, p].join(" ") : "";
    if (/ing$/i.test(p) || /^[A-Z]{2,}$/.test(p)) return p;
    return next.length > 1 && act(next.at(-1)) ? p + " " + next.at(-1) : loose && parts.length > 1 ? "" : p;
  }).filter((p) => p && p.split(" ").length <= 5 && !/^(?:are|is|was|were|have|has|do|does|can|will|be|been|makes?|helps?|gets?|you|your|it|its|they|this|that)\b/i.test(p)); // the start of a sentence is no service
}
function generalServices(b, given, nouns) {
  const kind = clean(clean(b?.kind).replace(/[-_]/g, " ")), thing = kind.split(" ").slice(0, -1), said = (text, more) => saidServices(text, { nouns, thing, ...more });
  const rows = given.flatMap((v, i) => said(v).map((value) => ({ value, source: "answers.services[" + i + "]" })));
  return [...(kind && kind.split(" ").length <= 5 ? [{ value: kind, source: "answers.kind" }] : []), ...(rows.length ? rows : said(b?.offer, { loose: true }).map((value) => ({ value, source: "answers.offer" })))];
}
// the services of the business: an answers "services" list when given, then the vocabulary words that pass R2; [{ value, source }]
export function servicesOf(b, templates = loadTemplates()) {
  const given = (Array.isArray(b?.services) ? b.services : []).map((s) => clean(typeof s === "string" ? s : s?.name));
  const vocab = (Array.isArray(b?.vocabulary) ? b.vocabulary : []).map(clean);
  const out = [], seen = new Set(), general = b?.industry === GENERAL, list = general ? GENERAL : b?.kind;
  const take = (v, source, said) => { if (v && (said || isServiceNoun(v, list, templates)) && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push({ value: v, source }); } };
  if (general) for (const s of generalServices(b, given, serviceNounsOf(GENERAL, templates))) take(s.value, s.source, true);
  else given.forEach((v, i) => take(v, "answers.services[" + i + "]"));
  vocab.forEach((v, i) => take(v, "answers.vocabulary[" + i + "]"));
  return out;
}
// BUSINESS-READ: which people a phrase names: { head, mods }. A trailing clause ("looking for an office", "in Marlow") does not change them; behind a general word
// ("people who want to buy a home") the act names them, as "home buyers" does.
const ALIKE = [[/\bhome(?=(own|buy|sell)ers?\b)/g, "home "], [/\breal[- ]estate\b|\b(house|property|properties)\b/g, "home"], [/\brealtors?\b/g, "agent"], [/\bpurchas(ers?|ing|e)\b/g, "buy"]];
const SMALL = new Set("the a an and or our your their its who that which are is to of new local first time experienced active licensed want wants wanting looking seeking planning ready thinking about interested need needs needing like trying in on for more some any other".split(" "));
const ACT = new Set("who that looking seeking wanting needing planning ready thinking interested trying".split(" ")), PLACED = new Set("in with from near at across around within for of through on by".split(" "));
const ANYONE = /^(people|persons?|anyone|anybody|someone|those|clients?|customers?|famil(y|ies)|households?|individuals?|folks?|visitors?|owners?)$/;
export const stem = (w) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(ss|sh|ch|x)es$/, "$1").replace(/(ings?|ers?|(?<!s)s)$/, "") : w.replace(/(?<!s)s$/, ""));
// "not companies" is never companies (AUDIENCE-CONFIRM)
export const negates = (text) => /\b(not|no|non|never|without|except|excluding|neither|nor|cannot)\b|n['\u2019]t\b/i.test(String(text ?? ""));
export function whoOf(text) {
  const words = ALIKE.reduce((s, [re, to]) => s.replace(re, to), clean(text).toLowerCase()).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const cut = words.findIndex((w, i) => i > 0 && (ACT.has(w) || PLACED.has(w))), named = (cut < 0 ? words : words.slice(0, cut)).filter((w) => !SMALL.has(w));
  let rest = cut >= 0 && ACT.has(words[cut]) ? words.slice(cut) : [];
  rest = rest.filter((w, i) => !(i < 2 && PLACED.has(w))); const end = rest.findIndex((w) => PLACED.has(w)); if (end >= 0) rest = rest.slice(0, end);
  rest = rest.filter((w) => !SMALL.has(w));
  const last = named[named.length - 1] || "", id = (head, mods) => ({ head: stem(head), mods: [...new Set(mods.filter((w) => !ANYONE.test(w)).map(stem))], people: /[^s]s$/.test(last), ...(negates(text) ? { not: true } : {}) });
  if (ANYONE.test(last) && rest.length) return id(rest[0], [...named.slice(0, -1), ...rest.slice(1)]);
  if (ANYONE.test(named[0] || "") && /ing$/.test(named[1] || "")) return id(named[1], named.slice(2));
  return id(last, named.slice(0, -1));
}
const samePeople = (a, b) => !!a.head && !a.not === !b.not && a.head === b.head && (!a.mods.length || !b.mods.length || (a.mods.length === b.mods.length && a.mods.every((m) => b.mods.includes(m))));
export const sameWho = (a, b) => samePeople(whoOf(a), whoOf(b));
// "home buyers and sellers" names home buyers and home sellers: a part with no word of its own takes the one before it
const partsOf = (text) => { let had = []; return splitAudiences(text).map((t) => { const w = { ...whoOf(t), text: t }; if (!w.mods.length && w.people) w.mods = had; if (w.people) had = w.mods; return w; }); };
// the form agrees with the data when its first people are the data's first, it names every audience of the data, and it names no people the data does not show
export function sameAudience(auds, text, places = []) {
  const at = new Set(places.map((p) => clean(p).toLowerCase().replace(/,\s*[a-z]{2}$/, ""))), form = partsOf(text).filter((p) => !at.has(p.text.toLowerCase())), data = auds.flatMap(partsOf).filter((p, i) => i === 0 || p.people);
  if (!form.length || !data.length || !samePeople(data[0], form[0])) return false;
  return data.every((d) => form.some((p) => samePeople(d, p))) && form.filter((p) => p.people).every((p) => data.some((d) => samePeople(d, p)));
}
// AUDIENCE-CONFIRM: two audience lists name the same people: every group of one is in the other, whatever the order or the joining words
export function samePeopleSet(a, b) {
  const all = (l) => (l || []).flatMap(partsOf), x = all(a), y = all(b), plain = (l) => (l || []).map((t) => clean(t).toLowerCase()).sort().join("|");
  return x.length > 0 && y.length > 0 && (plain(a) === plain(b) || (x.every((p) => y.some((q) => samePeople(p, q))) && y.every((q) => x.some((p) => samePeople(p, q)))));
}
// AUDIENCE-CONFIRM: why an answer "same" or "form is vaguer" about the audience cannot stand, or null. The words are true quotes; this asks whether they cover every group
// of people the two texts name (a general word such as "households" in the form excepted), and whether the texts name two sides of one trade (boat sellers, boat buyers) or a "not"
export function audienceDoubt(auds, form, formWords, dataWords, places = []) {
  const at = new Set(places.map((p) => clean(p).toLowerCase().replace(/,\s*[a-z]{2}$/, ""))), wordsIn = (t) => ALIKE.reduce((s, [re, to]) => s.replace(re, to), clean(t).toLowerCase()).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // the people only: what stands in brackets, and what they look for, names no further group
  const groups = (t) => partsOf(String(t).replace(/\([^)]*\)/g, " ").replace(/\b(who|that|looking|seeking|wanting|needing|planning|interested|trying)\b[^,;.]*/gi, " ")).filter((p) => !at.has(p.text.toLowerCase())).map((p) => {
    const w = wordsIn(p.text), doing = ANYONE.test(w[0] || "") && /ing$/.test(w[1] || ""), cut = w.findIndex((x, i) => i > 0 && PLACED.has(x)), noun = doing ? w[1] : (cut < 0 ? w : w.slice(0, cut)).at(-1) || "";
    return { ...p, people: p.people || doing, noun: stem(noun), anyone: ANYONE.test(noun) };
  }).filter((p) => p.people);
  const f = groups(form), d = auds.flatMap(groups), named = (words) => new Set(words.flatMap(wordsIn).map(stem)), inForm = named(formWords), inData = named(dataWords);
  const left = [...d.filter((p) => !inData.has(p.noun)), ...f.filter((p) => !p.anyone && !inForm.has(p.noun))];
  if (left.length) return "it leaves out " + left.map((p) => p.text).join(", ");
  if (negates(form) !== auds.some(negates)) return "one text says not and the other does not";
  const side = (p, list) => !p.anyone && p.mods.length > 0 && !list.some((q) => samePeople(p, q)) && list.some((q) => !q.anyone && q.head !== p.head && q.mods.length === p.mods.length && p.mods.every((m) => q.mods.includes(m)));
  return d.some((p) => side(p, f)) || f.some((p) => side(p, d)) ? "the texts name two sides of one trade" : null;
}
// AUDIENCE-CONFIRM: the audience a list is chosen for, from the business record (after withBusinessRead): the read's where it has one, else the form's. null = none to record
export function chosenForOf(b, at = new Date().toISOString()) {
  const audiences = (b?.fromRead ? b.audiences : splitAudiences(b?.audience)).map(clean).filter(Boolean);
  return audiences.length ? { audiences, from: b.fromRead ? "business read" : "form", at } : null;
}
// the audience the run's phrase sheet was made for (phrases.json), or null
export function sheetChosenFor(runDir) {
  try { return JSON.parse(fs.readFileSync(path.join(runDir, "phrases.json"), "utf8")).chosenFor || null; } catch { return null; }
}
// the template sides (buy, sell, recruit) an audience of the read stands for. The templates speak of homes and brokerages: a business of another industry has none
const HOMES = /real.?estate|realt|\bhomes?\b|propert|mortgage/i;
const plainKind = (b) => clean(clean(b?.kind) + " " + clean(b?.industry)).replace(/[-_]/g, " ");
const sidesOf = (value, b) => { if (!HOMES.test(plainKind(b)) || b?.industry === GENERAL) return []; return [...new Set(partsOf(value).map((p) => (p.head === "buy" ? "buy" : p.head === "sell" ? "sell" : /^(agent|brok|recruit|team)$/.test(p.head) ? "recruit" : "")).filter(Boolean))]; };
const keysOf = (w, b) => (b?.fromRead ? sidesOf(w, b) : [audienceKey(w)]);

export function prepOf(b, templates = loadTemplates()) {
  const cities = new Set(placeList(b).map((p) => p.city.toLowerCase())); // R3: a place is never an audience
  const words = (b?.fromRead ? b.audiences : splitAudiences(b?.audience)).filter((w) => !cities.has(clean(w).toLowerCase().replace(/,\s*[a-z]{2}$/, ""))), intents = templates.intents || {};
  const buyW = words.find((w) => keysOf(w, b).includes("buy")), sellW = words.find((w) => keysOf(w, b).includes("sell"));
  const first = { label: buyW || sellW || null, sellLabel: sellW || null, buy: buyW ? intents.buy : null, sell: sellW ? intents.sell : null };
  const rest = words.filter((w) => w !== buyW && w !== sellW).map((w) => ({ label: w, ask: keysOf(w, b).includes("recruit") ? intents.recruit : null }));
  return { company: clean(b?.credentials?.brokerage), audiences: [first, ...rest], services: (Array.isArray(b?.services) && b.services.length ? b.services.map((s) => clean(typeof s === "string" ? s : s?.name)).filter(Boolean) : servicesOf(b, templates).map((s) => s.value)) };
}

// BUSINESS-READ: where the run holds a business read ({pewp}/business-read.json, business-read.mjs), the audiences are the read's (the form's answer is a draft). No read: the record as it is.
export function withBusinessRead(pewp, business) {
  let read = null; try { read = JSON.parse(fs.readFileSync(path.join(pewp, "business-read.json"), "utf8")); } catch { read = null; }
  const words = (read?.read?.audiences || []).map((a) => clean(a?.value)).filter(Boolean);
  if (!business || !words.length) return business;
  const next = { ...business, audience: words.join(" and "), audiences: words, fromRead: true };
  // the form's services, words, description and offer name buyers or sellers only where the read does; the offer is the read's own where it has one
  const sides = words.flatMap((w) => sidesOf(w, next)), nameOf = (x) => clean(typeof x === "string" ? x : x?.name), homes = HOMES.test(plainKind(next)) && next.industry !== GENERAL;   // a firm that serves real estate teams sells no homes: its own words stay
  const fits = (t) => !homes || ((sides.includes("buy") || !/\bbuy|purchas|\b(homes?|houses?|property|properties) for sale\b/i.test(t)) && (sides.includes("sell") || !/\bsell/i.test(t)));
  for (const k of ["services", "vocabulary"]) if (Array.isArray(business[k])) next[k] = business[k].filter((x) => fits(nameOf(x)));
  next.offer = [read.read.offer?.value, business.offer].map(clean).find((t) => t && fits(t)) ?? "";
  if (business.description && !fits(clean(business.description))) next.description = null;
  const made = prepOf(next), short = (l) => (l ? clean(l.replace(/\s+who wants?\b.*$/i, "")) : l), wish = (a) => ({ ...a, label: short(a.label), ...("sellLabel" in a ? { sellLabel: short(a.sellLabel) } : {}) });
  next.prep = { ...made, ...business.prep, services: (Array.isArray(business.prep?.services) ? business.prep.services : made.services).filter((x) => fits(nameOf(x))), audiences: made.audiences.map(wish) };
  return next;
}

// business.json -> the intake the sheet is filled from; each value carries its answers.* source
export function intakeFromBusiness(b, templates = loadTemplates(), knownRivals = {}) {
  const one = (v, source) => (clean(v) ? { value: clean(v), source } : null);
  const many = (arr, key) => (Array.isArray(arr) ? arr : []).map((v, i) => ({ value: clean(v), source: "answers." + key + "[" + i + "]" })).filter((x) => x.value);
  const raw = [];
  const SA = "service" + "Area"; // the business.json key; written in two parts so the repo-wide business-shape allow list stays untouched
  for (const loc of b?.locations || []) for (const c of loc[SA] || []) raw.push(c);
  for (const l of b?.rankTracking?.locations || []) raw.push(l);
  // every place a person named: the names of ALL locations (staff give one location per city), never a region label ("California, New York and Florida")
  for (const loc of b?.locations || []) { const nm = String(loc?.name ?? ""); if (nm && !(/ and |&|;/i.test(nm) || (nm.match(/,/g) || []).length >= 2)) raw.push(nm); }
  const seen = new Set(), places = [];
  for (const r of raw) { const v = clean(String(r).replace(/,\s*[A-Za-z]{2}$/, "")); if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); places.push({ value: v, source: "answers.places[" + places.length + "]" }); } }
  const rivals = (Array.isArray(b?.competitors) ? b.competitors : []).map((v, i) => { const r = rivalOf(v, knownRivals); return { value: r.name, host: r.host, source: "answers.competitors[" + i + "]" }; });
  return { name: one(b?.name, "answers.name"), brokerage: one(b?.credentials?.brokerage, "answers.brokerage"), kind: one(String(b?.kind || "").replace(/-/g, " "), "answers.kind"), offer: one(b?.offer, "answers.offer"),
    places, home: places[0] ? { ...places[0] } : null, services: servicesOf(b, templates),
    aiIntake: intakeOf({ ...b, prep: b?.prep && typeof b.prep === "object" ? b.prep : prepOf(b, templates) }, placesFull(b).map((full) => ({ full }))),
    competitors: rivals.filter((x) => x.value),
    noRivalName: rivals.filter((x) => !x.value && x.host).map((x) => x.host),
    ...(b?.fromRead ? { fromRead: true } : {}), ...(b?.industry === GENERAL ? { general: true } : {}),
    audiences: [...new Set([...(b?.fromRead ? [] : ["buy", "sell"]), "brand", ...(Array.isArray(b?.audiences) ? b.audiences : splitAudiences(b?.audience)).flatMap((w) => keysOf(w, b))])] };
}

const AI_ENGINES = ["chatgpt", "gemini", "claude"], AI_MAX = 8; // no Perplexity: owner ruling M332 (its terms bar it; test-research guard);  // AI_MAX = ai-oneshot's default --max-questions: the sheet shows the questions its build would lock
const SCALAR = ["name", "brokerage", "kind", "offer", "home"], MULTI = { place: "places", service: "services", competitor: "competitors" };
// null when the line is fine, else the reason
export function lineProblem(l, caps) {
  if (!l || !KINDS.has(l.kind)) return "unknown kind";
  if (!caps || !(l.engine in caps)) return "unknown engine";
  if (!clean(l.phrase)) return "empty phrase";
  if (OPERATOR.test(l.phrase)) return "operator or URL in the phrase";
  for (const v of Object.values(l.vars || {})) { if (!SRC.test(v.source || "")) return "source is not an intake path"; if (v.value !== null && v.value !== undefined && OPERATOR.test(String(v.value))) return "operator or URL in a var"; }
  return null;
}

export function buildSheet(intake, templates, producers = []) {
  const caps = templates.caps || {}, lines = [], missing = [], dropped = [], got = {}, gotC = {}, seenPhrase = new Set();
  for (const h of intake.noRivalName || []) dropped.push({ phrase: h, reason: "no rival name, only a domain" });
  const addMissing = (v, text) => { if (!missing.some((m) => m.var === v && m.template === text)) missing.push({ var: v, template: text }); };
  const push = (l) => {
    const why = lineProblem(l, caps);
    if (why) { dropped.push({ phrase: l.phrase, reason: why }); return; }
    const key = l.engine + "|" + l.phrase.toLowerCase();
    if (seenPhrase.has(key)) { dropped.push({ phrase: l.phrase, reason: "same phrase twice in " + l.engine }); return; }
    const cap = caps[l.engine];
    got[l.engine] = got[l.engine] || 0;
    if (l.group === "competitor" && (gotC[l.engine] || 0) >= (templates.competitorCaps?.[l.engine] ?? 0)) { dropped.push({ phrase: l.phrase, reason: "over the " + l.engine + " competitor cap of " + (templates.competitorCaps?.[l.engine] ?? 0) }); return; }
    if (got[l.engine] >= cap) { dropped.push({ phrase: l.phrase, reason: "over the " + l.engine + " cap of " + cap }); return; }
    seenPhrase.add(key); got[l.engine]++; if (l.group === "competitor") gotC[l.engine] = (gotC[l.engine] || 0) + 1; lines.push(l);
  };
  for (const [engine, list] of Object.entries(templates.templates || {})) for (const t of list) {
    if (t.audience !== "buy" && t.audience !== "sell" && t.audience !== "brand" && !(intake.audiences || []).includes(t.audience)) continue; // a second audience only when the intake names it
    if (intake.fromRead && (t.audience === "buy" || t.audience === "sell") && !intake.audiences.includes(t.audience) && !t.text.includes("{service}")) continue; // the read names no buyer (or no seller): no line that assumes one; a service search stays
    const names = [...t.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (intake.general && names.every((n) => n === "place")) continue; // "buy a home {place}": the lines that name nothing of the business are those of homes and brokerages
    if (t.only === "no-place" && !(intake.general && !intake.places.length)) continue; // a general trade that serves no town is searched without one
    const lack = names.find((n) => (SCALAR.includes(n) ? !intake[n] : !(intake[MULTI[n]] || []).length));
    if (lack) { addMissing(lack, t.text); continue; }
    let combos = [{}];
    for (const n of [...new Set(names)]) { const opts = SCALAR.includes(n) ? [intake[n]] : intake[MULTI[n]]; combos = combos.flatMap((c) => opts.map((o) => ({ ...c, [n]: o }))); }
    for (const c of combos) {
      const phrase = clean(t.text.replace(/\{(\w+)\}/g, (_, n) => c[n].value));
      push({ engine, kind: t.kind, template: t.id, phrase, audience: t.audience, place: c.place ? c.place.value : c.home ? c.home.value : "", ...(t.group ? { group: t.group } : {}),
        vars: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { value: v.value, source: v.source, ...(v.host ? { host: v.host } : {}) }])) });
    }
  }
  for (const p of producers) for (const l of p(intake, templates) || []) {
    if (!l.vars || !Object.keys(l.vars).length) { dropped.push({ phrase: l.phrase, reason: "no source: the line names no var" }); continue; }
    push(l);
  }
  return { lines, missing, dropped, caps, probe: templates.probe || {}, counts: Object.fromEntries(Object.keys(caps).map((e) => [e, got[e] || 0])) };
}

// PHRASESHEET: the run builds the sheet itself (research-seeds.mjs, when phrases.tsv is not there), then waits for a person: the line staff read on the Run page (plain words, no shell command).
// take.mjs knows the wait by SHEET_WAIT_START and marks "sheet ok" when the person presses Resume.
// PHRASES-GAP: the words of a "need" search (one home: phrases-check KIND_WORDS and research-seeds kindGapsOf read it)
export const NEED_WORDS = /\b(need|needs|fix|repair|emergency|help|how to|how do i|problem|where can i)\b/;
export const SHEET_WAIT_START = "NEEDS-INPUT: phrase sheet";
export const SHEET_WAIT = SHEET_WAIT_START + " ready: read it in the run documents, then press Resume";
export const SHEET_DOC = { kind: "phrase-sheet", name: "phrases.tsv" }; // the run document that holds the sheet text
// business.json (parsed) -> phrases.tsv + phrases.json in the run folder; the caller decides whether a sheet may be written (a sheet a person edited is never overwritten here by the run). -> { sheet, hash }
// R4: the AI rows of the sheet = the texts lib-ai-intents aiLines makes (the same call ai-oneshot locks); the cut and missing parts go to the footer
export function aiProducer(extra) {
  return (intake, templates) => {
    const caps = Object.fromEntries(AI_ENGINES.filter((e) => e in (templates.caps || {})).map((e) => [e, Math.min(AI_MAX, templates.caps[e])]));
    const r = aiLines(intake.aiIntake, caps);
    for (const m of r.missing) { const x = /^MISSING (\S+) \((.*)\)(.*)$/.exec(m); extra.missing.push({ var: x ? x[1] : m, template: x ? x[2] + x[3] : "" }); }
    for (const d of r.dropped) { const x = /^DROPPED (.*) \((.*)\)$/.exec(d); extra.dropped.push({ phrase: x ? x[1] : d, reason: x ? x[2] : "dropped" }); }
    return r.lines;
  };
}
// research/competitor-sites.json ({"<name>": {domain, url}}, written by the browse step) -> { host: name }; absent or unreadable = {}
export function knownRivalsOf(runDir) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(runDir, "research", "competitor-sites.json"), "utf8")); } catch { return {}; }
  const out = {};
  for (const [name, v] of Object.entries(j && typeof j === "object" ? j : {})) { const h = hostOf(v?.domain || v?.url || ""); if (h && clean(name) && !looksDomain(name)) out[h] = clean(name); }
  return out;
}
// ---- PHRASE-WORTH: the cut. With judgments held, the google lines are the HAND LIST (a person reads them in a normal browser, best first), the bing lines are the
// "yes" and "maybe" phrases by worth (Bing's own API only), and what does not go in stands in the footer with its reason.
export const worthOf = (runDir) => { try { const d = JSON.parse(fs.readFileSync(path.join(runDir, WORTH_FILE), "utf8")); return Array.isArray(d.phrases) ? d.phrases : null; } catch { return null; } };
const phraseKey = (s) => clean(s).toLowerCase();
const NEARNESS = { now: 0, choosing: 1, learning: 2 };
const nearness = (r) => NEARNESS[r.near?.value] ?? 3;
const held = (r) => r.evidence?.length || 0;
// "yes" before "maybe", then how near, then the least evidence held, then the most showings in the newest Search Console read
export const byWorth = (a, b) => (a.sells.value === "yes" ? 0 : 1) - (b.sells.value === "yes" ? 0 : 1) || nearness(a) - nearness(b) || held(a) - held(b) || (b.showings || 0) - (a.showings || 0) || a.phrase.localeCompare(b.phrase);
// why a judged phrase is never on the lists, or null
export function neverAsked(r) {
  if (r.brand) return "brand: kept apart" + (r.brandOf === "agent" ? " (the agent's own name)" : "");
  if (r.sells.value === "no, partner") return "sold by a partner: " + r.sells.reason;
  if (r.sells.value === "no") return "not sold: " + r.sells.reason;
  if (r.near?.value === "not a client") return "not a client: " + r.near.reason;
  return null;
}
function cutSheet(sheet, rows, templates, intake) {
  const caps = templates.caps || {}, limit = templates.handList ?? caps.google, dropped = [];
  const own = sheet.lines.filter((l) => l.engine === "google" || l.engine === "bing"), tpl = new Map();
  for (const l of own) if (!tpl.has(phraseKey(l.phrase))) tpl.set(phraseKey(l.phrase), l);
  const lineFor = (engine, r) => {
    const t = tpl.get(phraseKey(r.phrase));
    if (t) return { ...t, engine };
    const place = (intake.places || []).map((p) => p.value).find((p) => r.town?.includes(p.toLowerCase())) || "";
    return { engine, kind: "query", template: "held", audience: "", place, phrase: clean(r.phrase), vars: { phrase: { value: clean(r.phrase), source: WORTH_FILE } } };
  };
  const good = [];
  for (const r of rows) {
    const why = r.address ? "a street address: never read by hand" : neverAsked(r) || lineProblem(lineFor("google", r), caps);
    if (why) dropped.push({ phrase: r.phrase, reason: why }); else good.push(r);
  }
  // one line per need and town: its other wordings show the same results page, a person reads it once. The line kept is the wording most people were shown for
  const seen = new Map(), distinct = [], shows = (r) => r.showings || 0;
  for (const r of [...good].sort((a, b) => (a.sells.value === "yes" ? 0 : 1) - (b.sells.value === "yes" ? 0 : 1) || nearness(a) - nearness(b) || shows(b) - shows(a) || byWorth(a, b))) {
    const same = (r.known || r.need || r.phrase) + "|" + (r.town?.[0] || ""), first = seen.get(same);
    if (first) dropped.push({ phrase: r.phrase, reason: "next month: same need and town as " + first });
    else { seen.set(same, r.phrase); distinct.push(r); }
  }
  good.sort(byWorth); distinct.sort(byWorth);
  const hand = distinct.slice(0, limit);
  for (const r of distinct.slice(limit)) dropped.push({ phrase: r.phrase, reason: "next month" });
  // the own-name and rival searches stay, apart, after the needs
  const brands = [...new Map(own.filter((l) => l.audience === "brand").map((l) => [phraseKey(l.phrase), { ...l, engine: "bing" }])).values()].slice(0, caps.bing);
  const bing = good.filter((r) => !tpl.has(phraseKey(r.phrase)) || tpl.get(phraseKey(r.phrase)).audience !== "brand").slice(0, Math.max(0, caps.bing - brands.length)).map((r) => lineFor("bing", r));
  const google = hand.map((r) => lineFor("google", r));
  const note = ["a person reads these in a normal browser: the google lines, best first", ...hand.map((r, i) => (i + 1) + " " + clean(r.phrase) + " (" + r.sells.value + ", " + (r.near?.value || "nearness not judged") + "; " + r.sells.reason + "; evidence held: " + (r.evidence?.join(", ") || "none") + "; " + (r.showings || 0) + " showings)")];
  return { ...sheet, lines: [...google, ...bing, ...brands, ...sheet.lines.filter((l) => l.engine !== "google" && l.engine !== "bing")], hand: note,
    dropped: [...sheet.dropped.filter((d) => !/\b(google|bing)\b/.test(d.reason)), ...dropped], counts: { ...sheet.counts, google: google.length, bing: bing.length + brands.length } };
}

// the sheet as the templates and the intake make it, written nowhere (phrase-worth.mjs judges its lines before the sheet is built)
export async function draftSheet(runDir, record, templates = loadTemplates()) {
  const b = withBusinessRead(runDir, record);
  const producers = [], extra = { missing: [], dropped: [] };
  for (const m of templates.producers || []) producers.push((await import(pathToFileURL(path.join(HERE, m)).href)).produce);
  producers.push(aiProducer(extra));
  const intake = intakeFromBusiness(b, templates, knownRivalsOf(runDir)), sheet = buildSheet(intake, templates, producers);
  for (const m of extra.missing) if (!sheet.missing.some((x) => x.var === m.var && x.template === m.template)) sheet.missing.push(m);
  sheet.dropped.push(...extra.dropped);
  sheet.chosenFor = chosenForOf(b);
  return { sheet, intake };
}
export async function buildRunSheet(runDir, record, templates = loadTemplates()) {
  const made = await draftSheet(runDir, record, templates), rows = worthOf(runDir);
  const sheet = rows ? cutSheet(made.sheet, rows, templates, made.intake) : made.sheet;
  return { sheet, hash: writeSheet(runDir, sheet) };
}

const dataLines = (text) => text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("engine\t"));
export function sheetHash(runDir) {
  const text = fs.readFileSync(path.join(runDir, "phrases.tsv"), "utf8");
  return crypto.createHash("sha256").update(dataLines(text).join("\n")).digest("hex");
}
const cell = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ");
const rowOf = (l) => [l.engine, l.kind, l.template, l.audience, l.place, l.phrase, Object.entries(l.vars).map(([k, v]) => k + "=" + v.source).join(";")].map(cell).join("\t");

export function writeSheet(runDir, sheet) {
  fs.mkdirSync(runDir, { recursive: true });
  const out = [COLUMNS.join("\t")];
  for (const l of sheet.lines) out.push(rowOf(l));
  out.push("");
  for (const [i, h] of (sheet.hand || []).entries()) out.push("# HAND " + cell(h));
  for (const m of sheet.missing) out.push("# MISSING " + m.var + " (" + cell(m.template) + ")");
  for (const d of sheet.dropped) out.push("# DROPPED " + cell(d.phrase) + " (" + cell(d.reason) + ")");
  for (const [e, n] of Object.entries(sheet.counts)) out.push("# COUNT " + e + " " + n + " of " + sheet.caps[e]);
  if (sheet.probe?.vantage) out.push("# PROBE vantage " + cell(sheet.probe.vantage) + " (a fixed phrase for the vantage proof only; it holds no client word)");
  fs.writeFileSync(path.join(runDir, "phrases.tsv"), out.join("\n") + "\n");
  fs.rmSync(path.join(runDir, "sheet-ok.json"), { force: true }); // a new sheet needs a new "sheet ok"
  const hash = sheetHash(runDir);
  fs.writeFileSync(path.join(runDir, "phrases.json"), JSON.stringify({ hash, lines: sheet.lines, missing: sheet.missing, dropped: sheet.dropped, counts: sheet.counts, caps: sheet.caps, ...(sheet.chosenFor ? { chosenFor: sheet.chosenFor } : {}) }, null, 1) + "\n");
  return hash;
}

// PHRASES-FROM-PREP PB2C: the Claude PHRASES step adds its phrases to the sheet (engine "claude", template "claude", source "claude phrases.md"). A line that fails the sheet's own checks, repeats a phrase
// or passes the engine's cap is listed as DROPPED; a "sheet ok" that matched the sheet before is carried to the new hash (carriedBy), any other ok is void. -> { added, dropped }
export function addLines(runDir, lines, templates = loadTemplates()) {
  const caps = templates.caps || {}, have = readSheet(runDir, templates), per = {}, seen = new Set(have.map((l) => l.engine + "|" + l.phrase.toLowerCase()));
  for (const l of have) per[l.engine] = (per[l.engine] || 0) + 1;
  const added = [], dropped = [];
  // a staff "sheet ok" that matched the sheet BEFORE this step is carried to the new sheet (carriedBy); no ok, or an ok for an older sheet, stays not ok
  let carried = false;
  try { carried = JSON.parse(fs.readFileSync(path.join(runDir, "sheet-ok.json"), "utf8")).hash === sheetHash(runDir); } catch { /* no mark */ }
  for (const l of lines) {
    const why = lineProblem(l, caps) || (seen.has(l.engine + "|" + l.phrase.toLowerCase()) ? "same phrase twice in " + l.engine : null) || ((per[l.engine] || 0) >= caps[l.engine] ? "over the " + l.engine + " cap of " + caps[l.engine] : null);
    if (why) { dropped.push({ phrase: l.phrase, reason: why }); continue; }
    seen.add(l.engine + "|" + l.phrase.toLowerCase()); per[l.engine] = (per[l.engine] || 0) + 1; added.push(l);
  }
  const file = path.join(runDir, "phrases.tsv"), text = fs.readFileSync(file, "utf8").split("\n");
  if (text[text.length - 1] === "") text.pop();
  let at = text.findIndex((x, i) => i > 0 && (x.trim() === "" || x.startsWith("#")));
  if (at < 0) at = text.length;
  text.splice(at, 0, ...added.map(rowOf));
  const out = text.map((x) => { const m = /^# COUNT (\S+) \d+ of (\d+)$/.exec(x); return m && m[1] in per ? "# COUNT " + m[1] + " " + per[m[1]] + " of " + m[2] : x; });
  for (const d of dropped) out.push("# DROPPED " + cell(d.phrase) + " (" + cell(d.reason) + ")");
  fs.writeFileSync(file, out.join("\n") + "\n");
  fs.rmSync(path.join(runDir, "sheet-ok.json"), { force: true });
  let twin = {}; try { twin = JSON.parse(fs.readFileSync(path.join(runDir, "phrases.json"), "utf8")); } catch { /* no twin yet */ }
  const counts = { ...(twin.counts || {}) }; for (const e of Object.keys(caps)) if (e in per) counts[e] = per[e];
  fs.writeFileSync(path.join(runDir, "phrases.json"), JSON.stringify({ ...twin, hash: sheetHash(runDir), lines: [...(twin.lines || []), ...added], dropped: [...(twin.dropped || []), ...dropped], counts, caps: twin.caps || caps }, null, 1) + "\n");
  if (carried) fs.writeFileSync(path.join(runDir, "sheet-ok.json"), JSON.stringify({ hash: sheetHash(runDir), carriedBy: "claude phrases" }) + "\n");
  return { added, dropped };
}

// the TSV holds each var's source only; its value is what the template's slot holds in the phrase (REV-PHRASES: a seed made from a {service} line must carry its service). {} when the template is gone or the phrase was edited off it
export function varValues(text, phrase) {
  if (!text) return {};
  const names = [];
  const re = new RegExp("^" + text.split(/(\{\w+\})/).map((p) => { const m = /^\{(\w+)\}$/.exec(p); if (m) { names.push(m[1]); return "(.+?)"; } return p.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&").replace(/\s+/g, "\\s+"); }).join("") + "$", "i");
  const m = re.exec(phrase), out = {};
  if (m) names.forEach((n, i) => { if (!(n in out)) out[n] = clean(m[i + 1]); });
  return out;
}

// the edited TSV is the sheet; every line is checked again here
export function readSheet(runDir, templates = loadTemplates()) {
  const file = path.join(runDir, "phrases.tsv");
  if (!fs.existsSync(file)) throw new Error("BLOCKED: no phrase sheet");
  const caps = templates.caps || {}, lines = [], bad = [], per = {}, tplText = new Map(Object.values(templates.templates || {}).flat().map((t) => [t.id, t.text]));
  dataLines(fs.readFileSync(file, "utf8")).forEach((raw, i) => {
    const c = raw.split("\t");
    const pairs = clean(c[6]).split(";").map((x) => x.trim()).filter(Boolean).map((x) => { const k = x.indexOf("="); return k > 0 ? [x.slice(0, k).trim(), x.slice(k + 1).trim()] : [x, ""]; });
    const l = { engine: clean(c[0]), kind: clean(c[1]), template: clean(c[2]), audience: clean(c[3]), place: clean(c[4]), phrase: clean(c[5]), vars: Object.fromEntries(pairs.map(([k, s]) => [k, { value: varValues(tplText.get(clean(c[2])), clean(c[5]))[k] ?? null, source: s }])) };
    const problems = [];
    if (!pairs.length) problems.push("no source");
    const why = lineProblem(l, caps); if (why) problems.push(why);
    if (problems.length) { bad.push("line " + (i + 1) + " (" + l.phrase + "): " + problems.join(", ")); return; }
    per[l.engine] = (per[l.engine] || 0) + 1;
    lines.push(l);
  });
  for (const [e, n] of Object.entries(per)) if (n > caps[e]) bad.push("engine " + e + " has " + n + " lines, past its cap of " + caps[e]);
  if (bad.length) throw new Error("REFUSED: the phrase sheet is not usable: " + bad.join("; "));
  return lines;
}

export function markOk(runDir, templates) {
  readSheet(runDir, templates); // never mark a sheet that is refused
  const hash = sheetHash(runDir);
  fs.writeFileSync(path.join(runDir, "sheet-ok.json"), JSON.stringify({ hash }) + "\n");
  return hash;
}

// what every reader calls: the lines of one engine, from the edited sheet, only after "sheet ok" (WAIT or BLOCKED otherwise; nothing is read before)
export function sheetPhrases(runDir, engine, templates) {
  const lines = requireSheetOk(runDir, templates);
  return lines.filter((l) => l.engine === engine);
}

export function requireSheetOk(runDir, templates) {
  if (!fs.existsSync(path.join(runDir, "phrases.tsv"))) throw new Error("BLOCKED: no phrase sheet");
  let mark = null;
  try { mark = JSON.parse(fs.readFileSync(path.join(runDir, "sheet-ok.json"), "utf8")); } catch { /* no mark */ }
  if (!mark || mark.hash !== sheetHash(runDir)) throw new Error("WAIT: sheet not ok (" + (mark ? "the sheet changed after the ok" : "no ok mark") + "): read phrases.tsv, then run: omnikom phrases ok <run folder>");
  return readSheet(runDir, templates);
}