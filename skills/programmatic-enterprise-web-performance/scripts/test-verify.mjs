// Usage: node test-verify.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the verify step without AI (ENGINE-F9, owner fix 9): a fixture run folder (an invented site) with NO claude on the PATH gives work/verifier-table.json and .md,
// one row per claim: MATCH, MISMATCH, OVERSTATED, NO SOURCE or UNPROVEN; a changed number in a capture is MISMATCH; verify-ai reviews only UNPROVEN rows and records AI_OFF
// with ai: off; client-copy depends on verify, never on verify-ai. No network, no browser.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const W = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
const J = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("verify");
  try {
    const emptyBin = path.join(tmp, "empty-bin"); fs.mkdirSync(emptyBin);
    const env = { ...process.env, PATH: emptyBin, Path: emptyBin };   // no claude, no anything, on the PATH
    const fx = (name, cap) => {
      const root = path.join(tmp, name), pewp = path.join(root, ".pewp"), work = path.join(root, "work");
      W(path.join(pewp, "captures", "speed.json"), cap);
      const f = (value, extra = {}) => ({ value, source: "capture", fetchedAt: "2026-12-01", cacheFile: "captures/speed.json", ...extra });
      W(path.join(pewp, "report.json"), {
        speed: { score: f(100, { where: "score" }), pages: f(10, { where: "pages" }), rounded: f(100, { where: "rounded" }), claimedLow: f(50, { where: "low" }), noWhere: f(7), noSource: { value: 9, source: "told by the owner" }, gone: f(3, { cacheFile: "captures/none.json", where: "x" }) },
      });
      W(path.join(pewp, "analysis.sheet.json"), { rows: [{ at: "$.a", pointer: "captures/speed.json#pages", file: "captures/speed.json", where: "pages", value: "10" }] });
      return { root, pewp, work };
    };
    const CAP = { score: 100, pages: 10, rounded: 103, low: 100 };
    const run = (script, args, e = env) => spawnSync(process.execPath, [path.join(dir, script), ...args], { encoding: "utf8", timeout: 60000, windowsHide: true, env: e });
    const a = fx("a", CAP);
    const r = run("verify.mjs", ["k", "--pewp", a.pewp, "--work", a.work]);
    const t = J(path.join(a.work, "verifier-table.json")), md = fs.existsSync(path.join(a.work, "verifier-table.md")) ? fs.readFileSync(path.join(a.work, "verifier-table.md"), "utf8") : "";
    const v = (id) => t?.rows?.find((x) => x.claim === id)?.verdict;
    check("run: with no claude on the PATH the fixture run exits 0 and writes verifier-table.json and .md", r.status === 0 && !!t && md.includes("# Verifier table"), "exit " + r.status + " " + r.stdout + r.stderr);
    check("run: a claim equal to its capture is MATCH", v("report.json speed.score") === "MATCH", String(v("report.json speed.score")));
    check("run: a rounded figure within the tolerance is MATCH", v("report.json speed.rounded") === "MATCH", String(v("report.json speed.rounded")));
    check("run: a claim below its capture is MISMATCH", v("report.json speed.claimedLow") === "MISMATCH", String(v("report.json speed.claimedLow")));
    check("run: a number with no file is NO SOURCE", v("report.json speed.noSource") === "NO SOURCE", String(v("report.json speed.noSource")));
    check("run: a number whose file is not in the run is NO SOURCE", v("report.json speed.gone") === "NO SOURCE", String(v("report.json speed.gone")));
    check("run: a number that says no place in its file stays UNPROVEN and is listed", v("report.json speed.noWhere") === "UNPROVEN" && (t?.unproven || []).includes("report.json speed.noWhere") && /UNPROVEN\): report.json speed.noWhere/.test(md), JSON.stringify(t?.unproven));
    check("run: the number guard's pointer row is re-read and MATCH", v("analysis $.a") === "MATCH", String(v("analysis $.a")));

    const b = fx("b", { ...CAP, pages: 20 });   // the fixture claims 10; the capture says 20: claimed below -> MISMATCH is the owner's changed-number check
    const rb = run("verify.mjs", ["k", "--pewp", b.pewp, "--work", b.work]);
    const tb = J(path.join(b.work, "verifier-table.json")), vb = (id) => tb?.rows?.find((x) => x.claim === id)?.verdict;
    check("owner: one number changed in a capture turns its row to MISMATCH", rb.status === 0 && vb("report.json speed.pages") === "MISMATCH" && vb("analysis $.a") === "MISMATCH", JSON.stringify(tb?.rows?.filter((x) => /pages|\$\.a/.test(x.claim)).map((x) => x.verdict)));
    const c = fx("c", { ...CAP, pages: 5 });    // the fixture claims 10; the capture says 5: above it past the tolerance -> OVERSTATED
    run("verify.mjs", ["k", "--pewp", c.pewp, "--work", c.work]);
    check("tolerance: a claim above its capture past the tolerance is OVERSTATED", J(path.join(c.work, "verifier-table.json"))?.rows?.find((x) => x.claim === "report.json speed.pages")?.verdict === "OVERSTATED", "");

    // HEAD 2026-12-23 4:02 AM: a file of the run folder above .pewp is found, the writer's number sheet is read, and a run that proves nothing does not say OK (exit 0 all the same)
    const last = (x) => x.stdout.trim().split(/\r?\n/).pop();
    const d = fx("d", CAP), fact = (value, cacheFile) => ({ value, source: "s", fetchedAt: "2026-12-01", cacheFile, where: "pages" });
    W(path.join(d.root, "snapshots", "loaves.test", "_site.json"), { pages: 12 }); W(path.join(tmp, "outside.json"), { pages: 1 }); W(path.join(d.root, "outside.json"), { pages: 1 });
    W(path.join(d.pewp, "report.json"), { site: { good: fact(12, "snapshots/loaves.test/_site.json"), wrong: fact(3, "snapshots/loaves.test/_site.json"), out1: fact(1, "../outside.json"), out2: fact(1, "../../outside.json") } });
    W(path.join(d.pewp, "writer.sheet.json"), { rows: [{ at: "$.w1", pointer: "p", file: "../snapshots/loaves.test/_site.json", where: "pages", value: "12" }, { at: "$.w2", pointer: "p", file: "captures/speed.json", where: "score", value: "40" }] });
    const rd = run("verify.mjs", ["k", "--pewp", d.pewp, "--work", d.work]), td = J(path.join(d.work, "verifier-table.json")), vd = (id) => td?.rows?.find((x) => x.claim === id)?.verdict;
    check("above: a fact whose file lies in the run folder above .pewp is read: the right value is MATCH, a wrong one MISMATCH", vd("report.json site.good") === "MATCH" && vd("report.json site.wrong") === "MISMATCH", JSON.stringify(td?.rows?.map((x) => [x.claim, x.verdict, x.note])));
    check("above: a path that climbs out of the run to any other place is NO SOURCE, though the file is there", vd("report.json site.out1") === "NO SOURCE" && vd("report.json site.out2") === "NO SOURCE", JSON.stringify([vd("report.json site.out1"), vd("report.json site.out2")]));
    check("writer: the rows of writer.sheet.json come first and are compared: the right value is MATCH, a wrong one MISMATCH", td?.rows?.[0]?.claim === "writer $.w1" && vd("writer $.w1") === "MATCH" && vd("writer $.w2") === "MISMATCH", JSON.stringify(td?.rows?.slice(0, 2)));
    check("last line: with a number matched it says VERIFY OK", rd.status === 0 && /^VERIFY OK: 7 claims; MATCH 3, /.test(last(rd)), "exit " + rd.status + " " + last(rd));
    const e = fx("e", CAP); W(path.join(e.pewp, "report.json"), { a: { value: 9, source: "told by the owner" } }); W(path.join(e.pewp, "analysis.sheet.json"), {});
    const re = run("verify.mjs", ["k", "--pewp", e.pewp, "--work", e.work]);
    check("last line: with nothing matched it says so and not OK, and the exit stays 0", re.status === 0 && /^VERIFY: NOTHING MATCHED/.test(last(re)) && !/\bOK\b/.test(last(re)) && fs.existsSync(path.join(e.work, "verifier-table.md")), "exit " + re.status + " " + last(re));

    const none = path.join(tmp, "none", ".pewp"); fs.mkdirSync(none, { recursive: true });
    const rn = run("verify.mjs", ["k", "--pewp", none, "--work", path.join(tmp, "none", "work")]);
    check("blocked: no report.json is exit 3 and the last line is 'BLOCKED: INPUT_MISSING ... | unblocks: ...'", rn.status === 3 && /^BLOCKED: INPUT_MISSING .+ \| unblocks: .+/.test(rn.stdout.trim().split("\n").pop()), "exit " + rn.status + " " + rn.stdout);

    const ai = await import(pathToFileURL(path.join(dir, "verify-ai.mjs")).href + "?" + Math.random());
    const skillDir = path.join(dir, "..");
    // the raw files are counted again (HEAD, ENGINE, 2026-12-23): a file of the run that agrees with itself is no proof
    const oak = (name, { said, sheet, listed = null }) => {
      const x = fx(name, CAP), snap = path.join(x.root, "snapshots", "2026-12-20"), html = { home: "<html><head><title>Oak</title><meta name=\"description\" content=\"Oak\"></head><body><main>Oak Roofing, 12 North Elm Road, Springfield. Call (217) 555-0142 now</main></body></html>", about: "<html><head><title>About</title></head><body><main>Oak Roofing. Call (217) 555-0142</main></body></html>" };
      W(path.join(snap, "_site.json"), { finishedAt: "2026-12-20", pages: Object.keys(html).map((s) => ({ slug: s, url: "https://oak.test/" + (s === "home" ? "" : s), finalUrl: "https://oak.test/" + (s === "home" ? "" : s) })) });
      W(path.join(snap, "site", "sitemap-1.xml"), "<sitemapindex><sitemap><loc>https://oak.test/s2.xml</loc></sitemap></sitemapindex>"); W(path.join(snap, "site", "sitemap-2.xml"), "<urlset><url><loc>https://oak.test/</loc></url><url><loc>https://oak.test/about/</loc></url><url><loc>https://oak.test/about</loc></url></urlset>");
      for (const [s, h] of Object.entries(html)) { fs.mkdirSync(path.join(snap, "pages", s), { recursive: true }); fs.writeFileSync(path.join(snap, "pages", s, "raw.html.gz"), zlib.gzipSync(h)); }
      W(path.join(x.pewp, "approved", "business.json"), { name: "Oak Roofing", domain: "oak.test", locations: [{ address: "12 N Elm Road, Springfield, IL" }] });
      W(path.join(x.pewp, "local", "nap.json"), { site: said });
      W(path.join(x.pewp, "captures", "web", "a.web.json"), { query: "roofing springfield", organic: [{ url: "https://pine.test/a", title: "Pine" }] }); W(path.join(x.pewp, "research", "web-rivals.json"), { showing: { ownSite: 0, searches: 1 } });
      W(path.join(x.pewp, "writer.sheet.json"), { rows: [...sheet.map(([where, value]) => ({ at: "$." + where, file: "local/nap.json", where, value })), { at: "$.own", file: "research/web-rivals.json", where: "showing.ownSite", value: 0 }, ...(listed === null ? [] : [{ at: "$.list", file: "report.json", where: "q.facts.sitemapUrls.value", value: listed }])] });
      if (listed !== null) { const rep = J(path.join(x.pewp, "report.json")); W(path.join(x.pewp, "report.json"), { ...rep, q: { facts: { sitemapUrls: { value: listed, source: "sitemap", cacheFile: "captures/speed.json", where: "pages" } } } }); }
      return { ...x, r: run("verify.mjs", ["k", "--pewp", x.pewp, "--work", x.work]), t: J(path.join(x.work, "verifier-table.json")) };
    };
    const wrong = oak("raw-wrong", { said: { pages: 2, pagesWithNap: 2, distinct: { addresses: 1, phones: 1 } }, sheet: [["site.pages", 2], ["site.pagesWithNap", 2], ["site.distinct.addresses", 1]] });
    check("raw: a printed number its own file agrees with, and the saved pages do not, is a MISMATCH with the number counted again, and the step is BLOCKED", wrong.r.status === 3 && /^BLOCKED: 1 printed number is not what the raw files hold: printed 2, counted again 1 \(local\/nap\.json#site\.pagesWithNap\) \| unblocks: /m.test(wrong.r.stdout) && wrong.t?.rows.find((x) => x.where === "site.pagesWithNap")?.captured === 1 && wrong.t.counts.MISMATCH === 2, "exit " + wrong.r.status + " " + wrong.r.stdout + JSON.stringify(wrong.t?.recount));
    const right = oak("raw-right", { said: { pages: 2, pagesWithNap: 1, distinct: { addresses: 1, phones: 1 } }, sheet: [["site.pages", 2], ["site.pagesWithNap", 1], ["site.distinct.addresses", 1], ["site.distinct.phones", 1]], listed: 2 });
    check("raw: numbers the raw files agree with pass, and a zero counted again is a number too", right.r.status === 0 && /^VERIFY/m.test(right.r.stdout) && right.t?.recount?.checked === 6 && right.t.recount.wrong.length === 0, "exit " + right.r.status + " " + right.r.stdout + JSON.stringify(right.t?.recount));
    const stale = oak("raw-stale", { said: { pages: 2, pagesWithNap: 1, distinct: { addresses: 1, phones: 1 } }, sheet: [["site.pagesWithNap", 2]] });
    check("raw: the copy still prints the number of an earlier count: BLOCKED too, though the run's file is right by now", stale.r.status === 3 && /printed 2, counted again 1 /.test(stale.r.stdout), "exit " + stale.r.status + " " + stale.r.stdout);
    // the same count one step earlier: the writer's gate refuses that one sentence, so the cut takes it out and the report goes on (ENGINE, 2026-12-23 8:10 AM)
    const C = await import(pathToFileURL(path.join(dir, "lib-writer-check.mjs")).href + "?" + Math.random()), P = (p) => "{{business-read/evidence.json#" + p + "}}";
    W(path.join(wrong.pewp, "business-read", "evidence.json"), { generatedAt: "2026-12-20T00:00:00Z", sources: [{ path: "/", words: 3 }, { path: "/gone", words: 40 }] });
    const gate = C.checkWriter({ pewp: wrong.pewp, profile: { generatedAt: "2026-12-20T00:00:00Z", stations: [{ id: "local", steps: [{ id: "nap", bucket: "gathered", state: "RUN", outputs: ["business-read/evidence.json"] }] }] }, answer: { back: ["Your home page holds " + P("sources[0].words") + " words.", "Your old page holds " + P("sources[1].words") + " words."] } }).lines, refused = gate.filter((l) => /raw pages/.test(l));
    check("raw: the writer's gate refuses the sentence with the wrong count at its place, with both values, and leaves the right one", refused.length === 1 && /^\$\.back\[0\]: prints 3, and the raw pages and answers hold 1\d \(business-read\/evidence\.json#sources\[0\]\.words\)/.test(refused[0]), JSON.stringify(gate).slice(0, 700));
    const bare = fx("raw-none", CAP); W(path.join(bare.pewp, "local", "nap.json"), { site: { pagesWithNap: 4 } }); W(path.join(bare.pewp, "writer.sheet.json"), { rows: [{ at: "$.a", file: "local/nap.json", where: "site.pagesWithNap", value: 4 }] });
    const br = run("verify.mjs", ["k", "--pewp", bare.pewp, "--work", bare.work]);
    check("raw: with no raw file kept nothing is called wrong", br.status === 0 && J(path.join(bare.work, "verifier-table.json"))?.recount?.checked === 0, "exit " + br.status + " " + br.stdout);

    const mark = { playbook: "playbooks/verify-ai.md", modelKey: "analysis-judge", runner: "verify" };
    W(path.join(a.pewp, "position.json"), { ai: "off" });
    const o = await ai.runClaudeStep({ mark, skillDir, pewp: a.pewp, env, timeoutMs: 5000 });
    const inp = J(path.join(a.work, "verify-ai-input.json")), out = J(path.join(a.work, "verifier-ai.json"));
    check("ai off: verify-ai is RUN with the AI_OFF line and verifier-ai.json records code AI_OFF", o.state === "RUN" && /^AI_OFF/.test(o.line) && out?.code === "AI_OFF", JSON.stringify(o));
    check("ai off: the verify-ai input holds only the UNPROVEN rows (and all of them)", Array.isArray(inp?.rows) && inp.rows.length === (t?.unproven || []).length && inp.rows.length > 0 && inp.rows.every((x) => x.verdict === "UNPROVEN"), JSON.stringify(inp?.rows?.map((x) => x.verdict)));
    W(path.join(a.pewp, "position.json"), { ai: "on" });
    const prompts = [], claim = (inp?.rows || [])[0]?.claim;
    const okIo = async (p) => { prompts.push(p); return { code: 0, stdout: JSON.stringify({ result: JSON.stringify({ rows: [{ claim, verdict: "UNPROVEN", note: "cannot tell" }] }) }), stderr: "" }; };
    const on = await ai.runClaudeStep({ mark, skillDir, pewp: a.pewp, env, timeoutMs: 8000, io: okIo });
    check("ai on (the model seam stubbed, no network): verify-ai sends only the UNPROVEN rows to the model", prompts.length === 1 && (inp?.rows || []).every((x) => prompts[0].includes(x.claim)) && !prompts[0].includes("report.json speed.score"), JSON.stringify(on) + " " + (prompts[0] || "").slice(0, 80));
    const bad = await ai.runClaudeStep({ mark, skillDir, pewp: a.pewp, env, timeoutMs: 8000, io: async () => { throw new Error("session failed"); } });
    check("ai on, the session fails: verify-ai is BLOCKED with AI_FAILED and an unblocks part (never a fake answer)", bad.state === "BLOCKED" && /^BLOCKED: AI_FAILED .+ \| unblocks: .+/.test(bad.line), JSON.stringify(bad));

    const lib = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
    const man = lib.loadManifest(path.join(dir, "..", "pipeline.json")).manifest, step = (id) => man.steps.find((s) => s.id === id);
    check("manifest: verify is a script step, scripts/verify.mjs, needsAi false", step("verify")?.script === "scripts/verify.mjs" && step("verify")?.needsAi === false, JSON.stringify([step("verify")?.script, step("verify")?.needsAi]));
    check("manifest: verify-ai depends on verify, needsAi true, runsClaude with the runner verify", step("verify-ai")?.dependsOn?.join() === "verify" && step("verify-ai")?.needsAi === true && step("verify-ai")?.runsClaude?.runner === "verify", JSON.stringify(step("verify-ai")?.runsClaude));
    // HEAD 2026-12-23 4:02 AM: verify waits for the judge and the writer to end ("after"), so a step waited for counts here beside the ones it depends on
    const ancestors = (id, seen = new Set()) => { for (const d of [...(step(id)?.dependsOn || []), ...(step(id)?.after || [])]) if (!seen.has(d)) { seen.add(d); ancestors(d, seen); } return seen; };
    const reads = ["{pewp}/report.json", "{pewp}/writer.sheet.json", "{pewp}/analysis.sheet.json"], before = ancestors("verify"), writerOf = (f) => man.steps.filter((s) => (s.outputs || []).includes(f)).map((s) => s.id);
    check("manifest: every run file verify.mjs reads (report.json, writer.sheet.json, analysis.sheet.json) is written by a step verify waits for, and neither the judge nor the writer can stop it", reads.every((f) => writerOf(f).length > 0 && writerOf(f).some((w) => before.has(w))) && !step("verify").dependsOn.some((x) => x === "analysis-judge" || x === "audit-writer"), JSON.stringify(reads.map((f) => [f, writerOf(f), writerOf(f).map((w) => before.has(w))])));
    check("manifest: client-copy depends on verify and never on verify-ai", step("client-copy")?.dependsOn?.includes("verify") && !step("client-copy")?.dependsOn?.includes("verify-ai"), JSON.stringify(step("client-copy")?.dependsOn));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "the tolerance is ignored: OVERSTATED becomes MATCH", patches: [{ file: "verify.mjs", from: 'if (rel <= TOLERANCE) return "MATCH";', to: 'if (true) return "MATCH";' }], expect: [/^tolerance:/] },
  { name: "the owner's mutant: every value compares MATCH, a changed number is not seen", patches: [{ file: "verify.mjs", from: 'if (a === b) return "MATCH";', to: 'return "MATCH";' }], expect: [/^owner:/] },
  { name: "UNPROVEN rows are dropped from the table", patches: [{ file: "verify.mjs", from: "const push = (r) => rows.push(", to: 'const push = (r) => r.verdict === "UNPROVEN" ? 0 : rows.push(' }], expect: [/^run: a number that says no place/] },
  { name: "verify-ai is given every row, not only the UNPROVEN ones", patches: [{ file: "verify-ai.mjs", from: '.filter((r) => r.verdict === "UNPROVEN"); }', to: '; }' }], expect: [/^ai off: the verify-ai input/] },
  { name: "client-copy waits for verify-ai again", patches: [{ file: "../pipeline.json", from: '"audit-writer",\n    "verify"\n   ]', to: '"audit-writer",\n    "verify",\n    "verify-ai"\n   ]' }], expect: [/^manifest: client-copy/] },
  { name: "the folder above .pewp is not looked in", patches: [{ file: "verify.mjs", from: 'path.join(pewp, "..", file)', to: 'path.join(pewp, file)' }], expect: [/^above: a fact/] },
  { name: "any path that climbs out is read", patches: [{ file: "verify.mjs", from: '!file.split("/").includes("..")', to: 'true' }], expect: [/^above: a path/] },
  { name: "the writer's sheet is not read", patches: [{ file: "verify.mjs", from: '  sheetRows("writer", "writer.sheet.json", true);\n', to: '' }], expect: [/^writer:/] },
  { name: "the raw files are not counted again", patches: [{ file: "verify.mjs", from: 'sheetRows("writer", "writer.sheet.json", true);', to: 'sheetRows("writer", "writer.sheet.json");' }], expect: [/^raw: a printed number/] },
  { name: "the printed number itself is not compared, only the run's file", patches: [{ file: "verify.mjs", from: "num(again) !== num(r.value)", to: "num(again) !== num(got)" }], expect: [/^raw: the copy still prints/] },
  { name: "the writer's gate lets a wrong count through", patches: [{ file: "lib-writer-check.mjs", from: "for (const x of wrongCounts(pewp, r.rows))", to: "for (const x of [])" }], expect: [/^raw: the writer's gate/] },
  { name: "a number counted wrong does not stop the copy", patches: [{ file: "verify.mjs", from: "if (bad.length) {", to: "if (false) {" }], expect: [/^raw: a printed number/] },
  { name: "no raw page means no page has it", patches: [{ file: "lib-recount.mjs", from: "&& addresses().on.size) {", to: ") {" }], expect: [/^raw: with no raw file/] },
  { name: "a run that matched nothing says OK", patches: [{ file: "verify.mjs", from: 't.counts.MATCH ? "VERIFY OK: "', to: 'true ? "VERIFY OK: "' }], expect: [/^last line: with nothing matched/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-verify.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "VERIFY", scenarios, MUTANTS, scriptsDir, argv: A }));
}
