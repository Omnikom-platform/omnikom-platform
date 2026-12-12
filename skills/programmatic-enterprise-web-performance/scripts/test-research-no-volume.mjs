// Usage: node test-research-no-volume.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// PLAN-NO-VOLUME-FALLBACK (HEAD 2026-12-08): when no search has a volume, research.mjs still writes targets.json: the searches ranked by the other signals,
// each volume null with the reason "no volume" (never a made-up number, never an empty plan); targets-validate and our own checks accept null only with that
// reason (or the seed mark); the plan (plan-site.mjs) runs on it and needs no prompt map. FIXTURES ONLY: a local temp folder, a netguard that refuses every
// request that is not to 127.0.0.1, saved results-page captures of an invented business. Exit 0 = all pass. --json prints {passed, failed:[names]} last.
// Mutants (lib-test-kit): each breaks one new check in a copy of the scripts; the named assertions must go red. UNPROVEN in CI until it runs there.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));

async function scenarios(dir) {
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-novol-"));
const results = [];
const check = checker(results);
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof s === "string" ? s : JSON.stringify(s, null, 1)); };
const J = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
// PHRASES-FROM-PREP PB2C: a run with no service named takes its seeds from the phrase sheet and stops without "sheet ok": a fixture that wants such a run builds and oks its sheet here
const LS = await import(pathToFileURL(path.join(dir, "lib-phrase-sheet.mjs")).href);
// the sheet keeps its google lines: they become seeds with no volume, and the no-volume fallback must still hold (review REV-PHRASES: the lines were once cut to hide a break)
const okSheet = (pewp) => { const b = J(path.join(pewp, "business.json")), s = LS.buildSheet(LS.intakeFromBusiness(b), LS.loadTemplates(), []); LS.writeSheet(pewp, s); LS.markOk(pewp); };
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
const guardFile = path.join(tmp, "netguard.mjs");
w(guardFile, 'const real = globalThis.fetch;\nglobalThis.fetch = (input, init) => {\n  const url = typeof input === "string" ? input : input?.url ?? String(input);\n  let host = ""; try { host = new URL(url).hostname; } catch {}\n  if (!/^(127\\.0\\.0\\.1|localhost|\\[::1\\])$/.test(host)) return Promise.reject(new Error("NETWORK GUARD: refused non-local request " + url));\n  return real(input, init);\n};\n');
const BASE_ENV = { ...process.env, NODE_OPTIONS: "--import " + pathToFileURL(guardFile).href, PEWP_TEST_GAP_MS: "0", GSC_TOKEN_FILE: path.join(tmp, "no-token.json"), GOOGLE_SERVICE_ACCOUNT_JSON: "" };
delete BASE_ENV.BING_WEBMASTER_KEY;
const node = (script, a, env = {}) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(dir, script), ...a], { env: { ...BASE_ENV, ...env } });
  let stdout = "", stderr = ""; p.stdout.on("data", (c) => (stdout += c)); p.stderr.on("data", (c) => (stderr += c));
  const t = setTimeout(() => p.kill(), 120000);
  p.on("close", (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
});

const HOST = "novolume.test", market = { country: "US", language: "en" };
const pewp = path.join(tmp, "site-checks", HOST, ".pewp");
w(path.join(pewp, "business.json"), { name: "Lakeside Kayak Rentals", domain: HOST, kind: "local-business", industry: null, offer: "Kayak and paddleboard rentals on Lake Tahoe", audience: "Visitors and locals", goals: ["bookings"], brand: { constraints: [] }, existing: { site: null, socials: [] }, launchState: "planned", market, vocabulary: [], competitors: [], locations: [{ name: "Tahoe City, CA", address: "1 Lake Rd, Tahoe City, CA 96145", serviceArea: ["Tahoe City, CA"] }] });
const org = (host, n = 6) => Array.from({ length: n }, (_, i) => ({ position: i + 1, url: "https://" + host + "/p" + i, title: host + " result " + i }));
const QUERIES = [["kayak rental tahoe city ca", "a.test", ["local_pack"]], ["paddleboard rental tahoe city ca", "b.test", []], ["guided kayak tour tahoe city ca", "c.test", []], ["how to launch a kayak from a dock", "d.test", ["people_also_ask"]]];
QUERIES.forEach(([q, host, features], i) => w(path.join(pewp, "captures", "serp", "c" + i + ".google.json"), { engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", device: "mobile", language: "en", query: q, location: { requested: "Tahoe City, CA", footer: "Tahoe City, California" }, features, organic: org(host) }));

// ---- the run: no seeds, no Bing, no Keyword Planner file, no Search Console: nothing has a volume ----
okSheet(pewp);
const r = await node("research.mjs", ["https://" + HOST + "/", "--cwd", tmp, "--yes"]);
const tg = J(path.join(pewp, "targets.json")), cl = tg?.clusters || [];
const V = await imp("targets-validate.mjs"), rsm = await imp("research.mjs");
check("run: no search has a volume, research.mjs still finishes (exit 0) and writes targets.json", r.status === 0 && !!tg, "exit " + r.status + " " + r.stdout.slice(-400) + r.stderr.slice(-200));
check("targets: every search is in the plan, none dropped to an empty plan", cl.length >= 3, "clusters " + cl.length + " " + JSON.stringify(cl.map((c) => c.primaryQuery)));
check("targets: each volume is null with the reason no volume and a source that says NOT MEASURED (no number made up)", cl.length > 0 && cl.every((c) => c.volume?.value === null && c.volume?.reason === "no volume" && /^NOT MEASURED/.test(c.volume?.source || "")), JSON.stringify(cl.map((c) => c.volume)).slice(0, 400));
check("targets: ranked by the other signals, highest priority first, with a priority on every row", cl.length > 1 && cl.every((c) => typeof c.priority === "number") && cl.every((c, i) => i === 0 || cl[i - 1].priority >= c.priority), JSON.stringify(cl.map((c) => [c.primaryQuery, c.priority])));
check("targets: it passes targets-validate and our own checks", !!tg && V.validate(tg).ok && rsm.checkTargets(tg).length === 0, JSON.stringify([tg && V.validate(tg).errors?.slice(0, 3), tg && rsm.checkTargets(tg).slice(0, 3)]));
check("targets: the report and the summary say the plan is ranked with no volume", /no volume/i.test(fs.existsSync(path.join(pewp, "research", "report.md")) ? fs.readFileSync(path.join(pewp, "research", "report.md"), "utf8") : "") && J(path.join(pewp, "research", "summary.json"))?.noVolumeFallback === true, "");

// ---- the checks: null is accepted only with the reason (or the seed mark) ----
const mk = (patch) => { const c = JSON.parse(JSON.stringify(tg)); Object.assign(c.clusters[0], patch(c.clusters[0]), { seed: undefined }); return c; }; // the checks under test are the ones for a search that is no seed (a seed may be null: D10); the sheet's google lines make seeds, so the mark is cleared
if (tg) {
  const bare = mk((c) => ({ volume: { ...c.volume, reason: undefined } })), other = mk((c) => ({ volume: { ...c.volume, reason: "unknown" } })), real = mk((c) => ({ volume: { ...c.volume, value: 90, source: "Bing", reason: undefined } }));
  check("checks: null with no reason is refused by our checks and by targets-validate", !V.validate(bare).ok && rsm.checkTargets(bare).some((e) => /no number/.test(e)), JSON.stringify([V.validate(bare).errors?.slice(0, 2), rsm.checkTargets(bare)]));
  check("checks: null with any other reason is refused by our checks and by targets-validate", !V.validate(other).ok && rsm.checkTargets(other).some((e) => /no number/.test(e)), JSON.stringify([V.validate(other).errors?.slice(0, 2), rsm.checkTargets(other)]));
  check("checks: a measured number still passes", V.validate(real).ok && rsm.checkTargets(real).length === 0, JSON.stringify(V.validate(real).errors?.slice(0, 2)));
} else check("checks: null needs the reason", false, "no targets.json");

// ---- a measured 0 is a volume, not a gap: when some searches are 0 and the rest null, the fallback does not fire and no measured-0 row enters targets.json (research.mjs:381, D10) ----
const HOST0 = "zerovol.test", pewp0 = path.join(tmp, "site-checks", HOST0, ".pewp");
w(path.join(pewp0, "business.json"), { ...J(path.join(pewp, "business.json")), domain: HOST0 });
QUERIES.forEach(([q, host, features], i) => w(path.join(pewp0, "captures", "serp", "c" + i + ".google.json"), { engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", device: "mobile", language: "en", query: q, location: { requested: "Tahoe City, CA", footer: "Tahoe City, California" }, features, organic: org(host) }));
const csv0 = path.join(tmp, "zero.tsv");
w(csv0, ["Keyword\tAvg. monthly searches", "kayak rental tahoe city ca\t0", "paddleboard rental tahoe city ca\t0"].join("\n"));
okSheet(pewp0);
const r0 = await node("research.mjs", ["https://" + HOST0 + "/", "--cwd", tmp, "--kwp-file", csv0, "--yes"]);
const tg0 = J(path.join(pewp0, "targets.json")), um0 = J(path.join(pewp0, "research", "unmeasured.json"))?.searches || [];
check("zero: the fixture reaches the measured-0 path (some searches measured 0, the others null, none above 0)", um0.some((c) => c.volume?.value === 0) && um0.every((c) => !(c.volume?.value > 0)), JSON.stringify(um0.map((c) => [c.primaryQuery, c.volume?.value])).slice(0, 400));
check("zero: a measured 0 never enters targets.json (no file, or no row with volume 0)", !(tg0?.clusters || []).some((c) => c.volume?.value === 0), "exit " + r0.status + " " + JSON.stringify((tg0?.clusters || []).map((c) => [c.primaryQuery, c.volume?.value])).slice(0, 400));
check("zero: with a measured 0 among them the run is not the no-volume fallback (summary has no noVolumeFallback)", J(path.join(pewp0, "research", "summary.json"))?.noVolumeFallback !== true, "exit " + r0.status);

// ---- the plan: runs on it, and needs no prompt map ----
const pj = J(path.join(dir, "..", "pipeline.json")), pp = (pj?.steps || pj?.stations || []).find?.((s) => s.id === "page-plan") || JSON.stringify(pj).match(/"id":\s*"page-plan"[\s\S]*?"kind"/)?.[0];
check("plan: the page-plan step lists no prompt map among its inputs or dependencies", !!pp && !/prompt-map|research-prompts/.test(typeof pp === "string" ? pp : JSON.stringify(pp)) && !fs.existsSync(path.join(pewp, "research", "prompt-map.json")), String(pp).slice(0, 200));
w(path.join(pewp, "approved", "business.json"), J(path.join(pewp, "business.json")));
const pl = await node("plan-site.mjs", [pewp, "--today", new Date().toISOString().slice(0, 10)]);
const sm = J(path.join(pewp, "plan", "sitemap.json"));
check("plan: plan-site.mjs writes a plan from that targets.json with no prompt map (exit 0, pages for the searches)", pl.status === 0 && (sm?.pages || []).filter((p) => p.cluster).length >= 3, "exit " + pl.status + " " + pl.stdout.slice(-400) + pl.stderr.slice(-200));

fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
return results;
}

const R = "research.mjs", TV = "targets-validate.mjs";
const MUTANTS = [
  { name: "the fallback is off: no search has a volume, the seeds keep a null with no reason", patches: [{ file: R, from: "const noVolumeFallback = built.length > 0 && built.every((c) => c.volume?.value == null);", to: "const noVolumeFallback = false;" }], expect: [/^targets: each volume is null with the reason/, /^targets: the report and the summary/] },
  { name: "our check accepts any null volume (reason not checked)", patches: [{ file: R, from: "c.seed !== true && c.volume?.reason !== NO_VOLUME)", to: "c.seed !== true && false)" }], expect: [/^checks: null with no reason/, /^checks: null with any other reason/] },
  { name: "our check accepts null with any reason text", patches: [{ file: R, from: "c.seed !== true && c.volume?.reason !== NO_VOLUME)", to: "c.seed !== true && !c.volume?.reason)" }], expect: [/^checks: null with any other reason/] },
  { name: "the validator refuses null even with the reason no volume", patches: [{ file: TV, from: 'k.seed === true || (k.volume?.reason === "no volume" && k.volume?.value === null)', to: "k.seed === true" }], expect: [/^run: no search has a volume/, /^targets: it passes targets-validate/] },
  { name: "the validator accepts any null volume", patches: [{ file: TV, from: 'k.seed === true || (k.volume?.reason === "no volume" && k.volume?.value === null)', to: "k.seed === true || k.volume?.value === null" }], expect: [/^checks: null with no reason/, /^checks: null with any other reason/] },
  { name: "the fallback leaves the volume without the reason", patches: [{ file: R, from: "{ ...c, volume: { ...c.volume, reason: NO_VOLUME } }", to: "{ ...c, volume: { ...c.volume } }" }], expect: [/^run: no search has a volume/, /^targets: each volume is null with the reason/] },
  { name: "the fallback also fires for a measured 0 (loose condition)", patches: [{ file: R, from: "built.length > 0 && built.every((c) => c.volume?.value == null);", to: "built.length > 0;" }], expect: [/^zero: a measured 0 never enters targets\.json/, /^zero: with a measured 0 among them/] },
  { name: "a measured 0 rides the fallback (every value == null becomes every !value)", patches: [{ file: R, from: "built.every((c) => c.volume?.value == null);", to: "built.every((c) => !c.volume?.value);" }], expect: [/^zero: a measured 0 never enters targets\.json/, /^zero: with a measured 0 among them/] },
  { name: "the summary does not say the fallback was used", patches: [{ file: R, from: "...(noVolumeFallback ? { noVolumeFallback: true } : {}),", to: "" }], expect: [/^targets: the report and the summary/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-research-no-volume.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "RESEARCH NO VOLUME", scenarios, MUTANTS, scriptsDir, argv: A }));
}
