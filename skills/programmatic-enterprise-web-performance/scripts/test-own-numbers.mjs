// Test of OWN-NUMBERS (HEAD 2026-12-23): the business's own pages are counted like the rivals', and the report speaks of its own numbers. Two invented firms in two
// trades, a made snapshot with raw pages; a fake model; no network, no browser.
// Usage: node test-own-numbers.mjs [--scripts <dir>]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here), skill = path.dirname(dir);
const load = (f) => import(pathToFileURL(path.join(dir, f)).href);
const F = await load("lib-own-facts.mjs"), C = await load("lib-writer-check.mjs"), N = await load("analysis-check.mjs"), W = await load("audit-writer.mjs"), R = await load("research-competitors.mjs");
let failed = 0;
const ok = async (name, fn) => { try { const r = await fn(); if (r !== true) throw new Error(r === false ? "not true" : String(r)); console.log("ok " + name); } catch (e) { failed++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 400)); } };
const put = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
const P = (f, p) => "{{" + f + "#" + p + "}}";
const words = (n, w) => Array.from({ length: n }, (_, i) => w + (i % 7)).join(" ");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "own-numbers-"));

for (const t of [
  { trade: "plumbing", host: "brightpipe.example", name: "Brightpipe Plumbing", rival: "drainfolk.example", home: 61, price: 33 },
  { trade: "cleaning", host: "clearpane.example", name: "Clearpane Washing", rival: "glassmen.example", home: 47, price: 29 },
]) {
  const root = path.join(tmp, "site-checks", t.host), pewp = path.join(root, ".pewp"), snap = path.join(root, "snapshots", "2026-01-05");
  const html = (n, title) => "<html><head><title>" + title + "</title><meta name=\"description\" content=\"About " + t.trade + "\"></head><body><header>" + words(9, "menu") + "</header><nav>" + words(5, "nav") + "</nav><main><h1>" + title + "</h1> <p>" + words(n - title.split(" ").length, t.trade) + "</p></main><footer>" + words(8, "foot") + "</footer></body></html>";
  const made = [["home", "/", html(t.home, t.trade + " home"), 200], ["pricing", "/pricing", html(t.price, t.trade + " prices"), 200], ["gone", "/gone", "<html></html>", 404]];
  const pages = made.map(([slug, p, body, status]) => { fs.mkdirSync(path.join(snap, "pages", slug), { recursive: true }); fs.writeFileSync(path.join(snap, "pages", slug, "raw.html.gz"), zlib.gzipSync(body)); return { url: "https://" + t.host + p, finalUrl: "https://" + t.host + p, slug, status }; });
  put(path.join(snap, "_site.json"), { url: "https://" + t.host + "/", finishedAt: "2026-01-05T10:00:00Z", pages });
  put(path.join(pewp, "approved", "business.json"), { name: t.name, domain: t.host, offer: t.trade, vocabulary: [t.trade] });
  put(path.join(pewp, "business.json"), { name: t.name, domain: t.host });
  put(path.join(pewp, "business-read.json"), { step: "business-read" });
  put(path.join(pewp, "business-read", "evidence.json"), { sources: [{ path: "/", words: 17 }] });
  put(path.join(pewp, "psi", "2026-01-05.json"), { pages: [{ url: "https://" + t.host, strategy: "mobile", lcpMs: 1500 }, { url: "https://" + t.host + "/", strategy: "desktop", lcpMs: 400 }] });
  put(path.join(pewp, "research", "competitors.json"), { sites: [{ domain: t.rival, page: { mainWords: 2400 } }] });
  put(path.join(pewp, "research", "bing.json"), { rows: [{ phrase: t.trade + " near me", searches: 70 }] });
  put(path.join(pewp, "research", "web-rivals.json"), { rows: [], showing: { searches: 20, ownSite: 3, firms: [{ name: t.rival, searches: 5 }] } });
  put(path.join(pewp, "research", "phrase-worth.json"), { phrases: [{ phrase: t.trade + " quote", near: { value: "now" } }, { phrase: t.trade + " guide", near: { value: "learning" } }] });
  put(path.join(pewp, "authority.json"), { target: t.host, results: [{ domain: t.host, inGraph: true, linkingDomains: 4 }, { domain: t.rival, inGraph: true, linkingDomains: 730 }] });
  put(path.join(pewp, "report.json"), { questions: [{ n: 1, facts: { pagesWithoutDescription: { value: 0, of: 2 }, pagesWithoutCanonical: { value: 1 } } }] });
  const step = (id, ...outputs) => ({ id, bucket: "gathered", state: "RUN", outputs, jsonFiles: outputs.filter((o) => o.endsWith(".json")) });
  const read = { ...step("business-read", "business-read.json", "business-read/evidence.json"), outputs: ["business-read.json", "business-read/"] };
  const profile = { generatedAt: "2026-01-05T11:00:00Z", host: t.host, key: "https://" + t.host + "/", stations: [
    { id: "site", steps: [step("psi", "psi/2026-01-05.json")] },
    { id: "business", steps: [read, step("approve-business", "approved/business.json"), step("competitors", "research/competitors.json"), step("demand-bing", "research/bing.json"), step("web-rivals", "research/web-rivals.json"), step("phrase-worth", "research/phrase-worth.json"), step("authority", "authority.json")] }] };
  put(path.join(pewp, "profile.json"), profile);
  const check = (answer) => C.checkWriter({ pewp, profile, answer, gatheredStations: ["site"] }).lines;
  const at = (lines, re) => lines.filter((l) => re.test(l));

  await ok(t.trade + " 1: each own page is counted by the rivals' function, pages of pages read", () => {
    const got = F.ownPages(pewp), want = made.slice(0, 2).map(([, p, body]) => ({ path: p, words: R.page(body, "https://" + t.host + p).mainWords }));
    if (JSON.stringify(got.rows) !== JSON.stringify(want) || want[0].words !== t.home || want[1].words !== t.price) return JSON.stringify(got.rows) + " want " + t.home + "/" + t.price;
    return got.pagesRead === "2 of 3" && got.strengths.description === "2 of 2 pages have a description" || JSON.stringify([got.pagesRead, got.strengths]);
  });
  let prompt = "";
  await ok(t.trade + " 1: the writer is given the own-pages file, and not the business reader's short counts", async () => {
    await W.write({ log: () => {}, now: () => Date.now(), brief: () => "{{FILES}}", playbook: () => "", fixes: () => [{ id: "words", fix: "Write more", evidence: ["site"] }], ask: async (o) => { prompt = o.prompt; return { kind: "spawn", said: "no model in a test" }; } }, [profile.key, "--cwd", tmp]);
    return prompt.includes("research/own-pages.json") && !prompt.includes("business-read/evidence.json") && JSON.parse(fs.readFileSync(path.join(pewp, "research", "own-pages.json"), "utf8")).rows[0].words === t.home || "files: " + prompt.slice(0, 300);
  });
  await ok(t.trade + " 1: a short count of the business reader is refused, the own-pages count passes", () => {
    const got = N.checkAnalysis({ pewp, profile, analysis: { back: ["Your home page has " + P("business-read/evidence.json", "sources[0].words") + " words.", "Your home page has " + P("research/own-pages.json", "rows[0].words") + " words."] } });
    return got.problems.length === 1 && got.problems[0].at === "$.back[0]" && got.rows.some((r) => r.value === String(t.home)) || JSON.stringify(got.problems);
  });
  await ok(t.trade + " 2: a rival's number and a market count are refused in the numbers we report against, with their place", () => {
    const l = at(check({ numbers: [{ value: P("authority.json", "results[0].linkingDomains"), label: "sites that link to you" }, { value: P("research/competitors.json", "sites[0].page.mainWords"), label: "words on a page" }, { value: P("research/bing.json", "rows[0].searches"), label: "times searched" }] }), /not a number about this business/);
    return l.length === 2 && l[0].startsWith("$.numbers[1]: ") && l[1].startsWith("$.numbers[2]: ") || l.join(" / ");
  });
  await ok(t.trade + " 2: its own numbers pass, a rival's row of a shared file does not", () => {
    const l = at(check({ numbers: [{ value: P("research/web-rivals.json", "showing.ownSite") + " of " + P("research/web-rivals.json", "showing.searches"), label: "searches where your site comes up" }, { value: P("research/own-pages.json", "read"), label: "pages of your own" }, { value: P("authority.json", "results[1].linkingDomains"), label: "sites that link" }] }), /not a number about this business/);
    return l.length === 1 && l[0].startsWith("$.numbers[2]: ") || l.join(" / ");
  });
  await ok(t.trade + " 2: none of the model's numbers stands: the code's own cards, in HEAD's order", () => {
    const answer = { numbers: [{ value: P("research/bing.json", "rows[0].searches"), label: "times searched" }] }, got = C.standOwn({ pewp, profile, answer, lines: ["$.numbers[0]: refused"] });
    const v = got?.numbers.map((c) => c.value).join(" ; ");
    if (!got || got.numbers.length !== 3 || !/showing\.ownSite.*showing\.searches/.test(got.numbers[0].value) || !/results\[0\]\.linkingDomains/.test(got.numbers[1].value) || !/own-pages\.json#read/.test(got.numbers[2].value)) return String(v);
    const n = N.checkAnalysis({ pewp, profile, analysis: { numbers: got.numbers } });
    if (n.problems.length || at(check(got), /numbers/).filter((l) => !/must hold|is missing/.test(l)).length) return JSON.stringify([n.problems, at(check(got), /numbers/)]);
    return C.standOwn({ pewp, profile, answer: { numbers: [answer.numbers[0], got.numbers[0]] }, lines: ["$.numbers[0]: refused"] }) === null || "replaced while one still stood";
  });
  await ok(t.trade + " 2: through the writer, two answers with a rival's number only end with the business's own numbers", async () => {
    const answer = { business: P("approved/business.json", "name"), verdict: "Your own pages say too little for a buyer to go on.", numbers: [{ value: P("research/competitors.json", "sites[0].page.mainWords"), label: "words on a rival's page" }], have: [], back: ["Your home page has " + P("research/own-pages.json", "rows[0].words") + " words."],
      sections: [{ topic: "site", title: "Your own pages", lede: "Your home page has " + P("research/own-pages.json", "rows[0].words") + " words for a buyer to read.", points: [1, 2, 3, 4, 5, 6].map((i) => "Point " + "abcdef"[i - 1] + ": your prices page holds " + P("research/own-pages.json", "rows[1].words") + " words."), table: { columns: ["Your page", "Words"], rows: Array.from({ length: 10 }, (_, i) => [P("research/own-pages.json", "rows[" + (i % 2) + "].path"), P("research/own-pages.json", "rows[" + (i % 2) + "].words")]) } }],
      plan: [{ fix: "words", why: "Your home page has " + P("research/own-pages.json", "rows[0].words") + " words." }], charts: [] };
    const reply = (s) => ({ kind: "ok", exitCode: 0, seconds: 1, costUsd: 0, cli: { is_error: false, result: s, usage: {} } }), lines = [];
    const code = await W.write({ log: (l) => lines.push(l), now: () => Date.now(), brief: () => "{{FILES}}", playbook: () => "", fixes: () => [{ id: "words", fix: "Write more", evidence: ["site"] }], ask: async (o) => o.prompt.startsWith("SECOND READER") ? reply(JSON.stringify([...o.prompt.matchAll(/^(\d+)\. /gm)].map((m) => ({ n: Number(m[1]), standing: "no", english: "yes" })))) : reply(JSON.stringify(answer)) }, [profile.key, "--cwd", tmp]);
    if (code !== 0) return "exit " + code + " " + lines.join(" / ") + " " + (fs.existsSync(path.join(pewp, "writer", "refused.txt")) ? fs.readFileSync(path.join(pewp, "writer", "refused.txt"), "utf8") : "");
    const w = JSON.parse(fs.readFileSync(path.join(pewp, "writer.json"), "utf8"));
    return w.numbers[0].value === "3 of 20" && w.numbers[1].value === "4" || JSON.stringify(w.numbers);
  });
  await ok(t.trade + " 3: a zero of faults is refused and its strength named; the strength passes", () => {
    const l = at(check({ have: [{ value: P("report.json", "questions[0].facts.pagesWithoutDescription.value") + " pages", text: "No page lacks a description." }] }), /zero faults/);
    if (l.length !== 1 || !l[0].startsWith("$.have[0].value: ") || !l[0].includes("{{research/own-pages.json#strengths.description}}")) return l.join(" / ");
    const good = { have: [{ value: P("research/own-pages.json", "strengths.description"), text: "on your site" }], back: [P("report.json", "questions[0].facts.pagesWithoutCanonical.value") + " page names no address of its own."] };
    return at(check(good), /zero faults/).length === 0 && N.checkAnalysis({ pewp, profile, analysis: { have: good.have } }).checked?.have[0].value === "2 of 2 pages have a description" || JSON.stringify([at(check(good), /zero faults/), N.checkAnalysis({ pewp, profile, analysis: { have: good.have } }).problems]);
  });
  await ok(t.trade + " 3: only the home page was timed, so no sentence speaks of the speed of the site or its pages", () => {
    const l = at(check({ verdict: "Your site is fast, but it says little.", back: ["Your pages open fast but say little.", "Your home page shows in " + P("psi/2026-01-05.json", "pages[0].lcpMs") + " on a phone.", "Your site has few pages."] }), /only the home page was timed/);
    return l.length === 2 && l.some((x) => x.startsWith("$.verdict")) && l.some((x) => x.startsWith("$.back[0]")) || l.join(" / ");
  });
  await ok(t.trade + " 3: how near a buyer is reads in words, marked as our judgement", () => {
    const got = N.checkAnalysis({ pewp, profile, analysis: { a: P("research/phrase-worth.json", "phrases[0].near.value"), b: P("research/phrase-worth.json", "phrases[1].near.value") } });
    return got.checked?.a === "ready to buy (our judgement)" && got.checked?.b === "still comparing (our judgement)" || JSON.stringify([got.problems, got.checked]);
  });
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
