// Usage: node test-browse-typed-suggest.mjs [--scripts <dir>]
// BROWSE-LIKE-A-PERSON B3D: Google suggestions are read by typing each sheet phrase into Google's own box (reached by name) and reading the autocomplete list;
// the ads library is reached by name and the advertiser typed in its own box; both write the shapes the old request reader wrote. Phrases: the sheet's, after "sheet ok".
// Fakes only: no browser, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const W = await imp("work-lane.mjs"), S = await imp("lib-phrase-sheet.mjs"), RE = await imp("lib-reach-engine.mjs");
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const code = (f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const SA = "service" + "Area";
const BIZ = { name: "Tern Test Realty", credentials: { brokerage: "Tern Test" }, kind: "real-estate-agent", vocabulary: ["homes", "condos"], competitors: ["https://www.rival-one.example/", "rival-two.example"], audience: "buyers and sellers", locations: [{ [SA]: ["Sampleton, CA", "Exampleville, CA"] }] };
function run({ ok = true } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "btsug-"));
  fs.mkdirSync(path.join(d, "approved"), { recursive: true });
  S.writeSheet(d, S.buildSheet(S.intakeFromBusiness(BIZ), S.loadTemplates(), [])); if (ok) S.markOk(d);
  return d;
}
const fake = () => { const log = []; return { log, conn: { send: async (method, p) => { log.push({ method, p }); return {}; } } }; };
const stubs = (extra = {}) => {
  const calls = [];
  return { calls, reach: async (c, e) => { calls.push(["reach", e]); return { ok: true, host: "www.google.com" }; }, type: async (c, q) => { calls.push(["type", q]); return { ok: true, matched: true, boxValue: q }; },
    read: async () => ({ text: "page", list: [] }), sleep: async () => {}, pauseMs: 0, ...extra };
};

await t("G1 the new readers exist", () => { for (const k of ["suggestGoogleByTyping", "adsByTyping", "adsVerdict", "putSuggest", "putAds", "googleSheetPhrases", "adsSheetPhrases", "typeForSuggest"]) eq(typeof W[k], "function", k); });
await t("G2 the phrases are the sheet's, after 'sheet ok'; before it the reader WAITS", () => {
  const d = run(), ph = (e) => S.sheetPhrases(d, e).map((l) => l.phrase);
  eq(W.googleSheetPhrases(d), ph("google")); eq(W.adsSheetPhrases(d).map((x) => x.phrase), ph("adstransparency"));
  eq(W.googleSheetPhrases(d).length > 0 && ph("adstransparency").length > 0, true);
  for (const f of [W.googleSheetPhrases, W.adsSheetPhrases]) { let m = ""; try { f(run({ ok: false })); } catch (e) { m = e.message; } eq(/^WAIT: sheet not ok/.test(m), true, m); }
});
await t("G3 google: reached by name once, every phrase typed, the autocomplete list kept, no navigate", async () => {
  const f = fake(), s = stubs({ read: async () => ({ text: "ok", list: ["homes in sampleton ca", "homes in sampleton price"] }) });
  const r = await W.suggestGoogleByTyping({ conn: f.conn, phrases: ["homes in sampleton", "condos in sampleton"], ...s });
  eq(s.calls, [["reach", "google"], ["type", "homes in sampleton"], ["type", "condos in sampleton"]]);
  eq(r.rows.map((x) => x.seed), ["homes in sampleton", "condos in sampleton"]); eq(r.rows[0].list.length, 2);
  eq(f.log.filter((x) => x.method === "Page.navigate").length, 0);
});
await t("G4 google: a box that did not hold the phrase, or a list for another query, is set aside with its reason", async () => {
  const s = stubs({ type: async (c, q) => ({ ok: true, matched: !/second/.test(q), boxValue: q }), read: async () => ({ text: "x", list: ["cheap flights"] }) });
  const r = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["first homes", "second homes"], ...s });
  eq(r.rows.length, 0); eq(r.set.length, 2); eq(/box/.test(r.set[1].why), true, r.set[1].why); eq(/blocked/.test(r.set[0].why), true, r.set[0].why);
});
await t("G5 google: a robot page stops the host; the engine not reached sets every phrase aside", async () => {
  const s = stubs({ read: async () => ({ text: "unusual traffic from your network", list: [] }) });
  const r = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["a homes", "b homes", "c homes"], ...s });
  eq(s.calls.filter((c) => c[0] === "type").length, 1); eq(r.stops.length, 1); eq(r.set.length, 3);
  const s2 = stubs({ reach: async () => ({ ok: false, blocked: "no start-page search box" }) });
  const r2 = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["a homes", "b homes"], ...s2 });
  eq(s2.calls.filter((c) => c[0] === "type").length, 0); eq(r2.set.length, 2); eq(/no start-page search box/.test(r2.set[0].why), true);
});
await t("G6 google: a phrase after the deadline is not typed", async () => {
  const s = stubs(); const r = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["a homes"], deadline: 5, now: () => 10, ...s });
  eq(s.calls.filter((c) => c[0] === "type"), []); eq(r.set[0].why, "the lane's time ended");
});
await t("G7 typeForSuggest types the phrase in the box and never presses Enter", async () => {
  const log = []; let typed = "";
  const conn = { send: async (method, p) => { log.push({ method, p }); if (method === "Input.dispatchKeyEvent" && p.type === "keyDown" && p.text) typed += p.text;
    if (method === "Runtime.evaluate") return { result: { value: p.expression === RE.EXPR_BOX ? { x: 10, y: 10 } : typed } }; return {}; } };
  const r = await W.typeForSuggest(conn, "homes in sampleton", { sleep: async () => {}, rand: () => 0.5 });
  eq(r.ok && r.matched, true, JSON.stringify(r)); eq(typed, "homes in sampleton");
  eq(log.filter((x) => x.method === "Input.dispatchKeyEvent" && /Enter/.test(JSON.stringify(x.p))).length, 0);
  let m = ""; try { await W.typeForSuggest(conn, "site:example.org", { sleep: async () => {} }); } catch (e) { m = e.message; } eq(/refused/.test(m), true, m);
});
await t("G8 putSuggest writes captures/autocomplete/<seed>.google.json in the old shape", () => {
  const d = run(); W.putSuggest({ pewp: d, seed: "homes in sampleton", engine: "google", list: ["a", "b"], language: "en", city: "Sampleton, CA" });
  const f = fs.readdirSync(path.join(d, "captures", "autocomplete")); eq(f.length, 1); eq(/\.google\.json$/.test(f[0]), true, f[0]);
  const j = JSON.parse(fs.readFileSync(path.join(d, "captures", "autocomplete", f[0]), "utf8"));
  eq(Object.keys(j).sort(), ["browser", "capturedAt", "engine", "language", "location", "method", "seed", "suggestions"]);
  eq([j.seed, j.engine, j.method, j.suggestions, j.location.requested], ["homes in sampleton", "google", "typed", ["a", "b"], "Sampleton, CA"]);
});
await t("G9 adsVerdict reads the page's text: ads, none, or blocked", () => {
  eq(W.adsVerdict("Tern Test Realty", "Tern Test Realty\nAbout 12 ads\nText Image").verdict, "ok");
  eq(W.adsVerdict("Tern Test Realty", "Tern Test Realty\nAbout 12 ads").adCount, 12);
  eq(W.adsVerdict("Tern Test Realty", "Tern Test Realty has no ads to show").verdict, "none");
  eq(W.adsVerdict("Tern Test Realty", "Something else entirely 40 ads").verdict, "blocked");
});
await t("G10 ads: reached by name, the advertiser typed, ok and none are written as the old file shape, a blocked page is not", async () => {
  const d = run(), pages = { "Tern Test Realty": "Tern Test Realty\nAbout 12 ads", "Tern Test": "Tern Test has no ads", "Other Name": "Totally different page" };
  const lines = [{ phrase: "Tern Test Realty" }, { phrase: "Tern Test" }, { phrase: "Other Name" }]; let cur = "";
  const s = stubs({ reach: async (c, e) => { s.calls.push(["reach", e]); return { ok: true }; }, type: async (c, q) => { cur = q; s.calls.push(["type", q]); return { ok: true, matched: true, boxValue: q }; }, read: async () => ({ text: cur === "Other Name" ? "Totally different page" : pages[cur] }) });
  const r = await W.adsByTyping({ conn: fake().conn, pewp: d, lines, ...s });
  eq(s.calls[0], ["reach", "adstransparency"]); eq(s.calls.filter((c) => c[0] === "type").map((c) => c[1]), lines.map((l) => l.phrase));
  const files = fs.readdirSync(path.join(d, "captures", "ads")).sort(); eq(files.length, 2, files.join());
  const c = JSON.parse(fs.readFileSync(path.join(d, "captures", "ads", "tern-test-realty-google-transparency.json"), "utf8"));
  eq([c.advertiser, c.library, c.running, c.adCount], ["Tern Test Realty", "google-transparency", true, 12]); eq("capturedAt" in c && "url" in c && "region" in c, true);
  eq(r.wrote, 2); eq(r.left.length, 1); eq(r.left[0].advertiser, "Other Name");
});
await t("G11 ads: a robot page stops the library, the rest is left", async () => {
  const s = stubs({ read: async () => ({ text: "unusual traffic from your network" }) });
  const r = await W.adsByTyping({ conn: fake().conn, pewp: run(), lines: [{ phrase: "A One" }, { phrase: "B Two" }], ...s });
  eq(s.calls.filter((c) => c[0] === "type").length, 1); eq(r.stops.length, 1); eq(r.left.length, 2);
});
await t("G12 no built engine link in work-lane; run-lanes passes no seeds file; ai-ask-engine holds no prompt text of its own", () => {
  eq(code("work-lane.mjs").match(/https?:\/\/[^"'\s]*(bing|google)\.|osjson|seeds\.json|Page\.navigate/g) || [], []);
  eq(/seeds-file|seeds\.json/.test(code("run-lanes.mjs")), false);
  const a = code("ai-ask-engine.mjs");
  eq(/'clip'/.test(a) && /ai-oneshot\.mjs/.test(a), true);   // the text comes from ai-oneshot clip: the locked prompt (refused when it differs from prompt-lock.json)
  eq(/promptText|const\s+(PROMPT|QUESTION)s?\s*=/.test(a), false);
});
await t("G13 the repo guard: no row of work-lane, run-lanes or ai-ask-engine is left in PENDING", () => {
  const src = fs.readFileSync(path.join(dir, "test-browse-like-person.mjs"), "utf8");
  eq(src.split("\n").filter((l) => /"file":"scripts\/(work-lane|run-lanes|ai-ask-engine)\.mjs"/.test(l)).length, 0);
});
await t("H1 ads: the advertisers are the business name and each competitor name from the prep, after 'sheet ok'; none is 'client'", () => {
  const d = run(); fs.writeFileSync(path.join(d, "business.json"), JSON.stringify(BIZ));
  const a = W.adsAdvertisers(d);
  eq(a.map((x) => x.phrase), ["Tern Test Realty", "rival one", "rival two"]);
  eq(a.some((x) => /^client$/i.test(x.phrase) || x.advertiser === "client"), false);
  eq(a.map((x) => x.advertiser), ["tern-test-realty", "rival-one", "rival-two"]);
  let m = ""; try { const e = run({ ok: false }); fs.writeFileSync(path.join(e, "business.json"), JSON.stringify(BIZ)); W.adsAdvertisers(e); } catch (e) { m = e.message; } eq(/^WAIT: sheet not ok/.test(m), true, m);
});
await t("H2 ads: three advertisers typed by name write three files named by the slug of the name, none client", async () => {
  const d = run(); fs.writeFileSync(path.join(d, "business.json"), JSON.stringify(BIZ)); let cur = "";
  const s = stubs({ type: async (c, q) => { cur = q; return { ok: true, matched: true, boxValue: q }; }, read: async () => ({ text: cur + "\nAbout 3 ads" }) });
  const r = await W.adsByTyping({ conn: fake().conn, pewp: d, lines: W.adsAdvertisers(d), ...s });
  eq(r.wrote, 3); eq(fs.readdirSync(path.join(d, "captures", "ads")).sort(), ["rival-one-google-transparency.json", "rival-two-google-transparency.json", "tern-test-realty-google-transparency.json"]);
  eq(JSON.parse(fs.readFileSync(path.join(d, "captures", "ads", "rival-one-google-transparency.json"), "utf8")).advertiser, "rival one");
});
await t("H3 Bing related searches are their own kind: captures/related/<seed>.bing.json from the results page; autocomplete holds only the list under the box", () => {
  const d = run(); W.putRelatedRows({ pewp: d, rows: [{ seed: "homes in sampleton", list: ["a", "b"] }], language: "en", places: [] });
  eq(fs.existsSync(path.join(d, "captures", "autocomplete")), false);
  const f = fs.readdirSync(path.join(d, "captures", "related")); eq(f.length, 1); eq(/\.bing\.json$/.test(f[0]), true, f[0]);
  const j = JSON.parse(fs.readFileSync(path.join(d, "captures", "related", f[0]), "utf8"));
  eq([j.seed, j.engine, j.kind, j.method, j.related], ["homes in sampleton", "bing", "related-searches", "typed-then-results", ["a", "b"]]);
  eq("suggestions" in j, false); eq(/results page/.test(j.browser) && !/own box/.test(j.browser), true, j.browser);
  const main = code("work-lane.mjs").split("async function main")[1];
  eq(/putRelatedRows\(/.test(main) && !/putSuggestRows\(\{[^}]*engine: "bing"/.test(main), true);
});
await t("H4 Bing Maps local rank is read by the collector (bing-local.mjs, mapsGrid; client-plan.mjs:91): the lane names it and does not call it BLOCKED", () => {
  eq(W.NO_READER.some((x) => /Bing Maps/.test(x[0])), false);
  const r = (W.READ_ELSEWHERE || []).find((x) => /Bing Maps/.test(x[0]));
  eq(!!r, true); eq(/bing-local\.mjs/.test(r[1]) && /mapsGrid/.test(r[1]) && /client-plan\.mjs:91/.test(r[1]), true, JSON.stringify(r));
  eq(/^BLOCKED/.test(r[0] + r[1]), false);
  eq(/READ_ELSEWHERE/.test(code("work-lane.mjs").split("async function main")[1]), true);
});
await t("H5 ads: each capture carries its role; a competitor named in the prep is typed by that name, the host label is the fallback, and the capture says which", async () => {
  const d = run(); fs.writeFileSync(path.join(d, "business.json"), JSON.stringify({ ...BIZ, competitors: [{ name: "Rival One Realty", domain: "rival-one.example" }, "https://www.rival-two.example/"] }));
  const a = W.adsAdvertisers(d);
  eq(a.map((x) => x.phrase), ["Tern Test Realty", "Rival One Realty", "rival two"]);
  eq(a.map((x) => x.role), ["client", "competitor", "competitor"]);
  eq(a.map((x) => x.nameFrom), ["business", "prep", "host"]);
  let cur = "";
  const s = stubs({ type: async (c, q) => { cur = q; return { ok: true, matched: true, boxValue: q }; }, read: async () => ({ text: cur + "\nAbout 3 ads" }) });
  await W.adsByTyping({ conn: fake().conn, pewp: d, lines: a, ...s });
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(d, "captures", "ads", f), "utf8"));
  const c1 = rd("tern-test-realty-google-transparency.json"), c2 = rd("rival-one-realty-google-transparency.json"), c3 = rd("rival-two-google-transparency.json");
  eq([c1.advertiser, c1.role, c1.nameFrom], ["Tern Test Realty", "client", "business"]);
  eq([c2.advertiser, c2.role, c2.nameFrom], ["Rival One Realty", "competitor", "prep"]);
  eq([c3.advertiser, c3.role, c3.nameFrom], ["rival two", "competitor", "host"]);
});
const dom = (parts) => ({ querySelectorAll: (sel) => sel.split(",").flatMap((p) => parts[p.trim()] || []).map((tx) => ({ innerText: tx })), body: { innerText: "page" } });
const evalSuggest = (document) => new Function("document", "return " + W.EXPR_SUGGEST)(document);
await t("H6 google suggest: the expression reads the options once; a box that holds each item in two matching elements gives each item once", () => {
  eq(/ul\[role=listbox\] li/.test(W.EXPR_SUGGEST), false);
  const both = dom({ "[role=listbox] [role=option]": ["homes in sampleton", "homes in sampleton price"], "ul[role=listbox] li": ["homes in sampleton", "homes in sampleton price"] });
  eq(evalSuggest(both).list, ["homes in sampleton", "homes in sampleton price"]);
  const twice = dom({ "[role=listbox] [role=option]": ["a homes", "a homes", "a homes cheap"] });
  eq(evalSuggest(twice).list, ["a homes", "a homes cheap"]);
});
await t("H7 google suggest: waits (bounded) until the items hold the typed phrase; a trending list first is not kept", async () => {
  let reads = 0;
  const s = stubs({ read: async () => { reads++; return { text: "ok", list: reads < 3 ? ["trending now", "weather today"] : ["homes in sampleton", "homes in sampleton price"] }; } });
  const r = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["homes in sampleton"], ...s });
  eq(reads, 3); eq(r.rows.map((x) => x.list), [["homes in sampleton", "homes in sampleton price"]]);
  let n2 = 0; const s2 = stubs({ read: async () => { n2++; return { text: "ok", list: ["trending now"] }; } });
  const r2 = await W.suggestGoogleByTyping({ conn: fake().conn, phrases: ["homes in sampleton"], ...s2 });
  eq(n2 > 1 && n2 <= 20, true, String(n2)); eq(r2.rows.length, 0); eq(r2.set.length, 1);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
