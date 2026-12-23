// Competitor discovery, step 2 of the overhaul mode (contract C3): turns what the discovery agents found into ONE sourced list the owner can read and approve.
// Usage: node competitors-discover.mjs <target> [--cwd DIR] [--candidates FILE.json] [--pewp DIR]
// Reads (all optional, at least one must exist):
//   <pewp>/inputs/competitors-*.md          markdown tables written from the agents' answers (any column layout that has a Domain or a Handle column;
//                                           other tables, such as a verdict table under "Your named candidates", are NOT competitors and are ignored)
//   <pewp>/research/competitors-candidates.json   (or --candidates FILE)  rows already in the shape below, written by an agent
// Writes <pewp>/research/competitors-proposed.json and competitors-proposed.md:
//   { step:"competitors-discover", generatedAt, business, source:[files], rows:[{ name, domain|null, handle|null, platform, kind, evidenceUrl|null,
//     closeness 1..5, note }], needsEvidence:[names], dropped:[{name, why}] }
//   platform: web | instagram | tiktok | youtube | substack | newsletter | facebook | pinterest | x | other
//   kind: publisher | social-curator | paid-media | agency | brokerage-program | design-broker | marketplace | other
// A row's evidenceUrl is the first URL in its table row; a row with none is kept with evidenceUrl null and listed in needsEvidence: approve.mjs refuses
// the list while any such row exists. A closeness that is not a whole number 1..5 becomes 3 with the note "closeness defaulted". The same account or site
// listed in two files is one row (the first file wins, the note says where else it was listed).
// Social accounts are competitors too: they stay in the list and the offsite plan; only rows WITH a domain are fed to the link comparison (authority.mjs).
// With nothing to read: prints the discovery brief for the main session and exits 3. Scripts never search the web themselves.
// Exit 0 written, 3 nothing to read (the brief is printed), 2 usage.
import fs from "node:fs";
import path from "node:path";
import { context, J, W, iso, domainOf, runCli } from "./research-lib.mjs";
import { hostOf, nameKey, relatedOf } from "./lib-related.mjs";

export const PLATFORMS = ["web", "instagram", "tiktok", "youtube", "substack", "newsletter", "facebook", "pinterest", "x", "other"];
export const KINDS = ["publisher", "social-curator", "paid-media", "agency", "brokerage-program", "design-broker", "marketplace", "other"];
// hosts that are a platform or a link-in-bio page, never the competitor's own site (they must not reach the link comparison)
export const NOT_OWN_SITE = /^(linktr\.ee|lnk\.bio|beacons\.ai|bio\.link|campsite\.bio|instagram\.com|youtube\.com|youtu\.be|tiktok\.com|facebook\.com|pinterest\.com|x\.com|twitter\.com|substack\.com|linkedin\.com)$/i;

// ---------- the owner's own answers: names and sites ----------
// Portals and big brokerages are marketplaces: listed apart, never one of the owner's rivals and never put in place of one.
export const MARKETPLACE_HOSTS = /(^|\.)(zillow|redfin|realtor|compass|homes|trulia|movoto|opendoor|apartments|loopnet|rightmove|zoopla)\.(com|ca|co\.uk)$/i;
export const isMarketplace = (d) => MARKETPLACE_HOSTS.test(String(d || ""));
const looksLikeDomain = (s) => !/\s/.test(s) && /\.[a-z]{2,}$/i.test(s);
// business.competitors (the owner's answers, in her order) -> one row each. lookup(name) -> { domain, url } | null (injected: the real one is the reach-like-a-person step; scripts here never search).
export async function ownerNamed(list, lookup = async () => null) {
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const name = String(entry ?? "").trim(); if (!name) continue;
    let site = null, url = null, siteReason = null, portal = null;
    if (looksLikeDomain(name)) { site = domainOf(name); url = `https://${site}/`; }
    else {
      let f = null; try { f = await lookup(name); } catch (e) { siteReason = `no site found: the lookup failed (${String(e?.message || e).slice(0, 80)})`; }
      const d = f?.domain ? domainOf(String(f.domain)) : null;
      if (d && isMarketplace(d)) { portal = { name: f.name || d, domain: d, evidenceUrl: f.url || null, why: `the lookup for "${name}" found only a portal` }; siteReason = `no site found: only a portal (${d}) came up, it is listed under marketplaces`; }
      else if (d) { site = d; url = f.url || `https://${d}/`; }
      else if (!siteReason) siteReason = "no site found for this name in public data";
    }
    out.push({ row: { name, ownerNamed: true, site, domain: site, handle: null, platform: "web", kind: "other", evidenceUrl: url, closeness: 5, siteReason, note: [site ? `site found for the owner's answer "${name}"` : siteReason, "named by the owner"].filter(Boolean).join("; ") }, portal });
  }
  return out;
}

// ---------- markdown tables ----------
const cellsOf = (line) => {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
};
const isSeparator = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const plain = (s) => String(s ?? "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]+/g, "").replace(/\s+/g, " ").trim();
const URL_RE = /https?:\/\/(?:[^\s()<>|;,]|\([^\s()<>|]*\))+/i;
export const firstUrl = (s) => { const m = String(s ?? "").match(URL_RE); return m ? m[0].replace(/[.,;:!?]+$/, "") : null; };

// every table that has a Domain or a Handle column: { header:[...], rows:[[cells]] }
export function tablesOf(md) {
  const lines = String(md).replace(/\r/g, "").split("\n"), out = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim().startsWith("|") || !isSeparator(lines[i + 1])) continue;
    const header = cellsOf(lines[i]).map((h) => plain(h).toLowerCase());
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith("|"); j++) rows.push(cellsOf(lines[j]));
    i = j - 1;
    if (header.some((h) => /^(domain|handle)\b/.test(h))) out.push({ header, rows });
  }
  return out;
}

// ---------- inference ----------
export function platformOf({ platformText = "", handle = null, domain = null, url = null }) {
  const tokens = String(platformText).toLowerCase().split(/[,/;+&]|\band\b/).map((t) => t.trim()).filter(Boolean);
  for (const t of tokens) {
    if (/^(ig|instagram)\b/.test(t)) return "instagram";
    if (/^tiktok\b/.test(t)) return "tiktok";
    if (/^(youtube|yt)\b/.test(t)) return "youtube";
    if (/^substack\b/.test(t)) return "substack";
    if (/^newsletter\b/.test(t)) return "newsletter";
    if (/^(facebook|fb)\b/.test(t)) return "facebook";
    if (/^pinterest\b/.test(t)) return "pinterest";
    if (/^(x|twitter)\b/.test(t)) return "x";
    if (/^(site|web|website|portal)\b/.test(t)) return "web";
  }
  const host = (u) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ""); } catch { return ""; } };
  for (const h of [domain && host(domain), url && host(url)].filter(Boolean)) {
    if (/(^|\.)instagram\.com$/.test(h)) return "instagram";
    if (/(^|\.)youtube\.com$|^youtu\.be$/.test(h)) return "youtube";
    if (/(^|\.)tiktok\.com$/.test(h)) return "tiktok";
    if (/(^|\.)facebook\.com$/.test(h)) return "facebook";
    if (/(^|\.)pinterest\.com$/.test(h)) return "pinterest";
    if (/(^|\.)(x|twitter)\.com$/.test(h)) return "x";
    if (/(^|\.)substack\.com$/.test(h)) return "substack";
  }
  if (handle) return "other";
  return "web";
}
export function kindOf(typeText) {
  const t = String(typeText || "").toLowerCase();
  if (/paid media/.test(t)) return "paid-media";
  if (/brokerage program/.test(t)) return "brokerage-program";
  if (/agency|reseller|studio/.test(t)) return "agency";
  if (/curator|\big\b|instagram/.test(t)) return "social-curator";
  if (/publisher/.test(t)) return "publisher";
  if (/\bbroker/.test(t)) return "design-broker";
  if (/marketplace/.test(t)) return "marketplace";
  return "other";
}
const SOCIAL = new Set(["instagram", "tiktok", "youtube", "substack", "newsletter", "facebook", "pinterest", "x"]);
const domainFrom = (text) => {
  const m = plain(text).toLowerCase().match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?=[\s/,;)(]|$)/);
  if (!m) return null;
  const d = m[1];
  return NOT_OWN_SITE.test(d) ? null : d;
};
const handleFromUrl = (platform, text) => {
  const re = { instagram: /instagram\.com\/([A-Za-z0-9._]+)/i, tiktok: /tiktok\.com\/@([A-Za-z0-9._]+)/i, youtube: /youtube\.com\/@?([A-Za-z0-9._-]+)/i, x: /(?:x|twitter)\.com\/([A-Za-z0-9_]+)/i }[platform];
  const m = re && String(text).match(re);
  return m && !/^(p|reel|explore|channel|watch)$/i.test(m[1]) ? "@" + m[1] : null;
};
const closenessOf = (text) => {
  const m = plain(text).match(/^\W*([1-5])(?!\d|\.\d)/);
  return m ? Number(m[1]) : null;
};

// one table row -> a normalised row, or { dropped } when it names nobody
export function rowFromTable(header, cells, file) {
  const col = (re) => header.findIndex((h) => re.test(h));
  const at = (i) => (i >= 0 ? cells[i] ?? "" : "");
  const iHandle = col(/^handle\b/), iDomain = col(/^domain\b/), iName = col(/^name\b/), iType = col(/^type\b/), iClose = col(/closeness/), iPlatform = col(/^platform\b/), iDesc = col(/^what (they|the)\b/);
  const rowText = cells.join(" | ");
  const nameCell = plain(at(iName >= 0 ? iName : iHandle >= 0 ? iHandle : iDomain));
  const domain = domainFrom(at(iDomain >= 0 ? iDomain : -1));
  const handleCell = at(iHandle);
  let handle = (plain(handleCell).match(/^@[\w.]+/) || [null])[0];
  const rawDomain = plain(at(iDomain));
  let platform = platformOf({ platformText: plain(at(iPlatform)), handle, domain: domain || rawDomain, url: domain || rawDomain ? null : firstUrl(rowText) });
  let platformNote = null;
  if (!handle && SOCIAL.has(platform)) {
    handle = handleFromUrl(platform, rowText);
    if (!handle && !domain) for (const p of ["instagram", "tiktok", "youtube", "x"]) { const h = handleFromUrl(p, rowText); if (h) { handle = h; platform = p; platformNote = `platform ${p} taken from its profile URL`; break; } }
  }
  const typeText = iType >= 0 ? plain(at(iType)) : "";
  let kind, kindNote = null;
  if (iType >= 0) kind = kindOf(typeText);
  else if (SOCIAL.has(platform) || handle) kind = "social-curator";
  else { // a table with no Type column (websites): a publisher unless the row says it is a brokerage or an agency selling editorial
    const desc = plain(at(iDesc >= 0 ? iDesc : 1)).toLowerCase();
    kind = /\b(brokerage|brokers?|compass-licensed|agency)\b/.test(desc) && /editorial/.test(desc) ? "design-broker" : "publisher";
    kindNote = `kind inferred from the description (${file} has no Type column)`;
  }
  const closeness = closenessOf(at(iClose));
  const descCell = plain(at(iDesc >= 0 ? iDesc : iType >= 0 ? iType + 1 : 1));
  const name = nameCell || domain || handle;
  if (!name || (!domain && !handle)) return { dropped: { name: name || "(no name)", why: "no domain and no handle (an account or a site must be named to be tracked)" } };
  const extra = (plain(at(iDomain)).match(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi) || []).filter((d) => d.toLowerCase() !== domain && !NOT_OWN_SITE.test(d));
  return {
    row: {
      name, domain: domain ? domainOf(domain) : null, handle: handle || null, platform, kind, evidenceUrl: firstUrl(rowText), closeness: closeness ?? 3,
      note: [descCell.slice(0, 160), kindNote, platformNote, extra.length ? `also: ${extra.join(", ")}` : null, closeness == null ? "closeness defaulted" : null, `from ${file}`].filter(Boolean).join("; "),
    },
  };
}

export function parseCompetitorsMd(md, file = "inputs/competitors.md") {
  const rows = [], dropped = [];
  for (const t of tablesOf(md)) for (const cells of t.rows) { const r = rowFromTable(t.header, cells, file); if (r.row) rows.push(r.row); else dropped.push(r.dropped); }
  return { rows, dropped };
}

// one site, however its address is written: www. and a site's own subdomain are that site; on a shared host each address is its own
const SHARED_HOST = /(^|\.)(pages\.dev|github\.io|wordpress\.com|blogspot\.com|wixsite\.com|squarespace\.com|weebly\.com|web\.app|business\.site|vercel\.app|netlify\.app|google\.com)$/;
export function siteOf(address) {
  const h = String(address ?? "").toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:?#].*$/, "").replace(/^www\./, "");
  if (/^[\d.]+$/.test(h) || SHARED_HOST.test(h)) return h;
  return h.split(".").slice(/\.(com?|org|net|ac|gov)\.[a-z]{2}$/.test(h) ? -3 : -2).join(".");
}
// one name, however its company ending and "and" are written
export const coreName = (s) => String(s ?? "").toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter((w) => w && !/^(llc|inc|co|company|corp|ltd|pllc|llp|the|and)$/.test(w)).join("");
// the rivals step's rows and the web search's (web-rivals.mjs): a rival named by both, by domain or by name, stands once
export function addUp(rows, web) {
  const out = rows.map((r) => ({ ...r }));
  for (const w of web) {
    const r = out.find((x) => (w.domain && x.domain && hostOf(x.domain) === hostOf(w.domain)) || coreName(x.name) === coreName(w.name));
    if (!r) { out.push(w); continue; }
    r.domain ||= w.domain;
    if (!String(r.note || "").includes("also named by web search")) r.note = [r.note, "also named by " + String(w.note || "web search").split(";")[0]].filter(Boolean).join("; ");
  }
  return out;
}

// rows already in the C3 shape (an agent wrote them): validated and normalised the same way
export function normaliseCandidate(c, file = "competitors-candidates.json") {
  if (!c || typeof c !== "object") return { dropped: { name: "(not an object)", why: "a row must be an object" } };
  const domain = c.domain ? domainOf(String(c.domain)) : null, handle = c.handle ? (String(c.handle).startsWith("@") ? String(c.handle) : "@" + c.handle) : null;
  const name = String(c.name || domain || handle || "").trim();
  // a rival the web search only names (no own site found) is kept, apart from the rows the owner signs
  if (name && !domain && !handle && c.foundBy === "web search") return { noSite: { name, evidenceUrl: c.evidenceUrl || null, note: String(c.note || "") } };
  if (!name || (!domain && !handle)) return { dropped: { name: name || "(no name)", why: "no domain and no handle" } };
  const closeOk = Number.isInteger(c.closeness) && c.closeness >= 1 && c.closeness <= 5;
  const url = typeof c.evidenceUrl === "string" && /^https?:\/\//i.test(c.evidenceUrl.trim()) ? c.evidenceUrl.trim() : null;
  const platform = PLATFORMS.includes(c.platform) ? c.platform : platformOf({ handle, domain, url });
  const kind = KINDS.includes(c.kind) ? c.kind : "other";
  return { row: { name, domain, handle, platform, kind, evidenceUrl: url, closeness: closeOk ? c.closeness : 3, ...(typeof c.sells === "string" && c.sells ? { sells: c.sells.slice(0, 120) } : {}), ...(Number.isInteger(c.searches) ? { searches: c.searches, ...(Number.isInteger(c.searchesOf) ? { searchesOf: c.searchesOf } : {}) } : {}), note: [c.note && String(c.note).slice(0, 200), !KINDS.includes(c.kind) ? `kind "${c.kind ?? ""}" is not one of ${KINDS.join("|")}: set to other` : null, !closeOk ? "closeness defaulted" : null, `from ${file}`].filter(Boolean).join("; ") } };
}

// the same account or site in two files is one row; the first file wins
export function mergeRows(rows) {
  const seen = new Map(), out = [];
  for (const r of rows) {
    const k = `${r.platform}|${String(r.handle || r.domain).toLowerCase()}`;
    const first = seen.get(k);
    if (!first) { seen.set(k, r); out.push(r); continue; }
    first.note += `; also listed in ${(r.note.match(/from (\S+)$/) || [])[1] || "another file"} as ${r.kind}, closeness ${r.closeness}`;
    if (!first.evidenceUrl && r.evidenceUrl) first.evidenceUrl = r.evidenceUrl;
  }
  return out;
}

export function brief(ctx, outFile) {
  const b = ctx.business;
  return [
    `Competitor discovery is the main session's job (scripts never search). Nothing to read yet: no inputs/competitors-*.md and no research/competitors-candidates.json under ${ctx.pewp}.`,
    b ? `The business: ${b.name} (${b.kind}). Offer: ${b.offer}.${b.notOffer ? ` NOT: ${b.notOffer}.` : ""}${b.vocabulary?.length ? ` Its own words: ${b.vocabulary.join(", ")}.` : ""}` : `No business.json yet: run intake first so the search is aimed at the right business.`,
    ``,
    `Search EVERY kind, in this order, and write the answers as markdown tables in ${path.join(ctx.pewp, "inputs")}/competitors-<group>.md (a Domain or a Handle column, a Closeness column 1 to 5, one source URL in each row), or as ${path.join(ctx.rdir, "competitors-candidates.json")}:`,
    `  1. websites that rank for the business's searches and publish the same kind of thing (publisher)`,
    `  2. social accounts that do the same: Instagram, TikTok, YouTube, Substack and other newsletters (social-curator). Social accounts are competitors too; they are not optional.`,
    `  3. paid media and listing portals that sell the same exposure (paid-media)`,
    `  4. agencies and resellers that sell the same bundle as a service (agency)`,
    `  5. brokerage programs and design-led brokers that market the same thing (brokerage-program, design-broker)`,
    ``,
    `Shape of each row: { name, domain|null, handle|null, platform: ${PLATFORMS.join("|")}, kind: ${KINDS.join("|")}, evidenceUrl, closeness: 1..5, note }.`,
    `One evidence URL per row (a page that shows the competitor does this). A row with no URL is kept but the owner cannot approve the list until it has one.`,
    `Then run: node competitors-discover.mjs <target> ; it writes ${outFile} (and .md). The owner reads the table and approves: node approve.mjs <target> competitors --by "<owner name>".`,
  ].join("\n");
}

// the words a person who signs reads for each state (rivals-check.mjs: seven states); the host is read from the reason, because a row that is not shown has no evidence URL
const STATE_WORDS = { shown: () => "shown", "name-missing": () => "page does not name it", "not-found": () => "page not found", "http-error": (c, h) => "not checked: " + c + " from " + h, "rate-limited": (c, h) => "not checked: 429 from " + h, "no-answer": (c, h) => "no answer from " + h, "not-checked": () => "not checked" };
const stateCell = (r) => { const m = /(?:^|\s)(\d{3}) from /.exec(r.stateReason || ""), h = /https?:\/\/([^/\s]+)/.exec(r.stateReason || ""); return (STATE_WORDS[r.state] || STATE_WORDS["not-checked"])(m ? m[1] : "", h ? h[1] : "the page"); };
export function table(doc) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|");
  const L = [`# Competitors proposed for ${doc.business || "the business"} (${doc.generatedAt.slice(0, 10)})`, "",
    `${doc.rows.length} rows from ${doc.source.length ? doc.source.join(", ") : "no file"}. Closeness 5 = nearest. Read it, strike out what is wrong, then approve: ${"`"}node approve.mjs <target> competitors --by "<owner name>"${"`"}.`, ""];
  if (doc.needsEvidence.length) L.push(`**Needs an evidence URL before it can be approved (${doc.needsEvidence.length}):** ${doc.needsEvidence.join("; ")}`, "");
  if ((doc.excluded || []).some((x) => x.relation)) L.push(`Left out (related to the business, never a competitor): ${doc.excluded.filter((x) => x.relation).map((x) => `${x.name || x.domain} (${x.relation})`).join("; ")}`, "");
  if ((doc.marketplaces || []).length) L.push(`Marketplaces (portals and large brokerages, listed apart, not the owner's rivals): ${doc.marketplaces.map((m) => `${m.name} (${m.domain})`).join("; ")}`, "");
  if (doc.dropped.length) L.push(`Left out (nobody to track): ${doc.dropped.map((d) => `${d.name} (${d.why})`).join("; ")}`, "");
  if ((doc.noSite || []).length) L.push(`Named by web search, no own site found (not rows to sign): ${doc.noSite.map((n) => `${n.name} (${n.note})`).join("; ")}`, "");
  L.push("| # | Name | Where | Kind | Closeness | Evidence | State |", "|---|---|---|---|---|---|---|");
  doc.rows.forEach((r, i) => L.push(`| ${i + 1} | ${esc(r.name)} | ${esc(r.ownerNamed && !r.site ? r.siteReason : [r.handle, r.domain].filter(Boolean).join(" · ") + ` (${r.platform})`)} | ${r.kind} | ${r.closeness} | ${r.evidenceUrl ? esc(r.evidenceUrl) : "**none**"} | ${esc(stateCell(r))} |`));
  return L.join("\n") + "\n";
}

// the step: returns { status:"written", doc, files } or { status:"nothing", brief }
export function run(ctx, { candidatesFile = null, named = [] } = {}) {
  const inputsDir = path.join(ctx.pewp, "inputs"), outJson = path.join(ctx.rdir, "competitors-proposed.json"), outMd = path.join(ctx.rdir, "competitors-proposed.md");
  const mds = fs.existsSync(inputsDir) ? fs.readdirSync(inputsDir).filter((f) => /^competitors-.+\.md$/i.test(f)).sort() : [];
  const candFile = candidatesFile ? path.resolve(candidatesFile) : path.join(ctx.rdir, "competitors-candidates.json");
  const hasCand = fs.existsSync(candFile);
  if (!mds.length && !hasCand && !named.length) return { status: "nothing", brief: brief(ctx, outJson) };
  const rows = [], dropped = [], noSite = [], source = [], perFile = {};
  let chosenFor = null;   // AUDIENCE-CONFIRM: the audience the candidates were proposed for rides along; with rows written in by hand beside them the list claims none
  for (const f of mds) {
    const r = parseCompetitorsMd(fs.readFileSync(path.join(inputsDir, f), "utf8"), `inputs/${f}`);
    rows.push(...r.rows); dropped.push(...r.dropped); source.push(`inputs/${f}`); perFile[`inputs/${f}`] = r.rows.length;
  }
  if (hasCand) {
    const j = J(candFile, undefined), list = Array.isArray(j) ? j : Array.isArray(j?.rows) ? j.rows : null;
    chosenFor = rows.length ? null : j?.chosenFor || null;
    if (!list) throw new Error(`${candFile} is not a list of rows (an array, or {"rows":[...]}): fix it, then run again`);
    const rel = path.isAbsolute(candidatesFile || "") ? candFile : `research/${path.basename(candFile)}`;
    for (const c of list) { const r = normaliseCandidate(c, path.basename(candFile)); if (r.row) rows.push(r.row); else if (r.noSite) noSite.push(r.noSite); else dropped.push(r.dropped); }
    source.push(rel); perFile[rel] = list.length;
  }
  // a business the record declares related (a teammate, the brokerage) is never a competitor: it stands in excluded[] with the relation as the reason
  // (the rows an earlier `approve.mjs --exclude` wrote keep their who and when)
  const prev = (J(outJson, {})?.excluded || []).filter((x) => x && x.relation), key = (x) => `${hostOf(x.domain)}|${nameKey(x.name)}`;
  const excluded = [...prev, ...relatedOf(ctx.pewp).rows.filter((x) => !prev.some((p) => key(p) === key(x))).map((x) => ({ domain: x.domain, name: x.name, relation: x.relation, reason: `declared ${x.relation} of the business` }))];
  const isRel = (r) => excluded.some((x) => (x.domain && hostOf(r.domain) === x.domain) || (x.name && nameKey(r.name) === nameKey(x.name)));
  // the owner's own answers come first, in her order; a marketplace is listed apart; a discovered row on an owner-named site is that rival, not a second row
  const marketplaces = named.filter((n) => n.portal).map((n) => n.portal);
  const ownRows = named.map((n) => n.row).filter((r) => !isRel(r));
  const ownDomains = new Set(ownRows.map((r) => r.domain).filter(Boolean));
  const found = mergeRows(rows).filter((r) => !isRel(r));
  // a discovered row is a marketplace when it says so (kind) or, for a real-estate business, when its host is a known portal or national brokerage (a media business may well compete with one)
  const realEstate = /real-estate|realtor|broker/i.test(`${ctx.business?.kind || ""} ${ctx.business?.industry || ""}`);
  const portalRow = (r) => r.kind === "marketplace" || (realEstate && r.domain && isMarketplace(r.domain));
  for (const r of found) if (portalRow(r) && !marketplaces.some((m) => m.domain === r.domain)) marketplaces.push({ name: r.name, domain: r.domain, evidenceUrl: r.evidenceUrl, why: r.kind === "marketplace" ? "kind marketplace: not one of the owner's rivals" : "a portal or large brokerage: not one of the owner's rivals" });
  const discovered = found.filter((r) => !portalRow(r) && !(r.domain && ownDomains.has(r.domain))).sort((a, b) => (b.searches || 0) - (a.searches || 0) || b.closeness - a.closeness); // most of our searches first (rivals.mjs bySearches), then closeness; stable: file order within both
  for (const r of found) if (r.domain && ownDomains.has(r.domain)) { const o = ownRows.find((x) => x.domain === r.domain); if (looksLikeDomain(o.name)) { o.answer = o.name; o.name = r.name; } o.note += `; also found by discovery as "${r.name}" (${r.kind})`; }
  const merged = [...ownRows, ...discovered];
  const unsited = noSite.filter((n) => !isRel(n) && !merged.some((r) => coreName(r.name) === coreName(n.name)));
  const doc = { step: "competitors-discover", generatedAt: iso(), business: ctx.domain || null, source, ...(chosenFor ? { chosenFor } : {}), rows: merged, needsEvidence: merged.filter((r) => !r.evidenceUrl && !r.ownerNamed).map((r) => r.name), dropped, ...(marketplaces.length ? { marketplaces } : {}), ...(excluded.length ? { excluded } : {}), ...(unsited.length ? { noSite: unsited } : {}), readPerFile: perFile };
  W(outJson, doc);
  W(outMd, table(doc));
  return { status: "written", doc, files: [outJson, outMd] };
}

await runCli(import.meta.url, "node competitors-discover.mjs <target> [--cwd DIR] [--candidates FILE.json] [--pewp DIR]", [], async (a) => {
  let ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  if (a.get("pewp")) { // --pewp names the state folder directly (like approve.mjs)
    const pewp = path.resolve(a.get("pewp")), business = J(path.join(pewp, "business.json"));
    ctx = { ...ctx, pewp, rdir: path.join(pewp, "research"), business, domain: business?.domain || ctx.domain };
  }
  // the owner's named rivals: their sites come from research/competitor-sites.json ({"<name>": {"domain", "url"}}, written by the browse step that reads public pages like a person); none there = site null with a reason
  const sites = J(path.join(ctx.rdir, "competitor-sites.json"), {});
  const named = await ownerNamed(ctx.business?.competitors, async (n) => sites?.[n] ?? null);
  const r = run(ctx, { candidatesFile: a.get("candidates"), named });
  if (r.status === "nothing") { console.log(r.brief); console.log(`BLOCKED: no competitor files to read. The main session runs the discovery above, saves the answers, then runs this again.`); process.exitCode = 3; return; }
  const d = r.doc;
  const by = {}; for (const x of d.rows) by[x.kind] = (by[x.kind] || 0) + 1;
  console.log(`WROTE ${r.files[0]}`);
  console.log(`  ${d.rows.length} rows (${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ")}); ${d.rows.filter((x) => x.domain).length} with a domain (fed to the link comparison), ${d.rows.filter((x) => !x.domain).length} without (kept for the report and the offsite plan)`);
  for (const [f, n] of Object.entries(d.readPerFile)) console.log(`  read ${f}: ${n} rows`);
  if (d.dropped.length) console.log(`  left out ${d.dropped.length}: ${d.dropped.map((x) => x.name).join("; ")}`);
  if (d.needsEvidence.length) console.log(`NEEDS EVIDENCE ${d.needsEvidence.length}: ${d.needsEvidence.join("; ")}. approve.mjs competitors refuses until each has a URL.`);
  console.log(`Next: the owner reads ${r.files[1]} and approves: node approve.mjs ${a._[0]} competitors --by "<owner name>"`);
});
