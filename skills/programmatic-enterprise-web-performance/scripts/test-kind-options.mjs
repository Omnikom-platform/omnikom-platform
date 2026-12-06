// Usage: node test-kind-options.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the "kind" intake question (KIND-OPTIONS): its options come from the industry packs, not from a hand list. rowQuestion on the real kind row, with a temp packs
// folder (PEWP_INDUSTRIES_DIR) of invented packs: allOptions (every pack by name, then local-service), the 4 shown options (fact, optionsFirst, then by name, local-service 4th),
// the question line naming every pack, a new pack file appearing with no other edit, and an optionsFirst slug with no pack file skipped. Invented fixtures only; no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
const KIND = J(CONTRACT).rows.find((r) => r.id === "kind");
const PACKS = { "alpha-service": "Alpha service pack", "bravo-shop": "Bravo shop pack", "charlie-firm": "Charlie firm pack", "delta-co": "Delta company pack", "echo-works": "Echo works pack" };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const vals = (o) => (Array.isArray(o) ? o.map((x) => x.value) : o);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("kind-options"), ind = path.join(tmp, "industries");
  fs.mkdirSync(ind);
  // the folder is read at import: set it before the first import
  process.env.PEWP_INDUSTRIES_DIR = ind;
  for (const [slug, title] of Object.entries(PACKS)) W(path.join(ind, slug + ".json"), { slug, title });
  try {
    const pi = await import(pathToFileURL(path.join(dir, "profile-inputs.mjs")).href);
    const ask = (over = {}, facts = []) => { try { return pi.rowQuestion({ ...KIND, ...over }, { facts }); } catch (e) { return { error: e.message, options: null, allOptions: null, question: "" }; } };
    const withFact = (v) => [{ field: "kind", value: v }];
    const ALL = Object.keys(PACKS);
    const first = ["charlie-firm", "echo-works"];

    const q1 = ask();
    check("c1: allOptions holds every pack of the folder by name, then local-service last", same(vals(q1.allOptions), [...ALL, "local-service"]) && q1.allOptions.slice(0, 5).every((o) => o.label === o.value && o.description === PACKS[o.value]), JSON.stringify(q1.allOptions ?? q1.error));
    const q2 = ask({ optionsFirst: first });
    check("c2: with no fact the shown options are the optionsFirst packs, then packs by name, local-service 4th", same(vals(q2.options), ["charlie-firm", "echo-works", "alpha-service", "local-service"]), JSON.stringify(vals(q2.options) ?? q2.error));
    const q3 = ask({ optionsFirst: first }, withFact("zulu-kind")), q3b = ask({ optionsFirst: first }, withFact("echo-works"));
    check("c3: with a fact it is first, then the order of c2, local-service 4th; a fact equal to a pack is kept once", same(vals(q3.options), ["zulu-kind", "charlie-firm", "echo-works", "local-service"]) && same(vals(q3b.options), ["echo-works", "charlie-firm", "alpha-service", "local-service"]), JSON.stringify([vals(q3.options), vals(q3b.options)]));
    check("c4: the question line names every pack slug and no placeholder is left", ALL.every((s) => q1.question.includes(s)) && !q1.question.includes("{packs}") && q1.question.includes("local-service"), q1.question);
    W(path.join(ind, "foxtrot-lab.json"), { slug: "foxtrot-lab", title: "Foxtrot lab pack" });
    const q5 = ask();
    check("c5: a pack added to the folder appears in allOptions and in the line with no other edit", same(vals(q5.allOptions), [...ALL, "foxtrot-lab", "local-service"]) && q5.question.includes("foxtrot-lab"), JSON.stringify(vals(q5.allOptions) ?? q5.error));
    const q6 = ask();
    check("c6: a pack past the cut is in allOptions and not in the 4 shown options", q6.options?.length === 4 && q6.allOptions?.some((o) => o.value === "echo-works") && !q6.options.some((o) => o.value === "echo-works") && q6.options[3].value === "local-service", JSON.stringify(vals(q6.options) ?? q6.error));
    const q7 = ask({ optionsFirst: ["ghost-pack", "delta-co"] }), q7b = ask();
    check("c7: an optionsFirst slug with no pack file is skipped, never an error, never shown (the real row names three kinds)", !q7.error && same(vals(q7.options), ["delta-co", "alpha-service", "bravo-shop", "local-service"]) && same(KIND.optionsFirst, ["real-estate-agent", "cash-home-buyer", "editorial-media"]) && !q7b.error && same(vals(q7b.options), ["alpha-service", "bravo-shop", "charlie-firm", "local-service"]), JSON.stringify([q7.error, vals(q7.options), KIND.optionsFirst, vals(q7b.options)]));
  } finally { delete process.env.PEWP_INDUSTRIES_DIR; rmTmp(tmp); }
  return results;
}

const PI = "profile-inputs.mjs";
const MUTANTS = [
  { name: "allOptions puts local-service first", patches: [{ file: PI, from: "allOptions = [...packs, ...own];", to: "allOptions = [...own, ...packs];" }], expect: [/^c1:/] },
  { name: "optionsFirst does not order the shown options", patches: [{ file: PI, from: "...first, ...packs.filter((p) => !first.includes(p))", to: "...packs" }], expect: [/^c2:/] },
  { name: "a fact equal to a pack is shown twice", patches: [{ file: PI, from: ".filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);\n    options = [...lead", to: ".filter(() => true);\n    options = [...lead" }], expect: [/^c3:/] },
  { name: "the question line leaves the packs out", patches: [{ file: PI, from: '.split("{packs}").join(packs.map((p) => p.value).join(", "))', to: '.split("{packs}").join("")' }], expect: [/^c4:/] },
  { name: "the packs are read once and kept", patches: [{ file: PI, from: "const packs = readPacks(INDUSTRIES_DIR)", to: "const packs = (globalThis.__kindPacks ??= readPacks(INDUSTRIES_DIR))" }], expect: [/^c5:/] },
  { name: "the shown options are not cut", patches: [{ file: PI, from: "lead.slice(0, cap)", to: "lead.slice(0, 99)" }], expect: [/^c6:/] },
  { name: "an optionsFirst slug with no pack is not skipped", patches: [{ file: PI, from: ".filter(Boolean); // optionsFirst: a slug with no pack file is skipped", to: ".map((p) => p || { label: 'x', description: '', value: 'x' }); // optionsFirst" }], expect: [/^c7:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-kind-options.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "KIND OPTIONS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
