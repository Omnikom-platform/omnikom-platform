#!/usr/bin/env node
// CHAIN-2: who the client is, without one question. intake --read fills its empty fields from the first read of a snapshot (a stub stands in for claude), and the
// invented businesses of two trades go on past approve-business and the seeds with nobody there. No network, no model.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, J, W } from "./lib-test-kit.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));

// the invented sites are served to the read as a snapshot saves them; the stub answers what the reader would
const STUB = 'let s="";process.stdin.on("data",(d)=>{s+=d});process.stdin.on("end",()=>{require("fs").writeFileSync(process.env.STUB_SEEN,s);process.stdout.write(JSON.stringify({type:"result",subtype:"success",is_error:false,result:process.env.STUB_RESULT,usage:{input_tokens:1,output_tokens:1},total_cost_usd:0}))});';
const Q = (file, quote) => ({ file, quote });
const HOME = "business-read/pages/home.txt", WORK = "business-read/pages/work.txt";
const SITES = {
  piano: {
    host: "quillfeather.test",
    pages: { home: ["Quillfeather tunes pianos for homes and schools in Brindlemoor and Otter Vale.", "Book a tuning visit online this week.", "Call us at (503) 555-0188.", "We drive all over western Oregon."], work: ["Parents and music teachers ask us to tune and repair upright pianos every autumn."] },
    reply: {
      siteType: { value: "piano tuning service for homes", quotes: [Q(HOME, "tunes pianos for homes and schools")] },
      name: { value: "Quillfeather", quotes: [Q(HOME, "Quillfeather tunes pianos")] },
      trade: { value: "piano tuner", file: "general", quotes: [Q(HOME, "tunes pianos for homes")] },
      audiences: [{ value: "parents and music teachers", quotes: [Q(WORK, "Parents and music teachers ask us")] }],
      offer: { value: "piano tuning and repair", quotes: [Q(WORK, "tune and repair upright pianos")] },
      services: [{ value: "piano tuning", quotes: [Q(HOME, "tunes pianos for homes and schools")] }, { value: "piano repair", quotes: [Q(WORK, "tune and repair upright pianos")] }, { value: "organ building", quotes: [Q(WORK, "we build church organs")] }],
      goals: [{ value: "bookings", quotes: [Q(HOME, "Book a tuning visit")] }],
      places: [{ value: "Brindlemoor", quotes: [Q(HOME, "in Brindlemoor and Otter Vale")] }, { value: "Otter Vale", quotes: [Q(HOME, "in Brindlemoor and Otter Vale")] }, { value: "Atlantis", quotes: [Q(HOME, "in Brindlemoor and Otter Vale")] }],
    },
  },
  va: {
    host: "harborlantern.test",
    pages: { home: ["Harbor Lantern places virtual assistants with small firms anywhere in the world.", "Request a call to hire your assistant."], work: ["Busy founders hand their inbox and calendar to our virtual assistants."] },
    reply: {
      siteType: { value: "virtual assistant service for small firms", quotes: [Q(HOME, "places virtual assistants with small firms")] },
      trade: { value: "virtual assistant service", file: "b2b-staffing-service", quotes: [Q(HOME, "places virtual assistants")] },
      audiences: [{ value: "busy founders", quotes: [Q(WORK, "Busy founders hand their inbox")] }],
      offer: { value: "virtual assistants for inbox and calendar", quotes: [Q(WORK, "their inbox and calendar to our virtual assistants")] },
      goals: [{ value: "calls", quotes: [Q(HOME, "Request a call")] }],
      notLocal: { value: "online", quotes: [Q(HOME, "small firms anywhere in the world")] },
    },
  },
};

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("firstread");
  const skill = fs.existsSync(path.join(dir, "..", "rules", "industries")) ? path.resolve(dir, "..") : path.resolve(here, "..");
  const rules = path.join(tmp, "rules");
  fs.cpSync(path.join(skill, "rules"), rules, { recursive: true });
  const general = path.join(rules, "industries", "general.json"); // a stand-in where the real general file is not there yet
  if (!fs.existsSync(general)) W(general, { ...J(path.join(rules, "industries", "editorial-media.json")), slug: "general", title: "General local or online service business" });
  const stub = path.join(tmp, "stub-claude.cjs"); W(stub, STUB);
  const before = process.env.PEWP_RULES_DIR; process.env.PEWP_RULES_DIR = rules;
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const script = (f, args) => spawnSync(process.execPath, [path.join(dir, f), ...args], { encoding: "utf8", timeout: 180000, windowsHide: true });
  const said = (r) => (r.status + " " + r.stdout + r.stderr).slice(-600);
  try {
    const { context } = await imp("research-lib.mjs"), intake = await imp("intake.mjs");
    for (const [label, site] of Object.entries(SITES)) {
      const url = "https://" + site.host + "/", home = path.join(tmp, label);
      fs.mkdirSync(home, { recursive: true });
      const { loc } = context(url, { cwd: home });
      const snap = path.join(loc.snapshots, "2026-01-05");
      W(path.join(snap, "_site.json"), { url, finishedAt: "2026-01-05T10:00:00.000Z", pages: Object.keys(site.pages).map((s) => ({ url: url + (s === "home" ? "" : s), slug: s, status: 200 })) });
      for (const [s, lines] of Object.entries(site.pages)) {
        const body = "<body><main>" + lines.map((l) => "<p>" + l + "</p>").join("") + "</main></body>";
        W(path.join(snap, "pages", s, "body.html"), body); W(path.join(snap, "pages", s, "head.html"), '<html lang="en"><head></head>');
      }
      // the form holds the name and the country, nothing else
      W(path.join(loc.pewp, "position.json"), { name: label === "piano" ? "Quillfeather Piano Tuning" : "Harbor Lantern VA", position: label === "piano" ? { language: "en" } : { country: "US", language: "en" }, answers: [] });
      const env = { ...process.env, PEWP_CLAUDE_CMD: stub, STUB_SEEN: path.join(tmp, label + "-seen.txt"), STUB_RESULT: JSON.stringify(site.reply) };
      const r = await intake.run(context(url, { cwd: home }), { read: true, env });
      check(label + ": intake ends complete with no question", r.status === "complete" && !(r.optional || []).length, JSON.stringify([r.status, r.readNote, (r.questions || []).map((q) => q.field), r.optional]));
      const b = J(path.join(loc.pewp, r.status === "complete" ? "business.json" : "business.draft.json"));
      for (const f of ["kind", "industry", "offer", "audience", "goals", "competitors", "brand.constraints", "existing.searchConsole"]) check(label + ": " + f + " is proposed and has its source", b.provenance[f] === "proposed" && !!b.sources?.[f], f + " " + b.provenance[f] + " " + b.sources?.[f]);
      check(label + ": the source of the offer is its page and quote", /work.*: "/.test(b.sources?.offer || ""), b.sources?.offer);
      check(label + ": a field the form gave stays", b.name === (label === "piano" ? "Quillfeather Piano Tuning" : "Harbor Lantern VA") && b.provenance.name === "owner", b.name + " " + b.provenance.name);
      check(label + ": what no site can tell is not asked yet", ["topEarner", "related", "notOffer"].every((f) => (b.notAsked || []).some((x) => x.field === f && x.state === "not asked yet")), JSON.stringify(b.notAsked));
      if (label === "piano") {
        check("piano: the country nobody handed over is read from the site, with its source", b.market.country === "US" && b.provenance["market.country"] === "proposed" && !!b.sources["market.country"], JSON.stringify([b.market, b.sources["market.country"]]));
        check("piano: services are the quoted names with their source", JSON.stringify(b.services) === '["piano tuning","piano repair"]' && /: "/.test(b.sources?.services || ""), JSON.stringify([b.services, b.sources?.services]));
        check("piano: the offer is the service names", b.offer === "piano tuning, piano repair", b.offer);
        check("piano: the trade in words is the kind, general the file", b.kind === "piano tuner" && b.industry === "general", b.kind + " / " + b.industry);
        check("piano: only towns a quote holds", JSON.stringify(b.locations?.[0]?.serviceArea) === '["Brindlemoor","Otter Vale"]', JSON.stringify(b.locations));
        check("piano: the phone is the site's own", b.phone === "(503) 555-0188", b.phone);
      } else {
        check("va: the trade file is one of the five", b.kind === "virtual assistant service" && b.industry === "b2b-staffing-service", b.kind + " / " + b.industry);
        check("va: not local, no town, reach online", Array.isArray(b.locations) && !b.locations.length && b.reach === "online", JSON.stringify([b.locations, b.reach]));
        check("va: a phone the site does not show is said as missing", !b.phone && (b.notAsked || []).some((x) => x.field === "phone"), JSON.stringify([b.phone, b.notAsked]));
      }
      for (const [step, f, args] of [["classify", "classify-business.mjs", [url]], ["approve-business", "sign-by-rule.mjs", [url, "business"]], ["seeds", "research-seeds.mjs", [url]], ["approve-seeds", "sign-by-rule.mjs", [url, "seeds"]]]) {
        const out = script(f, [...args, "--cwd", home]);
        check(label + ": " + step + " goes through with nobody there", out.status === 0, said(out));
        if (out.status !== 0) break;
      }
      if (label === "va") {
        const out = script("local-centres.mjs", [url, "--cwd", home]);
        check("va: the city step ends SKIPPED, not BLOCKED", out.status === 4 && /^SKIPPED:/m.test(out.stdout), said(out));
      }
    }
    // without --read nothing changes: the empty form still asks
    const home = path.join(tmp, "noread"), url = "https://noread.test/";
    fs.mkdirSync(home, { recursive: true });
    const r = await intake.run(context(url, { cwd: home }), {});
    check("without --read intake asks as before", r.status === "questions", r.status);
    // CHAIN-7: proposed searches worth "yes" become seeds for a draft, an assistant's question never, and the pages to read are not empty
    const seeds = await imp("research-seeds.mjs"), research = await imp("research.mjs"), sheet = await imp("lib-phrase-sheet.mjs");
    const pewp = path.join(tmp, "seedrun", ".pewp"), names = Array.from({ length: 20 }, (_, i) => "piano tuning plan " + String.fromCharCode(97 + i));
    const business = { name: "Quillfeather", domain: "quillfeather.test", market: { country: "US", language: "en" }, locations: [], notAsked: [], rankTracking: { devices: ["mobile"] } };
    W(path.join(pewp, "business.json"), business);
    W(path.join(pewp, "phrases.tsv"), "");
    sheet.addLines(pewp, [...names.map((p) => ({ engine: "claude", kind: "query", template: "claude", phrase: p, audience: "", place: "", vars: { phrase: { value: p, source: "claude phrases.md" } } }))]);
    W(path.join(pewp, "research", "phrase-worth.json"), { phrases: names.map((p) => ({ phrase: p, sells: { value: "yes" }, near: { value: "now" }, evidence: [], brand: false })) });
    const ctx = { pewp, rdir: path.join(pewp, "research"), business, market: business.market, domain: business.domain };
    await seeds.run(ctx, {});
    const q = J(path.join(pewp, "research", "seeds.json")).queries;
    check("20 proposed searches worth yes are 20 seeds, each from the client's page, not measured", q.length === 20 && q.every((x) => /^proposed from the client's own page .*not measured$/.test(x.from)), q.length + " " + JSON.stringify(q[0]));
    const req = research.captureRequests(ctx, {}, {});
    check("with no hand list the result pages to read are not empty", (req.items || []).length > 0, Object.keys(req).join(",") + " " + JSON.stringify(req).slice(0, 300));
  } catch (e) { check("the scenarios run", false, e.stack); } finally {
    if (before === undefined) delete process.env.PEWP_RULES_DIR; else process.env.PEWP_RULES_DIR = before;
    rmTmp(tmp);
  }
  return results;
}

const MUTANTS = [
  { name: "a town no quote holds is taken", patches: [{ file: "business-read.mjs", from: '"place: " + value(p), true', to: '"place: " + value(p), false' }], expect: /only towns/ },
  { name: "an empty list the read proposed blocks the signature", patches: [{ file: "sign-by-rule.mjs", from: "!noneYet && !hasValue(v)", to: "!hasValue(v)" }], expect: /approve-business/ },
];

if (isMain(import.meta.url)) await main({ label: "test-first-read", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) });
