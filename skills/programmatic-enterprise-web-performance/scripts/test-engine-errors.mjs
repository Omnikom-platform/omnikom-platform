// Usage: node test-engine-errors.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the typed engine errors (ENGINE-ERR): collector/src/errors.mjs holds class EngineError and the frozen table CODES (the owner's 14 codes, each with
// meaning, retry, causes, confirm, fix); scripts/runbook-audit.mjs generates docs/product/runbook-audit.md from that table and --check fails on a code with no row
// or a row with no code. No network. A mutant copy of scripts/ has no collector/ beside it: PEWP_ERRORS names errors.mjs, and an errors.mjs mutant (errPatch)
// is applied by the scenarios to a temp copy of it.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const REAL_ERRORS = path.resolve(here, "..", "collector", "src", "errors.mjs");
const REPO = path.resolve(here, "..", "..", "..");
const REAL_DOC = path.resolve(REPO, "docs", "product", "runbook-audit.md");
const NAMES = ["EXIT_DOWN", "EXIT_NOT_US", "EDGE_LAUNCH", "CDP_TIMEOUT", "CDP_CLOSED", "NAV_TIMEOUT", "WALL_HELD", "RATE_LIMITED", "PARSE_EMPTY", "PARSE_CHANGED", "INPUT_MISSING", "OUTPUT_INVALID", "AI_OFF", "AI_FAILED"];

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("engine-errors");
  try {
    let errPath = REAL_ERRORS;
    if (mu?.errPatch) {
      const src = fs.readFileSync(REAL_ERRORS, "utf8");
      if (src.split(mu.errPatch.from).length - 1 !== 1) throw new Error("errPatch target not found exactly once");
      errPath = path.join(tmp, "errors.mjs");
      fs.writeFileSync(errPath, src.replace(mu.errPatch.from, () => mu.errPatch.to));
    }
    const { EngineError, CODES, blockedLine } = await import(pathToFileURL(errPath).href + "?" + Math.random());
    const keys = Object.keys(CODES || {});
    check("codes: CODES holds exactly the owner's 14 names, in his order", keys.join() === NAMES.join(), keys.join());
    const rows = NAMES.map((n) => CODES?.[n]);
    check("codes: each row has meaning, retry (boolean), causes (non-empty list), confirm and fix", rows.every((r) => r && typeof r.meaning === "string" && r.meaning && typeof r.retry === "boolean" && Array.isArray(r.causes) && r.causes.length && r.causes.every((c) => typeof c === "string" && c) && typeof r.confirm === "string" && r.confirm && typeof r.fix === "string" && r.fix), JSON.stringify(rows.map((r, i) => (r ? "" : NAMES[i])).filter(Boolean)));
    check("codes: the table is frozen, deep (table, rows, causes lists)", Object.isFrozen(CODES) && rows.every((r) => r && Object.isFrozen(r) && Object.isFrozen(r.causes)), "not frozen");
    check("codes: EXIT_NOT_US carries the owner's confirm command", /collector\/src\/net\.mjs status us us2 us3 us4 us5/.test(CODES?.EXIT_NOT_US?.confirm || ""), CODES?.EXIT_NOT_US?.confirm);

    let threw = null; try { new EngineError("NOT_A_CODE", "x"); } catch (e) { threw = e; }
    check("error: an unknown code throws at construction", threw instanceof Error && !(threw instanceof EngineError), String(threw));
    const cause = new Error("root");
    const e = new EngineError("EXIT_NOT_US", "loc=CA", { cause, exit: "us3", step: "collect", host: "example.test" });
    check("error: it is an Error with code, detail, exit, step and host kept", e instanceof Error && e.code === "EXIT_NOT_US" && e.detail === "loc=CA" && e.exit === "us3" && e.step === "collect" && e.host === "example.test" && e.name === "EngineError", JSON.stringify([e.code, e.detail, e.exit, e.step, e.host, e.name]));
    check("error: the cause is kept (the given error itself)", e.cause === cause, String(e.cause));
    check("error: options are optional", (() => { try { const x = new EngineError("AI_OFF", "set off"); return x.code === "AI_OFF" && x.exit === undefined; } catch { return false; } })(), "");
    check("blocked: blockedLine gives the owner's example line", blockedLine(e, "restart the us3 tunnel") === "BLOCKED: EXIT_NOT_US us3 loc=CA | unblocks: restart the us3 tunnel", String(blockedLine(e, "restart the us3 tunnel")));

    const run = (args) => spawnSync(process.execPath, [path.join(dir, "runbook-audit.mjs"), ...args], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PEWP_ERRORS: errPath } });
    const doc = path.join(tmp, "runbook-audit.md");
    const w = run(["--write", "--doc", doc]);
    const text = fs.existsSync(doc) ? fs.readFileSync(doc, "utf8") : "";
    check("runbook: --write makes one row per code, in the table's order, and a header that says generated", w.status === 0 && NAMES.every((n) => text.includes("## " + n + "\n")) && /generated/i.test(text.split("\n").slice(0, 6).join("\n")) && NAMES.map((n) => text.indexOf("## " + n + "\n")).every((v, i, a) => i === 0 || v > a[i - 1]), "exit " + w.status + " " + w.stderr);
    check("runbook: a row holds the confirm command and the fix of its code", NAMES.every((n) => !CODES?.[n] || (text.includes(CODES[n].confirm) && text.includes(CODES[n].fix))), "");
    const ok = run(["--check", "--doc", doc]);
    check("runbook: --check exits 0 on the generated doc", ok.status === 0, "exit " + ok.status + " " + ok.stdout + ok.stderr);
    const cut = text.replace(/## WALL_HELD\n[\s\S]*?(?=\n## |$)/, "");
    fs.writeFileSync(doc + ".cut.md", cut);
    const r1 = run(["--check", "--doc", doc + ".cut.md"]);
    check("runbook: --check exits 1 naming WALL_HELD when its row is deleted", cut !== text && r1.status === 1 && /WALL_HELD/.test(r1.stdout + r1.stderr), "exit " + r1.status + " " + r1.stdout + r1.stderr);
    fs.writeFileSync(doc + ".extra.md", text + "\n## NOT_A_REAL_CODE\n\nmeaning: x\n");
    const r2 = run(["--check", "--doc", doc + ".extra.md"]);
    check("runbook: --check exits 1 naming a row that has no code", r2.status === 1 && /NOT_A_REAL_CODE/.test(r2.stdout + r2.stderr), "exit " + r2.status + " " + r2.stdout + r2.stderr);
    const cmds = NAMES.map((n) => [n, /^node (\S+)/.exec(CODES?.[n]?.confirm || "")?.[1]]).filter(([, s]) => s);
    const gone = cmds.filter(([, s]) => !fs.existsSync(path.resolve(REPO, s)));
    check("runbook: every command-shaped confirm names a script that exists in the repo", cmds.length > 0 && !gone.length, JSON.stringify(gone));
    const real = run(["--check", "--doc", REAL_DOC]);
    check("runbook: --check exits 0 on docs/product/runbook-audit.md as committed", real.status === 0, "exit " + real.status + " " + real.stdout + real.stderr);
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "a code's row removed from the doc still passes the check", patches: [{ file: "runbook-audit.mjs", from: "if (!have.includes(c)) out.push(", to: "if (false) out.push(" }], expect: [/^runbook: --check exits 1 naming WALL_HELD/] },
  { name: "blockedLine drops the code", patches: [], errPatch: { from: "[err.code, err.exit, err.detail]", to: "[err.exit, err.detail]" }, expect: [/^blocked:/] },
  { name: "EngineError drops the cause", patches: [], errPatch: { from: "cause === undefined ? undefined : { cause }", to: "undefined" }, expect: [/^error: the cause is kept/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-engine-errors.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.env.PEWP_ERRORS ??= REAL_ERRORS;
  // --targets-only (mutant-targets.mjs): the kit counts only patches[]; the errPatch faults patch ../collector/src/errors.mjs, so they are counted here
  if (A.includes("--targets-only")) {
    const src = fs.readFileSync(REAL_ERRORS, "utf8"), bad = MUTANTS.filter((m) => m.errPatch && src.split(m.errPatch.from).length - 1 !== 1);
    for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name + " (test-engine-errors.mjs): ../collector/src/errors.mjs found " + (src.split(m.errPatch.from).length - 1) + " times");
    if (bad.length) { console.log("TARGETS-ONLY test-engine-errors.mjs: " + MUTANTS.length + " mutants, " + bad.length + " missing"); process.exit(1); }
  }
  process.exit(await main({ label: "ENGINE ERRORS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
