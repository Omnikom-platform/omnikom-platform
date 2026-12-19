// Usage: node test-orphan-1748.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the small behaviour changes merged with orphan-1748 that no other test pins: the places a business serves when no location lists a service area
// (research-lib.mjs placesOf, and local-grid.mjs cityList that reads it), the plan row that names the pages to build from the run's own phrases
// (analysis-copy.mjs phrasedFix, with fixByPhrases in client-copy/fixes.json), and the "need" kind of search (lib-phrase-sheet.mjs NEED_WORDS, read by
// research-seeds.mjs kindGapsOf and phrases-check.mjs). Made-up businesses only; no network, no browser, no model. Mutants: a fault patched into a copy
// of the scripts must turn the named case red. Exit 0 = every assertion passed and every mutant was caught.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const J = (x) => JSON.stringify(x);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("orphan1748");
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
  try {
    const { placesOf } = await imp("research-lib.mjs"), { cityList } = await imp("local-grid.mjs");
    const loc = (...names) => ({ locations: names.map((name) => ({ name })) });

    // ---- places: a service area wins; with none, the locations' own names that are real places ----
    check("places: no service area anywhere: the places are the locations' own names, in order, each once (Tracy, CA / Manteca, CA)", J(placesOf(loc("Tracy, CA", "Manteca, CA", " Tracy, CA "))) === J(["Tracy, CA", "Manteca, CA"]), J(placesOf(loc("Tracy, CA", "Manteca, CA", " Tracy, CA "))));
    check("places: a service area that exists wins over the location names (trimmed, each once), the names are then not added", J(placesOf({ locations: [{ name: "Head Office, CA", serviceArea: ["Tracy, CA", " Lodi, CA "] }, { name: "Other, CA", serviceArea: ["Tracy, CA"] }] })) === J(["Tracy, CA", "Lodi, CA"]), J(placesOf({ locations: [{ name: "Head Office, CA", serviceArea: ["Tracy, CA", " Lodi, CA "] }, { name: "Other, CA", serviceArea: ["Tracy, CA"] }] })));
    const noisy = loc("California, New York and Florida", "Tracy; Manteca", "Oak & Pine", "A, B, C", "United States", "nationwide", "Remote", "", "Lodi, CA");
    check("places: a location name that is a label (several places, 'and', '&', ';') or a national word (United States, nationwide, remote) or empty is never a place; only 'Lodi, CA' is", J(placesOf(noisy)) === J(["Lodi, CA"]), J(placesOf(noisy)));
    check("places: no locations, none named, or no business gives an empty list, never a throw", J(placesOf({})) === "[]" && J(placesOf(null)) === "[]" && J(placesOf({ locations: [{}, { name: null }] })) === "[]", J([placesOf({}), placesOf(null)]));
    check("places: local-grid cityList is the same list (names when no service area, the service area when there is one)", J(cityList(loc("Tracy, CA", "Manteca, CA"))) === J(["Tracy, CA", "Manteca, CA"]) && J(cityList({ locations: [{ name: "Head Office, CA", serviceArea: ["Lodi, CA"] }] })) === J(["Lodi, CA"]), J(cityList(loc("Tracy, CA", "Manteca, CA"))));

    // ---- the plan row that names the pages to build ----
    const { phrasedFix } = await imp("analysis-copy.mjs");
    const TPL = "Build {audiences} for each of your towns: {towns}.";
    const pewp = (name, phrases, business) => { const d = path.join(tmp, name); fs.mkdirSync(d, { recursive: true }); if (phrases !== undefined) W(path.join(d, "phrases.json"), phrases); if (business !== undefined) W(path.join(d, "business.json"), business); return d; };
    const q = (audience, place, extra = {}) => ({ kind: "query", audience, place, phrase: "x", ...extra });
    const AUD = ["Buyers who want a home near the river", "Sellers ready to list this year"];
    let p = pewp("p1", { lines: [q("buyer", "Tracy, CA"), q("seller", "Tracy, CA"), q("buyer", "Manteca, CA"), q("brand", "Ignored, ZZ"), q("recruit", "Nowhere, ZZ"), { kind: "brand", audience: "buyer", place: "Hidden, ZZ" }] }, { audiences: AUD });
    check("phrased fix: the audiences of the phrase lines (singular label word from business.json) and their towns fill the template; the brand and recruit audiences and lines of another kind add nothing", phrasedFix(TPL, p) === "Build a buyer page and a seller page for each of your towns: Tracy, CA and Manteca, CA.", J(phrasedFix(TPL, p)));
    p = pewp("p2", { lines: [q("buyer", "Tracy, CA"), q("buyer", "Lodi, CA"), q("buyer", "Galt, CA")] }, { audiences: AUD });
    check("phrased fix: one audience is 'a buyer page', three towns are joined 'A, B and C'", phrasedFix(TPL, p) === "Build a buyer page for each of your towns: Tracy, CA, Lodi, CA and Galt, CA.", J(phrasedFix(TPL, p)));
    p = pewp("p3", { lines: [q("buyer", "Tracy, CA"), q("investor", "Tracy, CA")] }, { audiences: AUD });
    check("phrased fix: an audience with no label word in business.json (investor) gives null: the plan keeps the plain fix, nothing is guessed", phrasedFix(TPL, p) === null, J(phrasedFix(TPL, p)));
    check("phrased fix: no phrases.json, no business.json, lines or audiences that are not lists, no town, or no audience give null", phrasedFix(TPL, pewp("p4", undefined, { audiences: AUD })) === null && phrasedFix(TPL, pewp("p5", { lines: [q("buyer", "Tracy, CA")] }, undefined)) === null && phrasedFix(TPL, pewp("p6", { lines: "x" }, { audiences: AUD })) === null && phrasedFix(TPL, pewp("p7", { lines: [q("buyer", "Tracy, CA")] }, { audiences: "buyers" })) === null && phrasedFix(TPL, pewp("p8", { lines: [{ kind: "query", audience: "buyer" }] }, { audiences: AUD })) === null && phrasedFix(TPL, pewp("p9", { lines: [{ kind: "query", place: "Tracy, CA" }] }, { audiences: AUD })) === null, "");
    const fx = JSON.parse(fs.readFileSync(path.join(SKILL, "client-copy", "fixes.json"), "utf8")), op = fx.find((f) => f.id === "other-pages");
    check("phrased fix: the 'other-pages' row of client-copy/fixes.json carries fixByPhrases with both {audiences} and {towns}, beside its plain fix", op && typeof op.fixByPhrases === "string" && op.fixByPhrases.includes("{audiences}") && op.fixByPhrases.includes("{towns}") && typeof op.fix === "string" && !op.fix.includes("{"), J(op));

    // ---- the need kind of search ----
    const { kindGapsOf } = await imp("research-seeds.mjs"), { NEED_WORDS } = await imp("lib-phrase-sheet.mjs");
    const qs = (...t) => t.map((query) => ({ query }));
    const GAP = (n) => ({ need: "none of the " + n + " seed phrases asks a need (need, how to, help, fix, repair, emergency, problem, where can i)" });
    check("need gap: seed phrases that ask no need are one stated gap, with the count and the words (3 phrases)", J(kindGapsOf(qs("best plumber in Tracy", "plumber near me", "Birchwood Plumbing reviews"))) === J(GAP(3)), J(kindGapsOf(qs("best plumber in Tracy", "plumber near me", "Birchwood Plumbing reviews"))));
    check("need gap: one phrase with a need word (emergency, how to, FIX, where can i) is no gap, upper case too; 'needle' and 'helpful' are not need words", J(kindGapsOf(qs("a", "emergency plumber Tracy"))) === "{}" && J(kindGapsOf(qs("how to fix a leak"))) === "{}" && J(kindGapsOf(qs("FIX my roof"))) === "{}" && J(kindGapsOf(qs("where can i find a plumber"))) === "{}" && J(kindGapsOf(qs("needle sharpening", "helpful plumber"))) === J(GAP(2)), "");
    check("need gap: no seed phrases at all is no gap (nothing was asked, nothing is stated)", J(kindGapsOf([])) === "{}" && J(kindGapsOf(undefined)) === "{}", "");
    const words = ["need", "needs", "fix", "repair", "emergency", "help", "how to", "how do i", "problem", "where can i"];
    check("need words: NEED_WORDS matches each of the ten words as a whole word and not inside another word", words.every((w) => NEED_WORDS.test("a " + w + " today")) && !NEED_WORDS.test("needle") && !NEED_WORDS.test("fixture") && !NEED_WORDS.test("unhelpful") && !NEED_WORDS.test("kneed") && !NEED_WORDS.test("prefix up"), words.filter((w) => !NEED_WORDS.test("a " + w + " today")).join());
    const pc = fs.readFileSync(path.join(dir, "phrases-check.mjs"), "utf8");
    check("need words: phrases-check.mjs reads the same NEED_WORDS for its 'need' kind (one home): imported from lib-phrase-sheet.mjs and set as KIND_WORDS.need, no second word list", /import \{[^}]*\bNEED_WORDS\b[^}]*\} from "\.\/lib-phrase-sheet\.mjs"/.test(pc) && /\bneed: NEED_WORDS\b/.test(pc), "");
  } finally { rmTmp(tmp); }
  return results;
}

const RL = "research-lib.mjs";
const MUTANTS = [
  { name: "places: no fallback to the location names", patches: [{ file: RL, from: "return own.length ? own : [...new Set(", to: "return own.length ? own : [] || [...new Set(" }], expect: [/^places: no service area anywhere/, /^places: a location name that is a label/, /^places: local-grid cityList/] },
  { name: "places: a label name is a place", patches: [{ file: RL, from: "n && !isPlaceLabel(n) && !isNationalPlace(n)", to: "n && !isNationalPlace(n)" }], expect: [/^places: a location name that is a label/] },
  { name: "places: a national word is a place", patches: [{ file: RL, from: "n && !isPlaceLabel(n) && !isNationalPlace(n)", to: "n && !isPlaceLabel(n)" }], expect: [/^places: a location name that is a label/] },
  { name: "places: the names are added to the service area", patches: [{ file: RL, from: "return own.length ? own : [...new Set(", to: "return [...own, ...new Set(" }], expect: [/^places: a service area that exists wins/] },
  { name: "places: cityList reads the service area only", patches: [{ file: "local-grid.mjs", from: "return placesOf(business);", to: "return (business?.locations || []).flatMap((l) => l?.serviceArea || []);" }], expect: [/^places: local-grid cityList/] },
  { name: "phrased fix: the brand audience is a town source", patches: [{ file: "analysis-copy.mjs", from: "/^(brand|recruit)$/i.test(l.audience.trim())", to: "/^(recruit)$/i.test(l.audience.trim())" }], expect: [/^phrased fix: the audiences of the phrase lines/] },
  { name: "phrased fix: a line of another kind counts", patches: [{ file: "analysis-copy.mjs", from: 'l.kind !== "query" ||', to: "" }], expect: [/^phrased fix: the audiences of the phrase lines/] },
  { name: "phrased fix: a missing label word is passed over", patches: [{ file: "analysis-copy.mjs", from: "if (words.some((w) => !w)) return null;", to: "" }], expect: [/^phrased fix: an audience with no label word/] },
  { name: "phrased fix: no town is no problem", patches: [{ file: "analysis-copy.mjs", from: "if (!keys.length || !towns.length) return null;", to: "if (!keys.length) return null;" }], expect: [/^phrased fix: no phrases.json/] },
  { name: "phrased fix: the label word keeps its plural", patches: [{ file: "analysis-copy.mjs", from: "return m[0].replace(/s$/, \"\");", to: "return m[0];" }], expect: [/^phrased fix: the audiences of the phrase lines/, /^phrased fix: one audience/] },
  { name: "phrased fix: the towns are not joined with 'and'", patches: [{ file: "analysis-copy.mjs", from: "xs.slice(0, -1).join(\", \") + \" and \" + xs[xs.length - 1]", to: "xs.join(\", \")" }], expect: [/^phrased fix: the audiences of the phrase lines/, /^phrased fix: one audience/] },
  { name: "need gap: the gap is not stated", patches: [{ file: "research-seeds.mjs", from: "return n && !queries.some(", to: "return false && !queries.some(" }], expect: [/^need gap: seed phrases that ask no need/, /^need gap: one phrase/] },
  { name: "need gap: a phrase with a need word is still a gap", patches: [{ file: "research-seeds.mjs", from: "!queries.some((q) => NEED_WORDS.test(String(q.query).toLowerCase()))", to: "true" }], expect: [/^need gap: one phrase/] },
  { name: "need gap: the count is left out", patches: [{ file: "research-seeds.mjs", from: "\"none of the \" + n + \" seed phrases", to: "\"none of the seed phrases" }], expect: [/^need gap: seed phrases that ask no need/, /^need gap: one phrase/] },
  { name: "need words: emergency is no need word", patches: [{ file: "lib-phrase-sheet.mjs", from: "|emergency|", to: "|" }], expect: [/^need words: NEED_WORDS matches/, /^need gap: one phrase/] },
  { name: "need words: a word inside another word matches", patches: [{ file: "lib-phrase-sheet.mjs", from: "export const NEED_WORDS = /\\b(need|", to: "export const NEED_WORDS = /(need|" }], expect: [/^need words: NEED_WORDS matches/] },
  { name: "need words: phrases-check has its own word list", patches: [{ file: "phrases-check.mjs", from: "need: NEED_WORDS,", to: "need: /\\b(need|help)\\b/," }], expect: [/^need words: phrases-check/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-orphan-1748.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "ORPHAN 1748", scenarios, MUTANTS, scriptsDir, argv: A }));
}
