// lib-program-tables.mjs: the two tables the program makes itself, for any trade, from the counts (HEAD, 2026-12-23): who comes up in our web searches, and what people type beside the client's pages that say it.
// The writer's own left out the firm that comes up most, gave one firm eight rows and called a search the most typed that its own chart denied. Reads files only, never a page or an engine.
// programTables({ pewp }) returns { search, demand }: each null (the writer's part stands as it is) or { title, lede, columns, bars, rows: [{ you, cells }], points, read, count }; every text = { text, values: [{ file, path, value }] }.
import fs from "node:fs";
import path from "node:path";
import { countLine, WEB_READ } from "./lib-read-area.mjs";

const RIVALS = "research/web-rivals.json", SIGNED = "approved/competitors.json", BUSINESS = "approved/business.json", BING = "research/bing.json";
const MOST_ROWS = 8, MANY = 3, LEAST = 100, FEW = 5;   // the rows of a table; groups that make a table of counts; the least a phrase was typed to stand in it; fewer searches than this show nothing
const val = (file, p, value) => ({ file, path: p, value }), say = (text, ...values) => ({ text: String(text), values });
const count = (n) => Number(n).toLocaleString("en-US"), quoted = (s) => '"' + s + '"', sum = (xs) => xs.reduce((a, b) => a + b, 0);
const roughly = (n) => { const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1; return count(Math.round(n / step) * step); };

/** Who came up, each firm once, the most often first; the client's own listing and website are rows of the same list. A search that named a town counts only in the town's list. */
function whoComesUp(read) {
  const s = read(RIVALS)?.showing; if (!s || !(s.searches >= FEW) || !Number.isInteger(s.ownSite)) return null;
  const at = (key) => val(RIVALS, "showing." + key, s[key]), town = s.townSearches >= FEW, all = town ? s.townSearches : s.searches, allAt = at(town ? "townSearches" : "searches"), own = town ? "ownSiteTown" : "ownSite";
  if (!Number.isInteger(s[own])) return null;
  const rows = [], add = (you, n, who, times, how) => rows.push({ you, n, cells: [who, times, how] });
  if (town) {
    const key = s.googleListing > 0 ? "googleListing" : s.listing > 0 ? "listing" : null;
    if (key) add(true, s[key], say(key === "googleListing" ? "Your Google listing" : "A listing of your business", at(key)), say(s[key], at(key)), say(key === "googleListing" ? "a page of Google" : "a directory page", at(key)));
    (s.firms || []).forEach((f, k) => { const p = "showing.firms[" + k + "]."; if (f?.name && f.searches > 0) add(false, f.searches, say(f.name, val(RIVALS, p + "name", f.name)), say(f.searches, val(RIVALS, p + "searches", f.searches)), say("its own website", val(RIVALS, p + "domain", f.domain))); });
    (s.named || []).forEach((f, k) => { const p = "showing.named[" + k + "]."; if (f?.name && f.searches > 1 && f.directories?.length) add(false, f.searches, say(f.name, val(RIVALS, p + "name", f.name)), say(f.searches, val(RIVALS, p + "searches", f.searches)), say("a page on " + f.directories.slice(0, 2).join(" and "), val(RIVALS, p + "directories", f.directories))); });
  } else {
    (read(SIGNED)?.rows || []).forEach((r, k) => { const p = "rows[" + k + "]."; if (r?.name && r.searches > 0 && r.searchesOf === s.searches) add(false, r.searches, say(r.name, val(SIGNED, p + "name", r.name)), say(r.searches, val(SIGNED, p + "searches", r.searches)), r.sells ? say(r.sells, val(SIGNED, p + "sells", r.sells)) : null); });
  }
  const others = rows.filter((r) => !r.you).sort((a, b) => b.n - a.n).slice(0, MOST_ROWS - 2); if (!others.length) return null;
  add(true, s[own], say("Your own website", at(own)), say(s[own], at(own)), town ? say(s[own] ? "your own pages" : "in none of them", at(own)) : null);
  const list = [...others, ...rows.filter((r) => r.you)].sort((a, b) => b.n - a.n || Number(a.you) - Number(b.you)), third = town || others.every((r) => r.cells[2]);
  const cities = [...new Set((read(BUSINESS)?.locations || []).map((l) => String(l?.name || "").split(",")[0].trim()).filter(Boolean))], named = cities.length === 1 ? "that named " + cities[0] : "that named a town you serve";
  const none = s[own] === 0, times = none ? "none" : String(s[own]), listed = rows.find((r) => r.you && r.cells[0].text !== "Your own website");
  const lede = town ? (listed ? listed.cells[0].text + " came up in " + listed.n + " of the " + all + " searches " + named + ". Your own website came up in " + times + "." : "Your own website came up in " + times + " of the " + all + " searches " + named + ".")
    : "Your own website came up in " + times + " of the " + all + " web searches we ran for what you sell.";
  return {
    title: say(none && !listed ? "Who comes up instead of you" : "Who comes up when people search", at(own)), lede: say(lede, at(own), allAt, ...(listed ? listed.cells[0].values : [])),
    columns: [say("Who came up"), say("In how many of the " + all + " searches", allAt), ...(third ? [say(town ? "How" : "What it sells")] : [])], bars: 1,
    rows: list.map((r) => ({ you: r.you, cells: third ? r.cells.map((c) => c || say("")) : r.cells.slice(0, 2) })),
    points: town && s.directoriesOnly > 0 ? [say("In " + s.directoriesOnly + " of the " + all + " searches every site that came up was a directory.", at("directoriesOnly"), allAt)] : [],
    read: WEB_READ, count: "",
  };
}

/** What people type, in groups of the same words, the most typed first, with the client's pages that say it. A business whose searches the engine hardly counts gets the words themselves, each with a search that uses them. */
function whatPeopleType(read) {
  const b = read(BING); if (!b) return null;
  const rows = (b.national || []).map((r, i) => ({ ...r, i })).filter((r) => r.impressions > 0 && r.phrase), missing = (b.notOnPages || []).map((m, k) => ({ ...m, k })).filter((m) => m.words && m.pagesRead > 0 && m.pagesWithWords === 0);
  const holds = (phrase, words) => { const w = String(phrase).split(/\s+/); return String(words).split(/\s+/).every((x) => w.some((y) => y.startsWith(x))); };
  const groups = [], left = new Set(rows), source = (i) => countLine(b, [{ key: "national" }, { index: i }, { key: "impressions" }]);
  for (const m of missing.filter((x) => x.impressions > 0)) {
    const mine = rows.filter((r) => holds(r.phrase, m.words));
    if (sum(mine.map((r) => r.impressions)) !== m.impressions) return null;   // two ways of counting: no table of ours
    for (const r of mine) left.delete(r);
    groups.push({ words: m.words, n: m.impressions, times: [val(BING, "notOnPages[" + m.k + "].impressions", m.impressions)], pages: 0, of: m.pagesRead, said: [val(BING, "notOnPages[" + m.k + "].pagesWithWords", 0), val(BING, "notOnPages[" + m.k + "].pagesRead", m.pagesRead)] });
  }
  const base = [];   // "chimney cap cover" is counted with "chimney cap": the shorter words stand on the same pages
  for (const r of [...left].sort((x, y) => x.phrase.split(" ").length - y.phrase.split(" ").length || y.impressions - x.impressions)) {
    if (!Number.isInteger(r.pagesWithPhrase) || !(r.pagesRead > 0)) continue;
    const g = base.find((x) => x.words.split(" ").every((w) => r.phrase.split(" ").includes(w))), time = val(BING, "national[" + r.i + "].impressions", r.impressions);
    if (g) { g.n += r.impressions; g.times.push(time); } else base.push({ words: r.phrase, n: r.impressions, times: [time], pages: r.pagesWithPhrase, of: r.pagesRead, said: [val(BING, "national[" + r.i + "].pagesWithPhrase", r.pagesWithPhrase), val(BING, "national[" + r.i + "].pagesRead", r.pagesRead)] });
  }
  const list = [...groups, ...base].filter((g) => g.n >= LEAST).sort((x, y) => y.n - x.n).slice(0, MOST_ROWS), title = say("What people type, and what your pages say");
  if (list.length >= MANY) {
    const top = list[0], gap = list.find((g) => g.pages === 0), days = rows[0].days, of = (g) => "none of your " + g.of + " pages says it.";
    const lede = !gap ? say("Your pages hold the words people type most.", ...top.said) : gap === top ? say("People type " + quoted(top.words) + " most, and " + of(top), ...top.times, ...top.said) : say("People type " + quoted(gap.words) + " about " + roughly(gap.n) + " times in " + days + " days, and " + of(gap), ...gap.times, ...gap.said);
    return { title, lede, columns: [say("What people type"), say("Times typed on Bing in " + days + " days", val(BING, "national[" + rows[0].i + "].days", days)), say("Your pages that say it")], bars: 1,
      rows: list.map((g) => ({ you: false, cells: [say(quoted(g.words), ...g.times), say(g.n, ...g.times), say(g.pages + " of " + g.of, ...g.said)] })), points: [], read: "", count: source(rows[0].i) };
  }
  const words = missing.filter((m) => m.words.length > 3 && m.examples?.length).slice(0, MOST_ROWS); if (words.length < MANY) return null;
  const top = missing.find((m) => m.impressions > 0);
  return { title, lede: say("Buyers can type these words, and none of your pages says them.", val(BING, "notOnPages[" + words[0].k + "].pagesWithWords", 0)), columns: [say("Words none of your pages says"), say("A search that uses them")], bars: -1,
    rows: words.map((m) => { const k = Math.max(0, m.examples.findIndex((e) => e !== m.words)); return { you: false, cells: [say(quoted(m.words), val(BING, "notOnPages[" + m.k + "].words", m.words)), say(quoted(m.examples[k]), val(BING, "notOnPages[" + m.k + "].examples[" + k + "]", m.examples[k]))] }; }),
    points: top && rows.length ? [say(quoted(top.words) + " was typed about " + roughly(top.impressions) + " times on Bing in the US in " + top.days + " days.", val(BING, "notOnPages[" + top.k + "].impressions", top.impressions), val(BING, "notOnPages[" + top.k + "].days", top.days))] : [], read: "", count: top && rows.length ? source(rows[0].i) : "" };
}

export function programTables({ pewp }) {
  const seen = new Map(), read = (f) => { if (!seen.has(f)) { let j = null; try { j = JSON.parse(fs.readFileSync(path.join(pewp, f), "utf8").replace(/^\uFEFF/, "")); } catch { /* none */ } seen.set(f, j); } return seen.get(f); };
  return { search: whoComesUp(read), demand: whatPeopleType(read) };
}
