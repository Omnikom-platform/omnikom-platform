// Usage: node test-audience-confirm.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of job AUDIENCE-CONFIRM, slice 1: (1,2) form and data are compared by meaning, so staff are asked only when the data contradicts the form;
// (3) every gathered list records the audience it was chosen for and the page plan stops on a list made for another one, until it is gathered again or staff mark it;
// (3b) the page plan is due again after new research, and every refusal takes an older plan's signature file away.
// A stub stands in for claude (env PEWP_CLAUDE_CMD) with recorded answers; no test calls a model. Every business here is invented.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { J, W, mkTmp, rmTmp, checker, main, runner } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const REALSKILL = path.resolve(here, "..");
const REPO = path.resolve(here, "..", "..", "..");
const FIX = path.join(here, "..", "fixtures");
const imp = (f) => import(pathToFileURL(f).href);
const { PLAN_FLAGS } = await imp(path.join(FIX, "build-fixtures.mjs"));

const STUB = [
  'const fs = require("fs"), path = require("path");',
  'const dir = process.env.STUB_DIR;',
  'fs.mkdirSync(dir, { recursive: true });',
  'let stdin = "";',
  'process.stdin.on("data", (d) => { stdin += d; });',
  'process.stdin.on("end", () => {',
  '  const compare = stdin.includes("Compare what the form says with what the pages show");',
  '  fs.appendFileSync(path.join(dir, "calls.txt"), (compare ? "compare" : "read") + "\\n");',
  '  fs.writeFileSync(path.join(dir, compare ? "compare.txt" : "read.txt"), stdin);',
  '  const result = compare ? process.env.STUB_COMPARE : process.env.STUB_RESULT;',
  '  if (result === "exit1") process.exit(1);',
  '  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: result || "no answer", usage: { input_tokens: 5, output_tokens: 6 }, total_cost_usd: 0.01 }));',
  '});',
].join("\n");

// ---- an invented business: what its pages show (data) and what its form said
const PLACE = [{ name: "Marlow, OR", address: "1 Dock St, Marlow, OR 97000" }];
const formOf = (f) => ({ name: "Invented Co", domain: "invented.test", kind: f.kind, offer: f.offer, audience: f.audience, audiences: [f.audience], goals: f.goals, market: { country: "US", language: "en" }, locations: PLACE, vocabulary: [], prep: { company: "", services: [], audiences: [] } });
const page = (body) => "<body><main>" + body.map((l) => "<div><p>" + l + "</p></div>").join("") + "</main></body>";
const HOME = "business-read/pages/home.txt", MORE = "business-read/pages/more.txt";
function siteOf(d) {
  const all = [...d.audiences, ...(d.second || [])];
  const home = ["The business in one line: " + d.siteType + ".", "What we do: " + d.offer + ".", "Next step for you: " + d.goal + ".", ...all.map((a) => "We help " + a + " every week in the valley.")];
  const more = ["A second page with its own words about the same business.", ...all.map((a) => "Plans made for " + a + " start here today.")];
  const claim = (value, quote) => ({ value, quotes: [{ file: HOME, quote }] });
  const aud = (a) => ({ value: a, quotes: [{ file: HOME, quote: "We help " + a + " every week" }, { file: MORE, quote: "Plans made for " + a + " start here" }] });
  return { home, more, reply: { siteType: claim(d.siteType, "one line: " + d.siteType), audiences: d.audiences.map(aud), ...(d.second ? { secondUnsure: d.second.map(aud) } : {}), offer: claim(d.offer, "What we do: " + d.offer), goal: claim(d.goal, "Next step for you: " + d.goal) } };
}
const answerOf = (rows) => JSON.stringify({ fields: Object.entries(rows).map(([field, [verdict, formWords, dataWords]]) => ({ field, verdict, formWords, dataWords })) });

// ---- nine recorded pairs of 2026-12-22 (3 clients, 3 runs) with names, trades and words changed; each client's answer is the recorded reading of its pairs
const DEALER_FORM = { kind: "car-dealer", audience: "Households in the service area", offer: "Used car dealer for buyers and sellers in 11 valley towns: buying, selling and free trade-in appraisals.", goals: ["leads", "calls"] };
const DEALER = { kind: ["form is vaguer", ["car dealer"], ["used car dealer"]], audience: ["form is vaguer", ["Households in the service area"], ["car buyers", "car sellers"]], offer: ["same", ["buying, selling", "free trade-in appraisals"], ["buying and selling cars", "free trade-in appraisal"]], goal: ["form is vaguer", ["leads", "calls"], ["Call, text or message"]] };
const dealerRun = (audiences, offerEnd) => ({ audiences, siteType: "Local used car dealer for car buyers and sellers", offer: "Dealer guidance for buying and selling cars, including a free trade-in appraisal, " + offerEnd, goal: "Call, text or message Dana, or request a trade-in appraisal" });
const SOLAR_FORM = { kind: "solar-company", audience: "Households and farms (homeowners, people planning to cut bills) looking for lower power costs and backup power; licensed and aspiring electricians and crew leads", offer: "Rooftop solar, battery storage (lithium, sodium) and backup power through licensed installers, plus openings for electricians to join", goals: ["leads", "calls"] };
const SOLAR = { kind: ["form is vaguer", ["solar company"], ["solar company offering rooftop solar"]], audience: ["same", ["Households and farms", "electricians and crew leads"], ["families", "electricians"]], offer: ["same", ["Rooftop solar", "electricians"], ["rooftop solar", "electricians"]], goal: ["form is vaguer", ["leads", "calls"], ["a visit"]] };
const solarRun = (tail, goal) => ({ audiences: ["families", "electricians"], siteType: "solar company offering rooftop solar and battery storage to families, " + tail, offer: "rooftop solar and battery storage through licensed installers, plus openings for electricians", goal });
const BOAT_FORM = { kind: "boat-broker", audience: "Owners in the service area", offer: "A boat broker for people buying or selling a boat in Marlow, Kettering, Oundle and Corby.", goals: ["leads"] };
const BOAT = { kind: ["form is vaguer", ["boat broker"], ["boat broker"]], audience: ["form is vaguer", ["Owners in the service area"], ["boat sellers"]], offer: ["same", ["buying or selling a boat"], ["selling and buying"]], goal: ["form is vaguer", ["leads"], ["valuation"]] };
const boatRun = (audiences, second, siteType, offer, goal) => ({ audiences, ...(second ? { second } : {}), siteType, offer, goal });
const NINE = [
  { label: "dealer 1", form: DEALER_FORM, say: DEALER, data: dealerRun(["Car buyers", "Car sellers"], "buyer and seller guides, and a payment calculator") },
  { label: "dealer 2", form: DEALER_FORM, say: DEALER, data: dealerRun(["Car buyers", "Car sellers"], "buyer and seller guides, and town guides") },
  { label: "dealer 3", form: DEALER_FORM, say: DEALER, data: dealerRun(["car buyers", "car sellers"], "with a loan calculator and town guides") },
  { label: "solar 1", form: SOLAR_FORM, say: SOLAR, data: solarRun("and recruiting electricians", "request a visit from a licensed installer, or see openings for electricians") },
  { label: "solar 2", form: SOLAR_FORM, say: SOLAR, data: solarRun("and also recruiting crews", "book or request a visit from a licensed installer") },
  { label: "solar 3", form: SOLAR_FORM, unsure: "electricians", say: { ...SOLAR, audience: ["same", ["Households and farms", "homeowners", "electricians and crew leads"], ["homeowners and families", "electricians"]] }, data: { ...solarRun("and recruiting electricians", "book or request a visit from a licensed installer"), audiences: ["homeowners and families"], second: ["electricians"] } },
  { label: "boat 1", form: BOAT_FORM, unsure: "boat buyers", say: BOAT, data: boatRun(["boat sellers"], ["boat buyers"], "harbour boat broker site for boat sellers and buyers", "Careful pricing, negotiation and marketing for selling and buying boats, plus free valuations", "Request a boat valuation, call or text, or search boats") },
  { label: "boat 2", form: BOAT_FORM, say: { ...BOAT, audience: ["form is vaguer", ["Owners in the service area"], ["boat sellers and boat buyers"]] }, data: boatRun(["boat sellers", "boat buyers"], null, "individual boat broker website for harbour boat buyers and sellers", "careful representation for selling and buying boats, with free valuations and listing search", "request a boat valuation, search boats, or call the broker") },
  { label: "boat 3", form: BOAT_FORM, say: { ...BOAT, audience: ["form is vaguer", ["Owners in the service area"], ["boat sellers and boat buyers"]] }, data: boatRun(["boat sellers", "boat buyers"], null, "boat broker website for buyers and sellers on the harbour", "careful buyer and seller help for selling and buying boats, pricing checks and monthly reports", "request a boat valuation, search boats, or text Kit") },
];

// ---- planted conflicts: each must stay a question
const base = { kind: "bike shop", audience: "Cyclists", offer: "Bike repair", goals: ["calls"] };
const baseData = { audiences: ["cyclists"], siteType: "bike shop", offer: "bike repair", goal: "calls" };
const PLANTED = [
  { label: "form buyers, data agents", field: "audience", verdict: "contradicts", form: { ...base, audience: "Home buyers" }, data: { ...baseData, audiences: ["real estate agents"] }, words: [["Home buyers"], ["real estate agents"]] },
  { label: "form sell, data rent", field: "offer", verdict: "contradicts", form: { ...base, offer: "We sell mountain bikes" }, data: { ...baseData, offer: "mountain bike rental by the day" }, words: [["sell"], ["rental"]] },
  { label: "form families, data companies", field: "audience", verdict: "contradicts", form: { ...base, kind: "cleaning service", audience: "Families" }, data: { ...baseData, siteType: "cleaning service", audiences: ["office companies"] }, words: [["Families"], ["office companies"]] },
  { label: "form dentist, data vet", field: "kind", verdict: "contradicts", form: { ...base, kind: "dentist" }, data: { ...baseData, siteType: "veterinary clinic for dogs and cats" }, words: [["dentist"], ["veterinary clinic"]] },
  { label: "form sales, data free visit", field: "goal", verdict: "contradicts", form: { ...base, goals: ["sales"] }, data: { ...baseData, goal: "book a free first visit" }, words: [["sales"], ["free first visit"]] },
  { label: "form members, data gardeners", field: "audience", verdict: "cannot tell", form: { ...base, kind: "garden club", audience: "Members" }, data: { ...baseData, siteType: "garden club", audiences: ["hobby gardeners"] }, words: [["Members"], ["hobby gardeners"]] },
];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("audconf"), STUBFILE = path.join(tmp, "stub-claude.cjs"); W(STUBFILE, STUB);
  const skill = fs.existsSync(path.join(dir, "..", "playbooks", "business-read.md")) ? path.resolve(dir, "..") : REALSKILL;
  const guard = await imp(path.join(REPO, "tools", "proc-guard", "index.mjs"));
  const R = await imp(path.join(dir, "business-read.mjs"));
  const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
  const json = (f) => { try { return J(f); } catch { return null; } };
  const stubEnv = (rec, result, compare) => ({ ...process.env, PEWP_CLAUDE_CMD: STUBFILE, STUB_DIR: rec, STUB_RESULT: result, STUB_COMPARE: compare || "exit1" });
  let n = 0;
  const readStep = async (form, data, compare) => {
    const runDir = path.join(tmp, "s" + (++n)), pewp = path.join(runDir, ".pewp"), rec = path.join(runDir, "stub"), site = siteOf(data), b = formOf(form);
    W(path.join(pewp, "business.json"), b); W(path.join(pewp, "approved", "business.json"), b);
    const snap = path.join(runDir, "snapshots", "2026-01-05");
    W(path.join(snap, "_site.json"), { url: "https://invented.test/", finishedAt: "2026-01-05T10:00:00.000Z", pages: [{ url: "https://invented.test/", slug: "home", status: 200 }, { url: "https://invented.test/more", slug: "more", status: 200 }] });
    W(path.join(snap, "pages", "home", "body.html"), page(site.home)); W(path.join(snap, "pages", "more", "body.html"), page(site.more));
    let r;
    try { r = await R.runClaudeStep({ mark: { playbook: "playbooks/business-read.md", modelKey: "business-read", runner: "business-read" }, skillDir: skill, pewp, env: stubEnv(rec, JSON.stringify(site.reply), compare), timeoutMs: 30000, kill: guard.killTree }); }
    catch (e) { r = { state: "THREW", line: String(e && e.stack || e).slice(0, 400) }; }
    return { r, pewp, doc: json(path.join(pewp, "business-read.json")), calls: text(path.join(rec, "calls.txt")).split("\n").filter(Boolean), readPrompt: text(path.join(rec, "read.txt")), comparePrompt: text(path.join(rec, "compare.txt")) };
  };
  try {
    // ---- 1: the nine recorded answers
    {
      const got = [];
      for (const c of NINE) got.push({ c, x: await readStep(c.form, c.data, answerOf(c.say)) });
      const asked = got.filter(({ x }) => x.r.state !== "RUN" || x.doc.questions.length);
      check("N1: the nine recorded pairs ask staff nothing", asked.length === 0, asked.map(({ c, x }) => c.label + ": " + x.r.state + " " + (x.doc ? x.doc.questions.map((q) => q.field).join() : x.r.line)).join(" | "));
      const un = got.filter(({ c }) => c.unsure);
      check("N2: the two unsure second audiences are shown as unsure, not asked", un.length === 2 && un.every(({ c, x }) => x.doc?.read?.second?.state === "unsure" && x.doc.read.second.candidates.map((y) => y.value).join() === c.unsure && x.r.line.includes("unsure: " + c.unsure) && !x.doc.questions.some((q) => q.field === "second audience")), JSON.stringify(un.map(({ x }) => ({ line: x.r.line, q: x.doc?.questions }))));
      const one = got[0].x, f = one.doc?.fields?.find((y) => y.name === "audience");
      check("N3: one comparison question per run, holding both texts of each field the word check did not settle", got.every(({ x }) => x.calls.join() === "read,compare") && one.comparePrompt.includes(DEALER_FORM.audience) && one.comparePrompt.includes("Car buyers and Car sellers") && one.comparePrompt.includes(DEALER_FORM.offer), JSON.stringify(one.calls) + one.comparePrompt.slice(0, 900));
      check("N4: the read itself never sees the form's answers", !!one.readPrompt && !one.readPrompt.includes(DEALER_FORM.offer) && !one.readPrompt.includes("Households in the service area"), one.readPrompt.slice(0, 900));
      check("N5: a vaguer form is shown: the field says so, with the words it rests on, and the step line names it", f?.meaning === "form is vaguer" && f.formWords.join() === "Households in the service area" && f.dataWords.length === 2 && /form is vaguer on: [^;]*audience/.test(one.r.line), JSON.stringify(f) + one.r.line);
      const agree = await readStep(base, baseData, "exit1");
      check("N6: where the word check agrees nothing more happens: no comparison question", agree.r.state === "RUN" && agree.calls.join() === "read" && agree.doc.questions.length === 0, JSON.stringify({ r: agree.r, calls: agree.calls, q: agree.doc?.questions }));
    }
    // ---- 2: planted conflicts stay questions
    {
      const bad = [];
      for (const p of PLANTED) {
        const x = await readStep(p.form, p.data, answerOf({ [p.field]: [p.verdict, ...p.words] }));
        const q = (x.doc?.questions || []).find((y) => y.field === p.field);
        if (!(x.r.state === "RUN" && q && q.meaning === p.verdict && x.doc.questions.length === 1 && q.text === 'the form said "' + q.form + '"; the data says "' + q.data + '"' && q.rows.length)) bad.push(p.label + ": " + x.r.state + " " + JSON.stringify(x.doc?.questions ?? x.r.line));
      }
      check("P1: six planted conflicts, three trades: each stays a question and says why", bad.length === 0, bad.join(" | "));
    }
    // ---- no usable answer = the question stays, never a silent yes
    {
      const P = PLANTED[0], run = (compare) => readStep(P.form, P.data, compare);
      const stays = (x) => x.r.state === "RUN" && x.doc.questions.map((q) => q.field).join() === "audience" && /^not answered/.test(x.doc.questions[0].meaning || "");
      const say = (x) => x.r.state + " " + JSON.stringify(x.doc?.questions ?? x.r.line).slice(0, 300);
      const a = await run(answerOf({ audience: ["same", ["Home buyers"], ["house hunters"]] }));
      check("R1: an answer resting on words that are not in the text is refused and the question stays", stays(a) && /words/.test(a.doc.questions[0].meaning), say(a));
      const b = await run("exit1"), b2 = await run("I cannot say.");
      check("R2: no answer from the model (it failed, or answered no JSON): the question stays", stays(b) && stays(b2), say(b) + say(b2));
      const c = await run(answerOf({ audience: ["same", [], []] })), c2 = await run(answerOf({ audience: ["same", ["a"], ["s"]] }));
      check("R3: an answer that names no words, or a letter of a word, is refused", stays(c) && stays(c2), say(c) + say(c2));
      const d = await run(answerOf({ audience: ["fine", ["Home buyers"], ["real estate agents"]] })), e = await run(answerOf({ offer: ["same", ["Bike repair"], ["bike repair"]] }));
      check("R4: another verdict, or a field left out, leaves the question", stays(d) && stays(e), say(d) + say(e));
    }

    // ---- 3: lists and the plan
    const DATA_AUD = "real estate agents looking for a brokerage and a mentor", DATA_AUD2 = "home sellers in Placer County";
    const READ = (audiences = [DATA_AUD, DATA_AUD2]) => ({
      version: 1, step: "business-read",
      read: { siteType: { value: "office leader who recruits and mentors agents", rows: [{ file: "../snapshots/2026-10-22/pages/join.txt", quote: "mentors new agents" }] },
        audiences: audiences.map((value) => ({ value, rows: [{ file: "../snapshots/2026-10-22/pages/join.txt", quote: "join our team" }] })) },
      questions: [],
    });
    const node = (script, args) => { const r = spawnSync(process.execPath, [path.join(dir, script), ...args], { encoding: "utf8", timeout: 120000 }); return { status: r.status, out: (r.stdout || "") + (r.stderr || ""), stdout: r.stdout || "" }; };
    const OLD = "2026-09-01T10:00:00.000Z";
    const chosen = (audiences) => (audiences ? { chosenFor: { audiences, from: "business read", at: OLD } } : {});
    const FILE = { searches: "research/seeds.json", rivals: "research/competitors-proposed.json", "ai-questions": "research/ai-oneshot-prompt.json" };
    const listDoc = (id, audiences) => (id === "searches" ? { step: "seeds", status: "ok", generatedAt: OLD, queries: [{ query: "join a brokerage", source: "x", from: "x" }], ...chosen(audiences) } : id === "rivals" ? { step: "competitors-discover", generatedAt: OLD, rows: [], ...chosen(audiences) } : { step: "ai-oneshot-prompt", generatedAt: OLD, promptHash: "x", ...chosen(audiences) });
    const fixture = (label, { read = READ(), lists = {} } = {}) => {
      const run = path.join(tmp, label), pewp = path.join(run, ".pewp");
      fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
      const t = J(path.join(pewp, "targets.json")), b = t.clusters.find((c) => c.targetPage === "new");
      for (const town of ["Roseville", "Rocklin"]) { const q = "join a real estate brokerage " + town.toLowerCase() + " ca"; t.clusters.push({ ...b, id: "c-join-" + town.toLowerCase(), primaryQuery: q, queries: [q], location: town + ", CA", requiredEntities: [], questions: [] }); }
      W(path.join(pewp, "targets.json"), t);
      W(path.join(run, "snapshots", "2026-10-22", "pages", "join.txt"), "Join our team. Our office leader mentors new agents.");
      if (read) W(path.join(pewp, "business-read.json"), read);
      for (const [id, aud] of Object.entries(lists)) W(path.join(pewp, FILE[id]), listDoc(id, aud));
      const plan = (extra = []) => node("plan-site.mjs", [pewp, ...PLAN_FLAGS, ...extra]);
      const has = (f) => fs.existsSync(path.join(pewp, "plan", f));
      const mark = (args) => node("list-audience.mjs", ["mark", pewp, ...args]);
      return { run, pewp, plan, has, mark, sum: () => text(path.join(pewp, "plan", "summary.md")) };
    };
    const HERE_AUD = [DATA_AUD2, DATA_AUD];   // the same people, the other way round
    {
      const a = fixture("l-other", { lists: { searches: ["home buyers"], rivals: HERE_AUD, "ai-questions": HERE_AUD } }), r = a.plan(["--as-step"]);
      const last = r.stdout.trim().split("\n").at(-1) || "";
      check("L1: searches chosen for another audience stop the plan, naming the list and its audience, and no other list", r.status === 3 && /^BLOCKED: .*searches/.test(last) && r.out.includes("home buyers") && !/rivals list|ai-questions list/.test(r.out) && !a.has("sitemap.json"), r.status + " " + r.out);
      check("L2: the message names both ways out: the command that gathers it again, and the mark command", /phrase-sheet\.mjs build .*--force/.test(r.out) && /--again seeds/.test(r.out) && /list-audience\.mjs mark .* searches --by/.test(last), r.out);
      const u = fixture("l-unknown", { lists: { rivals: null } }), ur = u.plan(["--as-step"]);
      check("L3: a list with no recorded audience is audience unknown and stops the plan the same way", ur.status === 3 && /rivals list/.test(ur.out) && /audience unknown/.test(ur.out) && /--again rivals/.test(ur.out) && /list-audience\.mjs mark .* rivals --by/.test(ur.out) && !u.has("sitemap.json"), ur.status + " " + ur.out);
      const s = fixture("l-same", { lists: { searches: HERE_AUD, rivals: HERE_AUD, "ai-questions": HERE_AUD } }), sr = s.plan(["--as-step"]);
      check("L4: lists chosen for this audience go on", sr.status === 0 && /^PASS plan /m.test(sr.stdout), sr.status + " " + sr.out);
      const three = fixture("l-three", { lists: { searches: ["home buyers"], rivals: null, "ai-questions": [DATA_AUD] } }), tr = three.plan(["--as-step"]);
      check("L5: every stale list is named in one stop", tr.status === 3 && /searches list/.test(tr.out) && /rivals list/.test(tr.out) && /ai-questions list/.test(tr.out) && /--again ai-prompt/.test(tr.out) && tr.stdout.split("\n").filter((l) => l.startsWith("BLOCKED:")).length === 1, tr.out);
      const nr = fixture("l-noread", { read: null, lists: { searches: ["home buyers"] } }), nrr = nr.plan();
      check("L6: with no business read there is nothing to compare a list with", nrr.status === 0, nrr.status + " " + nrr.out);
      // the mark
      const m = fixture("l-mark", { lists: { searches: ["home buyers"], rivals: null } });
      const noName = [m.mark(["searches"]), m.mark(["searches", "--by", ""]), m.mark(["searches", "--by", "--x"])];
      check("M1: a mark without a name is refused and stored nowhere", noName.every((x) => x.status !== 0 && /--by/.test(x.out)) && !fs.existsSync(path.join(m.pewp, "list-audience-marks.json")), JSON.stringify(noName));
      const file = path.join(m.pewp, FILE.searches), before = [fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs];
      const m1 = m.mark(["searches", "--by", "Test Person"]), m2 = m.mark(["rivals", "--by", "Test Person"]), mr = m.plan(["--as-step"]);
      const marks = json(path.join(m.pewp, "list-audience-marks.json"))?.marks;
      check("M2: a marked list goes on; name and date are stored", m1.status === 0 && m2.status === 0 && mr.status === 0 && marks?.searches?.approvedBy === "Test Person" && /^\d{4}-\d\d-\d\dT/.test(marks?.searches?.approvedAt || "") && !!marks?.rivals, m1.out + m2.out + mr.status + " " + mr.out);
      const day = (marks?.searches?.approvedAt || "").slice(0, 10), said = (s2) => s2.includes("searches") && s2.includes("Test Person") && s2.includes(day) && s2.includes("2026-09-01") && s2.includes("51 days old");
      check("M3: the plan prints who marked it and when, and the list keeps its own date and age, in the output and the summary", mr.stdout.split("\n").some(said) && m.sum().split("\n").some(said), mr.out + m.sum().slice(-900));
      check("M4: the mark never touches the list", fs.readFileSync(file, "utf8") === before[0] && fs.statSync(file).mtimeMs === before[1], "changed");
      W(path.join(m.pewp, "business-read.json"), READ(["retired boat owners"]));
      const ch = m.plan(["--as-step"]);
      check("M5: the audience changed after the mark: it stops again", ch.status === 3 && /searches list/.test(ch.out), ch.status + " " + ch.out);
      W(path.join(m.pewp, "business-read.json"), READ());
      W(file, { ...listDoc("searches", null), queries: [{ query: "another list", source: "x", from: "x" }] });
      const nw = m.plan(["--as-step"]);
      check("M6: a mark is for the list staff looked at: a list gathered again with no audience stops again", nw.status === 3 && /searches list/.test(nw.out), nw.status + " " + nw.out);
      const nl = fixture("l-nolist"), nlm = nl.mark(["searches", "--by", "Test Person"]);
      check("M7: there is no mark for a list that is not there", nlm.status !== 0 && /no searches list/.test(nlm.out), nlm.out);
    }

    // ---- 3b: every refusal withdraws an older plan
    {
      const cases = [
        ["a list made for another audience", (f) => W(path.join(f.pewp, FILE.searches), listDoc("searches", ["home buyers"])), []],
        ["an older snapshot's read", (f) => { W(path.join(f.pewp, "business-read.json"), { ...READ(), snapshot: "../snapshots/2026-10-22" }); W(path.join(f.run, "snapshots", "2026-10-25", "_site.json"), { url: "https://x.test/", finishedAt: "2026-10-25T10:00:00.000Z", pages: [{ url: "https://x.test/", slug: "home", status: 200 }] }); }, []],
        ["no business read", (f) => fs.rmSync(path.join(f.pewp, "business-read.json")), ["--require-business-read"]],
        ["a read that cannot be read", (f) => W(path.join(f.pewp, "business-read.json"), "{ not json"), []],
        ["a site type with no row", (f) => W(path.join(f.pewp, "business-read.json"), { version: 1, read: { siteType: { value: "x", rows: [] }, audiences: [] } }), []],
        ["a business that is not approved", () => {}, ["--require-approved-business"]],
        ["targets that are gone", (f) => fs.rmSync(path.join(f.pewp, "targets.json")), []],
        ["a business that is not valid", (f) => W(path.join(f.pewp, "business.json"), {}), []],
      ];
      const bad = [];
      let i = 0;
      for (const [label, spoil, extra] of cases) {
        const f = fixture("w-" + (++i));
        const first = f.plan();
        if (first.status !== 0 || !f.has("digest.json")) { bad.push(label + ": no first plan " + first.out.slice(0, 300)); continue; }
        spoil(f);
        const again = f.plan([...extra, "--as-step"]);
        if (again.status === 0 || f.has("digest.json") || !f.has("sitemap.json") || !/earlier run/.test(again.out)) bad.push(label + ": exit " + again.status + " digest " + f.has("digest.json") + " " + again.out.slice(0, 300));
        else if (again.status === 3 && !/^BLOCKED: /.test(again.stdout.trim().split("\n").at(-1) || "")) bad.push(label + ": the BLOCKED line is not the last line " + again.out.slice(0, 300));
      }
      check("W1: every refusal takes an older plan's signature file away and says the plan is from an earlier run", bad.length === 0, bad.join(" | "));
    }
    // ---- review: a true quote never carries a false verdict; what a list or an older plan claims stays true
    {
      const ask1 = (form, auds, verdict, formWords, dataWords, more = []) => {
        const q = { field: "audience", form, data: auds.join(" and "), rows: [] };
        return R.applyCompare({ read: { audiences: auds.map((value) => ({ value, rows: [] })) }, fields: [{ name: "audience" }], questions: [q] }, { fields: [{ field: "audience", verdict, formWords, dataWords }, ...more] }, ["St Helens"]).questions[0]?.meaning || "settled";
      };
      const asked = (rows) => rows.map((r) => [r[0] + " / " + r[1].join(", "), ask1(...r)]).filter(([, m]) => m === "settled");
      const settled = (rows) => rows.map((r) => [r[0] + " / " + r[1].join(", "), ask1(...r)]).filter(([, m]) => m !== "settled");
      const gaps = asked([["families; boat investors", ["families"], "same", ["families"], ["families"]], ["Companies", ["families", "companies"], "same", ["Companies"], ["companies"]], ["boat sellers", ["boat buyers"], "same", ["boat"], ["boat"]]]);
      check("C1: an answer that leaves out a group of people one of the texts names is no answer", gaps.length === 0, JSON.stringify(gaps));
      const sides = asked([["boat sellers", ["boat buyers"], "same", ["boat sellers"], ["boat buyers"]], ["boat sellers", ["boat sellers", "boat buyers"], "form is vaguer", ["boat sellers"], ["boat sellers and boat buyers"]], ["people selling a boat", ["boat buyers"], "same", ["people selling a boat"], ["boat buyers"]], ["boat buyers and sellers", ["boat sellers"], "same", ["boat buyers and sellers"], ["boat sellers"]]]);
      check("C2: two sides of one trade are never settled as the same people, whatever the answer says", sides.length === 0, JSON.stringify(sides));
      const nots = asked([["Families, not companies", ["families", "companies"], "same", ["Families, not companies"], ["families and companies"]], ["We don't serve families", ["families"], "same", ["We don't serve families"], ["families"]]]);
      check("C3: a text that says not against one that does not is never settled", nots.length === 0, JSON.stringify(nots));
      const twice = ask1("Attorneys", ["lawyers"], "same", ["Attorneys"], ["lawyers"], [{ field: "audience", verdict: "contradicts", formWords: ["Attorneys"], dataWords: ["lawyers"] }]);
      check("C4: two answers for one field are no answer", twice !== "settled", twice);
      const fine = settled([["Attorneys", ["lawyers"], "same", ["Attorneys"], ["lawyers"]], ["Households in Marlow, St Helens", ["boat buyers", "boat sellers"], "form is vaguer", ["Households"], ["boat buyers", "boat sellers"]], ["Boat owners", ["boat sellers"], "form is vaguer", ["Boat owners"], ["boat sellers"]], ["Families looking for savings and options; licensed electricians", ["families", "electricians"], "same", ["Families", "electricians"], ["families", "electricians"]]]);
      check("C5: a complete answer still settles other words, a vaguer form and a form that names towns", fine.length === 0, JSON.stringify(fine));
      const single = settled([["Households in the service area", ["home buyers", "home sellers"], "form is vaguer", ["Households", "in", "the", "service", "area"], ["home", "buyers", "home", "sellers"]], ["Homeowners who want to sell their boat", ["boat sellers"], "same", ["Homeowners", "want", "to", "sell", "their", "boat"], ["boat", "sellers"]]]);
      check("C7: a true quote copied word by word, small words too, still settles", single.length === 0, JSON.stringify(single));
      const loose = asked([["Attorneys in the city", ["lawyers"], "same", ["Attorneys", "of"], ["lawyers"]], ["Households in the city", ["lawyers"], "form is vaguer", ["in", "the"], ["lawyers"]]]);
      check("C8: a word that is not in the text, or small words alone, is still no answer", loose.length === 0, JSON.stringify(loose));
      const LS = await imp(path.join(dir, "lib-phrase-sheet.mjs"));
      check("C6: the word check and the list check never read 'not companies' as companies", LS.sameAudience(["families", "companies"], "Families, not companies") === false && LS.samePeopleSet(["families", "not companies"], ["companies", "not families"]) === false && LS.samePeopleSet(["not companies"], ["Not companies"]) === true, "not is lost");

      const f = fixture("w-crash"), first = f.plan();
      fs.rmSync(path.join(f.pewp, "plan", "summary.md")); fs.mkdirSync(path.join(f.pewp, "plan", "summary.md"));
      const crash = f.plan(["--as-step"]);
      check("W2: a plan run that breaks off half way leaves no older plan to sign", first.status === 0 && crash.status !== 0 && !f.has("digest.json"), first.status + " " + crash.status + " " + f.has("digest.json"));
      const ph = fixture("m-name"); W(path.join(ph.pewp, FILE.searches), listDoc("searches", null));
      const pm = ph.mark(["searches", "--by", "YOUR NAME"]);
      check("M8: the command pasted with its placeholder name marks nothing", pm.status !== 0 && !fs.existsSync(path.join(ph.pewp, "list-audience-marks.json")), pm.out);

      const data = path.join(tmp, "carried"), pewp = path.join(data, "site-checks", "invented.test", ".pewp"), biz = formOf(base);
      W(path.join(pewp, "business.json"), biz); W(path.join(pewp, "approved", "business.json"), biz); W(path.join(pewp, "business-read.json"), READ(["boat buyers"]));
      const nodeC = runner(dir, path.join(tmp, "home-c"), path.join(tmp, "net-c.log")), old = path.join(tmp, "old-seeds.json"), seedsFor = async (doc) => { W(old, doc); const r = await nodeC("research-seeds.mjs", ["https://invented.test/", "--cwd", data, "--file", old]); return r.code === 0 ? json(path.join(pewp, "research", "seeds.json"))?.chosenFor?.audiences?.join() ?? "none" : r.out.slice(0, 300); };
      const carried = [await seedsFor({ queries: [{ query: "boat repair marlow" }], chosenFor: { audiences: ["cyclists"], from: "form", at: "2026-01-01T00:00:00.000Z" } }), await seedsFor({ queries: [{ query: "boat repair marlow" }] })];
      check("A8: searches brought in from a file keep the audience the file records, or none", carried.join(" | ") === "cyclists | none", carried.join(" | "));
      const CD = await imp(path.join(dir, "competitors-discover.mjs")), rdir = path.join(pewp, "research"), row = (n) => ({ name: n, domain: n.toLowerCase() + ".test", platform: "web", kind: "other", evidenceUrl: "https://" + n.toLowerCase() + ".test/", closeness: 4 });
      W(path.join(rdir, "competitors-candidates.json"), { rows: [row("Newrival")], chosenFor: { audiences: ["boat buyers"], from: "business read", at: "2026-01-05T00:00:00.000Z" } });
      const alone = CD.run({ pewp, rdir, domain: "invented.test", business: biz }).doc.chosenFor?.audiences?.join();
      W(path.join(pewp, "inputs", "competitors-old.md"), "| Name | Domain | Closeness | Kind | Evidence |\n|---|---|---|---|---|\n| Oldrival | oldrival.test | 4 | other | https://oldrival.test/ |\n");
      const mixed = CD.run({ pewp, rdir, domain: "invented.test", business: biz }).doc;
      check("A9: rivals written in by hand beside the proposed ones: the list claims no audience", alone === "boat buyers" && mixed.rows.length === 2 && !mixed.chosenFor, JSON.stringify({ alone, n: mixed.rows.length, c: mixed.chosenFor }));
    }

    // ---- 3b: the plan step is due again after new research
    {
      const man = J(path.join(skill, "pipeline.json")), step = man.steps.find((s) => s.id === "page-plan");
      const LP = await imp(path.join(dir, "lib-pipeline.mjs")), pewp = path.join(tmp, "stale", "site-checks", "invented.test", ".pewp");
      const vars = LP.makeVars({ url: "https://invented.test/", client: "demo", skillDir: skill, data: path.join(tmp, "stale") });
      for (const f of step.outputs) W(path.join(pewp, f.replace("{pewp}/", "")), "{}");
      const stale = () => LP.inputNewer(step, vars, LP.evidenceState(step, vars).files), later = new Date(Date.now() + 60000), missed = [];
      const fresh = stale();
      for (const rel of ["research/serp.json", "research/autocomplete.json", "research/phrases-checked.json", "research/phrases-dropped.json", "research/competitors.json", "research/gsc.json", "research/seeds.json", "approved/seeds.json", "research/competitors-proposed.json", "approved/competitors.json", "research/ai-oneshot-prompt.json", "list-audience-marks.json"]) {
        const f = path.join(pewp, rel); W(f, "{}"); fs.utimesSync(f, later, later); if (!stale()) missed.push(rel); fs.rmSync(f);
      }
      check("S1: new research, a new list or a mark after a plan makes the plan step due again", fresh === null && missed.length === 0, JSON.stringify({ fresh, missed }));
    }

    // ---- 3: each list records the audience it was chosen for
    {
      const LS = await imp(path.join(dir, "lib-phrase-sheet.mjs"));
      const sps = LS.samePeopleSet || (() => "no samePeopleSet");
      check("A1: the same people in other words or order are one audience; other people are not", sps(["home buyers", "home sellers"], ["Home sellers and buyers"]) === true && sps(["families"], ["families", "electricians"]) === false && sps(["boat sellers"], ["boat buyers"]) === false && sps([], []) === false, "samePeopleSet");
      const data = path.join(tmp, "lists"), pewp = path.join(data, "site-checks", "invented.test", ".pewp");
      fs.mkdirSync(path.join(data, "site-checks", "invented.test", "work"), { recursive: true });
      const biz = { ...formOf({ ...base, kind: "real-estate-agent", audience: "Home buyers", offer: "Home buying in Marlow" }), prep: { company: "", services: [], audiences: [{ label: "Home buyers", sellLabel: null, buy: "buy a home", sell: null }] } };
      W(path.join(pewp, "business.json"), biz); W(path.join(pewp, "approved", "business.json"), biz);
      const formSheet = await LS.buildRunSheet(pewp, biz);
      const formFor = json(path.join(pewp, "phrases.json"))?.chosenFor;
      W(path.join(pewp, "business-read.json"), READ(["real estate agents", "home sellers"]));
      await LS.buildRunSheet(pewp, biz);
      const readFor = json(path.join(pewp, "phrases.json"))?.chosenFor;
      check("A2: the phrase sheet records the audience it was made for: the form's with no read, the read's with one", !!formSheet.hash && formFor?.from === "form" && formFor.audiences.join() === "Home buyers" && readFor?.from === "business read" && readFor.audiences.join() === "real estate agents,home sellers", JSON.stringify({ formFor, readFor }));
      LS.markOk(pewp);
      W(path.join(pewp, "business-read.json"), READ(["first-time home buyers"]));
      const node2 = runner(dir, path.join(tmp, "home"), path.join(tmp, "net.log"));
      const s = await node2("research-seeds.mjs", ["https://invented.test/", "--cwd", data]);
      const seeds = json(path.join(pewp, "research", "seeds.json"));
      check("A3: the searches keep the audience of the sheet they come from, not the read of today", s.code === 0 && seeds?.chosenFor?.audiences?.join() === "real estate agents,home sellers", s.out.slice(0, 500) + JSON.stringify(seeds?.chosenFor));
      const s2 = await node2("research-seeds.mjs", ["https://invented.test/", "--cwd", data, "--query", "boat moorings marlow"]);
      check("A4: searches named by hand are recorded for the read of today", s2.code === 0 && json(path.join(pewp, "research", "seeds.json"))?.chosenFor?.audiences?.join() === "first-time home buyers", s2.out.slice(0, 500));
      const ai = await node2("ai-oneshot.mjs", ["build", "https://invented.test/", "--cwd", data]), pf = path.join(pewp, "research", "ai-oneshot-prompt.json");
      const made = json(pf);
      if (made) { const { chosenFor, ...rest } = made; W(pf, rest); }
      const ai2 = await node2("ai-oneshot.mjs", ["build", "https://invented.test/", "--cwd", data]);
      check("A5: the AI questions record the audience, also when a build finds the same text in a file that records none", ai.code === 0 && ai2.code === 0 && made?.chosenFor?.audiences?.join() === "first-time home buyers" && json(pf)?.chosenFor?.audiences?.join() === "first-time home buyers", ai.out.slice(0, 500) + ai2.out.slice(0, 300));
      const RV = await imp(path.join(dir, "rivals.mjs")), reply = { rows: [{ name: "Rival Moorings", domain: "rival-moorings.test", platform: "web", kind: "other", evidenceUrl: "https://rival-moorings.test/", closeness: 4 }] };
      const rr = await RV.runClaudeStep({ mark: { playbook: "playbooks/rivals.md", modelKey: "rivals" }, skillDir: skill, pewp, env: stubEnv(path.join(tmp, "stub-rv"), JSON.stringify(reply)), timeoutMs: 30000, kill: guard.killTree });
      const cand = json(path.join(pewp, "research", "competitors-candidates.json"));
      check("A6: the rivals a Claude session proposes record the audience", rr.state === "RUN" && cand?.chosenFor?.audiences?.join() === "first-time home buyers", JSON.stringify({ rr, cand: cand?.chosenFor }));
      const RC = await imp(path.join(dir, "rivals-check.mjs"));
      let checked = "";
      try { await RC.checkRivals({ pewp, rdir: path.join(pewp, "research"), domain: "invented.test", business: biz }, { fetchFn: async () => { throw new Error("no network in a test"); }, edgeFn: async () => ({ error: "no edge in a test" }) }); } catch (e) { checked = e.message; }
      const prop = json(path.join(pewp, "research", "competitors-proposed.json"));
      check("A7: the checked rivals list keeps the audience the rivals were chosen for", prop?.rows?.length === 1 && prop.chosenFor?.audiences?.join() === "first-time home buyers", checked + JSON.stringify(prop?.chosenFor) + prop?.rows?.length);
    }
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "words that are not in the text are accepted", patches: [{ file: "business-read.mjs", from: "if (!held(formWords, q.form) || !held(dataWords, q.data))", to: "if (false)" }], expect: [/^R1:/] },
  { name: "a vaguer form is asked", patches: [{ file: "business-read.mjs", from: 'const SETTLED = ["same", "form is vaguer"]', to: 'const SETTLED = ["same"]' }], expect: [/^N1:/] },
  { name: "no answer counts as the same", patches: [{ file: "business-read.mjs", from: "if (!a) return refused(", to: 'if (!a) return { meaning: "same" }; if (!a) return refused(' }], expect: [/^R2:/, /^R4:/] },
  { name: "an unsure second audience is asked", patches: [{ file: "business-read.mjs", from: "return { form, fields, questions };", to: 'if (read.second) questions.push({ field: "second audience", form: "x", data: "x", rows: [] }); return { form, fields, questions };' }], expect: [/^N2:/] },
  { name: "a list with no recorded audience passes", patches: [{ file: "list-audience.mjs", from: "if (was && samePeopleSet(was, audiences))", to: "if (!was || samePeopleSet(was, audiences))" }], expect: [/^L3:/] },
  { name: "a stale list stops nothing", patches: [{ file: "plan-site.mjs", from: "if (lists.stale.length)", to: "if (false)" }], expect: [/^L1:/] },
  { name: "a mark ignores the audience", patches: [{ file: "list-audience.mjs", from: "samePeopleSet(m.audiences, audiences) && ", to: "" }], expect: [/^M5:/] },
  { name: "a mark holds for any list", patches: [{ file: "list-audience.mjs", from: " && m.sha256 === list.sha256", to: "" }], expect: [/^M6:/] },
  { name: "a refusal leaves the older plan signable", patches: [{ file: "plan-site.mjs", from: "fs.rmSync(older, { force: true });", to: "" }], expect: [/^W1:/, /^W2:/] },
  { name: "a group left out of the quotes is let through", patches: [{ file: "lib-phrase-sheet.mjs", from: 'if (left.length) return "it leaves out "', to: 'if (false) return "it leaves out "' }], expect: [/^C1:/] },
  { name: "two sides of one trade settle", patches: [{ file: "lib-phrase-sheet.mjs", from: "return d.some((p) => side(p, f)) || f.some((p) => side(p, d)) ?", to: "return false ?" }], expect: [/^C2:/] },
  { name: "a not in one text settles", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (negates(form) !== auds.some(negates))", to: "if (false)" }], expect: [/^C3:/] },
  { name: "the first of two answers is taken", patches: [{ file: "business-read.mjs", from: "if (answers.length > 1)", to: "if (false)" }], expect: [/^C4:/] },
  { name: "the word check drops the not", patches: [{ file: "lib-phrase-sheet.mjs", from: "!a.not === !b.not && ", to: "" }], expect: [/^C6:/] },
  { name: "a placeholder name marks a list", patches: [{ file: "list-audience.mjs", from: " || name === PLACEHOLDER", to: "" }], expect: [/^M8:/] },
  { name: "a file of searches is stamped with the read of today", patches: [{ file: "research-seeds.mjs", from: "const made = file ? brought : ", to: "const made = " }], expect: [/^A8:/] },
  { name: "rivals written in by hand take the audience of the proposed ones", patches: [{ file: "competitors-discover.mjs", from: "chosenFor = rows.length ? null : j?.chosenFor || null;", to: "chosenFor = j?.chosenFor || null;" }], expect: [/^A9:/] },
  { name: "a quote copied word by word is refused", patches: [{ file: "business-read.mjs", from: "list.every((w) => tokens(w).trim() !== \"\" && ", to: "list.every((w) => keys(w).size > 0 && " }], expect: [/^C7:/] },
  { name: "small words alone carry an answer", patches: [{ file: "business-read.mjs", from: " && list.some((w) => keys(w).size > 0);", to: ";" }], expect: [/^C8:/] },
  { name: "the searches take the read of today", patches: [{ file: "research-seeds.mjs", from: "const made = sheetChosenFor(ctx.pewp);", to: "const made = chosenForOf(withBusinessRead(ctx.pewp, ctx.business));" }], expect: [/^A3:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-audience-confirm.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "AUDIENCE CONFIRM", scenarios, MUTANTS, scriptsDir, argv: A }));
}
