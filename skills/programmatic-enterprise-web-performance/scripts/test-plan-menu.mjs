// Usage: node test-plan-menu.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of the page plan's menu and gaps (job PAGE-PLAN-B): plan-site.mjs writes plan/menu.json (header drop menu from the page tree),
// plan/gaps.json (services with no page, kept phrases with no page) and the matching summary.md lines. Fixtures only, invented
// business, temporary folder. No network, no browser, no model.
// Mutants (run by the kit): a child page listed at top level too, the service check always passing, the phrase count off by one.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);

async function scenarios(dir, mu = null) {
  const R = [];
  const check = checker(R);
  const tmp = mkTmp("planmenu");
  try {
    const mk = (name, services, kept, spoke = false) => {
      const pewp = path.join(tmp, name);
      fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
      const b = J(path.join(pewp, "business.json"));
      if (services) b.services = services;
      fs.writeFileSync(path.join(pewp, "business.json"), JSON.stringify(b, null, 1));
      if (kept) {
        fs.mkdirSync(path.join(pewp, "research"), { recursive: true });
        fs.writeFileSync(path.join(pewp, "research", "phrases-checked.json"), JSON.stringify({ step: "phrases-checked", status: "ok", kept: kept.map((phrase) => ({ phrase, source: "bing" })), notMeasured: [] }));
      }
      if (spoke) { // a spoke whose words hold the home-value page's words: that page becomes a hub with a drop item
        const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((x) => x.primaryQuery === "home value roseville ca");
        t.clusters.push({ ...base, id: "c-home-value-estimate", primaryQuery: "home value estimate roseville ca", queries: ["home value estimate roseville ca"], targetPage: "new", priority: 1 });
        fs.writeFileSync(path.join(pewp, "targets.json"), JSON.stringify(t, null, 1));
      }
      const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS], { encoding: "utf8", timeout: 120000 });
      const rd = (f) => (fs.existsSync(path.join(pewp, "plan", f)) ? fs.readFileSync(path.join(pewp, "plan", f), "utf8") : "");
      const js = (f) => { try { return JSON.parse(rd(f)); } catch { return null; } };
      return { pewp, r, sum: rd("summary.md"), menu: js("menu.json"), gaps: js("gaps.json"), sm: js("sitemap.json") };
    };
    const targets = J(path.join(FIX, "pewp", "targets.json"));
    const prio = new Map(targets.clusters.map((c) => [c.id, c.priority ?? 0]));

    // (a) the menu
    const a = mk("a", ["real estate agent", "home value"], ["real estate agent roseville ca"], true);
    check("A0: plan-site runs (exit 0, PASS plan line)", a.r.status === 0 && /^PASS plan /m.test(a.r.stdout), a.r.status + " " + a.r.stdout + a.r.stderr);
    const pgs = (a.sm && a.sm.pages) || [];
    const top = pgs.filter((p) => p.parent === "/").sort((x, y) => (prio.get(y.cluster) ?? 0) - (prio.get(x.cluster) ?? 0) || x.path.localeCompare(y.path));
    const items = (a.menu && a.menu.items) || [];
    check("A1: menu.json top level = the pages with parent '/', in priority order, home absent", top.length > 0 && JSON.stringify(items.map((i) => i.path)) === JSON.stringify(top.map((p) => p.path)), JSON.stringify(items.map((i) => i.path)) + " vs " + JSON.stringify(top.map((p) => p.path)));
    check("A2: each item's drop items are its child pages (path and the page's title as label)", items.length > 0 && items.every((i) => { const pg = pgs.find((p) => p.path === i.path); return pg && i.label === pg.title && JSON.stringify((i.children || []).map((c) => c.path)) === JSON.stringify(pg.children) && i.children.every((c) => c.label === pgs.find((p) => p.path === c.path).title); }), JSON.stringify(items).slice(0, 400));
    const seen = [...items.map((i) => i.path), ...items.flatMap((i) => (i.children || []).map((c) => c.path))];
    check("A3: no page twice in the menu, home not in it", seen.length > 0 && new Set(seen).size === seen.length && !seen.includes("/"), seen.join(","));
    check("A4: a hub with children has drop items", items.some((i) => (i.children || []).length > 0), JSON.stringify(items.map((i) => [i.path, (i.children || []).length])));

    // (b) services
    check("B1: every service covered: no 'service with no page' line, gaps services.missing is []", a.gaps && a.gaps.services && a.gaps.services.state === "from-services-list" && Array.isArray(a.gaps.services.missing) && a.gaps.services.missing.length === 0 && !/service with no page/.test(a.sum), JSON.stringify(a.gaps && a.gaps.services));
    const b = mk("b", ["real estate agent", "yacht charter"], ["real estate agent roseville ca"]);
    check("B2: a service no page holds gets its summary line and its gaps row; the run still passes", b.r.status === 0 && /^service with no page: yacht charter$/m.test(b.sum) && !/^service with no page: real estate agent$/m.test(b.sum) && b.gaps && JSON.stringify(b.gaps.services.missing) === JSON.stringify(["yacht charter"]), b.r.status + " " + JSON.stringify(b.gaps && b.gaps.services));
    const nb = mk("nb", null, null);
    check("B3: no services list: state from-clusters-only, own state, no service lines", nb.gaps && nb.gaps.services && nb.gaps.services.state === "from-clusters-only" && !/service with no page/.test(nb.sum), JSON.stringify(nb.gaps && nb.gaps.services));

    // (c) phrases
    const c = mk("c", null, ["real estate agent roseville ca", "yacht charter lake tahoe", "home value roseville ca"]);
    const M = c.sm ? c.sm.pages.length : -1;
    check("C1: a kept phrase no page holds is listed in summary.md and gaps.json", /^kept phrase with no page: yacht charter lake tahoe$/m.test(c.sum) && !/kept phrase with no page: real estate agent/.test(c.sum) && c.gaps && c.gaps.phrases.state === "checked" && JSON.stringify(c.gaps.phrases.missing) === JSON.stringify(["yacht charter lake tahoe"]), JSON.stringify(c.gaps && c.gaps.phrases));
    check("C2: the count line 'N pages for M kept phrases' equals sitemap.json and the kept list", M > 0 && c.sum.split("\n").includes(M + " pages for 3 kept phrases"), c.sum.split("\n").filter((l) => /kept phrases/.test(l)).join("|"));

    // (d) no phrases file
    check("D1: no phrases-check output: the 'not checked' line, gaps phrases not-checked, exit 0", nb.r.status === 0 && nb.sum.split("\n").includes("phrases: not checked (no phrases-check output)") && nb.gaps && nb.gaps.phrases.state === "not-checked", nb.r.status + " " + JSON.stringify(nb.gaps && nb.gaps.phrases));

    // (e) AI questions are not pages; a very long query still gets a short brief name (job PLAN-SLUG)
    const addCluster = (pewp, id, q) => { const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((x) => x.primaryQuery === "home value roseville ca"); t.clusters.push({ ...base, id, primaryQuery: q, queries: [q], targetPage: "new", priority: 1 }); fs.writeFileSync(path.join(pewp, "targets.json"), JSON.stringify(t, null, 1)); };
    const mk2 = (name, setup) => { const pewp = path.join(tmp, name); fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true }); setup(pewp); const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS], { encoding: "utf8", timeout: 120000 }); const sm = (() => { try { return JSON.parse(fs.readFileSync(path.join(pewp, "plan", "sitemap.json"), "utf8")); } catch { return null; } })(); const bf = fs.existsSync(path.join(pewp, "plan", "briefs")) ? fs.readdirSync(path.join(pewp, "plan", "briefs")) : []; const sum = fs.existsSync(path.join(pewp, "plan", "summary.md")) ? fs.readFileSync(path.join(pewp, "plan", "summary.md"), "utf8") : ""; return { r, sm, bf, sum }; };
    const aiQ = "Which neighbourhood should a first buyer pick, and why?";
    const e1 = mk2("e1", (pewp) => {
      addCluster(pewp, "c-ai-follow", aiQ.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
      fs.writeFileSync(path.join(pewp, "phrases.json"), JSON.stringify({ lines: [{ engine: "e", kind: "ai-follow-up", phrase: aiQ }, { engine: "e", kind: "query", phrase: "home value roseville ca" }] }));
    });
    check("E1: a cluster from an ai-follow-up line is no page and no brief; the summary says how many were left out", e1.r.status === 0 && e1.sm && e1.sm.pages.length === (nb.sm ? nb.sm.pages.length : -1) && !e1.bf.some((f) => /neighbourhood/.test(f)) && /^left out 1 AI question \(not pages\)$/m.test(e1.sum), e1.r.status + " pages " + (e1.sm && e1.sm.pages.length) + " vs " + (nb.sm && nb.sm.pages.length) + " " + e1.bf.join(",") + " " + e1.r.stderr.slice(0, 200));
    const longQ = Array.from({ length: 30 }, (_, i) => "garden" + "abcdefghijklmnopqrstuvwxyz"[i % 26] + "ing").join(" ") + " roseville ca";
    const e2 = mk2("e2", (pewp) => addCluster(pewp, "c-long", longQ));
    const longSlug = e2.sm && e2.sm.pages.find((p) => p.cluster === "c-long");
    check("E2: a 300-character query writes its brief (exit 0), the slug is at most 89 characters and ends with 8 hex", longQ.length > 200 && e2.r.status === 0 && longSlug && longSlug.slug.length <= 89 && /-[0-9a-f]{8}$/.test(longSlug.slug) && e2.bf.includes(longSlug.slug + ".md"), e2.r.status + " " + (longSlug && longSlug.slug.length) + " " + e2.r.stderr.slice(0, 200));
  } finally { rmTmp(tmp); }
  return R;
}

const MUTANTS = [
  { name: "a child page listed at top level too", patches: [{ file: "plan-site.mjs", from: 'pages.filter((x) => x.parent === "/").sort(byPrio)', to: "pages.filter((x) => x !== home).sort(byPrio)" }], expect: [/^A1:/, /^A3:/] },
  { name: "one service with no page passes the check", patches: [{ file: "plan-site.mjs", from: "(svcList || []).filter((s) => !svcHeld(s))", to: "(svcList || []).filter((s) => false)" }], expect: [/^B2:/] },
  { name: "phrase count off by one", patches: [{ file: "plan-site.mjs", from: "pages for ${kept.length} kept", to: "pages for ${kept.length + 1} kept" }], expect: [/^C2:/] },
];

process.exitCode = await main({ label: "PLAN MENU", scenarios, MUTANTS, scriptsDir, argv });
