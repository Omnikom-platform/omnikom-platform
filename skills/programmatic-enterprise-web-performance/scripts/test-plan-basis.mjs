// Usage: node test-plan-basis.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of the plan's basis (job PROFILE-FROM-DATA part 1, owner 2026-12-13 17:26: "the decision on making the website will never come
// from before the data"): plan-site.mjs reads {pewp}/business-read.json (the business read: site type and audiences, each resting on a
// data row = file + field and/or quote). A type or audience with no row that checks out is BLOCKED (exit 3 with --as-step), never FAILED,
// and nothing is written. Where the form and the data disagree the plan follows the data and states each question line.
// Invented business on the plan fixture (form: buyers and sellers; data: an office leader who recruits agents). No network, no browser.
// Mutants (run by the kit): the row's quote never checked, the form's audience kept in the page words, the missing-file block dropped.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, W, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);

const DATA_AUD = "real estate agents looking for a brokerage and a mentor";
const DATA_AUD2 = "home sellers in Placer County";
const DATA_TYPE = "office leader who recruits and mentors agents";
const JOIN = "Join our team. Our office leader mentors new agents and helps experienced agents grow their business with us.";
const READ = (o = {}) => ({
  version: 1, step: "business-read",
  form: { kind: { value: "real-estate-agent", by: "intake", state: "draft" }, offer: { value: "residential real estate sales and purchases", by: "intake", state: "draft" }, audience: { value: "home sellers and buyers in Placer County", by: "intake", state: "draft" }, goal: { value: "leads", by: "intake", state: "draft" } },
  read: {
    siteType: { value: DATA_TYPE, rows: [{ file: "../snapshots/2026-10-22/pages/join-our-team.txt", quote: "mentors new agents" }, { file: "research/ai-oneshot-1.txt", quote: "office leader" }] },
    audiences: [
      { value: DATA_AUD, rows: [{ file: "../snapshots/2026-10-22/pages/join-our-team.txt", quote: "join our team" }] },
      { value: DATA_AUD2, rows: [{ file: "captures/directories/record.json", field: "sales.sold", quote: "" }] },
    ],
  },
  questions: [{ field: "audience", form: "home sellers and buyers in Placer County", data: DATA_AUD, rows: [{ file: "../snapshots/2026-10-22/pages/join-our-team.txt", quote: "join our team" }], text: "the form said home sellers and buyers in Placer County; the data says " + DATA_AUD }],
  ...o,
});

async function scenarios(dir, mu = null) {
  const R = [];
  const check = checker(R);
  const tmp = mkTmp("planbasis");
  try {
    const mk = (name, read, extra = []) => {
      const run = path.join(tmp, name), pewp = path.join(run, ".pewp");
      fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
      // the plan stops unless the first audience (agents) has two supported pages (job PLAN-FROM-DATA), so the fixture carries two joining searches
      const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((c) => c.targetPage === "new");
      for (const town of ["Roseville", "Rocklin"]) { const q = "join a real estate brokerage " + town.toLowerCase() + " ca"; t.clusters.push({ ...base, id: "c-join-" + town.toLowerCase(), primaryQuery: q, queries: [q], location: town + ", CA", requiredEntities: [], questions: [] }); }
      W(path.join(pewp, "targets.json"), t);
      W(path.join(run, "snapshots", "2026-10-22", "pages", "join-our-team.txt"), JOIN);
      W(path.join(pewp, "research", "ai-oneshot-1.txt"), "Sample Valley Realty is led by an office leader who recruits and trains agents.");
      W(path.join(pewp, "captures", "directories", "record.json"), { sales: { sold: 41, listed: 3 } });
      if (read) W(path.join(pewp, "business-read.json"), read);
      const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, ...extra], { encoding: "utf8", timeout: 120000 });
      const rd = (f) => (fs.existsSync(path.join(pewp, "plan", f)) ? fs.readFileSync(path.join(pewp, "plan", f), "utf8") : "");
      const js = (f) => { try { return JSON.parse(rd(f)); } catch { return null; } };
      return { r, out: (r.stdout || "") + (r.stderr || ""), sum: rd("summary.md"), sm: js("sitemap.json"), wrote: fs.existsSync(path.join(pewp, "plan", "sitemap.json")) };
    };

    // (a) her first run's shape: the form says buyers and sellers, the data says an office leader who recruits agents
    const a = mk("a", READ());
    check("P1: a business read whose rows check out: the plan is made (exit 0, PASS plan)", a.r.status === 0 && /^PASS plan /m.test(a.r.stdout), a.r.status + " " + a.out);
    const home = (a.sm && a.sm.pages || []).find((p) => p.path === "/");
    check("P2: the plan follows the data: the home page's words name the data's audience, not the form's", !!home && home.metaDescription.includes(DATA_AUD) && !home.metaDescription.includes("sellers and buyers"), home ? home.metaDescription : "no home page");
    const basis = a.sm && a.sm.basis;
    check("P3: sitemap.json carries the basis: the data's site type and audiences, each with its rows", !!basis && basis.state === "from business read" && basis.siteType && basis.siteType.value === DATA_TYPE && basis.siteType.rows.length === 2 && Array.isArray(basis.audiences) && basis.audiences.map((x) => x.value).join("|") === DATA_AUD + "|" + DATA_AUD2 && basis.audiences.every((x) => x.rows.length > 0), String(JSON.stringify(basis)).slice(0, 500));
    check("P4: one question line in summary.md: the form said X; the data says Y", a.sum.split("\n").filter((l) => /^Question: the form said /.test(l)).length === 1 && a.sum.includes("Question: the form said home sellers and buyers in Placer County; the data says " + DATA_AUD), a.sum.split("\n").filter((l) => /form said|Question/.test(l)).join(" | "));

    // (b) the site type rests on no row: BLOCKED, never FAILED, nothing written
    const nb = READ(); nb.read.siteType.rows = [];
    const b = mk("b", nb, ["--as-step"]);
    check("P5: a site type with no data row: BLOCKED (exit 3 with --as-step), nothing written", b.r.status === 3 && /^BLOCKED: .*site type/m.test(b.r.stdout) && !b.wrote && !/FAIL/.test(b.r.stdout), b.r.status + " " + b.out);

    // (c) a row whose words are not in its file is no row
    const nc = READ(); nc.read.audiences[0].rows = [{ file: "../snapshots/2026-10-22/pages/join-our-team.txt", quote: "luxury waterfront buyers" }];
    const c = mk("c", nc, ["--as-step"]);
    check("P6: an audience row whose quote is not in its file does not count: BLOCKED, names the audience", c.r.status === 3 && /^BLOCKED: .*audience/m.test(c.r.stdout) && !c.wrote, c.r.status + " " + c.out);

    // (d) a row that names a file the run does not hold
    const nd = READ(); nd.read.audiences[0].rows = [{ file: "captures/directories/missing.json", field: "who" }];
    const d = mk("d", nd, ["--as-step"]);
    check("P7: an audience row naming a file the run does not hold: BLOCKED", d.r.status === 3 && /^BLOCKED: /m.test(d.r.stdout) && !d.wrote, d.r.status + " " + d.out);

    // (e) the step's flag: no business read at all is BLOCKED
    const e = mk("e", null, ["--require-business-read", "--as-step"]);
    check("P8: --require-business-read with no business-read.json: BLOCKED (exit 3), nothing written", e.r.status === 3 && /^BLOCKED: .*business-read\.json/m.test(e.r.stdout) && !e.wrote, e.r.status + " " + e.out);

    // (g) unsure who comes second: the plan is for the first audience, the candidates stay a question
    const ng = READ(); ng.read.second = { state: "unsure", candidates: [{ value: DATA_AUD2, rows: ng.read.audiences[1].rows }, { value: "home buyers", rows: [] }] };
    ng.questions.push({ field: "second audience", form: "buyers", data: "unsure who comes second: " + DATA_AUD2 + " or home buyers" });
    const g = mk("g", ng), gh = ((g.sm && g.sm.pages) || []).map((x) => x.metaDescription).join(" ");
    check("P10: an unsure second audience: the plan is made for the first audience only and the question names both candidates", g.r.status === 0 && g.sm.basis.audiences.length === 1 && g.sm.basis.second.candidates.length === 2 && !gh.includes(DATA_AUD2) && g.sum.includes("unsure who comes second: " + DATA_AUD2 + " or home buyers"), g.r.status + " " + g.out);

    // (h) the site was saved again after the read
    const site = path.join(tmp, "h", "snapshots", "2026-11-01"); W(path.join(site, "_site.json"), { url: "https://x.test/", finishedAt: "2026-11-01T10:00:00.000Z", pages: [{ url: "https://x.test/", slug: "home", status: 200 }] });
    const h = mk("h", READ({ snapshot: "../snapshots/2026-10-22" }), ["--as-step"]), h2 = mk("h", READ({ snapshot: "../snapshots/2026-11-01" }), ["--as-step"]);
    check("P11: a read made from an older snapshot is BLOCKED, one made from the newest is used", h.r.status === 3 && /^BLOCKED: .*older snapshot/m.test(h.r.stdout) && !h.wrote && h2.r.status === 0, h.out + " | " + h2.out);

    // (f) no file and no flag: today's plan, marked as made without a business read
    const f = mk("f", null);
    check("P9: no business read and no flag: the plan is made and says it has no business read", f.r.status === 0 && f.sm && f.sm.basis && f.sm.basis.state === "no business read", f.r.status + " " + JSON.stringify(f.sm && f.sm.basis));
  } finally { rmTmp(tmp); }
  return R;
}

const MUTANTS = [
  { name: "the row's quote is never checked", patches: [{ file: "plan-site.mjs", from: "if (row.quote && !hay.toLowerCase().includes(String(row.quote).toLowerCase())) return false;", to: "" }], expect: [/^P6:/] },
  { name: "the form's audience kept in the page words", patches: [{ file: "plan-site.mjs", from: "if (basis.audiences.length) business.audience = ", to: "if (false) business.audience = " }], expect: [/^P2:/] },
  { name: "an unsure second audience is planned for", patches: [{ file: "plan-site.mjs", from: 'readDoc.read?.second?.state === "unsure" ? 1 : 2', to: "2" }], expect: [/^P10:/] },
  { name: "an older snapshot's read is used", patches: [{ file: "plan-site.mjs", from: "path.resolve(pewp, readDoc.snapshot) !== path.resolve(now.dir)", to: "false" }], expect: [/^P11:/] },
  { name: "the missing-file block dropped", patches: [{ file: "plan-site.mjs", from: 'args.includes("--require-business-read") && !readDoc', to: "false && !readDoc" }], expect: [/^P8:/] },
];

process.exitCode = await main({ label: "PLAN BASIS", scenarios, MUTANTS, scriptsDir, argv });
