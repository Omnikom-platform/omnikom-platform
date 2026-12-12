// Usage: node test-confirm-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of PROFILE-CONFIRM (beta round 1, job 2): after collect-maps a new step confirm-profile asks staff, once per place, "is this the right one?" about the Google business
// profile the collector found; the run stops WAITING (exit 3 with one NEEDS-INPUT line per place not yet answered) and goes on when every place has an answer.
// confirm-profile.mjs <pewp> --place <id> --answer yes|no|none [--link <url>] --by <staff> writes the answer (approved/profile.json) and the place's profile in position.json.
// Driver: tools/omnikom-cli/lib/seo-run.mjs runSeo on a temp copy of this skill with the REAL confirm-profile and local steps and a stub for collect-maps. No network.
// Fixtures: an invented bakery with one branch and one city served.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const REPO = path.resolve(SKILL, "..", "..");
process.env.PEWP_PROFILE_INPUTS ??= path.join(SKILL, "schemas", "profile-inputs.json");
process.env.PEWP_ENGINE_PARTS ??= path.join(SKILL, "schemas", "engine-parts.json");   // a mutant copy of scripts/ has no schemas/ beside it
const FOUND = "https://www.google.com/maps?cid=1234567890123";
const PROFILE = { kind: "manual-capture", capturedAt: "2026-12-04", capturedBy: "omnikom antidetect collector (US exit)", state: "read", id: "1234567890123", profileUrl: FOUND, name: "Invented Loaves Bakery", primaryCategory: "Bakery", secondaryCategories: [], services: [], address: "1 Invented Way, Springfield, IL 62701", phone: "+1 555 0100", website: "https://invented-loaves.test", hours: "present", description: "", photosCount: 4, postsLast90d: 0, reviews: { count: 12, rating: 4.5, lastReviewDate: "2026-11-20", ownerReplyRate: 0.5 } };
const PLACES = [{ id: "p1", kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Way", profile: "unknown" }, { id: "p2", kind: "served", city: "Decatur", state: "IL", address: null, profile: "unknown" }];
const STUB = "import fs from 'node:fs'; import path from 'node:path'; const pewp = process.argv[2]; fs.mkdirSync(path.join(pewp, 'captures', 'local'), { recursive: true }); fs.writeFileSync(path.join(pewp, 'captures', 'local', 'profile.json'), fs.readFileSync(process.argv[3], 'utf8')); console.log('stub collect-maps wrote the profile');\n";

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("confirm-profile"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  try {
    const real = J(path.join(SKILL, "pipeline.json"));
    const stepOf = (id) => real.steps.find((s) => s.id === id);
    const confirm = stepOf("confirm-profile");
    const ci = real.steps.findIndex((s) => s.id === "confirm-profile"), cm = real.steps.findIndex((s) => s.id === "collect-maps");
    // f: the manifest, the part and the CI list
    check("f: pipeline.json has the step confirm-profile, straight after collect-maps in the file, depending on capture-maps and capture-collect (capture-maps writes the profile file; collect-maps runs only on demand), running scripts/confirm-profile.mjs", !!confirm && ci === cm + 1 && JSON.stringify(confirm.dependsOn) === JSON.stringify(["capture-maps", "capture-collect"]) && confirm.script === "scripts/confirm-profile.mjs" && JSON.stringify(confirm.outputs) === JSON.stringify(["{pewp}/approved/profile.json"]), "confirm-profile at " + ci + ", collect-maps at " + cm);
    check("f: local depends on confirm-profile", (stepOf("local")?.dependsOn || []).includes("confirm-profile"), JSON.stringify(stepOf("local")?.dependsOn));
    check("f: confirm-profile serves no engine part and carries no skipWhen (no step is skipped whole by profile-none; it asks nothing when every place has none)", J(path.join(SKILL, "schemas", "engine-parts.json")).every((p) => !(p.steps || []).includes("confirm-profile")) && confirm && confirm.skipWhen === undefined, "");
    check("f: ci-tests.json lists this test", J(path.join(here, "ci-tests.json")).some((r) => r.file === "test-confirm-profile.mjs"), "");
    check("f: the question text stays in schemas/profile-inputs.json (one home), as the profileText of position.place", /is this the right one/.test(JSON.stringify(J(path.join(SKILL, "schemas", "profile-inputs.json")).rows.find((r) => r && r.id === "position.place")?.question?.profileText || "")), "");

    // the skill copy the driver runs: this scripts folder (a mutant copy when a fault is tried), the schemas, and a manifest of three steps
    const skill = path.join(tmp, "skill");
    fs.cpSync(dir, path.join(skill, "scripts"), { recursive: true });
    fs.cpSync(path.join(SKILL, "schemas"), path.join(skill, "schemas"), { recursive: true });
    fs.cpSync(path.join(SKILL, "collector", "src"), path.join(skill, "collector", "src"), { recursive: true });   // local-grid imports ../collector/src/mapsList.mjs
    fs.writeFileSync(path.join(skill, "scripts", "fx-collect.mjs"), STUB);
    const S = (id, over) => Object.assign({ id, module: "local", what: "step " + id, script: "scripts/fx-collect.mjs", args: [], inputs: [], outputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 2, evidence: [], kind: "derived", maxAgeDays: null }, over);
    const collect = S("capture-maps", { args: ["{pewp}", "{work}/found.json"], outputs: ["{pewp}/captures/local/profile.json"], evidence: ["{pewp}/captures/local/profile.json"] });
    const manifest = { version: 1, name: "t", what: "t", steps: [collect, Object.assign({}, confirm, { dependsOn: ["capture-maps"] }), Object.assign({}, stepOf("local"), { dependsOn: ["confirm-profile"] })].filter(Boolean) };
    const { runSeo } = await import(pathToFileURL(path.join(REPO, "tools", "omnikom-cli", "lib", "seo-run.mjs")).href);
    const heavyScript = path.join(REPO, "tools", "omnikom-cli", "test", "fixtures", "seo", "fake-heavy.mjs");
    const folder = (host) => { const d = path.join(skill, "site-checks", host); return { pewp: path.join(d, ".pewp"), work: path.join(d, "work") }; };
    const mk = (host, { found = PROFILE, places = PLACES } = {}) => {
      const f = folder(host);
      W(path.join(f.work, "found.json"), found);
      W(path.join(f.pewp, "business.json"), { name: "Invented Loaves Bakery", domain: host, phone: "+1 555 0100" });
      W(path.join(f.pewp, "position.json"), { position: { site: "https://" + host, reach: "local", places }, answers: [] });
      return f;
    };
    const go = async (host, resume) => {
      const url = "https://" + host + "/";
      const d = await runSeo({ manifest, skillDir: skill, data: skill, repoRoot: REPO, url, client: resume ? undefined : "demo", resume, env: process.env, heavyScript });
      const row = (id) => d.steps.find((s) => s.id === id) || {};
      const logf = path.join(folder(host).pewp, "seo-run", "confirm-profile.log");
      const lines = fs.existsSync(logf) ? fs.readFileSync(logf, "utf8").split("\n").filter((l) => l.startsWith("NEEDS-INPUT")) : [];
      return { d, row, lines };
    };
    const ans = (host, place, answer, more = ["--by", "staff-a"]) => run("confirm-profile.mjs", [folder(host).pewp, "--place", place, "--answer", answer, ...more]);
    const pos = (host) => J(path.join(folder(host).pewp, "position.json")).position.places;
    const appr = (host) => { const f = path.join(folder(host).pewp, "approved", "profile.json"); return fs.existsSync(f) ? J(f) : null; };
    const localOut = (host, name) => { const b = path.join(folder(host).pewp, "local"); const days = fs.existsSync(b) ? fs.readdirSync(b).sort() : []; return days.length ? J(path.join(b, days.at(-1), name)) : null; };
    const ran = (r) => r === "RUN" || r === "PARTIAL";
    const crash = (name, e) => check(name, false, String(e && e.stack || e).slice(0, 600));

    // a, b: stop at the question, answer one place, answer the other, go on
    const H1 = "invented-loaves.test"; mk(H1);
    try {
      let r = await go(H1, false);
      check("a: the first run stops with confirm-profile WAITING, and the step after it (local) did not run", r.row("confirm-profile").state === "WAITING" && !ran(r.row("local").state) && localOut(H1, "profile.json") === null, "confirm-profile " + r.row("confirm-profile").state + " (" + (r.row("confirm-profile").line || r.row("confirm-profile").reason) + "), local " + r.row("local").state);
      const l1 = r.lines.find((l) => l.includes("p1")) || "", l2 = r.lines.find((l) => l.includes("p2")) || "";
      check("a: one NEEDS-INPUT line per place; the branch's names the profile found (name, address, link) and asks if it is the right one", r.lines.length === 2 && l1.includes("Invented Loaves Bakery") && l1.includes("1 Invented Way") && l1.includes(FOUND) && /is this the right one/.test(l1), JSON.stringify(r.lines));
      check("a: the city served has its own line that does not offer the branch's profile", l2.includes("Decatur") && !l2.includes("Invented Loaves Bakery") && !l2.includes(FOUND), l2);
      const y = await ans(H1, "p1", "yes");
      check("b: --answer yes for the branch: exit 0, the answer is in approved/profile.json with who and when, and position.json now holds the found link for that place", y.code === 0 && appr(H1)?.answers?.p1?.answer === "yes" && appr(H1).answers.p1.by === "staff-a" && /^\d{4}-\d\d-\d\dT/.test(appr(H1).answers.p1.at) && pos(H1).find((p) => p.id === "p1").profile === FOUND, "exit " + y.code + " " + y.out.slice(-300) + JSON.stringify(appr(H1)));
      r = await go(H1, true);
      check("b: with 1 of 2 answered the step stays WAITING and names only the place left; local did not run", r.row("confirm-profile").state === "WAITING" && r.lines.length === 1 && r.lines[0].includes("p2") && !r.lines[0].includes("p1") && !ran(r.row("local").state), "state " + r.row("confirm-profile").state + " " + JSON.stringify(r.lines));
      const n = await ans(H1, "p2", "none");
      r = await go(H1, true);
      const lp = localOut(H1, "profile.json");
      check("b: with every place answered the resumed run passes confirm-profile and runs local, which reads the confirmed profile", r.row("confirm-profile").state === "RUN" && ran(r.row("local").state) && lp && lp.status === "ok", "exit " + n.code + " confirm " + r.row("confirm-profile").state + " local " + r.row("local").state + " " + JSON.stringify(lp).slice(0, 200));
      check("b: the place answered none is none in position.json, the confirmed one keeps its link", pos(H1).find((p) => p.id === "p2").profile === "none" && pos(H1).find((p) => p.id === "p1").profile === FOUND, JSON.stringify(pos(H1)));
    } catch (e) { crash("b: the run of the first folder ends without a crash", e); }

    // c: none for every place turns the listing half OFF with the rule profile-none
    const H2 = "invented-pies.test"; mk(H2);
    try {
      await go(H2, false);
      await ans(H2, "p1", "none"); await ans(H2, "p2", "none");
      const r = await go(H2, true);
      const lp = localOut(H2, "profile.json"), hv = fs.existsSync(path.join(folder(H2).pewp, "captures", "local", "halves.json")) ? J(path.join(folder(H2).pewp, "captures", "local", "halves.json")) : null;
      check("c: none for every place: confirm-profile passes, local runs, and halves.json states the listing half as not applicable under the rule profile-none", r.row("confirm-profile").state === "RUN" && ran(r.row("local").state) && /not applicable: profile-none/.test(JSON.stringify(hv?.halves?.listing || "")) && lp?.status === "na", "confirm " + r.row("confirm-profile").state + " local " + r.row("local").state + " halves " + JSON.stringify(hv) + " profile " + JSON.stringify(lp).slice(0, 150));
      check("c: both places are none in position.json", pos(H2).every((p) => p.profile === "none"), JSON.stringify(pos(H2)));
    } catch (e) { crash("c: the run of the second folder ends without a crash", e); }

    // e: no with a link stores the link and the found profile is not used; no without a link is none
    const H3 = "invented-rolls.test"; mk(H3);
    const OTHER = "https://www.google.com/maps/place/Invented+Rolls/@39.8,-89.6,17z";
    try {
      await go(H3, false);
      const x = await ans(H3, "p1", "no", ["--link", OTHER, "--by", "staff-b"]), z = await ans(H3, "p2", "no");
      const r = await go(H3, true);
      const lp = localOut(H3, "profile.json");
      check("e: no with a link stores that link for the place; no without a link is none", x.code === 0 && z.code === 0 && pos(H3).find((p) => p.id === "p1").profile === OTHER && pos(H3).find((p) => p.id === "p2").profile === "none" && appr(H3)?.answers?.p1?.link === OTHER && appr(H3).answers.p2.answer === "no", "exit " + x.code + "/" + z.code + JSON.stringify(pos(H3)));
      check("e: a profile staff said is not the right one is not used by local: its profile part says so", ran(r.row("local").state) && lp?.status === "blocked" && /not the right one/.test(JSON.stringify(lp)), "local " + r.row("local").state + " " + JSON.stringify(lp).slice(0, 250));
    } catch (e) { crash("e: the run of the third folder ends without a crash", e); }

    // d: refusals, exit 2 with the reason, nothing written
    const H4 = "invented-buns.test"; mk(H4); W(path.join(folder(H4).pewp, "captures", "local", "profile.json"), PROFILE);
    const refuse = async (name, args, why) => { const r = await run("confirm-profile.mjs", [folder(H4).pewp, ...args]); check("d: " + name, r.code === 2 && why.test(r.out) && appr(H4) === null && pos(H4).every((p) => p.profile === "unknown"), "exit " + r.code + " " + r.out.slice(-250)); };
    await refuse("a missing --by is refused: exit 2, the reason names --by, nothing written", ["--place", "p1", "--answer", "yes"], /--by/);
    await refuse("a link that is not a Maps or profile link is refused: exit 2, the reason names the link", ["--place", "p1", "--answer", "no", "--link", "https://example.test/page", "--by", "staff-a"], /link/);
    await refuse("a place that is not in position.json is refused: exit 2, the reason names the place", ["--place", "p9", "--answer", "yes", "--by", "staff-a"], /p9/);
    await refuse("an answer that is not yes, no or none is refused: exit 2", ["--place", "p1", "--answer", "maybe", "--by", "staff-a"], /answer/);
    await refuse("a link with the answer yes is refused: exit 2 (a link goes with no)", ["--place", "p1", "--answer", "yes", "--link", FOUND, "--by", "staff-a"], /link/);

    // h: a position with no place, and a place whose position says profile none, end the step done with no question and no WAITING
    for (const [host, places, why] of [["invented-noplace.test", [], "a position with no place"], ["invented-noprofile.test", PLACES.map((p) => ({ ...p, profile: "none" })), "every place with profile none"]]) {
      mk(host, { places });
      try {
        const r = await go(host, false), cp = r.row("confirm-profile");
        check("h: " + why + ": confirm-profile ends done (RUN) with no NEEDS-INPUT line and no WAITING", cp.state === "RUN" && r.lines.length === 0 && appr(host)?.complete === true, "state " + cp.state + " (" + (cp.line || cp.reason) + ") lines " + JSON.stringify(r.lines));
      } catch (e) { crash("h: " + why + ": the run ends without a crash", e); }
    }

    // g: the same writer through the CLI verb
    const H5 = "invented-tarts.test"; mk(H5); W(path.join(folder(H5).pewp, "captures", "local", "profile.json"), PROFILE);
    const cli = spawnSync(process.execPath, [path.join(REPO, "tools", "omnikom-cli", "omnikom.mjs"), "seo", "confirm-profile", folder(H5).pewp, "--place", "p1", "--answer", "yes", "--by", "staff-c"], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, USERPROFILE: home, HOME: home } });
    check("g: omnikom seo confirm-profile <pewp> --place --answer --by writes the same answer as the script", cli.status === 0 && appr(H5)?.answers?.p1?.by === "staff-c", "exit " + cli.status + " " + String(cli.stdout || "").slice(-200) + String(cli.stderr || "").slice(-200));
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("net: nothing in this suite left the machine", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const CP = "confirm-profile.mjs", LPF = "local-profile.mjs";
const MUTANTS = [
  { name: "an answer is ignored: the step asks again and never passes", patches: [{ file: CP, from: "const left = places.filter((p) => !done.answers[p.id]);", to: "const left = places.filter(() => true);" }], expect: [/^b: with 1 of 2 answered/, /^b: with every place answered/] },
  { name: "the step passes with no answer at all", patches: [{ file: CP, from: "const left = places.filter((p) => !done.answers[p.id]);", to: "const left = places.filter(() => false);" }], expect: [/^a: the first run stops/, /^a: one NEEDS-INPUT line per place/] },
  { name: "none does not reach position.json", patches: [{ file: CP, from: "row.profile = profile;", to: "row.profile = row.profile;" }], expect: [/^c: both places are none/, /^b: the place answered none/] },
  { name: "the place id is not checked", patches: [{ file: CP, from: "if (!row) throw new Refused(", to: "if (false) throw new Refused(" }], expect: [/^d: a place that is not in position.json/] },
  { name: "a link that is not a Maps link is accepted", patches: [{ file: CP, from: "if (link && !LINK.test(link)) throw new Refused(", to: "if (false) throw new Refused(" }], expect: [/^d: a link that is not a Maps/] },
  { name: "an answer with no --by is accepted", patches: [{ file: CP, from: "if (!by) throw new Refused(", to: "if (false) throw new Refused(" }], expect: [/^d: a missing --by/] },
  { name: "a link is accepted with yes", patches: [{ file: CP, from: 'if (link && ans !== "no") throw new Refused(', to: "if (false) throw new Refused(" }], expect: [/^d: a link with the answer yes/] },
  { name: "an answer that is not yes, no or none is accepted", patches: [{ file: CP, from: 'if (!["yes", "no", "none"].includes(ans)) throw new Refused(', to: "if (false) throw new Refused(" }], expect: [/^d: an answer that is not yes/] },
  { name: "no without a link keeps the old profile instead of none", patches: [{ file: CP, from: 'ans === "no" && link ? link : "none"', to: 'ans === "no" && link ? link : row.profile' }], expect: [/^e: no with a link stores/] },
  { name: "a position with no place is asked about", patches: [{ file: CP, from: 'nothing to confirm"); return 0; }\n  const hv', to: 'nothing to confirm"); return 3; }\n  const hv' }], expect: [/^h: a position with no place/] },
  { name: "a place whose position says profile none is asked about", patches: [{ file: CP, from: "if (!hv.on && !hv.blocked) {", to: "if (false) {" }], expect: [/^h: every place with profile none/] },
  { name: "local reads the profile staff rejected", patches: [{ file: LPF, from: "if (no) return blocked(", to: "if (false) return blocked(" }], expect: [/^e: a profile staff said is not the right one/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-confirm-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CONFIRM PROFILE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
