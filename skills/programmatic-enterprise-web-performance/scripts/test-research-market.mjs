// Usage: node test-research-market.mjs [--scripts <dir>] [--json]
// AMRIT-LIST (owner M362 2026-11-30: "instead of refused, i want it never started why would we search something not related"; D3: Amrit on the new engine).
// FIXTURES ONLY, no network (a netguard refuses every request that is not to 127.0.0.1; Bing is a local stub that logs each call): a business with 2 cities x 2
// services. The research asks only about the client's services in ALL its cities (with the state), keeps every seed as its own cluster and target (with or
// without a demand number), never asks Bing for related keywords or for a city, takes nothing from an unlocalized capture, never lets another state's town
// ("fremont ohio") or a no-place search become a target, never merges two services or two cities, and stops (exit 3) when an owner-input file is newer than business.json.
// Exit 0 = all pass. --json prints {passed, failed:[names]} as the last line (for the mutant runner).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-market-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, process.env.PEWP_TEST_VERBOSE ? 30000 : 700) });
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof s === "string" ? s : JSON.stringify(s, null, 1)); };
const J = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);

// NETWORK GUARD (as test-research.mjs): a child process refuses any request that is not to 127.0.0.1 / localhost
const guardFile = path.join(tmp, "netguard.mjs");
w(guardFile, 'const real = globalThis.fetch;\nglobalThis.fetch = (input, init) => {\n  const url = typeof input === "string" ? input : input?.url ?? String(input);\n  let host = ""; try { host = new URL(url).hostname; } catch {}\n  if (!/^(127\\.0\\.0\\.1|localhost|\\[::1\\])$/.test(host)) return Promise.reject(new Error("NETWORK GUARD: refused non-local request " + url));\n  return real(input, init);\n};\n');
const BASE_ENV = { ...process.env, NODE_OPTIONS: "--import " + pathToFileURL(guardFile).href, PEWP_TEST_GAP_MS: "0" };
delete BASE_ENV.BING_WEBMASTER_KEY;
const node = (script, a, env = {}) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(dir, script), ...a], { env: { ...BASE_ENV, ...env } });
  let stdout = "", stderr = ""; p.stdout.on("data", (c) => (stdout += c)); p.stderr.on("data", (c) => (stderr += c));
  const t = setTimeout(() => p.kill(), 120000);
  p.on("close", (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
});
// Bing stub: logs every call; a volume only for the bare services
const bingLog = [];
const bing = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1"); bingLog.push({ method: u.pathname.split("/").pop(), q: u.searchParams.get("q") });
  const q = u.searchParams.get("q"), vol = { "homes for sale": 5000, "home value": 2000 }[q];
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ d: u.pathname.endsWith("GetKeyword") && vol ? [{ Query: q, Impressions: vol, BroadImpressions: vol, Date: "/Date(1790000000000)/" }] : [] }));
});
await new Promise((r) => bing.listen(0, "127.0.0.1", r));
const BING_ENV = { BING_WEBMASTER_KEY: "fixture-key", BING_API_BASE: "http://127.0.0.1:" + bing.address().port };

const market = { country: "US", language: "en" };
const SERVICES = ["homes for sale", "home value"];
const business = (host) => ({ name: "Market Realty", domain: host, kind: "real-estate-agent", industry: null, offer: "Residential real estate in Fremont and Union City", audience: "Home buyers and sellers", goals: ["leads"], brand: { constraints: [] }, existing: { site: null, socials: [] }, launchState: "planned", market, vocabulary: SERVICES, competitors: [], locations: [{ name: "Fremont, CA", address: "1 Main St, Fremont, CA 94538", serviceArea: ["Fremont, CA", "Union City, CA"] }] });
const mkHost = (host, { captures = [], auto = [], later = null } = {}) => {
  const pewp = path.join(tmp, "site-checks", host, ".pewp");
  w(path.join(pewp, "business.json"), business(host));
  captures.forEach((c, i) => w(path.join(pewp, "captures", "serp", "c" + i + ".google.json"), { engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", device: "mobile", language: "en", ...c }));
  auto.forEach((c, i) => w(path.join(pewp, "captures", "autocomplete", "a" + i + ".google.json"), { engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", language: "en", ...c }));
  return pewp;
};
const org = (host, n = 6) => Array.from({ length: n }, (_, i) => ({ position: i + 1, url: "https://" + host + "/p" + i, title: "Result " + i }));
const RUN = ["--cwd", tmp, "--yes", "--service", "homes for sale", "--service", "home value"];

// ---- the rich run: 2 services x 2 cities, Bing, captures (one unlocalized, one without the state), suggestions from other states, Egypt, Italy ----
const rich = mkHost("rich.test", {
  captures: [
    { query: "homes for sale in union city", location: { requested: "Union City, CA", footer: "Union City, California" }, organic: org("a.test") }, // no state, localized: serves the with-state seed
    { query: "homes for sale in fremont ca", location: { requested: "Fremont, CA", footer: "Cairo, Egypt" }, features: ["local_pack"], paa: ["is fremont safe from cairo"], organic: org("b.test") }, // unlocalized: gives nothing
    { query: "fremont ca mortgage broker", location: { requested: "Fremont, CA", footer: "Fremont, California" }, organic: org("c.test") }, // in market, no number: left out
  ],
  auto: [
    { seed: "homes for sale in fremont ca", location: { requested: "Fremont, CA", footer: "Cairo, Egypt" }, suggestions: ["homes for sale cairo", "real estate agents in giza", "fremont ca homes for sale under 900k"] }, // unlocalized
    { seed: "homes for sale in fremont ca", location: { requested: "Fremont, CA", footer: "Fremont, California" }, suggestions: ["homes for sale in fremont ohio", "union city nj homes for sale", "homes for sale in italy", "fremont nebraska real estate", "homes for sale", "fremont ca homes for sale with pool"] }, // localized
  ],
});
const r1 = await node("research.mjs", ["https://rich.test/", ...RUN], BING_ENV);
const seeds = J(path.join(rich, "research", "seeds.json")), cl = J(path.join(rich, "research", "clusters.json")), tg = J(path.join(rich, "targets.json")), unm = J(path.join(rich, "research", "unmeasured.json"));
const SQ = seeds?.queries?.map((s) => s.query) || [];
const WANT = [...SERVICES, ...SERVICES.flatMap((s) => ["fremont ca", "union city ca"].flatMap((c) => [s + " in " + c, "best " + s + " in " + c]))];
check("run: research.mjs finishes on the fixture (exit 0, targets.json written)", r1.status === 0 && !!tg, r1.stdout.slice(-500) + r1.stderr.slice(-300));
const brandSeed = seeds?.queries?.find((s) => s.query === "market realty");
check("seeds: the services x ALL cities with the state x 2 patterns + the bare services (2 x 2 x 2 + 2 = 10), each names its service, + the brand seed (the business name \"market realty\", no service, no place) = exactly 11", SQ.length === 11 && WANT.every((q) => SQ.includes(q)) && seeds.queries.filter((s) => s !== brandSeed).length === 10 && seeds.queries.filter((s) => s !== brandSeed).every((s) => SERVICES.includes(s.service)) && !!brandSeed && brandSeed.service === undefined && brandSeed.location === null && /^brand:/.test(brandSeed.source), JSON.stringify(seeds?.queries));
const clusters = tg?.clusters || [], hold = (q) => clusters.find((c) => c.queries.includes(q));
check("clusters: every seed is in a cluster of targets.json", SQ.length > 0 && SQ.every((q) => hold(q)), "no cluster for: " + SQ.filter((q) => !hold(q)).join(" | "));
const svcOf = (q) => seeds.queries.find((s) => s.query === q)?.service, locOf = (q) => seeds.queries.find((s) => s.query === q)?.location || null;
check("clusters: no cluster holds two services or two cities", clusters.every((c) => new Set(c.queries.map(svcOf).filter(Boolean)).size <= 1 && new Set(c.queries.filter((q) => svcOf(q)).map(locOf)).size <= 1) && hold("homes for sale in fremont ca") !== hold("homes for sale in union city ca") && hold("homes for sale in union city ca") !== hold("home value in union city ca"), JSON.stringify(clusters.map((c) => c.queries)));
check("clusters: a service x city has one cluster: 'best X in city' is with 'X in city'; each bare service is its own cluster with no city", hold("best homes for sale in fremont ca") === hold("homes for sale in fremont ca") && hold("home value in union city ca") === hold("best home value in union city ca") && hold("homes for sale").location === null && hold("home value").location === null && hold("homes for sale") !== hold("home value"), JSON.stringify([hold("homes for sale")?.location, hold("home value")?.location]));
const OUT = /\b(ohio|nj|nebraska|italy|cairo|giza|egypt)\b/;
check("market: 0 targets name a place outside the area, and no cluster of an area city holds another state's town", clusters.length > 0 && clusters.every((c) => c.queries.every((q) => !OUT.test(q)) && !OUT.test(c.primaryQuery)), JSON.stringify(clusters.filter((c) => c.queries.some((q) => OUT.test(q))).map((c) => c.queries)));
check("market: a search with no place that is not a seed never becomes a target ('homes for sale' from a suggestion is only the bare seed)", clusters.every((c) => c.seed === true || /fremont|union city/i.test(c.primaryQuery)) && !clusters.some((c) => c.seed !== true && !/fremont|union city/i.test(c.primaryQuery)), JSON.stringify(clusters.filter((c) => c.seed !== true).map((c) => c.primaryQuery)));
check("captures: nothing from an unlocalized capture or suggestion list becomes a target, a question or a feature", !clusters.some((c) => c.queries.some((q) => /cairo|giza|under 900k/.test(q))) && clusters.every((c) => !(c.questions || []).some((q) => /cairo/.test(q)) && !(c.serpFeatures?.value || []).includes("local_pack")), JSON.stringify(clusters.map((c) => [c.primaryQuery, c.questions, c.serpFeatures?.value])).slice(0, 500));
const fre = hold("homes for sale in union city ca");
check("captures: a capture of the no-state search serves the with-state seed of the same city", !!fre && /c0\.google/.test(fre.serpFeatures?.cacheFile || "") && !/NOT CAPTURED/.test(fre.serpFeatures?.source || ""), JSON.stringify(fre?.serpFeatures));
check("bing: no GetRelatedKeywords call and no Bing call for a city seed; the bare services are asked", bingLog.length > 0 && bingLog.every((c) => c.method !== "GetRelatedKeywords") && bingLog.filter((c) => c.method === "GetKeyword").every((c) => SERVICES.includes(c.q)) && SERVICES.every((s) => bingLog.some((c) => c.method === "GetKeyword" && c.q === s)), JSON.stringify(bingLog));
check("targets: a non-seed search with no number stays out of targets.json and is listed as unmeasured", !clusters.some((c) => /mortgage broker/.test(c.primaryQuery)) && JSON.stringify(unm?.searches || []).includes("mortgage broker"), JSON.stringify(unm).slice(0, 300));
const V = await imp("targets-validate.mjs"), rsm = await imp("research.mjs"), lib = await imp("research-lib.mjs");
check("targets: the bare services carry the Bing number; targets.json passes targets-validate and the cannibalisation check (homes for sale in union city ca / home value in union city ca are two clusters)", tg && V.validate(tg).ok && rsm.checkTargets(tg).length === 0 && hold("homes for sale").volume.value === 5000, JSON.stringify([tg && V.validate(tg).errors?.slice(0, 3), tg && rsm.checkTargets(tg)]));
const places = [{ city: "Fremont", state: "CA", label: "Fremont, CA" }, { city: "Union City", state: "CA", label: "Union City, CA" }];
check("places: placeInQuery reads the state after the city ('fremont ohio' and 'union city nj' are not his cities, 'fremont ca' and a bare 'fremont' are)", lib.placeInQuery("homes for sale in fremont ohio", places) === null && lib.placeInQuery("union city nj homes", places) === null && lib.placeInQuery("homes in fremont ca", places)?.label === "Fremont, CA" && lib.placeInQuery("homes in fremont", places)?.label === "Fremont, CA" && lib.placeInQuery("homes in union city california", places)?.label === "Union City, CA", "");

const CL = await imp("research-cluster.mjs");
check("clusters: a service x city and the same words for another service are not one search (collides compares the service part of two searches of one place: 'homes for sale' / 'home value' in Union City)", CL.collides("homes for sale in union city ca", "home value in union city ca", "Union City, CA") === false && CL.collides("homes for sale in union city ca", "homes for sale in union city california", "Union City, CA") === true, "");
const r5 = await node("research.mjs", ["https://rich.test/", ...RUN, "--max-clusters", "0"], BING_ENV);
const t5 = J(path.join(rich, "targets.json"));
check("clusters: the cap counts the NON-seed clusters only (--max-clusters 0 cuts every non-seed cluster, no seed cluster: exactly 7 = the 6 + the brand cluster)", r5.status === 0 && !!t5 && t5.clusters.length === 7 && t5.clusters.every((c) => c.seed === true) && SQ.every((q) => t5.clusters.some((c) => c.queries.includes(q))), r5.stdout.slice(-300) + JSON.stringify(t5?.clusters?.map((c) => c.primaryQuery)));

// ---- the bare run: no Bing key, no capture: every seed is still a target, with no number ----
const bare = mkHost("bare.test");
const r2 = await node("research.mjs", ["https://bare.test/", ...RUN]);
const tb = J(path.join(bare, "targets.json")), cb = tb?.clusters || [];
check("targets: with no Bing answer and no capture, targets.json holds the 2 x 2 city clusters + the 2 bare services + the brand cluster (exactly 7), each seed cluster with volume null, a NOT MEASURED source and the seed mark", r2.status === 0 && cb.length === 7 && cb.some((c) => c.primaryQuery === "market realty") && cb.every((c) => c.seed === true && c.volume.value === null && /^NOT MEASURED/.test(c.volume.source)), r2.stdout.slice(-400) + r2.stderr.slice(-200) + JSON.stringify(cb.map((c) => [c.primaryQuery, c.volume?.value, c.seed])));
check("targets: that targets.json passes targets-validate and the cannibalisation check", !!tb && V.validate(tb).ok && rsm.checkTargets(tb).length === 0, JSON.stringify([tb && V.validate(tb).errors?.slice(0, 3), tb && rsm.checkTargets(tb)]));
if (tb) { const nn = JSON.parse(JSON.stringify(tb)); nn.clusters[0].seed = false; check("targets: a null volume is accepted for a seed only (the same cluster without the seed mark fails)", !V.validate(nn).ok && rsm.checkTargets(nn).some((e) => /no number/.test(e)), JSON.stringify(V.validate(nn).errors?.slice(0, 2))); } else check("targets: a null volume is accepted for a seed only", false, "no targets.json");

// ---- stale: an owner-input file newer than business.json stops the run before anything is fetched ----
const stale = mkHost("stale.test");
w(path.join(stale, "owner-input", "entity-sheet.md"), "nine cities");
const t0 = Date.now() / 1000; fs.utimesSync(path.join(stale, "business.json"), t0 - 100, t0 - 100); fs.utimesSync(path.join(stale, "owner-input", "entity-sheet.md"), t0, t0);
const before = bingLog.length;
const r3 = await node("research.mjs", ["https://stale.test/", ...RUN], BING_ENV);
check("stale: an owner-input file newer than business.json = exit 3, 'redo intake: <file> is newer than business.json', nothing fetched", r3.status === 3 && /redo intake: .*entity-sheet\.md is newer than business\.json/.test(r3.stdout + r3.stderr) && bingLog.length === before && !fs.existsSync(path.join(stale, "research", "seeds.json")), r3.status + " " + (r3.stdout + r3.stderr).slice(-300));
fs.utimesSync(path.join(stale, "owner-input", "entity-sheet.md"), t0 - 200, t0 - 200);
const r4 = await node("research.mjs", ["https://stale.test/", ...RUN]);
check("stale: with the input older than business.json the run goes on", r4.status === 0 && !/redo intake/.test(r4.stdout + r4.stderr), r4.status + " " + (r4.stdout + r4.stderr).slice(-300));

bing.close(); fs.rmSync(tmp, { recursive: true, force: true });
for (const x of results) console.log((x.ok ? "PASS " : "FAIL ") + x.name + (x.ok ? "" : "\n     " + x.detail));
const failed = results.filter((x) => !x.ok).map((x) => x.name);
console.log(failed.length ? failed.length + " of " + results.length + " FAILED" : "ALL " + results.length + " PASSED");
if (args.includes("--json")) console.log(JSON.stringify({ passed: results.length - failed.length, failed }));
process.stdout.write("", () => process.exit(failed.length ? 1 : 0)); // drain first: on a Linux pipe a bare exit cuts the queued lines (the --json line)
