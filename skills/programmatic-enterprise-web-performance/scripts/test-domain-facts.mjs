// Usage: node test-domain-facts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of DOMAIN-FACTS-READERS: scripts/domain-facts.mjs writes the lead-path file and the trust-marks file that client-copy-data.mjs reads, from the
// snapshot the run already holds (pages/<slug>/body.html). Fixture files only, no network. The business is invented. SPF, DKIM, DMARC, domain age and
// Wayback are NOT GATHERED by any step, so no reader exists for them (see the job's return.md).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const DF = "domain-facts.mjs";
const NOW = "2026-12-08T06:00:00Z";

const APPLY = '<html><body><form action="/news"><label for="e">Email</label><input id="e" name="e" required></form>' +
  '<form action="/apply"><fieldset><legend>Business</legend>' +
  '<label for="b">Business name</label><input id="b" name="b" required>' +
  '<label for="t">Federal Tax ID</label><input id="t" name="t" required>' +
  '<label for="f">Fax</label><input id="f" name="f">' +
  '<input type="hidden" name="csrf" value="x"></fieldset>' +
  '<fieldset><legend>Owner</legend><input name="o" aria-label="Owner name" required><input name="s" placeholder="SSN" required></fieldset>' +
  '<button type="submit">Send</button></form></body></html>';
const HOME = '<html><body><script>var x="bonded"</script><p>Licensed and insured in Marlow. NMLS 12345.</p></body></html>';

function snap(root, pages) { for (const [slug, html] of Object.entries(pages)) W(path.join(root, "pages", slug, "body.html"), html); }

async function scenarios(dir) {
  const R = [], ok = checker(R);
  const tmp = mkTmp("domain-facts");
  try {
    let mod = null;
    try { mod = await import(pathToFileURL(path.join(dir, DF)).href + "?t=" + Math.random()); } catch (e) { ok("a: domain-facts.mjs loads", false, e.message); return R; }
    const s1 = path.join(tmp, "s1"); snap(s1, { home: HOME, apply: APPLY });
    const lead = mod.readLead(s1, NOW);
    ok("b: the lead file takes the form with the most fields, groups from its fieldsets", lead && JSON.stringify(Object.keys(lead.formFields || {})) === JSON.stringify(["Business", "BusinessOptional", "Owner"]), JSON.stringify(lead));
    ok("c: a required field is in its group, an optional one in the group ending Optional", lead && JSON.stringify(lead.formFields.Business) === '["Business name","Federal Tax ID"]' && JSON.stringify(lead.formFields.BusinessOptional) === '["Fax"]', JSON.stringify(lead && lead.formFields));
    ok("d: aria-label and placeholder name a field, a hidden input is no field", lead && JSON.stringify(lead.formFields.Owner) === '["Owner name","SSN"]', JSON.stringify(lead && lead.formFields));
    ok("e: capturedAtUtc is the time given and the source page is named", lead && lead.capturedAtUtc === NOW && lead.source === "pages/apply/body.html", JSON.stringify(lead));
    const s2 = path.join(tmp, "s2"); snap(s2, { home: HOME });
    ok("f: a snapshot with no form gives no lead file", mod.readLead(s2, NOW) === null);
    const trust = mod.readTrust(s1, "harborlane", NOW);
    ok("g: the trust marks are the licence words in the home page text", trust && JSON.stringify(trust.harborlane && trust.harborlane.licenceTermsInRenderedText) === '["licensed","nmls","insured"]', JSON.stringify(trust));
    ok("h: a word in a script is not a trust mark", trust && !trust.harborlane.licenceTermsInRenderedText.includes("bonded"), JSON.stringify(trust));
    ok("i: the trust file names its source and time", trust && trust.queriedAt === NOW && trust.source === "pages/home/body.html", JSON.stringify(trust));
    ok("j: no home page gives no trust file", mod.readTrust(s2 + "-none", "harborlane", NOW) === null);
    const out = path.join(tmp, "out");
    const c = spawnSync(process.execPath, [path.join(dir, DF), s1, "--out", out, "--trust-key", "harborlane", "--now", NOW], { encoding: "utf8", timeout: 60000, windowsHide: true });
    let lj = null, tj = null; try { lj = J(path.join(out, "lead.json")); tj = J(path.join(out, "trust.json")); } catch {}
    ok("k: the command writes lead.json and trust.json", c.status === 0 && lj && lj.formFields && tj && tj.harborlane, c.status + " " + c.stdout + c.stderr);
    const out2 = path.join(tmp, "out2");
    const c2 = spawnSync(process.execPath, [path.join(dir, DF), s2, "--out", out2, "--now", NOW], { encoding: "utf8", timeout: 60000, windowsHide: true });
    ok("l: no form and no trust key write no file and say NOT FOUND", c2.status === 0 && !fs.existsSync(path.join(out2, "lead.json")) && !fs.existsSync(path.join(out2, "trust.json")) && /NOT FOUND lead/.test(c2.stdout), c2.status + " " + c2.stdout + c2.stderr);
    const lp = path.join(tmp, "latest.json"); W(lp, { dir: s1 });
    const out3 = path.join(tmp, "out3");
    const c3 = spawnSync(process.execPath, [path.join(dir, DF), lp, "--out", out3, "--now", NOW], { encoding: "utf8", timeout: 60000, windowsHide: true });
    ok("m: a latest.json in place of the snapshot folder names the snapshot", c3.status === 0 && fs.existsSync(path.join(out3, "lead.json")), c3.status + " " + c3.stdout + c3.stderr);
    const run = path.join(tmp, "run"); W(path.join(run, "snapshots", "latest.json"), { dir: s1 }); fs.mkdirSync(path.join(run, ".pewp"), { recursive: true });
    const lines = mod.writeFacts(path.join(run, ".pewp"), NOW);
    let wj = null; try { wj = J(path.join(run, ".pewp", "domain-facts", "lead.json")); } catch {}
    ok("n: writeFacts writes <pewp>/domain-facts/lead.json from snapshots/latest.json", wj && wj.capturedAtUtc === NOW && /WROTE/.test(lines[0]), JSON.stringify(lines));
    const nl = mod.writeFacts(path.join(tmp, "empty", ".pewp"), NOW); let nj = null; try { nj = J(path.join(tmp, "empty", ".pewp", "domain-facts", "lead.json")); } catch {}
    ok("o: writeFacts with no snapshot writes lead.json with found false, reason no snapshot, no fields", nj && nj.found === false && nj.reason === "no snapshot" && nj.capturedAtUtc === NOW && Array.isArray(nj.formFields) && nj.formFields.length === 0 && nl.length === 0, JSON.stringify([nl, nj]));
    ok("o2: a lead.json that was read says found true", wj && wj.found === true, JSON.stringify(wj));
    const run2 = path.join(tmp, "run2"); W(path.join(run2, "snapshots", "latest.json"), { dir: s2 }); fs.mkdirSync(path.join(run2, ".pewp", "domain-facts"), { recursive: true });
    W(path.join(run2, ".pewp", "domain-facts", "lead.json"), { capturedAtUtc: "old", found: true, source: "pages/apply/body.html", formFields: { Owner: ["x"] } });
    const l2 = mod.writeFacts(path.join(run2, ".pewp"), NOW); let fj = null; try { fj = J(path.join(run2, ".pewp", "domain-facts", "lead.json")); } catch {}
    ok("s: a snapshot with no form replaces an older found lead.json with found false, reason no form with a field", fj && fj.found === false && fj.reason === "no form with a field" && fj.capturedAtUtc === NOW && fj.formFields.length === 0 && !("source" in fj) && /NOT FOUND lead/.test(l2[0]), JSON.stringify([l2, fj]));
    const ac = fs.readFileSync(path.join(dir, "analysis-copy.mjs"), "utf8");
    ok("p: analysis-copy.mjs calls writeFacts before it builds", ac.indexOf("writeFacts(path.resolve") > 0 && ac.indexOf("writeFacts(path.resolve") < ac.indexOf("const r = build({"), "no call");
    // the manifest wall: a step that writes a file declares it, or the contract and freshness checks never see it (client-copy writes the lead file)
    let cc = null; try { cc = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")).steps.find((s) => s.id === "client-copy"); } catch {}
    ok("r: pipeline.json's client-copy step lists {pewp}/domain-facts/lead.json in its outputs, the file analysis-copy.mjs writes", !!cc && (cc.outputs || []).includes("{pewp}/domain-facts/lead.json"), JSON.stringify(cc && cc.outputs));
    const c4 = spawnSync(process.execPath, [path.join(dir, DF), path.join(tmp, "nothing", "latest.json"), "--out", path.join(tmp, "o4")], { encoding: "utf8", timeout: 60000, windowsHide: true });
    ok("q: a missing snapshot is BLOCKED, exit 3, with the unblocks words", c4.status === 3 && /^BLOCKED: .* \| unblocks: /m.test(c4.stdout), c4.status + " " + c4.stdout);
  } finally { rmTmp(tmp); }
  return R;
}

const MUTANTS = [
  { name: "the form with the fewest fields is taken", patches: [{ file: DF, from: "f.fields.length > best.fields.length", to: "f.fields.length < best.fields.length" }], expect: [/^b:/] },
  { name: "an optional field joins the required group", patches: [{ file: DF, from: 'req ? g : g + "Optional"', to: "g" }], expect: [/^c:/] },
  { name: "aria-label and placeholder are not read", patches: [{ file: DF, from: "attr(a, \"aria-label\") || attr(a, \"placeholder\")", to: "null" }], expect: [/^d:/] },
  { name: "a hidden input is a field", patches: [{ file: DF, from: "hidden|submit|button|image|reset", to: "submit" }], expect: [/^c:/] },
  { name: "the time given is ignored", patches: [{ file: DF, from: "capturedAtUtc: now, found: true", to: "capturedAtUtc: new Date().toISOString(), found: true" }], expect: [/^e:/] },
  { name: "a snapshot with no form still writes a lead file", patches: [{ file: DF, from: "if (!best) return null;", to: "if (!best) best = { slug: \"home\", groups: {}, fields: [] };" }], expect: [/^f:/] },
  { name: "script text counts as trust text", patches: [{ file: DF, from: "<(script|style)\\b[\\s\\S]*?<\\/\\1>", to: "<(script|style)\\b[\\s\\S]*?<\\/\\1>x" }], expect: [/^g:|^h:/] },
  { name: "the trust file has no source", patches: [{ file: DF, from: "queriedAt: now, source: rel", to: "queriedAt: now" }], expect: [/^i:/] },
  { name: "writeFacts writes no lead file", patches: [{ file: DF, from: 'fs.writeFileSync(path.join(pewp, "domain-facts", "lead.json")', to: 'void (path.join(pewp, "domain-facts", "lead.json")' }], expect: [/^n:/] },
  { name: "no snapshot writes no lead file", patches: [{ file: DF, from: 'if (noSnap) { wr(', to: 'if (noSnap) { void (' }], expect: [/^o:/] },
  { name: "a form-less snapshot keeps the old lead file", patches: [{ file: DF, from: 'if (!lead) { wr(', to: 'if (!lead) { void (' }], expect: [/^s:/] },
  { name: "analysis-copy no longer calls writeFacts", patches: [{ file: "analysis-copy.mjs", from: "for (const l of writeFacts(path.resolve(opt[\"--pewp\"]))) console.log(l);", to: "" }], expect: [/^p:/] },
  { name: "a missing snapshot is not BLOCKED", patches: [{ file: DF, from: "process.exit(3);", to: "process.exit(0);" }], expect: [/^q:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-domain-facts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "DOMAIN FACTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
