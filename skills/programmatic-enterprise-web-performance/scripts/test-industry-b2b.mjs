// Usage: node test-industry-b2b.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the industry pack rules/industries/b2b-staffing-service.json (a managed staffing or outsourced team service sold to businesses): it loads and passes the item schema,
// position.mjs and intake.mjs accept its slug, plan-site.mjs lists every item of it, and gate-industry.mjs (GT-010) judges a small built site with it. Fixtures: an invented
// business (Invented Staffing Co, invented-staffing.test, Springfield IL) in a temp folder; no network. The rules folder is the real one, by explicit path.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const RULES = path.resolve(here, "..", "rules", "industries"), FIX = path.resolve(here, "..", "fixtures");
const CONTRACT = path.resolve(here, "..", "schemas", "profile-inputs.json");
process.env.PEWP_PROFILE_INPUTS ??= CONTRACT; // a mutant copy of the scripts folder has no schemas folder beside it
const SLUG = "b2b-staffing-service", TYPE = "dedicated staff on a monthly plan";
const ITEMS = ["PLACEHOLDER", "GUAR", "TOP", "NOLIC", "COMPLY", "FORM", "RESULTS", "DISC"].map((x) => "STF-" + x + "-001");
const AT = "2026-12-04T10:00:00.000Z";
const ans = (question, value, more = {}) => ({ question, item: "", value, source: "told", evidence: null, by_staff: "00000000-0000-4000-8000-000000000001", by_step: null, at: AT, confirmed: null, ...more });
const GOOD = (type = TYPE) => [ans("position.industry", SLUG), ans("position.type", type), ans("position.site", "https://invented-staffing.test"), ans("position.reach", "country"), ans("position.states", []),
  ans("position.place", { kind: "branch", city: "Springfield", state: "IL", address: "1 Invented Way", profile: "none" }, { item: "p1" })];

// the item schema of test-plan-gate.mjs (its G check), copied: every pack of the folder must pass it
const KNOWN = new Set(["licence-on-every-page", "business-text-on-every-page", "forbidden-phrases", "required-pages", "required-when-present", "forbidden-schema"]);
function itemProblems(pack) {
  const out = [], ids = new Set(), rx = (s, w) => { try { new RegExp(s, "i"); } catch (e) { out.push(w + ": " + e.message); } };
  for (const k of ["slug", "title", "jurisdiction", "notes"]) if (typeof pack[k] !== "string" || !pack[k].trim()) out.push("pack." + k + " missing");
  if (!Array.isArray(pack.sources) || !pack.sources.length) out.push("pack.sources missing");
  for (const it of pack.items || []) {
    const w = it.id || "(no id)";
    if (!/^[A-Z]{2,3}(?:-[A-Z0-9]+)+-\d{3}$/.test(it.id || "")) out.push(w + ": bad id");
    if (ids.has(it.id)) out.push(w + ": duplicate id"); ids.add(it.id);
    if (!KNOWN.has(it.type)) out.push(w + ": unknown type " + it.type);
    if (!["fail", "warn"].includes(it.severity)) out.push(w + ": severity");
    if (typeof it.description !== "string" || it.description.length < 15) out.push(w + ": description");
    if (typeof it.source !== "string" || it.source.length < 20) out.push(w + ": source");
    if (it.type === "forbidden-phrases") { if (!Array.isArray(it.patterns) || !it.patterns.length) out.push(w + ": patterns"); else it.patterns.forEach((p) => rx(p, w)); }
    if (it.type === "required-pages" && !(Array.isArray(it.anyOf) && it.anyOf.length && it.anyOf.every((g) => Array.isArray(g) && g.length && g.every((x) => /^\/.*\/$/.test(x))))) out.push(w + ": anyOf");
    if (it.type === "required-when-present") {
      if (!Array.isArray(it.require) || !it.require.length) out.push(w + ": require"); else for (const r of it.require) { if (!r.label || !r.pattern) out.push(w + ": require entry"); else rx(r.pattern, w); }
      if (it.trigger) rx(it.trigger, w);
      if (it.nearChars !== undefined && !(Number.isInteger(it.nearChars) && it.nearChars > 0 && it.trigger)) out.push(w + ": nearChars needs a trigger and a positive integer");
      if (!it.trigger && !it.pageHasForm && !it.pathPattern) out.push(w + ": applies to every page without saying so");
    }
  }
  return out;
}

const page = (t, body = "<p>Plain words about the work.</p>") => "<!doctype html><html><head><title>" + t + "</title></head><body><main><h1>" + t + "</h1>" + body + "</main><footer><p>Invented Staffing Co, Springfield IL</p></footer></body></html>";
const CONSENT = "<form action=\"/x\"><input name=\"email\"></form><p>By submitting this form you agree to be contacted by email or phone about your request. See our privacy policy.</p>";
const CASE = "<p>Case study: an invented client booked a second team in one month.</p><p>Individual results vary.</p>";
const CLEAN = () => ({ "index.html": page("Invented Staffing Co", CONSENT + CASE), "privacy/index.html": page("Privacy policy"), "accessibility/index.html": page("Accessibility statement") });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("industry-b2b"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
  let n = 0;
  const fresh = (p) => path.join(tmp, p + n++);
  const gate = async (site, { strict = false, biz = {} } = {}) => {
    const sd = fresh("site"), pd = fresh("pewp");
    for (const [rel, html] of Object.entries(site)) W(path.join(sd, rel), html);
    W(path.join(pd, "business.json"), { name: "Invented Staffing Co", domain: "invented-staffing.test", industry: SLUG, ...biz });
    const r = await run("gate-industry.mjs", [pd, sd, ...(strict ? ["--strict"] : [])]);
    const has = (re) => re.test(r.out);
    return { ...r, has, bad: (re) => r.out.split("\n").some((l) => /^\s*(?:WARN|FAIL)\b/.test(l.trim()) && re.test(l)) };
  };
  const lines = (r, id) => r.out.split("\n").filter((l) => new RegExp("^\\s*(?:WARN|FAIL) " + id).test(l)).join(" | ");
  const withText = (t) => { const s = CLEAN(); s["index.html"] = page("Invented Staffing Co", CONSENT + CASE + "<p>" + t + "</p>"); return s; };
  try {
    // ---- the pack as data
    let pack = null, packErr = "";
    try { const lib = await imp("lib-plan.mjs"); pack = lib.loadIndustry(SLUG, RULES); } catch (e) { packErr = e.message; }
    check("pack: b2b-staffing-service loads through loadIndustry and passes the item schema (the test-plan-gate.mjs:422 rules, copied)", pack && pack.slug === SLUG && itemProblems(pack).length === 0 && ITEMS.every((id) => pack.items.some((i) => i.id === id)) && pack.items.length === ITEMS.length, packErr || (pack ? itemProblems(pack).join("; ") : "no pack"));
    const bad = { slug: "x", title: "x", jurisdiction: "x", notes: "x", sources: ["x"], items: [
      { id: "bad id", type: "forbidden-phrases", severity: "fail", description: "long enough text here", source: "a source that is long enough", patterns: ["a"] },
      { id: "XX-A-001", type: "forbidden-phrases", severity: "warn", description: "long enough text here", source: "a source that is long enough", patterns: ["("] },
      { id: "XX-A-001", type: "forbidden-phrases", severity: "warn", description: "long enough text here", source: "a source that is long enough", patterns: ["a"] }] };
    const bp = itemProblems(bad).join("|");
    check("pack: the validator refuses a broken copy (bad id, duplicate id, a pattern that does not compile)", /bad id/.test(bp) && /duplicate id/.test(bp) && /Invalid regular expression/.test(bp) && itemProblems(bad).length >= 3, bp);
    const raw = fs.existsSync(path.join(RULES, SLUG + ".json")) ? fs.readFileSync(path.join(RULES, SLUG + ".json"), "utf8") : "";
    const types = new Set((pack?.items || []).map((i) => i.type));
    check("pack: no licence-on-every-page, business-text-on-every-page or fair-housing item, and no domain, phone or price in the file", !!raw && !types.has("licence-on-every-page") && !types.has("business-text-on-every-page") && !/fair[ -]?housing|-FH-/i.test(raw) && !/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|ai|test)\b/i.test(raw) && !/\d{3}[-. )]\s?\d{3}[-. ]\d{4}/.test(raw) && !/[$€£]\s?\d/.test(raw) && !/\b[A-Za-z]:[\\/]/.test(raw), raw ? "a licence, housing, domain, phone, price or path hit" : "no file");

    // ---- position
    const ans1 = fresh("a") + ".json", pd1 = path.join(fresh("p"), ".pewp");
    W(ans1, GOOD());
    let r = await run("position.mjs", ["--answers", ans1, "--pewp", pd1, "--industries", RULES]);
    const pj = path.join(pd1, "position.json");
    const pos = fs.existsSync(pj) ? J(pj) : null;
    check("position: industry b2b-staffing-service with type 'dedicated staff on a monthly plan' is written (exit 0, position.json)", r.code === 0 && pos?.position?.industry === SLUG && pos.position.type === TYPE, "exit " + r.code + " " + r.out.slice(-300));
    const ans2 = fresh("a") + ".json", pd2 = path.join(fresh("p"), ".pewp");
    W(ans2, GOOD("pizza"));
    r = await run("position.mjs", ["--answers", ans2, "--pewp", pd2, "--industries", RULES]);
    const tl = r.out.split("\n").find((l) => l.startsWith("position.type:")) || "";
    check("position: a type outside the three is refused with a type: line", r.code === 3 && !fs.existsSync(path.join(pd2, "position.json")) && /not in the types of b2b-staffing-service/.test(tl), "exit " + r.code + " " + r.out.slice(-300));

    // ---- intake
    {
      let got = "crash", other = "crash";
      try {
        const { assemble } = await imp("intake.mjs");
        const names = fs.readdirSync(RULES).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
        const cand = { name: "Invented Staffing Co", domain: "invented-staffing.test", kind: SLUG };
        got = assemble(cand, { industries: names }).business.industry;
        other = assemble({ ...cand, kind: "invented-unlisted-kind" }, { industries: names }).business.industry;
      } catch (e) { got = "crash " + e.message; }
      check("intake: kind b2b-staffing-service sets business.industry (assemble with the real folder's names)", got === SLUG && other === null, "industry " + got + ", for an unlisted kind " + other);
    }

    // ---- plan-site on an invented run folder
    {
      const pw = fresh("plan"); fs.cpSync(path.join(FIX, "pewp"), pw, { recursive: true });
      const bf = path.join(pw, "business.json"), b = J(bf); b.industry = SLUG; b.kind = SLUG; b.name = "Invented Staffing Co"; W(bf, b);
      const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
      const pr = await run("plan-site.mjs", [pw, ...PLAN_FLAGS], { timeout: 120000 });
      const briefs = fs.existsSync(path.join(pw, "plan")) ? fs.readdirSync(path.join(pw, "plan"), { recursive: true }).filter((f) => /\.md$/.test(String(f)) && !/summary/.test(String(f))).map((f) => fs.readFileSync(path.join(pw, "plan", String(f)), "utf8")).filter((t) => /## Industry rules that apply/.test(t)) : [];
      const listed = (t) => ITEMS.every((id) => new RegExp("^- " + id + ": ", "m").test(t.split("## Industry rules that apply")[1] || ""));
      check("plan: plan-site.mjs on an invented run folder with industry b2b-staffing-service does not exit 2 and lists every STF item under Industry rules that apply", pr.code !== 2 && pr.code === 0 && briefs.length > 0 && briefs.every(listed), "exit " + pr.code + ", briefs " + briefs.length + ", " + pr.out.slice(-300));
    }

    // ---- gate-industry
    const c8 = await gate(CLEAN()), c8s = await gate(CLEAN(), { strict: true });
    const noPriv = CLEAN(); delete noPriv["privacy/index.html"];
    const c8n = await gate(noPriv);
    check("gate: a clean invented B2B site PASSes with no FAIL or WARN, also under --strict", c8.code === 0 && c8s.code === 0 && !c8.bad(/STF-/) && !c8s.bad(/STF-/) && !c8.bad(/./) && /^PASS /m.test(c8s.out) && c8n.code === 0 && /WARN STF-DISC-001/.test(c8n.out), "plain " + c8.code + " " + c8.out.slice(-300) + " | strict " + c8s.code + " " + c8s.out.slice(-300) + " | no privacy " + c8n.out.slice(-200));
    const t9 = withText("We are 100% TCPA compliant for every client."), t9p = await gate(t9), t9s = await gate(t9, { strict: true });
    check("gate: '100% TCPA compliant' gives WARN STF-COMPLY-001 (FAIL under --strict)", t9p.code === 0 && /WARN STF-COMPLY-001/.test(t9p.out) && t9s.code === 1 && /FAIL STF-COMPLY-001/.test(t9s.out), "plain " + t9p.code + " " + lines(t9p, "STF-COMPLY") + " | strict " + t9s.code + " " + lines(t9s, "STF-COMPLY"));
    const g10 = await gate(withText("We offer guaranteed appointments for your sales team.")), ph = await gate(withText("Call {{PHONE}} today.")), top = await gate(withText("America's #1-rated staffing company."));
    const honest = await gate(withText("Step #1 is a call with you. We are licensed and insured. We are not a brokerage. The #1 question we hear is about price."));
    check("gate: 'guaranteed appointments' FAILs STF-GUAR-001; honest text ('Step #1 is a call with you', 'We are licensed and insured', 'We are not a brokerage', 'The #1 question we hear is about price') gives no STF-TOP, STF-NOLIC or STF-GUAR line; {{PHONE}} FAILs STF-PLACEHOLDER-001; an unproven number one WARNs STF-TOP-001",
      g10.code === 1 && /FAIL STF-GUAR-001/.test(g10.out) && ph.code === 1 && /FAIL STF-PLACEHOLDER-001/.test(ph.out) && /WARN STF-TOP-001/.test(top.out) && honest.code === 0 && !honest.bad(/STF-(?:TOP|NOLIC|GUAR)/), "guar " + g10.code + " " + lines(g10, "STF") + " | placeholder " + ph.code + " " + lines(ph, "STF") + " | top " + lines(top, "STF") + " | honest " + honest.code + " " + lines(honest, "STF"));
    const form = CLEAN(); form["index.html"] = page("Invented Staffing Co", "<form action=\"/x\"><input name=\"email\"></form>" + CASE);
    const f11 = await gate(form);
    check("gate: a page with a form and no consent line WARNs STF-FORM-001", f11.code === 0 && /WARN STF-FORM-001 \/ is missing: /.test(f11.out), f11.code + " " + f11.out.slice(-400));
    const lic = withText("We are a licensed brokerage."), l12 = await gate(lic), l12b = await gate(lic, { biz: { credentials: { licensed: true } } });
    check("gate: 'we are a licensed brokerage' FAILs STF-NOLIC-001; with credentials.licensed true it is not applicable", l12.code === 1 && /FAIL STF-NOLIC-001/.test(l12.out) && l12b.code === 0 && /STF-NOLIC-001 not applicable/.test(l12b.out) && !l12b.bad(/STF-NOLIC/), "plain " + l12.code + " " + lines(l12, "STF-NOLIC") + " | licensed " + l12b.code + " " + l12b.out.slice(-200));
    const far = CLEAN(); far["index.html"] = page("Invented Staffing Co", CONSENT + "<p>Case study: an invented client booked a second team in one month.</p><p>" + "Filler words that stand between the claim and its note. ".repeat(14) + "</p><p>Individual results vary.</p>");
    const c13 = await gate(far);
    check("gate: a case study with no 'not typical' line within 400 characters WARNs STF-RESULTS-001", c13.code === 0 && /WARN STF-RESULTS-001 \/ is missing: /.test(c13.out) && !c8.bad(/STF-RESULTS/), c13.code + " " + c13.out.slice(-400));
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("net: nothing in this suite left the machine", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const GI = "gate-industry.mjs";
const MUTANTS = [
  { name: "loadIndustry reads another file name", patches: [{ file: "lib-plan.mjs", from: "path.join(dir, \x60\x24{slug}.json\x60)", to: "path.join(dir, \x60\x24{slug}-x.json\x60)" }], expect: [/^pack: b2b-staffing-service loads/, /^plan:/] },
  { name: "typeOptions gives no options", patches: [{ file: "profile-inputs.mjs", from: "return { ok: true, options: types.map(String) };", to: "return { ok: true, options: [] };" }], expect: [/^position: industry b2b/] },
  { name: "a type outside the list is accepted", patches: [{ file: "position.mjs", from: "if (opts.options && !opts.options.includes(String(type.value)))", to: "if (false)" }], expect: [/^position: a type outside/] },
  { name: "intake never sets the industry from kind", patches: [{ file: "intake.mjs", from: "industries.includes(b.kind) ? b.kind : null", to: "industries.includes(b.kind) ? null : null" }], expect: [/^intake:/] },
  { name: "plan-site drops the first industry item", patches: [{ file: "plan-site.mjs", from: "industry.items.map(", to: "industry.items.slice(1).map(" }], expect: [/^plan:/] },
  { name: "a WARN item is always a FAIL", patches: [{ file: GI, from: "item.severity === \"warn\" && !ctx.strict", to: "false && !ctx.strict" }], expect: [/^gate: '100% TCPA/, /^gate: a page with a form/, /^gate: a case study/] },
  { name: "a missing required page is not noticed as one", patches: [{ file: GI, from: "if (!group.some(", to: "if (group.some(" }], expect: [/^gate: a clean invented B2B site/] },
  { name: "forbidden phrases never match", patches: [{ file: GI, from: "const m = hay.match(re); if (m) {", to: "const m = hay.match(re); if (false) {" }], expect: [/^gate: 'guaranteed appointments'/, /^gate: '100% TCPA/, /^gate: 'we are a licensed/] },
  { name: "a form on the page is not looked for", patches: [{ file: GI, from: "if (item.pageHasForm && !(pg.forms > 0)) continue;", to: "if (item.pageHasForm) continue;" }], expect: [/^gate: a page with a form/] },
  { name: "unlessField is ignored", patches: [{ file: GI, from: "if (item.unlessField && get(biz, item.unlessField))", to: "if (false)" }], expect: [/^gate: 'we are a licensed/] },
  { name: "nearChars is ignored", patches: [{ file: GI, from: "if (item.nearChars && hits.length) {", to: "if (false) {" }], expect: [/^gate: a case study/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-industry-b2b.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "INDUSTRY B2B", scenarios, MUTANTS, scriptsDir, argv: A }));
}
