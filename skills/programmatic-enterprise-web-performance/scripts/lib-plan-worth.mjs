// lib-plan-worth.mjs: what the page plan does with the worth check (job PHRASE-WORTH part 3). From research/phrase-worth.json (does the client sell it,
// how near is the searcher to hiring), the held results pages (can this client win a place there) and the newest snapshot (the pages the client has).
// Three judgments per page, each with its reason, source and date: never one mixed score, never a rank, never a percent.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { contextOf, readPhrases } from "./lib-phrase-worth.mjs";
import { latestComplete } from "./live-target.mjs";
import { normPath } from "./lib-site.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_RESULTS = 10, OPEN_FIRMS = 3;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const day = (s) => { const m = String(s ?? "").match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
export const spoken = (d) => +d.slice(8, 10) + " " + MONTHS[+d.slice(5, 7) - 1] + " " + d.slice(0, 4);
export const NOT_CHECKED = () => ({ value: null, reason: "not checked yet", source: null, date: null });

// ---------------------------------------------------------------- (4) can this client win a place there: who is on the held results page
const hostOf = (o) => String(o?.domain || String(o?.url ?? "").replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0]).toLowerCase().replace(/^www\./, "");
const under = (host, list) => list.some((h) => host === h || host.endsWith("." + h));
const publicBody = (host) => /\.(gov|edu)$/.test(host) || /\.(gov|edu|k12)\./.test(host);
// portals and national brands: rules/directory-domains.json and the industry's own list; big brokerages: the industry's list. complete: false = the trade has
// no list of its big names, so a site not on the general list may be a big one: it is named, and never called a small local firm
export function siteLists(skillDir = path.join(here, ".."), industry = null) {
  const known = jread(path.join(skillDir, "rules", "directory-domains.json"))?.domains || [];
  return { national: [...known.map((d) => d.host), ...(industry?.bigSites?.national || [])], brokerages: industry?.bigSites?.brokerages || [], complete: !!industry?.bigSites };
}
export const readable = (c) => !!c && !c.robotCheck && !c.blocked && c.status !== "BLOCKED" && c.result !== "BLOCKED" && (c.organic || []).length > 0;

// capture: one held results page or null. own: the client's domain. authority: authority.json (links to each site) or null.
export function winOf(capture, { lists, own = "", authority = null } = {}) {
  if (!capture) return NOT_CHECKED();
  const date = day(capture.capturedAt || capture.fetchedAt);
  const source = (capture.engine === "bing" ? "Bing" : "Google") + " results page" + (date ? ", " + spoken(date) : "");
  const out = (value, reason) => ({ value, reason, source, date });
  if (!readable(capture)) return out("unknown", "the results page held for this search could not be read");
  const mine = String(own).toLowerCase().replace(/^www\./, "");
  const hosts = [...new Set(capture.organic.slice(0, MAX_RESULTS).map(hostOf).filter(Boolean))].filter((h) => !(mine && under(h, [mine])));
  if (!hosts.length) return out("unknown", "the results page held for this search names no other site");
  const brokers = hosts.filter((h) => under(h, lists.brokerages));
  const national = hosts.filter((h) => !brokers.includes(h) && under(h, lists.national));
  const small = hosts.filter((h) => !brokers.includes(h) && !national.includes(h) && !publicBody(h));
  const named = (head, list) => (list.length ? head + ": " + list.join(", ") : null);
  if (small.length && lists.complete === false) return out("unknown", ["this trade has no list of its big names yet, so small firms and big ones are not told apart: " + small.join(", "), named("portals and national brands", national)].filter(Boolean).join("; "));
  const reason = [small.length ? "small local firms on the first page: " + small.join(", ") : "no small local firm on the first page",
    named("portals and national brands", national), named("big brokerages", brokers), small.length ? linksLine(small, authority) : null].filter(Boolean).join("; ");
  return out(small.length >= OPEN_FIRMS ? "open" : small.length ? "narrow" : "closed", reason);
}
// how many sites link to each small firm, beside the client's own; what the link data does not hold is said
function linksLine(small, authority) {
  const rows = (authority?.results || []).filter((r) => Number.isFinite(r.linkingDomains));
  if (!rows.length) return "links to these firms: not measured";
  const of = (h) => rows.find((r) => String(r.domain).replace(/^www\./, "") === h)?.linkingDomains;
  const mine = rows.find((r) => r.role === "target")?.linkingDomains;
  return "sites linking to them: " + small.map((h) => h + " " + (of(h) ?? "not measured")).join(", ") + "; to the business's own site: " + (mine ?? "not measured");
}

// ---------------------------------------------------------------- what the run folder holds
export const MIN_SHOWINGS = 50, FRESH_DAYS = 30;
export const MAYBE = "your answer needed", UNREAD = "not checked yet";
const phraseKey = (q) => String(q ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const spaced = (s) => " " + String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
const SOURCES = [[/^business record/, "the business record"], [/^industry table/, "the industry's table of needs"], [/^claude/, "the AI answer on this need"],
  [/^town list/, "the list of towns served"], [/^fallback/, "no answer yet"], [/^phrase sheet/, "the business's own name"]];
const said = (j, date) => (j ? { value: j.value, reason: String(j.reason).replace(/notOffer: /g, "not offered: "), source: SOURCES.find(([re]) => re.test(j.source || ""))?.[1] || "the worth check", date } : NOT_CHECKED());

// every held results page, the best one per search: a readable one first, then Google before Bing, then the newest
function resultPages(pewp) {
  const dir = path.join(pewp, "captures", "serp");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.json$/i.test(f)).map((f) => jread(path.join(dir, f))) : [];
  const all = [...files, ...(jread(path.join(pewp, "research", "serp.json"))?.captures || [])].filter((c) => c?.query);
  const rank = (c) => [readable(c) ? 1 : 0, c.engine === "bing" ? 0 : 1, day(c.capturedAt || c.fetchedAt) || ""];
  const better = (a, b) => { const x = rank(a), y = rank(b), i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && x[i] > y[i]; };
  const out = new Map();
  for (const c of all) { const k = phraseKey(c.query); if (!out.has(k) || better(c, out.get(k))) out.set(k, c); }
  return out;
}
// the addresses of the pages the client has, from the newest complete snapshot by its date (never an older research/existing.json); null: no snapshot
export function heldPaths(pewp) {
  const snap = latestComplete(path.join(pewp, "..", "snapshots"));
  if (!snap) return null;
  return snap.site.pages.filter((p) => !(p.status >= 400)).map((p) => { try { return normPath(new URL(p.finalUrl || p.url).pathname); } catch { return null; } }).filter(Boolean);
}

const NEARS = ["now", "choosing", "learning", "not a client"], WINS = { open: 0, narrow: 1, closed: 3 }; // not known stands between narrow and closed
const before = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i < 0 ? 0 : a[i] - b[i]; };

export function loadWorth(pewp, { today, skillDir = path.join(here, ".."), freshDays = FRESH_DAYS } = {}) {
  const doc = jread(path.join(pewp, "research", "phrase-worth.json")), present = !!doc?.phrases?.length;
  const ctx = contextOf(pewp, { skillDir }), business = ctx.business, madeOn = day(doc?.generatedAt);
  const rows = new Map((doc?.phrases || []).map((r) => [phraseKey(r.phrase), r]));
  const parts = new Map();
  const readOne = (q) => { const k = phraseKey(q); if (!parts.has(k)) parts.set(k, readPhrases([k], ctx)[0]); return parts.get(k); };
  const needKey = (q) => { const r = readOne(q); return (r.known || r.need) + "|" + r.town.join("+").toLowerCase(); };
  const captures = resultPages(pewp), byNeed = new Map();
  for (const [q, c] of captures) if (readable(c) && !byNeed.has(needKey(q))) byNeed.set(needKey(q), c);
  const captureFor = (phrases) => phrases.map((p) => captures.get(phraseKey(p))).find(readable) || byNeed.get(needKey(phrases[0])) || phrases.map((p) => captures.get(phraseKey(p))).find(Boolean) || null;
  const lists = siteLists(skillDir, ctx.industry), authority = jread(path.join(pewp, "authority.json"));
  const rowOf = (phrases) => phrases.map((p) => rows.get(phraseKey(p))).find(Boolean) || null;
  // the three judgments of a page, from its searches (the main one first)
  const judge = (phrases) => {
    const r = rowOf(phrases.slice(0, 1)) || rowOf(phrases);
    return { sells: said(r?.sells, madeOn), near: said(r?.near, madeOn), win: winOf(captureFor(phrases), { lists, own: business.domain, authority }) };
  };
  // how many people were seen searching for one need in one town: all its wordings together (showings that look automated already count 0)
  const seen = new Map();
  for (const r of rows.values()) {
    const k = needKey(r.phrase), s = seen.get(k) || { showings: 0, suggestion: false, page: false };
    s.showings += r.showings || 0; s.suggestion ||= (r.evidence || []).includes("suggestion"); s.page ||= (r.evidence || []).includes("results page");
    seen.set(k, s);
  }
  const seenFor = (q) => seen.get(needKey(q)) || { showings: 0, suggestion: false, page: false };
  const phrasesOf = (g) => [g.primaryQuery, ...(g.queries || []), ...(g.secondaryQueries || []), ...(g.secondaryPhrases || [])].filter(Boolean);

  // were people's searches read at all? Only the suggestions speak of everybody (Search Console shows only what the site was shown for). A town's searches
  // were read when a suggestion names a town. Not read is "not checked yet", never "nobody searches".
  const suggested = (jread(path.join(pewp, "research", "autocomplete.json"))?.rows || []).map((r) => r.suggestion).filter(Boolean);
  const townsRead = suggested.some((q) => readOne(q).town.length > 0);
  const demandRead = (q) => (readOne(q).town.length ? townsRead : suggested.length > 0);

  // what the plan does with a group that would be a NEW page: {kind, reason} = it makes none; {carry} = it stands, and on what; null = not judged, the
  // old data rules decide. A "maybe" is no "no": it stands as a draft, marked, and the summary asks for the answer.
  const drafts = new Map(), unread = new Set();
  const gate = (g) => {
    const r = rowOf([g.primaryQuery]) || rowOf(phrasesOf(g));
    if (r?.brand || (!r && demandRead(g.primaryQuery))) return null; // not judged: the old data rules decide, and the summary says so
    const no = (kind, reason) => ({ kind, reason: String(reason).replace(/notOffer: /g, "not offered: ") });
    const carry = (on) => { if (r?.sells.value === "maybe") drafts.set(g.id, String(r.sells.reason).replace(/notOffer: /g, "not offered: ")); return { carry: on }; };
    if (!r) { unread.add(g.id); return carry("demand not checked yet"); }
    if (r.sells.value === "no, partner") return no("partner business", r.sells.reason);
    if (r.near?.value === "not a client") return no("not a client", "the person searching is not a client: " + r.near.reason);
    if (r.sells.value === "no") return no("not offered", r.sells.reason);
    const s = seenFor(g.primaryQuery);
    if (s.page || s.suggestion || s.showings >= MIN_SHOWINGS || readable(captureFor(phrasesOf(g)))) return carry("people seen searching");
    if (!demandRead(g.primaryQuery)) { unread.add(g.id); return carry("demand not checked yet"); }
    return no("too few seen", "too few people seen searching: " + s.showings + " showings in Search Console for this need in this town, no suggestion, no results page held");
  };

  // an old list may name a page that is gone: only the newest snapshot says what the client has
  const paths = heldPaths(pewp);
  const forgetGone = (clusters) => { if (paths) for (const c of clusters) if (c.targetPage !== "new" && !paths.includes(normPath(c.targetPage))) c.targetPage = "new"; };
  // the address of the page the client has for this need in this town, or null; a search naming no town only fits a page one level deep
  const pageFor = (g) => {
    const want = readOne(g.primaryQuery);
    const towns = want.town.join("+").toLowerCase();
    return [...paths].sort((a, b) => a.length - b.length).find((p) => {
      const segments = p.split("/").filter(Boolean);
      if (!segments.length || (!towns && segments.length > 1)) return false;
      const have = readOne(segments.join(" ").replace(/-/g, " "));
      return have.known === want.known && (!!want.known || (!!want.need && have.need === want.need)) && have.town.join("+").toLowerCase() === towns;
    }) || null;
  };
  // a planned page that exists is an order to improve it, at its address; two groups for one page become one
  const existing = (chosen, chosenById, clusters) => {
    if (!paths) return;
    const byId = new Map(clusters.map((c) => [c.id, c])), taken = new Map();
    for (const g of [...chosen.pages]) {
      if (byId.get(g.id)?.targetPage !== "new") continue;
      const at = pageFor(g), first = at && taken.get(at);
      if (!at) continue;
      if (!first) { g.existingAt = at; taken.set(at, g); continue; }
      first.secondaryPhrases = [...new Set([...(first.secondaryPhrases || []), g.primaryQuery, ...(g.secondaryPhrases || [])])];
      chosen.merged.push({ id: g.id, phrase: g.primaryQuery, into: first.id, reason: "the client has one page for both" });
      chosen.pages.splice(chosen.pages.indexOf(g), 1); chosenById.delete(g.id);
    }
  };

  // the client's own worth order (the form's question): 2 points for the area it names, 1 for the service
  const top = business.topEarner || {};
  const earns = (phrases) => {
    const text = spaced(phrases.join(" "));
    return [[top.area, 2], [top.service, 1]].reduce((n, [v, points]) => n + (v && String(v).split(/[,;]| and /).some((part) => part.trim() && text.includes(spaced(part))) ? points : 0), 0);
  };
  const old = (win) => !!win.date && (Date.parse(today) - Date.parse(win.date)) / 86400000 > freshDays;
  // each page with a search gets its three judgments, and the pages are put in order: what the client surely sells before a draft, nearness, then place to win, then the client's own worth order,
  // then demand (a town search before one that names no town, then showings, volume and the old priority). The home page stays first.
  const judgePages = (pages) => {
    if (!present) return;
    const keys = new Map();
    for (const pg of pages) {
      const c = pg.cluster;
      if (!c) continue;
      const phrases = phrasesOf(c);
      pg.judged = judge(phrases);
      if (drafts.has(c.id)) pg.draft = drafts.get(c.id);
      if (unread.has(c.id)) pg.demand = UNREAD;
      if (old(pg.judged.win)) pg.oldResultsPage = pg.judged.win.date;
      const near = NEARS.indexOf(pg.judged.near.value), volume = Number([c.volume?.value].flat()[0]) || 0;
      keys.set(pg, [pg.draft ? 1 : 0, near < 0 ? NEARS.length : near, WINS[pg.judged.win.value] ?? 2, -earns(phrases), readOne(c.primaryQuery).town.length ? 0 : 1, -seenFor(c.primaryQuery).showings, -volume, -(c.priority || 0)]);
    }
    const inOrder = [...keys.keys()].sort((a, b) => before(keys.get(a), keys.get(b)));
    inOrder.forEach((pg, i) => { pg.worthRank = i + 1; });
    const home = pages.filter((x) => x.path === "/"), rest = pages.filter((x) => x.path !== "/" && !keys.has(x));
    pages.splice(0, pages.length, ...home, ...inOrder.filter((x) => x.path !== "/"), ...rest);
  };

  // plan/summary.md ("* " lines: its "- " lines before these are the page titles and the left-out list): the first lines say how old the proof is; the judgments, the client's list and the partner's list follow at the end
  const finishSummary = (file, { pages, leftOut }) => {
    const searched = pages.filter((x) => x.cluster), have = searched.filter((x) => !x.isNew).length;
    const resting = searched.filter((x) => x.judged?.win.date), stale = resting.filter((x) => x.oldResultsPage).length, unheld = searched.length - resting.length, blind = searched.filter((x) => x.demand).length;
    const head = present
      ? [stale + " of " + resting.length + " pages that rest on a results page need a fresh read before you sign (a results page older than " + freshDays + " days).",
        unheld ? unheld + (unheld === 1 ? " page has" : " pages have") + " no results page held: whether the client can win there is not checked." : null,
        blind ? blind + (blind === 1 ? " page is" : " pages are") + " not checked yet for how many people search: no list of people's searches was read." : null]
      : ["The worth check has not run: nothing is judged, and the pages stand in the old order (the fixed weight per search type, as a fallback)."];
    head.push(have ? have + " pages of the plan are pages you have already: the order there is to improve them." : null);
    const list = (title, lines) => (lines.length ? ["", "## " + title, "", ...lines] : []);
    const one = (word, j) => word + " " + (j.value ?? "-") + " (" + j.reason + ")";
    const judged = searched.filter((x) => x.judged).map((x) => "* " + x.path + " (" + (x.isNew ? "new" : "improve") + "): " + [one("sells", x.judged.sells), one("how near", x.judged.near), one("can win", x.judged.win)].join(" | ") +
      (x.judged.win.source ? " [" + x.judged.win.source + "]" : "") + (x.oldResultsPage ? " old: results page of " + spoken(x.oldResultsPage) : "") + (x.draft ? " draft: " + MAYBE : "") + (x.demand ? " how many search: " + x.demand : ""));
    const maybe = new Map();
    for (const x of searched.filter((y) => y.draft)) { const k = readOne(x.cluster.primaryQuery).need; maybe.set(k, [...(maybe.get(k) || []), x]); }
    const asked = [...maybe.values()].map((xs) => "* " + xs.map((x) => x.cluster.primaryQuery).join(", ") + ": " + xs[0].draft);
    const partner = leftOut.filter((x) => x.kind === "partner business").map((x) => "* " + x.phrase + ": " + x.reason);
    const unjudged = searched.filter((x) => !present || x.judged.sells.value === null).map((x) => "* " + x.cluster.primaryQuery + " (" + x.path + "): not judged, ranked by the fixed weight per search type (fallback)");
    const more = [...list("The pages, in order: nearness to hiring, then the place to win, then demand", judged), ...list("Your answer needed: does the business sell this? (planned as a draft)", asked),
      ...list("Belongs to a partner business (listed apart, no page)", partner), ...list("Not judged", unjudged)];
    const lines = fs.readFileSync(file, "utf8").replace(/\n+$/, "").split("\n");
    lines.splice(2, 0, ...head.filter(Boolean), "");
    fs.writeFileSync(file, [...lines, ...more, ""].join("\n"));
  };
  return { present, judge, gate: present ? gate : null, forgetGone, existing, judgePages, finishSummary };
}
