// Usage: node test-top-earner.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// "Which work earns you the most" (job INCOME-QUESTIONS): an optional question of intake that never blocks, stored in business.topEarner in the client's own words with who said it
// and when, and one line of the plan's summary. Nothing is taken from the site and no default is filled in. Every client here is invented; no network.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);

const QUESTION = "Which work earns you the most: which service, in which area, at what price range?";
const AREAS = "service" + "Area"; // the word itself is pinned by test-business-shape
const PAGE = '<!doctype html><html lang="en"><head><title>Invented Co</title></head><body><h1>Invented Co</h1><p>We sell luxury yachts in Farport for $9,000,000.</p></body></html>';
const answers = (o) => ({ name: o.name, domain: o.domain, kind: o.kind, offer: o.offer, services: o.services, audience: o.audience, market: { country: "US", language: "en" }, locations: [{ name: o.town, [AREAS]: o.served }], goals: ["leads"], competitors: [], brand: { constraints: [] }, existing: { searchConsole: false, site: null, businessProfile: null }, launchState: "planned" });
const REALTY = answers({ name: "Invented Homes Realty", domain: "homes.test", kind: "real-estate-agent", offer: "help selling and buying homes", services: ["home selling", "home buying"], audience: "home owners", town: "Elmford, CA", served: ["Oakton, CA"] });
const PLUMBER = answers({ name: "Invented Pipe Plumbing", domain: "pipes.test", kind: "local-service", offer: "plumbing repair for homes", services: ["drain cleaning", "water heater repair"], audience: "home owners", town: "Testville, TS", served: ["Sampleton, TS"] });
const owner = (value) => ({ value, answeredBy: "owner" });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("top-earner"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  let n = 0;
  const client = (base, topEarner) => {
    const folder = path.join(tmp, "c" + n++), pewp = path.join(folder, ".pewp");
    W(path.join(folder, "index.html"), PAGE);
    W(path.join(pewp, "intake-answers.json"), topEarner === undefined ? base : { ...base, topEarner });
    const go = async (...more) => {
      const r = await run("intake.mjs", [folder, "--cwd", tmp, ...more]);
      const bf = path.join(pewp, "business.json"), ff = path.join(pewp, "intake-facts.json");
      const facts = fs.existsSync(ff) ? J(ff) : null;
      return { r, b: fs.existsSync(bf) ? J(bf) : null, raw: fs.existsSync(bf) ? fs.readFileSync(bf, "utf8") : "", asked: facts?.questions?.find((q) => q.field === "topEarner") };
    };
    return { pewp, go };
  };
  const intake = (base, topEarner) => client(base, topEarner).go();
  const planLine = (topEarner) => {
    const pewp = path.join(tmp, "p" + n++, ".pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
    const b = J(path.join(pewp, "business.json"));
    if (topEarner) b.topEarner = topEarner;
    W(path.join(pewp, "business.json"), b);
    const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS], { encoding: "utf8", timeout: 120000 });
    const f = path.join(pewp, "plan", "summary.md");
    const lines = fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("What earns the most:")) : [];
    return lines.length === 1 ? lines[0] : lines.length + " line(s) " + r.status + " " + ((r.stdout || "") + (r.stderr || "")).slice(0, 300);
  };
  const got = (b) => JSON.stringify(b?.topEarner ?? null);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const parts = (t) => t && { service: t.service, area: t.area, priceRange: t.priceRange };
  try {
    // 1. no answer: asked with the optional questions, never blocking, nothing taken from the site
    let x = await intake(REALTY);
    check("ask: with no answer intake is complete (exit 0), the question is in the optional list word for word with an 'I do not know yet' option, and business.json has no topEarner (nothing from the site)",
      x.r.code === 0 && x.b && !("topEarner" in x.b) && x.asked?.optional === true && x.asked.question === QUESTION && x.asked.options.some((o) => o.label === "I do not know yet") && /OPTIONAL QUESTIONS \d/.test(x.r.so), x.r.code + " " + JSON.stringify(x.asked) + x.r.out.slice(-300));

    // 2. three parts, in the client's own words, with who and when
    const c = client(REALTY, owner({ service: "Home selling", area: "Oakton", priceRange: "$400,000 to $600,000" }));
    x = await c.go();
    check("store: the three parts are kept word for word in business.topEarner, said by the owner at a time, the provenance says owner, and it is not asked again",
      x.r.code === 0 && same(parts(x.b?.topEarner), { service: "Home selling", area: "Oakton", priceRange: "$400,000 to $600,000" }) && x.b.topEarner.by === "owner" && Number.isFinite(Date.parse(x.b.topEarner.at)) && x.b.provenance.topEarner === "owner" && !x.asked, x.r.code + " " + got(x.b) + JSON.stringify(x.b?.provenance));
    check("record: a service and a town the record knows are not marked", x.b?.topEarner && !("notInRecord" in x.b.topEarner), got(x.b));
    const y = await c.go();
    check("store: a second run keeps the same bytes of business.json (the time it was said does not move, so an approval holds)", y.raw !== "" && y.raw === x.raw, got(x.b) + " " + got(y.b));

    // 3. one part alone; a service and a town the record does not know are kept and marked
    x = await intake(PLUMBER, { service: "drain cleaning" });
    check("store: one part alone is enough, the other two stay empty, and a bare answer is stored as who said it is not stated", x.r.code === 0 && same(parts(x.b?.topEarner), { service: "drain cleaning", area: "", priceRange: "" }) && x.b.topEarner.by === "unstated", x.r.code + " " + got(x.b));
    x = await intake(PLUMBER, owner({ service: "pool building", area: "Farport", priceRange: "from $2,000" }));
    check("record: a service and a town the record does not know are kept and marked 'not in the record'", x.r.code === 0 && x.b?.topEarner?.service === "pool building" && x.b.topEarner.area === "Farport" && same(x.b.topEarner.notInRecord, ["service", "area"]), x.r.code + " " + got(x.b));

    // 4. I do not know yet; one typed line; a person entering it for the client
    x = await intake(PLUMBER, owner("I do not know yet"));
    check("unknown: 'I do not know yet' is kept as that, never as a service, and is not asked again", x.r.code === 0 && x.b?.topEarner?.unknown === true && x.b.topEarner.service === "" && !x.asked, x.r.code + " " + got(x.b));
    x = await intake(PLUMBER, owner("mostly heaters around town"));
    check("words: one typed line is kept as said, not split into parts", x.r.code === 0 && x.b?.topEarner?.said === "mostly heaters around town" && x.b.topEarner.service === "" && x.b.topEarner.area === "", x.r.code + " " + got(x.b));
    x = await intake(PLUMBER, { value: { service: "water heater repair" }, answeredBy: { by: "staff:TEST Person", delegatedBy: "owner", at: "2026-10-05T12:00:00.000Z" } });
    check("who: an answer a named person entered for the owner keeps that name and that time", x.r.code === 0 && x.b?.topEarner?.by === "staff:TEST Person" && x.b.topEarner.at === "2026-10-05T12:00:00.000Z", x.r.code + " " + got(x.b));
    const entered = x.b?.topEarner;
    const later = client(PLUMBER, { value: { service: "water heater repair" }, answeredBy: { by: "staff:TEST Person", delegatedBy: "owner", at: "2026-10-05T12:00:00.000Z" } }), laterFile = path.join(tmp, "later.json");
    W(laterFile, { topEarner: owner({ service: "drain cleaning" }) });
    x = await later.go("--answers", laterFile);
    check("who: when the client answers after staff did, the client is named, never the staff member and the old time", x.r.code === 0 && x.b?.topEarner?.service === "drain cleaning" && x.b.topEarner.by === "owner" && x.b.topEarner.at !== "2026-10-05T12:00:00.000Z", x.r.code + " " + got(x.b));

    // the town of an address is in the record, its street is not a town
    const street = { ...PLUMBER, locations: [{ ...PLUMBER.locations[0], name: "Main shop", address: "12 Farport Road, Millbrook, TS 12345" }] };
    x = await intake(street, owner({ area: "Farport" }));
    const town = await intake(street, owner({ area: "Millbrook" }));
    check("record: a town that is only a street name in the address is marked, the town of the address is not", same(x.b?.topEarner?.notInRecord, ["area"]) && town.b?.topEarner?.area === "Millbrook" && !("notInRecord" in town.b.topEarner), got(x.b) + got(town.b));

    // an answer in another shape is still an answer
    for (const [shape, value, said] of [["a list", ["drain cleaning", "Testville"], "drain cleaning, Testville"], ["other field names", { work: "drain cleaning" }, "drain cleaning"]]) {
      x = await intake(PLUMBER, owner(value));
      check("words: an answer given as " + shape + " is kept as said, never lost as not asked", x.r.code === 0 && x.b?.topEarner?.said === said && !x.asked, x.r.code + " " + got(x.b));
    }
    x = await intake(PLUMBER, owner({ service: "drain cleaning", priceRange: { from: "$200", to: "$900" } }));
    check("words: a price range given as two amounts is kept as words", x.b?.topEarner?.priceRange === "$200, $900", got(x.b));

    // 5. never from the site, never a default, and empty parts are no answer
    for (const stamp of ["site", "default"]) {
      x = await intake(PLUMBER, { value: stamp === "site" ? { service: "drain cleaning" } : "drain cleaning", answeredBy: stamp }); // in parts, and as one typed line
      check("guess: an answer stamped " + stamp + " is not the client's: not stored, still asked, never blocking", x.r.code === 0 && x.b && !("topEarner" in x.b) && x.asked?.optional === true, x.r.code + " " + got(x.b));
    }
    x = await intake(PLUMBER, { service: { value: "drain cleaning", answeredBy: "site" }, area: owner("Testville") });
    check("guess: a part from the site is dropped and the part the client said is kept", x.r.code === 0 && same(parts(x.b?.topEarner), { service: "", area: "Testville", priceRange: "" }) && x.b.topEarner.by === "owner", x.r.code + " " + got(x.b));
    x = await intake(PLUMBER, owner({ service: "", area: " ", priceRange: "" }));
    check("empty: three empty parts are no answer: not stored, still asked, never blocking", x.r.code === 0 && x.b && !("topEarner" in x.b) && x.asked?.optional === true, x.r.code + " " + got(x.b));

    // 6. the plan's summary, word for word
    const line = (t) => planLine(t);
    let s = line(null);
    check("plan: with no answer the summary says 'What earns the most: not asked yet'", s === "What earns the most: not asked yet", s);
    s = line({ service: "home staging", area: "Elmford", priceRange: "$400,000 to $600,000", notInRecord: ["service"], by: "owner", at: "2026-10-05T12:00:00.000Z" });
    check("plan: with an answer the summary gives the three parts, the mark, who said it and when", s === "What earns the most: service home staging (not in the record); area Elmford; price range $400,000 to $600,000 (said by the client, 2026-10-05)", s);
    s = line(entered);
    check("plan: a part nobody said reads 'not said', and an answer entered for the client names the person", s === "What earns the most: service water heater repair; area not said; price range not said (entered for the client by staff:TEST Person, 2026-10-05)", s);
    s = line({ service: "", area: "", priceRange: "", unknown: true, by: "owner", at: "2026-10-05T12:00:00.000Z" });
    check("plan: 'I do not know yet' reads as not known, not as not asked", s === "What earns the most: the client does not know yet (said by the client, 2026-10-05)", s);
    s = line({ service: "", area: "", priceRange: "", said: "mostly heaters\naround town", by: "unstated", at: "2026-10-05T12:00:00.000Z" });
    check("plan: typed words are quoted on one line, said to be unchecked, and an answer with no name says so", s === "What earns the most: \"mostly heaters around town\" (as typed, not checked against the record) (who said it is not recorded, 2026-10-05)", s);

    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("top earner: nothing in this suite left the machine (network guard log empty)", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const IN = "intake.mjs";
const MUTANTS = [
  { name: "the question is not asked", patches: [{ file: IN, from: '...(business.topEarner ? [] : ["topEarner"])', to: "" }], expect: [/^ask:/] },
  { name: "a site or default answer is kept", patches: [{ file: IN, from: 'if (guessed("topEarner")) delete cand.topEarner;', to: 'if (false) delete cand.topEarner;' }], expect: [/^guess: an answer stamped default/] },
  { name: "the time moves on every run", patches: [{ file: IN, from: "at: d?.at || (same ? before.at : iso())", to: "at: iso()" }], expect: [/^store: a second run/] },
  { name: "nothing is marked as not in the record", patches: [{ file: IN, from: "return miss.length ? { ...t, notInRecord: miss } : t;", to: "return t;" }], expect: [/^record: a service and a town the record does not know/] },
  { name: "I do not know yet is taken as words", patches: [{ file: IN, from: "return { ...t, unknown: true };", to: "return { ...t, said };" }], expect: [/^unknown:/] },
  { name: "review: a site part is kept", patches: [{ file: IN, from: "!guessed(`topEarner.${k}`)", to: "true" }], expect: [/^guess: a part from the site/] },
  { name: "review: staff is named after the client answered", patches: [{ file: IN, from: 'mine.filter((k) => answerProv[k] === "delegated").map(', to: "mine.map(" }], expect: [/^who: when the client answers after staff/] },
  { name: "review: a street counts as a town", patches: [{ file: IN, from: "address: townOf(l.address)", to: "address: l.address" }], expect: [/^record: a town that is only a street/] },
  { name: "review: another shape is lost", patches: [{ file: IN, from: "return saidIn(answer) ? { ...t, said: saidIn(answer) } : null;", to: "return null;" }], expect: [/^words: an answer given as a list/, /^words: an answer given as other field names/] },
  { name: "review: typed words are not said to be unchecked", patches: [{ file: "plan-site.mjs", from: " (as typed, not checked against the record)", to: "" }], expect: [/^plan: typed words/] },
  { name: "the summary leaves out who said it", patches: [{ file: "plan-site.mjs", from: '"said by the client"', to: '""' }], expect: [/^plan: with an answer/] },
  { name: "the summary always says not asked", patches: [{ file: "plan-site.mjs", from: '!t ? "not asked yet"', to: 't !== 0 ? "not asked yet"' }], expect: [/^plan: with an answer/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-top-earner.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "TOP EARNER", scenarios, MUTANTS, scriptsDir, argv: A }));
}
