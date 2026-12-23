// Usage: node test-plan-wired.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of plan-site.mjs with the data rules (job PLAN-FROM-DATA slice 2): the plan makes only the pages the run's data supports, lists every group that
// made none with its reason, stops and writes nothing when the data is too thin, and the four plan gates accept a listed group and fail an unlisted one.
// Invented business, towns and searches on a copy of the plan fixture. No network, no browser.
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

const AI = "which realtor should i trust with a move to elmford";
const G = (id, primaryQuery, o = {}) => ({ id, primaryQuery, location: /oakton/.test(primaryQuery) ? "Oakton, CA" : "Elmford, CA", ...o });
// the supported groups (a kept phrase, a suggestion row or a results page), and the ones with nothing or a reason to go
const GROUPS = [
  G("c-buy", "homes for sale elmford ca", { priority: 9 }), G("c-buy2", "houses for sale in elmford, ca", { questions: ["Are there open houses in Elmford this weekend?"] }),
  G("c-sell", "sell my house elmford ca"), G("c-join", "join a real estate brokerage elmford ca"), G("c-join2", "join a real estate brokerage oakton ca"),
  G("c-tour", "condo tours elmford ca"), G("c-cash", "cash offer elmford ca"), G("c-move", "relocation help elmford ca"), G("c-ai", AI),
];
const KEPT = ["homes for sale elmford ca", "houses for sale in elmford, ca", "sell my house elmford ca", "join a real estate brokerage elmford ca"];

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const tmp = mkTmp("planwired");
  const node = (script, args) => spawnSync(process.execPath, [path.join(dir, script), ...args], { encoding: "utf8", timeout: 120000 });
  try {
    const mk = (name, { groups = GROUPS, read = null, map = null, extra = [] } = {}) => {
      const run = path.join(tmp, name), pewp = path.join(run, ".pewp");
      fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
      fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
      const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((c) => c.targetPage === "new") || t.clusters[1];
      t.clusters = groups.map((g) => ({ ...base, queries: [g.primaryQuery], targetPage: "new", priority: 5, intent: "local", winningFormat: "city landing page", requiredEntities: [], questions: [],
        volume: { value: 0, source: "fixture (invented: the source saw no demand)", fetchedAt: "2026-10-20", cacheFile: null }, ...g }));
      W(path.join(pewp, "targets.json"), t);
      const b = J(path.join(pewp, "business.json"));
      b.locations = [{ name: "Main office", address: "1 Main St, Elmford, CA 95000", ["service" + "Area"]: ["Elmford", "Oakton"] }]; // the word itself is pinned by test-business-shape
      delete b.rankTracking;
      b.audience = "home buyers and sellers";
      b.competitors = [];
      W(path.join(pewp, "business.json"), b);
      W(path.join(pewp, "research", "phrases-checked.json"), { kept: KEPT.map((phrase) => ({ phrase })), notMeasured: [{ phrase: "relocation help elmford ca", why: "over the cap" }] });
      W(path.join(pewp, "research", "phrases-dropped.json"), { dropped: [{ phrase: "cash offer elmford ca" }] });
      W(path.join(pewp, "research", "autocomplete.json"), { rows: [{ suggestion: "join a real estate brokerage oakton ca" }] });
      W(path.join(pewp, "phrases.json"), { lines: [{ kind: "ai-question", phrase: AI }] });
      W(path.join(run, "snapshots", "2026-10-22", "pages", "join.txt"), "Join our team. We mentor new agents.");
      if (read) W(path.join(pewp, "business-read.json"), read);
      if (map) W(path.join(pewp, "research", "prompt-map.json"), map);
      const r = node("plan-site.mjs", [pewp, ...PLAN_FLAGS, ...extra]);
      const rd = (f) => (fs.existsSync(path.join(pewp, "plan", f)) ? fs.readFileSync(path.join(pewp, "plan", f), "utf8") : "");
      const sm = rd("sitemap.json") ? JSON.parse(rd("sitemap.json")) : null;
      return { pewp, r, out: (r.stdout || "") + (r.stderr || ""), sm, sum: rd("summary.md"), rd, pageOf: (id) => sm?.pages.find((p) => p.cluster === id), left: (id) => sm?.leftOut?.find((x) => x.id === id) };
    };
    const ids = (x) => (x.sm ? x.sm.pages.map((p) => p.cluster).filter(Boolean).sort().join(",") : "no plan");

    // ---- the plan without a business read ----
    const a = mk("a");
    check("W1: pages only for the supported groups, one per intent and town", a.r.status === 0 && ids(a) === "c-buy,c-join,c-join2,c-sell", a.r.status + " " + ids(a) + " " + a.out.slice(0, 600));
    check("W2: each group with no page is listed with its kind and reason", a.left("c-tour")?.kind === "no-data" && a.left("c-cash")?.kind === "dropped" && a.left("c-move")?.kind === "unmeasured" && a.left("c-ai")?.kind === "ai-question" && (a.sm?.leftOut || []).every((x) => x.reason), JSON.stringify(a.sm?.leftOut));
    const m = a.sm?.merged?.find((x) => x.id === "c-buy2"), host = a.pageOf("c-buy");
    check("W3: a merged group names the page it went into, its phrase is that page's secondary phrase", !!m && m.into === "c-buy" && m.intoPath === host?.path && (host?.secondaryPhrases || []).includes("houses for sale in elmford, ca"), JSON.stringify([m, host?.secondaryPhrases]));
    const brief = host ? a.rd(path.relative("plan", host.brief)) : "";
    check("W4: the page's brief carries the secondary phrase and the merged group's question", /^- Secondary phrases: houses for sale in elmford, ca$/m.test(brief) && brief.includes("Are there open houses in Elmford this weekend?"), brief.slice(0, 900));
    check("W5: the summary lists what was left out, merged and not measured, with reasons", /Left out/.test(a.sum) && a.sum.includes("condo tours elmford ca") && /Merged/.test(a.sum) && a.sum.includes("houses for sale in elmford, ca ->") && a.sum.includes("over the cap") && a.sum.includes("cash offer elmford ca"), a.sum);
    check("W6: a merged kept phrase is not reported as a kept phrase with no page", !/kept phrase with no page: houses for sale/.test(a.sum), a.sum);

    // ---- the stop ----
    const thin = mk("thin", { groups: [G("c-buy", "homes for sale elmford ca"), G("c-tour", "condo tours elmford ca")], extra: ["--as-step"] });
    check("W7: too few supported pages: BLOCKED (exit 3), the searches to gather one per line, nothing written", thin.r.status === 3 && /^BLOCKED: .*first audience.*\| unblocks: /m.test(thin.r.stdout) && /^search: homes for sale oakton ca$/m.test(thin.r.stdout) && !fs.existsSync(path.join(thin.pewp, "plan")), thin.r.status + " " + thin.out);
    const said = thin.r.stdout.trim().split("\n"), asked = said.filter((l) => l.startsWith("search: ")).length;
    const line = /^BLOCKED: .*first audience.* \| unblocks: gather the (\d+) searches listed above this line .*seo-run\/page-plan\.log/.exec(said.at(-1) || "");
    check("W16: the runner reads the last line of a step: the stop ends with its BLOCKED line, which says how many searches stand above it and which file keeps them", !!line && asked > 0 && Number(line[1]) === asked && said.filter((l) => l.startsWith("BLOCKED:")).length === 1, thin.out);
    const thin2 = mk("thin2", { groups: [G("c-tour", "condo tours elmford ca")] });
    check("W8: without --as-step the refusal exits 1 and still prints the searches", thin2.r.status === 1 && /^search: /m.test(thin2.out) && !fs.existsSync(path.join(thin2.pewp, "plan")), thin2.r.status + " " + thin2.out);

    // an older plan in the folder is not this run's plan: the stop writes nothing new, and nobody can sign the older one in its place
    const old = mk("old"), oldMap = old.rd("sitemap.json");
    W(path.join(old.pewp, "research", "phrases-checked.json"), { kept: [], notMeasured: [] });
    const again = node("plan-site.mjs", [old.pewp, ...PLAN_FLAGS, "--as-step"]);
    for (const what of ["business", "targets"]) node("approve.mjs", [path.dirname(old.pewp), what, "--by", "Test Person"]);
    const signOld = node("approve.mjs", [path.dirname(old.pewp), "plan", "--by", "Test Person"]);
    check("W13: a stop over an older plan leaves its pages as they were, says it is older, and that plan can no longer be signed", old.r.status === 0 && again.status === 3 && old.rd("sitemap.json") === oldMap && /earlier run/.test(again.stdout) && /^BLOCKED: /.test(again.stdout.trim().split("\n").at(-1)) && signOld.status === 1 && /digest\.json is missing/.test(signOld.stdout) && !fs.existsSync(path.join(old.pewp, "approved", "plan")), again.status + " " + again.stdout + " / " + signOld.status + " " + signOld.stdout);

    // ---- addresses ----
    const live = G("c-live", "condo tours elmford ca", { targetPage: "/best-sell-my-condo-elmford-ca/" });
    const ad = mk("address", { groups: [G("c-sell", "sell my house elmford ca", { priority: 2 }), G("c-best", "best sell my house elmford ca", { priority: 9, queries: ["best sell my house elmford ca", "sell my house elmford ca"] }), G("c-buy", "homes for sale elmford ca"), live] });
    check("W14: a new page's address follows its corrected title, with no number left by the group merged into it", ad.pageOf("c-best")?.path === "/sell-my-house-elmford-ca/" && ad.pageOf("c-best")?.title.startsWith("Sell My House in Elmford, CA") && ad.sm?.merged?.some((x) => x.id === "c-sell" && x.intoPath === "/sell-my-house-elmford-ca/"), JSON.stringify([ad.sm?.pages.map((p) => p.path), ad.sm?.merged, ad.sm?.leftOut, ad.out.slice(0, 300)]));
    check("W15: a live page keeps its address", ad.pageOf("c-live")?.path === "/best-sell-my-condo-elmford-ca/", JSON.stringify(ad.sm?.pages.map((p) => p.path)));

    // ---- the business read's audiences ----
    const READ = (second) => ({ read: { siteType: { value: "brokerage recruiting page", rows: [{ file: "../snapshots/2026-10-22/pages/join.txt", quote: "mentor new agents" }] },
      audiences: [{ value: "real estate agents", rows: [{ file: "../snapshots/2026-10-22/pages/join.txt", quote: "join our team" }] }], ...(second ? { second } : {}) } });
    const o = mk("office", { read: READ() });
    check("W9: a business read for agents only: the buying and selling pages make no page and say so", o.r.status === 0 && ids(o) === "c-join,c-join2" && /not for the audiences this business serves/.test(o.left("c-buy")?.reason) && o.left("c-sell")?.kind === "audience", o.r.status + " " + ids(o) + " " + JSON.stringify(o.sm?.leftOut));
    const u = mk("unsure", { read: READ({ state: "unsure", candidates: [{ value: "home buyers" }] }) });
    check("W10: an unsure second audience: nothing is left out for the audience, the pages are marked", ids(u) === "c-buy,c-join,c-join2,c-sell" && u.pageOf("c-buy")?.audienceUnsure === true && !u.pageOf("c-join")?.audienceUnsure && /audience unsure/.test(u.sum), ids(u) + " " + u.sum.slice(0, 900));
    const v = mk("vague", { read: { ...READ(), read: { ...READ().read, audiences: [READ().read.audiences[0], { value: "people relocating", rows: [{ file: "../snapshots/2026-10-22/pages/join.txt", quote: "join our team" }] }] } } });
    check("W11: an audience no intent matches is named in the output and in the summary", v.r.status === 0 && /people relocating/.test(v.r.stdout) && /none of the searches matches.*people relocating/.test(v.sum) && JSON.stringify(v.sm?.unmatchedAudiences) === '["people relocating"]', v.out.slice(0, 600) + " " + v.sum.slice(0, 600));

    // ---- a signed prompt-map row keeps its page ----
    const { promptId } = await import(pathToFileURL(path.join(dir, "lib-prompt-map.mjs")).href);
    const prompt = "Which Elmford condo can I tour this week if I work nights and need a lift?";
    const row = { id: promptId(prompt), prompt, scenario: "touring an Elmford condo on night shifts", comparison: "a weekday tour versus a weekend one", constraint: "nights only", location: "Elmford, CA",
      sources: [{ kind: "forum", ref: "research/forums.json:3", seenAt: "2026-10-01", quote: "a buyer's question on a public forum" }], fix: { kind: "improve-page", target: "/condo-tours-elmford-ca/", note: "add evening tour times" } };
    const k = mk("kept", { map: { step: "prompt-map", generatedAt: "2026-10-22", market: { country: "US", language: "en" }, rows: [row] } });
    check("W12: a page a signed prompt-map row names stays, with no other data", k.r.status === 0 && !!k.pageOf("c-tour"), k.r.status + " " + ids(k) + " " + k.out.slice(0, 600));

    // ---- the four plan gates: a group the plan lists as merged or left out WITH a reason passes; one missing without a reason still fails ----
    const g = async (name) => (await import(pathToFileURL(path.join(dir, name)).href)).run;
    const [gt1, gt3, gt11, parseBrief, digest] = [await g("gate-targets.mjs"), await g("gate-cannibalisation.mjs"), await g("gate-coverage.mjs"), (await import(pathToFileURL(path.join(dir, "lib-plan.mjs")).href)).parseBrief, (await import(pathToFileURL(path.join(dir, "lib-plan-digest.mjs")).href)).writePlanDigest];
    if (a.sm) {
      const targets = J(path.join(a.pewp, "targets.json")), business = J(path.join(a.pewp, "business.json"));
      const without = (key, id) => ({ ...a.sm, [key]: (a.sm[key] || []).filter((x) => x.id !== id) });
      const blank = (key, id) => ({ ...a.sm, [key]: (a.sm[key] || []).map((x) => (x.id === id ? { ...x, reason: " " } : x)) });
      const briefs = () => new Map(a.sm.pages.map((p) => [p.path, parseBrief(a.rd(path.relative("plan", p.brief)))]));
      const sitePages = (extra = [], retitle = {}) => new Map([...a.sm.pages.map((p) => ({ path: p.path, title: retitle[p.path] || p.title, h1: [retitle[p.path] || p.h1], status: 200 })), ...extra].map((p) => [p.path, { noindex: false, ...p }]));
      const ctx = (sm, o = {}) => ({ inputs: { lock: { exists: false }, approved: {} }, targets, business, sitemap: sm, briefs: briefs(), indexable: () => true, noindexNote: [], pageTypeOf: () => "local", priorityPages: 20, site: { pages: sitePages(), complete: true }, ...o });
      const text = (r) => r.status + " " + r.summary + " " + (r.details || []).join(" | ");
      const run = (fn, sm, o) => text(fn(ctx(sm, o)));
      const p2 = run(gt1, a.sm), miss = run(gt1, without("leftOut", "c-tour")), missM = run(gt1, without("merged", "c-buy2")), why = run(gt1, blank("leftOut", "c-tour"));
      check("G1: GT-001 passes when every group without a page is listed with its reason", /^PASS/.test(p2), p2);
      check("G2: GT-001 still fails a left-out group that is not listed, a merged one that is not listed and one listed with no reason", /^FAIL/.test(miss) && /cluster c-tour has 0 planned pages/.test(miss) && /cluster c-buy2 has 0 planned pages/.test(missM) && /cluster c-tour has 0 planned pages/.test(why), miss + " / " + missM + " / " + why);
      const hostPath = a.pageOf("c-buy")?.path, noQ = briefs(); noQ.set(hostPath, { ...noQ.get(hostPath), questions: [] });
      const q = run(gt1, a.sm, { briefs: noQ });
      check("G3: GT-001: the page a group merged into must carry that group's questions in its brief", /^FAIL/.test(q) && /P-005 .*open houses/.test(q), q);
      const houses = { site: { pages: sitePages([], { [hostPath]: "Houses for Sale in Elmford, CA" }), complete: true } }, tours = { site: { pages: sitePages([{ path: "/tours/", title: "Condo Tours in Elmford, CA", h1: ["Condo Tours in Elmford, CA"], status: 200 }]), complete: true } };
      const c1 = run(gt3, a.sm, houses), c2 = run(gt3, without("merged", "c-buy2"), houses), c3 = run(gt3, a.sm, tours), c4 = run(gt3, without("leftOut", "c-tour"), tours);
      check("G4: GT-003: a merged group's planned page is the page it merged into; unlisted, that page is a rival", /^PASS/.test(c1) && /^FAIL/.test(c2) && /c-buy2/.test(c2), c1 + " / " + c2);
      const extra = { site: { pages: sitePages([{ path: "/more-houses/", title: "Houses for Sale in Elmford, CA", h1: ["Houses for Sale in Elmford, CA"], status: 200 }]), complete: true } }, c5 = run(gt3, a.sm, extra);
      check("G4b: GT-003: a second page with a merged group's words competes with the page it merged into", /^FAIL/.test(c5) && /c-buy2/.test(c5) && c5.includes("is planned for " + hostPath), c5);
      check("G5: GT-003: a left-out group has no page to compete with; unlisted, a page with its words is still flagged", /^PASS/.test(c3) && /^FAIL/.test(c4) && /c-tour/.test(c4), c3 + " / " + c4);
      const v1 = run(gt11, a.sm), v2 = run(gt11, without("leftOut", "c-tour")), v3 = run(gt11, without("merged", "c-buy2"));
      check("G6: GT-011: left-out groups are listed, not unbuilt, and a merged group is built with its page", /^PASS/.test(v1) && !/unbuilt/.test(v1) && /4 group\(s\) left out/.test(v1), v1);
      check("G7: GT-011 still warns for a group missing without being listed", /unbuilt priority cluster .*c-tour/.test(v2) && /unbuilt priority cluster .*c-buy2/.test(v3), v2 + " / " + v3);

      // approve: the signed targets and the plan agree only when every group is paged or listed
      const approve = (what) => node("approve.mjs", [path.dirname(a.pewp), what, "--by", "Test Person"]);
      const ab = approve("business"), at = approve("targets"), ap = approve("plan");
      check("G8: approve plan passes with the listed groups", ap.status === 0, [ab.status, at.status, ap.status, ap.stdout, at.stdout].join(" ").slice(0, 900));
      const file = path.join(a.pewp, "plan", "sitemap.json");
      W(file, without("leftOut", "c-tour")); digest(path.join(a.pewp, "plan"));
      const ap2 = approve("plan");
      check("G9: approve plan still fails a group that is missing without a reason", ap2.status === 1 && /cluster c-tour must have exactly one page/.test(ap2.stdout), ap2.status + " " + ap2.stdout.slice(0, 900));
    } else check("G0: a plan to run the gates on", false, a.out);
  } finally { rmTmp(tmp); }
  return R;
}

const M = (name, file, from, to, expect) => ({ name, patches: [{ file, from, to }], expect: [expect] });
const MUTANTS = [
  M("the plan never stops", "plan-site.mjs", "if (chosen.blocked) {", "if (false) {", /^W7:/),
  M("the stop's contract line is not the last line", "plan-site.mjs", ', ...lines]).join("\\n")', ', ...lines]).reverse().join("\\n")', /^W16:/),
  M("the older plan can still be signed after a stop", "plan-site.mjs", "fs.rmSync(older, { force: true });", "", /^W13:/),
  M("a new address keeps the words its title dropped", "plan-site.mjs", "slugify(pageWords(c.primaryQuery))", "slugify(c.primaryQuery)", /^W14:/),
  M("a merged group still holds its address", "plan-site.mjs", "usedPaths.clear();", "", /^W14:/),
  M("a signed prompt row does not keep its page", "plan-site.mjs", "keep: pages.filter((x) => signed.has(x.path)).map((x) => x.cluster.id),", "keep: [],", /^W12:/),
  M("an unsure read is taken as settled", "plan-site.mjs", 'unsure: readDoc?.read?.second?.state === "unsure",', "unsure: false,", /^W10:/),
  M("a listed group needs no reason", "lib-plan-data.mjs", 'const said = (x) => !!x?.id && !!String(x.reason || "").trim();', "const said = (x) => !!x?.id;", /^G2:/),
  M("GT-001 passes any group with no page", "gate-targets.mjs", "if (!mine.length && listed.has(c.id)) continue;", "if (!mine.length) continue;", /^G2:/),
  M("GT-003 does not know where a merged group went", "gate-cannibalisation.mjs", " || listed.get(c.id)?.path;", ";", /^G4b:/),
  M("GT-011 does not know where a merged group went", "gate-coverage.mjs", " || sm.pages.find((p) => p.path === listed.get(c.id)?.path);", ";", /^G6:/),
  M("approve passes any group with no page", "approve.mjs", "!(n(c) === 0 && listed.has(c.id))", "!(n(c) === 0)", /^G9:/),
];

process.exitCode = await main({ label: "PLAN WIRED", scenarios, MUTANTS, scriptsDir, argv });
