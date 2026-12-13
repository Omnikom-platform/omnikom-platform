// BROWSE-AREA3-STAFF: the staff answers from position.json to the seeds: no step waits on a person the beta does not keep, no step loses an answer a person gave.
// Invented business only; fake snapshot on disk; nothing leaves the machine. Usage: node test-staff-chain.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { intakeFromBusiness } from "./lib-phrase-sheet.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "staff-chain-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 700) });
const w = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
const rj = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const run = (script, args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(here, script), ...args], { env: { ...process.env }, timeout: 60000 });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => resolve({ code, out: out + err }));
});
const URL0 = "https://cedarpoint.test/";
const rows = (over = {}) => Object.entries({ audience: "Home buyers and sellers in Alderton", "brand.constraints": [], competitors: [], "existing.searchConsole": false, goals: ["leads"], kind: "real-estate-agent", launchState: "live", offer: "Home buying and selling in Alderton with staging advice", ...over }).map(([question, value]) => ({ item: question, value, question }));
// a client folder in Cara's shape (invented names): position.json from the Add client screen and a finished snapshot of the home page
function client(tag, { places = [{ city: "Alderton", state: "CA", kind: "serves" }], ansRows = rows() } = {}) {
  const cwd = path.join(tmp, tag), root = path.join(cwd, "site-checks", "cedarpoint.test"), pewp = path.join(root, ".pewp");
  w(path.join(pewp, "position.json"), { name: "Cedar Point Realty", position: { country: "US", language: "en", places }, answers: [...ansRows, { item: "profile", value: "unknown", question: "position.profile" }] });
  const snap = path.join(root, "snapshots", "2026-12-01");
  w(path.join(snap, "_site.json"), { finishedAt: "2026-12-01T10:00:00Z", pages: [{ url: URL0, slug: "home" }] });
  w(path.join(snap, "pages", "home", "head.html"), "<html><head><title>Cedar Point Realty | Staging and open houses</title></head>");
  w(path.join(snap, "pages", "home", "body.html"), "<body><h1>Open houses and condo tours</h1></body></html>");
  return { cwd, pewp, biz: () => rj(path.join(pewp, "business.json")) };
}
const intake = (c, extra = []) => run("intake.mjs", [URL0, "--cwd", c.cwd, ...extra]);
const classify = (c) => run("classify-business.mjs", [URL0, "--pewp", c.pewp]);
const seeds = (c) => run("research-seeds.mjs", [URL0, "--cwd", c.cwd]);
const sheetOk = (c) => run("phrase-sheet.mjs", ["ok", c.pewp]);
const waits = (o) => (o.match(/NEEDS-INPUT/g) || []).length;

try {
  // A: the chain on one fixture: the only stop is the sheet stop
  const a = client("a");
  const r1 = await intake(a), r2 = await classify(a), r3 = await seeds(a);
  check("A: intake exits 0 (no question) on the staff answers", r1.code === 0, r1.code + " " + r1.out.slice(-300));
  check("A: classify exits 0 with no NEEDS-INPUT", r2.code === 0 && waits(r2.out) === 0, r2.code + " " + r2.out.slice(-300));
  check("A: seeds builds the sheet and stops once, with the sheet stop (exit 3, NEEDS-INPUT: phrase sheet)", r3.code === 3 && waits(r3.out) === 1 && /NEEDS-INPUT: phrase sheet/.test(r3.out), r3.code + " " + r3.out.slice(-300));
  check("A: phrases.tsv exists", fs.existsSync(path.join(a.pewp, "phrases.tsv")));
  const ok = await sheetOk(a), r4 = await seeds(a);
  check("A: after sheet ok, seeds exits 0 and writes seeds.json", ok.code === 0 && r4.code === 0 && /OK seeds: [1-9]/.test(r4.out), ok.code + " " + r4.code + " " + r4.out.slice(-300));
  const r5 = await intake(a), r6 = await classify(a), r7 = await seeds(a);
  check("A: a second intake, classify and seeds run asks nothing and keeps the sheet ok", r5.code === 0 && r6.code === 0 && r7.code === 0 && waits(r5.out + r6.out + r7.out) === 0, [r5.code, r6.code, r7.code].join("/") + " " + r7.out.slice(-200));

  // B: a staff answer changed in position.json reaches business.json on the next intake (no --refresh)
  const b = client("b");
  await intake(b);
  const pj = rj(path.join(b.pewp, "position.json")); pj.answers = pj.answers.map((x) => (x.question === "offer" ? { ...x, value: "Condo sales in Alderton" } : x)); w(path.join(b.pewp, "position.json"), pj);
  const rb = await intake(b);
  check("B: staff changed the offer: the next intake takes it", rb.code === 0 && b.biz().offer === "Condo sales in Alderton", rb.code + " " + b.biz().offer);
  const rb2 = await intake(b);
  check("B: with the staff answers unchanged the next intake reuses business.json", /already there/.test(rb2.out), rb2.out.slice(0, 200));

  // C: two answer files: intake-answers.json and --answers each hold part of "market": neither part is lost
  const c = client("c");
  w(path.join(c.pewp, "intake-answers.json"), { market: { language: "es" } });
  w(path.join(tmp, "c-extra.json"), { market: { country: "MX" } });
  await intake(c, ["--answers", path.join(tmp, "c-extra.json")]);
  check("C: market.language from intake-answers.json and market.country from --answers both land", c.biz().market?.language === "es" && c.biz().market?.country === "MX", JSON.stringify(c.biz().market));

  // D: every place the staff gave reaches the sheet's places
  const d = client("d", { places: [{ city: "Alderton", state: "CA", kind: "serves" }, { city: "Brookmere", state: "CA", kind: "serves" }, { city: "Pinecrest", state: "CA", kind: "serves" }] });
  await intake(d);
  const places = intakeFromBusiness(d.biz()).places.map((p) => p.value);
  check("D: the sheet's places hold all three staff cities", ["Alderton", "Brookmere", "Pinecrest"].every((x) => places.includes(x)), JSON.stringify(places));
  check("D: a region label in a location name is not a place", !intakeFromBusiness({ locations: [{ name: "California, New York and Florida", serviceArea: ["Fresno"] }], rankTracking: { locations: [] } }).places.some((p) => /New York/.test(p.value)));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
const bad = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? "ok " : "NOT OK ") + r.name + (r.ok ? "" : " :: " + r.detail));
console.log(`${results.length - bad.length} of ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
