// HAND-STEPS-AS-NEEDS: the Common Crawl release and the Search Console verification end WAITING with one named need (what, where, who), never a silent skip, a FAIL or a BLOCKED.
// Usage: node test-waiting-needs.mjs [--no-mutants]   Invented business only; a local fake Search Console; nothing leaves the machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as lib from "./lib-pipeline.mjs";
import { toRows } from "./lib-run-writer.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "waiting-needs-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 600) });
const w = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o, null, 1)); };
const lastLine = (s) => String(s || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).at(-1) || "";
const run = (script, args, env = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(here, script), ...args], { env: { ...process.env, ...env }, timeout: 60000 });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => resolve({ code, out, err }));
});
// what the runner does with a finished step (seo-run.mjs: stepOutcome, outcomeState, then the run board row)
const board = (id, r) => {
  const oc = lib.stepOutcome({ id }, { code: r.code, lastLine: [lastLine(r.err), lastLine(r.out)].filter(Boolean), output: r.out + "\n" + r.err, evidence: null });
  const state = lib.outcomeState(oc);
  const row = state === "WAITING" ? toRows({ id }, { state, line: oc.line, waiting: { who: ["the owner's answers"], brief: oc.message } }) : null;
  return { oc, state, row };
};
const hasNeed = (line, wantWhere) => /\| what: .+\| where: .+\| who: .+/.test(line) && line.includes(wantWhere);

try {
  // 1. Common Crawl: no release in the cache
  const cache = path.join(tmp, "empty-cache"); fs.mkdirSync(cache);
  const a = await run("authority.mjs", [path.join(tmp, "authority.json"), "--target", "brightsmile-dental.test", "--cache", cache]);
  const al = lastLine(a.err || a.out);
  check("authority: no release in the cache ends exit 3 with a NEEDS-INPUT last line (not BLOCKED)", a.code === 3 && /^NEEDS-INPUT authority:/.test(al), `exit ${a.code} last: ${al}`);
  check("authority: the line names what, where (the cache folder) and who", hasNeed(al, cache) && /who: .*operator/.test(al), al);
  const ba = board("authority", a);
  check("authority: the runner reads it as WAITING and the board row carries the need", ba.state === "WAITING" && ba.row && ba.row.state === "pending" && ba.row.need.includes("Common Crawl"), `${ba.state} ${JSON.stringify(ba.row)}`);

  // 2. Search Console: the token works, the domain is not yet verified in our account
  const srv = http.createServer((q, s) => { s.setHeader("content-type", "application/json"); s.end(JSON.stringify({ siteEntry: [{ siteUrl: "sc-domain:someone-else.test" }] })); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const host = "brightsmile-dental.test";
  w(path.join(tmp, "site-checks", host, ".pewp", "business.json"), { name: "Bright Smile Dental", domain: host, market: { country: "US", language: "en" }, vocabulary: ["dentist"], offer: "dentist" });
  const tok = path.join(tmp, "gsc-token.json"); w(tok, { access_token: "TEST-TOKEN", expiry_date: Date.now() + 3600000 });
  const g = await run("research-gsc.mjs", ["https://" + host + "/", "--cwd", tmp], { GSC_API_BASE: `http://127.0.0.1:${srv.address().port}`, GSC_TOKEN_FILE: tok });
  srv.close();
  const gl = lastLine(g.out || g.err);
  check("search-console: domain not in our account ends exit 3 with a NEEDS-INPUT last line (not BLOCKED)", g.code === 3 && /^NEEDS-INPUT search-console:/.test(gl), `exit ${g.code} last: ${gl}`);
  check("search-console: the line names what, where (our own Search Console account) and who (one person's click)", hasNeed(gl, "Omnikom Search Console account") && /who: .*person/.test(gl) && gl.includes(host), gl);
  const bg = board("search-console", g);
  check("search-console: the runner reads it as WAITING and the board row carries the need", bg.state === "WAITING" && bg.row && bg.row.need.includes(host), `${bg.state} ${JSON.stringify(bg.row)}`);
  const gj = path.join(tmp, "site-checks", host, ".pewp", "research", "gsc.json");
  check("search-console: gsc.json still records the step as blocked (readers keep their old answer)", fs.existsSync(gj) && JSON.parse(fs.readFileSync(gj, "utf8")).status === "blocked", gj);

  // 3. real faults are not needs: Search Console refuses the token (HTTP 403), the competitor list is not approved
  const srv403 = http.createServer((q, s) => { s.statusCode = 403; s.end("{}"); });
  await new Promise((r) => srv403.listen(0, "127.0.0.1", r));
  const host2 = "greenleaf-florist.test";
  w(path.join(tmp, "site-checks", host2, ".pewp", "business.json"), { name: "Greenleaf Florist", domain: host2, market: { country: "US", language: "en" }, vocabulary: ["florist"], offer: "florist" });
  const g2 = await run("research-gsc.mjs", ["https://" + host2 + "/", "--cwd", tmp], { GSC_API_BASE: `http://127.0.0.1:${srv403.address().port}`, GSC_TOKEN_FILE: tok });
  srv403.close();
  const g2l = lastLine(g2.out || g2.err);
  const bg2 = board("search-console", g2);
  check("search-console: a refused token (HTTP 403) stays BLOCKED, never WAITING", g2.code === 3 && /^BLOCKED:/.test(g2l) && bg2.state === "BLOCKED", `exit ${g2.code} ${bg2.state} last: ${g2l}`);
  const a2 = await run("authority.mjs", [path.join(tmp, "authority2.json"), "--target", "brightsmile-dental.test", "--cache", cache, "--require-approved"]);
  const a2l = lastLine(a2.err || a2.out);
  check("authority: an unapproved competitor list stays BLOCKED, never WAITING", a2.code === 3 && /^BLOCKED:/.test(a2l) && board("authority", a2).state === "BLOCKED", `exit ${a2.code} last: ${a2l}`);
} finally { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 0 }); } catch {} }

for (const r of results) console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : " :: " + r.detail));
const bad = results.filter((r) => !r.ok).length;
console.log(`${results.length - bad}/${results.length} passed`);
process.exitCode = bad ? 1 : 0;
