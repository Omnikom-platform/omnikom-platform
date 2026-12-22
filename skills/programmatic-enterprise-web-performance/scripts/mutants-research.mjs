// Usage: node mutants-research.mjs [--only <name substring>[|<another>]] [--part i/n] [--jobs 3]
// --part i/n (after --only): row x (from 0) of the selection goes to part (x mod n)+1; CI runs the rows in n parts.
// Watched-fail for test-research.mjs (CLAUDE.md Rule 2): for every mutant, copy the scripts to a temp folder, break ONE thing the test
// claims to guard (the patch asserts its target text exists exactly once, so "the patch never applied" cannot pass as green), run the
// test against the copy, and require that the NAMED check goes red. Baseline (unmutated copy) must be all green first.
// Exit 0 = baseline green and every mutant killed by its named check; 1 otherwise.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { testTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
let part = null;
if (args.includes("--part")) {
  const pm = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(args[args.indexOf("--part") + 1] || "");
  if (!pm || Number(pm[1]) > Number(pm[2])) { console.log("STOP: --part needs i/n, whole numbers, 1 <= i <= n"); process.exit(1); }
  part = { i: Number(pm[1]), n: Number(pm[2]) };
}
const jobs = args.includes("--jobs") ? Number(args[args.indexOf("--jobs") + 1]) : 3;
// What the copy needs is COMPUTED, never listed by hand: a hand list missed measure-sources.mjs once authority.mjs imported it, the
// baseline copy crashed on the missing import and 0 of 76 mutants ran. Seeds = test-research.mjs, every script it names (it starts them
// by file name), and the script families it runs; then every relative import of those, transitively (static `import ... from "./x"`,
// `export ... from "./x"`, bare `import "./x"` and literal `import("./x")`). An import that leaves this folder or names a file that does
// not exist stops the run with the importing file and the missing name, before any mutant runs.
const SEED_FAMILIES = /^(research|intake)[\w-]*\.mjs$/;
function neededFiles(dir, seeds) {
  const need = new Set(), queue = [...seeds], missing = [];
  while (queue.length) {
    const f = queue.shift();
    if (need.has(f)) continue;
    need.add(f);
    const src = fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); // comments hold usage examples, not imports
    const specs = [...src.matchAll(/(?:^|[\s;])(?:import|export)\s[^"'`;]*?\bfrom\s*["']([^"']+)["']|(?:^|[\s;])import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gm)].map((m) => m[1] || m[2] || m[3]);
    for (const s of specs) {
      if (!/^\.\.?\//.test(s)) continue; // node: built-ins and packages
      if (/^\.\.\/schemas\/[\w.-]+\.json$/.test(s) && fs.existsSync(path.resolve(dir, s))) continue; // lib-position.mjs imports ../schemas/engine-parts.json: data beside scripts/, carried by mk() below
      const target = path.relative(dir, path.resolve(dir, s));
      if (target.includes(path.sep) || target.startsWith("..") || !fs.existsSync(path.join(dir, target))) { missing.push(`${f} imports "${s}"`); continue; }
      queue.push(target);
    }
  }
  if (missing.length) throw new Error(`the copy for the mutants cannot be built: ${missing.join("; ")} (not a file in ${dir})`);
  return [...need].sort();
}
const seedFiles = () => {
  const names = new Set(["test-research.mjs", "test-research-market.mjs", "test-research-demand.mjs"]);
  for (const t of ["test-research.mjs", "test-research-market.mjs", "test-research-demand.mjs"]) for (const m of fs.readFileSync(path.join(here, t), "utf8").matchAll(/\b([a-z][\w-]*\.mjs)\b/g)) if (fs.existsSync(path.join(here, m[1]))) names.add(m[1]);
  for (const f of fs.readdirSync(here)) if (SEED_FAMILIES.test(f)) names.add(f);
  names.delete("mutants-research.mjs"); // this harness (test-research names it in a comment) is not part of what the test runs
  return [...names];
};
let NEEDED;
try { NEEDED = neededFiles(here, seedFiles()); } catch (e) { console.log(`BASELINE NOT GREEN: ${e.message}`); process.exit(1); }

// [name, file, from, to, the check that must go red (substring), test file (default test-research.mjs; test-research-market.mjs for the AMRIT-LIST decisions)]
const M = [
  ["lib: overlap threshold 0.8 -> 0.5", "research-lib.mjs", "queryOverlap(a, b) >= 0.8", "queryOverlap(a, b) >= 0.5", "lib: 80% token overlap"],
  ["kwp: ranges no longer flagged estimate", "research-kwp.mjs", "const isRange = r.range && r.range.lo !== r.range.hi;", "const isRange = false;", "kwp: UTF-16 export parsed"],
  ["kwp: no-volume row filled with 0", "research-kwp.mjs", "{ ...notMeasured(`Keyword Planner gave no volume for this row (\"${r.rawVolume}\")`), cacheFile: copy }", "f(0)", "kwp: a row without a volume stays null"],
  ["bing: call budget not enforced", "research-bing.mjs", "if (calls >= maxCalls) return null;", "if (false) return null;", "bing: the call budget is a hard stop"],
  ["gsc: a missing token no longer blocks", "lib-google-auth.mjs", "if (!t) throw new GoogleAuthBlocked(\"no-token\", `no token file at ${file} and no service account set`);", "if (!t) return { token: \"x\", source: \"token-file\", expiresAt: null };", "gsc: no token file => BLOCKED"], // the token code lives in lib-google-auth.mjs since G12
  ["research: a no-site business is asked Search Console", "research.mjs", 'if (noSite(ctx)) skip("Search Console", NO_SITE);', 'if (false) skip("Search Console", NO_SITE);', "research: a business with no site skips the Search Console step"],
  ["gsc: positions not rounded to whole places", "research-gsc.mjs", "position: f(Math.max(1, Math.round(x.position))", "position: f(Math.round(x.position * 10) / 10", "contract: every Search Console row is a valid ranking row"],
  ["wiki: a 404 is treated as a failure", "research-wiki.mjs", "if (r.status === 404) {", "if (false) {", "wiki: average monthly views"],
  ["forums: keeps going after a 429", "research-forums.mjs", "stoppedBy = `HTTP ${r.status} on \"${q}\"`; break; }", "stoppedBy = `HTTP ${r.status} on \"${q}\"`; continue; }", "forums: the FIRST 429 stops the run"],
  ["serp: 'localized' claimed from the parameter alone", "research-serp-import.mjs", "const localized = !nationalReading && !!(reqCity && !isNationalPlace(reqCity) && loc.footer && loc.footer.toLowerCase().includes(reqCity) && !ipBased);", "const localized = !nationalReading && !!reqCity;", "serp: localized only when the footer shows the city"],
  ["serp: a capture without a device is accepted", "research-serp-import.mjs", "if (![\"mobile\", \"desktop\"].includes(cap.device)) why.push(", "if (false) why.push(", "serp: a capture with no device"],
  ["serp: a robot check is recorded as results", "research-serp-import.mjs", "if (cap.robotCheck || cap.blocked) { cap.status = \"BLOCKED\"; }", "if (false) { cap.status = \"BLOCKED\"; }", "serp: a robot-check capture is recorded BLOCKED"],
  ["cluster: the overlap threshold is one too low (3 shared results merge)", "lib-growth.mjs", "if (n >= overlap) {", "if (n >= overlap - 1) {", "cluster: another place with its own results"],
  ["cluster: any overlap merges", "lib-growth.mjs", "if (n >= overlap) {", "if (n >= 0) {", "cluster: unrelated searches stay apart"],
  ["cluster: a query without a capture no longer joins by head term", "lib-growth.mjs", "const home = headIndex.get(headOf(r.query));", "const home = null;", "cluster: a query with no capture joins"],
  ["cluster: the head-term join ignores the place (a Manteca query joins Tracy)", "research-cluster.mjs", "|${[...new Set([...placesIn(q, { locale }), placeInQuery(q, places)?.label?.toLowerCase()].filter(Boolean))].sort().join(\",\")}`", "`", "cluster: a query with no capture does not join the cluster of another place"],
  ["targets: an existing page is matched without the plan's CTA", "research.mjs", "clicks: (p) => clicksByPath.get(p.path) || 0, cta: true }", "clicks: (p) => clicksByPath.get(p.path) || 0, cta: false }", "targets.json: an existing plain page is the target of a TRANSACTIONAL cluster"],
  ["competitors: a 429 does not stop the site", "research-competitors.mjs", "if (ref || (challenge && kind === \"html\")) halted.set(host, res.status);", "if (false) halted.set(host, res.status);", "competitors: the first 429 stops that site"],
  ["competitors: robots.txt not obeyed", "research-competitors.mjs", "if (!pathAllowed(rb0.groups, CRAWL_UA, base.pathname || \"/\"))", "if (false)", "competitors: robots.txt is obeyed"],
  ["competitors: the cache is never used", "research-competitors.mjs", "if (c.refusal ? age < 1 : age < 7) {", "if (false) {", "competitors: a re-run is served from the cache"],
  ["competitors: the old 1 s pace per site", "research-competitors.mjs", "export const SITE_GAP_MS = 4000;", "export const SITE_GAP_MS = 1000;", "competitors: a site is read at most one request every 4 s"],
  ["competitors: a fetch is paced by a literal 1 s, not the constant", "research-competitors.mjs", "  await pace(url, SITE_GAP_MS);", "  await pace(url, 1000);", "competitors: a site is read at most one request every 4 s"],
  ["competitors: audited sites taken from SERP captures by default", "research.mjs", "competitorsFromSerp: a.has(\"from-serp\")", "competitorsFromSerp: true", "guard: nothing in this whole test left the machine"],
  ["ai: citedShare taken from the last run only", "research-ai.mjs", "citedShare: f(cites / g.runs.length, {", "citedShare: f(g.runs.at(-1).ourDomainCited ? 1 : 0, {", "ai: owner-captured ChatGPT answers (3 runs) give a share of runs citing us"],
  ["research-ai still takes --gemini", "research-ai.mjs", "if (gemini) throw new Usage(GEMINI_REFUSED);", "if (false) throw new Usage(GEMINI_REFUSED);", "ai: --gemini is refused"],
  ["research still takes --gemini", "research.mjs", 'if (a.has("gemini")) throw new Usage(ai.GEMINI_REFUSED);', 'if (false) throw new Usage(ai.GEMINI_REFUSED);', "research: --gemini is refused (exit 2) with research-ai's words and the five commands"],
  ["the plan still counts Gemini grounded runs", "research.mjs", "maxPages: o.winnerPages ?? 20 })?.length ?? 0) * 2 : 0 };", 'maxPages: o.winnerPages ?? 20 })?.length ?? 0) * 2 : 0, "Gemini grounded runs": 30 };', "research: the plan has no Gemini grounded runs line"],
  ["ai: measure's citedDomains captures read as zero citations", "research-ai.mjs", "([\"citedDomains\", \"sources\", \"citedSources\"].map((k) => c[k]).find(Array.isArray) || [])", "(c.sources || [])", "ai: an owner capture in measure's citedDomains form"],
  ["gsc: an expired token (expiry form) is sent as is", "lib-google-auth.mjs", "const exp = t.expiry_date ?? t.expiry;", "const exp = t.expiry_date;", "gsc: an expired token (measure's `expiry` form) is refreshed"],
  ["ai: an owner capture without a date is accepted", "research-ai.mjs", "if (!c.capturedAt || Number.isNaN(Date.parse(c.capturedAt))) why.push(\"no capture date\");", "", "ai: a capture without a date is rejected"],
  ["existing: nothing is ever stale", "research-existing.mjs", "stale: ageDays(updated) > maxAgeDays", "stale: false", "existing: keyword map imported with its date; stale flagged"],
  ["existing: a keyword with no tier becomes volume 0","research-existing.mjs","{ ...notMeasured(ntext || \"the imported keyword map carries no search volume\"), cacheFile: file }","{ value: 0, source: \"imported\", fetchedAt: new Date().toISOString(), cacheFile: file }","existing: a keyword with no tier stays null"],
  ["research: volumes invented for unmeasured searches", "research.mjs", "let clusters = built.filter((c) => !noDemand(c)), unmeasured = built.filter(noDemand);", "let clusters = built.map((c) => (noDemand(c) ? { ...c, volume: { ...c.volume, value: 100, source: \"guess\" } } : c)), unmeasured = [];", "targets.json: a NON-SEED search no source has a number for is LISTED"],
  ["research: two clusters may share one page", "research.mjs", "if (taken.has(key)) {", "if (false) {", "targets.json: one cluster = one page"],
  ["research: BLOCKED steps hide what unblocks them", "research.mjs", "| ${s.unblock || s.error || \"\"} |`);", "| |`);", "research: BLOCKED steps are listed with what unblocks them"],
  ["research: near-duplicate primary queries pass the gate", "research.mjs", "&& sameService(prim[i], prim[j], cls[i].location) : sameQuery(prim[i], prim[j])) &&", "&& false : false) &&", "gate: near-identical primary queries"],
  ["research: a bare number passes the gate", "research.mjs", "const isFact = (f) => f && typeof f === \"object\" && \"value\" in f && f.source && f.fetchedAt && \"cacheFile\" in f;", "const isFact = (f) => true;", "gate: a bare number (no source) is an error"],
  ["intake: goals no longer required", "intake.mjs", "for (const r of rows) if (!CHECKS[r.check](view(r.id), r)) missing.push(r.id);", "for (const r of rows) if (r.id !== \"goals\" && !CHECKS[r.check](view(r.id), r)) missing.push(r.id);", "intake: what only the owner knows is asked"],
  ["intake: invalid answers accepted", "intake.mjs", "if (badGoals.length) invalid.push(", "if (false) invalid.push(", "intake: an answer outside the allowed set is rejected"],
  ["intake: preview hosts reported live", "intake.mjs", "const preview = PREVIEW_HOST.test(loc.host) || get(\"_noindex\") === true;", "const preview = false;", "intake: a preview host / noindex site is launchState preview"],
  ["existing: tiers ignored (everything NOT MEASURED)","research-existing.mjs","export function tierVolume(cell, file, st, line) {","export function tierVolume(cell, file, st, line) { return null;","existing: a Bing-autocomplete tier becomes a sourced ESTIMATE"],
  ["existing: a cell naming several tiers counts at its strongest","research-existing.mjs","(TIER_RANK[t] < TIER_RANK[lo] ? t : lo)","(TIER_RANK[t] > TIER_RANK[lo] ? t : lo)","existing: a keyword with no tier stays null"],
  ["existing: the sources: front matter is not followed","research-existing.mjs","function followSources(file, text, found) {","function followSources(file, text, found) { return;","existing: follows the sources: front matter"],
  ["universe: a measured 0 still wins over the tier","research-cluster.mjs","order.find((s) => row.volumes[s]?.value != null && row.volumes[s].value !== 0) || ","","volume: a measured 0 yields to the autocomplete tier"],
  ["volume: a measured 0 ranks as measured demand","research-cluster.mjs","(v.value > 0 ? [2, v.value] : [0.5, 0])","[2, v.value]","volume: ranking is measured >0, then a tier estimate"],
  ["universe: a tier estimate beats a measured volume","research-cluster.mjs","const order = [\"kwp\", \"bing\", \"gsc\", \"autocomplete\", \"existing\"];","const order = [\"existing\", \"autocomplete\", \"kwp\", \"bing\", \"gsc\"];","targets.json: a measured volume (Keyword Planner 320) always beats the tier"],
  ["research: tier clusters not named in report.md","research.mjs","if (tier.length) L.push(\"\", `**Clusters resting on a tier estimate","if (false) L.push(\"\", `**Clusters resting on a tier estimate","targets.json: report.md and summary.json name the clusters that rest on a tier estimate"],
  ["intake: entities left in URLs","intake.mjs",".map((m) => decode(m[1])).filter((u) => /^https?:/i.test(u));",".map((m) => m[1]).filter((u) => /^https?:/i.test(u));","intake: HTML entities in links are decoded"],
  ["serp: duplicate captures counted twice","research-serp-import.mjs","if (seen.has(k)) continue; seen.add(k); unique.push(c);","unique.push(c);","serp: the same capture saved in two folders counts once"],
  ["serp: legacy captures need --device","research-serp-import.mjs","defaultDevice: defaultDevice || (legacy ? \"desktop\" : null)","defaultDevice: defaultDevice","serp: legacy text captures need no --device"],
  ["cluster: domain-only captures treat every domain as a portal","research-cluster.mjs","portals.includes(o.domain) ? `${o.domain}|","true ? `${o.domain}|","cluster: legacy captures that hold only domains still cluster"],
  ["gate: no-site city not classed (a bare service and its city twin flagged)","research.mjs","namesCity(prim[i], cls[i].location) === namesCity(prim[j], cls[i].location) && ","","gate: a bare service and its 'in <city> <st>' twin"],
  ["gate: two cities with the same words flagged as cannibalisation","research.mjs","(cls[i].location ?? null) === (cls[j].location ?? null) &&","true &&","gate: two cities with different locations are never compared"],
  ["lib: unknown cities not inferred","research-lib.mjs","  if (!names.length) return null;","  return null;","lib: a city the lists do not know is inferred"],
  ["research: a page about another city is the target page","research.mjs","(placeInQuery(q, places)?.label || null) === (placeInQuery(text, places)?.label || null)","true","research: a page about another city is not the target page"],
  ["lib: slug may end on a hyphen","research-lib.mjs",".slice(0, 60).replace(/-+$/g, \"\")",".slice(0, 60)","lib: a slug cut at 60 characters"],
  ["existing: {city} question templates written unexpanded","research-existing.mjs","const texts = expandTemplate(r.cells[qi], cities);","const texts = [r.cells[qi]];","existing: a {city} template row expands per service-area city"],
  ["universe: templates not dropped","research-cluster.mjs","if (hasPlaceholder(q)) { dropped.push({ text: q, source: patch.source }); return; }","","cluster: the universe drops any query that still holds a placeholder"],
  ["gate: braces allowed in targets","research.mjs","if (/[{}]/.test(String(v ?? \"\"))) errs.push(","if (false) errs.push(","gate: an unfilled {placeholder}"],
  ["seeds: templates not expanded","research-seeds.mjs","const raw = String(query ?? \"\"), texts = expandTemplate(raw, places.map((p) => p.city));","const raw = String(query ?? \"\"), texts = [raw];","seeds: a {city} query expands per service-area city"],
  ["existing: a URL target falls back to the current folder","research-existing.mjs","inputs] : [inputs];","inputs] : DEFAULT_DIRS.map((d) => path.join(process.cwd(), d));","existing: a URL target never reads the current folder"],
  ["existing: files that do not name the business are imported","research-existing.mjs","const namesUs = (f) => owned.some((d) => under(f, d)) || ids.some((i) => textOf(f).includes(i));","const namesUs = (f) => true;","existing: a file that does not name this business is refused"],
  ["existing: --alias ignored","research-existing.mjs","const ids = [biz.domain, biz.name, ...aliases]","const ids = [biz.domain, biz.name]","existing: an alias the owner names"],
  ["existing: a repo's own folders must also name the business","research-existing.mjs","const owned = [ctx.loc.kind === \"repo\" ? ctx.loc.root : null, inputs].filter(Boolean);","const owned = [inputs];","existing: a repo target reads its own icm/knowledge"],
  ["winners: the page budget is not enforced","research-winners.mjs","if (fetched >= maxPages) { budgetStopped = true; continue; }","if (false) { budgetStopped = true; continue; }","winners: the page budget is a hard stop"],
  ["winners: pages fetched without --from-serp","research-winners.mjs","if (urls.length && fromSerp) {","if (urls.length) {","winners: nothing is fetched without --from-serp"],
  ["winners: cached competitor audits ignored","research-winners.mjs","const cached = fromCachedAudits(domains.map((d) => audits.get(d)).filter(Boolean),","const cached = fromCachedAudits([],","winners: a capture with domains only is served from the competitor audits already cached"],
  ["winners: one page counts as 'recurring'","research-winners.mjs","const need = Math.max(2, Math.ceil(ok.length / 2));","const need = Math.max(1, Math.ceil(ok.length / 2));","winners: 'recurring' needs 2+ pages"],
  ["winners: wordRange not marked an estimate","research-winners.mjs","{ estimate: true, location: cap.locationLabel, device: cap.device }","{ location: cap.locationLabel, device: cap.device }","winners: a SOURCED wordRange"],
  ["winners: robots.txt not obeyed","research-competitors.mjs","if (!pathAllowed(rb.groups, CRAWL_UA, u.pathname + u.search)) return done(","if (false) return done(","winners: robots.txt is obeyed"],
  ["autocomplete: a file without a date is accepted","research-autocomplete.mjs","if (!j.capturedAt || Number.isNaN(Date.parse(j.capturedAt))) why.push(\"no capture date\");","","autocomplete: saved suggestions parsed"],
  ["autocomplete: a suggestion presented as a measured count","research-autocomplete.mjs","rank: 3, estimate: true,","rank: 3, estimate: false,","autocomplete: a suggestion becomes a query with a sourced T1 ESTIMATE"],
  ["assets: one site is enough for a tool idea","research-assets.mjs","toolSites: 2","toolSites: 1","assets: a tool idea needs the same kind of tool on >= 2 different sites"],
  ["assets: ideas without enough evidence","research-assets.mjs","dataQuestions: 3","dataQuestions: 1","assets: a tool idea needs the same kind of tool on >= 2 different sites"],
  ["citations: competitor sites listed as directories","research-citations.mjs","if (!o.domain || o.domain === own || comps.has(o.domain)) continue;","if (!o.domain || o.domain === own) continue;","citations: a directory seen in 2+ captured searches"],
  ["citations: never says 'listed'","research-citations.mjs","const url = listedOn(domain);","const url = null;","citations: 'listed' only when business.json"],
  ["citations: 'not listed' claimed without a lookup","research-citations.mjs","status: url ? \"listed\" : named ? \"listed\" : \"unknown\",","status: url ? \"listed\" : named ? \"listed\" : \"not listed\",","citations: 'listed' only when business.json"],
  ["existing: sections naming only another business are imported","research-existing.mjs","if (verdict.act === \"refuse\") {","if (false) {","existing: a section heading that names this business AND another"],
  ["existing: shared sections not marked","research-existing.mjs","const shared = verdict.act === \"shared\" ? { sharedWith: verdict.sharedWith, section: sec.title } : sec ? { section: sec.title } : {};","const shared = {};","existing: a section heading that names this business AND another"],
  ["existing: a legend (T = Tracy) is not read","research-existing.mjs","legend[m[1]] = m[2];","void m;","existing: the same rule reads a legend"],
  ["cluster: sharedWith lost on the way to targets","research-cluster.mjs","byQuery.get(m.query)?.sharedWith || []","[]","targets.json: a cluster from a section shared with another business"],
  ["cluster: the token-overlap merge of serp:false singletons is off", "research-cluster.mjs", "const home = candidates.find((c) =>", "const home = undefined && candidates.find((c) =>", "cluster: validator consistency: the autocomplete-only"],
  ["cluster: a SERP-captured query is movable by tokens", "research-cluster.mjs", "const loose = raw.filter((c) => !c.serp && c.members.length === 1);", "const loose = raw.filter((c) => c.members.length === 1);", "cluster: validator consistency: a query WITH its own SERP capture is never merged"],
  ["cluster: after a token merge the primary is not the higher demand", "research-cluster.mjs", "c.members.sort((a, b) => vol(b) - vol(a) || dif(a) - dif(b) || cmpCode(a.query, b.query));", "c.members.sort((a, b) => cmpCode(a.query, b.query));", "cluster: validator consistency: two serp:false singletons that collide merge"],
  ["cluster: the token-overlap merge ignores research-lib sameQuery (T-003 exact set only)", "research-cluster.mjs", "export const collides = (a, b, label = null) => (label ? sameService(a, b, label) : sameQuery(a, b)) ||", "export const collides = (a, b, label = null) => false ||", "cluster: validator consistency: the autocomplete-only"],
  ["bing: a single-object `d` (GetKeyword) is read as no rows","research-bing.mjs","Array.isArray(d) ? d : d ? [d] : []","Array.isArray(d) ? d : []","bing: the live shapes parse"],
  ["bing: the relevance filter keeps everything","research-bing.mjs","if (v.drop) { droppedOffTopic.push(","if (false) { droppedOffTopic.push(","bing: relevance filter: the off-topic keywords"],
  ["bing: another site's name is not a reason to drop","research-bing.mjs","for (const w of words) if (brands.words.has(w) &&","for (const w of words) if (false && brands.words.has(w) &&","bing: relevance filter: a word that is another site's name"],
  ["bing: 'sale' counts as a meaningful term","research-bing.mjs","new Set([\"sale\", \"sell\", ","new Set([\"sell\", ","bing: relevance filter: the off-topic keywords"],
  ["bing: a place name alone makes a keyword relevant","research-bing.mjs","const inVocab = qt.find((t) => pool.has(t) && svc(t));","const inVocab = qt.find((t) => pool.has(t) && !marketTerms.has(t));","bing: relevance filter: the off-topic keywords"],
  ["bing: the business vocabulary is ignored","research-bing.mjs","[...(Array.isArray(b.vocabulary) ? b.vocabulary : []), b.offer || \"\"]","[b.offer || \"\"]","bing: relevance filter keeps the legitimate"],
  ["bing: the offer words are ignored","research-bing.mjs","[...(Array.isArray(b.vocabulary) ? b.vocabulary : []), b.offer || \"\"]","[...(Array.isArray(b.vocabulary) ? b.vocabulary : [])]","bing: relevance filter keeps the legitimate"],
  ["bing: the seed list's own terms are ignored","research-bing.mjs","const seedListTerms = new Set(seeds.flatMap(termsOf));","const seedListTerms = new Set();","bing: relevance filter keeps the legitimate"],
  ["related: sellsTo is not read, every business is trade","research-bing.mjs","sells.value === \"trade\" ? new Set(termsOf(b.audience","true ? new Set(termsOf(b.audience","bing: sellsTo: a business with audience text and no sellsTo"],
  ["related: an audience-only row is never dropped","research-bing.mjs","if (audienceOnly.length) return","if (false) return","bing: sellsTo: a trade business drops"],
  ["related: droppedCounts does not add up","research-bing.mjs","droppedCounts[kind] = (droppedCounts[kind] || 0) + 1;","droppedCounts[kind] = 1;","bing: sellsTo: droppedCounts"],
  ["bing: --keep-brands ignored","research-bing.mjs","if (!keepBrands) {","if (true) {","bing: --keep-brands keeps"],
  ["bing: --no-related not honoured by the CLI","research-bing.mjs","related: !a.has(\"no-related\"),","related: true,","bing: --no-related asks"],
  ["research: --no-related not passed to Bing","research.mjs","related: !isLocalBusiness(b) && o.related !== false,","related: !isLocalBusiness(b),","research: --no-related is passed to Bing"],
  ["research: the off-topic count is not in report.md","research.mjs","if (S.bing?.status === \"ok\" && Array.isArray(S.bing.droppedOffTopic)) L.push(","if (false) L.push(","research: with the seeds approved"],
  ["research: the device mismatch line is not in report.md","research.mjs","if (dm) L.push(","if (false) L.push(","research: report.md says when the captures were taken"],
  ["seeds: queries written without `from`","research-seeds.mjs","out.set(q, { query: q, source, from, ...(service","out.set(q, { query: q, source, ...(service","seeds: every query says where it came from"],
  ["seeds: with no --service the sheet is not the seed list (FROM_SHEET branch, research-seeds.mjs:53; the vocabulary branch below it is dead since FROM_SHEET = true)","research-seeds.mjs","if (FROM_SHEET && !services.some(","if (false && !services.some(","seeds: with no --service and no sheet"],
  ["seeds: PB2G the place label is not written on a template seed","research-seeds.mjs","`template: ${l.template} (${listNote})`, l.place || null, serviceListFrom","`template: ${l.template} (${listNote})`, null, serviceListFrom","seeds: service x place x pattern"],
  ["seeds: PB2G the brand lines of the templates are not seeded","research-seeds.mjs","(l.vars?.service || l.audience === \"brand\")","(l.vars?.service)","seeds: a business whose one location is the list"],
  ["seeds: --query seeds are widened with the vocabulary","research-seeds.mjs","explicit ? [] : vocab","vocab","seeds: seeds the caller names itself"],
  ["research: demand steps run on unapproved seeds","research.mjs","if (!o.yes) { const g = seedsApproval(ctx);","if (false) { const g = seedsApproval(ctx);","research: seeds nobody approved => exit 3"],
  ["research: --yes does not skip the seeds approval","research.mjs","if (!o.yes) { const g = seedsApproval(ctx);","if (true) { const g = seedsApproval(ctx);","research: no search has a sourced volume"],
  ["research: an approved list that differs counts as approved","research.mjs","if (!added.length && !removed.length) return {","if (true) return {","research: an approved list that differs"],
  ["research: a missing approved/seeds.json counts as approved","research.mjs","if (!ap) return { needed: true, ok: false,","if (!ap) return { needed: true, ok: true,","research: seeds nobody approved => exit 3"],
  ["research: NEEDS-APPROVAL exits 1 instead of 3","research.mjs","console.log(e.text); process.exitCode = 3; return;","console.log(e.text); process.exitCode = 1; return;","research: seeds nobody approved => exit 3"],
  ["lib: a location that is a list is expanded as a place","research-lib.mjs","if (!isPlaceLabel(loc.name)) add(loc.name, st);","add(loc.name, st);","lib: a location that is a list is a label"],
  ["lib: a service-area state gets the office state code","research-lib.mjs","const st = !m && US_STATES.has(name.toLowerCase()) ? null : (m ? m[2] : state || null);","const st = (m ? m[2] : state || null);","lib: a service-area entry that is itself a state"],
  ["lib: two commas are not a list","research-lib.mjs","(String(name ?? \"\").match(/,/g) || []).length >= 2","(String(name ?? \"\").match(/,/g) || []).length >= 3","lib: a location name that lists places"],
  ["competitors: the approved list is ignored","research-competitors.mjs","const approved = approvedFile ? approvedCompetitorRows(approvedFile) : null;","const approved = null;","competitors: with --approved-competitors"],
  ["competitors: --from-serp picks are audited in approved mode","research-competitors.mjs","const have = new Set(list.map(domainOf)); suggested = pickCompetitors(","const have = new Set(list.map(domainOf)); list.push(...pickCompetitors(ctx, { max, extra: list, fromBusiness: false }).filter((d) => !have.has(d))); suggested = pickCompetitors(","competitors: with --approved-competitors"],
  ["competitors: business.json competitors are audited in approved mode","research-competitors.mjs","list = [...new Set([...approved.domains, ...domains].map(keepPort))];","list = [...new Set([...approved.domains, ...domains, ...(b.competitors || [])].map(keepPort))];","competitors: with --approved-competitors"],
  ["research: the approved competitor file is not passed on","research.mjs","domains: o.competitors || [], approvedFile, fromSerp:","domains: o.competitors || [], fromSerp:","research: when approved/competitors.json exists"],
  ["lib: sleep() takes a negative or NaN wait as is","research-lib.mjs","Number.isFinite(Number(ms)) ? Math.max(0, Number(ms)) : 0","Number(ms)","lib: sleep(-5)"],
  ["lib: a negative PEWP_TEST_GAP_MS is accepted","research-lib.mjs","const gap = Number.isFinite(testGap) && testGap >= 0 ? testGap : own;","const gap = Number.isFinite(testGap) ? testGap : own;","lib: PEWP_TEST_GAP_MS that is not a number"],
  ["research: a plan larger than the approved cost on one source passes the cost gate","research.mjs","const over = Object.entries(now.calls).filter(([k, n]) => n > (rec.calls?.[k] ?? 0));","const over = Object.entries(now.calls).filter(([k, n]) => false);","cost record: a plan larger"],
  ["research: a source the approved record does not hold passes the cost gate","research.mjs","n > (rec.calls?.[k] ?? 0)","n > (rec.calls?.[k] ?? Infinity)","cost record: a source the approved record does not hold"],
  ["research: another competitor list than the approved one passes the cost gate","research.mjs","if (now.competitors.sha256 !== rec.competitors?.sha256) why.push(","if (false) why.push(","cost record: another competitor list"],
  ["research: another cost in money than the approved one passes the cost gate","research.mjs","if (now.costInMoney !== rec.costInMoney) why.push(","if (false) why.push(","cost record: another cost in money"],
  ["approve: the signed-copy check of the cost record is skipped","approve.mjs","return have === want ? { ok: true, signed: true,","return true ? { ok: true, signed: true,","cost record: an approved record edited"],
  ["research: research-cost.json is rewritten on every --dry","research.mjs","if (JSON.stringify(J(file)) === JSON.stringify(doc)) return false;","if (false) return false;","cost record: a second --dry"],
  ["research: the old wording that says the client must add us in Bing is put back (E1-04)","research-bing.mjs","need the site verified in OUR Bing","need the CLIENT's access: until the client adds us as a user in Bing","guard: no live skill file says the client"],
  ["market D1: the city lines of the google templates are dropped from the seeds (PB2G, research-seeds.mjs:72)", "research-seeds.mjs", "!(noPlaces && l.vars.place)", "!l.vars.place", "seeds: the services x ALL cities", "test-research-market.mjs"],
  ["market D2: a capture of the seed's own search no longer serves the seed","research-cluster.mjs","[capOne(q), seed ? capOne(stateless(q)) : null]","[seed ? null : capOne(q)]","captures: a capture of the seed's own search","test-research-market.mjs"],
  ["market D3: Bing is asked for related keywords of a local business", "research.mjs", "related: !isLocalBusiness(b) && o.related !== false,", "related: o.related !== false,", "bing: no GetRelatedKeywords", "test-research-market.mjs"],
  ["market D4: placeInQuery ignores the state after the city", "research-lib.mjs", "return namesOtherPlace(q.slice(at + key.length - 1).split(\" \").filter(Boolean), p.state) ? null : p;", "return p;", "places: placeInQuery reads the state", "test-research-market.mjs"],
  ["market D4: a non-seed search outside the area becomes a target", "research-cluster.mjs", "if (local) rows = rows.filter(", "if (false) rows = rows.filter(", "market: 0 targets name a place outside the area", "test-research-market.mjs"],
  ["market D4: every suggestion from another place is used", "research-autocomplete.mjs", "const kept = !local ? rows :", "const kept = true ? rows :", "captures: an unlocalized page or suggestion", "test-research-market.mjs"],
  ["market D4: a capture from another place stays in serp.captures", "research-serp-import.mjs", "if (isLocalBusiness(b)) { const aside", "if (false) { const aside", "captures: an unlocalized page or suggestion", "test-research-market.mjs"],
  ["demand: the town test is skipped for pages", "research-serp-import.mjs", "const why = demandRefusal(c.query, b) ||", "const why =", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: the town test is skipped for suggestions", "research-autocomplete.mjs", "if (!why) return [{ ...r, use: \"demand\" }];", "return [{ ...r, use: \"demand\" }];", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: another country or city after the town is not seen", "research-lib.mjs", "return ELSEWHERE.some(", "return false && ELSEWHERE.some(", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: a state code that is an English word is not a state", "research-lib.mjs", "if (STATE_CODE_SET.has(after[0]) && after[0] !== own &&", "if (false &&", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: a longer town name is the town", "research-lib.mjs", "if (after[0] === \"springs\" ||", "if (after[0] === \"x\" ||", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: a person's net worth is a place search", "research-lib.mjs", "if (/ net worth /.test(q) || namesElsewhere(q, places)) return null;", "if (namesElsewhere(q, places)) return null;", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: an inferred town is the client town", "research-lib.mjs", "if (p && !p.inferred) return", "if (p) return", "places: no search of another place", "test-research-demand.mjs"],
  ["demand: a page about another state is kept", "research-lib.mjs", "return n * 2 > rows.length ?", "return n > rows.length ?", "state: a page whose results are mostly", "test-research-demand.mjs"],
  ["demand: the client's own result passes the door", "research-lib.mjs", ".filter((o) => !mine(o.domain))", "", "door: demandCaptures gives no position", "test-research-demand.mjs"],
  ["demand: the map pack passes the door", "research-lib.mjs", "localPack: [], features: [],", "", "door: demandCaptures gives no position", "test-research-demand.mjs"],
  ["demand: a question of another place passes the door", "research-lib.mjs", ".filter((q) => !namesElsewhere(q, towns) && !namesOtherState(q, towns))", "", "reach: the page", "test-research-demand.mjs"],
  ["demand: a demand page is read as a page with no features", "research.mjs", "const serpFeatures = demand ? ", "const serpFeatures = demand && 0 ? ", "no claim: targets carry no own result", "test-research-demand.mjs"],
  ["demand: the pages go back into serp.captures", "research-serp-import.mjs", "doc.captures = captures.filter((c) => c.location.localized || c.status === \"BLOCKED\");", "doc.captures = captures;", "safe: serp.captures holds no page", "test-research-demand.mjs"],
  ["demand: clusters do not read the demand pages", "research-cluster.mjs", "demandCaptures(serp, b) : [];", "serp.captures : [];", "reach: a page whose query names the town", "test-research-demand.mjs"],
  ["demand: two groups for one search stay two", "research-cluster.mjs", "if (!home) { homes.push(c); continue; }", "homes.push(c); continue;", "run: research.mjs finishes offline", "test-research-demand.mjs"],
  ["demand: two towns merge on results read from outside", "research-cluster.mjs", "demandKey(u.query, cap, o) ?? resultKey(o, portals)", "resultKey(o, portals)", "groups: results read from outside", "test-research-demand.mjs"],
  ["demand: the winner pages do not read the demand pages", "research-winners.mjs", "const caps = demandCaptures(serp, ctx.business);", "const caps = serp.captures;", "rivals: the audit", "test-research-demand.mjs"],
  ["demand: the competitor pick does not read the demand pages", "research-competitors.mjs", "for (const c of demandCaptures(readStep(ctx, \"serp\"), ctx.business)) for", "for (const c of readStep(ctx, \"serp\")?.captures || []) for", "rivals: the audit", "test-research-demand.mjs"],
  ["demand: the ideas step does not read the demand pages", "research-assets.mjs", "caps = demandCaptures(serp, b);", "caps = serp?.captures || [];", "assets: the ideas step", "test-research-demand.mjs"],
  ["demand: the client's own country is another place", "research-lib.mjs", "!home.has(where) && t.includes(", "t.includes(", "abroad: a client outside the US", "test-research-demand.mjs"],
  ["demand: places of a client abroad carry no country", "research-lib.mjs", "&& c !== \"US\" ? list.map(", "&& c === \"US\" ? list.map(", "abroad: a client outside the US", "test-research-demand.mjs"],
  ["demand: a state named before the town is not seen", "research-lib.mjs", "return namesOtherState(text, towns) ? \"another place\" : null;", "return null;", "states: a state named before the town", "test-research-demand.mjs"],
  ["demand: a country name that is a common word is never a country", "research-lib.mjs", "if (abroad && abroad !== p.country) return null;", "", "words: a big city of the client's own state", "test-research-demand.mjs"],
  ["demand: the join runs for a client with nothing from outside", "research-cluster.mjs", "if (outside) for (const c of", "for (const c of", "join: a client with no page or suggestion", "test-research-demand.mjs"],
  ["demand: a suggestion from outside does not turn the join on", "research-cluster.mjs", "captures.some(far) || universe.some((u) => u.demand);", "captures.some(far);", "join: a client with no page or suggestion", "test-research-demand.mjs"],
  ["demand: buying and selling join", "research-cluster.mjs", " && !h.members.some((m) => c.members.some((x) => otherDeal(x.query, m.query)))", "", "join: buying, selling and renting", "test-research-demand.mjs"],
  ["demand: a newer page from outside replaces the page read in the town", "research-cluster.mjs", "sort((a, b) => far(a) - far(b) || String(b.capturedAt)", "sort((a, b) => String(b.capturedAt)", "localized first:", "test-research-demand.mjs"],
  ["demand: the group's own page from outside goes before a member's page read in the town", "research-cluster.mjs", "return !!k && !far(k); };", "return !!k; };", "localized first:", "test-research-demand.mjs"],
  ["demand: a page from outside is counted with the pages read in the town", "research.mjs", " && c.use === headCap.use) : [];", ") : [];", "counts: the features line", "test-research-demand.mjs"],
  ["demand: a question about another state passes the door", "research-lib.mjs", " && !namesOtherState(q, towns))", ")", "question: a question about another state", "test-research-demand.mjs"],
  ["demand: the target check reads buying and selling as one search", "research.mjs", " && !otherDeal(prim[i], prim[j])) errs.push(", ") errs.push(", "join: the target check accepts", "test-research-demand.mjs"],
  ["demand: a suggestion from outside counts as asked for", "research.mjs", "filter((r) => !r.stale && r.use !== \"demand\")", "filter((r) => !r.stale)", "asked: a seed with only a suggestion", "test-research-demand.mjs"],
  ["market D5: the cap cuts seed clusters too", "research-cluster.mjs", "...merged.filter((c) => !hasSeed(c)).slice(0, maxClusters)].sort(", "...merged.filter((c) => !hasSeed(c))].slice(0, maxClusters).sort(", "clusters: the cap counts the NON-seed clusters only", "test-research-market.mjs"],
  ["market D6: research goes on when an owner-input file is newer than business.json", "research.mjs", "if (stale) throw new Blocked(stale);", "if (false) throw new Blocked(stale);", "stale: an owner-input file newer", "test-research-market.mjs"],
  ["market D7: Bing is asked a volume for the city seeds", "research.mjs", ".filter((s) => s.service && !s.location)", ".filter((s) => s.service)", "bing: no GetRelatedKeywords call, ever, for a local business", "test-research-market.mjs"],
  ["market D8: seeds of different services and cities are one cluster", "research-cluster.mjs", "seedKey = (r) => `${r.service}|${r.location || \"\"}`,", "seedKey = (r) => \"one\",", "clusters: no cluster holds two services", "test-research-market.mjs"],
  ["market D10: a seed with no number fails the validator", "targets-validate.mjs", "...(k.seed === true || (k.volume?.reason === \"no volume\" && k.volume?.value === null) ? { allowNull: true } : {})", "...(k.volume?.reason === \"no volume\" && k.volume?.value === null ? { allowNull: true } : {})", "targets: a city seed carries no Bing number", "test-research-market.mjs"],
  ["market D10: a seed with no number is left out of targets.json", "research.mjs", "const noDemand = (c) => c.seed !== true && (", "const noDemand = (c) => true && (", "clusters: every seed is in a cluster of targets.json", "test-research-market.mjs"],
  ["market D10: checkTargets rejects a seed with no number", "research.mjs", "c.volume?.value == null && c.seed !== true && c.volume?.reason !== NO_VOLUME) errs.push(", "c.volume?.value == null && c.volume?.reason !== NO_VOLUME) errs.push(", "targets: a city seed carries no Bing number", "test-research-market.mjs"],
  ["market D11: the cannibalisation check compares the whole search", "research.mjs", "(cls[i].location ? namesCity(prim[i], cls[i].location) === namesCity(prim[j], cls[i].location) && sameService(prim[i], prim[j], cls[i].location) : sameQuery(prim[i], prim[j]))", "sameQuery(prim[i], prim[j])", "targets: a city seed carries no Bing number", "test-research-market.mjs"],
  ["market D11: collides compares the whole search", "research-cluster.mjs", "(label ? sameService(a, b, label) : sameQuery(a, b))", "sameQuery(a, b)", "clusters: a service x city and the same words", "test-research-market.mjs"],
];

const picked = M.filter((m) => !only || only.split("|").some((o) => m[0].includes(o))); // --only "a|b" runs the mutants whose name contains a or b
const sel = part ? picked.filter((m, x) => x % part.n === part.i - 1) : picked;
if (part && sel.length === 0) { console.log(`STOP: part ${part.i} of ${part.n} has no row (the selection has ${picked.length})`); process.exit(1); }
if (part) console.log(`mutants-research: part ${part.i} of ${part.n} runs ${sel.length} of ${picked.length} rows`);
// --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): count each row's "from" in its file, as worker() does; starts no test
if (args.includes("--targets-only")) {
  let missing = 0;
  for (const [name, file, from] of M) {
    let src = ""; try { src = fs.readFileSync(path.join(here, file), "utf8"); } catch { /* counted as 0 times */ }
    const n = src.split(from).length - 1;
    if (n !== 1) { missing++; console.log(`MUTANT TARGET MISSING: ${name} (test-research-mut-N.mjs): ${file} found ${n} times`); }
  }
  console.log(`TARGETS-ONLY mutants-research.mjs: ${M.length} mutants, ${missing} missing`);
  process.exit(missing ? 1 : 0);
}
const mk = () => { const root = testTmp("pewp-mut-"), d = path.join(root, "scripts"); fs.mkdirSync(d); fs.cpSync(path.join(here, "..", "schemas"), path.join(root, "schemas"), { recursive: true }); return d; };   // scripts/ with schemas/ beside it: lib-position.mjs imports ../schemas/engine-parts.json (the root is removed at exit by testTmp)
const DATA_FILES = ["phrase-templates.json"]; // read by lib-phrase-sheet, lib-ai-intents (loadTemplates): not an import, so the graph walk does not find it; without it the baseline copy BLOCKS the seeds (seeds step reads it)
function copyScripts(to) { for (const f of [...NEEDED, ...DATA_FILES]) fs.copyFileSync(path.join(here, f), path.join(to, f)); }
function runTest(scriptsDir, test = "test-research.mjs") {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(scriptsDir, test), "--scripts", scriptsDir, "--json"], { env: { ...process.env, NODE_OPTIONS: "", PEWP_RULES_DIR: path.join(here, "..", "rules"), PEWP_FIXTURES_DIR: path.join(here, "..", "fixtures"), PEWP_PROFILE_INPUTS: path.join(here, "..", "schemas", "profile-inputs.json") } });
    let out = ""; p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (out += c));
    const t = setTimeout(() => p.kill(), 900000); // the suite takes 3 to 4 minutes on a busy laptop (3 mutants at a time): 240 s turned slow runs into NO-RESULT
    p.on("close", (code) => { clearTimeout(t); const last = out.trim().split("\n").at(-1); let j = null; try { j = JSON.parse(last); } catch {} resolve({ code, json: j, tail: out.slice(-400) }); });
  });
}

const baseDir = mk(); copyScripts(baseDir);
console.log(`baseline: unmutated copy of the scripts (${NEEDED.length} files from the import graph; ${sel.length} mutants to run, ${jobs} at a time)`);
const base = await runTest(baseDir), base2 = await runTest(baseDir, "test-research-market.mjs");
fs.rmSync(baseDir, { recursive: true, force: true });
for (const [t, x] of [["test-research.mjs", base], ["test-research-market.mjs", base2]]) if (!x.json || x.json.failed.length) { console.log(`BASELINE NOT GREEN (${t}): ${x.json ? x.json.failed.join(" | ") : x.tail}`); process.exit(1); }
console.log(`baseline: test-research ${base.json.passed}/${base.json.total} green, test-research-market ${base2.json.passed} green\n`);

const rows = [];
let next = 0;
async function worker() {
  while (next < sel.length) {
    const [name, file, from, to, expect, test] = sel[next++];
    const dir = mk(); copyScripts(dir);
    const fp = path.join(dir, file), src = fs.readFileSync(fp, "utf8"), n = src.split(from).length - 1;
    if (n !== 1) { rows.push({ name, status: "PATCH-NOT-APPLIED", detail: `target text found ${n}x in ${file}` }); fs.rmSync(dir, { recursive: true, force: true }); continue; }
    fs.writeFileSync(fp, src.replace(from, () => to));
    const r = await runTest(dir, test);
    fs.rmSync(dir, { recursive: true, force: true });
    if (!r.json) { rows.push({ name, status: "NO-RESULT", detail: r.tail }); continue; }
    const killed = r.json.failed.some((f) => f.includes(expect));
    rows.push({ name, status: killed ? "RED (killed)" : r.json.failed.length ? "WRONG-CHECK" : "STAYED GREEN", expect, failed: r.json.failed });
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
rows.sort((a, b) => M.findIndex((m) => m[0] === a.name) - M.findIndex((m) => m[0] === b.name));
for (const r of rows) console.log(`${r.status.padEnd(18)} ${r.name}${r.status === "RED (killed)" ? `\n${" ".repeat(19)}-> red: ${r.expect}${r.failed.length > 1 ? `  (+${r.failed.length - 1} more red: ${r.failed.filter((f) => !f.includes(r.expect)).map((f) => f.slice(0, 40)).join(" | ").slice(0, 160)})` : ""}` : `\n${" ".repeat(19)}${r.detail || `wanted red: ${r.expect}; red were: ${(r.failed || []).join(" | ").slice(0, 200) || "none"}`}`}`);
const bad = rows.filter((r) => r.status !== "RED (killed)");
console.log(`\n${rows.length - bad.length}/${rows.length} mutants killed by the check that names them${bad.length ? `; NOT killed: ${bad.map((r) => r.name).join("; ")}` : ""}`);
process.exit(bad.length ? 1 : 0);
