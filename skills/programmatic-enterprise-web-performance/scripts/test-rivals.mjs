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
    if (kind === "ok") { res.writeHead(200, { "content-type": "text/html" }); return res.end(req.url === "/domain" ? "<p>see rival-two.test for prices</p>" : "<h1>Rival One Plumbing</h1>"); }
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
  const fixture = (label) => {
    const pewp = path.join(tmp, label, ".pewp"), rec = path.join(tmp, label, "stub");
    W(path.join(pewp, "business.json"), BUSINESS); W(path.join(pewp, "approved", "business.json"), BUSINESS);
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
      if (ap && !(ap.dependsOn.includes("rivals-check") && ap.dependsOn.includes("competitors"))) bad.push("approve-competitors dependsOn is " + JSON.stringify(ap.dependsOn));
      const L = await imp(path.join(dir, "lib-pipeline.mjs"));
      const v = L.validateManifest(man, { skillDir: REALSKILL, repoRoot: REPO });
      if (v.problems.length) bad.push("manifest problems: " + v.problems.slice(0, 2).map((x) => x.detail).join(" / "));
      check("a: the manifest has rivals (mark, runner rivals, playbook) and rivals-check before approve-competitors, which waits for both rivals-check and competitors; the manifest is valid", !bad.length, bad.join(" | "));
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
      try { c = await C.checkRivals(ctx, { timeoutMs: 1500 }); } catch (e) { bad.push("checkRivals threw: " + String(e.message).slice(0, 100)); }
      const pp = path.join(f.pewp, "research", "competitors-proposed.json"), prop = fs.existsSync(pp) ? J(pp) : null;
      const st = {}; if (prop) for (const x of prop.rows) st[x.name] = x.state;
      const want = { "Rival One Plumbing": "shown", "Rival Two": "shown", "Rival Three Drains": "name-missing", "Rival Four Pipes": "not-found", "Rival Five Boilers": "http-error", "Rival Six Heating": "no-answer", "Rival Seven Rooter": "rate-limited", "Rival Eight Rooter": "not-checked" };
      for (const [n, s] of Object.entries(want)) if (st[n] !== s) bad.push(n + ": " + (st[n] ?? "missing") + " (want " + s + ")");
      if (prop) {
        const ne = prop.needsEvidence || [];
        if (ne.length !== 6 || ne.includes("Rival One Plumbing") || ne.includes("Rival Two")) bad.push("needsEvidence is " + JSON.stringify(ne));
        const nf = ne.find((x) => String(x).startsWith("Rival Four Pipes"));
        if (!nf || !/not-found/.test(nf) || !/404/.test(nf)) bad.push("needsEvidence holds no state word and reason for the not-found row: " + JSON.stringify(nf));
        const apDir = fs.mkdtempSync(path.join(path.dirname(f.pewp), "apv-")); fs.mkdirSync(path.join(apDir, "research")); fs.copyFileSync(pp, path.join(apDir, "research", "competitors-proposed.json"));
        const ap = spawnSync(process.execPath, [path.join(scriptsDir, "approve.mjs"), "x", "competitors", "--pewp", apDir, "--by", "Test Owner"], { encoding: "utf8", timeout: 30000 });
        if (ap.status === 0 || !/Rival Four Pipes:[^\n]*not-found/.test((ap.stdout || "") + (ap.stderr || ""))) bad.push("approve.mjs competitors prints no state word for the not-found row: " + String((ap.stdout || "") + (ap.stderr || "")).slice(0, 160));
        const why = prop.rows.find((x) => x.name === "Rival Four Pipes");
        if (!why || !/404/.test(why.stateReason || "")) bad.push("the not-found row names no status 404");
        const why5 = prop.rows.find((x) => x.name === "Rival Five Boilers");
        if (!why5 || !/403/.test(why5.stateReason || "")) bad.push("the http-error row names no status 403");
      } else bad.push("competitors-proposed.json is not written");
      if (srvs.limit.hits.length !== 1) bad.push("the 429 host was asked " + srvs.limit.hits.length + " times");
      if (srvs.nf.hits.length !== 1) bad.push("the 404 host was asked " + srvs.nf.hits.length + " times");
      check("b: the session writes the candidates; rivals-check labels each row (shown, name-missing, not-found, http-error, no-answer, rate-limited, not-checked), keeps every row, lists the unshown in needsEvidence, asks a 429 host once", !bad.length, bad.join(" | "));
    }
    // ---- c: a bad answer is BLOCKED and nothing is written
    {
      const bad = [];
      const good = rowOf("Rival One Plumbing", "rival-one.test", srvs.ok.base + "/one");
      const cases = [
        ["the business itself by domain", answer([good, rowOf("Harbor Lane", "www.harborlane.test", srvs.ok.base + "/self")])],
        ["the business itself by name", answer([rowOf("Harbor Lane Plumbing", "other.test", srvs.ok.base + "/self")])],
        ["0 rows", answer([])],
        ["no evidence url", answer([{ ...good, evidenceUrl: null }])],
        ["no json", "sorry, no list today"],
      ];
      for (const [label, res] of cases) {
        const f = fixture("c-" + label.replace(/\W+/g, "-"));
        const r = await runR(f, "ok", res);
        if (r.state !== "BLOCKED" || !/answer not usable/.test(r.line)) bad.push(label + ": " + r.state + " " + String(r.line).slice(0, 80));
        if (fs.existsSync(candPath(f))) bad.push(label + ": candidates were written");
      }
      check("c: an answer that names the business itself, has 0 rows, has a row without an evidence url or holds no JSON is BLOCKED (answer not usable) and nothing is written", !bad.length, bad.join(" | "));
    }
    // ---- d: a failing session
    {
      const bad = [], f = fixture("d");
      const r = await runR(f, "exit", "");
      if (r.state !== "BLOCKED" || !/claude ended with code 1: stub failure line/.test(r.line)) bad.push(r.state + " " + String(r.line).slice(0, 120));
      if (fs.existsSync(candPath(f))) bad.push("candidates were written");
      const g = fixture("d2");
      const r2 = await runR(g, "ok", "{}", { env: { ...env(g, "ok", "{}"), PEWP_CLAUDE_CMD: path.join(tmp, "nowhere.cjs") } });
      if (r2.state !== "BLOCKED" || !/claude command not found/.test(r2.line)) bad.push("missing command: " + r2.state);
      check("d: a stub that exits 1 is BLOCKED with its line, and a missing command is BLOCKED; no candidates", !bad.length, bad.join(" | "));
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
      const co = await go("f-cut", answer(ROWS), { STUB_SUBTYPE: "error_max_turns" });
      check("f: an answer cut off (subtype error_max_turns) ends BLOCKED with 'cut off' and no candidates are written", co.r.state === "BLOCKED" && /cut off/.test(String(co.r.line)) && !fs.existsSync(candPath(co.f)), co.r.state + " " + String(co.r.line).slice(0, 100));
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
  { name: "the check is skipped, every row is shown", patches: [{ file: RC, from: "checked = await checkOne(", to: "checked = { state: \"shown\", reason: \"\" }; void (" }], expect: [/^b:/] },
  { name: "a 404 page is shown", patches: [{ file: RC, from: "if (code === 404 || code === 410) return", to: "if (code === 404 || code === 410) return { state: \"shown\", reason: \"\" }; return" }], expect: [/^b:/] },
  { name: "a 429 host is asked again", patches: [{ file: RC, from: "if (limited.has(host)) {", to: "if (false) {" }], expect: [/^b:/] },
  { name: "the business itself is accepted as a rival", patches: [{ file: RV, from: "if (isSelf(", to: "if (false && isSelf(" }], expect: [/^c:/] },
  { name: "the isolated settings are dropped from the rivals ask", patches: [{ file: RV, from: "settingSources: \"\", ", to: "" }], expect: [/^f: the argv holds/] },
  { name: "the json schema is not passed to the rivals ask", patches: [{ file: RV, from: "jsonSchema: SCHEMA, ", to: "" }], expect: [/^f: the argv holds/] },
  { name: "the structured rivals answer is ignored", patches: [{ file: RV, from: "via ? JSON.stringify(r.structured) : r.answer", to: "r.answer" }], expect: [/^f: a structured answer/] },
  { name: "a cut-off rivals answer is accepted", patches: [{ file: RV, from: "if (r.kind === \"refusal\" || r.kind === \"cut-off\")", to: "if (r.kind === \"refusal\")" }], expect: [/^f: an answer cut off/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-rivals.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "RIVALS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
