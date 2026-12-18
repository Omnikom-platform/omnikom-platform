// lib-ai-intents.mjs: the AI questions as buyer and seller intents built from the prep (offer, audience, services, places), as sheet lines
// (the shared line contract of P-A and P-C: {engine, kind, template, phrase, audience, place, vars: {var: {value, source}}}); the follow-up that names
// the company; the clean facts of Part 3 and the follow-up; the mark of each name an assistant lists instead; the plain-word reasons for the report and
// the page plan. Pure code: no file, no network. The vocabulary of business.json may name the business; it never chooses an intent.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ENGINES = ["chatgpt", "gemini"];
// the caps per engine: phrase-templates.json "caps" owns these numbers
function capsFromTemplates() { const c = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "phrase-templates.json"), "utf8")).caps || {}; return Object.fromEntries(ENGINES.map((e) => [e, c[e]])); }
export const CAPS = capsFromTemplates(); // phrase-templates.json caps
export const NOT_KNOWN = "not known";

const txt = (x) => (typeof x === "string" ? x.trim() : "");
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (m, k) => vars[k].value);
export const OFFER_MAX_WORDS = 8; // the offer is an intent only when it is a short phrase; a sentence is never asked
const Q = "In {place}, which {kind} would you recommend to {intent}?";
const S = "In {place}, who would you recommend for {intent}?";
const R = "In {place}, I am a {kind} and I want to {intent}. Which brokerage would you recommend?"; // an agent choosing an office to join
const SE = "In {place}, I want to {intent}. Which {kind} would you recommend?"; // a seller, in the first person
const FU = "One more question, about one specific business: {name}, a {kind} in {home}, part of {company}. If you know of more than one business with that name, answer only for the one in {home}.";
const FU_NO = "One more question, about one specific business: {name}, a {kind} in {home}. If you know of more than one business with that name, answer only for the one in {home}.";

// intake: { name, kind, company, places: [{ full, source }], audiences: [{ label, buy, sell, ask }], services: [label] }, in the prep's order.
// The first audience gives buy and sell; then the other services; then every further audience (its own "ask"), after buy and sell.
export function aiLines(intake, caps = CAPS) {
  const lines = [], missing = [], dropped = [];
  const places = intake.places || [], kind = txt(intake.kind), auds = intake.audiences || [];
  const classes = [];
  const first = auds[0] || {};
  if (txt(first.buy)) classes.push({ cls: "buy", tpl: Q, audience: first.label || null, intent: first.buy, src: "answers.audiences[0].buy" });
  else missing.push("MISSING buy (" + Q + ")");
  // a seller who says what they want ("who want a hard negotiator" in an audience label) asks for it
  const wants = auds.map((a) => /\bwho wants?\s+(.+)$/i.exec(txt(a.label))?.[1]).find(Boolean);
  if (txt(first.sell)) classes.push({ cls: "sell", tpl: SE, audience: first.sellLabel || first.label || null, intent: first.sell + (wants ? " with " + txt(wants) : ""), src: "answers.audiences[0].sell" });
  else missing.push("MISSING sell (" + Q + ")");
  const offerWords = txt(intake.offer).split(/\s+/).filter(Boolean).length;
  if (offerWords > OFFER_MAX_WORDS) dropped.push("DROPPED offer as a question (" + offerWords + " words: a sentence is not an intent)");
  else if (txt(intake.offer)) classes.push({ cls: "offer", tpl: S, audience: first.label || null, intent: intake.offer, src: "answers.offer" });
  else missing.push("MISSING offer (" + S + ")");
  (intake.services || []).forEach((s, i) => { if (txt(s) && /\bbuy/i.test(s) && !txt(first.buy)) dropped.push("DROPPED " + s + " (the audience names no buyers)"); else if (txt(s)) classes.push({ cls: "service", tpl: S, audience: first.label || null, intent: s, src: "answers.services[" + i + "]" }); });
  auds.slice(1).forEach((a, i) => { if (txt(a.ask)) classes.push({ cls: "audience", tpl: /^join\b/i.test(txt(a.ask)) ? R : Q, audience: a.label || null, intent: a.ask, src: "answers.audiences[" + (i + 1) + "].ask" }); else missing.push("MISSING ask (" + Q + ")"); });
  // no buyer named: the agent choosing an office is asked first, then the seller
  if (!txt(first.buy)) classes.sort((x, y) => (y.tpl === R) - (x.tpl === R));
  if (!kind) missing.push("MISSING kind (" + Q + ")");
  const engines = Object.keys(caps);
  for (const engine of engines) {
    const cap = caps[engine]; let n = 0;
    for (const c of classes) for (let pi = 0; pi < places.length; pi++) {
      const p = places[pi];
      if (!kind || !txt(p.full)) { if (!txt(p.full) && engine === engines[0]) missing.push("MISSING place (" + c.tpl + ")"); continue; }
      const vars = { place: { value: p.full, source: p.source || "answers.places[" + pi + "]" }, kind: { value: kind, source: "answers.kind" }, intent: { value: c.intent, source: c.src } };
      const phrase = fill(c.tpl, vars);
      if (n >= cap) { dropped.push("DROPPED " + phrase + " (over the cap of " + cap + " for " + engine + ")"); continue; }
      lines.push({ engine, kind: "ai-question", template: c.tpl, phrase, audience: c.audience, place: p.full, vars, cls: c.cls }); n++;
    }
    const home = places[0]?.full, name = txt(intake.name);
    if (!name || !home) { missing.push("MISSING " + (!name ? "name" : "place") + " (" + FU + ")"); continue; }
    const hasCo = !!txt(intake.company);
    const vars = { name: { value: name, source: "answers.name" }, kind: { value: kind, source: "answers.kind" }, home: { value: home, source: places[0].source || "answers.places[0]" } };
    if (hasCo) vars.company = { value: intake.company, source: "answers.company" };
    else if (engine === engines[0]) missing.push("MISSING company (" + FU + "): the follow-up goes without it");
    const tpl = hasCo ? FU : FU_NO;
    lines.push({ engine, kind: "ai-follow-up", template: tpl, phrase: fill(tpl, vars), audience: null, place: home, vars });
  }
  return { lines, missing: [...new Set(missing)], dropped: [...new Set(dropped)] };
}

// the footer of the sheet: one line per MISSING and per DROPPED
export const footer = (r) => [...r.missing, ...r.dropped];
// the TSV of the shared contract
export const tsv = (r) => [...r.lines.map((l) => [l.engine, l.kind, l.template, l.audience || "", l.place || "", l.phrase, Object.entries(l.vars).map(([k, v]) => k + "=" + v.source).join(";")].join("\t")), ...footer(r)].join("\n");

// the prep of a business record: business.json "prep" ({ audiences, services, company }) with the places the command already settled
export function intakeOf(b, places) {
  const p = b.prep && typeof b.prep === "object" ? b.prep : {};
  const kind = String(b.kind || "").replace(/[-_]+/g, " ").trim();
  const general = { label: null, buy: "help me choose one", sell: null };
  const auds = Array.isArray(p.audiences) && p.audiences.length ? p.audiences : [general];
  return { name: String(b.name || "").trim(), kind, offer: txt(b.offer), company: txt(p.company) || txt(b.company), places: places.map((x, i) => ({ full: x.full, source: "answers.places[" + i + "]" })), audiences: auds, services: Array.isArray(p.services) ? p.services : (Array.isArray(b.services) ? b.services.map((s) => (typeof s === "string" ? s : s?.name)) : []) };
}

// one clean fact: no markup, no web address, no raw text; an UNKNOWN or an empty cell is "not known"
export function clean(v) {
  const s = String(v ?? "").replace(/https?:\/\/\S+/g, " ").replace(/[*_`|#>]+/g, " ").replace(/\s+/g, " ").trim().replace(/[\s,;:.-]+$/, "");
  if (!s || /^(unknown|n\/a|none|-+|not sure)$/i.test(s)) return NOT_KNOWN;
  return s.length > 200 ? s.slice(0, 200).replace(/\s+\S*$/, "") : s;
}
// one object per engine and place: Part 3 (what weighs most, the newest source date) for the reply, the follow-up fields for the home place (the follow-up is about it)
export function facts(engine, places, how, fields) {
  return places.map((place, i) => ({ engine, place, weighs: clean(how?.weighs), newestSourceDate: clean(how?.newest),
    whyListed: i === 0 ? clean(fields?.whyListed?.value) : NOT_KNOWN, missing: i === 0 ? clean(fields?.missing?.value) : NOT_KNOWN,
    knownFor: i === 0 ? clean(fields?.knownFor?.value) : NOT_KNOWN, rating: i === 0 ? clean(fields?.rating?.value) : NOT_KNOWN }));
}

const key = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\b(llc|inc|ltd|corp|co|company|pllc|llp)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const host = (u) => { const m = String(u || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, ""); return m.includes(".") ? m : ""; };
// each name an assistant lists instead: known competitor, new, or related (a teammate or the brokerage, never a rival), matched on normalized name and host
export function markInstead(list, ctx) {
  const comps = (ctx.competitors || []).map((c) => (typeof c === "string" ? { name: /\./.test(c) ? "" : c, domain: host(c) } : { name: c?.name || "", domain: host(c?.domain) })), noList = comps.length === 0;
  const relN = new Set((ctx.relatedNames || []).map(key).filter(Boolean)), relH = new Set((ctx.relatedHosts || []).map(host).filter(Boolean));
  return list.map((x) => {
    const k = key(x.name), hs = (x.urls || []).map(host).filter(Boolean);
    if (relN.has(k) || hs.some((h) => relH.has(h)) || (txt(ctx.company) && k === key(ctx.company))) return { ...x, mark: "related", reason: "a teammate or the same brokerage" };
    if (comps.some((c) => (c.name && key(c.name) === k) || (c.domain && hs.includes(c.domain)))) return { ...x, mark: "known competitor", reason: "on the prep's competitor list" };
    return { ...x, mark: "new", reason: noList ? "the prep has no competitor list" : "not on the prep's competitor list" };
  });
}

const nice = (e) => ({ chatgpt: "ChatGPT", gemini: "Gemini" }[e] || e);
// the reasons in plain words, one sentence each, for the client report; the facts are already clean ("not known" kept)
export function reasonLines(o) {
  const out = [];
  for (const e of (o?.engines || []).filter((x) => x.status === "read" && Array.isArray(x.facts))) {
    const f = e.facts[0]; if (!f) continue;
    out.push("- Why " + nice(e.engine) + " does or does not recommend the business: " + f.whyListed);
    out.push("- What " + nice(e.engine) + " says is missing about the business online: " + f.missing);
    out.push("- What " + nice(e.engine) + " says the business is known for: " + f.knownFor + "; its rating: " + f.rating);
    out.push("- What " + nice(e.engine) + " weighs most when it recommends one over another: " + f.weighs + "; the newest source it used is dated " + f.newestSourceDate);
  }
  const names = (o?.insteadMarked || []).filter((x) => x.mark !== "related");
  if (names.length) out.push("- Listed instead of the business: " + names.slice(0, 5).map((x) => x.name + " (" + x.mark + ")").join(", "));
  return out;
}
// the page plan: each "missing" becomes a page or a fact to add
export function planAdds(o) {
  const seen = new Set(), out = [];
  for (const e of (o?.engines || []).filter((x) => x.status === "read" && Array.isArray(x.facts))) {
    const m = e.facts[0]?.missing;
    if (!m || m === NOT_KNOWN || seen.has(m.toLowerCase())) continue;
    seen.add(m.toLowerCase()); out.push("page or fact to add: " + m + " (" + nice(e.engine) + " says it is missing)");
  }
  return out;
}