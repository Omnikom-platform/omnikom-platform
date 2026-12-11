// Usage: node test-verify.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the verify step without AI (ENGINE-F9, owner fix 9): a fixture run folder (an invented site) with NO claude on the PATH gives work/verifier-table.json and .md,
// one row per claim: MATCH, MISMATCH, OVERSTATED, NO SOURCE or UNPROVEN; a changed number in a capture is MISMATCH; verify-ai reviews only UNPROVEN rows and records AI_OFF
// with ai: off; client-copy depends on verify, never on verify-ai. No network, no browser.
import fs from "node:fs";
import path from "node:path";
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

    const none = path.join(tmp, "none", ".pewp"); fs.mkdirSync(none, { recursive: true });
    const rn = run("verify.mjs", ["k", "--pewp", none, "--work", path.join(tmp, "none", "work")]);
    check("blocked: no report.json is exit 3 and the last line is 'BLOCKED: INPUT_MISSING ... | unblocks: ...'", rn.status === 3 && /^BLOCKED: INPUT_MISSING .+ \| unblocks: .+/.test(rn.stdout.trim().split("\n").pop()), "exit " + rn.status + " " + rn.stdout);

    const ai = await import(pathToFileURL(path.join(dir, "verify-ai.mjs")).href + "?" + Math.random());
    const skillDir = path.join(dir, "..");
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
    const ancestors = (id, seen = new Set()) => { for (const d of step(id)?.dependsOn || []) if (!seen.has(d)) { seen.add(d); ancestors(d, seen); } return seen; };
    const reads = ["{pewp}/report.json", "{pewp}/analysis.sheet.json"], before = ancestors("verify"), writerOf = (f) => man.steps.filter((s) => (s.outputs || []).includes(f)).map((s) => s.id);
    check("manifest: every run file verify.mjs reads (report.json, analysis.sheet.json) is written by a step verify waits for", reads.every((f) => writerOf(f).length > 0 && writerOf(f).some((w) => before.has(w))), JSON.stringify(reads.map((f) => [f, writerOf(f), writerOf(f).map((w) => before.has(w))])));
    check("manifest: client-copy depends on verify and never on verify-ai", step("client-copy")?.dependsOn?.includes("verify") && !step("client-copy")?.dependsOn?.includes("verify-ai"), JSON.stringify(step("client-copy")?.dependsOn));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "the tolerance is ignored: OVERSTATED becomes MATCH", patches: [{ file: "verify.mjs", from: 'if (rel <= TOLERANCE) return "MATCH";', to: 'if (true) return "MATCH";' }], expect: [/^tolerance:/] },
  { name: "the owner's mutant: every value compares MATCH, a changed number is not seen", patches: [{ file: "verify.mjs", from: 'if (a === b) return "MATCH";', to: 'return "MATCH";' }], expect: [/^owner:/] },
  { name: "UNPROVEN rows are dropped from the table", patches: [{ file: "verify.mjs", from: "const push = (r) => rows.push(", to: 'const push = (r) => r.verdict === "UNPROVEN" ? 0 : rows.push(' }], expect: [/^run: a number that says no place/] },
  { name: "verify-ai is given every row, not only the UNPROVEN ones", patches: [{ file: "verify-ai.mjs", from: '.filter((r) => r.verdict === "UNPROVEN"); }', to: '; }' }], expect: [/^ai off: the verify-ai input/] },
  { name: "client-copy waits for verify-ai again", patches: [{ file: "../pipeline.json", from: '"analysis-judge",\n    "verify"\n   ]', to: '"analysis-judge",\n    "verify",\n    "verify-ai"\n   ]' }], expect: [/^manifest: client-copy/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-verify.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "VERIFY", scenarios, MUTANTS, scriptsDir, argv: A }));
}
