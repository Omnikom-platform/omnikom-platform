// Every number and fact of the client copy, read at build time from the run's files through ONE function, get().
// Ported from the hand-written builder of the first client copy; every business-specific value now comes from a file.
// The build STOPS (one line "STOP: <file> has no <field>" or "STOP: <file> is missing", exit 1, nothing written) when a file is
// missing, is not JSON, or a field is absent, null where a value is needed, or not of the kind expected. No default, no 0, no
// empty text, no "n/a" ever stands in for a value. A value that may honestly be absent is read through getMaybe(), and the
// sentence that prints it handles both cases. The only typed value is Google's 2.5 s mark (PINNED: a reference, not data).
// A hand read (lead path, mail, domain, licence wording, state filing) that the client file does not name is NOT READ: its values
// are null here and nothing about it is printed.
import fs from "node:fs";
import path from "node:path";
import { isAdName, mapsTile, mapsFirstThree, excludedRivals, nameToPrint, namesByFirstMention } from "./client-copy-rules.mjs";
import { hostOf, nameKey } from "./lib-related.mjs";

export const stop = (line) => { const e = new Error(line); e.isStop = true; throw e; };
// The local-ranking section of the copy's data: the result of the step import-local-rank (research/local-rank.json) first, the grid second, and with neither NO section:
// the copy shows no gap line for it (owner's rule HEAD 18:14); the reason goes back to the caller for the internal run log only. Never a STOP.
const withoutReason = ({ reason, ...rest }) => rest;
export function chooseLocalRank(pewp, hasGrid) {
  const file = path.join(pewp, "research", "local-rank.json");
  let why = "no research/local-rank.json (the step import-local-rank has not run)";
  if (fs.existsSync(file)) {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      const seeds = j && j.status === "ok" && Array.isArray(j.summary?.seeds) ? j.summary.seeds : [];
      if (seeds.length) return { source: "import-local-rank", seeds: seeds.map((s) => ({ ...s, google: s.google && withoutReason(s.google), bing: s.bing && withoutReason(s.bing) })) };   // a read's reason (BINGNODEP: no patchright) is internal only
      why = j && j.status === "blocked" ? `research/local-rank.json is blocked: ${j.blocked}` : "research/local-rank.json holds no seed";
    } catch { why = "research/local-rank.json is not JSON"; }
  }
  if (hasGrid) return { source: "grid" };
  return { source: null, reason: `local ranking not in the copy: ${why}, and no grid evidence (steps[id=local-grid-import].evidence) in seo-run.json` };
}
export const fmt = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : n);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ASK = ["chatgpt", "gemini"]; // the copy's two assistants: the two ai-oneshot.mjs asks (ENGINES); an answer of any other assistant on file is never read by the copy
const isAd = isAdName; // a paid row the map list shows: never printed as a competitor (the rule is client-copy-rules.mjs)
const street = (a, home) => { const i = a.search(new RegExp(`,\\s*${escRe(home)}`, "i")); return (i > 0 ? a.slice(0, i) : a).trim(); };
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lowerFirst = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// A field path: a.b[3].c, an array element by its fields: rows[engine=chatgpt&type=buyer], a nested key inside brackets with "/".
// For a text file the field is "text" (the whole file) or "match:<regex>" (group 1 if the regex has one, else the match).
export function parsePath(p) {
  const segs = [];
  const re = /([^.[\]]+)|\[([^\]]*)\]/g;
  let m;
  while ((m = re.exec(p))) {
    if (m[1] !== undefined) segs.push({ key: m[1] });
    else if (/^\d+$/.test(m[2])) segs.push({ index: Number(m[2]) });
    else segs.push({ where: m[2].split("&").map((c) => { const j = c.indexOf("="); return [c.slice(0, j).split("/"), c.slice(j + 1)]; }) });
  }
  return segs;
}
export function walk(root, segs) {
  let cur = root;
  for (const s of segs) {
    if (cur === null || cur === undefined) return undefined;
    if (s.key !== undefined) { if (typeof cur !== "object" || Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, s.key)) return undefined; cur = cur[s.key]; }
    else if (s.index !== undefined) { if (!Array.isArray(cur) || s.index >= cur.length) return undefined; cur = cur[s.index]; }
    else {
      if (!Array.isArray(cur)) return undefined;
      cur = cur.find((el) => s.where.every(([ks, v]) => { let x = el; for (const k of ks) x = x == null ? undefined : x[k]; return x !== undefined && x !== null && String(x) === v; }));
    }
  }
  return cur;
}
const KINDS = {
  number: (v) => typeof v === "number" && Number.isFinite(v),
  count: (v) => Number.isInteger(v) && v >= 0,
  string: (v) => typeof v === "string", // may be empty: used only where an empty text is itself the finding
  text: (v) => typeof v === "string" && v.trim() !== "",
  boolean: (v) => typeof v === "boolean",
  array: (v) => Array.isArray(v),
  object: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
  date: (v) => typeof v === "string" && !Number.isNaN(Date.parse(v)),
};
const typeName = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

// cfg: { pewp, snapAbs, snapRel, client, hand: {leadPath, mail, domain, trust, filing: {abs, label} | null}, bookAbs, backingAbs }
export function collect(cfg) {
  const { pewp, snapAbs, snapRel, client, hand } = cfg;
  const defs = {};
  const label = (def) => def.label;
  const P = (id, rel, kind, date, text) => (defs[id] = { abs: path.join(pewp, rel), label: `.pewp/${rel}`, kind, date, text: !!text });
  const Sn = (id, rel, kind, date, text) => (defs[id] = { abs: path.join(snapAbs, rel), label: `${snapRel}/${rel}`, kind, date, text: !!text });
  const X = (id, abs, lab, kind, date, text) => (defs[id] = { abs, label: lab, kind, date, text: !!text });
  const cache = new Map();
  function load(id) {
    if (cache.has(id)) return cache.get(id);
    const def = defs[id];
    if (!def) throw new Error(`data file: no file id ${id}`); // a mistake in this code, not in the run's
    const file = def.abs;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) stop(`STOP: ${label(def)} is missing`);
    const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    let root = text;
    if (!def.text) { try { root = JSON.parse(text); } catch { stop(`STOP: ${label(def)} is not JSON`); } }
    const entry = { def, root, mtime: fs.statSync(file).mtime.toISOString() };
    cache.set(id, entry);
    return entry;
  }
  function lookup(id, field) {
    const { def, root } = load(id);
    if (!def.text) return field === "$" ? root : walk(root, parsePath(field));
    if (field === "text") return root;
    if (field.startsWith("match:")) { const m = root.match(new RegExp(field.slice(6), "m")); return m ? (m[1] !== undefined ? m[1] : m[0]) : undefined; }
    throw new Error(`data file: bad text field ${field}`);
  }
  // THE one reader: names the file and the field, stops the build when either is not there or not of the kind expected.
  function get(id, field, kind) {
    const v = lookup(id, field);
    const def = defs[id];
    if (v === undefined || v === null) stop(`STOP: ${label(def)} has no ${field}`);
    if (!KINDS[kind](v)) stop(`STOP: ${label(def)} has no ${field} as ${kind} (found ${typeName(v)})`);
    return v;
  }
  // The second reader, for a value that may honestly be absent: null when absent; still stops on a missing file or a wrong kind.
  function getMaybe(id, field, kind) {
    const v = lookup(id, field);
    if (v === undefined || v === null) return null;
    if (!KINDS[kind](v)) stop(`STOP: ${label(defs[id])} has no ${field} as ${kind} (found ${typeName(v)})`);
    return v;
  }
  function measuredOf(id) {
    const def = defs[id];
    if (def.date === "@mtime") return `${load(id).mtime} (file written)`;
    if (def.date.startsWith("@")) return measuredOf(def.date.slice(1));
    return String(get(id, def.date, "text"));
  }
  const kindOf = (id) => { const k = defs[id].kind; return k === "HAND" ? `HAND ${measuredOf(id).slice(0, 10)}` : k; };
  const src = (id, where, value, measured) => ({ file: label(defs[id]), where, value: typeof value === "string" ? value : JSON.stringify(value), measured: measured || measuredOf(id), kind: kindOf(id) });
  const D = {}, S = {};
  const put = (key, value, ...sources) => { D[key] = value; S[key] = sources; };
  // a section with no data (a source missing or short) is left out of the client data: its keys are null and {section, reason} goes to the internal list, never to the copy
  const dropped = [];
  const section = (name, keys, fn) => {
    try { fn(); return true; } catch (e) {
      if (!e || !e.isStop) throw e;
      for (const k of keys) { D[k] = null; S[k] = []; }
      if (!dropped.some((x) => x.section === name)) dropped.push({ section: name, reason: String(e.message).replace(/^STOP: /, "") });
      return false;
    }
  };

  // ---- the run: report.json names the snapshot (the caller read it); the files of the run
  Sn("site", "_site.json", "RUN", "finishedAt");
  Sn("body", "pages/home/body.html", "RUN", "@site", true);
  Sn("resp", "pages/home/response.json", "RUN", "fetchedAt");
  Sn("sitemaps", "site/sitemaps.json", "RUN", "@site");
  Sn("probes", "site/probes.json", "RUN", "@site");
  Sn("mobile", "pages/home/browser-mobile.json", "RUN", "measuredAt");
  P("bing", "research/bing.json", "RUN", "generatedAt");
  P("index", "research/index.json", "CAPTURE", "generatedAt");
  P("serp", "research/serp.json", "CAPTURE", "generatedAt");
  P("auto", "research/autocomplete.json", "CAPTURE", "generatedAt");
  P("ai", "research/ai-answers.json", "CAPTURE", "generatedAt");
  P("aicit", "research/ai-citations.json", "CAPTURE", "generatedAt");
  P("business", "approved/business.json", "APPROVED", "@mtime");
  P("profile", "captures/local/profile.json", "CAPTURE", "capturedAt");
  P("cites", "captures/local/citations.json", "CAPTURE", "@mtime");
  P("social", "research/social.json", "CAPTURE", "generatedAt");
  P("ads", "research/ads.json", "CAPTURE", "generatedAt");
  P("comp", "research/competitors.json", "RUN", "generatedAt");
  P("approved", "approved/competitors.json", "RUN", "generatedAt");
  P("auth", "authority.json", "RUN", "fetchedAt");
  P("vet", "authority/vetting.json", "RUN", "generatedAt");
  P("opp", "authority/opportunities.json", "RUN", "generatedAt");
  P("seorun", "seo-run.json", "RUN", "@mtime");
  X("backing", cfg.backingAbs, "client-copy/backing.json", "STANDARD COPY", "@mtime");
  X("book", cfg.bookAbs, path.basename(cfg.bookAbs), "PRODUCT BOOK", "@mtime", true);
  if (client.promisePattern) Sn("rendered", "pages/home/rendered-text.txt", "RUN", "@site", true);
  const handDef = { leadPath: ["lead", "capturedAtUtc", false], mail: ["email", "queriedAt", false], domain: ["rdap", "queriedAt", false], trust: ["trust", "@mtime", false], filing: ["filing", "@mtime", true] };
  for (const [k, [id, date, text]] of Object.entries(handDef)) if (hand[k]) X(id, hand[k].abs, hand[k].label, "HAND", date, text);
  const aicap = (file) => { const id = `aicap:${file}`; if (!defs[id]) P(id, `captures/ai/${file}`, "CAPTURE", "capturedAt"); return id; };

  // the newest speed file: <yyyy-mm-dd>.json in psi/ (a name with anything after the date is not one)
  const newest = (sub) => {
    const d = path.join(pewp, sub);
    const names = fs.existsSync(d) ? fs.readdirSync(d).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort() : [];
    return names.length ? names[names.length - 1] : null;
  };
  const psiName = newest("psi");
  P("psi", `psi/${psiName || "<yyyy-mm-dd>.json"}`, "RUN", "generatedAt");
  // the grid: the LAST evidence path of the step local-grid-import in seo-run.json (the list is oldest date first)
  // no grid evidence is no STOP: the local ranking comes from import-local-rank, and a copy with neither has no such section (chooseLocalRank)
  const evidence = getMaybe("seorun", "steps[id=local-grid-import].evidence", "array") || [];
  let hasGrid = evidence.length > 0;   // a grid file of the wrong shape drops the grid section (below) and this turns false
  const gaps = []; // what the copy does not show, for the internal run log only
  let n = 0, solv = [], pts = [], cities = [];
  if (hasGrid) {
  const rawEv = String(evidence[evidence.length - 1]).replace(/\\/g, "/");
  const evCands = [rawEv, path.join(path.dirname(pewp), rawEv), path.join(pewp, rawEv)];
  const evAbs = evCands.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || evCands[0];
  const evRel = path.relative(pewp, evAbs).replace(/\\/g, "/");
  const evLabel = !evRel.startsWith("..") && !path.isAbsolute(evRel) ? `.pewp/${evRel}` : path.basename(rawEv);
  X("grid", evAbs, evLabel, "CAPTURE", "date");
  }

  // ---- the business (approved file): name, domain, vocabulary, service area
  const name = get("business", "name", "text");
  const domain = get("business", "domain", "text");
  const vocab = get("business", "vocabulary", "array").map((v) => String(v).toLowerCase());
  const area = get("business", "locations[0].serviceArea", "array");
  if (!area.length) stop(`STOP: ${label(defs.business)} has no locations[0].serviceArea entry`);
  const home = String(area[0]).split(",")[0].trim();
  const shortName = client.shortName || name.split(/\s+/)[0];
  const nameWord = (client.nameWord || shortName).toLowerCase();
  const nicknames = (client.alsoSearchedAs || []).map((x) => String(x).toLowerCase());
  put("biz", { name, domain, home, shortName }, src("business", "name, domain, locations[0].serviceArea[0]", `${name}, ${domain}, ${area[0]}`));
  put("serviceCities", area.length, src("business", "locations[0].serviceArea (length)", area.length));

  // ---- date of the audit (the newest speed read, else the run's own date) and speed
  const runAtRaw = getMaybe("seorun", "startedAt", "date"), runAt = runAtRaw || get("site", "finishedAt", "date");
  let dateAt = runAt, dateSrc = runAtRaw ? src("seorun", "startedAt", runAt) : src("site", "finishedAt", runAt), dateFile = new Date(runAt).toISOString().slice(0, 10);
  section("speed", ["lcpS", "lcpDeskS", "goodLcpS", "lcpStrategy"], () => {
    const psiAt = get("psi", "generatedAt", "date");
    const lcpPhone = get("psi", "pages[strategy=mobile].lcpMs", "number");
    const lcpDesk = get("psi", "pages[strategy=desktop].lcpMs", "number");
    const runs = get("psi", "pages[strategy=mobile].medianOf", "count");
    put("lcpS", (lcpPhone / 1000).toFixed(1), src("psi", "pages[strategy=mobile].lcpMs (median of medianOf runs)", `${lcpPhone} ms, medianOf ${runs}`));
    put("lcpDeskS", (lcpDesk / 1000).toFixed(1), src("psi", "pages[strategy=desktop].lcpMs", lcpDesk));
    put("goodLcpS", "2.5", { file: "web.dev/articles/lcp (Google's own guidance)", where: "a reference, not data", value: "2.5 s", measured: "2026-11-10", kind: "PINNED reference" });
    dateAt = psiAt; dateSrc = src("psi", "generatedAt", psiAt); dateFile = psiName.slice(0, 10);
  });
  D.fileDate = dateFile;
  const d0 = new Date(dateAt);
  put("month", `${MONTHS[d0.getUTCMonth()]} ${d0.getUTCFullYear()}`, dateSrc);

  // ---- what the server sends (the snapshot)
  const bodyText = get("body", "text", "string");
  const visible = bodyText.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  const words = (visible.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []).length; // no match = no word in the served body
  put("wordsSent", words, src("body", "words outside the tags of the served body", `${words} words (${bodyText.trim().replace(/\s+/g, " ").slice(0, 200)})`));
  const smCount = get("sitemaps", "urlCount", "count");
  const smType = get("sitemaps", "fetched[0].contentType", "text");
  const smBytes = get("sitemaps", "fetched[0].bytes", "count");
  const homeBytes = get("resp", "htmlBytes", "count");
  put("sitemapPages", smCount, src("sitemaps", "urlCount", smCount));
  put("sitemapIsHome", /html/i.test(smType) && smBytes === homeBytes, src("sitemaps", "fetched[0].contentType, fetched[0].bytes", `${smType}, ${smBytes} bytes`), src("resp", "htmlBytes (the home page)", homeBytes));
  const nf = get("probes", "notFound.finalStatus", "count");
  put("notFoundStatus", nf, src("probes", "notFound.finalStatus", nf));
  const hosts = Object.keys(get("mobile", "totals.thirdPartyHosts", "object"));
  put("outsideOnlyFonts", hosts.every((h) => /(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(h)), src("mobile", "totals.thirdPartyHosts (keys)", hosts));
  const headings = get("mobile", "page.headings", "array");
  const faqAt = headings.findIndex((h) => /^H2 .*(frequently asked|faq)/i.test(h));
  if (faqAt < 0) put("faq", null);
  else {
    let faqShown = 0;
    for (let i = faqAt + 1; i < headings.length && !/^H2 /.test(headings[i]); i++) if (/^H3 /.test(headings[i])) faqShown++;
    const marked = getMaybe("mobile", "page.structuredData[json/@type=FAQPage].json.mainEntity", "array");
    put("faq", { marked: marked ? marked.length : 0, of: faqShown }, src("mobile", "page.structuredData[json/@type=FAQPage].json.mainEntity (length)", marked ? marked.length : 0), src("mobile", "page.headings (H3 under the FAQ heading)", faqShown));
  }
  const blocks = get("mobile", "page.structuredData", "array");
  // the business's own markup: a block's top level, or a member of its @graph (a site that marks itself up as one graph). The profile links (sameAs)
  // and the street address may sit on different members, so each is found on its own
  const sdNodes = [];
  blocks.forEach((b, i) => { const j = b && b.json; if (!j || typeof j !== "object") return; sdNodes.push([`page.structuredData[${i}].json`, j]); if (Array.isArray(j["@graph"])) j["@graph"].forEach((x, k) => sdNodes.push([`page.structuredData[${i}].json.@graph[${k}]`, x])); });
  const sdSame = (sdNodes.find(([, j]) => j && Array.isArray(j.sameAs)) || [])[0], sdPath = (sdNodes.find(([, j]) => j && j.address && typeof j.address === "object" && j.address.streetAddress) || [])[0];
  if (!sdSame && !sdPath) stop(`STOP: ${label(defs.mobile)} has no page.structuredData block with json.address or json.sameAs`);
  if (!sdSame) stop(`STOP: ${label(defs.mobile)} has no page.structuredData block (or @graph member) with a sameAs list`);
  const sameAs = get("mobile", `${sdSame}.sameAs`, "array").length;
  const siteAddr = sdPath ? get("mobile", `${sdPath}.address.streetAddress`, "text") : null;   // null: the site's markup names no street address, so the site is no row of the address list
  if (client.promisePattern) {
    const takes = get("rendered", `match:(${client.promisePattern})`, "text");
    put("takes", takes, src("rendered", `the line holding the promise ${client.promisePattern}`, takes));
  } else put("takes", null);

  // ---- the application (a hand read: no step of the run walks the lead path)
  if (hand.leadPath && getMaybe("lead", "found", "boolean") === false) put("formFields", null); // domain-facts/lead.json with found false: the form was not read, never a form with no fields
  else if (hand.leadPath) section("application", ["formFields", "formFieldsOne", "formAsks"], () => {
    const key = getMaybe("lead", "jotformFields", "object") ? "jotformFields" : "formFields";
    const obj = get("lead", key, "object");
    const groups = Object.keys(obj).filter((k) => Array.isArray(obj[k]));
    if (!groups.length) stop(`STOP: ${label(defs.lead)} has no ${key} group that is a list`);
    const sum = (ks) => ks.reduce((t, k) => t + obj[k].length, 0);
    const optional = groups.filter((k) => /Optional$/.test(k));
    const fields = sum(groups);
    const all = groups.flatMap((k) => obj[k].map(String));
    const taxId = all.some((f) => /tax id/i.test(f)), ssn = all.some((f) => /ssn|social security/i.test(f));
    put("formFields", fields, src("lead", `${key} (group lengths)`, groups.map((k) => `${k} ${obj[k].length}`).join(" + ") + ` = ${fields}`));
    put("formFieldsOne", fields - sum(optional), src("lead", `${key} (group lengths, without the groups ending in Optional)`, `${fields - sum(optional)}`));
    put("formAsks", { taxId, ssn, optional: optional.length > 0 }, src("lead", `${key} (a field naming a tax ID or an SSN; a group ending in Optional)`, { taxId, ssn, optional: optional.length > 0 }));
  }); else put("formFields", null);

  // ---- products, demand (Bing) and whether a page is listed for each (index)
  // each source below is a section: with no data (a file missing, a field short) it is left out of the client data, never a STOP of the copy; products come from the index, else from Bing's own non-related keywords
  const labelOf = (p) => (client.labels && client.labels[p]) || upperFirst(p);
  let products = [], missing = null;
  section("pages-listed", ["productPages"], () => {
    const checks = get("index", "rows[engine=google].serviceChecks", "array");
    const found = checks.map((_, i) => get("index", `rows[engine=google].serviceChecks[${i}].service`, "text"));
    if (!found.length) stop(`STOP: ${label(defs.index)} has no rows[engine=google].serviceChecks entry`);
    const miss = get("index", "summary.servicesMissing", "array");
    const checked = get("index", "summary.servicesChecked", "count");
    const listed = get("index", "summary.servicesListed", "count");
    put("productPages", { listed, of: checked }, src("index", "summary.servicesListed / servicesChecked", `${listed} / ${checked}`));
    products = found; missing = miss;
  });
  if (!products.length) section("demand", [], () => { products = get("bing", "keywords", "array").map((_, i) => ({ q: get("bing", `keywords[${i}].query`, "text"), rel: getMaybe("bing", `keywords[${i}].related`, "boolean") })).filter((k) => k.rel === false && vocab.includes(k.q.toLowerCase())).map((k) => k.q); });
  for (const p of products) if (!vocab.includes(p.toLowerCase())) stop(`STOP: ${label(defs.business)} has no vocabulary entry ${p}`);
  let demand = []; // the rows the grid code reads; D.demand is null when Bing's volume is not there (the rows then keep the products' order, with no value)
  section("demand", ["demand", "topDemand", "demandDays", "demandWhere", "keywordsRead"], () => {
    if (!products.length) stop(`STOP: ${label(defs.bing)} has no keywords[related=false] entry for a product of the business`);
    const first = products[0];
    const unit = get("bing", `keywords[query=${first}&related=false].volume.unit`, "text");
    const span = unit.match(/(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/);
    if (!span) stop(`STOP: ${label(defs.bing)} has no keywords[query=${first}&related=false].volume.unit date range`);
    const days = Math.round((Date.parse(span[2]) - Date.parse(span[1])) / 86400000);
    const where = get("bing", `keywords[query=${first}&related=false].volume.location`, "text");
    const rows = products.map((p) => {
      const v = get("bing", `keywords[query=${p}&related=false].volume.value`, "number");
      const lab = labelOf(p);
      return { key: p, product: lab, lower: lowerFirst(lab), value: v, page: missing === null ? null : !missing.includes(p) };
    }).sort((a, b) => b.value - a.value);
    const total = rows.reduce((t, r) => t + r.value, 0);
    const top = rows[0];
    const kwLen = get("bing", "keywords", "array").length;
    put("demandDays", days, src("bing", `keywords[query=${first}&related=false].volume.unit`, unit));
    put("demandWhere", where === "US" ? "the US" : where, src("bing", `keywords[query=${first}&related=false].volume.location`, where));
    put("demand", rows, ...rows.map((r) => src("bing", `keywords[query=${r.key}&related=false].volume.value`, r.value)), ...(missing === null ? [] : [src("index", "summary.servicesMissing", missing)]));
    put("topDemand", { key: top.key, product: top.product, lower: top.lower, value: top.value, share: Math.round((100 * top.value) / total), second: rows[1] ? rows[1].lower : null, products: rows.length, page: top.page },
      src("bing", `keywords[query=${top.key}&related=false].volume.value / sum of the ${rows.length} products`, `${top.value} / ${total}`));
    put("keywordsRead", kwLen, src("bing", "keywords (length)", kwLen));
    demand = rows;
  });
  if (D.demand === null) demand = products.map((p) => { const lab = labelOf(p); return { key: p, product: lab, lower: lowerFirst(lab), value: null, page: missing === null ? null : !missing.includes(p) }; });

  // ---- results pages (read from outside the area)
  section("search-results", ["serp"], () => {
  const captures = get("serp", "captures", "array");
  if (!captures.length) stop(`STOP: ${label(defs.serp)} holds no captured results page (a web search is none)`);
  const total2 = get("serp", "counts.captures", "count");
  const notLoc = get("serp", "counts.notLocalized", "count");
  const caps = captures.map((_, i) => {
    const q = get("serp", `captures[${i}].query`, "text");
    get("serp", `captures[${i}].ourPosition`, "object");
    const pos = getMaybe("serp", `captures[${i}].ourPosition.value`, "number"); // null = not among the results read
    return { q, pos, engine: get("serp", `captures[${i}].engine`, "text"), device: get("serp", `captures[${i}].device`, "text") };
  });
  const isSite = (q) => /^site:/i.test(q);
  const isShort = (q) => nicknames.some((n) => q.toLowerCase().includes(n));
  const isName = (q) => q.toLowerCase().includes(nameWord);
  const named = caps.filter((c) => !isSite(c.q) && !isShort(c.q) && isName(c.q));
  const short = caps.filter((c) => !isSite(c.q) && isShort(c.q));
  const prod = caps.filter((c) => !isSite(c.q) && !isShort(c.q) && !isName(c.q));
  put("serp", {
    total: total2, outside: notLoc === total2, engines: [...new Set(caps.map((c) => c.engine))], devices: [...new Set(caps.map((c) => c.device))],
    product: prod.length, productWithUs: prod.filter((c) => c.pos !== null).length,
    name: named.length, nameFirst: named.filter((c) => c.pos === 1).length, short: short.length, shortWithUs: short.filter((c) => c.pos !== null).length,
  }, src("serp", "counts.captures, counts.notLocalized", `${total2}, ${notLoc}`),
  src("serp", "captures[*].ourPosition.value where the query is a product search", `${prod.filter((c) => c.pos !== null).length} of ${prod.length} not null`),
  src("serp", "captures[*].ourPosition.value where the query holds the business's name", named.map((c) => c.pos)),
  src("serp", "captures[*].ourPosition.value where the query is a nickname", short.map((c) => c.pos)));
  });
  const seeds = get("auto", "seeds", "array").length, arows = get("auto", "rows", "array").length;
  put("suggest", { seeds, rows: arows }, src("auto", "seeds (length), rows (length)", `${seeds}, ${arows}`));

  // ---- AI assistants
  // The copy's two assistants are the two the paste step asks (ai-oneshot.mjs ENGINES). Nothing else on file (an answer of another assistant, on file from an older run) is read, counted or printed.
  section("ai", ["ai", "aiInstead"], () => {
  const eng = {};
  const engAll = get("ai", "summary.engines", "array").map((_, i) => ({ e: get("ai", `summary.engines[${i}].engine`, "text"), i }));
  for (const e of ASK) {
    const at = engAll.find((x) => x.e === e);
    const status = at ? get("ai", `summary.engines[${at.i}].status`, "text") : "not on file";
    if (status !== "ok") stop(`STOP: ${label(defs.ai)} has no ${e} answer with status ok (${status}); the copy needs both ${ASK.join(" and ")}`);
    eng[e] = { status, questions: get("ai", `summary.engines[${at.i}].questions`, "count"), named: get("ai", `summary.engines[${at.i}].named`, "count") };
  }
  const aiRows = get("ai", "rows", "array").map((_, i) => {
    const status = get("ai", `rows[${i}].status`, "text");
    const r = { i, engine: get("ai", `rows[${i}].engine`, "text"), status };
    if (!ASK.includes(r.engine)) return r;   // a row of any other assistant is not read any further
    r.file = get("ai", `rows[${i}].file`, "text");
    if (status === "ok") { r.type = get("ai", `rows[${i}].type`, "text"); r.named = get("ai", `rows[${i}].named`, "boolean"); r.question = get("ai", `rows[${i}].question`, "text"); r.signedIn = get(aicap(r.file), "signedIn", "boolean"); }
    return r;
  });
  for (const e of ASK) {
    const ok = aiRows.filter((r) => r.engine === e && r.status === "ok");
    eng[e].buyer = ok.filter((r) => r.type === "buyer").length;
    eng[e].buyerNamed = ok.filter((r) => r.type === "buyer" && r.named).length;
    eng[e].brandNamed = ok.filter((r) => r.type === "brand" && r.named).length;
  }
  // the rows of the copy's two assistants: the answers count and the businesses named instead are counted here from them, never read from summary.questions or summary.competitors (those also hold any other assistant's file)
  const okRows = aiRows.filter((r) => r.status === "ok" && ASK.includes(r.engine));
  if (!okRows.length) stop(`STOP: ${label(defs.ai)} has no rows[status=ok]`);
  const aiAnswers = okRows.length;
  put("ai", {
    chat: eng.chatgpt, gem: eng.gemini,
    allSignedIn: okRows.every((r) => r.signedIn),
    answers: aiAnswers,
  }, src("ai", "summary.engines[engine=chatgpt].questions/named", `${eng.chatgpt.questions}/${eng.chatgpt.named}`),
  src("ai", "summary.engines[engine=gemini].questions/named", `${eng.gemini.questions}/${eng.gemini.named}`),
  src("ai", "rows[type=buyer].named by engine", `chatgpt ${eng.chatgpt.buyerNamed}/${eng.chatgpt.buyer}, gemini ${eng.gemini.buyerNamed}/${eng.gemini.buyer}`),
  src("ai", "rows[status=ok, engine=chatgpt|gemini] (length: answers from both assistants)", aiAnswers),
  { ...src(aicap(okRows[0].file), `signedIn, in each of the ${okRows.length} answer captures named by research/ai-answers.json rows[*].file`, `${okRows.filter((r) => r.signedIn).length} of ${okRows.length} true`, okRows.map((r) => measuredOf(aicap(r.file))).sort().filter((x, i, a) => i === 0 || i === a.length - 1).join(" to ")), file: ".pewp/captures/ai/*.json" });
  const tally = new Map();
  for (const r of okRows) for (let k = 0; k < get("ai", `rows[${r.i}].competitorsNamed`, "array").length; k++) { const nm = get("ai", `rows[${r.i}].competitorsNamed[${k}]`, "text"); tally.set(nm, (tally.get(nm) || 0) + 1); }
  const instead = [...tally].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5);   // the order of import-ai.mjs count()
  put("aiInstead", instead, src("ai", "rows[status=ok, engine=chatgpt|gemini].competitorsNamed, counted (top 5)", instead.map((x) => `${x.name} ${x.count}`)));
  });
  section("google-ai", ["googleAi"], () => {
  const citRows = get("aicit", "rows", "array").map((_, i) => ({ engine: get("aicit", `rows[${i}].engine`, "text"), i }));
  const gRows = citRows.filter((r) => r.engine === "google-ai-overview").map((r) => ({ q: get("aicit", `rows[${r.i}].question`, "text"), share: get("aicit", `rows[${r.i}].ourNameMentionedShare.value`, "number") }));
  const gNamed = gRows.filter((r) => r.share > 0);
  put("googleAi", { total: gRows.length, named: gNamed.length, namedForName: gNamed.filter((r) => r.q.toLowerCase().includes(nameWord)).length, namedOther: [...new Set(gNamed.filter((r) => !r.q.toLowerCase().includes(nameWord)).map((r) => r.q))] },
    src("aicit", "rows[engine=google-ai-overview].ourNameMentionedShare.value > 0", `${gNamed.length} of ${gRows.length}: ${gNamed.map((r) => r.q).join("; ")}`));
  });

  // ---- Google Maps grid (each point is what Maps lists centred there); a grid file of the wrong shape drops this section: the local ranking then comes from import-local-rank or is left out
  if (hasGrid && !section("grid", ["grid"], () => {
  n = get("grid", "plan.n", "count");
  const spacing = get("grid", "plan.spacingKm", "number");
  const planned = get("grid", "plan.captures", "count");
  const localized = get("grid", "summary.localized", "count");
  solv = get("grid", "solv", "array").map((_, i) => {
    const query = get("grid", `solv[${i}].query`, "text"), city = get("grid", `solv[${i}].city`, "text");
    const cityName = city.split(",")[0].trim();
    const key = query.replace(new RegExp(`\\s+${escRe(cityName)}(?:,\\s*[A-Za-z]{2})?$`, "i"), "").toLowerCase();   // "homes for sale Union City" and "homes for sale Union City, CA" are the same product
    if (!products.includes(key)) stop(`STOP: ${label(defs.grid)} has no solv[${i}].query for one of the ${products.length} products (${query})`);
    return { key, city, cityName, points: get("grid", `solv[${i}].points`, "count"), inPack: get("grid", `solv[${i}].pointsInPack`, "count"), in3: get("grid", `solv[${i}].pointsIn3Pack`, "count") };
  });
  pts = get("grid", "points", "array").map((_, i) => ({ city: get("grid", `points[${i}].city`, "text"), i }));
  cities = [...new Set(solv.map((s) => s.cityName))].sort((a, b) => (a === home ? -1 : b === home ? 1 : 0));
  if (!cities.includes(home)) stop(`STOP: ${label(defs.grid)} has no solv[city=${home}]`);
  const per = n * n;
  if (solv.some((s) => s.points !== per)) stop(`STOP: ${label(defs.grid)} has no solv[*].points equal to plan.n x plan.n for every search`);
  const cell = (key, cityName) => { const s = solv.find((x) => x.key === key && x.cityName === cityName); if (!s) stop(`STOP: ${label(defs.grid)} has no solv[query=${key} ${cityName}]`); return s; };
  const gridRows = demand.map((r) => ({ key: r.key, product: r.product, lower: r.lower, value: r.value, cells: cities.map((c) => cell(r.key, c)) }));
  const away = solv.filter((s) => s.cityName !== home);
  put("grid", { per, spacing, cities, captures: planned, localizedAll: localized === planned, products: products.length, rows: gridRows, awayBest: away.length ? Math.max(...away.map((s) => s.in3)) : null, awayCities: [...new Set(away.map((s) => s.cityName))] },
    src("grid", "plan.n, plan.spacingKm, plan.captures, summary.localized", `${n}, ${spacing}, ${planned}, ${localized}`),
    ...solv.map((s) => src("grid", `solv[query=${s.key} ${s.cityName}].pointsInPack / pointsIn3Pack`, `${s.inPack} / ${s.in3}`)));
  })) { hasGrid = false; n = 0; solv = []; pts = []; cities = []; }
  // the local ranking: import-local-rank first, the grid second, neither = no section and no gap line in the copy (the reason goes to the run log)
  const lr = chooseLocalRank(pewp, hasGrid);
  if (lr.source === "import-local-rank") {
    P("localrank", "research/local-rank.json", "CAPTURE", "generatedAt");
    put("localRank", { source: lr.source, seeds: lr.seeds }, src("localrank", "summary.seeds (query, google, bing)", lr.seeds));
  } else if (lr.source === "grid") {
    put("localRank", { source: lr.source, rows: solv.map((x) => ({ query: x.key, city: x.cityName, inPack: x.inPack, in3: x.in3, points: x.points })) }, src("grid", "solv[*].pointsInPack / pointsIn3Pack", solv.map((x) => `${x.key} ${x.cityName} ${x.inPack}/${x.in3}`)));
  } else gaps.push({ section: "local-ranking", reason: lr.reason });

  // ---- the Google listing, other directories, addresses
  let rating = null, reviews = 0, ourName = null;
  section("profile", ["rating", "profileEmpty"], () => {
  rating = get("profile", "reviews.rating", "number");  reviews = get("profile", "reviews.count", "count");
  ourName = get("profile", "name", "text");
  put("rating", { rating: rating.toFixed(1), reviews }, src("profile", "reviews.rating, reviews.count", `${rating}, ${reviews}`));
  // a listing with no Services section is captured as services: null with shown.services "NOT SHOWN ...": that is "lists no services", told apart from "not read"
  const svcList = getMaybe("profile", "services", "array");
  if (svcList === null && !/^NOT SHOWN/.test(getMaybe("profile", "shown.services", "text") || "")) stop(`STOP: ${label(defs.profile)} has no services, and its shown.services does not say the listing shows none`);
  const desc = get("profile", "description", "string"), services = svcList || [];
  put("profileEmpty", { description: desc.trim() === "", services: services.length === 0 }, src("profile", "description, services", { description: desc, services }));
  });
  // the businesses the owner declared related (a teammate, the brokerage): the rows of excluded[] of the approved competitors that carry a relation. They are no
  // rival anywhere: Maps lists and the review count leave them out by their NAME (case and punctuation aside), a client file naming one STOPs the build.
  const related = (() => {
    if (!fs.existsSync(defs.approved.abs)) return []; // a missing file STOPs where it is read below
    const n = (getMaybe("approved", "excluded", "array") || []).length, one = (i) => ({ relation: getMaybe("approved", `excluded[${i}].relation`, "text"), domain: getMaybe("approved", `excluded[${i}].domain`, "text"), name: getMaybe("approved", `excluded[${i}].name`, "text") });
    return Array.from({ length: n }, (_, i) => one(i)).filter((x) => x.relation && (x.domain || x.name));
  })();
  const relName = (nm) => related.find((x) => x.name && nameKey(x.name) === nameKey(nm)) || null;
  const relHost = (d) => related.find((x) => x.domain && hostOf(x.domain) === hostOf(d)) || null;
  const leftOutNote = related.length ? ", related businesses left out" : "";
  // businesses Maps put in the first three around the home city: how many show more reviews than this listing
  const seen = new Map();
  if (hasGrid) for (const p of pts.filter((x) => x.city.split(",")[0].trim() === home)) {
    const t3 = get("grid", `points[${p.i}].top3`, "array");
    t3.forEach((_, j) => {
      const name = get("grid", `points[${p.i}].top3[${j}].name`, "text");
      if (isAd(name) || name === ourName || relName(name)) return;
      const rv = getMaybe("grid", `points[${p.i}].top3[${j}].reviews`, "count"); // a card may show no review count
      if (!seen.has(name) || (rv !== null && (seen.get(name) === null || rv > seen.get(name)))) seen.set(name, rv);
    });
  }
  const withCount = [...seen.values()].filter((v) => v !== null);
  if (hasGrid && D.rating) put("rivalReviews", { more: withCount.filter((v) => v > reviews).length, of: withCount.length, ours: reviews },
    src("grid", `points[city=${home}].top3[*].name/reviews (distinct names, ads left out, our listing left out${leftOutNote})`, `${withCount.filter((v) => v > reviews).length} of ${withCount.length} above ${reviews}`));
  const dirNames = cfg.dirNames || {};
  const printedName = (d) => dirNames[d] || (d.match(/\(([^)]+)\)/) || [])[1] || d.split(/[ (]/)[0].split(".")[0];
  const rank = (d) => { const k = Object.keys(dirNames).indexOf(d); return k < 0 ? Infinity : k; }; // directories.json's order first, the others after in capture order (stable sort)
  let citeRows = [], dirRows = [];
  section("directories", ["directories"], () => {
  citeRows = get("cites", "$", "array").map((row, i) => ({ i, via: row?.via, directory: get("cites", `[${i}].directory`, "text"), status: get("cites", `[${i}].status`, "text"), at: get("cites", `[${i}].capturedAt`, "date") }));
  dirRows = citeRows.filter((r) => r.status === "listed" || (r.status === "not listed" && r.via !== "bing-web-fetch")).map((r) => ({ name: printedName(r.directory), status: r.status, at: r.at, directory: r.directory }));
  dirRows.sort((a, b) => (rank(a.directory) === rank(b.directory) ? 0 : rank(a.directory) < rank(b.directory) ? -1 : 1));
  put("directories", dirRows, ...dirRows.map((r) => src("cites", `[directory=${r.directory}].status (${r.name})`, r.status, r.at)));
  });
  // a service-area listing hides its address: captured as address "" with shown.address "READ AND EMPTY ...": Google Maps is then no row of the address list
  section("addresses", ["addresses"], () => {
  if (D.directories === null) stop("STOP: the directories section is left out, so the Bing address is not read");
  const gRaw = (getMaybe("profile", "address", "string") || "").trim();
  if (!gRaw && !/^READ AND EMPTY/.test(getMaybe("profile", "shown.address", "text") || "")) stop(`STOP: ${label(defs.profile)} has no address, and its shown.address does not say the listing shows none`);
  const gAddr = gRaw ? street(gRaw, home) : null;
  const bingRow = citeRows.find((r) => /bing/i.test(r.directory) && getMaybe("cites", `[${r.i}].address`, "text") !== null);
  const bAddr = bingRow ? street(get("cites", `[${bingRow.i}].address`, "text"), home) : null;
  const fAddr = hand.filing ? street(get("filing", "match:^\\| State filing \\| ([^|]+?) \\|", "text"), home) : null;
  const wAddr = siteAddr === null ? null : street(siteAddr, home);
  const addrRows = [];
  const add = (w2, a) => { const r = addrRows.find((x) => x.address.toLowerCase() === a.toLowerCase()); if (r) r.where.push(w2); else addrRows.push({ where: [w2], address: a }); };
  const addSrc = [...(wAddr === null ? [] : [src("mobile", `${sdPath}.address.streetAddress`, wAddr)]), ...(gAddr === null ? [] : [src("profile", "address", gAddr)])];
  if (wAddr !== null) add("Your website", wAddr);
  if (gAddr !== null) add("Google Maps", gAddr);
  if (bingRow) { add(printedName(bingRow.directory), bAddr); addSrc.push(src("cites", `[directory=${bingRow.directory}].address`, bAddr, bingRow.at)); }
  if (fAddr !== null) { add("State filing", fAddr); addSrc.push(src("filing", 'the line "| State filing | ... |"', fAddr)); }
  put("addresses", addrRows, ...addSrc);
  });

  // ---- profiles on other sites
  section("profiles", ["profiles"], () => {
  const socialRows = get("social", "rows", "array").map((_, i) => ({ platform: get("social", `rows[${i}].platform`, "text"), url: get("social", `rows[${i}].profileUrl`, "text") }));
  const broken = get("social", "summary.linksBroken", "array");
  const NAMES = { instagram: "Instagram", youtube: "YouTube", linkedin: "LinkedIn", tiktok: "TikTok", facebook: "Facebook", x: "X", twitter: "Twitter", pinterest: "Pinterest" };
  const pName = (p) => NAMES[p] || upperFirst(p);
  const brokenNames = socialRows.filter((r) => broken.includes(r.url)).map((r) => pName(r.platform));
  put("profiles", { total: socialRows.length, names: socialRows.map((r) => pName(r.platform)), inCard: sameAs, broken: brokenNames },
    src("social", "rows (length), rows[*].platform", socialRows.map((r) => r.platform)), src("social", "summary.linksBroken", broken),
    src("mobile", `${sdSame}.sameAs (length)`, sameAs));
  });

  // ---- competitors and links
  let rivals = [], ourGraph = null;
  section("rival-sites", ["sitesRead", "rivals", "ourLinks", "usLinks"], () => {
  const approvedRows = get("comp", "approvedRows", "count");
  const sites = get("comp", "sites", "array").map((_, i) => { const status = getMaybe("comp", `sites[${i}].status`, "count"); /* null: the site gave no answer (not read), never a 200 */ return { status, words: status === 200 ? get("comp", `sites[${i}].page.words`, "count") : null, rel: related.length > 0 && relHost(getMaybe("comp", `sites[${i}].domain`, "text")) !== null }; }).filter((s) => !s.rel); // a related business audited from the results is no rival site
  const read = sites.filter((s) => s.status === 200);
  put("sitesRead", { read: read.length, of: approvedRows, allSend: read.length > 0 && read.every((s) => s.words > 0) }, src("comp", "approvedRows; sites[*].status == 200; sites[*].page.words > 0", `${read.length} of ${approvedRows}; ${read.filter((s) => s.words > 0).length} with words`));
  let list = client.rivals;
  if (!list) {
    const rowsN = get("approved", "rows", "array").length;
    list = [];
    for (let i = 0; i < rowsN && list.length < 9; i++) {
      const d = get("approved", `rows[${i}].domain`, "text");
      if (getMaybe("comp", `sites[domain=${d}].status`, "count") !== 200) continue;
      list.push({ domain: d, name: null, type: get("approved", `rows[${i}].note`, "text").split(";")[0].trim(), group: "other" });
    }
  }
  rivals = list.map((r) => {
    const d = r.domain;
    const inGraph = get("auth", `results[domain=${d}].inGraph`, "boolean");
    return { domain: d, name: r.name || get("approved", `rows[domain=${d}].name`, "text"), fromClient: Boolean(r.name), type: r.type, group: r.group,
      words: get("comp", `sites[domain=${d}].page.words`, "count"), sitemap: get("comp", `sites[domain=${d}].sitemap.pages`, "count"), links: inGraph ? get("auth", `results[domain=${d}].linkingDomains`, "count") : null };
  });
  ourGraph = get("auth", `results[domain=${domain}].inGraph`, "boolean");
  put("rivals", rivals, ...rivals.flatMap((r) => [src("comp", `sites[domain=${r.domain}].page.words, .sitemap.pages`, `${r.words}, ${r.sitemap}`), src("auth", `results[domain=${r.domain}].linkingDomains`, r.links === null ? "not in graph" : r.links), src("approved", `rows[domain=${r.domain}] (the name, the type)`, r.type)]));
  put("ourLinks", ourGraph, src("auth", `results[domain=${domain}].inGraph`, ourGraph));
  });
  section("ads", ["ads"], () => {
  get("ads", "rows", "array");   // the file's own list: a file that holds none is of the wrong shape, not "no rival advertises"
  const adRow = (d) => { if (getMaybe("ads", `rows[advertiser=${d}&library=google-transparency].status`, "text") === "blocked") return null; if (getMaybe("ads", `rows[advertiser=${d}&library=google-transparency].library`, "text") === null) return null; const url = get("ads", `rows[advertiser=${d}&library=google-transparency].url`, "text"); const w3 = url.match(/preset-date=Last\+(\d+)\+days/i); const rv = rivals.find((r) => r.domain === d); return { domain: d, name: rv ? rv.name : d, count: get("ads", `rows[advertiser=${d}&library=google-transparency].adCount`, "count"), days: w3 ? Number(w3[1]) : null }; };
  const ads = (client.adsFor || []).map(adRow).filter((a) => a && a.days !== null); // only a count with its window; a rival whose Google page was not tied is left out
  put("ads", ads, ...ads.map((a) => src("ads", `rows[advertiser=${a.domain}&library=google-transparency].adCount, .url (window)`, `${a.count}, last ${a.days} days`)));
  });
  section("link-places", ["linkPlaces"], () => {
  const pursue = get("vet", "summary.PURSUE", "count");
  const vres = get("vet", "results", "array").map((_, i) => ({ verdict: get("vet", `results[${i}].verdict`, "text"), type: get("vet", `results[${i}].type`, "text") }));
  const chambers = vres.filter((r) => r.verdict === "PURSUE" && r.type === "chamber-local");
  const metro = client.linkPlace ? get("opp", `opportunities[domain=${client.linkPlace}].linksToCompetitors`, "count") : null;
  put("linkPlaces", { pursue, chambers: chambers.length, metro }, src("vet", "summary.PURSUE; results[verdict=PURSUE&type=chamber-local] (count)", `${pursue}; ${chambers.length}`),
    ...(metro === null ? [] : [src("opp", `opportunities[domain=${client.linkPlace}].linksToCompetitors`, metro)]));
  });

  // ---- older hand work: mail records, domain renewal, licence wording
  if (hand.mail) section("mail", ["mail"], () => {
    const spf = get("email", "spfRecordCount", "count");
    const dmarcMissing = getMaybe("email", "dmarc.notFound", "text") !== null;
    const sel = Object.keys(get("email", "dkimSelectors", "object"));
    const dkimFound = sel.some((k) => getMaybe("email", `dkimSelectors.${k}.txt`, "text") !== null || getMaybe("email", `dkimSelectors.${k}.cname`, "text") !== null);
    put("mail", { spf, dmarcMissing, dkimFound }, src("email", "spfRecordCount, dmarc.notFound, dkimSelectors[*].txt/cname", { spf, dmarcMissing, dkimFound }));
  }); else put("mail", null);
  if (hand.domain) section("domain-renewal", ["renewBy"], () => {
    const exp = new Date(get("rdap", "events.expiration", "date"));
    put("renewBy", `${exp.getUTCDate()} ${SHORT[exp.getUTCMonth()]} ${exp.getUTCFullYear()}`, src("rdap", "events.expiration", exp.toISOString()));
  }); else put("renewBy", null);
  if (hand.trust) section("licence", ["licenceWords"], () => {
    const lic = get("trust", `${client.handReads.trustKey}.licenceTermsInRenderedText`, "array").length;
    put("licenceWords", lic, src("trust", `${client.handReads.trustKey}.licenceTermsInRenderedText (length)`, lic));
  }); else put("licenceWords", null);


  // ---- page 8: a line stays only if backing.json names its rows and every one of them reads WORKS in the product book
  const backing = get("backing", "$", "object");
  for (const k of Object.keys(backing)) {
    const ids = get("backing", k, "array");
    const states = ids.map((id) => ({ id, state: get("book", `match:^\\| ${escRe(String(id))} [^|]*\\| ([A-Z]+) \\|`, "text") }));
    const works = states.every((s) => s.state === "WORKS");
    put(`v2_${k}`, works, src("backing", k, ids), ...states.map((s) => src("book", `the row "| ${s.id} ... |" state`, s.state)));
  }
  // ---- the approved design: keys of the new pages
  {
    const gLen = (id, field) => get(id, field, "array").length;
    if (D.serp) put("nPages", gLen("serp", "captures"), src("serp", "captures (length)", gLen("serp", "captures")));
    else put("nPages", null);
    if (hasGrid) put("nPoints", gLen("grid", "points"), src("grid", "points (length)", gLen("grid", "points")));
    if (D.ai) put("aiAsked", ASK.length, src("ai", "summary.engines[engine=chatgpt|gemini].status = ok (checked above)", ASK.length));
    else put("aiAsked", null);
    // the tiles: every grid point's own state, by product and city (client-copy-rules.mjs mapsTile), checked against solv
    let gp = [], qOf = [];
    if (hasGrid && !section("maps-tiles", ["mapTiles"], () => {
    if (n !== 3) stop(`STOP: ${label(defs.grid)} has plan.n ${n}, the tile of the copy is 3 by 3`);
    gp = get("grid", "points", "array").map((_, i) => {
      get("grid", `points[${i}].position`, "object");
      return { query: get("grid", `points[${i}].query`, "text"), city: get("grid", `points[${i}].city`, "text"), row: get("grid", `points[${i}].row`, "count"), col: get("grid", `points[${i}].col`, "count"), position: { value: getMaybe("grid", `points[${i}].position.value`, "number") } };
    });
    qOf = solv.map((_, i) => get("grid", `solv[${i}].query`, "text"));
    const tileRows = demand.map((r) => ({ key: r.key, product: r.product, lower: r.lower, cells: cities.map((c) => {
      const i = solv.findIndex((s) => s.key === r.key && s.cityName === c), s = solv[i];
      let t; try { t = mapsTile(gp, qOf[i]); } catch (e) { stop(`STOP: ${label(defs.grid)}: ${e.message}`); }
      if (t.counts["top three"] !== s.in3) stop(`STOP: ${label(defs.grid)}: solv[query=${qOf[i]}].pointsIn3Pack is ${s.in3}, its points show ${t.counts["top three"]} in the top three`);
      if (t.counts["top three"] + t.counts.listed !== s.inPack) stop(`STOP: ${label(defs.grid)}: solv[query=${qOf[i]}].pointsInPack is ${s.inPack}, its points show ${t.counts["top three"] + t.counts.listed} in the list`);
      return { city: c, query: qOf[i], points: t.points, tile: t.tile, counts: t.counts, inPack: s.inPack };
    }) }));
    put("mapTiles", { per: 9, cities, rows: tileRows }, ...tileRows.flatMap((r) => r.cells.map((c) => src("grid", `points[query=${c.query}].position.value (the tile); solv[query=${c.query}].pointsIn3Pack, .pointsInPack`, `${c.counts["top three"]} of ${c.points} in the top three, ${c.inPack} in the list`))));
    })) { gp = []; qOf = []; }
    // ---- page 3: the results lists of the top demand product in the home city (desktop; read from outside the area)
  section("desktop-results", ["serpLists", "textSerp"], () => {
    if (!demand.length) stop(`STOP: no product of the business to ask the desktop results of`);
    const wantQ = `${demand[0].key} ${home}`.toLowerCase(), wants = [wantQ, `${demand[0].key} in ${home}`.toLowerCase()];   // a run asks "<product> <city>" or "<product> in <city>"
    const sc = get("serp", "captures", "array").map((_, i) => ({ i, q: get("serp", `captures[${i}].query`, "text"), e: get("serp", `captures[${i}].engine`, "text"), d: get("serp", `captures[${i}].device`, "text") }));
    const listOf = (eng) => {
      const c = sc.find((x) => wants.includes(x.q.toLowerCase()) && x.e === eng && x.d === "desktop");
      if (!c) stop(`STOP: ${label(defs.serp)} has no desktop capture of "${wantQ}" on ${eng}`);
      const org = get("serp", `captures[${c.i}].organic`, "array").map((_, k) => ({ position: get("serp", `captures[${c.i}].organic[${k}].position`, "count"), domain: get("serp", `captures[${c.i}].organic[${k}].domain`, "text"), title: get("serp", `captures[${c.i}].organic[${k}].title`, "string") }));
      return { query: c.q, read: org.length, first5: org.filter((o) => o.position <= 5).sort((a, b) => a.position - b.position), localized: get("serp", `captures[${c.i}].location.localized`, "boolean"), ours: getMaybe("serp", `captures[${c.i}].ourPosition.value`, "number") };
    };
    const lg = listOf("google"), lb = listOf("bing");
    put("serpLists", { query: lg.query, google: lg, bing: lb }, ...[["google", lg], ["bing", lb]].map(([e, l]) => src("serp", `captures[query=${l.query}&engine=${e}&device=desktop].organic[position<=5] (position, domain, title), .organic (length), .location.localized, .ourPosition.value`, `${l.first5.length} shown of ${l.read} read; localized ${l.localized}; ours ${l.ours}`)));
    put("textSerp", null, ...[["google", lg], ["bing", lb]].flatMap(([e, l]) => [src("serp", `captures[query=${l.query}&engine=${e}&device=desktop].query`, l.query),
      ...l.first5.flatMap((o) => [src("serp", `captures[query=${l.query}&engine=${e}&device=desktop].organic[position=${o.position}].title`, o.title), src("serp", `captures[query=${l.query}&engine=${e}&device=desktop].organic[position=${o.position}].domain`, o.domain)])]));
  });
    // the approved competitors (kind, excluded list) and the names to print
    const aRows = get("approved", "rows", "array").map((_, i) => ({ name: get("approved", `rows[${i}].name`, "text"), domain: getMaybe("approved", `rows[${i}].domain`, "text"), kind: get("approved", `rows[${i}].kind`, "text") }));
    const aEx = (getMaybe("approved", "excluded", "array") || []).map((_, i) => ({ domain: getMaybe("approved", `excluded[${i}].domain`, "text") }));
    put("approvedSet", { rows: aRows, excluded: aEx }, src("approved", "rows[*].name, .domain, .kind; excluded[*].domain", `${aRows.length} rows, ${aEx.length} excluded`));
    const unconf = client.unconfirmedNames || [], exRiv = excludedRivals(client.rivals || [], { excluded: aEx });
    if (exRiv.length) stop(`STOP: the client file names the rival ${exRiv[0]}, which stands on the excluded list of ${label(defs.approved)}`);
    for (const r of client.rivals || []) { const x = relName(r.name); if (x) stop(`STOP: the client file names the rival ${r.name}, a ${x.relation} of the business, which stands on the excluded list of ${label(defs.approved)}`); }
    for (const d of client.adsFor || []) { const x = relHost(d); if (x) stop(`STOP: the client file's adsFor names ${d}, a ${x.relation} of the business, which stands on the excluded list of ${label(defs.approved)}`); }
    for (const r of rivals) { r.printName = nameToPrint(r.domain, r.name, unconf); r.printFrom = r.printName === r.name ? (r.fromClient ? "client" : "approved") : "domain"; } // where the printed name comes from: the client file, the approved sheet, or the domain
    const smType = get("sitemaps", "fetched[0].contentType", "text");
    put("sitemapType", smType, src("sitemaps", "fetched[0].contentType", smType));
  section("speed", ["lcpS", "lcpDeskS", "goodLcpS", "lcpStrategy"], () => {
    const strat = get("psi", "pages[strategy=mobile].strategy", "text");
    put("lcpStrategy", strat, src("psi", "pages[strategy=mobile].strategy", strat));
  });
    // ---- page 4: one row per question, per assistant: named, or the businesses named instead in the order of their first mention in the answer
  section("ai", ["aiGrid", "textAi"], () => {
    const aiR = get("ai", "rows", "array").map((_, i) => ({ i, engine: get("ai", `rows[${i}].engine`, "text"), status: get("ai", `rows[${i}].status`, "text") })).filter((r) => r.status === "ok" && ASK.includes(r.engine));
    const qs = [];
    for (const r of aiR) {
      const qt = get("ai", `rows[${r.i}].question`, "text"), named = get("ai", `rows[${r.i}].named`, "boolean");
      let row = qs.find((x) => x.question === qt);
      if (!row) qs.push(row = { question: qt, type: get("ai", `rows[${r.i}].type`, "text") });
      if (row[r.engine]) stop(`STOP: ${label(defs.ai)} has two ok rows for the question "${qt}" on ${r.engine}`);
      let instead = [];
      if (!named) {
        const file = get("ai", `rows[${r.i}].file`, "text");
        const names = get("ai", `rows[${r.i}].competitorsNamed`, "array").map((_, k) => get("ai", `rows[${r.i}].competitorsNamed[${k}]`, "text"));
        const o = namesByFirstMention(get(aicap(file), "answerText", "text"), names);
        if (o.unfound.length) stop(`STOP: ${label(defs[aicap(file)])} does not hold the name ${o.unfound[0]} that ${label(defs.ai)} rows[${r.i}] lists`);
        instead = o.names;
      }
      row[r.engine] = { named, instead };
    }
    for (const x of qs) for (const e of ASK) if (!x[e]) stop(`STOP: ${label(defs.ai)} has no ok row for the question "${x.question}" on ${e}`);
    put("aiGrid", { rows: qs }, src("ai", "rows[status=ok, engine=chatgpt|gemini].question, .type, .named, .competitorsNamed (ordered by the first mention in captures/ai/<file>.answerText)", `${qs.length} questions`));
    put("textAi", null, ...qs.flatMap((x) => [src("ai", `rows[question=${x.question}].question`, x.question), ...ASK.flatMap((e) => x[e].instead.map((nm) => src("ai", `rows[question=${x.question}&engine=${e}].competitorsNamed[name=${nm}]`, nm)))]));
  });
    // ---- page 5: who Maps shows in its first three (top demand product, home city): the pack rows at position 1 to 3, never top3
    let ms = null, msQ = null;
    if (hasGrid && D.mapTiles) {
    const msOk = section("maps-shown", ["mapShown", "textMaps"], () => {
    const msAt = solv.findIndex((s) => s.key === demand[0].key && s.cityName === home); msQ = qOf[msAt];
    const msIdx = gp.map((p, i) => (p.query === msQ && p.city === solv[msAt].city ? i : -1)).filter((i) => i >= 0);
    const msPts = msIdx.map((i) => ({ query: msQ, city: gp[i].city, pack: get("grid", `points[${i}].pack`, "array").map((_, k) => ({ position: get("grid", `points[${i}].pack[${k}].position`, "count"), name: get("grid", `points[${i}].pack[${k}].name`, "text"), reviews: getMaybe("grid", `points[${i}].pack[${k}].reviews`, "count") })) }));
    // the client's name is the data layer's own `ourName` (profile name, read above): 127 of 162 real points have `ours` null, so a point's `ours.name` is never read
    try { ms = mapsFirstThree(related.length ? msPts.map((p) => ({ ...p, pack: p.pack.filter((r) => !relName(r.name)) })) : msPts, msQ, ourName); } catch (e) { stop(`STOP: ${label(defs.grid)}: ${e.message}`); } // a related business is no one Maps shows
    put("mapShown", { query: msQ, points: ms.points, rows: ms.rows, clientAt: ms.rows.findIndex((r) => r.isTheClient) }, src("grid", `points[query=${msQ}].pack[position<=3] (name, reviews); the client is profile name${leftOutNote}`,`${ms.rows.length} businesses over ${ms.points} points`));
    });
    if (!msOk) { ms = null; D.mapTiles = null; S.mapTiles = []; }   // page 5 shows the tiles and the first three together, or neither
    }
    const usN = ourGraph ? get("auth", `results[domain=${domain}].linkingDomains`, "count") : null;
    if (D.rivals) put("usLinks", usN, src("auth", `results[domain=${domain}].linkingDomains`, usN === null ? "not in graph" : usN));
    // ---- the texts the pages print that come from a file: one source for each, read by the pages' TX() into a sheet row of kind text

    if (D.rivals) put("textRival", null, ...rivals.filter((r) => r.printFrom !== "client").map((r) => (r.printFrom === "domain" ? src("comp", `sites[domain=${r.domain}].domain`, r.domain) : src("approved", `rows[domain=${r.domain}].name`, r.name))));

    if (hasGrid && ms) put("textMaps", null, ...ms.rows.map((r) => src("grid", `points[query=${msQ}].pack[position<=3&name=${r.name}].name`, r.name)));
    // the city names the pages print: from the grid when there is one, else the home city of the business file (pages 6 and 7 name it; a run with no grid still holds)
    put("textPlaces", null, ...(hasGrid ? cities.map((c) => src("grid", `solv[cityName=${c}].city (the part before the comma)`, solv.find((s) => s.cityName === c).city)) : [src("business", `locations[0].serviceArea[cityName=${home}].city (the part before the comma)`, home)]));
    if (D.directories) put("textDirs", null, ...dirRows.map((r) => src("cites", `[directory=${r.directory}].directory (printed as ${r.name})`, r.directory, r.at)));
    put("textProducts", null, ...products.map((p) => (D.productPages !== null ? src("index", `rows[engine=google].serviceChecks[service=${p}].service`, p) : src("bing", `keywords[related=false&service=${p}].query`, p))));
    // @@KEYS (job R2b adds its keys above this line; keep it verbatim)
  }
  return { D, S, fmt, labelOf, gaps, dropped };
}
