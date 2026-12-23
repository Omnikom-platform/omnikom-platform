// Usage: node test-industry-general.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the general trade file rules/industries/general.json: a business of ANY trade goes through. An invented piano tuner (no file of its own) is written by position.mjs with the
// general file and its trade in words; "general" is never taken for a trade (link sources, the kind question); its needs refuse only searches by people who are no client and never merge a
// price page with a hiring page; the home page's schema follows the record (a place or none); gate-industry.mjs (GT-010) judges a small built site with it. Invented fixtures; no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const RULES = path.resolve(here, "..", "rules", "industries"), FIX = path.resolve(here, "..", "fixtures");
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
process.env.PEWP_INDUSTRIES_DIR ??= RULES;
process.env.PEWP_RULES_DIR ??= path.resolve(RULES, "..");
const ITEMS = ["PLACEHOLDER", "GUAR", "TOP", "LICENCE", "FORM", "RESULTS", "DISC"].map((x) => "GEN-" + x + "-001");
const AT = "2026-12-23T00:00:00.000Z";
const ans = (question, value, more = {}) => ({ question, item: "", value, source: "told", evidence: null, by_staff: "00000000-0000-4000-8000-000000000001", by_step: null, at: AT, confirmed: null, ...more });
const TUNER = (industry = "piano tuner", type = "tunes pianos at home") => [ans("position.industry", industry), ans("position.type", type), ans("position.site", "https://invented-tuner.test"), ans("position.reach", "local"),
  ans("position.place", { kind: "served", city: "Springfield", state: "IL", address: null, profile: "none" }, { item: "p1" })];
const page = (t, body = "<p>Plain words about the work.</p>") => "<!doctype html><html><head><title>" + t + "</title></head><body><main><h1>" + t + "</h1>" + body + "</main><footer><p>Invented Tuner, Springfield IL</p></footer></body></html>";
const CONSENT = "<form action=\"/x\"><input name=\"email\"></form><p>By submitting this form you agree to be contacted by email or phone about your request. See our privacy policy.</p>";
const CASE = "<p>Case study: an invented school had nine pianos tuned in one week.</p><p>Results vary.</p>";
const CLEAN = () => ({ "index.html": page("Invented Tuner", CONSENT + CASE), "privacy/index.html": page("Privacy policy"), "accessibility/index.html": page("Accessibility statement") });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("industry-general"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const safe = async (f) => { try { return await f(); } catch (e) { return { crash: e.message }; } };
  let n = 0;
  const fresh = (p) => path.join(tmp, p + n++);
  const gate = async (site, { strict = false, biz = {} } = {}) => {
    const sd = fresh("site"), pd = fresh("pewp");
    for (const [rel, html] of Object.entries(site)) W(path.join(sd, rel), html);
    W(path.join(pd, "business.json"), { name: "Invented Tuner", domain: "invented-tuner.test", kind: "piano-tuner", industry: "general", ...biz });
    const r = await run("gate-industry.mjs", [pd, sd, ...(strict ? ["--strict"] : [])]);
    return { ...r, bad: (re) => r.out.split("\n").some((l) => /^\s*(?:WARN|FAIL)\b/.test(l.trim()) && re.test(l)) };
  };
  const withText = (t) => { const s = CLEAN(); s["index.html"] = page("Invented Tuner", CONSENT + CASE + "<p>" + t + "</p>"); return s; };
  const position = async (answers, dirOf = RULES) => {
    const af = fresh("a") + ".json", pd = path.join(fresh("p"), ".pewp"); W(af, answers);
    const r = await run("position.mjs", ["--answers", af, "--pewp", pd, "--industries", dirOf]), pf = path.join(pd, "position.json");
    return { r, p: fs.existsSync(pf) ? J(pf) : null };
  };
  try {
    // ---- the file as data
    const pack = await safe(async () => (await imp("lib-plan.mjs")).loadIndustry("general", RULES)), raw = fs.existsSync(path.join(RULES, "general.json")) ? fs.readFileSync(path.join(RULES, "general.json"), "utf8") : "";
    // the "unless" lists name the words of OTHER people's searches ("attorney", "lawyer"): they stop a refusal and demand nothing of anyone
    const claims = raw ? JSON.stringify(JSON.parse(raw), (k, v) => (k === "unless" ? undefined : v)) : "";
    check("file: general loads through loadIndustry with its seven rules, and holds no licence, brokerage or schema demand of one trade", pack.slug === "general" && JSON.stringify((pack.items || []).map((i) => i.id)) === JSON.stringify(ITEMS) && (pack.items || []).every((i) => ["forbidden-phrases", "required-when-present", "required-pages"].includes(i.type)), pack.crash || JSON.stringify((pack.items || []).map((i) => i.id)));
    check("file: no word of one trade (home for sale, realtor, brokerage, insurance policy, attorney), no address, domain or phone in it", !!claims && !/homes? for sale|realtor|brokerage|insurance|attorney|https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|ai|test)\b|\(\d{3}\) ?\d{3}/i.test(claims), (claims.match(/homes? for sale|realtor|brokerage|insurance|attorney|https?:\/\/|www\./i) || [])[0] || "");
    const intents = pack.intents || {}, READ_BY_AUDIENCE = ["buy", "sell", "value", "agent", "join"];
    check("needs: hire, price, compare, how-it-works, jobs, licence-exam and support; only searches by people who are no client are judged, always 'no', never for the plan; no key the plan reads as an audience's", Object.keys(intents).sort().join() === "compare,hire,how-it-works,jobs,licence-exam,price,support" && Object.entries(intents).every(([k, e]) => !READ_BY_AUDIENCE.includes(k) && e.label && e.phrases?.length && e.cues?.length && (e.judge ? e.plan === false && e.judge.sells === "no" && e.judge.near === "not a client" && e.judge.sure?.length && e.judge.offer?.length : e.plan === undefined)), Object.keys(intents).join());

    // ---- position: an unknown trade falls to the general file, and says so
    let x = await position(TUNER());
    check("position: a piano tuner (no file of its own) is written with the general file, its trade kept in words, its type as said, the answers unchanged", x.r.code === 0 && x.p?.position?.industry === "general" && x.p.position.trade === "piano tuner" && x.p.position.type === "tunes pianos at home" && JSON.stringify(x.p.answers) === JSON.stringify(TUNER()), "exit " + x.r.code + " " + JSON.stringify(x.p?.position || x.r.out.slice(-300)));
    check("position: the line says which trade and which file", /trade: piano tuner; file: general/.test(x.r.out), x.r.out.slice(-300));
    x = await position(TUNER("Insurance agency", "not decided yet"));
    check("position: a trade named in words that has a file gets that file, not the general one", x.r.code === 0 && x.p?.position?.industry === "insurance-agency" && x.p.position.trade === "Insurance agency", "exit " + x.r.code + " " + JSON.stringify(x.p?.position || x.r.out.slice(-300)));
    x = await position(TUNER("virtual assistant service", "staff by the hour or task"));
    check("position: another name of a file (its aliases) finds that file, and its types list still holds", x.r.code === 0 && x.p?.position?.industry === "b2b-staffing-service" && x.p.position.type === "staff by the hour or task", "exit " + x.r.code + " " + JSON.stringify(x.p?.position || x.r.out.slice(-300)));
    x = await position(TUNER("general"));
    check("position: general picked from the list is written as it is, with no trade invented", x.r.code === 0 && x.p?.position?.industry === "general" && !("trade" in x.p.position), "exit " + x.r.code + " " + JSON.stringify(x.p?.position || x.r.out.slice(-300)));
    x = await position(TUNER("real-estate-agent", "a made-up type"));
    check("position: a trade with its own file keeps its own rules: a made-up type is refused", x.r.code === 3 && x.p === null && /not decided yet/.test(x.r.out), "exit " + x.r.code + " " + x.r.out.slice(-200));
    x = await position(TUNER("../general"));
    check("position: a value that is a path is refused, never a trade", x.r.code === 3 && x.p === null, "exit " + x.r.code + " " + x.r.out.slice(-200));
    const bare = fresh("bare"); W(path.join(bare, "one-trade.json"), { slug: "one-trade", title: "x" });
    x = await position(TUNER(), bare);
    check("position: with no general file in the folder an unknown trade is refused, as before", x.r.code === 3 && x.p === null, "exit " + x.r.code + " " + x.r.out.slice(-200));

    x = await position(TUNER("A/C repair", "fixes air conditioners"));
    check("position: a trade with a slash in its name (A/C repair) is a trade: the general file, its words kept", x.r.code === 0 && x.p?.position?.industry === "general" && x.p.position.trade === "A/C repair", "exit " + x.r.code + " " + JSON.stringify(x.p?.position || x.r.out.slice(-300)));

    // ---- general is a file, never a trade
    const li = await safe(() => imp("lib-industry.mjs")), al = await safe(() => imp("authority-lib.mjs")), trade = (b) => { try { return li.tradeOf(b); } catch (e) { return "crash " + e.message; } };
    check("trade: tradeOf gives the kind when the file is general, the industry when it is a real one, null when nothing is known", trade({ industry: "general", kind: "dentist" }) === "dentist" && trade({ industry: "insurance-agency", kind: "x" }) === "insurance-agency" && trade({ industry: "general" }) === null && trade(null) === null, String(trade({ industry: "general", kind: "dentist" })));
    const file = (w) => { try { return li.fileForTrade(w, { dir: RULES })?.slug ?? null; } catch (e) { return "crash " + e.message; } };
    const NAMES = {
      "real-estate-agent": ["realtor", "Realtor", "realty", "real estate", "real-estate broker", "real estate brokerage", "Real Estate Agency"],
      "insurance-agency": ["insurance", "insurance agent", "insurance broker", "Insurance Brokerage"],
      general: ["A/C repair", "bar/restaurant", "24/7 locksmith", "B2B service", "real estate photography", "health insurance lawyer"],
    };
    const wrong = Object.entries(NAMES).flatMap(([slug, ws]) => ws.filter((w) => file(w) !== slug).map((w) => w + " -> " + file(w))), paths = ["../general", "..", "a/../b", "C:\\x", "c:x", "/etc/x", "~/x", "a\\b", ".hidden"].filter((w) => file(w) !== null);
    check("trade: each name of a trade gets its file, one of no file (A/C repair, B2B service) the general one, and a value shaped as a path none", !wrong.length && !paths.length, wrong.join("; ") + " | taken as a trade: " + paths.join(" "));
    const links = (b) => { try { const r = al.pickPack(al.loadRules(), b); return r.pack.slug + "|" + (r.note || ""); } catch (e) { return "crash " + e.message; } };
    check("trade: a dentist with the general file still gets the dentists' list of link sources; a piano tuner gets the general local list, with its trade named", links({ industry: "general", kind: "dentist" }) === links({ industry: null, kind: "dentist" }) && !/^local-generic/.test(links({ industry: "general", kind: "dentist" })) && /^local-generic\|.*piano-tuner/.test(links({ industry: "general", kind: "piano-tuner" })), links({ industry: "general", kind: "dentist" }) + " / " + links({ industry: "general", kind: "piano-tuner" }));
    const kindQ = await safe(async () => (await imp("profile-inputs.mjs")).rowQuestion(J(CONTRACT).rows.find((r) => r.id === "kind"), {}));
    check("trade: the question 'what kind of business is it' offers every trade file and never 'general'", kindQ.allOptions?.some((o) => o.value === "insurance-agency") && !kindQ.allOptions.some((o) => o.value === "general") && !/\bgeneral[,;]/.test(kindQ.question), kindQ.crash || JSON.stringify(kindQ.allOptions?.map((o) => o.value)));

    // ---- the needs in use
    const pw = await safe(() => imp("lib-phrase-worth.mjs")), biz = { name: "Invented Tuner", kind: "piano-tuner", industry: "general", offer: "piano tuning and piano repair at home", audience: "piano owners", locations: [{ name: "Springfield, IL" }] };
    const judge = (phrases, business = biz) => { try { return pw.judgePhrases(phrases, { industry: pack, business, towns: { towns: [], label: "form, 0 towns" }, partners: [] }); } catch (e) { return phrases.map(() => ({ sells: { value: "crash " + e.message } })); } };
    const j = judge(["piano tuner job openings", "piano tuner salary", "piano tuning cost", "best piano tuner near me", "piano paint job"]);
    check("needs: job openings and salaries are 'no, not a client' by the table; what a service costs or who is best is left to the Claude step, never refused by the program", j[0].sells.value === "no" && j[0].near?.value === "not a client" && j[1].sells.value === "no" && [2, 3, 4].every((i) => j[i].sells.value === "maybe" && j[i].known === null), JSON.stringify(j.map((r) => [r.phrase, r.sells?.value, r.known])));
    const rec = judge(["job openings", "piano teacher job openings"], { ...biz, name: "Invented Placement", kind: "recruiter", offer: "recruiting and job placement for music schools" }), own = judge(["job openings"])[0];
    check("needs: for a business that places people in jobs, job openings are a yes, and with words the table does not know they go to the Claude step; for the tuner they are a no", rec[0].sells.value === "yes" && rec[1].sells.value === "maybe" && rec[1].known === null && own.sells.value === "no", JSON.stringify([...rec, own].map((r) => r.sells)));
    const pd = await safe(() => imp("lib-plan-data.mjs")), grp = (id, q) => ({ id, primaryQuery: q, queries: [{ query: q }], priority: 1 });
    const url = (i) => ({ url: "https://r" + i + ".test/" }), organic = [1, 2, 3, 4, 5, 6, 7, 8].map(url), qs = ["piano tuning cost", "piano tuning company", "company piano tuning"];
    const plan = await safe(() => pd.planFromData({ groups: qs.map((q, i) => grp("g" + i, q)), data: { kept: qs.map((phrase) => ({ phrase })), results: qs.map((query) => ({ query, organic })) }, places: [], intents, audience: "piano owners", served: ["piano owners", "schools"] }));
    check("plan: the price page and the hiring page of one service stay two pages though their results are the same; the same words are one page; no page is left out for its audience", plan.pages?.length === 2 && plan.merged?.length === 1 && plan.merged[0].id === "g2" && plan.leftOut?.length === 0 && plan.pages.map((p) => p.dataIntent).join() === "price,hire", plan.crash || JSON.stringify({ p: plan.pages?.map((p) => [p.id, p.dataIntent]), m: plan.merged, l: plan.leftOut }));

    const kept = judge(["forgot password windows laptop", "unpaid salary lawyer", "internship visa lawyer", "now hiring sign", "sat practice test tutor"]), gone = judge(["piano tuner job openings", "piano tuner salary", "piano tuner license exam", "my account login"]), wheels = judge(["license exam"], { ...biz, name: "Invented Wheels", kind: "driving school", offer: "driving and tutoring" });
    check("needs: a buyer's search that holds a word of a job, an exam or a help desk is not refused; the searches of people who are no client stay 'no'; a business that sells driving or tutoring is a yes for the exam", kept.every((r) => r.sells?.value !== "no") && gone.every((r) => r.sells?.value === "no") && wheels[0].sells?.value === "yes", JSON.stringify([...kept, ...gone, ...wheels].map((r) => [r.phrase, r.sells?.value])));

    // ---- the searches of a trade that has no list of service words
    const ps = await safe(() => imp("lib-phrase-sheet.mjs")), tpl = await safe(() => ps.loadTemplates(path.join(dir, "phrase-templates.json")));
    const sheet = (b) => { try { const i = ps.intakeFromBusiness({ industry: "general", ...b }, tpl); return { svc: i.services.map((s) => s.value), src: i.services.map((s) => s.source), lines: ps.buildSheet(i, tpl, []).lines }; } catch (e) { return { svc: ["crash " + e.message], src: [], lines: [] }; } };
    const on = (s, engine) => s.lines.filter((l) => l.engine === engine).map((l) => l.phrase.toLowerCase()), CHIMNEY = { name: "Invented Flues", kind: "chimney sweep", audience: "home owners", locations: [{ name: "Springfield, IL" }] };
    const told = sheet({ ...CHIMNEY, services: ["chimney repair", "roof cleaning", "piano tuning", "website design"] });
    check("searches: what a general trade says it sells is searched whatever its last word: its trade (chimney sweep), chimney repair, roof cleaning, piano tuning, website design, each in its town on google, bing and trends", ["chimney sweep", "chimney repair", "roof cleaning", "piano tuning", "website design"].every((s) => on(told, "google").includes(s + " near springfield") && on(told, "bing").includes(s + " near springfield") && on(told, "trends").includes(s + " springfield")), JSON.stringify([told.svc, on(told, "google")]));
    const read = sheet({ ...CHIMNEY, offer: "Chimney sweeping, inspections and repair for homeowners in Springfield and nearby towns" });
    check("searches: with no list of services they come from the offer, each one whole, and the people and towns after it are no service", JSON.stringify(read.svc) === JSON.stringify(["chimney sweep", "Chimney sweeping", "Chimney inspections", "Chimney repair"]) && read.src.slice(1).every((x) => x === "answers.offer") && on(read, "google").includes("chimney inspections near springfield"), JSON.stringify([read.svc, read.src]));
    const joined = sheet({ ...CHIMNEY, services: ["Chimney Sweep & Inspection", "Roof and Gutter Cleaning", "SEO and web design", "Repair", "24/7 towing", "We are the one team that does all of it well"] });
    check("searches: two services in one name are two (roof cleaning, gutter cleaning), a bare Repair is a repair of the trade's thing, and a sentence is no service", JSON.stringify(joined.svc) === JSON.stringify(["chimney sweep", "Chimney Inspection", "Roof Cleaning", "Gutter Cleaning", "SEO", "web design", "chimney Repair", "24/7 towing"]), JSON.stringify(joined.svc));
    const online = sheet({ name: "Invented Studio", kind: "web agency", offer: "Website design, hosting and SEO for small companies", locations: [] });
    check("searches: a general trade with no town is searched without one: website design, website hosting, SEO; with a town no line stands without it", ["web agency", "website design", "website hosting", "seo"].every((s) => ["google", "bing", "trends"].every((e) => on(online, e).includes(s))) && !on(told, "google").includes("roof cleaning") && !online.lines.some((l) => / near /.test(l.phrase)), JSON.stringify([online.svc, on(online, "google"), on(told, "google")]));
    check("searches: no line of homes or brokerages for a general trade, also with no read of its site", told.lines.length > 0 && !told.lines.some((l) => /\bhomes?\b|real estate|brokerage/i.test(l.phrase)), JSON.stringify(told.lines.map((l) => l.phrase).filter((p) => /\bhomes?\b|real estate|brokerage/i.test(p))));
    const five = fs.readdirSync(RULES).filter((f) => f !== "general.json").map((f) => f.slice(0, -5)), before = five.map((slug) => { try { const b = { name: "Invented", kind: slug, industry: slug, services: ["piano tuning", "chimney sweep", "renters service"], vocabulary: ["listing agent", "roof repair"], locations: [] }; return [slug, ps.servicesOf(b, tpl).map((s) => s.value).join("|"), ps.buildSheet(ps.intakeFromBusiness(b, tpl), tpl, []).lines.filter((l) => l.vars.service).length]; } catch (e) { return [slug, "crash " + e.message]; } });
    check("searches: the trades with a file of their own keep their list of service words and get no line without a town", before.length === 5 && before.every(([slug, s, n]) => s === (slug === "real-estate-agent" ? "listing agent" : "renters service|roof repair") && n === 0), JSON.stringify(before));

    // ---- plan-site on an invented run folder: the rules are listed, the home page's schema follows the record
    const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
    const sitePlan = async (over) => {
      const pwd = fresh("plan"); fs.cpSync(path.join(FIX, "pewp"), pwd, { recursive: true });
      const bf = path.join(pwd, "business.json"); W(bf, { ...J(bf), industry: "general", kind: "piano-tuner", name: "Invented Tuner", ...over });
      const r = await run("plan-site.mjs", [pwd, ...PLAN_FLAGS], { timeout: 120000 }), sm = path.join(pwd, "plan", "sitemap.json");
      const md = fs.existsSync(path.join(pwd, "plan")) ? fs.readdirSync(path.join(pwd, "plan"), { recursive: true }).filter((f) => /\.md$/.test(String(f)) && !/summary/.test(String(f))).map((f) => fs.readFileSync(path.join(pwd, "plan", String(f)), "utf8")).filter((t) => /## Industry rules that apply/.test(t)) : [];
      return { r, home: fs.existsSync(sm) ? J(sm).pages.find((p) => p.path === "/") : null, md };
    };
    const withPlace = await sitePlan({}), noPlace = await sitePlan({ locations: [] });
    check("plan-site: exit 0, every brief lists the seven general rules", withPlace.r.code === 0 && withPlace.md.length > 0 && withPlace.md.every((t) => ITEMS.every((id) => t.includes("- " + id + ": "))), "exit " + withPlace.r.code + ", briefs " + withPlace.md.length + " " + withPlace.r.out.slice(-300));
    check("plan-site: the home page is a LocalBusiness for a business with a place and an Organization for one without", withPlace.home?.schema?.includes("LocalBusiness") && noPlace.home?.schema?.includes("Organization") && !noPlace.home.schema.includes("LocalBusiness"), JSON.stringify([withPlace.home?.schema, noPlace.home?.schema]) + " exit " + noPlace.r.code + " " + noPlace.r.out.slice(-300));

    // ---- the gate on a built site
    const c1 = await gate(CLEAN()), c1s = await gate(CLEAN(), { strict: true });
    check("gate: a clean invented site passes, also under --strict", c1.code === 0 && c1s.code === 0 && !c1.bad(/./) && !c1s.bad(/./), "plain " + c1.code + " " + c1.out.slice(-300) + " | strict " + c1s.code + " " + c1s.out.slice(-300));
    const g = {}; for (const [k, t] of Object.entries({ ph: "Call {{PHONE}} today.", guar: "Guaranteed rankings in 30 days.", top: "The #1 rated tuning service.", lic: "We are fully licensed and insured.", ok: "Our work is guaranteed for a year. Step #1 is a call. The #1 question is about price. You need a licensed electrician for that." })) g[k] = await gate(withText(t));
    check("gate: an unfilled placeholder and a guaranteed outcome FAIL; an unproven number one and a licence nobody recorded WARN; a guarantee on the work itself and honest text give nothing", g.ph.code === 1 && /FAIL GEN-PLACEHOLDER-001/.test(g.ph.out) && g.guar.code === 1 && /FAIL GEN-GUAR-001/.test(g.guar.out) && g.top.code === 0 && /WARN GEN-TOP-001/.test(g.top.out) && g.lic.code === 0 && /WARN GEN-LICENCE-001/.test(g.lic.out) && g.ok.code === 0 && !g.ok.bad(/GEN-/), Object.entries(g).map(([k, r]) => k + " " + r.code + " " + r.out.split("\n").filter((l) => /WARN|FAIL/.test(l)).join(";").slice(0, 160)).join(" | "));
    const honest = await gate(withText("No lawyer can promise guaranteed results. Results are not guaranteed. We don't sell guaranteed leads. Our work is guaranteed for a year.")), sure = await gate(withText("Results guaranteed.")), win = await gate(withText("We guarantee you will win your case."));
    check("gate: honest words that deny a guarantee give nothing; 'Results guaranteed' and 'we guarantee you will win' FAIL", honest.code === 0 && !honest.bad(/GEN-GUAR/) && [sure, win].every((r) => r.code === 1 && /FAIL GEN-GUAR-001/.test(r.out)), [honest, sure, win].map((r) => r.code + " " + r.out.split("\n").filter((l) => /WARN|FAIL/.test(l)).join(";").slice(0, 160)).join(" | "));
    const licd = await gate(withText("We are fully licensed and insured."), { biz: { credentials: { licensed: true } } });
    check("gate: the licence claim is allowed when the record holds it", licd.code === 0 && !licd.bad(/GEN-LICENCE/), licd.out.slice(-300));
    const noPriv = CLEAN(); delete noPriv["privacy/index.html"]; const noCons = CLEAN(); noCons["index.html"] = page("Invented Tuner", "<form action=\"/x\"><input name=\"email\"></form>" + CASE);
    const noVary = CLEAN(); noVary["index.html"] = page("Invented Tuner", CONSENT + "<p>Case study: nine pianos in one week.</p>");
    const w1 = await gate(noPriv), w2 = await gate(noCons), w3 = await gate(noVary), w1s = await gate(noPriv, { strict: true });
    check("gate: a missing privacy page, a form with no consent line and a case study with no 'results vary' each WARN, and FAIL under --strict", /WARN GEN-DISC-001/.test(w1.out) && /WARN GEN-FORM-001/.test(w2.out) && /WARN GEN-RESULTS-001/.test(w3.out) && [w1, w2, w3].every((r) => r.code === 0) && w1s.code === 1, [w1, w2, w3, w1s].map((r) => r.code + " " + r.out.slice(-160)).join(" | "));
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("net: nothing in this suite left the machine", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const PM = "position.mjs", LI = "lib-industry.mjs";
const MUTANTS = [
  { name: "an unknown trade is refused again", patches: [{ file: PM, from: "const fell = own.ok ? null : fileForTrade(said, { dir: industriesDir });", to: "const fell = null;" }], expect: [/^position: a piano tuner/, /^position: a trade named in words/] },
  { name: "the trade in words is not kept", patches: [{ file: PM, from: "trade: found.words", to: "traded: found.words" }], expect: [/^position: a piano tuner/] },
  { name: "a trade in words always gets the general file", patches: [{ file: LI, from: "const hit = resolvePack({ industry: said }, { dir });", to: "const hit = null;" }], expect: [/^position: a trade named in words/, /^position: another name of a file/] },
  { name: "a path is taken for a trade", patches: [{ file: LI, from: "if (!said || /^[.~\\\\/]|\\.\\.|\\\\|^[a-z]:/i.test(said)) return null;", to: "if (!said) return null;" }], expect: [/^position: a value that is a path/] },
  { name: "general is taken for a trade", patches: [{ file: LI, from: "business.industry !== GENERAL ? business.industry", to: "true ? business.industry" }], expect: [/^trade: tradeOf/, /^trade: a dentist/] },
  { name: "the kind question offers general", patches: [{ file: "profile-inputs.mjs", from: ".filter((p) => p.slug !== GENERAL)", to: "" }], expect: [/^trade: the question/] },
  { name: "the services of a general trade need a listed last word", patches: [{ file: "lib-phrase-sheet.mjs", from: "general = b?.industry === GENERAL, list", to: "general = false, list" }], expect: [/^searches: what a general/, /^searches: with no list/] },
  { name: "a service is never searched without a town", patches: [{ file: "lib-phrase-sheet.mjs", from: "!(intake.general && !intake.places.length)", to: "true" }], expect: [/^searches: a general trade with no town/] },
  { name: "every trade is searched without a town", patches: [{ file: "lib-phrase-sheet.mjs", from: "!(intake.general && !intake.places.length)", to: "!!intake.places.length" }], expect: [/^searches: the trades with a file/] },
  { name: "the lines of homes are for every trade", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (intake.general && names.every(", to: "if (false && names.every(" }], expect: [/^searches: no line of homes/] },
  { name: "every home page is a LocalBusiness", patches: [{ file: "plan-site.mjs", from: "business.locations?.length ? \"LocalBusiness\" : \"Organization\"", to: "true ? \"LocalBusiness\" : \"Organization\"" }], expect: [/^plan-site: the home page/] },
  { name: "a WARN item is always a FAIL", patches: [{ file: "gate-industry.mjs", from: "item.severity === \"warn\" && !ctx.strict", to: "false && !ctx.strict" }], expect: [/^gate: an unfilled placeholder/, /^gate: a missing privacy page/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-industry-general.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "INDUSTRY GENERAL", scenarios, MUTANTS, scriptsDir, argv: A }));
}
