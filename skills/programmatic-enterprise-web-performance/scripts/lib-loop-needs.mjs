// lib-loop-needs.mjs: what Google already shows the site for, read by NEED and TOWN (job RETURN-LOOP). A Search Console export is added up by need and
// town before any bar; what the business does not sell and what is no need at all are counted by reason; a town it does not serve is its own list; places
// 11 to 20 are "near the first page"; each raised need names its next step. Used by iterate.mjs, measure.mjs (MSR-003) and plan-site.mjs. Offline.
// The need of a phrase, what the business sells and the towns it serves are read by lib-phrase-worth.mjs (readPhrases), the one matcher.
import fs from "node:fs";
import path from "node:path";
import { readPhrases, needOfText, notOfferHit } from "./lib-phrase-worth.mjs";
import { looksAutomated, automatedPhrases } from "./lib-machine-showings.mjs";

const jr = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
export const SHOWINGS = "showings, not searches";

const words = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const one = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const stems = (s) => words(s).map(one);
const plain = (s) => words(s).join(" ");
const FILLER = new Set(("a an the my your our their his her me i we you it is are am be do does did to of for in on at near from with without and or how what where when why who which " +
  "can should will would much many best top good local find get need want s vs nearby around about by move owner").split(" "));
const STREET = new Set("st street ave avenue rd road dr drive ln lane ct court way blvd boulevard pl place cir circle ter terrace pkwy parkway hwy highway cmn common camino".split(" "));

// a trade word of the industry ("real" only as "real estate")
const isTrade = (s, needWords) => s.some((w, i) => needWords.has(w) && (w !== "real" || s[i + 1] === "estate"));
const isAddress = (phrase, need, trade) => {
  const w = words(phrase);
  if (w.length < 2 || !/^\d+(st|nd|rd|th)?$/.test(w[0])) return false;
  return w.slice(1).some((x) => STREET.has(x)) || /\b\d{5}$/.test(plain(phrase)) || (!need && !trade);
};

// is this search one street address? need: its need key or null. The same answer for the monthly loop and the hand list (phrase-worth.mjs).
export const streetAddress = (phrase, need, industry) => isAddress(phrase, need, isTrade(stems(phrase), new Set((industry?.needWords || []).flatMap(stems))));

// the newest Search Console export that holds rows: measure/<date>/gsc.json or research/gsc.json, by the last day it covers (a measure export wins a tie,
// it holds the pages per query). upTo: only measure runs up to that day. -> {source, start, end, fetchedAt, rows, pages} or null.
export function newestExport(pewp, { upTo = null } = {}) {
  const found = [], root = path.join(pewp, "measure");
  for (const d of fs.existsSync(root) ? fs.readdirSync(root).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(x) && (!upTo || x.slice(0, 10) <= upTo)) : []) {
    const g = jr(path.join(root, d, "gsc.json"));
    const q = g?.status === "ok" ? g.tables?.current?.query || [] : [];
    if (!q.length) continue;
    found.push({
      source: "measure/" + d + "/gsc.json", start: g.windows?.current?.start || null, end: g.windows?.current?.end || d.slice(0, 10), fetchedAt: g.fetchedAt || null, rank: 1,
      rows: q.map((r) => ({ query: r.keys[0], impressions: r.impressions, clicks: r.clicks, position: r.position })),
      pages: (g.tables.current.queryPage || []).map((r) => ({ query: r.keys[0], page: r.keys[1], impressions: r.impressions })),
    });
  }
  const res = jr(path.join(pewp, "research", "gsc.json"));
  if (res?.rows?.length) {
    const num = (x) => Number(x?.value ?? x ?? 0) || 0, byQuery = new Map(), byPage = new Map();
    for (const r of res.rows) {
      const i = num(r.impressions), q = byQuery.get(r.query) || { query: r.query, impressions: 0, clicks: 0, at: 0 };
      q.impressions += i; q.clicks += num(r.clicks); q.at += num(r.averagePosition ?? r.position) * i; byQuery.set(r.query, q);
      const page = r.page || r.url; if (page) { const k = r.query + "\n" + page; byPage.set(k, { query: r.query, page, impressions: (byPage.get(k)?.impressions || 0) + i }); }
    }
    found.push({ source: "research/gsc.json", start: res.range?.start || null, end: res.range?.end || "", fetchedAt: res.generatedAt || null, rank: 0, rows: [...byQuery.values()].map(({ at, ...q }) => ({ ...q, position: q.impressions ? at / q.impressions : null })), pages: [...byPage.values()] });
  }
  return found.sort((a, b) => String(b.end).localeCompare(String(a.end)) || b.rank - a.rank)[0] || null;
}

// the sentence when the newest Search Console read (the run's own, else any export on file) is that old; null = it is newer, or there never was one
export function oldConsoleLine(pewp, date, previousDate) {
  const own = jr(path.join(pewp, "measure", date, "gsc.json")), newest = newestExport(pewp);
  const day = [own?.status === "ok" ? own.fetchedAt : null, newest?.fetchedAt || newest?.end].filter(Boolean).map((x) => String(x).slice(0, 10)).sort().at(-1);
  return day && day <= previousDate ? `Search Console was last read on ${day}, not since last month's run of ${previousDate}: its numbers are not this month's.` : null;
}
// the same export by day and device, when a file measure/<date>.../query-date-device.json covers all its days: [{query, day, device, impressions, clicks}]
// cut to those days, else null (only totals are held)
export function byDayOf(pewp, x) {
  const root = path.join(pewp, "measure");
  if (!x?.start || !x.end || !fs.existsSync(root)) return null;
  for (const d of fs.readdirSync(root).filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n)).sort().reverse()) {
    const g = jr(path.join(root, d, "query-date-device.json"));
    if (!g?.rows?.length || g.dimensions?.join() !== "query,date,device" || !(g.range?.startDate <= x.start && g.range?.endDate >= x.end)) continue;
    const rows = g.rows.map((r) => ({ query: r.keys[0], day: r.keys[1], device: r.keys[2], impressions: r.impressions, clicks: r.clicks })).filter((r) => r.day >= x.start && r.day <= x.end);
    if (rows.length) return rows;
  }
  return null;
}
const countryOf = (business) => String(business?.market?.country || "US").toUpperCase();
// the one call for "which phrases of this export look automated": by day and device where held, else by totals
export const automatedIn = (rows, business, byDay = null) => looksAutomated(rows || [], { country: countryOf(business), byDay });
export const exportDays = (x) => x.source + ", " + (x.start || "?") + " to " + (x.end || "?");

const LISTING = /^\/(properties|property|listings?|home-search)(\/|$)/i;
const pathOf = (u) => { try { const p = new URL(u, "https://x.invalid").pathname; return p.endsWith("/") ? p : p + "/"; } catch { return "/"; } };
// does this page answer this group? Its address names the need (and the town, for a town group); a page of another need never does.
function answers(page, g, ctx) {
  if (LISTING.test(page)) return false;
  const segments = page.split("/").filter(Boolean), s = stems(segments.join(" "));
  if (g.need === "other") { const want = stems(g.phrases[0].phrase).filter((w) => !FILLER.has(w)); return want.filter((w) => s.includes(w)).length * 2 >= want.length && want.some((w) => !ctx.needWords.has(w) && s.includes(w)); }
  if (g.town && !(" " + s.join(" ") + " ").includes(" " + g.town.words + " ")) return false;
  // a page about the town as a whole ("area") answers the town's groups by its address, below
  const named = needOfText(segments.join(" "), ctx);
  if (named && named !== "area") return named === g.need;
  const cue = [...(ctx.intents[g.need].cues || []), ...(ctx.intents[g.need].phrases || [])].flatMap(stems).filter((w) => !FILLER.has(w) && !ctx.needWords.has(w) && w.length > 3);
  if (s.some((w) => cue.some((c) => w.startsWith(c.replace(/e$/, ""))))) return true;
  if (g.town) return stems(segments[segments.length - 1] || "").join(" ") === g.town.words;
  return g.need === "agent" && page === "/";
}

const brandIn = (phrase, business) => { const b = words(business?.name), q = new Set(words(phrase)); return b.length > 0 && b.every((t) => q.has(t)); };
// the town of ours a read phrase names: {label, words}, or null
export const townOf = (j) => (j.served ? { label: j.served.label, words: stems(j.served.city).join(" ") } : null);
// why the business gets nothing from this need -> the reason to count it under, or null. The judgment is lib-phrase-worth's.
function refusal(j, { business, industry, intents }) {
  if (!j.own.value.startsWith("no")) return null;
  if (j.own.value === "no, partner") return "not sold: a partner business sells it";
  const item = notOfferHit(j.need, business, industry);
  return item ? "not sold: the business says it is not a " + item : "not sold: " + (intents[j.known]?.label || j.own.reason);
}

// rows [{query, impressions, clicks, position}] + pages [{query, page, impressions}] -> the needs (by town), what was left out and why, the towns not
// served and the near-first-page list. planned: the targets' queries. minShowings: the bar a group's summed showings must reach. Showings that look
// automated (lib-machine-showings) are set apart first: in no sum, list or page, so a need is raised only on what is left.
// phrases: lib-phrase-worth's contextOf(pewp): the record, the industry's needs, the towns and the partners.
export function readShown({ rows, pages = [], phrases, planned = [], minShowings = 50, byDay = null }) {
  const { business, industry } = phrases, intents = industry?.intents || {}, needWords = new Set((industry?.needWords || []).flatMap(stems));
  const plannedWords = planned.map((q) => " " + plain(q) + " ").filter((q) => q.trim());
  const ctx = { intents, needWords, industry, business };
  const top = new Map();
  for (const p of pages) { const at = top.get(p.query) || new Map(), to = pathOf(p.page); at.set(to, (at.get(to) || 0) + p.impressions); top.set(p.query, at); }
  const best = (m) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const skipped = {}, notServed = new Map(), groups = new Map(), near = [];
  let branded = 0;
  const automated = automatedIn(rows, business, byDay), machine = automatedPhrases(automated);
  const skip = (reason, r) => { const s = (skipped[reason] ||= { phrases: 0, showings: 0 }); s.phrases++; s.showings += r.impressions || 0; };
  const sorted = [...rows].sort((a, b) => (b.impressions || 0) - (a.impressions || 0) || String(a.query).localeCompare(String(b.query)));
  const read = readPhrases(sorted.map((r) => String(r.query)), phrases);
  for (const [i, r] of sorted.entries()) {
    if (machine.has(r.query)) continue;
    const j = read[i];
    const s = stems(r.query);
    if (j.brand || brandIn(r.query, business)) { skip("brand: a search for the business by name", r); branded++; continue; }
    let need = j.known;
    const trade = isTrade(s, needWords);
    if (isAddress(r.query, need, trade)) { skip("address: a street address, not a need", r); continue; }
    const refused = refusal(j, ctx);
    if (refused) { skip(refused, r); continue; }
    if (!need) {
      if (needWords.size && !trade) { skip("no need named: a shop, place, event or news search", r); continue; }
      need = "other";
    }
    if (j.elsewhere) {
      const k = j.elsewhere + "|" + need, g = notServed.get(k) || { town: j.elsewhere, need, showings: 0, phrases: [] };
      g.showings += r.impressions || 0; g.phrases.push(r.query); notServed.set(k, g); continue;
    }
    const shown = top.get(r.query) ? best(top.get(r.query))[0][0] : null;
    if (r.position > 10 && r.position <= 20) near.push({ phrase: r.query, showings: r.impressions, place: Math.round(r.position * 10) / 10, page: shown });
    const town = townOf(j);
    const key = need === "other" ? "other|" + [...new Set(s)].sort().join(" ") : need + "|" + (town?.label || "");
    const g = groups.get(key) || { key, need, label: need === "other" ? "a search with no listed need" : intents[need].label, town, showings: 0, clicks: 0, phrases: [], pages: new Map() };
    g.showings += r.impressions || 0; g.clicks += r.clicks || 0;
    g.phrases.push({ phrase: r.query, showings: r.impressions || 0, clicks: r.clicks || 0, place: r.position, planned: plannedWords.some((q) => (" " + plain(r.query) + " ").includes(q)) });
    for (const [p, n] of top.get(r.query) || []) g.pages.set(p, (g.pages.get(p) || 0) + n);
    groups.set(key, g);
  }
  const all = [...groups.values()].sort((a, b) => b.showings - a.showings || a.key.localeCompare(b.key));
  for (const g of all) {
    const list = best(g.pages).map(([p]) => p);
    g.shownPage = list.find((p) => !LISTING.test(p)) || list[0] || null;
    g.answering = list.find((p) => answers(p, g, ctx)) || null;
    g.answeringShowings = g.answering ? g.pages.get(g.answering) : 0;
    // Work is ordered only on a page whose own showings reach the bar; a page Google shows a few times for the group is no reason to change it. And a need
    // known only by trade words ("agent") says little: when Google answers most of such a group with another need's page, the group is mixed. Both wait.
    const other = g.shownPage && !LISTING.test(g.shownPage) ? needOfText(g.shownPage, ctx) : null, cues = (intents[g.need]?.cues || []).flatMap(stems);
    const mixed = other && other !== g.need && cues.length > 0 && cues.every((w) => needWords.has(w)) && g.pages.get(g.shownPage) * 2 > g.showings;
    g.wait = g.answering ? g.answeringShowings < minShowings : Boolean(mixed);
  }
  return {
    needs: all.filter((g) => g.showings >= minShowings), under: all.filter((g) => g.showings < minShowings), skipped, branded, automated,
    notServed: [...notServed.values()].sort((a, b) => b.showings - a.showings || a.town.localeCompare(b.town) || a.need.localeCompare(b.need)),
    near: near.sort((a, b) => b.showings - a.showings || a.phrase.localeCompare(b.phrase)),
  };
}
// planned target phrases that Google never showed (the exact words, punctuation apart)
export function neverShown(planned, rows) {
  const shown = new Set(rows.map((r) => plain(r.query))), list = [...new Set(planned.map(plain).filter(Boolean))];
  return { planned: list.length, neverShown: list.filter((q) => !shown.has(q)).length };
}
