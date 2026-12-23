// Usage: node test-national-mode.mjs [--no-mutants] [--mutant <name part>]
// NATIONAL-MODE: the collector invents no client fact. A national business (research-lib isLocalBusiness false) is searched as "United States" and its captures say
// requested "United States", scope "national", never localized; a local business on a first run (no grid file) uses its own cities; a missing fact is exit 3 BLOCKED;
// a new collector browser profile is seeded. Offline: fixture folders only, no network, no browser, no collector dependency.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkTmp, rmTmp, checker, J, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, "..");
const INVENTED = /union\s*city|real.?estate|amritre|37\.62/i;

const NATIONAL = { name: "Northwind Software", domain: "northwind.example", industry: "B2B software", market: { country: "US", language: "en" }, vocabulary: ["website platform", "lead dashboard"], locations: [{ name: "United States", address: null, serviceArea: ["nationwide", "Remote"] }], rankTracking: { locations: ["United States"], devices: ["mobile"] }, existing: {} };
const NAT_ITEMS = [{ query: "website platform", engine: "google", location: "United States", language: "en", device: "mobile" }, { query: "lead dashboard software", engine: "google", location: null }, { query: "website platform", engine: "bing", location: null }];
const LOCAL = { name: "Valley Test Homes", domain: "valley.example", industry: "home services", market: { country: "US", language: "en" }, vocabulary: ["sell my house", "cash home buyer"], locations: [{ name: "Tracy, CA", serviceArea: ["Manteca, CA", "Lathrop, CA"] }], rankTracking: { locations: ["Tracy, CA"], devices: ["mobile"] }, existing: {} };
const LOC_ITEMS = [{ query: "sell my house tracy", engine: "google", location: "Tracy, CA" }, { query: "cash home buyer manteca", engine: "google", location: "Manteca, CA" }, { query: "sell house as is", engine: "google", location: "Lathrop, CA" }, { query: "cash offer for house", engine: "google", location: null }];

// PHRASES-FROM-PREP PB2D: the collector reads its Google queries from the phrase sheet, so a fixture writes a sheet with the plan's google items as lines and says "sheet ok"
const SHEET = await import(pathToFileURL(path.join(SKILL, "scripts", "lib-phrase-sheet.mjs")).href);
function sheetOf(pewp, items) {
  const lines = (items || []).filter((it) => (it.engine || "google") === "google").map((it, i) => ({ engine: "google", kind: "query", template: "t" + i, audience: "buy", place: it.location || "", phrase: it.query, vars: { name: { value: "x", source: "answers.name" } } }));
  const tpl = SHEET.loadTemplates();
  SHEET.writeSheet(pewp, { lines, missing: [], dropped: [], counts: { google: lines.length }, caps: tpl.caps, probe: {} });
  SHEET.markOk(pewp, tpl);
}
function fixture(tmp, name, biz, items, grid = null) {
  const root = path.join(tmp, name), pewp = path.join(root, ".pewp");
  if (biz) W(path.join(pewp, "business.json"), biz);
  if (items) { W(path.join(pewp, "research", "capture-requests.json"), { items }); if (biz) sheetOf(pewp, items); }
  if (grid) W(path.join(pewp, "captures", "local", "grid", "requests.json"), { requests: grid });
  return { root, pewp };
}

async function scenarios(tree) {
  const results = [], check = checker(results), tmp = mkTmp("national");
  const S = path.join(tree, "scripts"), C = path.join(tree, "collector", "src");
  // Maps is not in the beta (its own lines are MB1-MB10 in test-position.mjs): this test exercises the maps machinery, so it reads a copy of the parts list with the beta keys of part maps taken off
  // (the same pattern as K in test-step-contracts.mjs); the scripts it spawns inherit PEWP_ENGINE_PARTS.
  const mapsOnParts = path.join(tmp, "engine-parts-maps-on.json");
  fs.writeFileSync(mapsOnParts, JSON.stringify(JSON.parse(fs.readFileSync(path.join(SKILL, "schemas", "engine-parts.json"), "utf8")).map((p) => { if (p.id !== "maps") return p; const { beta, betaWhy, ...rest } = p; return rest; })));
  process.env.PEWP_ENGINE_PARTS = mapsOnParts;
  const load = async (f) => { try { return await import(pathToFileURL(f).href); } catch (e) { return { missing: e.message.split("\n")[0] }; } };
  const run = (script, args) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 60000, env: { ...process.env, DATA_POOL: path.join(tmp, "pool") } }); return { code: r.status, out: (r.stdout || "") + (r.stderr || "") }; };
  const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.stack || e.message); } };
  try {
    const lib = await load(path.join(S, "research-lib.mjs"));
    await step("rule: a place written United States / nationwide / remote is no city", () => {
      const names = ["United States", "nationwide", "Remote", "USA", "U.S.", "Remote, US", "United States, CA", "Nationwide (remote)"];
      const wrong = names.filter((n) => lib.isLocalBusiness({ locations: [{ name: n }] }) || lib.isLocalBusiness({ rankTracking: { locations: [n] } }));
      check("rule: a place written United States / nationwide / remote is no city", !wrong.length && !lib.isLocalBusiness(NATIONAL), wrong.join(" | "));
      check("rule: a real city stays a city (National City, CA; Tracy)", lib.isLocalBusiness({ locations: [{ name: "National City, CA" }] }) && lib.isLocalBusiness(LOCAL), "");
      const all = lib.allPlaces({ business: NATIONAL }, (s) => (s === "existing" ? { keywords: [{ location: "Nationwide" }] } : null));
      check("rule: the keyword map's Nationwide adds no place", all.length === 0, JSON.stringify(all));
    });

    const plan = await load(path.join(C, "client-plan.mjs")), prof = await load(path.join(C, "profile.mjs")), uule = await load(path.join(C, "uule.mjs"));
    const cap = await load(path.join(C, "collect-to-captures.mjs")), serpImp = await load(path.join(S, "research-serp-import.mjs"));
    const code = (c) => Buffer.from(uule.uuleFor(c).slice("w+CAIQICI".length + 1), "base64").toString();
    const files = (pewp, dir) => fs.readdirSync(path.join(pewp, "captures", dir)).map((f) => J(path.join(pewp, "captures", dir, f)));
    const snapOf = (p, footer, egress = "US 192.0.2.1") => ({ at: new Date().toISOString(), egress, profile: p, seeds: p.seeds, data: {
      autocomplete: p._seedsOverride.map((s) => ({ seed: s.query, suggestions: [s.query + " pricing"] })),
      browser: [...p._seedsOverride.map((s) => ({ type: "serp", query: s.query, city: s.city, canonical: s.canonical, device: "mobile", serp: { footer, organic: [{ position: 1, url: "https://a.example/", title: "a" }] } })), { type: "index", domain: p.domain, serp: { resultStats: "3 results", organic: [] } }],
      trends: [{ service: p.services[0], regions: [], client: {} }], social: [{ platform: "youtube", handle: "x", profileUrl: "https://youtube.com/@x", followers: 1 }], reputation: [{ subject: "client", site: "bbb", listed: false }], ads: [{ advertiser: "client", library: "meta-ad-library", running: false }],
    } });

    await step("national: the profile", () => {
      const f = fixture(tmp, "nat", NATIONAL, NAT_ITEMS), p = plan.buildProfile(f.pewp);
      const jobs = plan.planJobs({ ...p, directories: [{ name: "yelp", url: "https://x.example/{city}", selector: "a" }] }, p._seedsOverride);
      const all = JSON.stringify([p, jobs]);
      check("national: no invented fact anywhere in the profile, seeds or planned jobs", !INVENTED.test(all), all.match(INVENTED)?.[0]);
      check("national: services are the business vocabulary, no city, no service area", p.national === true && p.services.join("|") === "website platform|lead dashboard" && p.serviceAreas.length === 0, JSON.stringify([p.national, p.services, p.serviceAreas]));
      check("national: every google search carries the location United States (uule canonical \"United States\")", p._seedsOverride.length === 2 && p._seedsOverride.every((s) => s.canonical === "United States" && s.requested === "United States" && !s.city && !s.state && code(s.canonical) === "United States"), JSON.stringify(p._seedsOverride));
      check("national: the query text is the plan's own, no state added", p._seedsOverride.map((s) => s.query).join("|") === "website platform|lead dashboard software", JSON.stringify(p.seeds));
      check("national: no local pack, maps, directory or city entity job", jobs.maps === false && jobs.entities.length === 0 && jobs.directory.length === 0 && jobs.search.every((j) => j.type === "serp" || j.type === "bing-serp") && jobs.search.length === 4, JSON.stringify(jobs));
      check("national: the profile is valid for the collector", prof.validateProfile(p) === true, "");

      cap.snapshotToCaptures(snapOf(p, "United States"), f.pewp);
      const every = ["serp", "autocomplete", "index", "trends", "social", "reputation", "ads"].flatMap((d) => files(f.pewp, d).map((c) => [d, c.location]));
      const bad = every.filter(([, l]) => !(l && l.requested === "United States" && l.scope === "national"));
      check("national: EVERY capture file says location.requested \"United States\" and location.scope \"national\"", every.length >= 9 && !bad.length, JSON.stringify(bad));
      const serps = files(f.pewp, "serp");
      check("national: a written serp capture passes validateCapture and does not claim a localized result", serps.length === 2 && serps.every((c) => serpImp.validateCapture(c, { defaultLanguage: "en" }).ok && c.location.honored !== true), JSON.stringify(serps.map((c) => [serpImp.validateCapture(c), c.location])));
      let r = run(path.join(S, "research-serp-import.mjs"), [f.root]);
      const doc = J(path.join(f.pewp, "research", "serp.json"));
      check("national: research/serp.json rows keep scope, are not localized, are not set aside, label NATIONAL with the footer", r.code === 0 && doc.captures.length === 2 && !doc.setAsideNotLocalized && doc.captures.every((c) => c.location.scope === "national" && c.location.localized === false && c.locationLabel === "NATIONAL (United States requested): United States"), r.out + JSON.stringify(doc.captures?.map((c) => [c.location, c.locationLabel])));
      r = run(path.join(S, "research-autocomplete.mjs"), [f.root]);
      const ac = J(path.join(f.pewp, "research", "autocomplete.json"));
      check("national: research/autocomplete.json rows carry scope national and the label \"... no footer recorded\"", r.code === 0 && ac.rows.length === 2 && !ac.setAsideNotLocalized && ac.rows.every((x) => x.scope === "national" && x.localized === false && x.locationLabel === "NATIONAL (United States requested): no footer recorded"), r.out + JSON.stringify(ac.rows));
    });

    await step("national: the omnikom.io shape", () => {
      const words = ["website platform", "lead dashboard", "client portal", "search visibility", "real time leads", "site builder"];
      const shape = { name: "Northwind Platform", domain: "northwind.example", kind: "managed-staffing", market: { country: "US", language: "en" }, locations: [{ name: "United States", address: null, serviceArea: [] }], rankTracking: { source: "browser-capture", locations: ["United States"], devices: ["mobile"] }, vocabulary: words };
      const f = fixture(tmp, "shape", shape, words.map((q) => ({ query: q, engine: "google", location: "United States" })));
      check("shape: United States as the only location and tracked place is a national business", lib.isLocalBusiness(shape) === false && lib.knownPlaces(shape).length === 0, JSON.stringify(lib.knownPlaces(shape)));
      const p = plan.buildProfile(f.pewp), jobs = plan.planJobs(p, p._seedsOverride);
      check("shape: six vocabulary words are the services, no service area, no invented fact", p.national === true && p.services.join("|") === words.join("|") && p.serviceAreas.length === 0 && !/union\s*city|amritre|real estate agent|37\.62/i.test(JSON.stringify([p, jobs])), JSON.stringify([p.national, p.services, p.serviceAreas]));
      check("shape: six google searches at United States, mobile, and no city job", p._seedsOverride.length === 6 && p._seedsOverride.every((s) => s.canonical === "United States" && s.requested === "United States" && !s.city && s.device === "mobile") && jobs.search.length === 12 && !jobs.maps && !jobs.entities.length && !jobs.directory.length && prof.validateProfile(p) === true, JSON.stringify(p._seedsOverride));
      cap.snapshotToCaptures(snapOf(p, ""), f.pewp);
      const locs = ["serp", "autocomplete"].flatMap((d) => files(f.pewp, d).map((c) => c.location));
      check("shape: its capture files say requested United States, scope national", locs.length === 12 && locs.every((l) => l.requested === "United States" && l.scope === "national"), JSON.stringify(locs));
    });

    await step("national: a read that did not come from a US exit is not marked national", () => {
      for (const [name, footer, egress] of [["abroad-footer", "Cairo Governorate, Egypt - From your IP address", "US 192.0.2.1"], ["abroad-exit", "", "EG 192.0.2.2"]]) {
        const f = fixture(tmp, name, NATIONAL, NAT_ITEMS), p = plan.buildProfile(f.pewp);
        cap.snapshotToCaptures(snapOf(p, footer, egress), f.pewp);
        const serps = files(f.pewp, "serp");
        check(`national: a read that did not come from a US exit is not marked national (${name})`, serps.every((c) => c.location.requested === "United States" && !("scope" in c.location)), JSON.stringify(serps.map((c) => c.location)));
      }
      const f = fixture(tmp, "abroad-import", NATIONAL, NAT_ITEMS);
      const one = (footer) => ({ query: "q " + footer.length, engine: "google", capturedAt: new Date().toISOString(), browser: "b", device: "mobile", language: "en", location: { requested: "United States", scope: "national", footer }, organic: [] });
      W(path.join(f.pewp, "captures", "serp", "a.google.json"), one("Cairo Governorate, Egypt - From your IP address"));
      W(path.join(f.pewp, "captures", "serp", "b.google.json"), one("Chicago, IL - From your IP address"));
      const r = run(path.join(S, "research-serp-import.mjs"), [f.root]), rows = J(path.join(f.pewp, "research", "serp.json")).captures;
      const by = (x) => rows.find((c) => c.location.footer.startsWith(x));
      check("national: the importer drops scope national from a footer outside the US and keeps it for a US one", r.code === 0 && !("scope" in by("Cairo").location) && by("Cairo").locationLabel.startsWith("NOT LOCALIZED") && by("Chicago").location.scope === "national" && by("Chicago").locationLabel === "NATIONAL (United States requested): Chicago, IL - From your IP address", r.out + JSON.stringify(rows.map((c) => [c.location, c.locationLabel])));
    });

    await step("local first run: its own cities", () => {
      const f = fixture(tmp, "loc", LOCAL, LOC_ITEMS), p = plan.buildProfile(f.pewp), jobs = plan.planJobs(p, p._seedsOverride);
      check("local first run: no grid file exists and no invented fact appears in the profile or jobs", !fs.existsSync(path.join(f.pewp, "captures", "local", "grid", "requests.json")) && !INVENTED.test(JSON.stringify([p, jobs])), JSON.stringify([p, jobs]).match(INVENTED)?.[0]);
      check("local first run: the service areas are its own cities (Tracy, Manteca, Lathrop, CA), with no made-up coordinates", p.national === false && p.serviceAreas.map((c) => c.city + ", " + c.state).sort().join("|") === "Lathrop, CA|Manteca, CA|Tracy, CA" && p.serviceAreas.every((c) => !("lat" in c) && !("lng" in c)) && prof.validateProfile(p) === true, JSON.stringify(p.serviceAreas));
      const want = { "sell my house tracy": "Tracy", "cash home buyer manteca": "Manteca", "sell house as is": "Lathrop", "cash offer for house": "Tracy" };
      check("local first run: every Google location code is the search's own city (a search with none: the business's first place)", p._seedsOverride.length === 4 && p._seedsOverride.every((s) => code(s.canonical) === want[s.query] + ",California,United States" && s.requested === want[s.query] + ", CA"), JSON.stringify(p._seedsOverride.map((s) => [s.query, s.canonical])));
      check("local first run: its city jobs stay (entities and maps)", jobs.maps === true && jobs.entities.length === 3, JSON.stringify(jobs.entities));
      cap.snapshotToCaptures(snapOf(p, ""), f.pewp);
      const got = ["serp", "autocomplete"].flatMap((d) => files(f.pewp, d).map((c) => [c.query || c.seed, c.location]));
      check("local first run: capture files ask for the search's own city and never carry scope", got.length === 8 && got.every(([q, l]) => l.requested === want[q] + ", CA" && !("scope" in l)) && ["index", "trends", "social", "reputation", "ads"].every((d) => files(f.pewp, d).every((c) => !c.location?.scope)), JSON.stringify(got));
      const g = fixture(tmp, "grid", LOCAL, LOC_ITEMS, [{ city: "Tracy, CA", point: { lat: 37.7, lng: -121.4 } }]), q = plan.buildProfile(g.pewp);
      check("local with a grid file: the city takes the grid's coordinates, the others none", q.serviceAreas.find((c) => c.city === "Tracy").lat === 37.7 && !("lat" in q.serviceAreas.find((c) => c.city === "Manteca")), JSON.stringify(q.serviceAreas));
    });

    await step("blocked: a missing fact", () => {
      const cases = [["no vocabulary", { ...NATIONAL, vocabulary: [] }, NAT_ITEMS, /business\.json vocabulary/], ["no name", { ...NATIONAL, name: "" }, NAT_ITEMS, /business\.json name/], ["no language", { ...NATIONAL, market: { country: "US" } }, NAT_ITEMS, /market\.language/],
        ["national outside the US", { ...NATIONAL, market: { country: "CA", language: "en" } }, NAT_ITEMS, /market\.country/], ["no phrase sheet (PB2D: the queries are the sheet's, not the research plan's)", NATIONAL, null, /phrase sheet/], ["a city with no state", { ...LOCAL, locations: [{ name: "Tracy" }], rankTracking: {} }, [{ query: "x", location: "Tracy" }], /state of "Tracy"/]];
      cases.forEach(([name, biz, items, re], i) => {
        const r = run(path.join(C, "collect-amrit.mjs"), [fixture(tmp, "blk" + i, biz, items).pewp]);
        check(`blocked: ${name} is exit 3 with a BLOCKED line naming the field`, r.code === 3 && /^BLOCKED: .*unblocks: /m.test(r.out) && re.test(r.out), r.code + " " + r.out.slice(-300));
      });
      const u = run(path.join(C, "collect-amrit.mjs"), []);
      check("blocked: bad usage stays exit 2", u.code === 2, u.code + " " + u.out);
      const src = fs.readFileSync(path.join(C, "collect-amrit.mjs"), "utf8") + fs.readFileSync(path.join(C, "client-plan.mjs"), "utf8");
      check("blocked: the collector entry holds no client literal", !INVENTED.test(src), src.match(INVENTED)?.[0]);
    });

    await step("national: the city steps are refused", () => {
      const f = fixture(tmp, "citysteps", NATIONAL, NAT_ITEMS);
      for (const flag of ["--maps-only", "--directories-only"]) {
        const r = run(path.join(S, "capture-collect.mjs"), [f.pewp, flag]);
        check(`national: capture-collect ${flag} is exit 3 BLOCKED for a national business`, r.code === 3 && /BLOCKED: national business/.test(r.out), r.code + " " + r.out.slice(-300));
      }
    });

    await step("state code: a city that shares a state's name is a city", () => {
      const rows = [["New York, NY", "New York", "New York,New York,United States"], ["Washington, DC", "Washington", "Washington,District of Columbia,United States"]];
      rows.forEach(([name, city, canonical], i) => {
        const biz = { ...LOCAL, locations: [{ name, serviceArea: [] }], rankTracking: { locations: [name] } };
        check(`state code: ${name} makes a business local (location and tracked place)`, lib.isLocalBusiness({ locations: [{ name }] }) && lib.isLocalBusiness({ rankTracking: { locations: [name] } }), JSON.stringify(lib.knownPlaces(biz)));
        const p = plan.buildProfile(fixture(tmp, "code" + i, biz, [{ query: "a", location: name }, { query: "b", location: null }]).pewp), jobs = plan.planJobs(p, p._seedsOverride);
        check(`state code: ${name} is searched as ${canonical} and keeps its city jobs`, p.national === false && p._seedsOverride.every((s) => s.canonical === canonical && code(s.canonical) === canonical && s.city === city) && p.serviceAreas.length === 1 && jobs.maps === true && jobs.entities.length === 1 && prof.validateProfile(p) === true, JSON.stringify([p._seedsOverride, p.serviceAreas]));
      });
      const bare = ["Florida", "New York", "Washington", "District of Columbia", "Florida, US"];
      const wrong = bare.filter((name) => lib.isLocalBusiness({ locations: [{ name, address: "1 Main St, Miami, FL 33101" }] }) || lib.isLocalBusiness({ rankTracking: { locations: [name] } }));
      check("state code: a bare state name stays a whole state", !wrong.length, wrong.join(" | "));
      check("state code: a Washington, DC footer is a US footer", lib.footerOutsideUS("Washington, DC - From your IP address") === false, "");
      const home = path.join(tmp, "stubhome");
      W(path.join(home, "src", "collect-directories.mjs"), "console.log('CITY=' + process.argv[4]);\n");
      const f = fixture(tmp, "codedir", { ...LOCAL, locations: [{ name: "New York and New Jersey", serviceArea: ["New York, NY"] }], rankTracking: {} }, null);
      process.env.OMNIFRAME_COLLECTOR_HOME = home;
      const r = run(path.join(S, "capture-collect.mjs"), [f.pewp, "--directories-only"]);
      delete process.env.OMNIFRAME_COLLECTOR_HOME;
      check("state code: capture-collect reads the directories of New York, NY", r.code === 0 && /CITY=New York, NY$/m.test(r.out), r.code + " " + r.out.slice(-300));
    });

    await step("whole state: searched as the state", () => {
      const biz = { ...LOCAL, locations: [{ name: "Florida" }], rankTracking: { locations: ["Florida"] } };
      const f = fixture(tmp, "state", biz, [{ query: "sell my house florida", location: "Florida" }, { query: "cash home buyer", location: null }]);
      const p = plan.buildProfile(f.pewp), jobs = plan.planJobs({ ...p, directories: [{ name: "yelp", url: "https://x.example/{city}", selector: "a" }] }, p._seedsOverride);
      check("whole state: every search asks Florida,United States, never United States", p.national === false && p._seedsOverride.length === 2 && p._seedsOverride.every((s) => s.canonical === "Florida,United States" && s.requested === "Florida" && code(s.canonical) === "Florida,United States"), JSON.stringify([p.national, p._seedsOverride]));
      check("whole state: no city job (maps, directories, city entity) and a valid profile", p.serviceAreas.length === 0 && jobs.maps === false && !jobs.entities.length && !jobs.directory.length && jobs.search.length === 4 && prof.validateProfile(p) === true, JSON.stringify([p.serviceAreas, jobs]));
      cap.snapshotToCaptures(snapOf(p, ""), f.pewp);
      const locs = ["serp", "autocomplete"].flatMap((d) => files(f.pewp, d).map((c) => c.location));
      check("whole state: capture files ask for Florida and never carry scope", locs.length === 4 && locs.every((l) => l.requested === "Florida" && !("scope" in l)), JSON.stringify(locs));
      const r = run(path.join(S, "capture-collect.mjs"), [f.pewp, "--maps-only"]);
      check("whole state: capture-collect --maps-only is exit 3 BLOCKED (no city)", r.code === 3 && /BLOCKED: .*no city/.test(r.out), r.code + " " + r.out.slice(-300));
    });

    await step("qualifier: a national place with a parenthesis is national", () => {
      const long = "United States (nationwide, in the states where licensed)";
      const shape = { name: "Northwind Platform", domain: "northwind.example", market: { country: "US", language: "en" }, vocabulary: ["website platform"], locations: [{ name: long, serviceArea: ["United States"] }], rankTracking: { locations: [long, "United States"], devices: ["mobile"] } };
      check("qualifier: United States (nationwide, ...) is national, no place parsed from the parenthesis", lib.isLocalBusiness(shape) === false && lib.knownPlaces(shape).length === 0 && lib.isNationalPlace("(remote)"), JSON.stringify(lib.knownPlaces(shape)));
      const p = plan.buildProfile(fixture(tmp, "qual", shape, [{ query: "a", location: long }, { query: "b", location: "United States" }, { query: "c", location: null }]).pewp);
      check("qualifier: every search of the national business is United States", p.national === true && p._seedsOverride.length === 3 && p._seedsOverride.every((s) => s.canonical === "United States" && s.requested === "United States" && !s.city && !s.state) && p.serviceAreas.length === 0, JSON.stringify(p._seedsOverride));
      const all = lib.allPlaces({ business: shape }, (s) => (s === "existing" ? { keywords: [{ location: long }] } : null));
      check("qualifier: the keyword map's qualified national place adds no place", all.length === 0, JSON.stringify(all));
      const home = "Tracy, CA (home office)", biz = { ...LOCAL, locations: [{ name: home }], rankTracking: { locations: [home] } };
      const q = plan.buildProfile(fixture(tmp, "paren", biz, [{ query: "a", location: home }, { query: "b", location: null }]).pewp);
      check("qualifier: Tracy, CA (home office) stays Tracy, CA", lib.knownPlaces(biz).map((x) => x.label).join("|") === "Tracy, CA" && q.national === false && q._seedsOverride.every((s) => s.canonical === "Tracy,California,United States" && s.requested === "Tracy, CA") && q.serviceAreas.length === 1, JSON.stringify([lib.knownPlaces(biz), q._seedsOverride]));
    });

    await step("lanes: two open browsers never share a profile folder", async () => {
      const box = path.join(tmp, "lanes");
      for (const d of ["collector/src/engine.mjs", "collector/src/browser-channel.mjs", "collector/src/exits.mjs", "collector/src/errors.mjs", "collector/src/profiles.mjs", "collector/src/pool.mjs", "scripts/lib-browser-profile.mjs", "scripts/lib-browser-job.mjs", "scripts/lib-keep.mjs"]) W(path.join(box, d), fs.readFileSync(path.join(tree, d), "utf8"));
      W(path.join(box, "collector", "node_modules", "patchright", "package.json"), { name: "patchright", type: "module", exports: "./index.js" });
      W(path.join(box, "collector", "node_modules", "patchright", "index.js"), "export const chromium = { async launchPersistentContext(dir) { if (dir.endsWith('boom') && !globalThis.boomed) { globalThis.boomed = 1; throw new Error('boom'); } let done; return { dir, on: (e, f) => { done = f; }, async close() { done?.(); } }; } };\n");
      process.env.READER_HOME = path.join(box, "home");
      const engine = await import(pathToFileURL(path.join(box, "collector", "src", "engine.mjs")).href), { pool } = await import(pathToFileURL(path.join(box, "collector", "src", "pool.mjs")).href);
      const open = new Set(), shared = [], used = new Set();
      const ids = [...Array(9).fill("serp"), "Serp", "serp-s1", "serp-s1", "serp-p1", "serp"];
      await pool(ids, async (profileId, i) => {
        const { ctx } = await engine.launch({ profileId, channel: "chrome" });   // the fake patchright stands in for the browser: no installed-browser pick (B6 b866fdf4 pickChannel), as on a CI machine with no Chrome
        const key = ctx.dir.toLowerCase();   // Windows folder names ignore case
        if (open.has(key)) shared.push(path.basename(ctx.dir));
        open.add(key); used.add(key);
        if (!fs.existsSync(path.join(ctx.dir, "Local State"))) shared.push("unseeded " + ctx.dir);
        await new Promise((r) => setTimeout(r, 5 + (i % 3) * 3));
        open.delete(key); await ctx.close();
      }, 3);
      check("lanes: browsers open at the same time never use the same profile folder, each folder seeded", !shared.length, shared.join(" | "));
      const serp = [...used].map((d) => path.basename(d)).filter((n) => /^serp(-p\d+)?$/.test(n));
      check("lanes: the number of folders stays bounded by the concurrency", serp.length <= 4 && used.size <= 6, [...used].map((d) => path.basename(d)).join(" "));
      await engine.launch({ profileId: "boom", channel: "chrome" }).catch(() => {});
      const { ctx } = await engine.launch({ profileId: "boom", channel: "chrome" });
      check("lanes: a launch that failed frees its folder", path.basename(ctx.dir) === "boom", ctx.dir);
      await ctx.close();
    });

    await step("profiles: a new collector profile folder is seeded", async () => {
      process.env.READER_HOME = path.join(tmp, "reader");
      const m = await load(path.join(C, "profiles.mjs")), p = m.getProfile("serp-x", "us");
      const ls = path.join(p.dir, "Local State");
      check("profiles: a new collector profile folder has a seeded Local State before any launch", fs.existsSync(ls) && J(ls).password_manager.os_password_blank === false, p.dir);
    });
  } finally { rmTmp(tmp); }
  return results;
}

const CP = "collector/src/client-plan.mjs", CC = "collector/src/collect-to-captures.mjs", RL = "scripts/research-lib.mjs";
const MUTANTS = [
  { name: "rule: national words are cities again", file: RL, from: "if (isNationalPlace(name)) return;", to: "", expect: /^rule: a place written/ },
  { name: "rule: \"United States\" itself reads as a city", file: RL, from: '.replace(/\\bunited states(?: of america)?\\b/g, "usa")', to: "", expect: /^shape: United States as the only location/ },
  { name: "services fall back to a trade", file: CP, from: "if (!services.length) throw", to: "if (!services.length) services.push('real estate agent'); if (!services.length) throw", expect: /^blocked: no vocabulary/ },
  { name: "local first run falls back to Union City", file: CP, from: "const serviceAreas = [...areas.values()];", to: "const serviceAreas = [{ city: 'Union City', state: 'CA', lat: 37.6233, lng: -122.0823 }];", expect: /^local first run: the service areas are its own cities/ },
  { name: "a national search gets a city code", file: CP, from: "canonical: 'United States' }", to: "canonical: ',,United States' }", expect: /^national: every google search carries/ },
  { name: "national keeps city jobs", file: CP, from: "maps: cities.length > 0", to: "maps: true", expect: /^national: no local pack/ },
  { name: "captures lose scope", file: CC, from: "{ scope: 'national' }", to: "{}", expect: /^national: EVERY capture file/ },
  { name: "a local business is marked national", file: CC, from: "const isNational = (snapshot) => !!snapshot.profile?.national;", to: "const isNational = () => true;", expect: /^local first run: capture files/ },
  { name: "the exit is not looked at", file: CC, from: "usExit && ", to: "", expect: /abroad-exit/ },
  { name: "the importer keeps a foreign footer national", file: "scripts/research-serp-import.mjs", from: "&& !footerOutsideUS(loc.footer)", to: "", expect: /^national: the importer drops/ },
  { name: "autocomplete loses the national label", file: "scripts/research-autocomplete.mjs", from: "national ? `NATIONAL", to: "false ? `NATIONAL", expect: /^national: research\/autocomplete/ },
  { name: "city steps run for a national business", file: "scripts/capture-collect.mjs", from: "if (!isLocalBusiness(biz)) {", to: "if (false) {", expect: /^national: capture-collect --maps-only/ },
  { name: "a city named like a state is a state again", file: RL, from: ' || STATE_CODE_SET.has(String(p.state || "").toLowerCase())', to: "", expect: /^state code: New York, NY makes a business local/ },
  { name: "any two letters make a state a city", file: RL, from: 'STATE_CODE_SET.has(String(p.state || "").toLowerCase())', to: "!!p.state", expect: /^state code: a bare state name/ },
  { name: "DC is no state code", file: RL, from: ', "district of columbia": "dc" };', to: " };", expect: /^state code: Washington, DC/ },
  { name: "capture-collect looks for a city by its bare name", file: "scripts/capture-collect.mjs", from: "cities.find(p => p.city.toLowerCase() === first) || cities[0]", to: "knownPlaces(biz).find(p => p.city.toLowerCase() === first) || knownPlaces(biz).find(p => isLocalBusiness({ rankTracking: { locations: [p.city] } }))", expect: /^state code: capture-collect/ },
  { name: "whole states are searched as United States", file: CP, from: "national = !places.length;", to: "national = !local;", expect: /^whole state: every search asks/ },
  { name: "a parenthesis is part of the place name", file: RL, from: 's.replace(/\\([^()]*\\)/g, " ")', to: "s", expect: /^qualifier: / },
  { name: "two open browsers share a folder", file: "collector/src/profiles.mjs", from: "held.has(free.toLowerCase())", to: "false", expect: /^lanes: browsers open at the same time/ },
  { name: "a folder is never freed", file: "collector/src/profiles.mjs", from: "ctx.on('close', () => held.delete(key));", to: "", expect: /^lanes: the number of folders/ },
  { name: "a failed launch keeps its folder", file: "collector/src/profiles.mjs", from: "catch (e) { held.delete(key); throw e; }", to: "catch (e) { throw e; }", expect: /^lanes: a launch that failed/ },
  { name: "the profile folder is not seeded", file: "collector/src/profiles.mjs", from: "seedProfile(dir);", to: "fs.mkdirSync(dir,{recursive:true});", expect: /^profiles: a new collector profile/ },
];

const out = await scenarios(SKILL);
for (const r of out) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n     ${r.detail}`}`);
let failed = out.filter((r) => !r.ok).length;
console.log(failed ? `NATIONAL MODE TEST FAIL: ${failed} of ${out.length}` : `NATIONAL MODE TEST PASS: ${out.length} of ${out.length}`);
if (!failed && !A.includes("--no-mutants")) {
  let caught = 0, ran = 0;
  for (const mu of MUTANTS.filter((m) => !A.includes("--mutant") || m.name.includes(A[A.indexOf("--mutant") + 1]))) {
    ran++;
    const tree = mkTmp("national-mutant");
    for (const d of ["scripts", "rules", "schemas", path.join("collector", "src")]) fs.cpSync(path.join(SKILL, d), path.join(tree, d), { recursive: true });   // schemas/: lib-position.mjs imports ../schemas/engine-parts.json
    const target = path.join(tree, mu.file), src = fs.readFileSync(target, "utf8"), n = src.split(mu.from).length - 1;
    if (n !== 1) { console.log(`FAIL mutant "${mu.name}": patch target found ${n} times in ${mu.file} (the patch did not apply)`); failed++; rmTmp(tree); continue; }
    fs.writeFileSync(target, src.replace(mu.from, () => mu.to));
    const red = (await scenarios(tree)).filter((r) => !r.ok), ok = red.some((r) => mu.expect.test(r.name));
    if (ok) caught++; else failed++;
    console.log(`${ok ? "RED (caught)" : "FAIL (survived)"} ${mu.name}: ${red.length} red${red.length ? ` e.g. "${red[0].name.slice(0, 90)}"` : ""}`);
    rmTmp(tree);
  }
  console.log(failed ? `MUTANTS FAIL: ${caught} of ${ran} caught` : `MUTANTS PASS: ${caught} of ${ran} caught`);
}
process.exit(failed ? 1 : 0);
