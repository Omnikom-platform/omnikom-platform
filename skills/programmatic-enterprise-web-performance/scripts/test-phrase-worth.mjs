// Usage: node test-phrase-worth.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Test of job PHRASE-WORTH slice 1: a phrase is judged by its NEED (the words without the town) and by its town apart. lib-phrase-worth.mjs says whether
// the client sells it (yes / maybe / no / "no, partner") and how near the searcher is to hiring, each with a reason and a source; what the industry file
// does not know goes to one Claude step whose answer a program checks (recorded answers here: no model runs). notOffer reaches the phrases AI and filter.
// Every business, partner and invented town here is made up. No network, no browser, no model run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, testTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const INDUSTRY = JSON.parse(fs.readFileSync(path.join(here, "..", "rules", "industries", "real-estate-agent.json"), "utf8"));
const NEW_NEEDS = ["agent-jobs", "cash-buyer", "renting", "probate", "sell-no-agent", "agent-cost", "mortgage", "first-time", "prices", "moving"];

// an invented agent in the same trade: two towns on the form, four on the newer site
const BIZ = { name: "Pinefield Homes", industry: "real-estate-agent", offer: "Residential real estate agent for buyers and sellers: buying, selling and free home valuations.", notOffer: "not a cash home buyer, not a lender, not a property manager", vocabulary: ["homes for sale", "sell your home"], audience: "Households in the area", locations: [{ name: "Central, CA", serviceArea: ["Fresno, CA", "Elmford, CA"] }] };
const SITE = { at: "2026-12-01", source: "the current site's town pages", towns: ["Fresno, CA", "Elmford, CA", "Clovis, CA", "Madera, CA"] };
const PARTNER = { relation: "partner", name: "Quickoffer Buyers", domain: null, sells: ["cash buyer"] };
// another trade, with no needs of its own in any industry file
const PLUMBER = { name: "Bluepipe Plumbing", industry: "plumber", offer: "Residential plumbing repairs and water heaters.", notOffer: "not a drain cleaning service", locations: [{ name: "Fresno, CA" }] };

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const load = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const tmp = testTmp("phrase-worth-");

  // ---- the new needs do not change what the plan does (slice 3 wires the judgments in) ----
  const P = await load("lib-plan-data.mjs");
  const places = ["Elmford", "Oakton"].map((city) => ({ city, state: "CA", label: city + ", CA" }));
  const G = (id, primaryQuery) => ({ id, primaryQuery, queries: [primaryQuery], location: "Elmford, CA", targetPage: "new", priority: 5, volume: { value: 90 } });
  const plan = P.planFromData({ groups: [G("a", "house prices elmford ca"), G("b", "realtor commission elmford ca"), G("h", "homes for sale elmford ca")], places, intents: INDUSTRY.intents, audience: "home buyers", served: ["home buyers"] });
  check("W1: the new needs leave the plan as it was: no group is dropped for an audience because of them", plan.leftOut.length === 0 && plan.pages.length === 3, JSON.stringify(plan.leftOut));
  const stopped = P.planFromData({ groups: [], places, intents: INDUSTRY.intents, audience: "home sellers" });
  check("W2: a stopped plan asks no search for a new need", !(stopped.blocked?.searches || []).some((s) => /without|commission|cash buyer|we buy/.test(s)), JSON.stringify(stopped.blocked?.searches));
  check("W3: the table holds the five old needs and the ten new ones, each with a judgment", ["join", "value", "sell", "buy", "agent", ...NEW_NEEDS].every((k) => INDUSTRY.intents[k]?.judge?.near), Object.keys(INDUSTRY.intents).join(","));

  // ---- the need first, the town second ----
  const G2 = await load("lib-growth.mjs");
  const d = (q) => G2.intentDetail(q);
  check("I1: a town name does not decide the kind of search: the need is judged without it", d("sell my house fresno").intent === d("sell my house").intent && d("sell my house fresno").intent !== "local" && d("best plumber fresno").intent === "commercial", JSON.stringify([d("sell my house fresno"), d("best plumber fresno")]));
  check("I2: naming a town is its own fact, with the town", d("sell my house fresno").town === "fresno" && d("sell my house fresno").local === true && d("sell my house").town === null && d("sell my house").local === false, JSON.stringify(d("sell my house fresno")));
  check("I3: a local modifier and a local pack are the same fact, not the kind of search", d("plumber near me").local === true && G2.intentDetail("plumber", { serp: { features: ["local_pack"], organic: [] } }).local === true, JSON.stringify(d("plumber near me")));
  const RL = await load("research-lib.mjs");
  check("I4: pages that depend on \"local\" keep it: a named town, a business's own town, near me", ["sell my house fresno", "plumber near me", "plumber elmford"].every((q) => RL.classifyIntent(q, { places }) === "local") && RL.classifyIntent("best plumber", { places }) === "commercial", ["sell my house fresno", "plumber elmford"].map((q) => RL.classifyIntent(q, { places })).join());

  const L = await load("lib-phrase-worth.mjs");
  const towns = L.townList({ business: BIZ, formAt: "2026-10-01", siteTowns: SITE });
  const judge = (phrases, o = {}) => L.judgePhrases(phrases, { industry: INDUSTRY, business: BIZ, towns, partners: [], ...o });
  const one = (q, o) => judge([q], o)[0];
  const sells = (q, o) => one(q, o).sells.value;
  const show = (q, o) => JSON.stringify(one(q, o));

  check("N1: adding a town never changes the need", ["sell my house", "sell my house fresno", "sell my house in clovis ca"].every((q) => one(q).need === "sell my house"), judge(["sell my house", "sell my house fresno", "sell my house in clovis ca"]).map((r) => r.need).join("|"));
  check("N2: \"sell my house fresno\" and \"is fresno safe\" get different needs", one("sell my house fresno").need === "sell my house" && one("is fresno safe").need === "is safe" && one("sell my house fresno").known === "sell" && one("is fresno safe").known === "area", show("is fresno safe"));

  // ---- towns: the newer list wins and is named ----
  check("T1: the site's newer town list is used, and the judgment says so", sells("realtor in clovis ca") === "yes" && /current site.*2026-12-01/.test(one("realtor in clovis ca").sells.towns) && /4 towns/.test(one("realtor in clovis ca").sells.towns), show("realtor in clovis ca"));
  const oldSite = L.townList({ business: BIZ, formAt: "2026-12-10", siteTowns: SITE });
  check("T2: a site list older than the form is not used: the third town is not served", sells("realtor in clovis ca", { towns: oldSite }) === "no" && /form/.test(oldSite.label), oldSite.label);
  check("T3: a town the business does not serve is a no, with the town in the reason", sells("selling home without agent bakersfield") === "no" && /bakersfield/.test(one("selling home without agent bakersfield").sells.reason), show("selling home without agent bakersfield"));
  check("T4: one served town among two is enough", sells("relocate from fresno to elmford") === "yes" && sells("relocate from bakersfield to elmford") === "yes", show("relocate from bakersfield to elmford"));
  check("T5: the same town name in another state is not the town", sells("real estate agents in fresno ohio") === "no" && sells("mortgage calculator california") === "maybe", show("real estate agents in fresno ohio"));
  const mixedForm = L.townList({ business: { locations: [{ name: "Elmford" }, { name: "Oakton" }], rankTracking: { locations: ["Elmford, CA"] } } }).towns;
  check("T7: a town written without its state takes the state the form itself gives it elsewhere, and only that town", mixedForm.map((t) => t.label + "/" + t.state).join() === "Elmford, CA/ca,Oakton/null", JSON.stringify(mixedForm));
  check("T6: a trade word the gazetteer also knows as a town is no town", sells("sell my land elmford") === "maybe" && !/not serve/.test(one("sell my land elmford").sells.reason), show("sell my land elmford"));

  // ---- sells: what the industry file knows ----
  const WANT = [
    ["S1", "best real estate agent in fresno", "yes", "now"], ["S2", "home value fresno ca", "yes", "choosing"], ["S3", "selling a home in fresno", "yes", "choosing"],
    ["S4", "sell my house fast fresno", "maybe", "now"], ["S5", "how much does a realtor cost in fresno ca", "yes", "choosing"], ["S6", "how to sell my house without an agent in fresno", "maybe", "choosing"],
    ["S7", "first time home buyer fresno", "yes", "learning"], ["S8", "homes for sale fresno ca", "yes", "choosing"], ["S9", "fresno house prices", "yes", "learning"],
    ["S10", "how much does it cost to buy a house in fresno", "yes", "learning"], ["S11", "mortgage calculator california", "maybe", "learning"], ["S12", "real estate agent jobs in fresno", "no", "not a client"],
    ["S13", "homes for rent fresno", "no", "not a client"], ["S15", "sell my land elmford", "maybe", "choosing"],
    ["S16", "we buy houses fresno ca", "no", "now"], ["S17", "cash buyer for my inherited house fresno", "no", "now"], ["S18", "sell probate house fresno", "maybe", "choosing"],
    ["S19", "mortgage lender fresno", "no", "learning"], ["S20", "top fresno realtor", "yes", "now"],
  ];
  for (const [n, q, s, near] of WANT) { const r = one(q); check(n + ": \"" + q + "\" is " + s + " / " + near, r.sells.value === s && r.near?.value === near && !!r.sells.reason && !!r.sells.source && !!r.near.reason && !!r.near.source, JSON.stringify(r)); }
  check("S30: the code of the client's own state is a place wherever it stands, never a word that hides the need", one("fresno ca housing market").known === "prices" && one("mortgage calculator ca").known === "mortgage" && one("ca mortgage calculator").known === "mortgage" && one("real estate agents in dublin oh").sells.value === "no", JSON.stringify(["fresno ca housing market", "mortgage calculator ca", "ca mortgage calculator", "real estate agents in dublin oh"].map((q) => [q, one(q).known, one(q).sells.value])));
  check("S31: a word that only asks how it is done hides no need", one("for sale by owner steps").known === "sell-no-agent" && one("steps to sell a house").known === "sell", JSON.stringify(["for sale by owner steps", "steps to sell a house"].map((q) => one(q).known)));
  check("S21: the two judgments stand apart: a row has no score and no mixed field", Object.keys(one("homes for sale fresno ca")).sort().join() === "area,known,near,need,phrase,sells,town", Object.keys(one("homes for sale fresno ca")).join());
  const buyersOnly = { ...BIZ, offer: "A real estate agent for home buyers only.", vocabulary: [] };
  check("S22: an agent for buyers only leaves a seller's need to be asked (maybe, never a program's no)", sells("sell my house fresno", { business: buyersOnly }) === "maybe" && sells("homes for sale fresno", { business: buyersOnly }) === "yes", show("sell my house fresno", { business: buyersOnly }));
  check("S23: an offer that names neither side is a maybe, never a yes", sells("sell my house fresno", { business: { ...BIZ, offer: "A local firm.", vocabulary: [] } }) === "maybe", show("sell my house fresno", { business: { ...BIZ, offer: "A local firm.", vocabulary: [] } }));
  const cashBiz = { ...BIZ, offer: "We buy houses for cash from sellers.", notOffer: "not an agent", vocabulary: [] };
  check("S24: a business whose offer names cash buying sells it", sells("we buy houses fresno", { business: cashBiz }) === "yes" && sells("sell my house fast fresno", { business: cashBiz }) === "yes", show("we buy houses fresno", { business: cashBiz }));

  // ---- the partner ----
  const withPartner = { partners: [PARTNER] };
  const pr = one("we buy houses fresno ca", withPartner);
  check("P1: what a partner named in the record sells is \"no, partner\", with its source", pr.sells.value === "no, partner" && /partner/.test(pr.sells.source) && sells("cash buyer for my inherited house fresno", withPartner) === "no, partner", JSON.stringify(pr));
  check("P2: with no partner in the record the same phrase is a plain no", sells("we buy houses fresno ca") === "no" && !JSON.stringify(judge(["we buy houses fresno", "cash buyer for my inherited house fresno"])).includes("no, partner"), show("we buy houses fresno ca"));
  check("P3: a partner changes nothing else, and a town not served stays a plain no", sells("homes for sale fresno", withPartner) === "yes" && sells("we buy houses bakersfield", withPartner) === "no", show("we buy houses bakersfield", withPartner));
  const rel = await load("lib-related.mjs");
  check("P4: the record can name a partner and what it sells", rel.relatedErrors([PARTNER]).length === 0 && JSON.stringify(rel.normalRelated([PARTNER])[0].sells) === JSON.stringify(["cash buyer"]) && !("sells" in rel.normalRelated([{ relation: "teammate", name: "A" }])[0]), JSON.stringify([rel.relatedErrors([PARTNER]), rel.normalRelated([PARTNER])]));

  // ---- unknown needs: one Claude step, recorded answers ----
  const unknown = ["new restaurants fresno", "first time home buyer kvusd", "the village elmford", "tiny cabins fresno", "tiny cabins elmford"];
  const rows = judge(unknown);
  check("U1: a need the table does not explain is unknown, and with no answer it is maybe, never yes", rows.every((r) => r.known === null && r.sells.value === "maybe" && /no answer/.test(r.sells.reason) && r.near === null), JSON.stringify(rows.map((r) => [r.need, r.known, r.sells.value])));
  check("U2: each need is asked once, whatever the town", JSON.stringify(L.unknownNeeds(rows)) === JSON.stringify(["new restaurants", "first time home buyer kvusd", "the village", "tiny cabins"]), JSON.stringify(L.unknownNeeds(rows)));
  const playbook = fs.readFileSync(path.join(dir, "..", "playbooks", "needs.md"), "utf8");
  const asked = [];
  const recorded = { needs: [
    { need: "new restaurants", sells: "no", near: "not a client", reason: "local news, not a home" },
    { need: "first time home buyer kvusd", sells: "no", near: "learning", reason: "a school staff programme elsewhere" },
    { need: "tiny cabins", sells: "yes", near: "choosing", reason: "a buyer of small homes" },
    { need: "the village", sells: "yes", near: "now", reason: "" },
    { need: "something nobody asked", sells: "yes", near: "now", reason: "x" },
  ] };
  const ask = async (a) => { asked.push(a); return { kind: "ok", structured: recorded, answer: "" }; };
  const got = await L.askNeeds({ needs: L.unknownNeeds(rows), business: BIZ, partners: [], playbook, model: "m", effort: "low", ask, cwd: tmp });
  const after = judge(unknown, { answers: got.answers });
  check("U3: an answer with a reason is taken, and holds in every town", after[0].sells.value === "no" && after[0].near.value === "not a client" && after[3].sells.value === "yes" && after[4].sells.value === "yes" && /claude/i.test(after[3].sells.source) && asked.length === 1, JSON.stringify(after));
  check("U4: an answer with no reason is no answer: maybe, and it is said", after[2].sells.value === "maybe" && got.problems.some((p) => /the village.*reason/.test(p)), JSON.stringify([after[2].sells, got.problems]));
  check("U5: a need the answer misses is maybe, and it is said", (await L.askNeeds({ needs: ["a new need"], business: BIZ, partners: [], playbook, model: "m", ask: async () => ({ kind: "ok", structured: { needs: [] } }), cwd: tmp })).problems.some((p) => /a new need.*no answer/.test(p)), "missing not said");
  const bad = await L.askNeeds({ needs: ["tiny cabins", "new restaurants"], business: BIZ, partners: [], playbook, model: "m", ask: async () => ({ kind: "ok", structured: { needs: [{ need: "tiny cabins", sells: "surely", near: "soon", reason: "r" }, { need: "new restaurants", sells: "no, partner", near: "now", reason: "r" }] } }), cwd: tmp });
  check("U6: a value outside the list is no answer; \"no, partner\" with no partner in the record is a plain no", !bad.answers.has("tiny cabins") && bad.answers.get("new restaurants")?.sells === "no", JSON.stringify([...bad.answers]));
  const failed = await L.askNeeds({ needs: ["tiny cabins"], business: BIZ, partners: [], playbook, model: "m", ask: async () => ({ kind: "rate-limit", said: "slow down" }), cwd: tmp });
  check("U7: a run that fails answers nothing and says why", failed.answers.size === 0 && failed.problems.some((p) => /rate-limit/.test(p)), JSON.stringify(failed.problems));
  const prompt = asked[0]?.prompt || "";
  check("U8: the step gets the offer, notOffer and every need, as data in one fenced block, with no partner's name", prompt.includes(BIZ.offer) && prompt.includes(BIZ.notOffer) && L.unknownNeeds(rows).every((n) => prompt.includes(n)) && !L.buildNeedsPrompt(playbook, BIZ, ["x"], [PARTNER]).includes("Quickoffer") && L.buildNeedsPrompt(playbook, BIZ, ["x"], [PARTNER]).includes("cash buyer"), prompt.slice(-600));

  // ---- another trade: no needs table of its own ----
  const ptowns = L.townList({ business: PLUMBER });
  const pj = L.judgePhrases(["emergency water heater repair fresno", "drain cleaning fresno", "plumber bakersfield"], { industry: {}, business: PLUMBER, towns: ptowns, partners: [] });
  check("O1: with no needs table every need is asked or refused by notOffer or town, never a yes by default", pj[0].sells.value === "maybe" && pj[1].sells.value === "no" && /notOffer|does not sell/.test(pj[1].sells.reason) && pj[2].sells.value === "no" && JSON.stringify(L.unknownNeeds(pj)) === JSON.stringify(["emergency water heater repair"]), JSON.stringify(pj));

  // ---- the record of a run folder ----
  const pewp = path.join(tmp, "run", ".pewp");
  const W = (f, o) => { fs.mkdirSync(path.dirname(path.join(pewp, f)), { recursive: true }); fs.writeFileSync(path.join(pewp, f), JSON.stringify(o)); };
  W("approved/business.json", { ...BIZ, related: [PARTNER] });
  W("approved/lock.json", { business: { approvedAt: "2026-10-01T00:00:00.000Z" } });
  W("site-towns.json", SITE);
  const ctx = L.contextOf(pewp, { skillDir: path.join(here, "..") });
  const cr = L.judgePhrases(["realtor in clovis", "we buy houses fresno"], ctx);
  check("C1: a run folder gives the record, the newer town list, the industry's needs and the partner", cr[0].sells.value === "yes" && /current site/.test(cr[0].sells.towns) && cr[1].sells.value === "no, partner", JSON.stringify(cr));

  // ---- notOffer reaches the phrases AI and the phrase filter ----
  const PC = await load("phrases-check.mjs");
  const bp = PC.buildPrompt("playbook", BIZ, [{ query: "a seed" }]);
  check("F1: the phrases AI is given notOffer", bp.includes(BIZ.notOffer), bp);
  const sheet = await load("lib-phrase-sheet.mjs");
  const tpl = JSON.parse(fs.readFileSync(path.join(here, "phrase-templates.json"), "utf8"));
  const sp = path.join(tmp, "sheet", ".pewp");
  const line = (phrase) => ({ engine: "claude", kind: "query", template: "claude", phrase, audience: "", place: "", vars: { phrase: { value: phrase, source: "claude phrases.md" } } });
  const phrases = ["mortgage lender fresno", "we buy houses fresno", "homes for sale fresno"];
  sheet.writeSheet(sp, { lines: phrases.map(line), missing: [], dropped: [], counts: {}, caps: tpl.caps }); sheet.markOk(sp, tpl);
  const asks = [];
  const res = await PC.checkPhrases({ pewp: sp, rdir: path.join(sp, "research"), business: BIZ }, { pewp: sp, bingRun: async (cx, o) => { asks.push(...o.seeds); return { keywords: [], skippedSeeds: [] }; } });
  const why = Object.fromEntries(res.dropped.map((x) => [x.phrase, x.why]));
  check("F2: the filter drops what notOffer names, says why, and asks no source for it", /notOffer/.test(why["mortgage lender fresno"] || "") && /notOffer/.test(why["we buy houses fresno"] || "") && asks.includes("homes for sale fresno") && !asks.some((a) => /lender|we buy/.test(a)) && !/notOffer/.test(why["homes for sale fresno"] || ""), JSON.stringify({ why, asks }));

  // ---- repair of slice 1 ----
  const known = (q, o) => one(q, o).known;
  const nos = (list, o) => list.filter((q) => sells(q, o) === "no");
  // a. a wrong "no" is the worst fault: what the person wants to DO decides the need
  const sale = ["sell my rental property with tenants in fresno", "sell my vacant house fresno", "selling a house with tenants fresno", "sell inherited house fresno"];
  check("A1: a word about the property or its state never turns a sale into renting", sale.every((q) => known(q) !== "renting" && sells(q) !== "no") && sells("sell my rental property with tenants in fresno") === "yes" && sells("sell my vacant house fresno") === "yes", JSON.stringify(judge(sale).map((r) => [r.need, r.known, r.sells.value])));
  check("A2: notOffer strikes only a phrase whose own need it names", !nos(["sell my house with a property manager fresno", "sell my house to pay the lender fresno", "buy a rental property fresno"]).length && sells("property management fresno") === "no" && sells("mortgage lender fresno") === "no" && sells("we buy houses fresno") === "no", JSON.stringify(judge(["sell my house with a property manager fresno", "sell my house to pay the lender fresno", "property management fresno", "mortgage lender fresno"]).map((r) => [r.need, r.sells.value, r.sells.reason])));
  const plumb = (q, o = {}) => L.judgePhrases([q], { industry: {}, business: PLUMBER, towns: L.townList({ business: PLUMBER }), partners: [], ...o })[0];
  check("A3: another trade: the named thing is struck, a word about the circumstance is not", plumb("drain cleaning fresno").sells.value === "no" && plumb("water heater repair after drain cleaning fresno").sells.value === "maybe" && plumb("bad smell after drain cleaning fresno").sells.value === "maybe", JSON.stringify(plumb("water heater repair after drain cleaning fresno")));
  // the lead's two rules: a program says no only for notOffer or a clearly other place; the table's own no needs words that leave no doubt
  const doubtful = ["fresno rent control", "rent a moving truck fresno", "storage unit for rent fresno", "rental property fresno", "tenant rights fresno", "apartments fresno", "hiring fresno", "mentor fresno", "career change fresno", "salary fresno", "job relocation fresno", "725 alder place fresno", "sell house bakersfield fast"];
  check("R1: a phrase with a doubtful word is maybe, never no", !nos(doubtful).length, nos(doubtful).join(" | "));
  const sure = ["homes for rent fresno", "house to rent fresno", "real estate agent salary in kathmandu", "real estate agent jobs in fresno", "realtor salary fresno", "join a real estate brokerage fresno"];
  check("R2: words that leave no doubt stay a no", nos(sure).length === sure.length, JSON.stringify(judge(sure).map((r) => [r.need, r.known, r.sells.value])));
  check("R3: hiring an agent is a client, not an agent looking for a brokerage", sells("hiring a realtor fresno") === "yes" && one("hiring a realtor fresno").near?.value === "now", show("hiring a realtor fresno"));
  check("R4: another town is a no only where it is plainly the place", sells("realtor in bakersfield") === "no" && sells("bakersfield homes for sale") === "no" && sells("sell house bakersfield fast") === "maybe", show("sell house bakersfield fast"));
  check("R5: a doubtful phrase the table does not settle goes to the Claude step", JSON.stringify(L.unknownNeeds(judge(["fresno rent control", "725 alder place fresno", "homes for rent fresno"]))) === JSON.stringify(["rent control", "725 alder place"]), JSON.stringify(L.unknownNeeds(judge(["fresno rent control", "725 alder place fresno", "homes for rent fresno"]))));

  // ---- review: a wrong "no" loses a client. The thing not offered must be what is asked for, the place must be plainly another one ----
  const vals = (list, o) => JSON.stringify(judge(list, o).filter((r) => /^no/.test(r.sells.value)).map((r) => [r.phrase, r.sells.value, r.sells.reason]));
  const both = ["realtor vs cash buyer fresno", "should i accept a cash offer on my house fresno", "how to make a cash offer on a house fresno", "do i need a lender before a realtor fresno", "mortgage lender or realtor first fresno", "how to get a cash offer from a buyer with a realtor fresno", "realtor or property manager fresno"];
  check("V1: notOffer never strikes a phrase that weighs the thing or also asks for what the client sells, with or without a partner", vals(both) === "[]" && vals(both, withPartner) === "[]", vals(both) + vals(both, withPartner));
  const INS = { name: "Larkfield Insurance", offer: "Independent insurance agency: home, auto, renters and small business insurance.", notOffer: "not health insurance, not a claims adjuster, no life insurance", locations: [{ name: "Fresno, CA" }] };
  const ins = (list) => L.judgePhrases(list, { industry: {}, business: INS, towns: L.townList({ business: INS }), partners: [] });
  const insMaybe = ["home and life insurance bundle fresno", "auto insurance and health insurance quotes fresno", "home insurance not life insurance fresno", "does home insurance cover health problems fresno", "health club insurance fresno", "insurance for life coaches fresno"];
  check("V2: another trade: the words of the thing not offered must stand together, and alone", ins(insMaybe).every((r) => r.sells.value === "maybe") && ins(["life insurance fresno", "health insurance quote fresno", "claims adjuster fresno"]).every((r) => r.sells.value === "no"), JSON.stringify(ins([...insMaybe, "life insurance fresno", "health insurance quote fresno", "claims adjuster fresno"]).map((r) => [r.need, r.sells.value])));
  const wordTowns = ["mobile homes for sale", "best time to sell a house in spring", "sell house in summer", "homes for sale in downtown", "homes for sale by lake", "homes for sale near marina"];
  check("V3: an ordinary word the gazetteer also knows as a town is no other town", vals(wordTowns) === "[]", vals(wordTowns));
  check("V4: a town of the state's file, or a town with another state after it, is still a no", ["realtor in bakersfield", "bakersfield homes for sale", "realtor in clovis nm", "realtor in marina ohio"].every((q) => sells(q) === "no"), JSON.stringify(judge(["realtor in bakersfield", "realtor in clovis nm", "realtor in marina ohio"]).map((r) => [r.phrase, r.sells])));
  const moves = ["sell house and move to florida", "moving from texas", "sell my house and buy in oregon", "sell my house and move to bakersfield"];
  check("V5: the other end of a move is not the place of the sale", vals(moves) === "[]" && sells("texas homes for sale") === "no", vals(moves));
  const checks = ["real estate license lookup fresno", "check realtor license fresno", "houses for rent to own fresno"];
  check("V6: checking an agent's license, or renting to own, is no job and no plain renter", vals(checks) === "[]" && nos(["get a real estate license fresno", "real estate license school fresno", "houses for rent fresno"]).length === 3, vals(checks));
  check("V7: a buyer without an agent is judged like a seller without one: maybe", ["buying home without agent fresno", "buy a house without a realtor fresno", "selling home without agent fresno"].every((q) => sells(q) === "maybe" && one(q).near?.value === "choosing"), show("buying home without agent fresno"));
  check("V8: a state takes the word that leads to it with it: the need stays the same", one("homes for sale in california").need === "homes for sale", show("homes for sale in california"));
  const wish = [["how much for a realtor", "agent-cost"], ["how much is an agent", "agent-cost"], ["how much do you pay a real estate agent", "agent-cost"], ["cost to hire a realtor", "agent-cost"], ["realtor pricing", "agent-cost"], ["broker fees", "agent-cost"], ["rate for real estate agent", "agent-cost"], ["is a buyers agent worth it", "agent-cost"], ["real estate prices", "prices"], ["real estate trends", "prices"], ["cost of house", "prices"], ["home sale", "sell"], ["homes in", "buy"], ["townhomes in", "buy"], ["new townhomes", "buy"], ["moving for a new job", "moving"], ["sell rental property with tenants", "sell"]];
  check("V9: the ordinary words of fees, prices, homes and a move reach their need", wish.every(([q, k]) => known(q + " fresno") === k && sells(q + " fresno") === "yes"), JSON.stringify(wish.filter(([q, k]) => known(q + " fresno") !== k || sells(q + " fresno") !== "yes").map(([q]) => [q, known(q + " fresno"), sells(q + " fresno")])));
  check("V10: a job lost is no job wanted", sells("selling house job loss fresno") !== "no" && !INDUSTRY.intents["agent-jobs"].cues.some((c) => ["job", "jobs", "salary", "salaries"].includes(c)), show("selling house job loss fresno"));

  // b. a region that holds a served town is served
  const reg = ["central valley homes for sale", "fresno county realtor", "san joaquin valley home values", "california home values"];
  check("B1: a region that holds a served town is served, and the output says area", judge(reg).every((r) => r.sells.value === "yes" && !!r.area && /area/.test(r.sells.reason) && !r.town.length) && one("central valley homes for sale").area === "central valley" && one("central valley homes for sale").need === "homes for sale", JSON.stringify(judge(reg).map((r) => [r.need, r.area, r.sells.value, r.sells.reason])));
  check("B2: a region with no served town in the data is maybe, never a no; only a named town outside the list is not served", sells("bay area homes for sale") === "maybe" && sells("zebulon county realtor") === "maybe" && sells("homes for sale bakersfield") === "no", JSON.stringify(judge(["bay area homes for sale", "zebulon county realtor"])));
  check("B3: the same words for a business in another state are no area of its own", one("central valley homes for sale", { towns: L.townList({ business: { ...BIZ, locations: [{ name: "Austin, TX" }] } }) }).area === null, "a region file of another state was read");
  check("B4: another trade: a region serves too", plumb("water heater repair central valley").area === "central valley" && plumb("water heater repair central valley").sells.value === "maybe", JSON.stringify(plumb("water heater repair central valley")));

  // c. ordinary words of every need, and the area or neighbourhood need
  const words = [["home valuation", "value", "choosing"], ["property valuations", "value", "choosing"], ["new homes", "buy", "choosing"], ["new construction", "buy", "choosing"], ["realtor commissions", "agent-cost", "choosing"], ["realtor fees", "agent-cost", "choosing"], ["how much do realtors charge", "agent-cost", "choosing"], ["listing agent commission", "agent-cost", "choosing"], ["median price", "prices", "learning"], ["average house price", "prices", "learning"], ["realty", "agent", "now"], ["real estate agency", "agent", "now"], ["best neighborhoods", "area", "learning"], ["is it safe", "area", "learning"], ["living in", "area", "learning"], ["cost of living", "area", "learning"], ["pre qualification", "mortgage", "learning"], ["relocation", "moving", "choosing"]];
  for (const [q, k, near] of words) { const r = one(q + " fresno"); check("C " + q + ": is " + k + " / " + near, r.known === k && r.near?.value === near && r.sells.value !== "no", JSON.stringify([r.need, r.known, r.sells.value, r.near?.value])); }
  check("W4: the plan does not read the area need", INDUSTRY.intents.area?.plan === false, "area is planned");

  // d. asking for an agent is now
  const asks_ = ["listing agent", "buyer agent", "buyers agent", "seller's agent", "selling agent"];
  check("D1: a listing agent or a buyer agent asks for an agent: now", asks_.every((q) => { const r = one(q + " fresno"); return r.known === "agent" && r.near?.value === "now" && r.sells.value === "yes"; }), JSON.stringify(judge(asks_).map((r) => [r.need, r.known, r.near?.value])));

  // f. a need the client has, with a quality the record does not hold
  const sk = one("spanish speaking realtor fresno"), lux = one("luxury homes for sale fresno");
  check("Q1: a quality the record does not hold is maybe, and how near stays that of the need", sk.sells.value === "maybe" && sk.near?.value === "now" && /spanish/.test(sk.sells.reason) && lux.sells.value === "maybe" && lux.near?.value === "choosing" && lux.known === "buy", JSON.stringify([sk, lux]));
  check("Q2: a quality the record holds changes nothing", sells("spanish speaking realtor fresno", { business: { ...BIZ, languages: ["English", "Spanish"] } }) === "yes" && sells("luxury homes for sale fresno", { business: { ...BIZ, services: ["luxury homes"] } }) === "yes", show("spanish speaking realtor fresno", { business: { ...BIZ, languages: ["Spanish"] } }));

  // e. the command: judge a run folder, keep the answers
  const M2 = JSON.parse(fs.readFileSync(path.join(dir, "..", "schemas", "models.json"), "utf8"));
  check("E0: schemas/models.json names the model and effort of the step", !!M2["phrase-worth"] && !!M2["phrase-worth.effort"], JSON.stringify(M2));
  const skillDir = path.join(dir, "..");
  const mk = (name, business, files) => { const p = path.join(tmp, name, ".pewp"); const w = (f, o) => { fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); fs.writeFileSync(path.join(p, f), JSON.stringify(o)); }; w("business.json", business); for (const [f, o] of Object.entries(files)) w(f, o); return { p, w, out: () => JSON.parse(fs.readFileSync(path.join(p, "research", "phrase-worth.json"), "utf8")) }; };
  try {
  const CMD = await load("phrase-worth.mjs");
  const run1 = mk("cmd", BIZ, {
    "targets.json": { clusters: [{ primaryQuery: "homes for sale fresno", queries: ["homes for sale fresno", "tiny cabins fresno"] }] },
    "research/seeds.json": { queries: [{ query: "tiny cabins elmford" }] },
    "research/autocomplete.json": { rows: [{ seed: "x", suggestion: "new restaurants fresno" }] },
    "research/bing.json": { keywords: [{ query: "sell my house fresno" }] },
    "research/unmeasured.json": { searches: [{ primaryQuery: "the village elmford", queries: [] }] },
    "research/clusters.json": { clusters: [{ queries: ["home values fresno"] }] },
    "research/gsc.json": { rows: [{ query: "realtor fresno" }] },
  });
  let quietAsked = 0; // a model call that throws is no answer (E11), so the throw alone shows nothing: the calls are counted
  const quiet = await CMD.judgeRun(run1.p, { skillDir, noModel: true, ask: async () => { quietAsked++; throw new Error("no model may run"); } });
  const d0 = run1.out(), ALL = ["homes for sale fresno", "tiny cabins fresno", "tiny cabins elmford", "new restaurants fresno", "sell my house fresno", "the village elmford", "home values fresno", "realtor fresno"];
  check("E1: the command judges every phrase of the run folder, with town, sells and near, each with its reason and source", ALL.every((q) => d0.phrases.some((r) => r.phrase === q && r.sells.reason && r.sells.source && "town" in r)) , JSON.stringify(d0.phrases.map((r) => r.phrase))); // slice 2: the sheet's own search lines are judged in the same file
  check("E2: with no model no model is asked; it says how many needs wait for an answer, and keeps them", quietAsked === 0 && quiet.line.includes(d0.waiting.length + " needs wait for an answer") && ["new restaurants", "the village", "tiny cabins"].every((n) => d0.waiting.includes(n)), quiet.line + " asked " + quietAsked + " " + JSON.stringify(d0.waiting));
  const calls = [];
  const rec = async (a) => { calls.push(a); return { kind: "ok", structured: { needs: [{ need: "new restaurants", sells: "no", near: "not a client", reason: "local news" }, { need: "tiny cabins", sells: "yes", near: "choosing", reason: "small homes" }] } }; };
  const r1 = await CMD.judgeRun(run1.p, { skillDir, ask: rec });
  const d1 = run1.out(), row = (d, q) => d.phrases.find((r) => r.phrase === q);
  check("E3: a recorded answer is written for every phrase of its need", row(d1, "tiny cabins elmford").sells.value === "yes" && /claude/.test(row(d1, "tiny cabins fresno").sells.source) && row(d1, "new restaurants fresno").sells.value === "no" && d1.waiting.includes("the village") && !d1.waiting.includes("tiny cabins") && !d1.waiting.includes("new restaurants") && calls.length === 1 && calls[0].model === M2["phrase-worth"] && calls[0].effort === M2["phrase-worth.effort"], r1.line + " " + JSON.stringify(row(d1, "tiny cabins fresno")));
  await CMD.judgeRun(run1.p, { skillDir, ask: rec });
  check("E4: a need is asked once per client: the second run asks only the one still open", calls.length === 2 && !calls[1].prompt.includes("tiny cabins") && calls[1].prompt.includes("the village") && row(run1.out(), "tiny cabins fresno").sells.value === "yes", String(calls.length) + " " + (calls[1]?.prompt || "").slice(-300));
  run1.w("business.json", { ...BIZ, notOffer: "not a cash home buyer, not a lender" });
  await CMD.judgeRun(run1.p, { skillDir, ask: rec });
  check("E5: an answer given for another record is not reused", calls[2]?.prompt.includes("tiny cabins"), String(calls.length));
  const run2 = mk("cmd2", PLUMBER, { "research/seeds.json": { queries: [{ query: "water heater repair fresno" }, { query: "drain cleaning fresno" }] } });
  const r2 = await CMD.judgeRun(run2.p, { skillDir, ask: async () => ({ kind: "ok", structured: { needs: [{ need: "water heater repair", sells: "yes", near: "now", reason: "the offer names it" }] } }) });
  check("E6: another trade: the command judges it the same way", ["water heater repair fresno", "drain cleaning fresno"].map((q) => row(run2.out(), q).sells.value).join() === "yes,no" && !run2.out().waiting.includes("water heater repair"), r2.line + " " + JSON.stringify(run2.out().phrases));
  const { spawnSync } = await import("node:child_process");
  // no answer, half an answer, a thrown error and a time-out: the step ends in its time, the needs stay maybe and it says how many wait
  const many = Array.from({ length: 130 }, (_, i) => "zorb" + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)) + " fresno");
  const slow = async (name, answer) => { let t = Date.parse("2026-12-20T00:00:00Z"); const r = mk(name, BIZ, { "research/seeds.json": { queries: many.map((query) => ({ query })) } }), limits = [];
    const res = await CMD.judgeRun(r.p, { skillDir, now: () => t, ask: async (o) => { limits.push(o.timeoutMs); t += Math.min(o.timeoutMs, 14 * 60000); return answer(o); } }).catch((e) => ({ line: "THREW " + e.message, waiting: [], problems: [] }));
    let rows = []; try { rows = r.out().phrases.filter((x) => x.phrase.startsWith("zorb")); } catch { /* red below */ }
    return { res, limits, rows, spent: t - Date.parse("2026-12-20T00:00:00Z") }; };
  const stepMs = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")).steps.find((s) => s.id === "phrase-worth").timeoutMinutes * 60000;
  const waits = (x) => x.res.waiting.filter((n) => n.startsWith("zorb")).length; // the sheet's own lines may wait too
  const late = await slow("late", () => ({ kind: "timeout" }));
  check("E10: calls that time out end inside the step's own time limit; every need stays maybe and the line says how many wait", late.spent < stepMs && late.limits.every((ms) => ms > 0) && late.rows.length === 130 && late.rows.every((r) => r.sells.value === "maybe") && waits(late) === 130 && late.res.line.includes(late.res.waiting.length + " needs wait") && late.res.problems.some((p) => /time/.test(p)), late.res.line + " spent " + late.spent / 60000 + " min, limits " + late.limits.join());
  const threw = await slow("threw", () => { throw new Error("the program is gone"); });
  check("E11: a model call that throws is no answer, never the end of the step", threw.rows.length === 130 && waits(threw) === 130 && threw.res.line.includes(threw.res.waiting.length + " needs wait") && threw.res.problems.some((p) => /the program is gone/.test(p)), threw.res.line);
  const half = await slow("half", ({ prompt }) => { const ns = JSON.parse(prompt.slice(prompt.indexOf("<<<BUSINESS-DATA") + 16, prompt.lastIndexOf("BUSINESS-DATA>>>"))).needs; return { kind: "ok", structured: { needs: ns.slice(0, 10).map((need) => ({ need, sells: "yes", near: "now", reason: "recorded" })) } }; });
  check("E12: half an answer: the answered needs hold, the others stay maybe and are counted", half.rows.filter((r) => r.sells.value === "yes").length === 130 - waits(half) && waits(half) >= 100 && waits(half) < 130 && half.rows.every((r) => ["yes", "maybe"].includes(r.sells.value)) && half.res.line.includes(half.res.waiting.length + " needs wait"), half.res.line);

  const cli = spawnSync(process.execPath, [path.join(dir, "phrase-worth.mjs"), run1.p, "--no-model"], { encoding: "utf8", timeout: 120000 });
  check("E7: the command runs from a terminal without the model", cli.status === 0 && /wait/.test(cli.stdout), cli.status + " " + cli.stdout + cli.stderr);

  } catch (e) { check("E9: the command section runs to its end", false, e.message); }
  try {
  // g. the writer of site-towns.json
  const ST = await load("site-towns.mjs");
  const run3 = mk("sitetowns", BIZ, {});
  run3.w("approved/business.json", BIZ); run3.w("approved/lock.json", { business: { approvedAt: "2026-10-01T00:00:00.000Z" } });
  const site = path.join(tmp, "site");
  for (const f of ["visalia-ca/index.html", "homes-for-sale-los-banos-ca.html", "areas/clovis.md", "sell-in-madera/index.html", "about-us/index.html", "contact.html", "index.html"]) { fs.mkdirSync(path.dirname(path.join(site, f)), { recursive: true }); fs.writeFileSync(path.join(site, f), "x"); }
  const doc = ST.writeSiteTowns(run3.p, { folder: site, at: "2026-12-05", source: "the site's town pages" });
  const saved = JSON.parse(fs.readFileSync(path.join(run3.p, "site-towns.json"), "utf8"));
  check("G1: the towns are read from a folder of town pages, with source and date", JSON.stringify([...saved.towns].sort()) === JSON.stringify(["Clovis, CA", "Los Banos, CA", "Madera, CA", "Visalia, CA"]) && saved.at === "2026-12-05" && saved.source === "the site's town pages" && doc.towns.length === 4, JSON.stringify(saved));
  const ctx3 = L.contextOf(run3.p, { skillDir });
  check("G2: the judgments then use that list and name it", /current site.*the site's town pages.*2026-12-05/.test(ctx3.towns.label) && L.judgePhrases(["realtor in los banos"], ctx3)[0].sells.value === "yes", ctx3.towns.label);
  const listFile = path.join(tmp, "towns.txt");
  fs.writeFileSync(listFile, "Selma, CA\nhttps://www.pinefield.example/homes-for-sale-reedley-ca/\n\n");
  const l2 = ST.writeSiteTowns(run3.p, { list: listFile });
  check("G3: a list file of towns or page addresses works too, dated by the file", JSON.stringify([...l2.towns].sort()) === JSON.stringify(["Reedley, CA", "Selma, CA"]) && /^\d{4}-\d{2}-\d{2}$/.test(l2.at) && /towns\.txt/.test(l2.source), JSON.stringify(l2));
  let none = null; try { ST.writeSiteTowns(run3.p, { folder: path.join(tmp, "cmd") }); } catch (e) { none = e.message; }
  check("G4: a folder with no town page writes nothing and says so", /no town/.test(none || "") && JSON.parse(fs.readFileSync(path.join(run3.p, "site-towns.json"), "utf8")).towns.length === 2, String(none));

  // a folder whose pages are mostly towns is a folder of towns, whatever it is called; a team page, an about page and a blog post make no town
  const PAGES = ["", "about/", "about/selma/", "team/", "team/madison/", "team/dana-quill/", "team/jordan/", "blog/", "blog/porterville/", "blog/dinuba/", "blog/living-in-lemoore/", "blog/moving-to-tulare-ca/", "terms/", "buy/", "buy/visalia/", "buy/los-banos/", "buy/reedley/", "buy/first-steps/", "sell/", "sell/visalia/", "sell/kingsburg/", "listings/12-oak-street-hanford-ca/", "services/", "services/staging/", "services/pricing/", "services/photos/", "services/coalinga/", "services/mendota/"];
  const TOWNS = ["Kingsburg, CA", "Los Banos, CA", "Reedley, CA", "Visalia, CA"];
  fs.writeFileSync(listFile, PAGES.map((p) => "https://www.pinefield.example/" + p).join("\n"));
  const written = (o) => { try { return ST.writeSiteTowns(run3.p, o); } catch (e) { return { towns: [e.message] }; } };
  const l3 = written({ list: listFile });
  check("G5: a list of addresses: a folder of mostly town pages gives its towns, and no other page gives one", JSON.stringify(l3.towns) === JSON.stringify(TOWNS), JSON.stringify(l3.towns));
  const nested = path.join(tmp, "nested"), snap = path.join(tmp, "snap");
  for (const p of PAGES.filter(Boolean)) for (const f of [path.join(nested, p, "index.html"), path.join(snap, p.replace(/\/$/, "").replace(/\//g, "__"), "body.html")]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "x"); }
  const l4 = written({ folder: nested }), l5 = written({ folder: snap });
  check("G6: a folder of the site and a snapshot's pages folder (buy__visalia) give the same towns", JSON.stringify(l4.towns) === JSON.stringify(TOWNS) && JSON.stringify(l5.towns) === JSON.stringify(TOWNS), JSON.stringify([l4.towns, l5.towns]));

  } catch (e) { check("G9: the writer section runs to its end", false, e.message); }
  rmTmp(tmp);
  return R;
}

const M = (name, file, from, to, expect) => ({ name, patches: [{ file, from, to }], expect: [expect] });
const MUTANTS = [
  M("a town name decides the kind of search again", "lib-growth.mjs", '  if (count("product", "category") >= 3)', '  if (place) return out("local", 1, "x");\n  if (count("product", "category") >= 3)', /^I1:/),
  M("the plan reads the new needs", "lib-plan-data.mjs", "i.plan !== false", "true", /^W1:/),
  M("a local search is no longer local for the pages", "research-lib.mjs", "if (d.local || places.some(", "if (places.some(", /^I4:/),
  M("an older site list wins over the form", "lib-phrase-worth.mjs", "String(siteTowns.at).slice(0, 10) > String(formAt).slice(0, 10)", "true", /^T2:/),
  M("[r1] an unserved town is served", "lib-phrase-worth.mjs", 'const sells = v && (v.sells === "no"', 'const sells = false && (v.sells === "no"', /^T3:/),
  M("the own state's code is a strange word", "lib-phrase-worth.mjs", "home.has(w[i]) && !CODE_WORDS.has(w[i])", "false", /^S30:/),
  M("a town without its state stays so", "lib-phrase-worth.mjs", "const st = stated.get(words(x).join(\" \"));", "const st = null;", /^T7:/),
  M("a how-to word is a strange word", "lib-phrase-worth.mjs", "nearby around about speaking step steps", "nearby around about speaking", /^S31:/),
  M("no answer is a yes", "lib-phrase-worth.mjs", '{ value: "maybe", reason: "no answer yet', '{ value: "yes", reason: "no answer yet', /^U1:/),
  M("[r1] unexplained words pass as a known need", "lib-phrase-worth.mjs", "const strange = have.filter((w) => !FILLER.has(w) && !known.has(w));", "const strange = [];", /^U1:/),
  M("an answer needs no reason", "lib-phrase-worth.mjs", '!String(r.reason ?? "").trim() ? "no reason"', 'false ? "no reason"', /^U4:/),
  M("notOffer is ignored", "lib-phrase-worth.mjs", "if (item) return partner", "if (false) return partner", /^S19:/),
  M("a partner is ignored", "lib-phrase-worth.mjs", 'p.relation === "partner" && (p.sells', 'false && (p.sells', /^P1:/),
  M("a quick-cash seller is a plain yes", "lib-phrase-worth.mjs", 'if (not && j.sells === "yes")', "if (false)", /^S4:/),
  M("the phrases AI is not given notOffer", "phrases-check.mjs", "notOffer: business.notOffer ?? null, ", "", /^F1:/),
  M("the filter keeps what notOffer names", "phrases-check.mjs", ".filter((p) => !notSold.has(p))", "", /^F2:/),
  M("[r1] a table no needs no sure words", "lib-phrase-worth.mjs", ": !act && holdsAny(have, e.judge.sure) &&", ": holdsAny(have, e.cues) &&", /^R1:/),
  M("[r1] a strange word turns a sure no into a doubt", "lib-phrase-worth.mjs", ' || (sells?.value === "no" && sells.source.startsWith("industry table"))', "", /^R2:/),
  M("[r1] notOffer strikes a sale that only mentions it", "lib-phrase-worth.mjs", "if (act && owners.length && !owners.includes(key)) continue;", "", /^A2:/),
  M("[r1] a circumstance counts as the thing asked", "lib-phrase-worth.mjs", "const asked = cut < 0 ? have : have.slice(0, cut),", "const asked = have,", /^A3:/),
  M("[r1] the offer's silence is a no", "lib-phrase-worth.mjs", 'return out("maybe", "the offer does not say it serves "', 'return out("no", "the offer does not say it serves "', /^S22:/),
  M("[r1] a doubtful town is a no", "lib-phrase-worth.mjs", "towns.some((t) => t.plain) || attached.some((s) => !s.far)", "true", /^R4:/),
  M("[r1] the region file is not read", "lib-phrase-worth.mjs", "if (!d) continue;", "continue;", /^B1:/),
  M("[r1] a region without a served town is a no", "lib-phrase-worth.mjs", 'out({ sells: "maybe", reason: "names an area', 'out({ sells: "no", reason: "names an area', /^B2:/),
  M("[r1] the table's extra words are not read", "lib-phrase-worth.mjs", " || holdsAny(have, e.judge.cues)", "", /^C /),
  M("[r1] asking for an agent does not come first", "lib-phrase-worth.mjs", "holdsAny(have, e.judge.first) || ", "", /^D1:/),
  M("[r1] a quality the record lacks passes", "lib-phrase-worth.mjs", "if (lacks.length) sells =", "if (false) sells =", /^Q1:/),
  M("[r1] kept answers are not read", "phrase-worth.mjs", "Object.entries(kept.needs || {}) : []", "[] : []", /^E4:/),
  M("[r1] an answer for another record is reused", "phrase-worth.mjs", "new Map(kept?.record === record ?", "new Map(kept ?", /^E5:/),
  M("[r1] no-model still asks the model", "phrase-worth.mjs", "const asked = noModel ? [] : open();", "const asked = open();", /^E[29]:/),
  M("[rv] weighing the thing counts as asking for it", "lib-phrase-worth.mjs", "if (have.some((w) => WEIGHS.has(w))) return true;", "", /^V1:/),
  M("[rv] what the client sells beside the thing is not seen", "lib-phrase-worth.mjs", "return rest.some((w) => own.includes(w));", "return false;", /^V2:/),
  M("[rv] the words of the thing may stand anywhere", "lib-phrase-worth.mjs", "own = bare.some((_, i) => n.every((w, j) => bare[i + j] === w))", "own = n.every((w) => bare.includes(w))", /^V2:/),
  M("[rv] any gazetteer word is another town", "lib-phrase-worth.mjs", "(filed.has(h.name) && !regions.ordinary?.has(h.name) && (", "(true && (", /^V3:/),
  M("[rv] an everyday town name is another town", "lib-phrase-worth.mjs", " && !regions.ordinary?.has(h.name)", "", /^V3:/),
  M("[rv] the other end of a move is the place", "lib-phrase-worth.mjs", 'const farEnd = (at) => ["to", "from"]', 'const farEnd = (at) => false && ["to", "from"]', /^V5:/),
  M("[rv] renting to own is renting", "lib-phrase-worth.mjs", " && !holdsAny(have, e.judge.unless)", "", /^V6:/),
  M("[rv] the kind of home alone is no need", "lib-phrase-worth.mjs", "e.judge.only && said.length", "false && said.length", /^V9:/),
  M("[r1] the site list loses the date it was given", "site-towns.mjs", "at: at || day(", "at: day(", /^G1:/),
  M("[r2] a folder of towns is not known", "site-towns.mjs", "townFolders.has(dir)", "false", /^G5:/),
  M("[r2] a blog or team folder makes towns", "site-towns.mjs", "trailed.some((x) => NO_TOWN_FOLDER.test(x))", "false", /^G5:/),
  M("[r2] one town page makes a folder of towns", "site-towns.mjs", "n > names.size / 2", "n > 0", /^G5:/),
  M("[r2] the snapshot's folder names are not taken apart", "site-towns.mjs", 'split("__")', 'split("//")', /^G6:/),
  M("[r2] the step has no time limit of its own", "phrase-worth.mjs", "if (left <= 0) {", "if (false) {", /^E10:/),
  M("[r1] an empty list of towns is written", "site-towns.mjs", "if (!found.size) throw", "if (false) throw", /^G4:/),
];

process.exitCode = await main({ label: "PHRASE WORTH", scenarios, MUTANTS, scriptsDir, argv });
