// Usage: node test-rivals.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of job 8b: a Claude session with a written playbook proposes the rivals (scripts/rivals.mjs, named by the step's mark runner "rivals"); a program checks every
// row's evidence page (scripts/rivals-check.mjs) and writes competitors-proposed.json. A stub stands in for claude (env PEWP_CLAUDE_CMD); the pages come from local servers
// on 127.0.0.1 (port 0, closed at the end). The business and its rivals are invented. Real rival quality and live fetches are UNPROVEN until job 7.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const REALSKILL = path.resolve(here, "..");
const REPO = path.resolve(here, "..", "..", "..");
const imp = (f) => import(pathToFileURL(f).href);
const BUSINESS = { name: "Harbor Lane Plumbing", domain: "harborlane.test", offer: "drain and boiler repair", serviceArea: ["Marlow, OR"], rankTracking: { locations: ["Marlow, OR"] } };

const STUB = String.raw`
const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR, mode = process.env.STUB_MODE || "ok";
fs.mkdirSync(dir, { recursive: true });
fs.appendFileSync(path.join(dir, "calls.txt"), "x\n");
let stdin = "";
process.stdin.on("data", (d) => { stdin += d; });
process.stdin.on("end", () => {
  fs.writeFileSync(path.join(dir, "stdin.txt"), stdin);
  fs.writeFileSync(path.join(dir, "argv.json"), JSON.stringify(process.argv.slice(2)));
  if (mode === "exit") { process.stderr.write("stub failure line\n"); process.exit(1); }
  process.stdout.write(JSON.stringify({ type: "result", subtype: process.env.STUB_SUBTYPE || "success", is_error: false, result: process.env.STUB_RESULT, ...(process.env.STUB_STRUCT ? { structured_output: JSON.parse(process.env.STUB_STRUCT) } : {}), usage: { input_tokens: 5, output_tokens: 6 }, total_cost_usd: 0.01 }));
});
`;

// one local server per answer kind; each counts its requests
function serve(kind) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    if (kind === "hang") return;   // never answers
    if (kind === "ok") { res.writeHead(200, { "content-type": "text/html" }); return res.end(req.url === "/domain" ? "<p>see rival-two.test for prices in Marlow</p>" : "<h1>Rival One Plumbing</h1> Marlow"); }
    if (kind === "nameless") { res.writeHead(200); return res.end("<p>a page about something else</p>"); }
    res.writeHead({ nf: 404, forbidden: 403, limit: 429 }[kind]); res.end("no");
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, hits, base: "http://127.0.0.1:" + srv.address().port })));
}

const rowOf = (name, domain, url, extra = {}) => ({ name, domain, handle: null, platform: "web", kind: "agency", evidenceUrl: url, closeness: 4, note: "found in the map pack", ...extra });
const answer = (rows) => JSON.stringify({ rows });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("rivals"); const STUBFILE = path.join(tmp, "stub-claude.cjs"); W(STUBFILE, STUB);
  process.env.PEWP_MODELS_FILE = path.join(REALSKILL, "schemas", "models.json");
  const srvs = {};
  for (const k of ["ok", "nameless", "nf", "forbidden", "limit", "hang"]) srvs[k] = await serve(k);
  const guard = await imp(path.join(REPO, "tools", "proc-guard", "index.mjs"));
  let R = null, C = null;
  try { R = await imp(path.join(dir, "rivals.mjs")); } catch (e) { R = { importError: String(e.message).slice(0, 200) }; }
  try { C = await imp(path.join(dir, "rivals-check.mjs")); } catch (e) { C = { importError: String(e.message).slice(0, 200) }; }
  const man = J(path.join(REALSKILL, "pipeline.json"));
  const ids = man.steps.map((s) => s.id);
  let SHAPED = null; try { const { assemble } = await imp(path.join(dir, "intake.mjs")); SHAPED = assemble({ name: "Harbor Lane Plumbing", domain: "harborlane.test", kind: "plumber", offer: "drain and boiler repair", market: { country: "US", language: "en" }, locations: [{ name: "Marlow, OR", address: "1 Dock St, Marlow, OR 97000", serviceArea: ["Marlow, OR"] }, { name: "Fennick, OR", address: "2 Mill Rd, Fennick, OR 97001", serviceArea: ["Fennick, OR", "Marlow, OR"] }] }).business; } catch { /* the check g0 reports it */ }
  const fixture = (label, biz = BUSINESS) => {
    const pewp = path.join(tmp, label, ".pewp"), rec = path.join(tmp, label, "stub");
    W(path.join(pewp, "business.json"), biz); W(path.join(pewp, "approved", "business.json"), biz);
    W(path.join(pewp, "position.json"), { note: "invented position" });
    fs.mkdirSync(path.join(pewp, "research"), { recursive: true });
    return { pewp, rec };
  };
  const env = (f, mode, result) => ({ ...process.env, PEWP_CLAUDE_CMD: STUBFILE, STUB_DIR: f.rec, STUB_MODE: mode, STUB_RESULT: result ?? "" });
  const mark = { playbook: "playbooks/rivals.md", modelKey: "phrases", runner: "rivals" };
  const runR = (f, mode, result, o = {}) => R.runClaudeStep({ mark, skillDir: REALSKILL, pewp: f.pewp, env: env(f, mode, result), timeoutMs: 30000, kill: guard.killTree, now: () => Date.now(), ...o });
  const calls = (f) => (fs.existsSync(path.join(f.rec, "calls.txt")) ? fs.readFileSync(path.join(f.rec, "calls.txt"), "utf8").trim().split("\n").filter(Boolean).length : 0);
  const candPath = (f) => path.join(f.pewp, "research", "competitors-candidates.json");
  try {
    // ---- a: the manifest
    {
      const bad = [], rv = man.steps.find((s) => s.id === "rivals"), rc = man.steps.find((s) => s.id === "rivals-check"), ap = man.steps.find((s) => s.id === "approve-competitors");
      if (!rv) bad.push("no step rivals"); else {
        if (!(rv.runsClaude && rv.runsClaude.runner === "rivals" && rv.runsClaude.playbook === "playbooks/rivals.md")) bad.push("rivals has no mark with runner rivals and playbooks/rivals.md");
        if (!fs.existsSync(path.join(REALSKILL, "playbooks", "rivals.md"))) bad.push("playbooks/rivals.md is missing");
      }
      if (!rc) bad.push("no step rivals-check");
      if (rv && rc && ap && !(ids.indexOf("rivals") < ids.indexOf("rivals-check") && ids.indexOf("rivals-check") < ids.indexOf("approve-competitors"))) bad.push("order is not rivals, rivals-check, approve-competitors");
      if (rc && !(rc.dependsOn || []).includes("rivals")) bad.push("rivals-check does not depend on rivals");
      const cp = man.steps.find((s) => s.id === "competitors");
      if (ap && JSON.stringify(ap.dependsOn) !== '["rivals-check"]') bad.push("approve-competitors dependsOn is " + JSON.stringify(ap.dependsOn));
      if (!cp || !(cp.dependsOn || []).includes("approve-competitors")) bad.push("competitors does not wait for approve-competitors: " + JSON.stringify(cp && cp.dependsOn));
      if (cp && !(ids.indexOf("approve-competitors") < ids.indexOf("competitors"))) bad.push("competitors stands before approve-competitors");
      const L = await imp(path.join(dir, "lib-pipeline.mjs"));
      const v = L.validateManifest(man, { skillDir: REALSKILL, repoRoot: REPO });
      if (v.problems.length) bad.push("manifest problems: " + v.problems.slice(0, 2).map((x) => x.detail).join(" / "));
      check("a: the manifest has rivals (mark, runner rivals, playbook) and rivals-check before approve-competitors, which waits for rivals-check alone; competitors comes after approve-competitors and waits for it; the manifest is valid", !bad.length, bad.join(" | "));
    }
    // ---- b: the session writes candidates; rivals-check labels every row
    {
      const bad = [], f = fixture("b");
      const rows = [
        rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one"),
        rowOf("Rival Two", "rival-two.test", srvs.ok.base + "/domain"),
        rowOf("Rival Three Drains", "rival-three.test", srvs.nameless.base + "/x"),
        rowOf("Rival Four Pipes", "rival-four.test", srvs.nf.base + "/x"),
        rowOf("Rival Five Boilers", "rival-five.test", srvs.forbidden.base + "/x"),
        rowOf("Rival Six Heating", "rival-six.test", srvs.hang.base + "/x"),
        rowOf("Rival Seven Rooter", "rival-seven.test", srvs.limit.base + "/a"),
        rowOf("Rival Eight Rooter", "rival-eight.test", srvs.limit.base + "/b"),
      ];
      const r = R.runClaudeStep ? await runR(f, "ok", answer(rows)) : { state: "none", line: String(R.importError) };
      if (r.state !== "RUN") bad.push("session state " + r.state + ": " + String(r.line).slice(0, 120));
      if (calls(f) !== 1) bad.push("stub calls " + calls(f));
      const cand = fs.existsSync(candPath(f)) ? J(candPath(f)) : null;
      if (!cand || !Array.isArray(cand.rows) || cand.rows.length !== 8 || cand.by !== "claude" || !cand.model || cand.playbook !== "rivals.md" || !cand.at) bad.push("candidates file has not the shape {by, model, playbook, at, rows}");
      const sent = fs.existsSync(path.join(f.rec, "stdin.txt")) ? fs.readFileSync(path.join(f.rec, "stdin.txt"), "utf8") : "";
      if (!sent.includes("Harbor Lane Plumbing") || !sent.includes("BUSINESS-DATA")) bad.push("the prompt lacks the fenced business data");
      const ctx = { pewp: f.pewp, rdir: path.join(f.pewp, "research"), domain: BUSINESS.domain, business: BUSINESS };
      let c = null;
      try { c = await C.checkRivals(ctx, { timeoutMs: 1500, edgeFn: async () => ({ error: "no debug Edge in a test" }) }); } catch (e) { bad.push("checkRivals threw: " + String(e.message).slice(0, 100)); }
      const pp = path.join(f.pewp, "research", "competitors-proposed.json"), prop = fs.existsSync(pp) ? J(pp) : null;
      if (prop) {
        // only a row a page showed stays; every other rival is left out of the list and named with its state and reason
        const shown = prop.rows.map((x) => x.name + ": " + x.state).sort();
        if (JSON.stringify(shown) !== JSON.stringify(["Rival One Plumbing: shown", "Rival Two: shown"])) bad.push("rows are " + JSON.stringify(shown));
        if (JSON.stringify(prop.needsEvidence) !== "[]") bad.push("needsEvidence is " + JSON.stringify(prop.needsEvidence));
        const left = {
          "Rival Three Drains": /^name-missing: /, "Rival Four Pipes": /^not-found: 404 from /, "Rival Five Boilers": /^http-error: 403 from [^;]*; laptop Edge: /,
          "Rival Six Heating": /^no-answer: no answer from /, "Rival Seven Rooter": /^rate-limited: 429 from /, "Rival Eight Rooter": /^not-checked: not asked: \S+ answered 429/,
        };
        for (const [n, re] of Object.entries(left)) { const d = (prop.dropped || []).filter((x) => x.name === n); if (d.length !== 1 || !re.test(d[0].why)) bad.push(n + " is not left out once with its reason: " + JSON.stringify(d)); }
        if ((prop.dropped || []).length !== 6 || prop.allLeftOut) bad.push("dropped holds " + (prop.dropped || []).length + " rows, allLeftOut " + prop.allLeftOut);
        const apDir = fs.mkdtempSync(path.join(path.dirname(f.pewp), "apv-")); fs.mkdirSync(path.join(apDir, "research")); fs.copyFileSync(pp, path.join(apDir, "research", "competitors-proposed.json"));
        const ap = spawnSync(process.execPath, [path.join(scriptsDir, "approve.mjs"), "x", "competitors", "--pewp", apDir, "--by", "Test Owner"], { encoding: "utf8", timeout: 30000 });
        const said = (ap.stdout || "") + (ap.stderr || "");
        if (ap.status !== 0 || !/approve competitors: 2 rows signed/.test(said)) bad.push("approve.mjs competitors does not sign the 2 shown rows: " + said.slice(0, 160));
      } else bad.push("competitors-proposed.json is not written");
      if (srvs.limit.hits.length !== 1) bad.push("the 429 host was asked " + srvs.limit.hits.length + " times");
      if (srvs.nf.hits.length !== 1) bad.push("the 404 host was asked " + srvs.nf.hits.length + " times");
      check("b: the session writes the candidates; rivals-check keeps the shown rows, leaves every other one (name-missing, not-found, http-error, no-answer, rate-limited, not-checked) out by name with its state and reason, approve signs the shown ones, a 429 host is asked once", !bad.length, bad.join(" | "));
    }
    // ---- c: a bad row is left out by name; an answer with no usable row is tried once more, then an empty list with the reason
    const listOf = (f) => (fs.existsSync(candPath(f)) ? J(candPath(f)) : null);
    const emptyWith = (f, r) => { const c = listOf(f); return c && Array.isArray(c.rows) && c.rows.length === 0 && c.by === "claude" && c.failed === r.line ? "" : "the candidates file is not an empty list with the BLOCKED line: " + JSON.stringify(c).slice(0, 160); };
    {
      const bad = [];
      const good = rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one");
      const stands = [
        ["the business itself by domain", [good, rowOf("Harbor Lane", "www.harborlane.test", srvs.ok.base + "/self")], null],
        ["the business itself by name", [good, rowOf("Harbor Lane Plumbing", "other.test", srvs.ok.base + "/self")], null],
        ["one row with no evidence url", [good, { ...rowOf("Rival Two", "rival-two.test", ""), evidenceUrl: null }], "Rival Two"],
      ];
      for (const [label, rows, named] of stands) {
        const f = fixture("c-" + label.replace(/\W+/g, "-"));
        const r = await runR(f, "ok", answer(rows)), c = listOf(f);
        if (r.state !== "RUN" || calls(f) !== 1) bad.push(label + ": " + r.state + ", " + calls(f) + " calls, " + String(r.line).slice(0, 80));
        if (!c || JSON.stringify(c.rows.map((x) => x.name)) !== '["Rival One Plumbing"]') bad.push(label + ": the list is " + JSON.stringify(c && c.rows.map((x) => x.name)));
        if (named && !(r.line.includes("left out: " + named + " (") && (c?.leftOut || []).some((x) => x.name === named))) bad.push(label + ": the row left out is not named: " + r.line);
      }
      const cases = [
        ["only the business itself", answer([rowOf("Harbor Lane Plumbing", "harborlane.test", srvs.ok.base + "/self")])],
        ["0 rows", answer([])],
        ["no evidence url", answer([{ ...good, evidenceUrl: null }])],
        ["no json", "sorry, no list today"],
      ];
      for (const [label, res] of cases) {
        const f = fixture("c-" + label.replace(/\W+/g, "-"));
        const r = await runR(f, "ok", res, { timeoutMs: 120000 });   // a second try needs more than 30 s of the step's time left
        if (r.state !== "BLOCKED" || !/answer not usable/.test(r.line)) bad.push(label + ": " + r.state + " " + String(r.line).slice(0, 80));
        if (calls(f) !== 2) bad.push(label + ": " + calls(f) + " calls, want one second try");
        const why = emptyWith(f, r); if (why) bad.push(label + ": " + why);
      }
      check("c: the business itself and a row without an evidence url are left out and the rest stands; an answer with no usable row (only itself, 0 rows, no evidence url, no JSON) is BLOCKED (answer not usable) after one second try and leaves an empty list with that reason", !bad.length, bad.join(" | "));
    }
    // ---- d: a failing session
    {
      const bad = [], f = fixture("d");
      const r = await runR(f, "exit", "", { timeoutMs: 120000 });
      if (r.state !== "BLOCKED" || !/claude ended with code 1: stub failure line/.test(r.line)) bad.push(r.state + " " + String(r.line).slice(0, 120));
      if (calls(f) !== 2) bad.push("stub calls " + calls(f) + ", want one second try");
      const why = emptyWith(f, r); if (why) bad.push(why);
      const g = fixture("d2");
      const r2 = await runR(g, "ok", "{}", { env: { ...env(g, "ok", "{}"), PEWP_CLAUDE_CMD: path.join(tmp, "nowhere.cjs") } });
      if (r2.state !== "BLOCKED" || !/claude command not found/.test(r2.line)) bad.push("missing command: " + r2.state);
      const why2 = emptyWith(g, r2); if (why2) bad.push("missing command: " + why2);
      const s = fixture("d3"); const r3 = await runR(s, "exit", "");   // 30 s in all: no room for a second try
      if (r3.state !== "BLOCKED" || calls(s) !== 1 || emptyWith(s, r3)) bad.push("short step: " + r3.state + ", " + calls(s) + " calls " + emptyWith(s, r3));
      // the empty list goes on: rivals-check writes an empty proposed list that names the reason
      await C.checkRivals({ pewp: f.pewp, rdir: path.join(f.pewp, "research"), domain: BUSINESS.domain, business: BUSINESS }, { timeoutMs: 1500, edgeFn: async () => ({ error: "no debug Edge in a test" }) });
      const prop = J(path.join(f.pewp, "research", "competitors-proposed.json"));
      if (prop.rows.length || prop.allLeftOut !== true || !(prop.dropped || []).some((x) => x.name === "no rivals list" && x.why === r.line)) bad.push("the proposed list is " + JSON.stringify(prop).slice(0, 200));
      check("d: a stub that exits 1 is BLOCKED with its line after one second try, and a missing command is BLOCKED; each leaves an empty list with the reason, which rivals-check carries on as allLeftOut", !bad.length, bad.join(" | "));
    }
    // ---- e: the runner picks the script by the mark's runner name
    {
      const bad = [];
      const { runSeo } = await imp(path.join(REPO, "tools", "omnikom-cli", "lib", "seo-run.mjs"));
      const rv = man.steps.find((s) => s.id === "rivals") || { ...man.steps.find((s) => s.id === "phrases"), id: "rivals", runsClaude: { playbook: "playbooks/rivals.md", modelKey: "phrases", runner: "rivals" } };
      const drive = async (slug, runner, result) => {
        const data = path.join(tmp, "drv-" + slug), sk = path.join(data, "skill"), rec = path.join(data, "stub");
        fs.mkdirSync(data, { recursive: true });
        fs.cpSync(dir, path.join(sk, "scripts"), { recursive: true });
        for (const d of ["rules", "schemas", "playbooks"]) if (fs.existsSync(path.join(REALSKILL, d))) fs.cpSync(path.join(REALSKILL, d), path.join(sk, d), { recursive: true });
        const pewp = path.join(sk, "site-checks", "inv-" + slug, ".pewp");
        W(path.join(sk, "scripts", "fx-inputs.mjs"), 'import fs from "node:fs"; import path from "node:path"; const pewp = process.argv[2]; fs.mkdirSync(path.join(pewp, "approved"), { recursive: true }); const b = process.env.FX_BUSINESS; fs.copyFileSync(b, path.join(pewp, "business.json")); fs.copyFileSync(b, path.join(pewp, "approved", "business.json")); fs.writeFileSync(path.join(pewp, "position.json"), "{}");\n');
        const FX = { id: "inputs", station: rv.station, module: rv.module, what: "inputs", script: "scripts/fx-inputs.mjs", args: ["{pewp}"], inputs: [], outputs: [], dependsOn: [], needsBrowser: "none", needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: "none", pace: null, timeoutMinutes: 2, evidence: [], kind: "stable", maxAgeDays: null };
        const rc = runner === undefined ? { ...rv.runsClaude } : { ...rv.runsClaude, runner };
        if (runner === null) delete rc.runner;
        const manifest = { version: 1, name: "t", what: "t", steps: [FX, { ...rv, inputs: [], dependsOn: ["inputs"], runsClaude: rc }] };
        const bf = path.join(data, "fx-business.json"); W(bf, BUSINESS);
        const e = { FX_BUSINESS: bf, ...process.env, PEWP_CLAUDE_CMD: STUBFILE, STUB_DIR: rec, STUB_MODE: "ok", STUB_RESULT: result };
        const r = await runSeo({ manifest, skillDir: sk, data: sk, repoRoot: REPO, url: "profile:inv-" + slug, client: "inv-" + slug, env: e, heavyScript: path.join(tmp, "no-heavy.mjs") });
        return { r, pewp, f: { rec, pewp }, row: r.steps.find((s) => s.id === "rivals") || {} };
      };
      const ok = await drive("rivals", undefined, answer([rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one")]));
      if (ok.row.state !== "RUN") bad.push("rivals runner: " + ok.row.state + " " + String(ok.row.line).slice(0, 100));
      if (!fs.existsSync(candPath(ok.f)) || calls(ok.f) !== 1) bad.push("rivals runner did not write the candidates with one call");
      const ph = await drive("phrases", null, answer([rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one")]));
      if (fs.existsSync(candPath(ph.f))) bad.push("a mark without runner ran rivals.mjs");
      if (!/phrases|seeds/i.test(String(ph.row.line))) bad.push("a mark without runner did not run phrases-check: " + String(ph.row.line).slice(0, 100));
      const un = await drive("unknown", "nope", "{}");
      if (un.row.state !== "BLOCKED" || !/nope/.test(String(un.row.line))) bad.push("an unknown runner name: " + un.row.state + " " + String(un.row.line).slice(0, 100));
      if (calls(un.f) !== 0 || fs.existsSync(candPath(un.f))) bad.push("an unknown runner name still ran something");
      check("e: a step marked runner rivals runs rivals.mjs; a mark without runner runs phrases-check.mjs; an unknown runner name is BLOCKED with the name and runs nothing", !bad.length, bad.join(" | "));
    }
    // ---- f: AI-STEPS S3: the isolated set, the structured answer first, the text parse as the fallback
    {
      const ROWS = [rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one"), rowOf("Rival Two", "rival-two.test", srvs.ok.base + "/domain")];
      const st = (x) => JSON.stringify(x), bad = [];
      const go = async (label, result, extra) => { const f = fixture(label); const r = await runR(f, "ok", result, { env: { ...env(f, "ok", result), ...extra } }); return { f, r }; };
      const runJ = (a) => { try { return J(path.join(a.f.pewp, "research", "rivals", "run.json")); } catch { return {}; } };
      const has = (a) => { try { return J(candPath(a.f)).rows.length === ROWS.length; } catch { return false; } };
      const a = await go("f-argv", answer(ROWS));
      const argv = a.r.state === "RUN" ? JSON.parse(fs.readFileSync(path.join(a.f.rec, "argv.json"), "utf8")) : [];
      const at = (flag) => argv.indexOf(flag);
      if (at("--setting-sources") < 0 || argv[at("--setting-sources") + 1] !== "") bad.push("no --setting-sources with an empty value");
      if (at("--system-prompt") < 0 || !String(argv[at("--system-prompt") + 1] ?? "").trim()) bad.push("no --system-prompt");
      let schema = null; try { schema = JSON.parse(argv[at("--json-schema") + 1]); } catch { /* none */ }
      if (at("--json-schema") < 0 || !schema || schema.type !== "object" || !schema.properties?.rows) bad.push("no --json-schema with a rows list: " + String(argv[at("--json-schema") + 1]).slice(0, 80));
      {
        const bad2 = [], prev = process.env.PEWP_MODELS_FILE, mf = path.join(tmp, "s4-models.json");
        try {
          fs.writeFileSync(mf, JSON.stringify({ "phrases": "m-row-test", "phrases.effort": "e-row-test" })); process.env.PEWP_MODELS_FILE = mf;
          const g = fixture("s4row"), gr = await runR(g, "ok", answer(ROWS));
          const ga = gr.state === "RUN" ? JSON.parse(fs.readFileSync(path.join(g.rec, "argv.json"), "utf8")) : [];
          if (ga[ga.indexOf("--model") + 1] !== "m-row-test" || ga[ga.indexOf("--effort") + 1] !== "e-row-test") bad2.push("argv not from the row: " + gr.state + " " + JSON.stringify(ga).slice(0, 160));
          for (const [label, row] of [["no-model", { "phrases.effort": "e-row-test" }], ["no-effort", { "phrases": "m-row-test" }]]) {
            fs.writeFileSync(mf, JSON.stringify(row));
            const h = fixture("s4" + label), hr = await runR(h, "ok", answer(ROWS));
            if (hr.state !== "BLOCKED" || !/^BLOCKED: schemas\/models\.json has no model and effort for phrases \| unblocks:/.test(hr.line || "") || calls(h) !== 0) bad2.push(label + ": " + JSON.stringify(hr).slice(0, 140) + " calls " + calls(h));
          }
        } catch (e) { bad2.push("threw " + e.message); } finally { if (prev === undefined) delete process.env.PEWP_MODELS_FILE; else process.env.PEWP_MODELS_FILE = prev; }
        check("S4: the rivals ask carries the model and the effort of its models.json row; a missing model or effort row is BLOCKED and no session starts", !bad2.length, bad2.join(" | "));
      }
      check("f: the argv holds --setting-sources with an empty value, --system-prompt and --json-schema (a rows list)", !bad.length, bad.join(" | "));
      const s = await go("f-struct", "sorry, no list in this text", { STUB_STRUCT: st({ rows: ROWS }) });
      check("f: a structured answer is used when the result text is junk", s.r.state === "RUN" && has(s), s.r.state + " " + String(s.r.line).slice(0, 100));
      const fb = await go("f-fall", "Here you go:\n\u0060\u0060\u0060json\n" + st(ROWS) + "\n\u0060\u0060\u0060");
      check("f: with no structured output the text parse still takes an old-shape answer (a bare list in a fence)", fb.r.state === "RUN" && has(fb), fb.r.state + " " + String(fb.r.line).slice(0, 100));
      const rs = runJ(s), rf = runJ(fb);
      check("f: the record says structured true or false and that the isolated set was used", rs.structured === true && rf.structured === false && rs.isolated === true && rf.isolated === true, st({ s: rs.structured, f: rf.structured, i1: rs.isolated, i2: rf.isolated }));
      const cf = fixture("f-cut");
      const co = { f: cf, r: await runR(cf, "ok", answer(ROWS), { env: { ...env(cf, "ok", answer(ROWS)), STUB_SUBTYPE: "error_max_turns" }, timeoutMs: 120000 }) };
      const cl = listOf(co.f);
      check("f: an answer cut off (subtype error_max_turns) ends BLOCKED with 'cut off' after one second try and leaves an empty list with that reason, none of the cut rows", co.r.state === "BLOCKED" && /cut off/.test(String(co.r.line)) && calls(co.f) === 2 && !!cl && cl.rows.length === 0 && cl.failed === co.r.line, co.r.state + " " + String(co.r.line).slice(0, 100) + " " + calls(co.f) + " " + JSON.stringify(cl).slice(0, 100));
    }

    // ---- g: RIVALS-LOCAL: the places of the business (locations[].serviceArea, as intake writes them) reach the model
    const sentOf = (f) => { const s = fs.readFileSync(path.join(f.rec, "stdin.txt"), "utf8"), a = s.indexOf("{", s.indexOf("<<<BUSINESS-DATA")), z = s.lastIndexOf("BUSINESS-DATA" + ">>>"); return JSON.parse(s.slice(a, z)); };
    {
      const bad = [];
      const one = [rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one")];
      const f = fixture("g", SHAPED); await runR(f, "ok", answer(one));
      const got = sentOf(f).serviceArea;
      if (JSON.stringify(got) !== JSON.stringify(["Marlow, OR", "Fennick, OR"])) bad.push("serviceArea sent " + JSON.stringify(got) + "; want " + JSON.stringify(["Marlow, OR", "Fennick, OR"]));
      const f2 = fixture("g-top", BUSINESS); await runR(f2, "ok", answer(one));   // the old wrong shape: a top-level serviceArea and no locations: no place
      const got2 = sentOf(f2).serviceArea;
      if (JSON.stringify(got2) !== "[]") bad.push("a business with only a top-level serviceArea sent " + JSON.stringify(got2) + "; want []");
      check("g: the places in locations[].serviceArea reach the model (de-duplicated, in order); a top-level serviceArea alone sends none", !bad.length, bad.join(" | "));
    }
    // ---- g0: the fixture is the real writer's shape: no top-level serviceArea, every location holds its serviceArea
    check("g0: the fixture from intake's assemble() has no top-level serviceArea and a serviceArea list on every location", SHAPED && !("serviceArea" in SHAPED) && SHAPED.locations.length === 2 && SHAPED.locations.every((l) => Array.isArray(l.serviceArea) && l.serviceArea.length), JSON.stringify(SHAPED).slice(0, 160));
    // ---- h: the Maps pack names are spread over the places (cap ceil(20 / places) per place, a name seen in two places counts once, free slots go round-robin)
    {
      const bad = [];
      const names = (p, n) => Array.from({ length: n }, (_, i) => p + "-" + String(i + 1).padStart(2, "0"));
      const pack = async (label, places) => {
        const f = fixture("h-" + label, SHAPED), dirG = path.join(f.pewp, "captures", "local", "grid");
        places.forEach((list, i) => W(path.join(dirG, "pl" + String(i + 1).padStart(2, "0") + "__plumber__r1c1.json"), { pack: list.map((t, k) => ({ position: k + 1, title: t })) }));
        await runR(f, "ok", answer([rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one")]));
        return sentOf(f).mapsPack;
      };
      const per = (list) => { const c = {}; for (const n of list) { const k = n.split("-")[0]; c[k] = (c[k] || 0) + 1; } return Object.values(c); };
      const want = (label, got, w) => { if (JSON.stringify(got) !== JSON.stringify(w)) bad.push(label + ": " + JSON.stringify(got) + "; want " + JSON.stringify(w)); };
      want("3 places of 10 names, per-place counts", per(await pack("3x10", [names("a", 10), names("b", 10), names("c", 10)])), [7, 7, 6]);
      want("1 place of 25 names, the first 20 in file order", await pack("1x25", [names("a", 25)]), names("a", 20));
      want("3 names and 10 names, none lost", per(await pack("3-10", [names("a", 3), names("b", 10)])), [3, 10]);
      want("3 names and 30 names, free slots to the longer place", per(await pack("3-30", [names("a", 3), names("b", 30)])), [3, 17]);
      want("25 places of 1 name, the first 20 places", await pack("25x1", Array.from({ length: 25 }, (_, i) => [String.fromCharCode(97 + i) + "-01"])), Array.from({ length: 20 }, (_, i) => String.fromCharCode(97 + i) + "-01"));
      want("a rival in two places counts once, at the first", await pack("shared", [["Shared Pipe Co", "a-01", "a-02"], ["shared pipe co.", "b-01", "b-02"]]), ["Shared Pipe Co", "a-01", "a-02", "b-01", "b-02"]);
      want("no grid files", await pack("none", []), []);
      check("h: the Maps pack names are spread over the places: 7,7,6; one place keeps today's first 20; 3 and 10 are 3 and 10; 3 and 30 are 3 and 17; 25 places give the first 20; a name in two places counts once; none gives []", !bad.length, bad.join(" | "));
    }
    // ---- i: competitors-proposed.md shows a State per row, after Evidence, in the seven words
    {
      const bad = [], f = fixture("i", SHAPED), D = await imp(path.join(dir, "competitors-discover.mjs"));
      const h = (k) => srvs[k].base.replace("http://", "");
      const rows = [
        rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one"),
        rowOf("Rival Three Drains", "rival-three.test", srvs.nameless.base + "/x"),
        rowOf("Rival Four Pipes", "rival-four.test", srvs.nf.base + "/x"),
        rowOf("Rival Five Boilers", "rival-five.test", srvs.forbidden.base + "/x"),
        rowOf("Rival Six Heating", "rival-six.test", srvs.hang.base + "/x"),
        rowOf("Rival Seven Rooter", "rival-seven.test", srvs.limit.base + "/a"),
        rowOf("Rival Eight Rooter", "rival-eight.test", srvs.limit.base + "/b"),
      ];
      await runR(f, "ok", answer(rows));
      await C.checkRivals({ pewp: f.pewp, rdir: path.join(f.pewp, "research"), domain: SHAPED.domain, business: SHAPED }, { timeoutMs: 1500, edgeFn: async () => ({ error: "no debug Edge in a test" }) });
      const md = fs.readFileSync(path.join(f.pewp, "research", "competitors-proposed.md"), "utf8");
      const cells = (l) => l.split("|").slice(1, -1).map((x) => x.trim());
      const trs = md.split("\n").filter((l) => /^\| (?:#|\d+) \|/.test(l)).map(cells);
      if (!trs.length || trs[0].join(",") !== "#,Name,Where,Kind,Closeness,Evidence,State") bad.push("header " + JSON.stringify(trs[0]));
      const inTable = trs.slice(1).map((c) => c[1] + ": " + c[6]);
      if (JSON.stringify(inTable) !== '["Rival One Plumbing: shown"]') bad.push("the table rows are " + JSON.stringify(inTable));
      const out = md.split("\n").find((l) => l.startsWith("Left out (nobody to track):")) || "";
      const leftWant = ["Rival Three Drains (name-missing: ", "Rival Four Pipes (not-found: 404 from ", "Rival Five Boilers (http-error: 403 from ", "Rival Six Heating (no-answer: no answer from http://" + h("hang"), "Rival Seven Rooter (rate-limited: 429 from http://" + h("limit"), "Rival Eight Rooter (not-checked: not asked: " + h("limit") + " answered 429"];
      for (const s of leftWant) if (!out.includes(s)) bad.push("the Left out line has no " + JSON.stringify(s));
      // the words the table itself uses for each state, asked of the writer directly
      const words = [["shown", "", "shown"], ["name-missing", "", "page does not name it"], ["not-found", "404 from http://a.test/x", "page not found"], ["http-error", "403 from http://a.test/x", "not checked: 403 from a.test"], ["no-answer", "no answer from http://a.test/x", "no answer from a.test"], ["rate-limited", "429 from http://a.test/x", "not checked: 429 from a.test"], ["not-checked", "", "not checked"]];
      const all = D.table({ business: "x.test", generatedAt: "2026-01-01T00:00:00Z", source: [], rows: words.map(([state, stateReason], i) => ({ name: "Co " + i, platform: "web", kind: "agency", closeness: 3, evidenceUrl: null, state, stateReason })), needsEvidence: [], dropped: [] });
      words.forEach(([state, , w], i) => { const l = all.split("\n").find((x) => x.includes("| Co " + i + " |")) || ""; if (cells(l)[6] !== w) bad.push(state + " reads " + JSON.stringify(cells(l)[6]) + "; want " + JSON.stringify(w)); });
      const bare = D.table({ business: "x.test", generatedAt: "2026-01-01T00:00:00Z", source: [], rows: [{ name: "No State Co", platform: "web", kind: "agency", closeness: 3, evidenceUrl: null }], needsEvidence: [], dropped: [] });
      const br = bare.split("\n").find((l) => l.includes("No State Co")) || "";
      if (cells(br)[6] !== "not checked") bad.push("a row with no state reads " + JSON.stringify(cells(br)[6]) + "; want not checked");
      check("i: competitors-proposed.md has a State column after Evidence; the table holds only the shown row, every other rival stands on the Left out line with its state and reason; the seven states read in their words and a row with no state reads not checked", !bad.length, bad.join(" | "));
    }
  } finally {
    for (const k of Object.keys(srvs)) { srvs[k].srv.closeAllConnections?.(); srvs[k].srv.close(); }
    rmTmp(tmp);
  }
  return results;
}

const RC = "rivals-check.mjs", RV = "rivals.mjs";
const MUTANTS = [
  { name: "rivals ignores the effort of its row", patches: [{ file: RV, from: "model, effort, systemPrompt", to: 'model, effort: "medium", systemPrompt' }], expect: [/^S4: the rivals ask/] },
  { name: "the check is skipped, every row is shown", patches: [{ file: RC, from: "      checked = judge(row, url,", to: "      checked = { state: \"shown\", reason: \"\" }; void judge(row, url," }], expect: [/^b:/] },
  { name: "a 404 page is shown", patches: [{ file: RC, from: "if (code === 404 || code === 410) return", to: "if (code === 404 || code === 410) return { state: \"shown\", reason: \"\" }; return" }], expect: [/^b:/] },
  { name: "a 429 host is asked again", patches: [{ file: RC, from: "if (limited.has(host)) {", to: "if (false) {" }], expect: [/^b:/] },
  { name: "the business itself is accepted as a rival", patches: [{ file: RV, from: "if (isSelf(", to: "if (false && isSelf(" }], expect: [/^c:/] },
  { name: "the isolated settings are dropped from the rivals ask", patches: [{ file: RV, from: "settingSources: \"\", ", to: "" }], expect: [/^f: the argv holds/] },
  { name: "the json schema is not passed to the rivals ask", patches: [{ file: RV, from: "jsonSchema: SCHEMA, ", to: "" }], expect: [/^f: the argv holds/] },
  { name: "the structured rivals answer is ignored", patches: [{ file: RV, from: "via ? JSON.stringify(r.structured) : r.answer", to: "r.answer" }], expect: [/^f: a structured answer/] },
  { name: "a cut-off rivals answer is accepted", patches: [{ file: RV, from: "if (r.kind === \"refusal\" || r.kind === \"cut-off\")", to: "if (r.kind === \"refusal\")" }], expect: [/^f: an answer cut off/] },
  { name: "placesOf reads the top-level serviceArea", patches: [{ file: "research-lib.mjs", from: "(business?.locations || []).flatMap((l) => l?.serviceArea || [])", to: "(business?.serviceArea || [])" }], expect: [/^g:/] },
  { name: "the rivals ask reads the top-level serviceArea", patches: [{ file: "rivals.mjs", from: "serviceArea: placesOf(business),", to: "serviceArea: business.serviceArea ?? []," }], expect: [/^g:/] },
  { name: "the writer also saves a top-level serviceArea", patches: [{ file: "intake.mjs", from: "b.locations = locs.map((l) => ({ name: String(l.name)", to: "b.serviceArea = locs.flatMap((l) => clean(l.serviceArea) || []); b.locations = locs.map((l) => ({ name: String(l.name)" }], expect: [/^g0:/] },
  { name: "the Maps pack has no cap per place", patches: [{ file: "rivals.mjs", from: "const cap = Math.ceil(MAPS_NAMES / Math.max(lists.length, 1)), take", to: "const cap = MAPS_NAMES, take" }], expect: [/^h:/] },
  { name: "the Maps pack counts a name in two places twice", patches: [{ file: "rivals.mjs", from: "if (seen.has(k)) return false;", to: "if (false) return false;" }], expect: [/^h:/] },
  { name: "the State cell is back to none", patches: [{ file: "competitors-discover.mjs", from: "${esc(stateCell(r))}", to: "**none**" }], expect: [/^i:/] },
  { name: "the proposed list is not written again after the states", patches: [{ file: "rivals-check.mjs", from: "W(r.files[1], table(out));", to: "" }], expect: [/^i:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-rivals.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "RIVALS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
