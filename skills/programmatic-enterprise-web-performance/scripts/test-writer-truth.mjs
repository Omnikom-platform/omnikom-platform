// Test of REPORT-ONE-PASS writer-truth (HEAD 2026-12-23): the report says only what was counted. Invented firms in two trades; no model, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (f) => import(pathToFileURL(path.join(here, f)).href);
const C = await load("lib-writer-check.mjs"), T = await load("lib-take-out.mjs"), S = await load("lib-second-reader.mjs");
let failed = 0;
const ok = (name, fn) => { try { if (!fn()) throw new Error("not true"); console.log("ok " + name); } catch (e) { failed++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 200)); } };
const put = (dir, file, json) => { const p = path.join(dir, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(json)); };
const profile = { generatedAt: "2026-12-23T00:00:00Z", stations: [{ id: "rivals", steps: [{ id: "competitors", bucket: "gathered", jsonFiles: ["research/competitors.json"] }] }, { id: "demand", steps: [{ id: "trends", bucket: "gathered", jsonFiles: ["research/demand.json"] }] }] };

for (const [trade, offer, good, bare] of [["plumbing", "drain and plumbing repair", "drain repair oakton", "repair near oakton"], ["cleaning", "window cleaning", "window cleaning oakton", "cleaning near oakton"]]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writer-truth-"));
  put(dir, "approved/business.json", { offer: trade === "cleaning" ? "window washing" : offer, kind: "local firm", vocabulary: trade === "cleaning" ? ["window"] : ["drain", "plumbing"] });
  put(dir, "research/demand.json", { rows: [{ phrase: good, searches: 40 }, { phrase: good + " cost" }, { phrase: trade === "cleaning" ? "cleaning near oakton" : bare, searches: 9 }], count: 5 });
  const P = (p) => "{{research/demand.json#" + p + "}}";
  const run = (answer) => C.truthLines({ pewp: dir, answer }).join("\n");
  ok(trade + " 1: buyers type a search with no count is refused", () => /\$\.back\[0\]: .*no count/.test(run({ back: ["Buyers type " + P("rows[1].phrase") + " and find no page."] })));
  ok(trade + " 1: words between the buyers and the typing change nothing (the first untouched PDF, 2026-12-23)", () => /no count/.test(run({ back: ["Buyers in your town type phrases such as " + P("rows[1].phrase") + "."] })));
  ok(trade + ": one address is no 'different addresses'; two are", () => { put(dir, "local/n.json", { one: 1, two: 2 }); const f = (k) => run({ back: ["Your site holds {{local/n.json#" + k + "}} different addresses."] }); return /no difference/.test(f("one")) && !/no difference/.test(f("two")); });
  ok(trade + " 1: a counted search passes", () => !/no count/.test(run({ back: ["Buyers type " + P("rows[0].phrase") + " and find no page."] })));
  ok(trade + " 2: a search without the trade is refused in a sentence and a table", () => { const l = run({ back: ["You have no page for " + P("rows[2].phrase") + " yet."], sections: [{ table: { columns: ["Search"], rows: [[P("rows[2].phrase")]] } }] }); return /\$\.back\[0\]: .*trade/.test(l) && /\$\.sections\[0\]\.table\.rows\[0\]\[0\]: .*trade/.test(l); });
  ok(trade + " 2: a search with the trade passes", () => !/trade/.test(run({ back: ["You have no page for " + P("rows[0].phrase") + " yet."] })));
  ok(trade + " 5: the same number twice in a card or a line is refused", () => { const l = run({ numbers: [{ value: P("count"), label: "pages a buyer can open: " + P("count") }], back: ["You have " + P("count") + " pages of " + P("count") + "."] }); return /\$\.numbers\[0\]: .*twice/.test(l) && /\$\.back\[0\]: .*twice/.test(l); });
  ok(trade + " 1, 2: checkWriter carries these refusals", () => C.checkWriter({ pewp: dir, profile, answer: { back: ["Buyers type " + P("rows[1].phrase") + " and find no page."] } }).lines.some((x) => /no count/.test(x)));
  ok(trade + " end check 9: what was looked at is no finding", () => /no finding/.test(run({ back: ["The checks looked at how your home page loads, " + P("count") + " times."] })));
  ok(trade + " end check 10: a zero is nothing you already have", () => { put(dir, "research/zero.json", { n: 0 }); return /zero/.test(run({ have: [{ value: "{{research/zero.json#n}}", text: "guides on your site" }] })); });
}
const places = { rows: [] };
const answer = { verdict: "Refused.", numbers: [{ value: "{{a.json#n}}", label: "x" }], back: ["You have {{a.json#guides}} guides.", "Your home page takes {{a.json#ms}} to show on a phone."], plan: [{ fix: "f", why: "x {{a.json#n}}" }], sections: [{ topic: "site", title: "Your site", lede: "Your site has {{a.json#guides}} guides on it today.", points: ["Your site holds {{a.json#guides}} guides for a buyer."] }] };
ok("4: the fallback verdict is the strongest fact held, not the first line", () => /on a phone/.test(T.takeOut(answer, [{ at: "$.verdict" }], places).answer.verdict));
ok("7: the second reader is told a finding about the site is no standing", () => { const q = S.readerPrompt("Invented Co", [{ n: 1, text: "x" }]); return /needs a new page on your site/.test(q) && /finding about the site/.test(q) && /is a standing/.test(q); });
// writer-truth 2 (UNIFY's end check 10, 11, 13): who shows up is not picked by the model, a search stands as it was run and in quote marks, and a count from a search engine says whose and how long.
const A = await load("analysis-check.mjs");
for (const [trade, word, town] of [["roofing", "roof", "milby"], ["tutoring", "tutor", ""]]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writer-truth2-"));
  const q = word + " help" + (town ? " " + town : ""), q2 = word + " prices" + (town ? " " + town : ""), own = "bravostudio.test";
  const site = (i) => ({ url: "https://site" + i + ".test/page", domain: "site" + i + ".test", title: "Site " + i });
  const organic = Array.from({ length: 19 }, (_, i) => site(i));
  organic[11] = { url: "https://" + own + "/", domain: own, title: "Bravo Studio" };
  put(dir, "approved/business.json", { name: "Bravo Studio", domain: own, offer: word + " work", vocabulary: [word] });
  put(dir, "approved/competitors.json", { rows: [{ name: "Signed One", domain: "site7.test" }, { name: "Signed Away", domain: "away.test" }] });
  put(dir, "research/serp.json", { captures: [], forDemand: [{ query: q, organic }, { query: q2, organic: [site(40), site(41)] }] });
  put(dir, "research/web-rivals.json", { showing: { firms: [{ name: "Counted Firm", domain: "site4.test", searches: 5 }] } });
  put(dir, "research/demand.json", { rows: [{ phrase: word + " lessons never run" }] });
  const bing = (n) => ({ value: n, source: "Bing Webmaster API GetKeyword (us, en-US)", location: "US", estimate: true, unit: "Bing impressions 2026-09-24..2026-12-23 (an estimate of demand, not a search count)" });
  put(dir, "research/bing.json", { keywords: [{ query: q, related: false, volume: bing(1240) }] });
  const P = (f, p) => "{{research/" + f + ".json#" + p + "}}";
  const Q = P("serp", "forDemand[0].query"), D = (i) => P("serp", "forDemand[0].organic[" + i + "].domain");
  const run = (answer) => C.truthLines({ pewp: dir, answer }).join("\n");
  const say = (i) => run({ back: ["For " + Q + " the site " + D(i) + " shows up, and you do not."] });
  ok(trade + " r1: a result picked from far down is refused with its place", () => /\$\.back\[0\]: .*result 19 of 19/.test(say(18)) && /result 3 of 19/.test(run({ sections: [{ table: { columns: ["Search", "Site that shows up"], rows: [[Q, D(2)]] } }] })));
  ok(trade + " r1: the first result, a signed rival in the results and your own site pass", () => !/result \d+ of/.test(say(0) + say(7) + say(11)));
  ok(trade + " r1: a firm that shows up often passes with its count, not without", () => /result 5 of 19/.test(say(4)) && !/result \d+ of/.test(run({ back: ["For " + Q + " the site " + D(4) + " shows up, as in " + P("web-rivals", "showing.firms[0].searches") + " searches, and you do not."] })));
  ok(trade + " r1: a site paired with another search than the one it was read in is refused", () => /another search/.test(run({ back: ["For " + P("serp", "forDemand[1].query") + " the site " + D(0) + " shows up, and you do not."] })));
  ok(trade + " r1: a signed rival that stands in none of this search's results does not show up for it", () => /none of this search/.test(run({ back: ["For " + Q + " the firm " + P("competitors", "rows[1].name").replace("research/", "approved/") + " shows up, and you do not."] }).replace("research/competitors", "approved/competitors")) && !/none of this search/.test(run({ back: ["For " + Q + " the firm {{approved/competitors.json#rows[0].name}} shows up, and you do not."] })));
  ok(trade + " r2: a search in the writer's own words is refused", () => /run/.test(run({ back: ["A search for paid " + word + " visits shows no page of yours, " + P("bing", "keywords[0].volume.value") + " times."] })) && /run/.test(run({ verdict: "The main search for your trade does not show you." })));
  ok(trade + " r2: a search that was never run is not said to be made", () => /run/.test(run({ back: ["We searched for " + P("demand", "rows[0].phrase") + " and you do not show."] })));
  ok(trade + " r2: a search that was run passes, and so does a page we would build", () => !/run/.test(run({ back: ["A search for " + Q + " shows no page of yours.", "A search for {{research/serp.json#forDemand[1].query}} shows no page of yours.", P("demand", "rows[0].phrase") + " is a search we would build a page for."] })));
  ok(trade + " r3: 'by estimate' and 'in recent months' are refused", () => { const l = run({ back: ["By estimate, " + Q + " was shown " + P("bing", "keywords[0].volume.value") + " times.", "You were shown " + P("bing", "keywords[0].volume.value") + " times in recent months."] }); return /\$\.back\[0\]: .*whose/.test(l) && /\$\.back\[1\]: .*whose/.test(l); });
  ok(trade + " r5: a lede or verdict that speaks only of a rival's page is refused", () => { const l = run({ verdict: "Rivals have long pages with many questions.", sections: [{ lede: "{{approved/competitors.json#rows[0].name}} has a long page about " + word + " work." }] }); return /\$\.sections\[0\]\.lede: .*rival/.test(l) && /\$\.verdict: .*rival/.test(l); });
  ok(trade + " r5: with the business or what to do in it, the line passes", () => !/only of a rival/.test(run({ verdict: "Your rivals answer the price question and you do not.", sections: [{ lede: "{{approved/competitors.json#rows[0].name}} has a price page, so add one." }, { lede: "Build the page that {{approved/competitors.json#rows[0].name}} has." }] })));
  ok(trade + " r5: a verdict that says where buyers go instead of you is about the business", () => !/only of a rival/.test(run({ verdict: "Buyers who search for help read the pages of your rivals." })));
  const profile2 = { generatedAt: "2026-12-23T00:00:00Z", stations: [{ id: "demand", steps: [{ id: "x", bucket: "gathered", outputs: ["research/", "approved/"], jsonFiles: [] }] }] };
  const print = (analysis) => A.checkAnalysis({ pewp: dir, profile: profile2, analysis });
  const shown = (r, at) => r.rows.filter((x) => x.at === at).map((x) => x.shown ?? x.value).join(" | ");
  const r = print({ back: ["Bing showed this search " + P("bing", "keywords[0].volume.value") + " times.", "You do not show for " + Q + " yet.", 'You do not show for "' + Q + '" yet.'], sections: [{ table: { columns: ["Search"], rows: [[Q]] } }] });
  ok(trade + " r3: the program gives whose, how long and where with a Bing count", () => /^Bing's estimate for the whole US, September 24 to December 23/.test(r.rows.find((x) => x.at === "$.back[0]")?.count || ""));
  ok(trade + " r4: a search in a sentence is printed in quote marks, alone in a cell or quoted already it is not", () => shown(r, "$.back[1]") === '"' + q + '"' && shown(r, "$.back[2]") === q && shown(r, "$.sections[0].table.rows[0][0]") === q);
  ok(trade + " 1-5: checkWriter carries these refusals", () => C.checkWriter({ pewp: dir, profile: profile2, answer: { back: ["For " + Q + " the site " + D(18) + " shows up, and you do not."] } }).lines.some((x) => /result 19 of 19/.test(x)));
}
// HEAD 8:22 AM: a column that says the same in every row is no column; the column says "site that shows up"; only pages under a blog folder are counted as articles.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writer-truth3-"));
  put(dir, "research/serp.json", { captures: [], forDemand: [0, 1].map((i) => ({ query: "gutter help " + i, organic: [{ url: "https://same" + i + ".test/", domain: "same" + i + ".test" }] })) });
  put(dir, "research/bing.json", { keywords: [{ location: "US" }, { location: "US" }] });
  const P = (f, p) => "{{research/" + f + ".json#" + p + "}}", rows = [0, 1].map((i) => [P("serp", "forDemand[" + i + "].query"), P("bing", "keywords[" + i + "].location"), P("serp", "forDemand[" + i + "].organic[0].domain")]);
  const run = (answer) => C.truthLines({ pewp: dir, answer }).join("\n"), table = (columns, r = rows) => run({ sections: [{ table: { columns, rows: r } }] });
  ok("head 1: a column with the same value in every row is refused, the others are not", () => { const l = table(["Search", "Where", "Site that shows up"]); return /\.table\.columns\[1\]: .*same/.test(l) && !/columns\[0\]|columns\[2\]/.test(l); });
  ok("head 1: a table of one row keeps its columns", () => !/same/.test(table(["Search", "Where", "Site that shows up"], rows.slice(0, 1))));
  ok("head 3: a column of sites does not say they answer the search", () => /shows up/.test(table(["Search", "Where", "Site that answers it"])) && !/shows up"/.test(table(["Search", "Where", "Site that shows up"])));
  const K = await load("research-competitors.mjs");
  ok("head 2: an article is a page under a blog folder, never a guess from its address", () => { const by = K.kindCounts(["/blog/a/", "/news/b", "/how-to-book-more-calls/", "/what-a-long-and-wordy-page-name-says-here/", "/about/"]); return by.blog === 2 && by.other === 2; });
}
// ENGINE 8:33 AM: "most" only of the highest, a chart or table of counts holds the highest rows, one firm once in a table of who shows up, no empty cell.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writer-truth4-"));
  put(dir, "research/bing.json", { national: [{ query: "gutter guards", impressions: 900 }, { query: "gutter help", impressions: 500 }, { query: "gutter prices", impressions: 200 }, { query: "gutter parts", impressions: 0 }] });
  put(dir, "research/serp.json", { captures: [], forDemand: [0, 1].map((i) => ({ query: "gutter help " + i, organic: [{ url: "https://onefirm.test/" + i, domain: "onefirm.test" }] })) });
  const Q = (i) => "{{research/bing.json#national[" + i + "].query}}", N = (i) => "{{research/bing.json#national[" + i + "].impressions}}", run = (answer) => C.truthLines({ pewp: dir, answer }).join("\n");
  ok("(a) 'more than any other' beside a row that is not the highest is refused, beside the highest it passes", () => /\$\.back\[0\]: .*highest/.test(run({ back: ["Buyers search for " + Q(1) + " more than any other."] })) && /highest/.test(run({ back: ["The search " + Q(1) + " got the most showings, " + N(1) + "."] })) && !/highest/.test(run({ back: ["Buyers search for " + Q(0) + " more than any other."] })));
  const chart = (ids) => run({ charts: [{ kind: "demand", title: "Searches", items: ids.map((i) => ({ label: Q(i), value: N(i) })) }] });
  ok("(a) a chart of counts without the highest rows is refused", () => /\$\.charts\[0\]\.items: .*highest/.test(chart([1, 2])) && !/highest/.test(chart([0, 1])) && /\.table\.columns\[0\]: .*highest/.test(run({ sections: [{ table: { columns: ["Search", "Times shown"], rows: [[Q(1), N(1)], [Q(2), N(2)]] } }] })));
  const D = (i) => "{{research/serp.json#forDemand[" + i + "].organic[0].domain}}", q = (i) => "{{research/serp.json#forDemand[" + i + "].query}}";
  ok("(b) one firm stands once in a table of who shows up", () => /\$\.sections\[0\]\.table\.rows\[1\]: .*already/.test(run({ sections: [{ table: { columns: ["Search", "Site that shows up"], rows: [[q(0), D(0)], [q(1), D(1)]] } }] })));
  ok("(c) an empty cell, or a row with no number under a number, is refused", () => { const l = run({ sections: [{ table: { columns: ["Search", "Times shown"], rows: [[Q(0), N(0)], [Q(1), ""], [Q(2)]] } }] }); return /rows\[1\]: .*empty/.test(l) && /rows\[2\]: .*empty/.test(l) && !/rows\[0\]: .*empty/.test(l); });
}
ok("a heading about the searches for what you sell names no one search, so it passes", () => !/search was made/.test(C.truthLines({ pewp: os.tmpdir(), answer: { sections: [{ title: "Who shows up in the searches for what you sell" }] } }).join("\n")));
process.exit(failed ? 1 : 0);
