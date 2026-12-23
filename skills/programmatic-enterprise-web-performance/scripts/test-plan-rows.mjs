// Usage: node test-plan-rows.mjs [--scripts <dir>] [--no-mutants] [--only <section letters>] [--json]
// Test of the plan's rows and the person's answers (job PLAN-ROWS; format.md of the job, agreed with PLATFORM): plan-site.mjs writes
// plan/pages.json (one row per page, lasting ids, rev), obeys answers/plan-answers.json, and approve.mjs signs no plan that still waits
// for an answer. Fixtures only, invented businesses, temporary folder. No network, no browser, no model.
// Mutants (run by the kit): each name says the line it breaks.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const EX_PAGES = J(path.join(here, "plan-rows-example-pages.json")), EX_ANSWERS = J(path.join(here, "plan-rows-example-answers.json"));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const AT = "2026-12-22T15:00:00Z", WHO = "Invented Person";

// A mutant runs only the sections its expected lines stand in; --only IJK runs those sections and their mutants (B and A stand in one section).
const ONLY = argv.includes("--only") ? argv[argv.indexOf("--only") + 1] : null;
const lettersOf = (mu) => { const l = mu.expect.map((e) => e.source.match(/^\^([A-Z])/)?.[1]); return l.every(Boolean) ? l.join("").replace(/B/g, "A") : null; };

async function scenarios(dir, mu = null) {
  const wanted = (mu && lettersOf(mu)) || ONLY, on = (letter) => !wanted || wanted.includes(letter);
  const R = [];
  const check = checker(R);
  const tmp = mkTmp("planrows");
  try {
    let lib = null; try { lib = await import(pathToFileURL(path.join(dir, "lib-plan-rows.mjs")).href); } catch (e) { check("X0: lib-plan-rows.mjs loads", false, e.message); }
    if (lib) {
      check("X0: lib-plan-rows.mjs loads", true);
      const badRow = EX_PAGES.rows.filter((r) => lib.revOfRow(r, r.note?.done ? 1 : 0) !== r.rev), badLine = EX_PAGES.leftOut.filter((l) => lib.revOfLine(l) !== l.rev);
      check("X1: the rev of every row and line of the agreed example comes out as written there", !badRow.length && !badLine.length, [...badRow, ...badLine].map((x) => x.id).join(","));
      const j = lib.judgeAnswers(EX_ANSWERS.answers, EX_PAGES, lib.emptyStore());
      check("X2: the agreed example answers: none refused; note, no, yes on maybe and yes on 'you said no' are to be done", !j.refused.length && JSON.stringify(j.todo.map((t) => t.what).sort()) === JSON.stringify(["no", "note", "unsay", "want"]) && j.yes.size === 2, JSON.stringify([j.refused, j.todo.map((t) => t.what), [...j.yes]]));
      const greenOf = (x) => (lib.greenOf ? lib.greenOf(x) : {});
      const green = (over = {}) => greenOf({ sells: { value: "yes" }, near: { value: "now" }, win: { value: "open" }, evidence: [{ what: "x", date: "2026-12-01", old: false }], ...over });
      const J0 = (value, reason = "not checked yet") => ({ value, reason });
      const badGreen = EX_PAGES.rows.filter((r) => JSON.stringify(greenOf(r)) !== JSON.stringify({ green: r.green, greenWhy: r.greenWhy }));
      check("X4: green and greenWhy of every row of the agreed example come out as written there", !badGreen.length, badGreen.map((r) => r.id).join(","));
      const cases = [[{}, null], [{ near: J0("choosing"), win: J0("narrow") }, null], [{ sells: J0(null) }, "Not checked yet: whether the client sells this"], [{ near: J0(null) }, "Not checked yet: how near the person is to hiring"],
        [{ win: J0(null) }, "Not checked yet: whether the client can win it"], [{ sells: J0("maybe") }, "Not sure that the client sells this"], [{ near: J0("learning") }, "The person is only learning, not choosing yet"],
        [{ win: J0("hard") }, "Hard to win: strong sites hold the first page"], [{ win: J0(null, "Google could not be read") }, "Not known whether the client can win it"], [{ evidence: [] }, "The proof is old"]];
      const wrong = cases.filter(([over, why]) => JSON.stringify(green(over)) !== JSON.stringify({ green: why === null, greenWhy: why }));
      check("X5: green, and each reason once: the first thing that is missing", !wrong.length, JSON.stringify(wrong.map(([o]) => [o, green(o)])));
      check("X6: all judgments good and only old proof is not green", JSON.stringify(green({ evidence: [{ what: "x", date: "2026-08-01", old: true }] })) === JSON.stringify({ green: false, greenWhy: "The proof is old" }));
      check("X7: green does not change the rev", lib.revOfRow(EX_PAGES.rows[0], 0) === lib.revOfRow({ ...EX_PAGES.rows[0], green: false, greenWhy: "The proof is old" }, 0));
      let big = null; try { lib.pagesText({ rows: [{ x: "y".repeat(1100000) }] }); } catch (e) { big = e.message; }
      check("X3: a pages.json above 1 MB stops and says so, never cut", !!big && /1 MB/.test(big), big);
    }

    const mk = (name, edit) => {
      const pewp = path.join(tmp, name);
      fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
      if (edit) { const t = J(path.join(pewp, "targets.json")); edit(t); fs.writeFileSync(path.join(pewp, "targets.json"), JSON.stringify(t, null, 1)); }
      return pewp;
    };
    const node = (args) => spawnSync(process.execPath, args, { encoding: "utf8", timeout: 120000 });
    const plan = (pewp) => node([path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, "--as-step"]);
    const approve = (pewp, kind) => node([path.join(dir, "approve.mjs"), "x", kind, "--by", WHO, "--pewp", pewp]);
    const raw = (pewp, f) => { try { return fs.readFileSync(path.join(pewp, ...f.split("/")), "utf8"); } catch { return ""; } };
    const js = (pewp, f) => { try { return JSON.parse(raw(pewp, f)); } catch { return null; } };
    const pages = (pewp) => js(pewp, "plan/pages.json") || { rows: [], leftOut: [] };
    const answer = (pewp, list) => { fs.mkdirSync(path.join(pewp, "answers"), { recursive: true }); fs.writeFileSync(path.join(pewp, "answers", "plan-answers.json"), typeof list === "string" ? list : JSON.stringify({ version: 1, planId: pages(pewp).planId, answers: list }, null, 1)); };
    const a = (row, what, reason = null) => ({ id: row.id, rev: row.rev, answer: what, reason, by: WHO, at: AT });
    const yesAll = (pewp) => pages(pewp).rows.map((r) => a(r, "yes"));
    const byAddr = (pewp, address) => pages(pewp).rows.find((r) => r.page.address === address);
    const others = (doc, ...ids) => new Map(doc.rows.filter((r) => !ids.includes(r.id)).map((r) => [r.id, JSON.stringify(r)]));
    const sameRows = (was, now) => was.size > 0 && [...was].every(([id, s]) => JSON.stringify(now.rows.find((r) => r.id === id)) === s);
    // a second group on the same town that nothing supports, and a second local page to say No to
    const extra = (t) => {
      const base = t.clusters.find((x) => x.id === "c-agent-roseville");
      t.clusters.push({ ...base, id: "c-hot-tub", primaryQuery: "hot tub installer roseville ca", queries: ["hot tub installer roseville ca"], targetPage: "new", volume: { ...base.volume, value: 0 }, priority: 1 });
    };

    const makeMaybe = (pewp) => {
      const doc = pages(pewp), l = doc.leftOut.find((x) => x.search.phrase === "hot tub installer roseville ca");
      if (!l || !lib) return null;
      l.kind = "maybe: your answer needed"; l.needsAnswer = true; l.rev = lib.revOfLine(l);
      fs.writeFileSync(path.join(pewp, "plan", "pages.json"), JSON.stringify(doc, null, 1) + "\n");
      return l;
    };
    if (on("A")) try {
    // (a) the file
    const p = mk("a", extra), r1 = plan(p), d1 = pages(p), sm = js(p, "plan/sitemap.json") || { pages: [] };
    check("A0: plan-site passes", r1.status === 0, r1.status + " " + r1.stdout + r1.stderr);
    check("A1: pages.json: version 1, a planId, madeAt, one row per page of the sitemap", d1.version === 1 && /^plan-[0-9a-f]{12}$/.test(d1.planId) && !!d1.madeAt && d1.rows.length > 1 && JSON.stringify(d1.rows.map((r) => r.page.address)) === JSON.stringify(sm.pages.map((x) => x.path)), JSON.stringify([d1.planId, d1.rows.length, sm.pages.length]));
    const keys = (o) => Object.keys(o || {}).join(",");
    check("A2: a row and a left-out line have the agreed fields in the agreed order", keys(d1.rows[0]) === keys(EX_PAGES.rows[0]) && keys(d1.rows[0]?.page) === keys(EX_PAGES.rows[0].page) && keys(d1.rows[0]?.search) === keys(EX_PAGES.rows[0].search) && d1.leftOut.length > 0 && d1.leftOut.every((l) => keys(l) === keys(EX_PAGES.leftOut[0])), keys(d1.rows[0]) + " | " + keys(d1.leftOut[0]));
    check("A3: the three judgments are 'not checked yet', never a guess", d1.rows.every((r) => ["sells", "near", "win"].every((k) => JSON.stringify(r[k]) === JSON.stringify({ value: null, reason: "not checked yet", source: null, date: null }))), JSON.stringify(d1.rows[0]?.sells));
    check("A8: today's plans have no green row: nothing is checked yet", d1.rows.length > 0 && d1.rows.every((r) => r.green === false && r.greenWhy === "Not checked yet: whether the client sells this"), JSON.stringify(d1.rows[0]));
    // a plan with a page no search group stands behind (the home page), so every kind of the count line is read
    const h9 = mk("h9", (x) => { for (const c of x.clusters) if (c.targetPage === "/") c.targetPage = "new"; }); plan(h9);
    const summary = raw(h9, "plan/summary.md"), count = summary.split("\n").find((l) => / pages: /.test(l)) || "", parts = (count.split(". ")[0].split(" pages: ")[1] || "").split(", ").map((x) => parseInt(x, 10)), total = pages(h9).rows.length;
    check("A9: the summary counts the pages by what they are and the kinds add up to the number of pages", total > 0 && parseInt(count, 10) === total && /every site needs \(home page\)/.test(count) && parts.reduce((s, x) => s + x, 0) === total && /links between the pages/.test(count), count);
    check("A10: no word a client would not know stands in summary.md", summary.length > 0 && !/\b(clusters?|spokes?|hubs?|support pages?|intents?|slugs?)\b/i.test(summary), (summary.match(/.*\b(clusters?|spokes?|hubs?|support|intents?|slugs?)\b.*/i) || [""])[0]);
    const ids = [...d1.rows, ...d1.leftOut].map((x) => x.id);
    check("A4: every id is p- and 10 characters, no id twice; every rev fits its row", ids.length > 0 && ids.every((i) => /^p-[0-9a-f]{10}$/.test(i)) && new Set(ids).size === ids.length && !!lib && d1.rows.every((r) => r.rev === lib.revOfRow(r, 0)), ids.join(","));
    check("A5: the digest the person signs holds plan/pages.json", (js(p, "plan/digest.json")?.files || []).some((f) => f.path === "pages.json"));
    const before = raw(p, "plan/pages.json"); plan(p);
    check("A6: the same run again writes the same pages.json byte for byte", !!before && raw(p, "plan/pages.json") === before);

    // (b) the same client planned again: other wording, other group ids, other order
    const t = J(path.join(p, "targets.json"));
    const was = new Map(d1.rows.map((r) => [r.page.address, r.id]));
    for (const c of t.clusters) { c.id += "-v2"; if (c.id === "c-agent-roseville-v2") { c.primaryQuery = "real estate agent in roseville ca"; c.queries = [c.primaryQuery, ...c.queries]; } }
    t.clusters.reverse();
    t.clusters.push({ ...t.clusters.find((x) => x.id === "c-agent-roseville-v2"), id: "c-agent-lincoln", primaryQuery: "property manager in lincoln ca", queries: ["property manager in lincoln ca"], location: "Lincoln, CA", targetPage: "new", priority: 1 });
    fs.writeFileSync(path.join(p, "targets.json"), JSON.stringify(t, null, 1));
    const r2 = plan(p), d2 = pages(p);
    const kept = d2.rows.filter((r) => was.has(r.page.address));
    check("B1: planned again with a new wording and order: every page keeps its id", r2.status === 0 && kept.length === was.size && kept.every((r) => r.id === was.get(r.page.address)), r2.stdout + JSON.stringify(d2.rows.map((r) => [r.page.address, r.id])));
    const renamed = d2.rows.find((r) => r.search.phrase === "real estate agent in roseville ca");
    check("B2: the page whose words changed keeps its id and is 'changed'", !!renamed && [...was.values()].includes(renamed.id) && renamed.state === "changed", JSON.stringify(renamed));
    const fresh = d2.rows.filter((r) => !was.has(r.page.address));
    check("B3: a new page gets a new id", fresh.length === 1 && ![...was.values()].includes(fresh[0].id) && fresh[0].state === "new", JSON.stringify(fresh));

    } catch (e) { check("A: the section runs to its end", false, e.message); }
    if (on("A")) try {
    // evidence: what data stands behind the row, with its date, and whether it is old (more than 30 days)
    const v = mk("ev");
    fs.mkdirSync(path.join(v, "research"), { recursive: true }); fs.mkdirSync(path.join(v, "measure", "2026-10-21"), { recursive: true });
    fs.writeFileSync(path.join(v, "research", "serp.json"), JSON.stringify({ captures: [{ query: "real estate agent roseville ca", fetchedAt: "2026-08-02T10:00:00Z", organic: [{ url: "https://a.invalid/x", domain: "a.invalid", title: "x" }] }] }));
    fs.writeFileSync(path.join(v, "measure", "2026-10-21", "gsc.json"), JSON.stringify({ status: "ok", fetchedAt: "2026-10-21T08:00:00Z", windows: { current: { start: "2026-09-23", end: "2026-10-20" } }, tables: { current: { query: [{ keys: ["real estate agent roseville ca"], impressions: 9, clicks: 1, position: 12 }] } } }));
    const rv = plan(v), ev = pages(v).rows.find((r) => r.search.phrase === "real estate agent roseville ca")?.evidence;
    check("A7: a row names the data behind it, each with its date, old when more than 30 days", JSON.stringify(ev) === JSON.stringify([{ what: "Google results page", date: "2026-08-02", old: true }, { what: "Search Console", date: "2026-10-20", old: false }]), rv.status + " " + JSON.stringify(ev));
    } catch (e) { check("A7: the section runs to its end", false, e.message); }
    if (on("C")) try {
    // (c) a No
    const c = mk("c", extra); plan(c);
    const c1 = pages(c), victim = c1.rows.find((r) => r.page.address !== "/" && r.search.phrase && r.page.address !== "/areas-we-serve/");
    const rest = others(c1, victim.id);
    answer(c, [...yesAll(c).filter((x) => x.id !== victim.id), a(victim, "no", "We stopped doing this in November")]);
    const rc = plan(c), c2 = pages(c);
    const line = c2.leftOut.find((l) => l.id === victim.id);
    check("C1: a No: the page leaves the plan and stands in leftOut as 'you said no' with the reason", rc.status === 0 && !c2.rows.some((r) => r.id === victim.id) && line?.kind === "you said no" && /We stopped doing this in November/.test(line.reason) && line.needsAnswer === false, rc.stdout + JSON.stringify(line));
    check("C2: every other row stays byte for byte the same", sameRows(rest, c2) && c2.rows.length === rest.size, JSON.stringify(c2.rows.filter((r) => rest.get(r.id) !== JSON.stringify(r))).slice(0, 600));
    check("C3: a new planId and a new digest; the menu and the links no longer name the page; the summary does", c2.planId !== c1.planId && !raw(c, "plan/menu.json").includes(JSON.stringify(victim.page.address)) && !(js(c, "plan/sitemap.json")?.links || []).some((l) => l.to === victim.page.address) && raw(c, "plan/summary.md").includes("Left the plan after your answers") && raw(c, "plan/summary.md").includes(victim.page.address), raw(c, "plan/summary.md").slice(-900));
    const after = raw(c, "plan/pages.json"); const rc2 = plan(c);
    check("C4: the same answers file again changes nothing and is not refused (the No is spent)", rc2.status === 0 && raw(c, "plan/pages.json") === after, rc2.stdout);
    const tc = J(path.join(c, "targets.json")); for (const x of tc.clusters) x.id += "-again"; tc.clusters.reverse(); fs.writeFileSync(path.join(c, "targets.json"), JSON.stringify(tc, null, 1));
    const rc3 = plan(c), c3 = pages(c);
    check("C5: a new gather and a new plan: the page stays out, with the reason", rc3.status === 0 && !c3.rows.some((r) => r.id === victim.id || r.page.address === victim.page.address) && c3.leftOut.some((l) => l.id === victim.id && l.kind === "you said no" && /stopped doing this/.test(l.reason)), rc3.stdout + JSON.stringify(c3.leftOut.map((l) => [l.id, l.kind])));
    const said = c3.leftOut.find((l) => l.id === victim.id);
    answer(c, [a(said, "yes", "We do it again")]);
    const rc4 = plan(c), c4 = pages(c);
    check("C6: Yes on 'you said no' takes the No away and the data judges the page again", rc4.status === 0 && c4.rows.some((r) => r.id === victim.id && r.state === "new") && !c4.leftOut.some((l) => l.id === victim.id), rc4.stdout + JSON.stringify(c4.leftOut.map((l) => [l.id, l.kind])));

    } catch (e) { check("C: the section runs to its end", false, e.message); }
    if (on("D")) try {
    // (d) a Note
    const n = mk("d", extra); plan(n);
    const n1 = pages(n), noted = n1.rows.find((r) => r.page.address !== "/" && r.search.phrase), briefsOf = () => new Map(js(n, "plan/sitemap.json").pages.map((x) => [x.path, raw(n, x.brief)]));
    const b1 = briefsOf(), nrest = others(n1, noted.id);
    answer(n, [a(noted, "note", "Name the three parts of town we know best")]);
    const rn = plan(n), n2 = pages(n), row = n2.rows.find((r) => r.id === noted.id), b2 = briefsOf();
    check("D1: a Note: that row has the note, done, a new rev and the state 'changed'", rn.status === 0 && row?.note?.done === true && row.note.text === "Name the three parts of town we know best" && row.note.by === WHO && row.note.at === AT && row.rev !== noted.rev && row.state === "changed", rn.stdout + JSON.stringify(row));
    check("D2: every other row stays byte for byte the same", sameRows(nrest, n2) && n2.rows.length === n1.rows.length);
    check("D3: only that page's brief is made again, with the note in it", !!b2.get(noted.page.address)?.includes("Name the three parts of town we know best") && [...b1].every(([k, v]) => k === noted.page.address || b2.get(k) === v), [...b1].filter(([k, v]) => b2.get(k) !== v).map(([k]) => k).join(","));

    } catch (e) { check("D: the section runs to its end", false, e.message); }
    if (on("E")) try {
    // (e) a maybe: the line is written by hand (no step of this tree makes one yet)
    const m = mk("e", extra); plan(m);
    const ml = makeMaybe(m);
    if (ml) answer(m, [a(ml, "yes", "We do this too")]);
    const rm = plan(m), m2 = pages(m);
    check("E1: Yes on a maybe: the page is planned and comes back as a new row to be judged", !!ml && rm.status === 0 && m2.rows.some((r) => r.id === ml.id && r.state === "new") && !m2.leftOut.some((l) => l.id === ml.id), rm.stdout + JSON.stringify(ml));
    const m3 = mk("e2", extra); plan(m3);
    const ml3 = makeMaybe(m3);
    if (ml3) answer(m3, [a(ml3, "no", "Never")]);
    plan(m3);
    check("E2: No on a maybe: out for good, as 'you said no'", !!ml3 && pages(m3).leftOut.some((l) => l.id === ml3.id && l.kind === "you said no") && !pages(m3).rows.some((r) => r.id === ml3.id));

    } catch (e) { check("E: the section runs to its end", false, e.message); }
    if (on("F")) try {
    // (f) refusals: named, nothing written
    const f = mk("f", extra); plan(f);
    const f1 = pages(f), frow = f1.rows.find((r) => r.page.address !== "/"), home = f1.rows.find((r) => r.page.address === "/"), other = f1.leftOut.find((l) => l.kind === "no data"), held = raw(f, "plan/pages.json");
    const refused = (name, list, re, id) => {
      answer(f, list);
      const r = plan(f);
      check("F " + name + ": BLOCKED with the name, pages.json unchanged", r.status === 3 && /BLOCKED: /.test(r.stdout) && re.test(r.stdout) && (!id || r.stdout.includes(id)) && raw(f, "plan/pages.json") === held, r.status + " " + r.stdout);
    };
    refused("unknown id", [{ ...a(frow, "no", "x"), id: "p-0000000000" }], /no page or line/, "p-0000000000");
    refused("wrong rev", [{ ...a(frow, "no", "x"), rev: "000000000000" }], /not the current/, frow.id);
    refused("no person", [{ ...a(frow, "yes"), by: "" }], /name and time/, frow.id);
    refused("no time", [{ ...a(frow, "note", "x"), at: null }], /name and time/, frow.id);
    refused("a No without a reason", [a(frow, "no", "  ")], /reason/, frow.id);
    refused("an answer on a line that takes none", [a(other, "yes")], /takes no answer/, other?.id);
    refused("a No on the home page", [a(home, "no", "x")], /home page/, home?.id);
    refused("a file broken half-way", '{ "version": 1, "answers": [ {"id": "' + frow.id + '"', /refused whole/);
    answer(f, [{ ...a(frow, "yes"), rev: "000000000000" }]);
    const rs = plan(f);
    check("F9: a Yes on another rev does not stop the plan and is named as asked again", rs.status === 0 && new RegExp("asked again.*" + frow.id).test(rs.stdout), rs.status + " " + rs.stdout);
    answer(f, pages(f).rows.filter((r) => r.page.address !== "/").map((r) => a(r, "no", "none")));
    const rn0 = plan(f);
    check("F10: a No on every page: BLOCKED, no page would be left", rn0.status === 3 && /no page would be left/.test(rn0.stdout) && raw(f, "plan/pages.json") === held, rn0.status + " " + rn0.stdout);

    } catch (e) { check("F: the section runs to its end", false, e.message); }
    if (on("G")) try {
    // (g) the wall in approve.mjs
    const s = mk("g", extra); plan(s);
    const ra = approve(s, "targets");
    const sign = () => { const r = approve(s, "plan"); return { status: r.status, out: r.stdout + r.stderr, lock: js(s, "approved/lock.json")?.plan || null }; };
    const g0 = sign();
    check("G0: no answers file: the plan is signed as before", ra.status === 0 && g0.status === 0 && !!g0.lock && !("answersSha256" in g0.lock), ra.stdout + g0.out);
    const all = yesAll(s), first = pages(s).rows[1];
    const wall = (name, list, re, id) => {
      answer(s, list);
      const r = sign();
      check("G " + name + ": no signature, with the name", r.status === 1 && /FAIL approve/.test(r.out) && re.test(r.out) && (!id || r.out.includes(id)), r.status + " " + r.out);
    };
    wall("a row without an answer", all.filter((x) => x.id !== first.id), /no answer that fits/, first.id);
    wall("a Yes on another rev", all.map((x) => (x.id === first.id ? { ...x, rev: "000000000000" } : x)), /no answer that fits/, first.id);
    wall("a No that is not used yet", all.map((x) => (x.id === first.id ? { ...x, answer: "no", reason: "x" } : x)), /not used yet/, first.id);
    wall("a Note that is not used yet", all.map((x) => (x.id === first.id ? { ...x, answer: "note", reason: "x" } : x)), /not used yet/, first.id);
    wall("an unknown id", [...all, { ...all[0], id: "p-0000000000" }], /no page or line/, "p-0000000000");
    wall("an answer without a person", all.map((x) => (x.id === first.id ? { ...x, by: null } : x)), /name and time/, first.id);
    wall("a file broken half-way", "{ \"version\": 1, \"answers\": [", /refused whole/);
    answer(s, all);
    const g1 = sign();
    check("G1: a Yes on every row: signed, and the signature records the sha256 of plan-answers.json", g1.status === 0 && g1.lock?.answersSha256 === sha(fs.readFileSync(path.join(s, "answers", "plan-answers.json"))), g1.out);
    answer(s, all.map((x) => ({ ...x, at: "2026-12-23T08:00:00Z" })));
    const g2 = sign();
    check("G2: other answers for the same plan are recorded anew", g2.status === 0 && g2.lock?.answersSha256 === sha(fs.readFileSync(path.join(s, "answers", "plan-answers.json"))), g2.out);
    const ml2 = makeMaybe(s);
    const { writePlanDigest } = await import(pathToFileURL(path.join(dir, "lib-plan-digest.mjs")).href);
    writePlanDigest(path.join(s, "plan"));
    wall("a maybe without an answer", all, /no answer that fits/, ml2?.id);
    if (ml2) { answer(s, [...all, a(ml2, "yes")]); plan(s); answer(s, [...all, a(ml2, "yes")]); }
    const g3 = sign();
    check("G3: after the maybe is used its new row waits for its own answer", !!ml2 && g3.status === 1 && g3.out.includes(ml2.id) && /no answer that fits/.test(g3.out), g3.out);
    fs.rmSync(path.join(s, "answers"), { recursive: true, force: true });
    const g4 = sign();
    check("G4: answers were used and the file is gone: no signature", g4.status === 1 && /plan-answers\.json is missing/.test(g4.out), g4.out);

    } catch (e) { check("G: the section runs to its end", false, e.message); }
    if (on("H")) try {
    // (h) the step remakes the plan when the answers change
    const step = (J(path.join(dir, "..", "pipeline.json")).steps || []).find((x) => x.id === "page-plan");
    check("H1: page-plan is stale when answers/plan-answers.json changes", !!step?.staleOn?.includes("{pewp}/answers/plan-answers.json"), JSON.stringify(step?.staleOn));
    } catch (e) { check("H: the section runs to its end", false, e.message); }
    if (on("I")) try {
    // (i) a No takes its page only: the AI question that was to improve it leaves with it, the list of towns and every other row stay
    const pmLib = await import(pathToFileURL(path.join(dir, "lib-prompt-map.mjs")).href);
    const ask = (prompt, scenario, fix) => ({ id: pmLib.promptId(prompt), prompt, scenario, comparison: "waiting a year versus acting now", constraint: "a budget of 500k", location: "Roseville, CA", sources: [{ kind: "forum", ref: "research/forums.json:3", seenAt: "2026-10-01", quote: "a question on a public forum" }], fix });
    const i = mk("i", extra);
    const better = ask("I am selling a house in Rocklin, is an agent better than selling alone when I need the money in 60 days?", "selling a Rocklin house on a 60 day clock", { kind: "improve-page", target: "/rocklin-ca/", note: "add the 60 day timeline" });
    const own = ask("First time buyer in Roseville, rent for two more years or buy now with 20 percent down?", "a first time buyer in Roseville", { kind: "new-page", target: "new", pageType: "situation", note: "no page answers this" });
    fs.mkdirSync(path.join(i, "research"), { recursive: true });
    fs.writeFileSync(path.join(i, "research", "prompt-map.json"), JSON.stringify({ step: "prompt-map", generatedAt: "2026-10-22", market: { country: "US", language: "en" }, rows: [better, own] }));
    plan(i);
    const towns = js(i, "plan/sitemap.json").pages.filter((x) => x.kind === "city-landing").length, at = PLAN_FLAGS.indexOf("--hub-min");
    const planI = () => node([path.join(dir, "plan-site.mjs"), i, ...PLAN_FLAGS.filter((_, k) => at < 0 || (k !== at && k !== at + 1)), "--hub-min", String(towns), "--as-step"]);
    const r0 = planI(), i1 = pages(i), page = byAddr(i, "/rocklin-ca/"), situation = i1.rows.find((r) => /^\/situations\//.test(r.page.address)), hub = byAddr(i, "/areas-we-serve/");
    const smI = js(i, "plan/sitemap.json");
    check("I0: address, title, main search, town and other searches of every row are those of plan/sitemap.json and of the page's brief", r0.status === 0 && i1.rows.length === smI.pages.length && i1.rows.every((r) => {
      const s = smI.pages.find((x) => x.path === r.page.address), b = s ? raw(i, s.brief) : "";
      return !!s && s.title === r.page.title && (s.primaryQuery ?? null) === r.search.phrase && (!r.search.phrase || (s.location ?? null) === r.search.town) && b.includes("- Page: " + r.page.address + "\n") && b.includes("- Title: " + r.page.title + "\n") && (!r.search.phrase || b.includes("- Primary query: " + r.search.phrase + "\n")) && (!r.search.others.length || b.includes("- Secondary phrases: " + r.search.others.join("; ") + "\n"));
    }), r0.stdout + JSON.stringify(smI.pages[1]));
    const irest = others(i1, page?.id);
    answer(i, [...yesAll(i).filter((x) => x.id !== page?.id), a(page || {}, "no", "We left Rocklin")]);
    const ri = planI(), i2 = pages(i), cov = (id) => (js(i, "plan/prompt-coverage.json")?.rows || []).find((r) => r.id === id);
    check("I1: a No on a page that a signed AI question improves: the page leaves and the question is listed as left out with that reason", ri.status === 0 && !!page && !i2.rows.some((r) => r.id === page.id) && cov(better.id)?.coveredBy === null && /left out/.test(cov(better.id)?.reason) && /We left Rocklin/.test(cov(better.id)?.reason) && raw(i, "plan/summary.md").includes("- " + better.prompt + ": the page /rocklin-ca/ left the plan. You said"), ri.status + " " + ri.stdout + JSON.stringify(cov(better.id)));
    check("I2: that No leaves the list of towns and every other row byte for byte the same", !!hub && sameRows(irest, i2) && i2.rows.length === irest.size, JSON.stringify([!!hub, i2.rows.map((r) => r.page.address)]));
    const twice = raw(i, "plan/pages.json"); planI();
    check("I3: the plan made again after it is the same bytes", !!twice && raw(i, "plan/pages.json") === twice);
    approve(i, "targets"); approve(i, "prompt-map");
    const si = approve(i, "plan");
    check("I4: the Yes on every other row still holds: the plan is signed", si.status === 0, si.stdout + si.stderr);
    if (situation) answer(i, [a(situation, "no", "Not our kind of question")]);
    planI();
    check("I5: a No on an AI question's own page: listed as left out with that reason", !!situation && !byAddr(i, situation.page.address) && cov(own.id)?.coveredBy === null && /left out.*Not our kind of question/.test(cov(own.id)?.reason), JSON.stringify(cov(own.id)));
    } catch (e) { check("I: the section runs to its end", false, e.message); }
    if (on("J")) try {
    // (j) an answer outlives what new research does to its page
    const k = path.join(tmp, "j"), w = (f, o) => { const x = path.join(k, ...f.split("/")); fs.mkdirSync(path.dirname(x), { recursive: true }); fs.writeFileSync(x, JSON.stringify(o)); };
    const row = { ...EX_PAGES.rows[0], id: "p-000000000a", note: null }, joined = lib.lineOf({ id: "p-000000000b", phrase: "same in other words", town: null, kind: "joined", reason: "x", joinedInto: row.id });
    row.rev = lib.revOfRow(row, 0);
    const id = (x, phrase) => ({ id: x, client: "x.invalid", need: phrase, town: null, address: null, phrases: [phrase] });
    const open = (list) => { w("plan/pages.json", { version: 1, planId: "plan-x", madeAt: AT, rows: [row], leftOut: [joined] }); w("plan-ids.json", { ...lib.emptyStore(), ids: [id(row.id, "one"), id(joined.id, "two"), id("p-000000000c", "three")] }); w("answers/plan-answers.json", { version: 1, planId: "plan-x", answers: list }); return lib.openPlan(k); };
    const j1 = open([a(row, "no", "Not ours")]);
    check("J1: a No on a page holds for the page joined into it, when new research turns the two round", !j1.blocked && lib.saidNo(j1, joined.id) && /Not ours/.test(lib.noText(j1, joined.id)), JSON.stringify(j1.blocked));
    const j2 = open([a({ id: "p-000000000c", rev: "0123456789ab" }, "no", "Never")]);
    check("J2: a No on a page that new research left out is kept", !j2.blocked && lib.saidNo(j2, "p-000000000c"), JSON.stringify(j2.blocked));
    const j3 = open([a({ id: "p-000000000c", rev: "0123456789ab" }, "yes"), a({ id: joined.id, rev: "0123456789ab" }, "yes"), a(row, "yes")]);
    check("J3: a Yes on a page that is gone or joined since does not stop the plan or the signature", !j3.blocked && !lib.signingProblems(k, path.join(k, "plan")).problems.length && !lib.signingProblems(k, path.join(k, "plan")).open.length, JSON.stringify([j3.blocked, lib.signingProblems(k, path.join(k, "plan"))]));
    const held = (address, want) => lib.heldAddress({ prev: { rows: [{ id: "x", page: { address } }] } }, "x", want);
    check("J4: a page keeps its numbered address when the page that held the plain one leaves", held("/tubs-2/", "/tubs/") === "/tubs-2/" && held("/tubs-big/", "/tubs/") === null && held("/tubs/", "/spas/") === null);
    } catch (e) { check("J: the section runs to its end", false, e.message); }
    if (on("K")) try {
    // (k) the draft door: a rule signs, the rows no person has judged pass, the lock says so
    const s = mk("k", extra); plan(s); approve(s, "targets");
    const sign = (...more) => { const r = node([path.join(dir, "approve.mjs"), "x", "plan", "--by", WHO, "--pewp", s, ...more]); return { status: r.status, out: r.stdout + r.stderr, lock: js(s, "approved/lock.json")?.plan || null }; };
    const all = yesAll(s), first = pages(s).rows[1];
    answer(s, all.slice(2));
    const k0 = sign(), k1 = sign("--draft");
    check("K1: open rows: no person signs, a draft signature passes and is recorded as 'draft: by rule'", k0.status === 1 && !k0.lock && k1.status === 0 && k1.lock?.draft === "draft: by rule" && /draft: by rule/.test(k1.out), k0.out + k1.out);
    answer(s, all);
    const k2 = sign(), k3 = sign("--draft");
    check("K2: a person signs over the draft, and a draft does not take his signature away", k2.status === 0 && !!k2.lock && !("draft" in k2.lock) && k3.status === 0 && JSON.stringify(k3.lock) === JSON.stringify(k2.lock), k2.out + k3.out);
    answer(s, all.map((x) => (x.id === first.id ? { ...x, answer: "no", reason: "x" } : x)));
    const k4 = sign("--draft");
    check("K3: a No that is not used yet stops a draft too", k4.status === 1 && /not used yet/.test(k4.out), k4.out);
    check("K4: --draft on another kind is refused", node([path.join(dir, "approve.mjs"), "x", "targets", "--by", WHO, "--pewp", s, "--draft"]).status === 2);
    } catch (e) { check("K: the section runs to its end", false, e.message); }
  } finally { rmTmp(tmp); }
  return R;
}

const MUTANTS = [
  { name: "a No is forgotten", patches: [{ file: "lib-plan-rows.mjs", from: "store.no[id] = {", to: "store.forgot = {" }], expect: [/^C1:/] },
  { name: "a remake rebuilds the rows that did not change", patches: [{ file: "lib-plan-rows.mjs", from: "return same(was, row, using) ? was : row;", to: "return row;" }], expect: [/^C2:/] },
  { name: "the id is made again from the words", patches: [{ file: "lib-plan-rows.mjs", from: "const known = store.ids.filter((e) => !claimed.has(e.id));", to: "const known = [];" }], expect: [/^B1:/] },
  { name: "a Note does not reach the brief", patches: [{ file: "plan-site.mjs", from: "briefMd(pg) + planRows.noteText(answered, pg.rowId)", to: "briefMd(pg)" }], expect: [/^D3:/] },
  { name: "an unknown id is dropped in silence", patches: [{ file: "lib-plan-rows.mjs", from: "if (!target) { refuse(\"no page or line of this plan has this id\"); continue; }", to: "if (!target) continue;" }], expect: [/unknown id/] },
  { name: "the wall signs a row without an answer", patches: [{ file: "lib-plan-rows.mjs", from: "if (!judged.yes.has(r.id) && !waiting.has(r.id)) open.push", to: "if (false) open.push" }], expect: [/^G a row without an answer/] },
  { name: "the wall signs while an answer is not used", patches: [{ file: "lib-plan-rows.mjs", from: "for (const t of judged.todo) problems.push", to: "for (const t of []) problems.push" }], expect: [/not used yet/] },
  { name: "old proof counts as proof for green", patches: [{ file: "lib-plan-rows.mjs", from: "!(evidence || []).some((e) => e.old === false)", to: "false" }], expect: [/^X6:/] },
  { name: "the summary counts one page too many", patches: [{ file: "plan-site.mjs", from: "needed.length} every site needs", to: "needed.length + 1} every site needs" }], expect: [/^A9:/] },
  { name: "the signature does not record the answers", patches: [{ file: "approve.mjs", from: "...(wall.sha ? { answersSha256: wall.sha } : {}), ", to: "" }], expect: [/^G1:/] },
  { name: "an AI question stops the plan when its page leaves", patches: [{ file: "plan-site.mjs", from: "normPath, refusedAt);", to: "normPath);" }], expect: [/^I1:/] },
  { name: "a No on a town takes the list of towns with it", patches: [{ file: "plan-site.mjs", from: "cityPages.length + refusedTowns >=", to: "cityPages.length >=" }], expect: [/^I2:/] },
  { name: "a No on an AI question's page gives no reason", patches: [{ file: "plan-site.mjs", from: "route.left.push({ row: r, reason: planRows.noText(answered, id) });", to: "{}" }], expect: [/^I5:/] },
  { name: "a No forgets the page joined into it", patches: [{ file: "lib-plan-rows.mjs", from: "joined: joinedTo(id), ", to: "" }], expect: [/^J1:/] },
  { name: "a No on a page that is gone is dropped", patches: [{ file: "lib-plan-rows.mjs", from: "if (a.answer === \"no\" && !noOf(store, a.id)) todo.push", to: "if (false) todo.push" }], expect: [/^J2:/] },
  { name: "a Yes on a page joined since stops the plan", patches: [{ file: "lib-plan-rows.mjs", from: "if (a.answer === \"yes\") stale.push(a.id); else", to: "if (row && a.answer === \"yes\") stale.push(a.id); else" }], expect: [/^J3:/] },
  { name: "a numbered address moves up", patches: [{ file: "lib-plan-rows.mjs", from: "? was : null;", to: "? null : null;" }], expect: [/^J4:/] },
  { name: "a draft is not marked", patches: [{ file: "approve.mjs", from: "...(draft ? { draft: DRAFT_WORDS } : {}), ", to: "" }], expect: [/^K1:/] },
  { name: "a draft stands for a person's signature", patches: [{ file: "approve.mjs", from: " && (draft || !lock.plan.draft);", to: ";" }], expect: [/^K2:/] },
  { name: "a draft passes an unused answer", patches: [{ file: "approve.mjs", from: "draft ? wall.problems : [", to: "draft ? [] : [" }], expect: [/^K3:/] },
];

process.exitCode = await main({ label: "PLAN ROWS", scenarios, MUTANTS: ONLY ? MUTANTS.filter((m) => lettersOf(m)?.split("").every((l) => ONLY.includes(l))) : MUTANTS, scriptsDir, argv });
