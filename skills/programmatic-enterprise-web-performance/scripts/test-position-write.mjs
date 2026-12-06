// Usage: node test-position-write.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of position.mjs (BETA-POSITION B4): node position.mjs --answers <file> --pewp <dir> [--industries <dir>] checks every ANSWER against the list (schemas/profile-inputs.json) and the
// place rules, stops with exit 3 and one line per fault naming the question id and its text, and writes position.json = { position, answers } in the run folder only. A --pewp inside a git
// repository that does not ignore it is refused (exit 2). Fixtures: invented businesses and invented industry files in a temp folder; no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
const ROWS = Object.fromEntries(J(CONTRACT).rows.filter((r) => r.id).map((r) => [r.id, r]));
const AT = "2026-12-04T10:00:00.000Z";
const ans = (question, value, more = {}) => ({ question, item: "", value, source: "told", evidence: null, by_staff: "00000000-0000-4000-8000-000000000001", by_step: null, at: AT, confirmed: null, ...more });
const place = (id, v) => ans("position.place", { kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Way", profile: "none", ...v }, { item: id });
const GOOD = () => [ans("position.industry", "invented-bakery"), ans("position.type", "cake studio"), ans("position.site", "https://invented-loaves.test"), ans("position.reach", "several-states"), ans("position.states", ["IL", "MO"]),
  place("p1", {}), place("p2", { kind: "served", city: "St Louis", state: "MO", address: null, profile: "unknown" })];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("position-write"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  const ind = path.join(tmp, "industries"); fs.mkdirSync(ind);
  W(path.join(ind, "invented-bakery.json"), { name: "invented-bakery", types: ["bread bakery", "cake studio"] });
  W(path.join(ind, "invented-notypes.json"), { name: "invented-notypes" });
  let n = 0;
  const go = async (answers, { pewp = null, extra = [], raw = null } = {}) => {
    const d = pewp || path.join(tmp, "s" + n++, ".pewp"), af = path.join(tmp, "a" + n++ + ".json");
    if (raw !== null) fs.writeFileSync(af, raw); else W(af, answers);
    const r = await run("position.mjs", ["--answers", af, "--pewp", d, "--industries", ind, ...extra]);
    const pf = path.join(d, "position.json");
    return { r, d, p: fs.existsSync(pf) ? J(pf) : null };
  };
  const faultLine = (r, id) => r.out.split("\n").find((l) => l.startsWith(id + ":")) || "";
  const refused = (name, answers, id, why) => go(answers).then((x) => check(name, x.r.code === 3 && x.p === null && faultLine(x.r, id).includes(ROWS[id]?.question.question ?? "") && (!why || why.test(faultLine(x.r, id))), `exit ${x.r.code} ${x.r.out.slice(-300)}`));
  const edit = (f) => { const a = GOOD(); f(a); return a; };
  try {
    let x = await go(GOOD());
    check("good: a complete invented bakery (2 places in 2 states) is written: exit 0, position.json beside the run folder's files", x.r.code === 0 && x.p !== null, `exit ${x.r.code} ${x.r.out.slice(-300)}`);
    check("good: position holds the fields (industry, type, site, reach, states) and the places with their ids", x.p?.position?.industry === "invented-bakery" && x.p.position.type === "cake studio" && x.p.position.site === "https://invented-loaves.test" && x.p.position.reach === "several-states" && x.p.position.states.join() === "IL,MO" && x.p.position.places.map((p) => p.id).join() === "p1,p2" && x.p.position.places[1].kind === "served" && x.p.position.places[1].profile === "unknown" && x.p.position.places[0].address === "1 Invented Way", JSON.stringify(x.p?.position));
    check("good: the answers it was built from are kept, every row, unchanged", JSON.stringify(x.p?.answers) === JSON.stringify(GOOD()), "");
    check("good: country and language are US and en when nobody answered, and the lists are empty", x.p?.position?.country === "US" && x.p.position.language === "en" && Array.isArray(x.p.position.cities) && x.p.position.cities.length === 0 && Array.isArray(x.p.position.serves), JSON.stringify(x.p?.position));
    check("good: nothing but position.json was written into the run folder", (fs.existsSync(x.d) ? fs.readdirSync(x.d).join() : "") === "position.json", fs.existsSync(x.d) ? fs.readdirSync(x.d).join() : "no folder");

    await refused("list: an answer to a question that is not in the list (position.bogus) is refused, naming it", edit((a) => a.push(ans("position.bogus", "x"))), "position.bogus");
    x = await go(edit((a) => a.push(ans("position.bogus", "x"))));
    check("list: the line for an unknown question says so", /not in the list/.test(faultLine(x.r, "position.bogus")), faultLine(x.r, "position.bogus"));
    await refused("value: a site that is neither a link nor none is refused with the question's own text", edit((a) => { a[2].value = "not a site"; }), "position.site");
    await refused("value: a reach that is empty is refused", edit((a) => { a[3].value = ""; }), "position.reach");
    await refused("value: a state list with a full name (Illinois) is refused", edit((a) => { a[4].value = ["Illinois"]; }), "position.states");
    await refused("required: with no answer for position.reach the run is refused, naming it and its text", edit((a) => a.splice(3, 1)), "position.reach", /required/);
    await refused("required: with no answer for position.industry the run is refused", edit((a) => a.splice(0, 1)), "position.industry", /required/);

    await refused("type: a type outside the industry's types list is refused, naming the question", edit((a) => { a[1].value = "pizza"; }), "position.type", /not in the types of invented-bakery/);
    await refused("type: an industry with no rules file is refused", edit((a) => { a[0].value = "invented-missing"; }), "position.industry", /invented-missing\.json/);
    x = await go(edit((a) => { a[0].value = "invented-notypes"; a[1].value = "not decided yet"; }));
    check("type: an industry with no types list takes 'not decided yet' and nothing else, written as it is", x.r.code === 0 && x.p?.position?.type === "not decided yet", `exit ${x.r.code} ${x.r.out.slice(-200)}`);
    await refused("type: an industry with no types list refuses a made-up type (never a guess)", edit((a) => { a[0].value = "invented-notypes"; a[1].value = "cake studio"; }), "position.type", /not decided yet/);

    await refused("place: a branch with no address is refused", edit((a) => { a[5].value.address = null; }), "position.place", /address/);
    await refused("place: a state that is not two capital letters is refused", edit((a) => { a[5].value.state = "Illinois"; }), "position.place", /state/);
    await refused("place: a profile that is not a link, an id, none or unknown (maybe) is refused", edit((a) => { a[5].value.profile = ""; }), "position.place", /profile/);
    await refused("place: a city served with an address is refused (address is for a branch)", edit((a) => { a[6].value.address = "2 Other Rd"; }), "position.place", /address/);
    await refused("place: a kind other than branch or served is refused", edit((a) => { a[5].value.kind = "hq"; }), "position.place", /kind/);
    await refused("place: two places with one id are refused", edit((a) => { a[6].item = "p1"; }), "position.place", /twice/);
    await refused("place: a place with no item id is refused", edit((a) => { a[5].item = ""; }), "position.place", /item/);
    x = await go(edit((a) => { a[3].value = "online"; }));
    check("place: places are allowed for every reach (online with 2 places is written)", x.r.code === 0 && x.p?.position?.places?.length === 2, `exit ${x.r.code} ${x.r.out.slice(-200)}`);

    await refused("answer: found-on-them with no evidence is refused", edit((a) => { a[2].source = "found-on-them"; a[2].by_staff = null; a[2].by_step = "site-read"; }), "position.site", /evidence/);
    x = await go(edit((a) => { a[2].source = "found-on-them"; a[2].by_staff = null; a[2].by_step = "site-read"; a[2].evidence = "https://invented-loaves.test"; }));
    check("answer: found-on-them with its evidence and the step that found it is written", x.r.code === 0 && x.p?.answers?.[2]?.by_step === "site-read", `exit ${x.r.code} ${x.r.out.slice(-200)}`);
    await refused("answer: both by_staff and by_step set is refused", edit((a) => { a[2].by_step = "site-read"; }), "position.site", /by_staff|by_step/);
    await refused("answer: a source outside told, found-on-them, found-in-market, default is refused", edit((a) => { a[2].source = "guessed"; }), "position.site", /source/);
    await refused("answer: an answer with no time (at) is refused", edit((a) => { a[2].at = "yesterday"; }), "position.site", /at/);

    x = await go(GOOD()); const rdp = () => (fs.existsSync(path.join(x.d, "position.json")) ? fs.readFileSync(path.join(x.d, "position.json"), "utf8") : null), first = rdp();
    const again = await go(edit((a) => { a[2].value = "not a site"; }), { pewp: x.d });
    check("safe: a refused run leaves an earlier position.json as it was", first !== null && again.r.code === 3 && rdp() === first, "");
    const gone = await go(GOOD(), { raw: "{ not json" });
    check("usage: an answers file that is not JSON is exit 2, nothing written", gone.r.code === 2 && gone.p === null, `exit ${gone.r.code}`);
    const none = await run("position.mjs", ["--pewp", path.join(tmp, "z", ".pewp")]);
    check("usage: no --answers is exit 2", none.code === 2, `exit ${none.code}`);

    // a run folder inside a git repository must be ignored by it (client facts never reach code/main)
    const repo = path.join(tmp, "repo"); fs.mkdirSync(repo);
    const git = (...a) => spawnSync("git", a, { cwd: repo, encoding: "utf8", timeout: 20000 });
    git("init", "-q");
    const inside = await go(GOOD(), { pewp: path.join(repo, "client", ".pewp") });
    check("repo: a --pewp inside a git repository that does not ignore it is refused: exit 2, nothing written", inside.r.code === 2 && inside.p === null && /ignore/.test(inside.r.out), `exit ${inside.r.code} ${inside.r.out.slice(-200)}`);
    fs.writeFileSync(path.join(repo, ".gitignore"), "client/\n");
    const ign = await go(GOOD(), { pewp: path.join(repo, "client", ".pewp") });
    check("repo: the same folder once the repository ignores it is written: exit 0", ign.r.code === 0 && ign.p !== null, `exit ${ign.r.code} ${ign.r.out.slice(-200)}`);
    // one copy of each rule: the place rules live in lib-position.mjs, position.mjs only imports them
    const pmSrc = fs.readFileSync(path.join(scriptsDir, "position.mjs"), "utf8"), lpSrc = fs.readFileSync(path.join(scriptsDir, "lib-position.mjs"), "utf8");
    check("one copy: position.mjs holds no place rule of its own (no placeFaults function) and imports it from lib-position.mjs", !/function placeFaults/.test(pmSrc) && /import \{[^}]*\bplaceFaults\b[^}]*\} from "\.\/lib-position\.mjs"/.test(pmSrc) && /export function placeFaults/.test(lpSrc), "position.mjs still has its own copy or lib-position.mjs does not export placeFaults");
    const lib = await import(pathToFileURL(path.join(scriptsDir, "lib-position.mjs")).href);
    check("one copy: lib-position placeFaults refuses a branch with no address and passes a good place", typeof lib.placeFaults === "function" && lib.placeFaults({ kind: "branch", city: "A", state: "IL", address: null, profile: "none" }).length === 1 && lib.placeFaults({ kind: "served", city: "A", state: "IL", address: null, profile: "unknown" }).length === 0, "");
    x = await go(edit((a) => { a.splice(5, 2); }));
    check("good: a complete set with no place row writes no places key and reads profile unknown", x.r.code === 0 && x.p !== null && !("places" in x.p.position) && lib.rulesOf(x.p.position).notes.includes("profile unknown") && !lib.rulesOf(x.p.position).fired.includes("profile-none"), `exit ${x.r.code} ${JSON.stringify(x.p?.position)}`);
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("net: nothing in this suite left the machine", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const PM = "position.mjs", LP = "lib-position.mjs";
const MUTANTS = [
  { name: "an unknown question id is accepted", patches: [{ file: PM, from: 'if (!row || !String(id).startsWith("position.")) {', to: "if (false) {" }], expect: [/^list:/] },
  { name: "a value is not checked against its row", patches: [{ file: PM, from: "if (!CHECKS[row.check](a.value, row))", to: "if (false)" }], expect: [/^value:/] },
  { name: "a missing required row is not noticed", patches: [{ file: PM, from: "for (const id of REQUIRED_POSITION) if (!given.has(id))", to: "for (const id of []) if (!given.has(id))" }], expect: [/^required:/] },
  { name: "a type outside the industry's list is accepted", patches: [{ file: PM, from: "if (opts.options && !opts.options.includes(String(type.value)))", to: "if (false)" }], expect: [/^type: a type outside/] },
  { name: "an industry with no types list takes any type", patches: [{ file: PM, from: "if (!opts.options && type.value !== \"not decided yet\")", to: "if (false)" }], expect: [/^type: an industry with no types list refuses/] },
  { name: "a missing industry file is accepted", patches: [{ file: PM, from: "if (!opts.ok) errs.push(", to: "if (false) errs.push(" }], expect: [/^type: an industry with no rules file/] },
  { name: "a branch with no address is accepted", patches: [{ file: LP, from: "if (v.kind === \"branch\" && !String(v.address || \"\").trim())", to: "if (false)" }], expect: [/^place: a branch with no address/] },
  { name: "a state that is not two capitals is accepted", patches: [{ file: LP, from: "if (!/^[A-Z]{2}$/.test(String(v.state)))", to: "if (false)" }], expect: [/^place: a state/] },
  { name: "any profile text is accepted", patches: [{ file: LP, from: "if (!/^(none|unknown|https?:\\/\\/\\S+|[A-Za-z0-9_-]{10,})$/.test(String(v.profile)))", to: "if (false)" }], expect: [/^place: a profile/] },
  { name: "a city served may hold an address", patches: [{ file: LP, from: "if (v.kind === \"served\" && v.address != null)", to: "if (false)" }], expect: [/^place: a city served/] },
  { name: "a place id may repeat", patches: [{ file: PM, from: "else if (ids.has(a.item)) fault(", to: "else if (false) fault(" }], expect: [/^place: two places/] },
  { name: "found-on-them needs no evidence", patches: [{ file: PM, from: "if (/^found-/.test(a.source) && !String(a.evidence || \"\").trim())", to: "if (false)" }], expect: [/^answer: found-on-them with no evidence/] },
  { name: "by_staff and by_step may both be set", patches: [{ file: PM, from: "if (a.by_staff && a.by_step)", to: "if (false)" }], expect: [/^answer: both/] },
  { name: "the run folder inside a repository is not checked", patches: [{ file: PM, from: "if (r.status === 1) throw new Usage(", to: "if (false) throw new Usage(" }], expect: [/^repo:/] },
  { name: "no place row writes an empty places list", patches: [{ file: LP, from: "if (places.length) position.places = places;", to: "position.places = places;" }], expect: [/^good: a complete set with no place row/] },
  { name: "positionOf's country default changes", patches: [{ file: LP, from: 'v("position.country", "US")', to: 'v("position.country", "UK")' }], expect: [/^good: country and language/] },
  { name: "position.json is written even when answers are wrong", patches: [{ file: PM, from: "if (errs.length) {", to: "if (errs.length && false) {" }], expect: [/^list:/, /^safe:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-position-write.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "POSITION WRITE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
