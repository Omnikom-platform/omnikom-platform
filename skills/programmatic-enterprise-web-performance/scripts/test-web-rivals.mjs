#!/usr/bin/env node
// test-web-rivals.mjs: rival names from the titles and addresses of web-search links, a second ask per name, one candidates list with the rivals step's (WEB-READ 5b). No real Claude call: stand-ins.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { W, J, mkTmp, rmTmp, checker } from "./lib-test-kit.mjs";
import { spawnSync } from "node:child_process";

if (process.argv.includes("--help")) { console.log("Usage: node test-web-rivals.mjs [--help]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.join(here, "..");
const results = [], keep = checker(results), t0 = Date.now();
const check = (name, ok, detail) => { console.log((ok ? "ok   " : "FAIL ") + Math.round((Date.now() - t0) / 1000) + "s " + name + (ok ? "" : " :: " + String(detail || "").slice(0, 500))); keep(name, ok, detail); };
const imp = async (f) => { try { return await import(pathToFileURL(path.join(here, f)).href); } catch (e) { return { importError: String(e).slice(0, 200) }; } };
const V = await imp("web-rivals.mjs"), D = await imp("competitors-discover.mjs"), R = await imp("rivals.mjs");
const tmp = mkTmp("webrivals");
const NOW = Date.parse("2026-12-23T10:00:00Z");
const BIZ = { name: "Alder Plumbing", domain: "alderplumbing.example", kind: "plumber" };
const L = (title, url) => ({ title, url });
const SEVEN = [
  L("10 best plumbers in Quillford", "https://www.angi.com/companylist/us/nc/quillford/plumbing.htm"),
  L("four seasons plumbing inc reviews 1", "https://angi.com/companylist/us/nc/quillford/four-seasons-plumbing-inc-reviews-1.htm"),
  L("business.google.com", "https://business.google.com/v/birch-pipe-llc/0157426/3926/_"),
  L("Goodman Plumbing", "https://www.houzz.co.uk/pro/goodmanforthejob/goodman-plumbing"),
  L("Alder Plumbing", "https://www.yelp.com/biz/alder-plumbing-quillford"),
  L("Cedar Drain Co", "https://www.bbb.org/us/nc/quillford/profile/plumber/cedar-drain-co-0001-12345"),
  L("Write a Review", "https://www.houzz.com/pro/fourseasonsplumb"),
];
const OWN = L("Elmwood Rooter | Quillford plumbers", "https://www.elmwoodrooter.example/");
const QUERY = "plumbing company Quillford NC";

function fixture(label, links, { biz = BIZ, requested = "Quillford, NC", capturedAt = "2026-12-23T09:00:00Z", used = 1 } = {}) {
  const pewp = path.join(tmp, label, ".pewp");
  if (biz) { W(path.join(pewp, "business.json"), biz); W(path.join(pewp, "approved", "business.json"), biz); }
  W(path.join(pewp, "captures", "web", "q.json"), { query: QUERY, engine: "web", capturedAt, location: { requested }, organic: links });
  W(path.join(pewp, "research", "web-read.json"), { rows: Array.from({ length: used }, () => ({ fromCache: false })) });
  return { pewp, rdir: path.join(pewp, "research"), business: biz, market: null, domain: biz?.domain || null };
}
// the stand-in for the claude command (lib-web-read.mjs reads its stream)
function stand(answer = () => []) {
  const asked = [];
  const run = async (p) => { const query = String(p).split("\n")[0].replace(/^Query: /, ""); asked.push(query); const links = answer(query);
    return { code: 0, stderr: "", stdout: [
      { type: "system", subtype: "init" },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Links" }] }, tool_use_result: { results: [{ content: links.length ? links : [L("Nothing here", "https://nothing.example/")] }] } },
      { type: "result", subtype: "success", is_error: false, result: "DONE" },
    ].map((x) => JSON.stringify(x)).join("\n") }; };
  return { run, asked };
}
const go = async (ctx, s) => { try { return await V.run(ctx, { now: NOW, run: s.run }); } catch (e) { return { error: String(e.stack || e).slice(0, 400), rows: [] }; } };
const cand = (ctx) => { const f = path.join(ctx.rdir, "competitors-candidates.json"); return fs.existsSync(f) ? J(f).rows : []; };

try {
  check("web-rivals.mjs exports run", !!V.run, V.importError);

  { const ctx = fixture("a", [...SEVEN, OWN]), s = stand(), r = await go(ctx, s), names = cand(ctx).map((x) => x.name.toLowerCase()).sort();
    check("names come from titles and addresses of 7 directory links and 1 own site; the list title, the client's own name and 'Write a Review' give none", names.join("|") === "birch pipe llc|cedar drain co|elmwood rooter|four seasons plumbing inc|goodman plumbing", JSON.stringify([names, r.error]));
    const el = cand(ctx).find((x) => /elmwood/i.test(x.name)), four = cand(ctx).find((x) => /four/i.test(x.name));
    check("a link on a domain that carries the name is its own site and is not asked again", el?.domain === "elmwoodrooter.example" && !s.asked.some((q) => /elmwood/i.test(q)), JSON.stringify([el, s.asked]));
    check("no own site found: domain null, still in the file, the directory link as evidence, marked web search and the date", four && four.domain === null && /no own site found/.test(four.note) && /web search, 2026-12-23/.test(four.note) && four.evidenceUrl === SEVEN[1].url && four.platform === "web", JSON.stringify(four));
    check("the second ask is the name and the town", s.asked.length === 4 && s.asked.some((q) => /^four seasons plumbing inc Quillford NC$/i.test(q)), JSON.stringify(s.asked));
    const rec = J(path.join(ctx.rdir, "web-rivals.json"));
    check("which directory names which rival is kept", rec?.directories?.some((d) => d.directory === "angi.com" && /four seasons/i.test(d.rival)) && rec.directories.some((d) => d.directory === "houzz.co.uk"), JSON.stringify(rec?.directories)); }

  { const ctx = fixture("svc", [L("Drain Pipe Unit Install", "https://www.homeadvisor.com/tloc/Quillford-NC/Drain-Pipe-Unit-Install"), L("www.thumbtack.com", "https://www.thumbtack.com/nc/quillford/plumbing/scenic-brook-pipe-co/service/42212898"), L("Find top-rated Pros in your area", "https://angi.com/companylist/us/nc/quillford/french%27s-pipe-works-reviews-462087.htm")]), s = stand(); await go(ctx, s);
    const names = cand(ctx).map((x) => x.name.toLowerCase()).sort().join("|");
    check("a directory's page of one service is no name; a thumbtack business page and a name with an apostrophe are", names === "french's pipe works|scenic brook pipe co", names);
    const sent = R.buildPrompt("p", BIZ, null, [], [], R.webNames?.(ctx.pewp) || []);
    check("the rivals step is given the names the directories hold", /"directoryNames"/.test(sent) && /scenic brook pipe co/i.test(sent) && !/directoryNames/.test(R.buildPrompt("p", BIZ, null, [], [])), sent.slice(0, 300)); }

  { const words = ["Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel", "Ivy", "Juniper", "Larch"];
    const ctx = fixture("b", words.map((w) => L(w + " Pipe LLC", "https://angi.com/companylist/us/nc/quillford/" + w.toLowerCase() + "-pipe-llc-reviews-1.htm"))), s = stand(), r = await go(ctx, s);
    check("at most 8 second asks: the ninth name is not asked and not said to have no site", s.asked.length === 8 && !s.asked.some((q) => /^(juniper|larch)/i.test(q)) && cand(ctx).length === 8 && r.leftOut?.length === 2, JSON.stringify([s.asked.length, r.leftOut, r.error])); }

  { const ctx = fixture("c", [SEVEN[1]], { used: 58 }), s = stand(), ctx2 = fixture("c2", words3(), { used: 58 }), s2 = stand(); await go(ctx, s); await go(ctx2, s2);
    check("inside the 60 of the run: 58 already asked leaves 2", s.asked.length === 1 && s2.asked.length === 2, JSON.stringify([s.asked, s2.asked])); }

  { const ctx = fixture("d", [SEVEN[1]]), s = stand(() => [L("Four Seasons Plumbing - Springfield, MO", "https://fourseasonsplumbing.example/springfield-mo"), L("Four Seasons Hotel Quillford NC", "https://fourseasons.example/quillford")]); await go(ctx, s);
    check("a namesake of another town is not taken, nor a domain that lacks the trade word", cand(ctx)[0]?.domain === null, JSON.stringify(cand(ctx)));
    const ctx2 = fixture("d2", [SEVEN[1]]), s2 = stand(() => [L("Four seasons plumbing - Angi", "https://angi.com/x-quillford"), L("Four Seasons Plumbing | Quillford, NC", "https://www.fourseasonsplumb.example/")]); await go(ctx2, s2);
    check("the town's own site is taken on the second ask, never the directory", cand(ctx2)[0]?.domain === "fourseasonsplumb.example", JSON.stringify(cand(ctx2))); }

  { const ctx = fixture("e", SEVEN, { biz: null }), s = stand(), r = await go(ctx, s);
    check("no approved business.json: no name is taken, and it says so", s.asked.length === 0 && r.rows.length === 0 && /business/.test(r.why || "") && !fs.existsSync(path.join(ctx.rdir, "competitors-candidates.json")), JSON.stringify([r.why, r.error]));
    const old = fixture("e2", SEVEN, { capturedAt: "2026-10-01T09:00:00Z" }), s2 = stand(), r2 = await go(old, s2);
    check("a web capture over 60 days gives no name", s2.asked.length === 0 && r2.rows.length === 0, JSON.stringify(r2)); }

  // ---- one list with the rivals step's
  const claudeRow = (name, domain) => ({ name, domain, handle: null, platform: "web", kind: "agency", evidenceUrl: "https://" + (domain || "x.example") + "/", closeness: 4, note: "from the map pack" });
  { const ctx = fixture("f", SEVEN);
    W(path.join(ctx.rdir, "competitors-candidates.json"), { by: "claude", model: "m", rows: [claudeRow("Goodman Plumbing LLC", "goodman.example"), claudeRow("Zed Drains", "zed.example")] });
    await go(ctx, stand()); await go(ctx, stand());
    const rows = cand(ctx), good = rows.filter((x) => /goodman/i.test(x.name));
    check("the rivals step's rows stay; a rival named by both stands once, also after a second run", rows.length === 5 && good.length === 1 && good[0].domain === "goodman.example" && good[0].note.split("also named by web search").length === 2 && J(path.join(ctx.rdir, "competitors-candidates.json")).by === "claude", JSON.stringify(rows.map((x) => x.name + " " + x.domain + " " + x.note)));
    const stub = path.join(tmp, "stub.cjs"), answer = JSON.stringify({ rows: [claudeRow("Birch Pipe", "birchpipe.example"), claudeRow("Zed Drains", "zed.example")] });
    fs.writeFileSync(stub, 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: process.env.STUB_RESULT })));\n');
    const st = await R.runClaudeStep({ mark: { playbook: "playbooks/rivals.md", modelKey: "rivals" }, skillDir: skill, pewp: ctx.pewp, env: { ...process.env, PEWP_CLAUDE_CMD: stub, STUB_RESULT: answer }, timeoutMs: 30000 });
    const after = cand(ctx), birch = after.filter((x) => /birch/i.test(x.name));
    check("the rivals step, run later, keeps the web search's rivals and lists one named by both once", st.state === "RUN" && birch.length === 1 && birch[0].domain === "birchpipe.example" && after.some((x) => /cedar drain/i.test(x.name)) && after.some((x) => /four seasons/i.test(x.name)) && after.length === 5, JSON.stringify([st.line, after.map((x) => x.name)])); }

  { const ctx = fixture("g", [SEVEN[1], OWN]); await go(ctx, stand());
    const r = D.run(ctx, {});
    check("competitors-discover: a rival with no site is listed apart with its name, never dropped, and the rows stay approvable", r.doc.noSite?.length === 1 && /four seasons/i.test(r.doc.noSite[0].name) && r.doc.rows.length === 1 && r.doc.rows[0].domain === "elmwoodrooter.example" && !r.doc.dropped.length && /no own site found[^]*four seasons/i.test(fs.readFileSync(r.files[1], "utf8")), JSON.stringify(r.doc)); }

  { const cwd = path.join(tmp, "bare"); fs.mkdirSync(cwd, { recursive: true });
    const p = spawnSync(process.execPath, [path.join(here, "web-rivals.mjs"), "https://bare.example", "--cwd", cwd], { encoding: "utf8", timeout: 60000 }), last = String(p.stdout).trim().split("\n").pop();
    check("on a bare folder the command is BLOCKED (exit 3) and says what unblocks it", p.status === 3 && /^BLOCKED: [^|]+ \| unblocks: /.test(last), p.status + " " + last + " " + p.stderr); }

  { const LP = await imp("lib-pipeline.mjs"), f = fixture("adopt", SEVEN), rv = J(path.join(skill, "pipeline.json")).steps.find((x) => x.id === "rivals"); await go(f, stand());
    const a = LP.adoptStep(rv, { vars: { pewp: f.pewp } });
    check("the names alone never count as the rivals step done; it runs after them", cand(f).length > 0 && !a.ok && rv.after.includes("web-rivals"), JSON.stringify([a.ok, a.rule, rv.after])); }

  { const man = J(path.join(skill, "pipeline.json")), ids = man.steps.map((s) => s.id), s = man.steps.find((x) => x.id === "web-rivals");
    check("one step web-rivals, after web-read, no person", s && s.script === "scripts/web-rivals.mjs" && s.dependsOn.includes("web-read") && s.needsPerson === false && ids.indexOf("web-rivals") === ids.indexOf("web-read") + 1, JSON.stringify(s)); }
} catch (e) { check("the test ran to its end", false, e.stack); }
finally { rmTmp(tmp); }
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? "FAIL " + bad + " of " + results.length : "OK " + results.length + " checks");
process.exit(bad ? 1 : 0);
function words3() { return ["Birch", "Cedar", "Fir"].map((w) => L(w + " Pipe LLC", "https://angi.com/companylist/us/nc/quillford/" + w.toLowerCase() + "-pipe-llc-reviews-1.htm")); }
