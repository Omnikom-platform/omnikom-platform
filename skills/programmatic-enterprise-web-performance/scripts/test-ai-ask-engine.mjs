// Usage: node test-ai-ask-engine.mjs [--no-mutants] [--mutant <text>] [--json]
// Test of ai-ask-engine.mjs (OMNIFRAME S4, 2026-12-02): the script the pipeline's ai-ask step now runs in place of ask-assistants.mjs. The engine
// drives the WORK BROWSER by raw CDP (fetch + WebSocket to its debugging port); this test NEVER opens a browser and NEVER asks a real assistant. It proves:
//  E1  the engine saves each reply through ai-oneshot.mjs save --mode ai-ask (the capture ai-count counts and import-ai.mjs reads);
//  E2  the engine writes asked.json into {pewp}/captures/ai-oneshot/ (the ai-ask step's evidence path), resolved from the url and --cwd, NOT into the cwd;
//  E3  with no work browser open and a dead port the engine stops honestly (exit 0 after recording the run), never crashing and never faking a reply;
//  E4  the manifest chains the engine's output to the importer: ai-ask runs ai-ask-engine.mjs and writes {pewp}/captures/ai-oneshot/, ai-count reads that
//      dir and depends on ai-ask, and ai-import depends on ai-count;
//  E5  a robot or human wall is recorded with ai-oneshot blocked (never passed) and no model or LLM API is ever called;
//  E6  with NO --port, the engine resolves the open direct browser's port from directPort() (an async fn, so it must be awaited) and passes the browser-open gate
//      instead of a false BLOCKED — the bug Number((await import(..)).directPort()) is NaN→null and wedges the manifest ai-ask step (which passes no --port).
// Watched-fail mutants patch a copy of the scripts folder and must turn the named assertions red.
import fs from "node:fs";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SITE = "https://sample-valley-realty.test/", HOST = "sample-valley-realty.test";
const MANIFEST = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8"));
const step = (id) => MANIFEST.steps.find((s) => s.id === id) || {};

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = fs.mkdtempSync(path.join(require_os(), "pewp-ai-ask-engine-"));
  const src = fs.readFileSync(path.join(dir, "ai-ask-engine.mjs"), "utf8");
  try {
    // E1: the engine's own save goes through ai-oneshot save with --mode ai-ask
    check("E1: the engine saves each reply through ai-oneshot.mjs save --mode ai-ask (the capture ai-count and import-ai read)",
      /ai-oneshot\.mjs/.test(src) && /aoo\(\['save'/.test(src) && /'--mode','ai-ask'/.test(src),
      "the engine does not save via ai-oneshot save --mode ai-ask");

    // E2 + E3: run the engine with a dead port and no work browser; asked.json must land at the evidence path, not the cwd
    const cwd = path.join(tmp, "run"); fs.mkdirSync(cwd, { recursive: true });
    const r = spawnSync(process.execPath, [path.join(dir, "ai-ask-engine.mjs"), SITE, "--cwd", cwd, "--port", "59999", "--engines", "chatgpt"],
      { encoding: "utf8", windowsHide: true, timeout: 60000 });
    const out = (r.stdout || "") + (r.stderr || "");
    const evidence = path.join(cwd, "site-checks", HOST, ".pewp", "captures", "ai-oneshot", "asked.json");
    const wrong = path.join(cwd, "asked.json");
    check("E2: asked.json is written into {pewp}/captures/ai-oneshot/ (the ai-ask step evidence path), not into the cwd",
      fs.existsSync(evidence) && !fs.existsSync(wrong), `evidence=${fs.existsSync(evidence)} wrong=${fs.existsSync(wrong)} | exit ${r.status} | ${out.slice(0, 300)}`);
    check("E3: with a dead port and no work browser the engine stops honestly (exit 0, ASKED_JSON printed), never crashing or faking a reply",
      r.status === 0 && /ASKED_JSON /.test(out) && !/fatal|TypeError|is not a function|unhandled/i.test(out), `exit ${r.status} | ${out.slice(0, 300)}`);

    // E4: the manifest chains the engine's output to the importer
    const ask = step("ai-ask"), cnt = step("ai-count"), imp = step("ai-import");
    check("E4: the manifest runs ai-ask-engine.mjs for ai-ask, writes {pewp}/captures/ai-oneshot/, ai-count reads that dir and depends on ai-ask, and ai-import depends on ai-count",
      ask.script === "scripts/ai-ask-engine.mjs" && (ask.outputs || []).some((o) => o.startsWith("{pewp}/captures/ai-oneshot/")) &&
      (cnt.dependsOn || []).includes("ai-ask") && (cnt.inputs || []).includes("{pewp}/captures/ai-oneshot/") &&
      (imp.dependsOn || []).includes("ai-count"),
      JSON.stringify({ ask: ask.script, out: ask.outputs, cntDep: cnt.dependsOn, cntIn: cnt.inputs, impDep: imp.dependsOn }));

    // E5: a wall is recorded with ai-oneshot blocked, and no model / LLM API is ever called
    check("E5: a robot or human wall is recorded with ai-oneshot blocked (never passed), and the engine calls no model or LLM API",
      /aoo\(\['blocked',URL,engine,'--reason',blocked,'--cwd',cwd\]\)/.test(src) &&
      !/api\.openai\.com|api\.anthropic\.com|generativelanguage|googleapis|openai|anthropic/i.test(src),
      "the engine does not record a wall via ai-oneshot blocked, or it names an LLM API");

    // E6: with NO --port the engine must read the OPEN direct browser's port from directPort() (async). A tiny local server answers /json/version so
    //     direct-browser.mjs's directPort resolves the fake port from $DIRECT_BROWSER_HOME/state.json; the engine must then pass the browser-open gate.
    const wbh = path.join(tmp, "wbhome"); fs.mkdirSync(wbh, { recursive: true });
    const srv = http.createServer((req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(/\/json\/list/.test(req.url || "") ? "[]" : "{}"); });
    await new Promise((res) => srv.listen(0, "127.0.0.1", res));
    const fakePort = srv.address().port;
    fs.writeFileSync(path.join(wbh, "state.json"), JSON.stringify({ port: fakePort }));
    const cwd6 = path.join(tmp, "run6"); fs.mkdirSync(cwd6, { recursive: true });
    let out6 = "", status6 = null;
    try {
      // async spawn (NOT spawnSync): spawnSync would block this process's event loop and the local server could not answer the engine's /json/version fetch
      const r6 = await new Promise((resolve) => {
        const ch = spawn(process.execPath, [path.join(dir, "ai-ask-engine.mjs"), SITE, "--cwd", cwd6, "--engines", "gemini"],
          { windowsHide: true, env: { ...process.env, DIRECT_BROWSER_HOME: wbh } });
        let o = ""; ch.stdout.on("data", (d) => o += d); ch.stderr.on("data", (d) => o += d);
        const to = setTimeout(() => { try { ch.kill(); } catch { /* gone */ } resolve({ status: null, out: o }); }, 60000);
        ch.on("close", (code) => { clearTimeout(to); resolve({ status: code, out: o }); });
      });
      out6 = r6.out; status6 = r6.status;
    } finally { srv.close(); }
    check("E6: with no --port the engine resolves the open direct browser's port from directPort() (awaited) and passes the browser-open gate, not a false BLOCKED",
      status6 === 0 && !/BLOCKED the (audit|direct) browser is not open/.test(out6) && !/gemini: no config/.test(out6), `exit ${status6} | ${out6.slice(0, 400)}`);

    {
    // E9 + E10: a closed browser is opened by the step through its own open command (injected opener, no real browser), then asked; when open fails the step is BLOCKED (exit 3) with the reason and nothing is asked
    const chome = path.join(tmp, "chome"); fs.mkdirSync(chome, { recursive: true });
    const srv9 = http.createServer((req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(/\/json\/list/.test(req.url || "") ? "[]" : "{}"); });
    await new Promise((res) => srv9.listen(0, "127.0.0.1", res));
    const calls = path.join(tmp, "opener-calls.txt");
    const openOk = path.join(tmp, "opener-ok.mjs"), openBad = path.join(tmp, "opener-bad.mjs");
    fs.writeFileSync(openOk, `import fs from "node:fs"; import path from "node:path";
export async function openBrowser(kind) { fs.appendFileSync(${JSON.stringify(calls)}, kind + "\\n"); fs.writeFileSync(path.join(${JSON.stringify(chome)}, "state.json"), JSON.stringify({ port: ${srv9.address().port} })); return { code: 0, lines: ["open"] }; }\n`);
    fs.writeFileSync(openBad, `export async function openBrowser(kind) { return { code: 3, lines: ["BLOCKED: Edge not found | unblocks: install Edge"] }; }\n`);
    const spawnAsk = (cwdX, opener) => new Promise((resolve) => {
      const ch = spawn(process.execPath, [path.join(dir, "ai-ask-engine.mjs"), SITE, "--cwd", cwdX, "--engines", "chatgpt"],
        { windowsHide: true, env: { ...process.env, CLEAN_BROWSER_HOME: chome, PEWP_ASK_OPENER: opener } });
      let o = ""; ch.stdout.on("data", (d) => o += d); ch.stderr.on("data", (d) => o += d);
      const to = setTimeout(() => { try { ch.kill(); } catch { /* gone */ } resolve({ status: null, out: o }); }, 60000);
      ch.on("close", (code) => { clearTimeout(to); resolve({ status: code, out: o }); });
    });
    const cwd10 = path.join(tmp, "run10"), cwd9 = path.join(tmp, "run9"); fs.mkdirSync(cwd10, { recursive: true }); fs.mkdirSync(cwd9, { recursive: true });
    let r10, r9;
    try { r10 = await spawnAsk(cwd10, openBad); fs.rmSync(path.join(chome, "state.json"), { force: true }); r9 = await spawnAsk(cwd9, openOk); } finally { srv9.close(); }
    const calls9 = fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : [];
    check("E9b: a closed browser is opened once by the step's own open command, then checked and used, not a BLOCKED not-open line",
      calls9.length === 1 && calls9[0] === "clean" && !/is not open/.test(r9.out) && /chatgpt: fresh tab|could not open a fresh tab/.test(r9.out), `calls=${calls9.join(",")} | exit ${r9.status} | ${r9.out.slice(0, 300)}`);
    const lines10 = r10.out.trim().split("\n");
    check("E10b: when the browser will not open the step ends BLOCKED (exit 3, last line BLOCKED: with the browser's reason) and asks nothing",
      r10.status === 3 && /^BLOCKED: Edge not found \| unblocks: install Edge$/.test(lines10[lines10.length - 1]) && !/fresh tab/.test(r10.out), `exit ${r10.status} | ${r10.out.slice(0, 300)}`);
    }

    // E7 + E8 (AI-CITATIONS A2): a second sitting never overwrites the first; the flat first sitting reads as the date of its own lock
    const runAsk = (c) => spawnSync(process.execPath, [path.join(dir, "ai-ask-engine.mjs"), SITE, "--cwd", c, "--port", "59999", "--engines", "chatgpt"], { encoding: "utf8", windowsHide: true, timeout: 60000 });
    const aiDir = (c) => path.join(c, "site-checks", HOST, ".pewp", "captures", "ai-oneshot");
    const jr = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
    const cwd7 = path.join(tmp, "run7"), flat = aiDir(cwd7), day = path.join(flat, "2026-12-10");
    fs.mkdirSync(day, { recursive: true });
    fs.writeFileSync(path.join(flat, "asked.json"), '{"sitting":"first","engines":{"chatgpt":{"asked":true}}}');
    fs.writeFileSync(path.join(flat, "prompt-lock.json"), '{"promptHash":"aaaa","lockedAt":"2026-11-25T10:00:00.000Z"}');
    fs.writeFileSync(path.join(day, "prompt-lock.json"), '{"promptHash":"bbbb","lockedAt":"2026-12-10T09:00:00.000Z"}');
    const before = [fs.readFileSync(path.join(flat, "asked.json"), "utf8"), fs.readFileSync(path.join(flat, "prompt-lock.json"), "utf8")];
    const r7 = runAsk(cwd7), mid7 = jr(path.join(day, "asked.json"));
    check("E7: with a dated second sitting on file, asked.json lands in captures/ai-oneshot/<date>/ and the first sitting's asked.json and lock stay byte-identical",
      r7.status === 0 && mid7?.sitting === "2026-12-10" && fs.readFileSync(path.join(flat, "asked.json"), "utf8") === before[0] && fs.readFileSync(path.join(flat, "prompt-lock.json"), "utf8") === before[1],
      `exit ${r7.status} | day sitting=${mid7?.sitting} | flat asked unchanged=${fs.readFileSync(path.join(flat, "asked.json"), "utf8") === before[0]} | ${((r7.stdout || "") + (r7.stderr || "")).slice(0, 200)}`);
    const cwd8 = path.join(tmp, "run8"), flat8 = aiDir(cwd8);
    fs.mkdirSync(flat8, { recursive: true });
    fs.writeFileSync(path.join(flat8, "prompt-lock.json"), '{"promptHash":"aaaa","lockedAt":"2026-11-25T10:00:00.000Z"}');
    const r8 = runAsk(cwd8), a8 = jr(path.join(flat8, "asked.json"));
    check("E8: with only the flat files the sitting is read as the date of the lock's own lockedAt (2026-11-25), asked.json stays flat and no dated folder is made",
      r8.status === 0 && a8?.sitting === "2026-11-25" && fs.readdirSync(flat8).every((n) => !fs.statSync(path.join(flat8, n)).isDirectory()),
      `exit ${r8.status} | sitting=${a8?.sitting} | ${fs.readdirSync(flat8).join(",")}`);

    // E9 to E12 (the engine opens a closed browser itself): no --port and no open browser. PEWP_ASK_OPENER names a test module with openBrowser(kind); the browser homes are
    // empty folders (DIRECT_BROWSER_HOME, CLEAN_BROWSER_HOME), so a browser open on this machine is never read. A fake DevTools server stands for the opened browser.
    const homeA = path.join(tmp, "home-audit"), homeC = path.join(tmp, "home-clean"), opLog = path.join(tmp, "opener.log");
    fs.mkdirSync(homeA, { recursive: true }); fs.mkdirSync(homeC, { recursive: true });
    const opener = path.join(tmp, "opener.mjs");
    fs.writeFileSync(opener, [
      "import fs from 'node:fs'; import path from 'node:path';",
      "export function openBrowser(kind){",
      "  fs.appendFileSync(process.env.OPENER_LOG, kind + '\\n');",
      "  if (process.env.OPENER_THROW === kind) throw new Error('boom');",
      "  if ((process.env.OPENER_FAIL || '').split(',').includes(kind)) return { code: 3, lines: ['noise', 'BLOCKED: the ' + kind + ' browser did not open: fixture | unblocks: open it by hand'] };",
      "  const home = kind === 'clean' ? process.env.CLEAN_BROWSER_HOME : process.env.DIRECT_BROWSER_HOME;",
      "  fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ port: Number(process.env.OPENER_PORT) }));",
      "  return { code: 0, lines: ['OK opened'] };",
      "}"].join("\n"));
    const srv9 = http.createServer((req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(/\/json\/list/.test(req.url || "") ? "[]" : "{}"); });
    await new Promise((res) => srv9.listen(0, "127.0.0.1", res));
    const port9 = srv9.address().port;
    const askOpen = async (name, engines, extra) => {
      for (const h of [homeA, homeC]) fs.rmSync(path.join(h, "state.json"), { force: true });
      fs.rmSync(opLog, { force: true });
      const c = path.join(tmp, name); fs.mkdirSync(c, { recursive: true });
      const r = await new Promise((resolve) => {
        const ch = spawn(process.execPath, [path.join(dir, "ai-ask-engine.mjs"), SITE, "--cwd", c, "--engines", engines],
          { windowsHide: true, env: { ...process.env, PEWP_ASK_OPENER: opener, OPENER_LOG: opLog, OPENER_PORT: String(port9), DIRECT_BROWSER_HOME: homeA, CLEAN_BROWSER_HOME: homeC, OPENER_FAIL: "", OPENER_THROW: "", ...extra } });
        let o = ""; ch.stdout.on("data", (d) => o += d); ch.stderr.on("data", (d) => o += d);
        const to = setTimeout(() => { try { ch.kill(); } catch { /* gone */ } resolve({ status: null, out: o }); }, 90000);
        ch.on("close", (code) => { clearTimeout(to); resolve({ status: code, out: o }); });
      });
      const asked = (() => { try { return JSON.parse(fs.readFileSync(path.join(c, "site-checks", HOST, ".pewp", "captures", "ai-oneshot", "asked.json"), "utf8")); } catch { return null; } })();
      const opened = fs.existsSync(opLog) ? fs.readFileSync(opLog, "utf8").trim().split("\n").filter(Boolean) : [];
      return { ...r, asked, opened, last: r.out.trim().split("\n").pop() };
    };
    try {
      const e9 = await askOpen("run9", "gemini", {});
      check("E9: with no --port and the audit browser closed, the engine opens it itself (once, by its own open command), reads its port and goes on: no BLOCKED-browser line, exit 0, the engine is not marked 'no browser'",
        e9.status === 0 && e9.opened.join() === "audit" && !/BLOCKED: the \w+ browser/.test(e9.out) && e9.asked?.engines?.gemini && e9.asked.engines.gemini.blocked !== "no browser", `exit ${e9.status} opened=${e9.opened} ${e9.out.slice(0, 300)}`);
      const e10 = await askOpen("run10", "gemini", { OPENER_FAIL: "audit" });
      check("E10: when the browser will not open and no engine could be asked, the engine writes asked.json, prints the open command's own BLOCKED line LAST and exits 3 (never exit 0 with nothing asked)",
        e10.status === 3 && e10.opened.join() === "audit" && e10.last === "BLOCKED: the audit browser did not open: fixture | unblocks: open it by hand" && e10.asked?.engines?.gemini?.blocked === "no browser", `exit ${e10.status} opened=${e10.opened} last=${e10.last} ${e10.out.slice(0, 200)}`);
      const e11 = await askOpen("run11", "gemini", { OPENER_THROW: "audit" });
      check("E11: an open command that throws is a BLOCKED last line with the reason and how to unblock it, exit 3",
        e11.status === 3 && e11.last === "BLOCKED: the audit browser did not open: boom | unblocks: node direct-browser.mjs open", `exit ${e11.status} last=${e11.last}`);
      const e12 = await askOpen("run12", "chatgpt,gemini", { OPENER_FAIL: "clean" });
      check("E12: when only one of two engines' browsers will not open the other is still asked: exit 0 (not 3), each browser kind opened once, the closed one is 'no browser' in asked.json",
        e12.status === 0 && e12.opened.slice().sort().join() === "audit,clean" && e12.asked?.engines?.chatgpt?.blocked === "no browser" && e12.asked?.engines?.gemini?.blocked !== "no browser", `exit ${e12.status} opened=${e12.opened} ${JSON.stringify(e12.asked?.engines)} ${e12.out.slice(0, 200)}`);
    } finally { srv9.close(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
  return results;
}
function require_os() { return process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp"; }

const ENG = "ai-ask-engine.mjs";
const MUTANTS = [
  { name: "asked.json goes back to the cwd", patches: [{ file: ENG, from: "path.join(sittingDir,'asked.json')", to: "path.join(cwd,'asked.json')" }], expect: [/^E2:/] },
  { name: "asked.json flat (the sitting path removed)", patches: [{ file: ENG, from: "sittingDir=sittingDirOf(ctx.pewp);", to: "sittingDir=aiBase;" }], expect: [/^E7:/] },
  { name: "a wall is no longer recorded with ai-oneshot blocked", patches: [{ file: ENG, from: "aoo(['blocked',URL,engine,'--reason',blocked,'--cwd',cwd]);", to: ";" }], expect: [/^E5:/] },
  { name: "the open direct browser's port is not awaited (Number(Promise)=NaN -> false BLOCKED)", patches: [{ file: ENG, from: "Number(await (await import('./direct-browser.mjs')).directPort())", to: "Number((await import('./direct-browser.mjs')).directPort())" }], expect: [/^E6:/] },
  { name: "a closed browser is not opened by the engine", patches: [{ file: ENG, from: "let r; try { r = await openOwn(kind); }", to: "let r; try { r = { code:3, lines:[] }; }" }], expect: [/^E9:/] },
  { name: "no engine could be asked but the exit is 0", patches: [{ file: ENG, from: "console.log(openFail.get(k)||'BLOCKED: the browser is not open | unblocks: node direct-browser.mjs open'); process.exit(3); }", to: "console.log(openFail.get(k)||'BLOCKED: the browser is not open | unblocks: node direct-browser.mjs open'); process.exit(0); }" }], expect: [/^E10:/, /^E11:/] },
  { name: "one closed browser stops the whole step", patches: [{ file: ENG, from: "if(closed.length && closed.length===engList.length){", to: "if(closed.length){" }], expect: [/^E12:/] },
  { name: "the open command's own BLOCKED line is lost", patches: [{ file: ENG, from: ".filter(l=>/^BLOCKED:/.test(l)).pop()", to: ".filter(l=>false).pop()" }], expect: [/^E10:/] },
  { name: "a throwing open command is not caught", patches: [{ file: ENG, from: "catch(e) { r = { code:3, lines:['BLOCKED: the '+kind+' browser did not open: '+e.message+' | unblocks: node '+(kind==='clean'?'clean-browser':'direct-browser')+'.mjs open'] }; }", to: "catch(e) { r = { code:3, lines:[] }; }" }], expect: [/^E11:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-ai-ask-engine.mjs [--no-mutants] [--mutant <text>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "AI ASK ENGINE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
