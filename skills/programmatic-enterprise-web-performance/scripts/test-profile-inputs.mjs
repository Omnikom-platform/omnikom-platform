// Usage: node test-profile-inputs.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the profile input contract (INPUT-CONTRACT, K1): schemas/profile-inputs.json holds one row per fact the profile needs; profile-inputs.mjs
// validates the contract and a filled run (collected.json + answers.json); intake.mjs takes its list of needed fields from the contract rows
// (firstStep collect or intake, requiredAt intake). Fixtures use made-up names only: scripts/fixtures/profile-inputs/<route>/. No network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json"), FIX = path.join(here, "fixtures", "profile-inputs");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
const rd = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const OLD_NEED = ["name", "domain", "kind", "offer", "audience", "market.country", "market.language", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState"];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const pi = await import(pathToFileURL(path.join(dir, "profile-inputs.mjs")).href + "?" + Math.random());
  const intake = await import(pathToFileURL(path.join(dir, "intake.mjs")).href + "?" + Math.random());
  const c = rd(CONTRACT), rowsOf = (x) => x.rows.filter((r) => r.id);
  const clone = () => JSON.parse(JSON.stringify(c));
  const fx = (n) => ({ collected: rd(path.join(FIX, n, "collected.json")), answers: rd(path.join(FIX, n, "answers.json")) });
  const run = (n, tweak = (f) => f) => { const f = tweak(fx(n)); return pi.validateFixture(c, f.collected, f.answers, { step: "plan" }); };

  const v = pi.validateContract(c);
  check("contract: schemas/profile-inputs.json passes the validator", v.ok === true, JSON.stringify(v.errors));
  check("contract: every collector row names the collector part that fills it (writer)", rowsOf(c).filter((r) => r.who === "collector").every((r) => r.writer), "");
  check("contract: rows for the five no-site groups, the content fields and the intake need list are all there", ["proof.primary", "proof.second", "demand.searches", "content.about", "content.team", "content.services", "content.areas", "content.listings", "content.reviews", "content.photos", "content.logo", "leads.recipients", ...OLD_NEED].every((id) => rowsOf(c).some((r) => r.id === id)), "");
  check("contract: content rows carry a source order (old site, public profile, form, default or none)", rowsOf(c).filter((r) => r.group === "content").every((r) => r.sourceOrder?.join() === "old-site,public-profile,form,default-or-none"), "");

  const dropped = clone(); dropped.rows = dropped.rows.filter((r) => r.id !== "name");
  const e1 = pi.validateContract(dropped);
  check("floor: a contract with a required row dropped (name) is red, naming it", e1.ok === false && e1.errors.some((e) => /required row missing from the contract: name/.test(e)), JSON.stringify(e1.errors));

  const nowriter = clone(); delete nowriter.rows.find((r) => r.id === "phone").writer;
  const e2 = pi.validateContract(nowriter);
  check("writer: a collector row with no writer (phone) is red, naming it", e2.ok === false && e2.errors.some((e) => /collector row has no writer: phone/.test(e)), JSON.stringify(e2.errors));

  const dup = clone(); dup.rows.find((r) => r.id === "domain").aliases = ["workspace.name"];
  check("alias: an old name claimed by two rows is red", pi.validateContract(dup).errors.some((e) => /alias workspace.name/.test(e)), "");
  const am = pi.aliasMap(c);
  check("alias: the four shapes' names for one fact map to one id (businessName, workspace.name, public_name -> name; office_address -> address; settings.phone -> phone; general_email -> email)", am.businessName === "name" && am["workspace.name"] === "name" && am.public_name === "name" && am.office_address === "address" && am["settings.phone"] === "phone" && am.general_email === "email", JSON.stringify(am));

  for (const [n, ok] of [["with-site", true], ["no-site-gbp", true], ["no-site-two-proofs", true], ["no-site-one-proof", false]]) {
    const r = run(n);
    check("fixture " + n + ": " + (ok ? "passes at step plan" : "stops with required row missing: proof.second (not proven real)"), ok ? r.ok === true : r.ok === false && r.errors.length === 1 && /required row missing: proof.second/.test(r.errors[0]), JSON.stringify(r.errors));
  }
  const nb = run("no-site-two-proofs");
  check("fixture no-site-two-proofs: no Business Profile is a recorded result (state none), not a typed route", fx("no-site-two-proofs").collected.values["existing.businessProfile"]?.state === "none" && nb.ok, "");

  const bad = run("with-site", (f) => { f.collected.values["existing.socials"] = { state: "none", value: ["x"], source: { kind: "public-page", address: "a", capture: "c" }, date: "2026-12-03", by: "social" }; return f; });
  check("value: a value in state none (anything but read) is red", bad.ok === false && bad.errors.some((e) => /state "none" carries a value: existing.socials/.test(e)), JSON.stringify(bad.errors));
  const bad2 = run("with-site", (f) => { f.collected.values["existing.businessProfile"].state = "bogus"; return f; });
  check("value: a state outside the five is red", bad2.errors.some((e) => /unknown state "bogus"/.test(e)), JSON.stringify(bad2.errors));
  const pub = run("with-site", (f) => { f.answers.publishes = ["leads.recipients"]; return f; });
  check("private: a fixture that publishes a private row (leads.recipients) is red", pub.ok === false && pub.errors.some((e) => /private row published: leads.recipients/.test(e)), JSON.stringify(pub.errors));
  const pub2 = run("with-site", (f) => { f.answers.values.kind.private = true; return f; });
  check("private: a value marked private on a row with no private flag (kind) is red", pub2.ok === false && pub2.errors.some((e) => /private value on a row not flagged private: kind/.test(e)), JSON.stringify(pub2.errors));
  const wr = run("with-site", (f) => { f.collected.values["existing.businessProfile"].by = "someone-else"; return f; });
  check("writer: a collector value written by another part than the row's writer is red", wr.errors.some((e) => /written by someone-else, row writer is gbp-profile: existing.businessProfile/.test(e)), JSON.stringify(wr.errors));
  const conflict = run("with-site", (f) => { f.collected.values.kind = { ...f.answers.values.kind, value: "from-collector" }; return f; });
  check("personOwned: when a person and the collector disagree, the person's answer wins", conflict.resolved.kind.value === fx("with-site").answers.values.kind.value, JSON.stringify(conflict.resolved.kind));

  const noExtra = intake.assemble({}, { contract: c });
  check("intake: with the real contract the need list is the old hard-coded list, same order", noExtra.missing.join() === OLD_NEED.join(), noExtra.missing.join());
  const more = clone(); more.rows.push({ id: "extra.fact", group: "seed", type: "text", check: "present", who: "client", firstStep: "intake", requiredAt: ["intake", "plan"], routes: ["with-site", "no-site"] });
  check("intake: a row added to the contract is asked for (extra.fact)", intake.assemble({}, { contract: more }).missing.includes("extra.fact"), "");
  const less = clone(); less.rows = less.rows.filter((r) => r.id !== "audience");
  check("intake: a row taken out of the contract is no longer asked for (audience)", !intake.assemble({}, { contract: less }).missing.includes("audience"), "");
  return results;
}

const MUTANTS = [
  { name: "a dropped required row is not noticed", patches: [{ file: "profile-inputs.mjs", from: "for (const id of REQUIRED_IDS) if (!ids.has(id))", to: "for (const id of []) if (!ids.has(id))" }], expect: [/^floor:/] },
  { name: "a collector row may have no writer", patches: [{ file: "profile-inputs.mjs", from: 'if (r.who === "collector" && !r.writer) errors.push(', to: "if (false) errors.push(" }], expect: [/^writer: a collector row with no writer/] },
  { name: "a value in a state other than read is accepted", patches: [{ file: "profile-inputs.mjs", from: 'if (f.state !== "read" && f.value !== undefined) errors.push(', to: "if (false) errors.push(" }], expect: [/^value: a value in state none/] },
  { name: "a private row may be published", patches: [{ file: "profile-inputs.mjs", from: "if (rows[id]?.private) errors.push(", to: "if (false) errors.push(" }], expect: [/^private: a fixture that publishes a private row/] },
  { name: "a private value on an unflagged row is accepted", patches: [{ file: "profile-inputs.mjs", from: "if (f.private && !r.private) errors.push(", to: "if (false) errors.push(" }], expect: [/^private: a value marked private on a row with no private flag/] },
  { name: "a collector value may come from another part than the row's writer", patches: [{ file: "profile-inputs.mjs", from: "if (r.who === \"collector\" && f.by && f.by !== r.writer", to: "if (false && f.by !== r.writer" }], expect: [/^writer: a collector value written by another part/] },
  { name: "none counts as filled on every row", patches: [{ file: "profile-inputs.mjs", from: '(f.state === "none" && r.noneOk)', to: '(f.state === "none")' }], expect: [/^fixture no-site-one-proof/] },
  { name: "intake keeps its own list and ignores the contract", patches: [{ file: "intake.mjs", from: "const rows = intakeNeed(contract || loadContract()),", to: 'const rows = ["name", "domain", "kind", "offer", "audience", "market.country", "market.language", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState"].map((id) => ({ id, check: "any" })),' }], expect: [/^intake: a row added to the contract is asked for/, /^intake: with the real contract the need list/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-profile-inputs.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "PROFILE INPUTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
