#!/usr/bin/env node
// test-program-tables.mjs: the two tables the program makes itself (lib-program-tables.mjs): who comes up, and what people type beside the pages that say it. Invented businesses; every value is looked up again in its file.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, W, J, mkTmp, rmTmp, checker } from "./lib-test-kit.mjs";

if (process.argv.includes("--help")) { console.log("Usage: node test-program-tables.mjs [--no-mutants] [--mutant NAME] [--json]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));

const TOWN = { name: "Alder Plumbing", domain: "alderplumbing.example", locations: [{ name: "Quillford, NC" }] }, FAR = { name: "Marlow Tax Advisers", domain: "marlowtax.example", locations: [] };
const SHOWS = { source: "web", date: "2026-12-23", searches: 21, townSearches: 12, ownSite: 0, ownSiteTown: 0, listing: 9, googleListing: 9, directoriesOnly: 3,
  firms: [{ name: "Birch Plumbing", domain: "birchplumbing.example", searches: 5 }, { name: "Fir Pipes", domain: "firpipes.example", searches: 0 }],
  named: [{ name: "Cedar Drain Co", directories: ["yelp.com"], searches: 6 }, { name: "Elm Rooter", directories: ["angi.com", "yelp.com"], searches: 2 }, { name: "Once Only", directories: ["yelp.com"], searches: 1 }] };
const UNIT = "Bing impressions 2026-09-24..2026-12-23 (an estimate of demand, not a search count)";
const typed = (query, phrase, impressions, pagesWithPhrase) => ({ query, phrase, impressions, pagesWithPhrase, pagesRead: 7, days: 90, area: "the United States", unit: UNIT });
const gap = (words, impressions, examples) => ({ words, impressions, examples, pagesRead: 7, pagesWithWords: 0, days: 90 });
const NATIONAL = [typed("drain cleaning near me", "drain cleaning", 900, 3), typed("plumber near me", "plumber", 4000, 0), typed("emergency plumber", "emergency plumber", 700, 0), typed("drain cleaning service cost", "drain cleaning service cost", 150, 0), typed("water heater repair", "water heater repair", 640, 2), typed("sump pump", "sump pump", 60, 1), typed("odd one", null, 9999, null)];
const GAPS = [gap("plumber", 4700, ["plumber quillford", "emergency plumber"]), gap("leak", null, ["leak repair quillford"])];

export async function scenarios(dir) {
  const results = [], check = checker(results);
  let M; try { M = await import(pathToFileURL(path.join(dir, "lib-program-tables.mjs")).href); } catch (e) { check("lib-program-tables.mjs loads", false, String(e).slice(0, 300)); return results; }
  const tmp = mkTmp("programtables");
  const run = (label, { biz = TOWN, showing, signed = [], national, gaps } = {}) => {
    const pewp = path.join(tmp, label, ".pewp");
    W(path.join(pewp, "approved", "business.json"), biz); W(path.join(pewp, "approved", "competitors.json"), { rows: signed });
    if (showing) W(path.join(pewp, "research", "web-rivals.json"), { showing });
    if (national || gaps) W(path.join(pewp, "research", "bing.json"), { national: national || [], notOnPages: gaps || [] });
    return { pewp, ...M.programTables({ pewp }) };
  };
  const at = (doc, p) => p.split(/[.[\]]+/).filter(Boolean).reduce((x, k) => x?.[k], doc), table = (t) => (t ? t.rows.map((r) => (r.you ? "*" : "") + r.cells.map((c) => c.text).join(" | ")).join("\n") : String(t));
  const texts = (t) => [t.title, t.lede, ...t.columns, ...t.rows.flatMap((r) => r.cells), ...t.points];
  // every value a text names stands in its file at its place; a number of a cell is one of its values, or their sum
  const proven = (o, t) => texts(t).every((c) => c.values.every((v) => JSON.stringify(at(J(path.join(o.pewp, v.file)), v.path)) === JSON.stringify(v.value)))
    && t.rows.every((r) => r.cells.every((c) => !/^\d+$/.test(c.text) || Number(c.text) === c.values.reduce((a, v) => a + Number(v.value), 0)));
  try {
    { const o = run("town", { showing: SHOWS }), t = o.search;
      check("a town trade: one row for each firm, the most often first, the business's own website last", table(t) === ["*Your Google listing | 9 | a page of Google", "Cedar Drain Co | 6 | a page on yelp.com", "Birch Plumbing | 5 | its own website", "Elm Rooter | 2 | a page on angi.com and yelp.com", "*Your own website | 0 | in none of them"].join("\n"), table(t));
      check("the head and the line say the business's own two counts", t?.title.text === "Who comes up when people search" && t.lede.text === "Your Google listing came up in 9 of the 12 searches that named Quillford. Your own website came up in none." && t.columns[1].text === "In how many of the 12 searches" && t.bars === 1, JSON.stringify([t?.title, t?.lede.text, t?.columns]));
      check("searches where only directories came up are said", t?.points.length === 1 && t.points[0].text === "In 3 of the 12 searches every site that came up was a directory.", JSON.stringify(t?.points));
      check("every value stands in its file", Boolean(t) && proven(o, t), JSON.stringify(t)); }
    { const t = run("bare", { showing: { ...SHOWS, listing: 0, googleListing: 0, directoriesOnly: 0 } }).search, some = run("some", { showing: { ...SHOWS, ownSite: 4, ownSiteTown: 4 } }).search, other = run("other", { showing: { ...SHOWS, googleListing: 0, listing: 4 } }).search;
      check("no listing: the firms stand instead of the business", t?.title.text === "Who comes up instead of you" && t.lede.text === "Your own website came up in none of the 12 searches that named Quillford." && !t.points.length && !/listing/.test(table(t)), JSON.stringify([t?.lede.text, table(t)]));
      check("a website that comes up is counted, in its place", some?.lede.text.endsWith("Your own website came up in 4.") && table(some).split("\n")[3] === "*Your own website | 4 | your own pages", table(some));
      check("a listing that is not Google's is not called Google's", table(other).includes("*A listing of your business | 4 | a directory page") && !/Google/.test(table(other)), table(other)); }
    { const signed = [{ name: "Ash Tax", domain: "ashtax.example", sells: "tax returns", searches: 2, searchesOf: 9 }, { name: "Oak Tax", domain: "oaktax.example", sells: "tax advice", searches: 5, searchesOf: 9 }, { name: "Elm Tax", domain: "elmtax.example", sells: "tax help", searches: 0, searchesOf: 9 }];
      const showing = { searches: 9, townSearches: 0, ownSite: 0, ownSiteTown: 0, firms: [], named: [] }, o = run("far", { biz: FAR, showing, signed }), plain = run("plain", { biz: FAR, showing, signed: signed.map(({ sells, ...r }) => r) }).search;
      check("no town: the signed rivals that came up, each with what it sells", table(o.search) === "Oak Tax | 5 | tax advice\nAsh Tax | 2 | tax returns\n*Your own website | 0 | " && o.search.title.text === "Who comes up instead of you" && o.search.lede.text === "Your own website came up in none of the 9 web searches we ran for what you sell." && proven(o, o.search), table(o.search) + JSON.stringify(o.search?.lede));
      check("no word on what they sell: two columns, never an empty one", plain?.columns.length === 2 && plain.rows.every((r) => r.cells.length === 2), JSON.stringify(plain?.columns));
      check("nobody else came up, too few searches, or none held: no table", run("alone", { biz: FAR, showing }).search === null && run("few", { showing: { ...SHOWS, searches: 4 } }).search === null && run("none").search === null, "a table stands"); }

    { const o = run("typed", { national: NATIONAL, gaps: GAPS }), t = o.demand;
      check("what people type: the same words counted together, the most typed first, a phrase typed less than 100 times left out", table(t) === ['"plumber" | 4700 | 0 of 7', '"drain cleaning" | 1050 | 3 of 7', '"water heater repair" | 640 | 2 of 7'].join("\n"), table(t));
      check("the line names the most typed words no page says", t?.lede.text === 'People type "plumber" most, and none of your 7 pages says it.' && t.bars === 1 && t.columns[1].text === "Times typed on Bing in 90 days", JSON.stringify([t?.lede.text, t?.columns]));
      check("the days and the place of the counts are said", /Bing's estimate for the whole US, September 24 to December 23, 2026/.test(t?.count || ""), t?.count);
      check("every count stands in its file, a sum with each of its parts", Boolean(t) && proven(o, t), JSON.stringify(t?.rows));
      const low = run("low", { national: [typed("sewer line repair", "sewer line repair", 5000, 6), ...NATIONAL], gaps: GAPS }).demand, held = run("held", { national: NATIONAL.map((r) => ({ ...r, pagesWithPhrase: 2 })), gaps: [] }).demand;
      check("the most typed stands on a page: the line names the gap with its count", low?.lede.text === 'People type "plumber" about 4,700 times in 90 days, and none of your 7 pages says it.', low?.lede.text);
      check("no gap: the line says so", held?.lede.text === "Your pages hold the words people type most.", held?.lede.text);
      check("two ways of counting that differ: no table of ours", run("differ", { national: NATIONAL, gaps: [gap("plumber", 4701, ["plumber quillford"])] }).demand === null, "a table stands"); }
    { const gaps = [gap("held appointment", 70, ["held appointment", "real estate held appointment service"]), gap("isa", null, ["isa calling"]), gap("cost", null, ["how much does an appointment cost"]), gap("cold caller", null, ["cold caller for agents"])], o = run("words", { national: [typed("held appointment", "held appointment", 70, 0)], gaps }), t = o.demand;
      check("an engine that hardly counts: the words themselves, each with a search that uses them", table(t) === '"held appointment" | "real estate held appointment service"\n"cost" | "how much does an appointment cost"\n"cold caller" | "cold caller for agents"' && t.bars === -1 && proven(o, t), table(t));
      check("the one count it has is said, rounded, with its days", t?.points[0]?.text === '"held appointment" was typed about 70 times on Bing in the US in 90 days.', JSON.stringify(t?.points));
      check("fewer than three words, or no file: nothing", run("two", { gaps: gaps.slice(1, 3) }).demand === null && run("nofile").demand === null, "a table stands"); }
  } catch (e) { check("the test ran to its end", false, e.stack); }
  finally { rmTmp(tmp); }
  return results;
}

const P = "lib-program-tables.mjs";
export const MUTANTS = [
  { name: "a firm that never came up has a row", patches: [{ file: P, from: "if (f?.name && f.searches > 0)", to: "if (f?.name)" }], expect: [/one row for each firm/] },
  { name: "the firms stand in the order they were found", patches: [{ file: P, from: ".sort((a, b) => b.n - a.n || Number(a.you) - Number(b.you))", to: "" }], expect: [/one row for each firm/] },
  { name: "another listing is called Google's", patches: [{ file: P, from: "key === \"googleListing\" ? \"Your Google listing\"", to: "key ? \"Your Google listing\"" }], expect: [/not called Google's/] },
  { name: "all searches are said where the town's are counted", patches: [{ file: P, from: "all = town ? s.townSearches : s.searches", to: "all = s.searches" }], expect: [/own two counts/] },
  { name: "a rival with no search is shown", patches: [{ file: P, from: "r.searches > 0 && r.searchesOf === s.searches", to: "r.searchesOf === s.searches" }], expect: [/signed rivals that came up/] },
  { name: "an empty column is printed", patches: [{ file: P, from: "third = town || others.every((r) => r.cells[2])", to: "third = true" }], expect: [/never an empty one/] },
  { name: "a count is not summed", patches: [{ file: P, from: "g.n += r.impressions; ", to: "" }], expect: [/counted together/] },
  { name: "a sum that differs is printed", patches: [{ file: P, from: "!== m.impressions) return null;", to: "!== m.impressions) void 0;" }], expect: [/two ways of counting/] },
  { name: "the least typed phrase is kept", patches: [{ file: P, from: "g.n >= LEAST", to: "g.n > 0" }], expect: [/less than 100 times/] },
  { name: "a gap that is not the most typed is called the most typed", patches: [{ file: P, from: "gap === top", to: "gap" }], expect: [/names the gap with its count/] },
  { name: "a word of three letters stands alone", patches: [{ file: P, from: "m.words.length > 3", to: "m.words.length > 0" }], expect: [/the words themselves/] },
];

process.exit(await main({ label: "PROGRAM TABLES", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
