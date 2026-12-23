// Usage: node test-research-own-page.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// RESEARCH-MEND (HEAD 2026-12-23): a business read from its own site that names no town. Its searches proposed from its own page are judged, reach the list of results pages and the targets;
// a search "near me" is no target of a business without a town and never breaks the step; two proposed searches that are one search make one page; the business's own name is never asked for
// related searches; the words of a firm that serves real estate teams stay its own. FIXTURES ONLY: invented business, a temp folder, a local stand-in for Bing; no other request.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, serve, mkTmp, rmTmp, J, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));

async function scenarios(dir) {
  const tmp = mkTmp("ownpage"), results = [], check = checker(results);
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const [R, B, PW, LS] = await Promise.all(["research.mjs", "research-bing.mjs", "phrase-worth.mjs", "lib-phrase-sheet.mjs"].map(imp));
  const HOST = "ownpage.test", market = { country: "US", language: "en" }, now = new Date().toISOString();
  const biz = { name: "Tallwood Callers", domain: HOST, kind: "appointment setting service for real estate teams", industry: "general", offer: "Booked appointments for real estate teams", audience: "real estate teams", services: ["appointment setting"], locations: [], competitors: [], goals: ["leads"], brand: { constraints: [] }, existing: { site: "https://" + HOST + "/", socials: [] }, launchState: "live", market, notAsked: ["competitors"], searchConsole: "no" };
  const pewp = path.join(tmp, "site-checks", HOST, ".pewp"), rdir = path.join(pewp, "research"), ctx = { pewp, rdir, business: biz, market, domain: HOST, loc: { target: "https://" + HOST + "/" } };
  W(path.join(pewp, "business.json"), biz);

  // 1 the judge reads the searches proposed from the page
  W(path.join(rdir, "phrases-proposed.json"), { phrases: [{ phrase: "pay per appointment real estate" }] });
  check("1: a search proposed from the client's own page is put to the judge", PW.phrasesOf(pewp).includes("pay per appointment real estate"), JSON.stringify(PW.phrasesOf(pewp)));

  // 2 Bing: related searches for a service, never for the business's own name
  const asked = [], one = (Query, Impressions) => ({ Query, Impressions, BroadImpressions: Impressions + 20, Date: "/Date(1760000000000)/" });
  const srv = await serve((r) => { const u = new URL(r.url, "http://127.0.0.1"), m = u.pathname.split("/").pop(), q = u.searchParams.get("q"); asked.push(m + ":" + q); return { body: { d: m === "GetRelatedKeywords" ? [one(q + " cost", 40), one("wells fargo appointment", 900), one("appointment setting companies", 50)] : [one(q, 30)] } }; });
  process.env.BING_API_BASE = srv.url; process.env.BING_WEBMASTER_KEY = "test"; process.env.PEWP_TEST_GAP_MS = "0";
  const bing = await B.run(ctx, { seeds: ["tallwood callers reviews", "appointment setting service"], related: true }).catch((e) => ({ error: String(e.message || e) }));
  await srv.close?.();
  check("2: the business's own name is asked for its number and never for related searches; a service still is", asked.includes("GetKeyword:tallwood callers reviews") && !asked.includes("GetRelatedKeywords:tallwood callers reviews") && asked.includes("GetRelatedKeywords:appointment setting service"), JSON.stringify([asked, bing.error]));
  const has = (q) => (bing.keywords || []).some((k) => k.query === q);
  check("2b: a related search that shares only one general word (appointment, review) with what the business sells stays out, with the reason", has("appointment setting companies") && has("appointment setting service cost") && !has("wells fargo appointment") && (bing.droppedOffTopic || []).some((d) => d.query === "wells fargo appointment" && /only the general word/.test(d.reason)), JSON.stringify([(bing.keywords || []).map((k) => k.query), bing.droppedOffTopic]));
  delete process.env.BING_WEBMASTER_KEY; delete process.env.BING_API_BASE; fs.rmSync(path.join(rdir, "bing.json"), { force: true });

  // 3 the list of results pages holds the proposed searches the judge said yes to
  const sheet = LS.buildSheet(LS.intakeFromBusiness(biz), LS.loadTemplates(), []); LS.writeSheet(pewp, sheet);
  LS.addLines(pewp, ["pay per appointment real estate", "outsourced isa for real estate teams", "open houses this weekend"].map((phrase) => ({ engine: "claude", kind: "query", template: "claude", phrase, audience: "", place: "", vars: { phrase: { value: phrase, source: "claude phrases.md" } } }))); LS.markOk(pewp);
  const yes = (phrase, v = "yes") => ({ phrase, need: phrase, sells: { value: v }, near: null, evidence: [], showings: 0 });
  W(path.join(rdir, "phrase-worth.json"), { version: 1, phrases: [yes("pay per appointment real estate"), yes("outsourced isa for real estate teams"), yes("open houses this weekend", "no")] });
  const list = (b) => R.captureRequests({ ...ctx, business: b }, {}, {}).items.map((i) => i.query), got = list(biz), { notAsked, ...asker } = biz;
  check("3: the results pages to read hold the proposed searches worth a yes, not the one the business does not sell", got.includes("pay per appointment real estate") && got.includes("outsourced isa for real estate teams") && !got.includes("open houses this weekend"), JSON.stringify(got));
  check("3b: a business whose owner answered keeps its hand list", !list(asker).includes("pay per appointment real estate"), JSON.stringify(list(asker)));
  fs.rmSync(path.join(rdir, "phrase-worth.json"), { force: true });

  // 4 the run: no town; "near me" from Bing, a seed that reads as local, two proposed searches that are one
  const vol = (n) => ({ value: n, source: "Bing", fetchedAt: now, cacheFile: "cache/x.json", estimate: true });
  W(path.join(rdir, "seeds.json"), { step: "seeds", status: "ok", generatedAt: now, serviceListFrom: "phrases.tsv", queries: [["real estate appointment setting", "sheet: service"], ["real estate lead appointment booking service", "claude"], ["appointment setting for real estate", "claude"]].map(([query, source]) => ({ query, source, from: "x", location: null })) });
  W(path.join(rdir, "bing.json"), { step: "bing", status: "ok", generatedAt: now, keywords: [{ query: "real estate near me", related: true, volume: vol(900), broad: vol(900) }, { query: "real estate appointment setting", related: false, volume: vol(50), broad: vol(70) }, { query: "real estate cold calling services", related: true, volume: vol(120), broad: vol(130) }] });
  W(path.join(pewp, "approved", "business.json"), biz);
  const env = { ...process.env, GSC_TOKEN_FILE: path.join(tmp, "none.json"), GOOGLE_SERVICE_ACCOUNT_JSON: "", PEWP_TEST_GAP_MS: "0" }; delete env.BING_WEBMASTER_KEY;
  const r = await new Promise((resolve) => { const p = spawn(process.execPath, [path.join(dir, "research.mjs"), "https://" + HOST + "/", "--cwd", tmp, "--yes", "--rivals-later"], { env, windowsHide: true }); let o = ""; p.stdout.on("data", (c) => (o += c)); p.stderr.on("data", (c) => (o += c)); p.on("close", (code) => resolve({ code, o })); });
  const t = fs.existsSync(path.join(pewp, "targets.json")) ? J(path.join(pewp, "targets.json")) : null, cl = t?.clusters || [], names = cl.map((c) => c.primaryQuery);
  const un = fs.existsSync(path.join(rdir, "unmeasured.json")) ? J(path.join(rdir, "unmeasured.json")).searches : [];
  check("4: a business without a town: research ends with exit 0 and its targets pass our own checks", r.code === 0 && !!t && R.checkTargets(t).length === 0, "exit " + r.code + " " + r.o.slice(0,700)+" ... "+r.o.slice(-500));
  check("4b: a search near me is no target, it is listed apart with the reason", !names.includes("real estate near me") && un.some((u) => u.primaryQuery === "real estate near me" && /names no town/.test(u.why || "")), JSON.stringify([names, un]).slice(0, 500));
  check("4c: a proposed search that reads as local stays a target for a buyer anywhere", cl.some((c) => c.primaryQuery === "real estate lead appointment booking service" && c.intent === "commercial" && c.location === null), JSON.stringify(cl.map((c) => [c.primaryQuery, c.intent, c.location])));
  const home = cl.find((c) => c.primaryQuery === "real estate appointment setting");
  check("4d: two searches that are one search make one page, both searches kept", !!home && home.queries.includes("appointment setting for real estate") && !names.includes("appointment setting for real estate"), JSON.stringify(cl.map((c) => [c.primaryQuery, c.queries])));

  // 6 the worth check inside the run: its "no" is in no group and no target; a search it gave no answer for is not signed on its number alone
  const FOREIGN = "quest real estate exam login", OPEN = "zorb tycoon game online", { context } = await imp("research-lib.mjs"), S = await imp("sign-by-rule.mjs");
  W(path.join(rdir, "bing.json"), { step: "bing", status: "ok", generatedAt: now, keywords: [{ query: FOREIGN, related: true, volume: vol(9000), broad: vol(9000) }, { query: OPEN, related: true, volume: vol(8000), broad: vol(8000) }, { query: "real estate cold calling services", related: true, volume: vol(120), broad: vol(130) }] });
  W(path.join(rdir, "phrase-worth.json"), { version: 1, phrases: [] });
  const said = async (a) => ({ kind: "ok", structured: { needs: JSON.parse(a.prompt.split("<<<BUSINESS-DATA\n")[1].split("\nBUSINESS-DATA>>>")[0]).needs.filter((n) => !/tycoon/.test(n)).map((need) => ({ need, sells: /exam/.test(need) ? "no" : "yes", near: "now", reason: "test" })) } });
  const held = { GSC_TOKEN_FILE: process.env.GSC_TOKEN_FILE, GOOGLE_SERVICE_ACCOUNT_JSON: process.env.GOOGLE_SERVICE_ACCOUNT_JSON };
  Object.assign(process.env, { GSC_TOKEN_FILE: path.join(tmp, "none.json"), GOOGLE_SERVICE_ACCOUNT_JSON: "" });
  const r6 = await R.run(context("https://" + HOST + "/", { cwd: tmp }), { yes: true, rivalsLater: true, ask: said }).catch((e) => ({ error: String(e.message || e) }));
  for (const [k, v] of Object.entries(held)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  const read = (f) => (fs.existsSync(f) ? J(f) : {}), t6 = read(path.join(pewp, "targets.json")), g6 = (read(path.join(rdir, "clusters.json")).clusters || []).flatMap((c) => c.queries.map((x) => x.query)), n6 = read(path.join(rdir, "not-sold.json")).searches || [], names6 = (t6.clusters || []).map((c) => c.primaryQuery);
  check("6: what the worth check says no to is in no group and no target, and is listed with its reason; what it says yes to stays", names6.includes("real estate cold calling services") && !names6.includes(FOREIGN) && !g6.includes(FOREIGN) && n6.some((x) => x.query === FOREIGN && x.sells === "no"), JSON.stringify([r6.error, names6, g6, n6]).slice(0, 900));
  const j6 = S.judgeTargets(pewp, t6, read(path.join(rdir, "phrase-worth.json")));
  check("6b: a search with no answer from the worth check is not signed on its number alone", names6.includes(OPEN) && !j6.signed.some((c) => c.primaryQuery === OPEN) && j6.notSigned.some((x) => x.name === OPEN && /did not judge it/.test(x.why)) && j6.signed.some((c) => c.primaryQuery === "real estate cold calling services"), JSON.stringify([names6, j6.notSigned, j6.signed.map((c) => c.primaryQuery)]));

  // 5 the trade words
  const ask = (b) => LS.prepOf({ ...b, fromRead: true, audiences: ["home buyers", "producing real estate teams"] }).audiences.map((a) => a.ask ?? null).at(-1);
  check("5: teams that buy a service are not asked to join a brokerage; a brokerage's own teams still are", ask(biz) === null && ask({ ...biz, kind: "real estate brokerage", industry: "real-estate" }) !== null, JSON.stringify([ask(biz), ask({ ...biz, kind: "real estate brokerage", industry: "real-estate" })]));
  rmTmp(tmp);
  return results;
}

const F = "research.mjs";
const MUTANTS = [
  { name: "the proposed searches are not judged", patches: [{ file: "phrase-worth.mjs", from: "(d.phrases || []).map((p) => p.phrase)", to: "[]" }], expect: [/^1:/] },
  { name: "Bing is asked for searches related to the own name", patches: [{ file: "research-bing.mjs", from: "if (related && !namesUs(q)) {", to: "if (related) {" }], expect: [/^2:/] },
  { name: "one general word in common is enough", patches: [{ file: "research-bing.mjs", from: "if (shared.length === 1 && ALONE.has(shared[0])) return", to: "if (false) return" }], expect: [/^2b:/] },
  { name: "a no stays in the groups and the targets", patches: [{ file: F, from: ", notSold: refuser(worthOf(ctx.pewp)) })", to: " })" }, { file: F, from: "late = clusters.filter((c) => no(c.primaryQuery))", to: "late = []" }], expect: [/^6:/] },
  { name: "no answer counts as a maybe with a number", patches: [{ file: "sign-by-rule.mjs", from: "!r || unread ?", to: "!r ?" }], expect: [/^6b:/] },
  { name: "the proposed searches stay out of the results list", patches: [{ file: F, from: "own = sheet && Array.isArray(b.notAsked) ?", to: "own = false ?" }], expect: [/^3:/] },
  { name: "near me counts as a target without a town", patches: [{ file: F, from: "const nowhere = (c) => c.intent === \"local\" && !c.location;", to: "const nowhere = () => false;" }], expect: [/^4:/, /^4b:/] },
  { name: "a local seed without a town stays local", patches: [{ file: F, from: "read === \"local\" && !location && cl.fromSeed ? \"commercial\" : read;", to: "read;" }], expect: [/^4:/, /^4c:/] },
  { name: "two proposed searches that are one stay two pages", patches: [{ file: F, from: "const home = isProposed(c) ?", to: "const home = false ?" }], expect: [/^4:/, /^4d:/] },
  { name: "a general trade with real estate words is a home trade", patches: [{ file: "lib-phrase-sheet.mjs", from: " || b?.industry === GENERAL) return [];", to: ") return [];" }], expect: [/^5:/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "RESEARCH OWN PAGE", scenarios, MUTANTS, scriptsDir, argv: A }));
