// Usage: node test-profile-inputs.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the profile input list (BETA-POSITION B2): schemas/profile-inputs.json holds one row per answer intake asks (15 need rows, 4 optional) and per answer of the business
// position (industry, type, site, reach, states, cities, serves, shows address, licence states, country, language, places), each with the question text the person sees. profile-inputs.mjs
// loads and validates it (a bad check name names the row), holds the one answer rule (a person's answer beats the collector's) and reads the options of "type of business" from the
// industry's own rules file. Fixtures: invented industry files made in a temp folder. No network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
const rd = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const NEED = ["name", "domain", "kind", "offer", "audience", "market.country", "market.language", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState"];
const OPTIONAL = ["vocabulary", "notOffer", "related", "topEarner"];
const POSITION = ["position.industry", "position.type", "position.site", "position.profile", "position.reach", "position.states", "position.cities", "position.serves", "position.showsAddress", "position.licenceStates", "position.country", "position.language", "position.place"];
// the 26 ids of the old list that no code read (review-input-contract section 4): none of them may come back
const REMOVED = ["profile.pick", "market.scope", "brand.look", "offer.details", "leads.recipients", "legal.facts", "access.domain", "access.searchConsole", "proof.primary", "proof.second", "proof.licence", "proof.registry", "proof.napMatch", "proof.verifiedBy", "demand.searches", "demand.rivals", "demand.localPack", "demand.aiAnswers", "content.about", "content.team", "content.services", "content.areas", "content.listings", "content.reviews", "content.photos", "content.logo"];
// question texts of SHAPE.md (scenario menu), word for word: the step cell of steps 1 to 5 and the question column of 4a to 4g
const TEXT = {
  "position.industry": ["Pick the industry from our list"],
  "position.type": ["Pick the type of business"],
  "position.site": ["Pick \"has a site\" and paste the link, or pick \"has no site\""],
  "position.profile": ["Does it have a Google business profile?"],
  "position.reach": ["How far does it sell?", "Pick \"local\" or \"not local\". For \"not local\": pick from a list (one state, several states, the whole country, online only) or type a custom value"],
  "position.states": ["Which states? (for one state or several states)"],
  "position.cities": ["Which cities stand for the area? (for every reach wider than local)"],
  "position.serves": ["How does it serve customers? (more than one allowed)"],
  "position.showsAddress": ["Does it show its address to the public?"],
  "position.licenceStates": ["In which states does it hold a licence? (only for an industry that needs one)"],
  "position.country": ["Country and language"],
  "position.language": ["Country and language"],
  "position.place": ["For \"local\": add each place the business has or serves. A place is a city and a state, marked as a branch with an address or as a city served. Add as many as the business has, in one state or more", "Answer \"is this the right one?\" with yes, no, or \"has none\". With no site, or none found: paste a link or pick \"has none\""],
};

const STAFF_KEYS = ["question", "noLinkReason", "noneFoundAnswer", "notConfirmed", "waitingOne", "waitingMany", "waitingGeneral"];
// the staff words must be plain: no tool id, no NEEDS-INPUT, no code name with a dot or underscore, no "type"/"paste" instruction
const staffProblems = (s) => {
  if (!s || typeof s !== "object" || Array.isArray(s)) return ["no staff object"];
  const p = [];
  for (const k of Object.keys(s)) if (!STAFF_KEYS.includes(k)) p.push("unknown key " + k);
  for (const k of STAFF_KEYS) {
    const v = s[k];
    if (typeof v !== "string" || !v.trim()) { p.push("missing or empty " + k); continue; }
    if (/confirm-profile|NEEDS-INPUT|\w[._]\w|\b(type|paste)\b/i.test(v)) p.push("not plain: " + k);
    const n = v.split("{count}").length - 1;
    if (n !== (k === "waitingMany" ? 1 : 0)) p.push("{count} used " + n + " times in " + k);
  }
  return p;
};

async function scenarios(dir) {
  const results = [], check = checker(results);
  const pi = await import(pathToFileURL(path.join(dir, "profile-inputs.mjs")).href + "?" + Math.random());
  const c = rd(CONTRACT), clone = () => JSON.parse(JSON.stringify(c)), rowsOf = (x) => x.rows.filter((r) => r.id), row = (id) => rowsOf(c).find((r) => r.id === id);
  const tmp = mkTmp("profile-inputs");
  try {
    const v = pi.validateContract(c);
    check("list: schemas/profile-inputs.json passes the validator", v.ok === true && rowsOf(c).length > 0, JSON.stringify(v.errors));
    const ids = rowsOf(c).map((r) => r.id);
    check("list: the 15 intake need rows, the 4 optional rows and the 13 position rows are all there, and nothing else (" + ids.length + " rows)", [...NEED, ...OPTIONAL, ...POSITION].every((i) => ids.includes(i)) && ids.length === NEED.length + OPTIONAL.length + POSITION.length, ids.join());
    check("list: none of the 26 rows no code read is in the list", REMOVED.every((i) => !ids.includes(i)), ids.filter((i) => REMOVED.includes(i)).join());
    check("list: intakeNeed gives the 15 need rows in the order intake asks them", pi.intakeNeed(c).map((r) => r.id).join() === NEED.join(), pi.intakeNeed(c).map((r) => r.id).join());
    const bad = POSITION.filter((id) => { const q = row(id)?.question; return !q || !TEXT[id].every((t) => JSON.stringify(q).includes(JSON.stringify(t).slice(1, -1))); });
    check("texts: each position row holds the question text of SHAPE.md word for word (steps 1 to 5, 4a to 4g)", bad.length === 0, "wrong or missing: " + bad.join());
    check("texts: every row that is asked (need, optional, position) has a question text", [...NEED, ...OPTIONAL, ...POSITION].every((id) => String(row(id)?.question?.question || "").trim()), "");

    const sp = staffProblems(row("position.place")?.question?.staff);
    check("staff: position.place question.staff holds the seven words, each a plain sentence, {count} only in waitingMany", sp.length === 0, sp.join("; "));
    const nostaff = clone(); rowsOf(nostaff).find((r) => r.id === "position.place").question.staff = Object.fromEntries(STAFF_KEYS.filter((k) => k !== "waitingOne").map((k) => [k, "A plain sentence."]));
    const e4 = pi.validateContract(nostaff);
    check("staff: a list whose staff object lacks a key (waitingOne) is red, naming it", e4.ok === false && e4.errors.some((e) => /waitingOne/.test(e)), JSON.stringify(e4.errors));

    const rw = (x, id) => x.rows.find((r) => r.id === id) || (x.rows.push({ id }), x.rows.at(-1));
    const nocheck = clone(); rw(nocheck, "audience").check = "banana";
    const e1 = pi.validateContract(nocheck);
    check("load: a row with a check name that does not exist is red, naming the row and the check", e1.ok === false && e1.errors.some((e) => /audience/.test(e) && /banana/.test(e)), JSON.stringify(e1.errors));
    const badFile = path.join(tmp, "bad.json"); fs.writeFileSync(badFile, JSON.stringify(nocheck));
    let thrown = ""; try { pi.loadContract(badFile); } catch (e) { thrown = String(e.message); }
    check("load: loadContract stops on a bad row at load time, the message names the row (audience)", /audience/.test(thrown) && /banana/.test(thrown), thrown);
    const dropped = clone(); dropped.rows = dropped.rows.filter((r) => r.id !== "position.site");
    const e2 = pi.validateContract(dropped);
    check("floor: a list with a required row dropped (position.site) is red, naming it", e2.ok === false && e2.errors.some((e) => /position\.site/.test(e)), JSON.stringify(e2.errors));
    const noprof = clone(); noprof.rows = noprof.rows.filter((r) => r.id !== "position.profile");
    const e5 = pi.validateContract(noprof);
    check("floor: a list with the position.profile row dropped is red, naming it (the wizard and migration 69 write it)", e5.ok === false && e5.errors.some((e) => /position\.profile/.test(e)), JSON.stringify(e5.errors));
    const pc = row("position.profile")?.check, okOf = (v) => !!pi.CHECKS[pc] && pi.CHECKS[pc](v, row("position.profile"));
    check("read: position.profile accepts none, unknown and a link, and refuses other words (what the wizard saves)", okOf("none") && okOf("unknown") && okOf("https://maps.app.goo.gl/test") && !okOf("maybe") && !okOf(""), String(pc));
    const notext = clone(); delete rw(notext, "domain").question;
    const e3 = pi.validateContract(notext);
    check("text: a required row with no question text is red, naming it (domain)", e3.ok === false && e3.errors.some((e) => /domain/.test(e) && /question/.test(e)), JSON.stringify(e3.errors));
    const dupe = clone(); dupe.rows.push({ ...rw(dupe, "name") });
    check("floor: a row id twice is red", pi.validateContract(dupe).errors.some((e) => /duplicate/.test(e) && /name/.test(e)), "");

    const nm = row("name") || {}, col = row("existing.businessProfile") || {};
    const p1 = pi.pickAnswer(col, { person: "https://x.test/p", collector: "none" });
    check("answer rule: for a row the collector fills, a person's answer wins over the collector's value", p1.value === "https://x.test/p" && p1.by === "person", JSON.stringify(p1));
    const p2 = pi.pickAnswer(nm, { person: undefined, collector: "Invented Co" });
    check("answer rule: with no person's answer the collector's value stands, said to be the collector's", p2.value === "Invented Co" && p2.by === "collector", JSON.stringify(p2));
    const p3 = pi.pickAnswer(nm, { person: undefined, collector: undefined });
    check("answer rule: with neither there is no answer (value undefined, by null)", p3.value === undefined && p3.by === null, JSON.stringify(p3));
    const p4 = pi.pickAnswer(row("kind") || {}, { person: null, collector: "lender" });
    check("answer rule: a person's answer null (not decided) is still an answer and wins", p4.value === null && p4.by === "person", JSON.stringify(p4));
    // intake's rule is the truth (HEAD 13:44): which answer counts as empty depends on the field, and only a collector value that is there (truthy) is taken
    const p5 = pi.pickAnswer(nm, { person: "", collector: "Invented Co" }), p6 = pi.pickAnswer(row("market.country") || {}, { person: null, collector: "US" });
    check("answer rule: for name, domain, market, locations and launchState an empty answer (\"\", null) lets the collector's value in", p5.value === "Invented Co" && p5.by === "collector" && p6.value === "US" && p6.by === "collector", JSON.stringify([p5, p6]));
    const p7 = pi.pickAnswer(row("locations") || {}, { person: [], collector: [{ name: "Invented, CA" }] }), p8 = pi.pickAnswer({ id: "existing.socials" }, { person: [], collector: ["https://www.facebook.com/invented"] });
    check("answer rule: a locations answer [] is an answer; a socials answer [] is empty and the collector's list comes in", Array.isArray(p7.value) && !p7.value.length && p7.by === "person" && p8.by === "collector" && p8.value?.[0] === "https://www.facebook.com/invented", JSON.stringify([p7, p8]));
    const p9 = pi.pickAnswer(col, { person: null, collector: "https://maps.app.goo.gl/x" }), p10 = pi.pickAnswer(row("existing.site") || {}, { person: null, collector: "https://x.test/" });
    check("answer rule: for existing.businessProfile and existing.site only no answer at all is empty: null (none) wins over the collector", p9.value === null && p9.by === "person" && p10.value === null && p10.by === "person", JSON.stringify([p9, p10]));
    const p11 = pi.pickAnswer(nm, { person: undefined, collector: "" }), p12 = pi.pickAnswer(col, { person: undefined, collector: null });
    check("answer rule: a collector value that is empty (\"\", null) is not taken: no answer", p11.by === null && p11.value === undefined && p12.by === null && p12.value === undefined, JSON.stringify([p11, p12]));

    const ind = path.join(tmp, "industries"); fs.mkdirSync(ind);
    fs.writeFileSync(path.join(ind, "invented-bakery.json"), JSON.stringify({ name: "invented-bakery", types: ["bread bakery", "cake studio", "cafe bakery"] }));
    fs.writeFileSync(path.join(ind, "invented-notypes.json"), JSON.stringify({ name: "invented-notypes" }));
    fs.writeFileSync(path.join(ind, "invented-empty.json"), JSON.stringify({ name: "invented-empty", types: [] }));
    const t1 = pi.typeOptions("invented-bakery", ind);
    check("type: the options of 'type of business' are the types list of the industry's own file", t1.ok === true && t1.options?.join() === "bread bakery,cake studio,cafe bakery", JSON.stringify(t1));
    const t2 = pi.typeOptions("invented-notypes", ind), t3 = pi.typeOptions("invented-empty", ind);
    check("type: an industry file with no types list (or an empty one) answers 'not decided yet', no options, never a guess", t2.ok === true && t2.options === null && t2.note === "not decided yet" && t3.options === null && t3.note === "not decided yet", JSON.stringify([t2, t3]));
    const t4 = pi.typeOptions("no-such-industry", ind);
    check("type: an industry with no rules file is refused, naming the file", t4.ok === false && /no-such-industry\.json/.test(t4.error || ""), JSON.stringify(t4));
    fs.writeFileSync(path.join(tmp, "invented-bakery.json"), JSON.stringify({ types: ["outside"] })); // a path name would read this file, one folder above
    const t5 = pi.typeOptions("../invented-bakery", ind);
    check("type: an industry name that is a path is refused", t5.ok === false, JSON.stringify(t5));
    check("type: the type row says where its options come from (rules/industries/<industry>.json#types)", row("position.type")?.optionsFrom === "rules/industries/<industry>.json#types", String(row("position.type")?.optionsFrom));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "a missing staff word is not noticed", patches: [{ file: "profile-inputs.mjs", from: "if (!String(r.question?.staff?.[k] || \"\").trim()) errors.push(", to: "if (false) errors.push(" }], expect: [/^staff: a list whose staff object lacks a key/] },
  { name: "a dropped required row is not noticed", patches: [{ file: "profile-inputs.mjs", from: "for (const id of REQUIRED_IDS) if (!ids.has(id))", to: "for (const id of []) if (!ids.has(id))" }], expect: [/^floor: a list with a required row dropped/] },
  { name: "a bad check name is not named", patches: [{ file: "profile-inputs.mjs", from: "if (!(r.check in CHECKS)) errors.push(", to: "if (false) errors.push(" }], expect: [/^load:/] },
  { name: "a required row with no question text is accepted", patches: [{ file: "profile-inputs.mjs", from: "if (asked && !String(r.question?.question || \"\").trim()) errors.push(", to: "if (false) errors.push(" }], expect: [/^text: a required row with no question text/] },
  { name: "a row id twice is accepted", patches: [{ file: "profile-inputs.mjs", from: "if (ids.has(r.id)) errors.push(", to: "if (false) errors.push(" }], expect: [/^floor: a row id twice/] },
  { name: "the collector's value beats a person's answer", patches: [{ file: "profile-inputs.mjs", from: "if (!isEmpty(person, how)) return", to: "if (!isEmpty(person, how) && !collector) return" }], expect: [/^answer rule: for a row the collector fills/, /^answer rule: a person's answer null/] },
  { name: "an industry with no types list gets a guessed list", patches: [{ file: "profile-inputs.mjs", from: "if (!Array.isArray(types) || !types.length) return { ok: true, options: null, note: \"not decided yet\" };", to: "if (!Array.isArray(types) || !types.length) return { ok: true, options: [\"other\"], note: \"guess\" };" }], expect: [/^type: an industry file with no types list/] },
  { name: "an industry name that is a path is read", patches: [{ file: "profile-inputs.mjs", from: "if (!/^[a-z0-9][a-z0-9-]*$/.test(String(industry)))", to: "if (false)" }], expect: [/^type: an industry name that is a path/] },
  { name: "a missing industry file is read as no list", patches: [{ file: "profile-inputs.mjs", from: "if (!fs.existsSync(f)) return { ok: false, error: \"no rules/", to: "if (!fs.existsSync(f)) return { ok: true, options: null, error: \"no rules/" }], expect: [/^type: an industry with no rules file/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-profile-inputs.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "PROFILE INPUTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
