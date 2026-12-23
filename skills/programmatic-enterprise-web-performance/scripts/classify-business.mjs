// classify: one screen that says what the business IS before anything is researched or planned (overhaul step 3; research mode too).
// Reads <pewp>/business.json (written by intake.mjs) and writes <pewp>/business-definition.md for the owner to read and approve:
//   the kind of business, which industry pack applies (rules/industries/<slug>.json: its page types and rules) or that none does,
//   what it is and what it is not, who pays, who reads, the markets it serves, the words it uses (vocabulary), and who answered each field.
// Deterministic, no network, no model. It never fills a field: a missing owner field is listed as MISSING with the question to ask.
// Usage: node classify-business.mjs <url|repo> [--cwd DIR] [--pewp DIR]
// Exit 0 written; 2 usage; 3 business.json missing (run intake first) or an owner-only field missing / not answered by the owner.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";
import { rulesDir } from "./lib-rules.mjs";
import { delegationOf } from "./lib-provenance.mjs";

export const OWNER_FIELDS = ["kind", "offer", "audience", "goals", "competitors", "brand.constraints", "vocabulary"];
const get = (o, dotted) => dotted.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const list = (v) => (Array.isArray(v) ? (v.length ? v.map((x) => (typeof x === "string" ? x : x?.domain || x?.name || JSON.stringify(x))).join(", ") : "(none)") : v == null ? "" : String(v));

export function industryPack(slug) {
  if (!slug) return null;
  const f = path.join(rulesDir(), "industries", `${slug}.json`);
  try { const p = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); return { slug, file: f, pageTypes: (p.pageTypes || []).map((t) => t.id || t.kind || t.name).filter(Boolean), rules: (p.gate || p.items || p.rules || []).length, seeds: (p.seeds?.queries || []).length }; } catch { return null; }
}

// the provenance values classify takes for the vocabulary besides "owner": "derived", or "delegated" with its record (lib-provenance delegationOf)
const vocabReady = (b) => b.provenance?.vocabulary === "derived" || (b.provenance?.vocabulary === "delegated" && !!delegationOf(b.delegations?.vocabulary));

export function classify(b) {
  const prov = b.provenance || {};
  const missing = OWNER_FIELDS.filter((f) => { const v = get(b, f); return v == null || (Array.isArray(v) && f !== "competitors" && f !== "brand.constraints" && !v.length) || (typeof v === "string" && !v.trim()); });
  const notOwner = OWNER_FIELDS.filter((f) => !missing.includes(f) && prov[f] !== "owner" && prov[f] !== "proposed" && !(prov[f] === "delegated" && delegationOf(b.delegations?.[f])) && !(f === "vocabulary" && vocabReady(b)));   // a second pass of a run finds what sign-by-rule stamped on the first: delegated, with its record   // STAFF-VOCAB: a derived vocabulary (deriveVocabulary) is ready: it asks nobody; VOCABFIX: so is one a delegate answered with a record of who and when (approve.mjs takes the same)
  const pack = industryPack(b.industry);
  const places = (b.locations || []).flatMap((l) => [...(l.serviceArea || []), ...(/\band\b|&|;|,.*,/.test(String(l.name || "")) ? [] : [l.name])]).filter(Boolean);
  const lines = [`# What ${b.name || b.domain || "this business"} is (the definition the owner approves)`, "",
    `- Kind of business: ${b.kind || "MISSING"}${b.industry ? ` (industry pack: ${b.industry})` : " (no industry pack: generic rules only)"}`,
    pack ? `- Industry pack ${pack.slug}: ${pack.pageTypes.length ? `page types ${pack.pageTypes.join(", ")}` : "no page types"}; ${pack.rules} rules; ${pack.seeds} seed searches` : `- Industry pack: none applies${b.kind ? ` (no rules/industries/${b.kind}.json)` : ""}; the plan uses the built-in page kinds`,
    `- What it is (the offer): ${b.offer || "MISSING"}`,
    `- What it is not: ${b.notOffer || "(not stated)"}`,
    `- Who pays: ${b.payer || b.audience || "MISSING"}`,
    `- Who reads: ${b.reader || b.audience || "MISSING"}`,
    `- Goals: ${list(b.goals) || "MISSING"}`,
    `- Markets: ${b.market?.country || "?"} / ${b.market?.language || "?"}; places: ${places.length ? places.join(", ") : "(none)"}${(b.locations || []).some((l) => /\band\b|&|;|,.*,/.test(String(l.name || ""))) ? " (a multi-region business: each state or metro is its own place)" : ""}`,
    `- Vocabulary (the words it and its readers use): ${list(b.vocabulary) || "MISSING"}`,
    ...(prov.vocabulary === "derived" && b.vocabularySource ? [`- Where each vocabulary word came from: ${(b.vocabulary || []).map((x) => `${x} (${b.vocabularySource[x] || "?"})`).join(", ")}`] : []),
    `- Competitors named by the owner: ${list(b.competitors)}`,
    `- What the content must not say: ${list(get(b, "brand.constraints"))}`,
    `- Site state: ${b.launchState || "?"}`, "",
    "## Who answered", ...OWNER_FIELDS.map((f) => `- ${f}: ${missing.includes(f) ? "MISSING" : prov[f] || "unstated"}`), ""];
  if (missing.length || notOwner.length) lines.push("## Not ready for approval", ...missing.map((f) => `- ${f} is missing: ask the owner (intake question for ${f}), write the answer as {\"value\": ..., \"answeredBy\": \"owner\"} in intake-answers.json, run intake again`), ...notOwner.map((f) => `- ${f} was answered by ${prov[f] || "nobody on record"}, not the owner: the owner confirms it (same file, answeredBy owner), then intake again`), "");
  else lines.push("Ready: the owner reads this screen and approves it (approve.mjs <target> business --by NAME).", "");
  return { text: lines.join("\n"), missing, notOwner, pack: pack ? pack.slug : null, ready: !missing.length && !notOwner.length };
}

// STAFF-VOCAB: the staff form has no vocabulary field, so classify fills it without a person, from the business's own words only: prep services ("prep"), the kind ("kind"),
// the offer ("offer") and the title, description and headings of the home page in the latest snapshot ("site"). Stop words, the business's name and its places are dropped; at most 25.
const STOP = new Set(("a an and are as at be but by can do for from get has have how i if in into is it its of on or our out so than that the their them then there these they this to up us was we what when where which who will with you your " +
  "before after during while until since between through against about all also any more most new not now one only other over own same such some very well just like make made need needs per via within without help helps both each many much").split(" "));
const FILLER = new Set("years year backed based services service offering offers offer provide provides providing using used".split(" "));
const tokens = (s) => (String(s || "").toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) || []).map((x) => x.replace(/^['-]+|['-]+$/g, "")).filter((x) => x.length >= 3);
// VOCABFIX: phrases, not single words: in each clause (cut at punctuation, digits, "|", "-" with spaces) a run of words with no stop word, filler or dropped word between them is one phrase (at most 3 words)
const MAX_PHRASE = 3;
export function phrasesOf(text, drop = new Set()) {
  const out = [];
  for (const clause of String(text || "").toLowerCase().split(/[,;:.!?()|\n\r\t\d+]|\s[-\u2013\u2014]\s/)) {
    let run = [], credit = false;   // credit: the words after "backed by" and the like name a backer, not what the business does
    const flush = () => { while (run.length) { out.push(run.slice(0, MAX_PHRASE).join(" ")); run = run.slice(MAX_PHRASE); } };
    const ws = clause.split(/\s+/).map((r) => r.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).filter(Boolean);
    for (let i = 0; i < ws.length && !credit; i++) {
      const t = ws[i];
      if (t === "by" && /^(backed|owned|powered|licensed|operated|brokered|managed)$/.test(ws[i - 1] || "")) { credit = true; break; }
      if (!/^[\p{L}][\p{L}'-]*$/u.test(t) || t.length < 3 || STOP.has(t) || FILLER.has(t) || drop.has(t)) { flush(); continue; }
      run.push(t);
    }
    flush();
  }
  return out;
}
const MAX_WORDS = 25;
export function deriveVocabulary(b, siteWords = []) {
  const skip = new Set([...tokens(b.name), ...tokens(String(b.domain || "").replace(/\..*$/, "")), ...(b.locations || []).flatMap((l) => tokens(l.name))]);
  const words = [], source = {};
  const add = (word, src, cap) => { if (words.length >= MAX_WORDS || cap.n >= cap.max) return; const w = word.trim(); if (!w || source[w] || w.split(" ").some((p) => STOP.has(p) || skip.has(p))) return; source[w] = src; words.push(w); cap.n++; };
  const services = (b.prep?.services || []).map((s) => (typeof s === "string" ? s : s?.name || s?.label || "")).filter(Boolean), cap = (max) => ({ n: 0, max });
  const c1 = cap(8); for (const s of services) { const p = tokens(s); if (p.length && p.length <= 3 && !p.some((x) => STOP.has(x) || skip.has(x))) add(p.join(" "), "prep", c1); else phrasesOf(s, skip).forEach((x) => add(x, "prep", c1)); }
  const kind = tokens(String(b.kind || "").replace(/-/g, " ")); const c2 = cap(1); if (kind.length) add(kind.join(" "), "kind", c2);
  const c3 = cap(10); phrasesOf(b.offer, skip).forEach((x) => add(x, "offer", c3));
  const freq = new Map(); for (const x of siteWords.flatMap((p) => phrasesOf(p, skip))) freq.set(x, (freq.get(x) || 0) + 1);
  [...freq.entries()].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).forEach(([x]) => add(x, "site", cap(MAX_WORDS)));
  return { vocabulary: words, vocabularySource: source };
}
// the site's own words: title, description and the headings of the home page (no body text)
export function siteWordsOf(html) {
  const h = String(html || ""), parts = [];
  for (const m of h.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)) parts.push(m[1]);
  for (const m of h.matchAll(/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>/gi)) parts.push((/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(m[0]) || []).slice(1).find(Boolean) || "");
  for (const m of h.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)) parts.push(m[1].replace(/<[^>]+>/g, " "));
  return parts.flatMap((p) => phrasesOf(p));   // one phrase per run of words in each title, description and heading
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  if (!a[0] || a[0].startsWith("--") || a.includes("--help")) { console.log("usage: node classify-business.mjs <url|repo> [--cwd DIR] [--pewp DIR]"); process.exit(a.includes("--help") ? 0 : 2); }
  const pewp = opt("--pewp") ? path.resolve(opt("--pewp")) : locate(a[0], { cwd: opt("--cwd") || process.cwd() }).pewp;
  let b; try { b = JSON.parse(fs.readFileSync(path.join(pewp, "business.json"), "utf8").replace(/^﻿/, "")); } catch { console.log(`BLOCKED: no business.json in ${pewp} | unblocks: run intake.mjs first`); process.exit(3); }
  const noVocab = b.vocabulary == null || (Array.isArray(b.vocabulary) && !b.vocabulary.length) || (typeof b.vocabulary === "string" && !b.vocabulary.trim());
  const derivedDeleg = b.provenance?.vocabulary === "delegated" && b.delegations?.vocabulary?.from === "derived";   // VOCABFIX: signed by a delegate as the derived list: derive it again as phrases; words a person typed keep their record
  if (noVocab || b.provenance?.vocabulary === "derived" || derivedDeleg) {   // missing, or derived earlier (re-derived: a snapshot may be newer); an owner's vocabulary is never touched
    let siteWords = [];
    try { const { latestComplete } = await import("./live-target.mjs"), { readSite } = await import("./intake.mjs"), snap = latestComplete(path.join(pewp, "..", "snapshots")); const site = snap && readSite(snap.dir); siteWords = site ? siteWordsOf(site.html) : []; } catch { siteWords = []; }
    Object.assign(b, deriveVocabulary(b, siteWords), { provenance: { ...b.provenance, vocabulary: "derived" } });
    if (derivedDeleg) { delete b.delegations.vocabulary; if (!Object.keys(b.delegations).length) delete b.delegations; }
    fs.writeFileSync(path.join(pewp, "business.json"), JSON.stringify(b, null, 1));
  }
  const r = classify(b);
  fs.writeFileSync(path.join(pewp, "business-definition.md"), r.text);
  console.log(r.text.split("\n").slice(0, 16).join("\n"));
  console.log(`wrote ${path.join(pewp, "business-definition.md")}; kind=${b.kind || "MISSING"} pack=${r.pack || "none"}`);
  if (!r.ready) { console.log(`NEEDS-INPUT classify: ${[...r.missing.map((f) => `${f} missing`), ...r.notOwner.map((f) => `${f} not answered by the owner`)].join("; ")}. See business-definition.md "Not ready for approval".`); process.exit(3); }
  console.log("READY for the owner's approval");
}
