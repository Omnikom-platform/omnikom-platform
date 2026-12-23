// The head's sign-off, written by rule (the owner's ruling of 2026-11-21, item 22; job 7 "one command": the audit runs as one job).
// Usage: node sign-by-rule.mjs <url or profile:slug> <business|seeds|competitors|research-cost> [--cwd DIR]
// The rule is ONE file, scripts/sign-off-rule.json: who ruled and when, who signs, the kinds that may be signed, and the ceiling in requests to free sources
// ("cost" is a number of requests; money is always 0). This script never decides more than that file says, and it signs only by calling approve.mjs as a child
// process, so every check approve.mjs makes still runs. There is no option that raises the ceiling or skips a check, and no kind outside the rule file.
//   business       every owner-only field whose provenance is not "owner" and not already a valid delegation, WITH a value, is stamped "delegated" in the working
//                  business.json (delegations[field] = { by, delegatedBy: "owner", at, from }); a field with NO value is never invented: the run stops (NEEDS-INPUT)
//                  naming every such field. A field the owner answered himself is never touched.
//   seeds, competitors   approve.mjs decides.
//   research-cost  the plan's total in research/research-cost.json: above the ceiling it stops for the owner's own signature, at or under it approve.mjs decides.
// After a signature the lock entry of that kind gets byRule: { ruledBy, ruledOn, signer }. A kind a person already signed, unchanged, is left as it is.
// Exit 0 signed, or already signed and unchanged (last line SIGNED BY RULE: ... or ALREADY SIGNED ...)
//      2 usage (also a kind outside the rule file)
//      3 a person is needed (last line NEEDS-INPUT ..., read by omnikom seo run and start.mjs as WAITING) or a file is missing (last line BLOCKED: <what> | unblocks: <what>)
//      1 approve.mjs said it signed but the lock does not show it (a broken tree)
// No network, no model. Writes only business.json (business, put back byte for byte when approve.mjs refuses) and approved/ through approve.mjs.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";
import { delegationOf } from "./lib-provenance.mjs";
import { FILE_KINDS, OWNER_ONLY, approvedDir, approvedMatches, readLock, verifyLock } from "./approve.mjs";
import { digestProblems, writePlanDigest } from "./lib-plan-digest.mjs";
import { knownPlaces } from "./research-lib.mjs";
import { factsNeeded } from "./lib-plan-site-file.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const USAGE = "usage: node sign-by-rule.mjs <url or profile:slug> <business|seeds|competitors|research-cost|targets|plan> [--cwd DIR]";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const say = (s) => console.log(s);
// an exit is a thrown Done, so everything printed is flushed before the process ends (process.exit can cut a pipe short on Windows)
class Done extends Error { constructor(code) { super("exit " + code); this.code = code; } }

function usage(why) { console.error(why ? "ERROR sign-by-rule: " + why : USAGE); if (why) console.error(USAGE); throw new Done(2); }

function readRule() {
  let r;
  try { r = JSON.parse(fs.readFileSync(path.join(here, "sign-off-rule.json"), "utf8").replace(/^﻿/, "")); } catch (e) { usage("the rule file scripts/sign-off-rule.json cannot be read: " + e.message); }
  const text = (x) => typeof x === "string" && x.trim().length > 0;
  const ok = isObj(r) && r.ruledBy === "owner" && text(r.ruledOn) && text(r.signer) && Array.isArray(r.kinds) && r.kinds.length && r.kinds.every((k) => text(k) && FILE_KINDS[k]) && Number.isFinite(r.costCeiling) && r.costCeiling >= 0;
  const d = r?.draft;   // the second rule (HEAD 2026-12-23): targets and plan are signed as a DRAFT, which no live door takes
  if (!ok || !(isObj(d) && text(d.ruledBy) && text(d.ruledOn) && text(d.signer) && d.words === "draft" && Array.isArray(d.kinds) && d.kinds.every((k) => k === "targets" || k === "plan") && d.maxPages > 0)) usage("the rule file scripts/sign-off-rule.json is not complete (ruledBy owner, ruledOn, signer, kinds, costCeiling, draft)");
  return r;
}

// a value is something: not null, not empty text, not an empty list, not an empty object
const hasValue = (v) => !(v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length));
const valueOf = (b, field) => field.split(".").reduce((o, k) => (isObj(o) ? o[k] : undefined), b);
const readJson = (file) => { try { return { doc: JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) }; } catch (e) { return { error: e.message }; } };

const GONE = {
  business: ["no business.json", "the intake step writing it (node intake.mjs <target>)"],
  seeds: ["no research/seeds.json", "the seeds step writing it (node research-seeds.mjs <target>)"],
  competitors: ["no research/competitors-proposed.json", "node competitors-discover.mjs <target> writing it from what the discovery agents found"],
  "research-cost": ["no research/research-cost.json (the cost plan)", "the research-plan step writing it (node research.mjs <target> --dry)"],
  targets: ["no targets.json", "the research step writing it (node research.mjs <target>)"],
  plan: ["no plan/sitemap.json", "the page-plan step writing it (node plan-site.mjs <target>)"],
};

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); // a name in Greek or Arabic letters is a name
const docOf = (file) => (fs.existsSync(file) ? readJson(file).doc ?? null : null);
const writeDoc = (file, doc) => fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");

// TARGETS: signed when it has a source (Search Console, a Bing number, a suggestion, a web search, the business's own words) AND the worth check says yes, or maybe with a number
export function judgeTargets(pewp, targets, worth) {
  const rows = new Map((worth?.phrases || []).map((r) => [norm(r.phrase), r]));
  let room = 25; // HEAD 2026-12-23 4:31 AM: a search proposed from the client's own page counts as a source for a draft, 25 at most; the worth check still has to say yes
  const own = new Set((docOf(path.join(pewp, "research", "seeds.json"))?.queries || []).filter((q) => q.source !== "claude" || (String(q.from || "").startsWith("proposed from the client's own page") && room-- > 0)).map((q) => norm(q.query)));
  const signed = [], notSigned = [];
  for (const c of targets.clusters || []) {
    const r = rows.get(norm(c.primaryQuery)), v = c.volume?.value, seen = r?.evidence || [];
    const number = Number(r?.showings) > 0 || seen.includes("Bing estimate") || (typeof v === "number" ? v > 0 : Array.isArray(v));
    const source = number || seen.length > 0 || (c.seed === true && own.has(norm(c.primaryQuery)));
    const sells = r?.sells?.value, unread = r?.sells?.source === "fallback" && !(c.seed === true && own.has(norm(c.primaryQuery))); // no answer yet is no answer: a number alone never signs somebody else's search
    const why = !source ? "no source for it" : !r || unread ? "the worth check did not judge it" : sells === "yes" || (sells === "maybe" && number) ? null : "the worth check says " + sells + (sells === "maybe" ? " and there is no number" : "");
    if (why) notSigned.push({ name: c.primaryQuery, why }); else signed.push(c);
  }
  return { signed, notSigned };
}

// PLAN: a page is signed when it has one purpose, one main search no other page has and enough facts of its own with sources (factsNeeded: 3 for a new page, 1 for a live page of the business that is kept), for a town and a service the business serves
const LIGHT = /^\/?(about|contact|legal|privacy|terms)\b|^(about|contact|legal)$/;
const addr = (p) => String(p ?? "").replace(/^\/+|\/+$/g, "").toLowerCase();
export function judgePlan(sm, site, business, maxPages) {
  const rows = new Map((site.pages || []).map((p) => [addr(p.address), p]));
  const served = new Set(knownPlaces(business).map((p) => norm(p.city)));
  const ids = (l) => new Set((l || []).map((x) => x.id));
  const towns = ids(site.business?.towns), services = ids(site.business?.services);
  const light = (pg, r) => LIGHT.test(String(r?.kind || pg.kind || "")) || LIGHT.test(pg.path);
  const rank = (pg) => (pg.path === "/" ? 0 : light(pg, rows.get(addr(pg.path))) ? 1 : 2);
  const order = [...sm.pages].sort((a, b) => rank(a) - rank(b)), searches = new Map(), addresses = new Set(), signed = new Set(), notSigned = [];
  for (const pg of order) {
    const r = rows.get(addr(pg.path)), few = light(pg, r), main = norm(r?.search?.phrase || pg.primaryQuery), need = r ? factsNeeded(r) : few ? 2 : 3;
    const own = (r?.facts || []).filter((f) => f?.own === true && String(f.text || "").trim() && f.source?.what && (f.source.url || f.source.file)).length;
    const why = !r ? "plan/site.json holds no row for it"
      : !(r.role || pg.role) || addresses.has(addr(pg.path)) ? "it has not one purpose of its own"
      : !main && !few ? "it has no main search"
      : main && searches.has(main) ? "its main search is the one of " + searches.get(main)
      : (r.town != null && !towns.has(r.town)) || (pg.location && pg.path !== "/" && !served.has(norm(String(pg.location).split(",")[0]))) ? "a town the business does not serve"
      : r.service != null && !services.has(r.service) ? "a service the business does not sell"
      : own < need ? own + " facts of its own with a source, " + need + " needed"
      : signed.size >= maxPages ? "over the limit of " + maxPages + " pages" : null;
    addresses.add(addr(pg.path));
    if (why) notSigned.push({ name: pg.path, why }); else { signed.add(pg.path); if (main) searches.set(main, pg.path); }
  }
  return { signed, notSigned };
}

// the pages not signed leave every plan file that names them; the digest is written again over what stays
export function cutPlan(dir, sm, site, { signed, notSigned }) {
  const gone = new Map(notSigned.map((x) => [x.name, x.why])), home = sm.pages.find((p) => p.path === "/" && signed.has(p.path))?.path ?? null;
  const out = sm.pages.filter((p) => !signed.has(p.path)), kept = sm.pages.filter((p) => signed.has(p.path));
  const keptGroups = new Set(kept.map((p) => p.cluster).filter(Boolean));
  const leftOut = [...(sm.leftOut || [])];
  for (const p of out) if (p.cluster && !keptGroups.has(p.cluster)) leftOut.push({ id: p.cluster, phrase: p.primaryQuery, reason: "not signed by rule: " + gone.get(p.path) });
  const merged = [];
  for (const m of sm.merged || []) if (keptGroups.has(m.into)) merged.push(m); else leftOut.push({ id: m.id, phrase: m.phrase, reason: "not signed by rule: the page it was part of is not signed" });
  writeDoc(path.join(dir, "sitemap.json"), { ...sm, pages: kept.map((p) => ({ ...p, ...(gone.has(p.parent) ? { parent: home } : {}), ...(p.children ? { children: p.children.filter((c) => !gone.has(c)) } : {}) })), links: (sm.links || []).filter((l) => !gone.has(l.from) && !gone.has(l.to)), leftOut, merged, notSigned });
  for (const p of out) if (p.brief) fs.rmSync(path.join(dir, p.brief.replace(/^plan\//, "")), { force: true });
  const goneIds = new Set((site.pages || []).filter((p) => !signed.has(sm.pages.find((x) => addr(x.path) === addr(p.address))?.path)).map((p) => p.id));
  const homeId = (site.pages || []).find((p) => addr(p.address) === "" && !goneIds.has(p.id))?.id ?? null;
  // a fact whose home goes with its page finds a new one on the first page that names it
  const lost = new Set((site.pages || []).filter((p) => goneIds.has(p.id)).flatMap((p) => (p.facts || []).filter((f) => f.own).map((f) => f.text)));
  for (const p of (site.pages || []).filter((x) => !goneIds.has(x.id))) if (p.facts) p.facts = p.facts.map((f) => (f.own === false && lost.delete(f.text) ? { ...f, own: true } : f));
  writeDoc(path.join(dir, "site.json"), { ...site, pages: site.pages.filter((p) => !goneIds.has(p.id)).map((p) => ({ ...p, ...(goneIds.has(p.parent) ? { parent: homeId } : {}), ...(p.links ? { links: p.links.filter((l) => !goneIds.has(l.to)) } : {}) })) });
  const rowsDoc = docOf(path.join(dir, "pages.json"));
  if (Array.isArray(rowsDoc?.rows)) writeDoc(path.join(dir, "pages.json"), { ...rowsDoc, rows: rowsDoc.rows.filter((r) => !gone.has(r.page?.address)) });
  const prog = docOf(path.join(dir, "programmatic.json"));
  if (prog?.groups) writeDoc(path.join(dir, "programmatic.json"), { ...prog, groups: prog.groups.map((g) => ({ ...g, pages: (g.pages || []).filter((p) => !gone.has(p)) })).filter((g) => g.pages.length) });
  // the menu (what stood under a page that goes moves up), the work list, the off-site list, the assistants' questions and the briefs name pages by address too
  const change = (name, to) => { const doc = docOf(path.join(dir, name)); if (doc) writeDoc(path.join(dir, name), { ...doc, ...to(doc) }); }, stays = (l, at) => (l || []).filter((x) => !gone.has(at(x)));
  change("menu.json", (d) => ({ items: (d.items || []).flatMap((x) => { const children = stays(x.children, (c) => c.path); return gone.has(x.path) ? children.map((c) => ({ ...c, children: [] })) : [{ ...x, children }]; }) }));
  change("priorities.json", (d) => ({ items: stays(d.items, (x) => x.page).map((x, i) => ({ ...x, rank: i + 1 })) }));
  change("offsite.json", (d) => ({ linkableAssets: stays(d.linkableAssets, (x) => x.page), ...(d.aiVisibility ? { aiVisibility: { ...d.aiVisibility, citableStats: stays(d.aiVisibility.citableStats, (p) => p) } } : {}),
    ...(d.local?.serviceAreaPages ? { local: { ...d.local, serviceAreaPages: { ...d.local.serviceAreaPages, cities: (d.local.serviceAreaPages.cities || []).filter((c) => kept.some((p) => p.location === c)) } } } : {}) }));
  change("prompt-coverage.json", (d) => ({ rows: (d.rows || []).map((r) => (gone.has(r.coveredBy) ? { ...r, coveredBy: null, reason: "not signed by rule: " + gone.get(r.coveredBy) } : r)) }));
  const briefs = path.join(dir, "briefs");
  for (const name of fs.existsSync(briefs) ? fs.readdirSync(briefs) : []) {
    const file = path.join(briefs, name), text = fs.readFileSync(file, "utf8");
    const cut = text.split("\n").filter((l) => !(l.startsWith("- ") && l.includes(" | anchor: ") && gone.has(l.slice(2).split(" | ")[0]))).join("\n").replace(/\(parent (\S+)\)/, (m, p) => (gone.has(p) ? "(parent " + home + ")" : m));
    if (cut !== text) fs.writeFileSync(file, cut);
  }
  const summary = path.join(dir, "summary.md");
  if (fs.existsSync(summary)) fs.appendFileSync(summary, "\n## Not signed by the rule, left out of the plan\n" + notSigned.map((x) => "- " + x.name + ": " + x.why).join("\n") + "\n");
  writePlanDigest(dir);
}

// what the rule does before approve.mjs for a draft kind: judge, keep a copy of the whole file, cut the unsigned. -> { looked, undo() }
function draftCut(kind, pewp, workFile, rule, stopFor, blocked) {
  const j = readJson(workFile);
  if (j.error) blocked(path.basename(workFile) + " is not JSON (" + j.error + ")", GONE[kind][1]);
  const all = path.join(pewp, "research", kind === "targets" ? "targets-all.json" : "plan-all");
  fs.mkdirSync(path.dirname(all), { recursive: true });
  if (kind === "targets") {
    const worth = docOf(path.join(pewp, "research", "phrase-worth.json"));
    if (!worth) blocked("no research/phrase-worth.json (a target without a worth check is not signed)", "the phrase-worth step writing it (node phrase-worth.mjs " + pewp + ")");
    const { signed, notSigned } = judgeTargets(pewp, j.doc, worth);
    for (const x of notSigned) say("  not signed: " + x.name + " (" + x.why + ")");
    if (!signed.length) stopFor("NEEDS-INPUT targets: the rule signs none of the " + notSigned.length + " targets: " + notSigned.slice(0, 5).map((x) => x.name + " (" + x.why + ")").join("; "));
    const original = fs.readFileSync(workFile), looked = { signed: signed.length, notSigned };
    if (!notSigned.length) return { looked, undo() {} };
    fs.writeFileSync(all, original);
    writeDoc(workFile, { ...j.doc, clusters: signed, notSigned });
    return { looked, undo: () => fs.writeFileSync(workFile, original) };
  }
  const dir = path.dirname(workFile), site = docOf(path.join(dir, "site.json"));
  if (!site) blocked("no plan/site.json (the facts of each page, with their sources)", "the page-plan step writing it (node plan-site.mjs <target>)");
  const stale = digestProblems(dir);
  if (stale.length) stopFor("NEEDS-INPUT plan: the plan changed after its digest was written, nothing is signed (run plan-site.mjs again): " + stale[0]);
  const business = docOf(path.join(approvedDir(pewp), "business.json")) || docOf(path.join(pewp, "business.json")) || {};
  const res = judgePlan(j.doc, site, business, rule.maxPages);
  for (const x of res.notSigned) say("  not signed: " + x.name + " (" + x.why + ")");
  const home = j.doc.pages.find((p) => p.path === "/");
  if (!res.signed.size || (home && !res.signed.has("/"))) stopFor("NEEDS-INPUT plan: " + (res.signed.size ? "the home page is not signed (" + res.notSigned.find((x) => x.name === "/").why + ")" : "the rule signs none of the " + res.notSigned.length + " pages") + ", so no plan is signed");
  const looked = { signed: res.signed.size, notSigned: res.notSigned };
  if (!res.notSigned.length) return { looked, undo() {} };
  fs.rmSync(all, { recursive: true, force: true });
  fs.cpSync(dir, all, { recursive: true });
  cutPlan(dir, j.doc, site, res);
  return { looked, undo: () => { fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(all, dir, { recursive: true }); } };
}

function run(a) {
  if (a.includes("--help")) { say(USAGE); throw new Done(0); }
  const pos = []; let cwd = process.cwd();
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--cwd") { if (!a[i + 1]) usage("--cwd needs a folder"); cwd = a[++i]; } else if (a[i].startsWith("--")) usage("no such option: " + a[i]); else pos.push(a[i]);
  }
  if (pos.length !== 2) usage();
  const [target, kind] = pos, rule = readRule();
  const draft = rule.draft.kinds.includes(kind) ? rule.draft : null;
  if (!draft && !rule.kinds.includes(kind)) usage("the rule signs only " + [...rule.kinds, ...rule.draft.kinds].join(", "));
  const cwdAbs = path.resolve(cwd);
  let loc; try { loc = locate(target, { cwd: cwdAbs }); } catch (e) { usage(e.message); }
  const pewp = loc.pewp, spec = FILE_KINDS[kind] || (kind === "plan" ? { src: "plan/sitemap.json", dst: "plan/digest.json" } : { src: "targets.json", dst: "targets.json" }), workFile = path.join(pewp, ...spec.src.split("/"));
  const by = draft ? draft.signer + ", draft by rule of " + draft.ruledOn : rule.signer + ", by the owner's rule of " + rule.ruledOn;
  const stopFor = (line) => { say(line); throw new Done(3); };
  const blocked = (what, unblocks) => stopFor("BLOCKED: " + what + " | unblocks: " + unblocks.replace("<target>", target));

  if (!fs.existsSync(workFile)) blocked(GONE[kind][0], GONE[kind][1]);

  // already signed and unchanged: nothing is signed again. A kind a person signed stays his; the approved copy gets a fresh time so a run reads it as written by this step.
  const entry = readLock(pewp)?.[kind];
  if (entry && approvedMatches(pewp, kind).ok && verifyLock(pewp).ok) {
    try { const t = new Date(); fs.utimesSync(path.join(approvedDir(pewp), spec.dst), t, t); } catch {}
    if (entry.byRule) { say("ALREADY SIGNED BY RULE: " + kind + " (" + entry.byRule.signer + ", " + (entry.draft ? "draft " + entry.draft : "owner's rule of " + entry.byRule.ruledOn) + ")"); throw new Done(0); }
    say("ALREADY SIGNED: " + kind + " (by " + entry.approvedBy + " at " + entry.approvedAt + "), not by the rule: left as it is"); throw new Done(0);
  }

  let original = null;
  if (kind === "business") {
    const j = readJson(workFile);
    if (j.error) blocked("business.json is not JSON (" + j.error + ")", "the intake step run again");
    const b = j.doc, prov = isObj(b?.provenance) ? b.provenance : {}, stamp = [], empty = [];
    for (const f of OWNER_ONLY) {
      const p = prov[f] || "unstated";
      if (p === "owner") continue;
      if (p === "delegated" && delegationOf(b.delegations?.[f])) continue;
      const v = valueOf(b, f), noneYet = p === "proposed" && Array.isArray(v) && (f === "competitors" || f === "brand.constraints"); // the first read's "none yet" (intake --read) is an answer
      if (!noneYet && !hasValue(v)) { empty.push(f); continue; }
      stamp.push([f, p]);
    }
    if (empty.length) stopFor("NEEDS-INPUT business: " + empty.join(", ") + (empty.length > 1 ? " have" : " has") + " no value, so nothing is signed for the business: ask the owner, write the answer as {\"value\":..., \"answeredBy\":\"owner\"} in intake-answers.json, run intake again");
    if (stamp.length) {
      const now = new Date().toISOString(), nb = { ...b, provenance: { ...prov }, delegations: { ...(isObj(b.delegations) ? b.delegations : {}) } };
      for (const [f, p] of stamp) { nb.provenance[f] = "delegated"; nb.delegations[f] = { by: rule.signer, delegatedBy: "owner", at: now, from: p }; }
      original = fs.readFileSync(workFile);
      fs.writeFileSync(workFile, JSON.stringify(nb, null, 1) + "\n");
    }
  }
  if (kind === "research-cost") {
    const j = readJson(workFile);
    if (j.error) blocked("research/research-cost.json is not JSON (" + j.error + ")", "the research-plan step run again (node research.mjs <target> --dry)");
    const total = j.doc?.total;
    if (typeof total === "number" && total > rule.costCeiling) stopFor("NEEDS-INPUT research-cost: the research plan is " + total + " requests to free sources (money is always 0), above the " + rule.costCeiling + " the owner's rule lets the head sign, so nothing is signed: the owner signs it himself with node approve.mjs " + target + " research-cost --by \"<name>\" --cwd " + (/\s/.test(cwdAbs) ? JSON.stringify(cwdAbs) : cwdAbs));
  }

  const cut = draft ? draftCut(kind, pewp, workFile, draft, stopFor, blocked) : null;

  const res = spawnSync(process.execPath, [path.join(here, "approve.mjs"), target, kind, "--by", by, "--cwd", cwdAbs], { encoding: "utf8", timeout: 120000, windowsHide: true });
  const lines = ((res.stdout || "") + (res.stderr || "")).split(/\r?\n/).filter((l) => l.trim());
  for (const l of lines) say("  approve: " + l.trim());
  if (res.status !== 0) {
    if (original) fs.writeFileSync(workFile, original);
    cut?.undo();
    stopFor("NEEDS-INPUT " + kind + ": approve.mjs did not sign (exit " + res.status + "), the rule signs nothing it refuses: " + (lines[0] || res.error?.message || "no output").trim() + (lines[1] ? " - " + lines[1].trim() : ""));
  }
  const lock = readLock(pewp);
  if (!lock?.[kind]) { console.error("ERROR sign-by-rule: approve.mjs exited 0 but approved/lock.json has no " + kind + " entry"); throw new Done(1); }
  const who = draft || rule;
  lock[kind].byRule = { ruledBy: who.ruledBy, ruledOn: who.ruledOn, signer: who.signer };
  if (draft) { lock[kind].draft = "by rule " + draft.ruledOn; lock[kind].looked = cut.looked; }
  try { const t = new Date(); fs.utimesSync(path.join(approvedDir(pewp), spec.dst), t, t); } catch {}   // Windows keeps the old time on a copied file: a run took the signed plan for one of an earlier run
  fs.writeFileSync(path.join(approvedDir(pewp), "lock.json"), JSON.stringify(lock, null, 1) + "\n");
  say("SIGNED BY RULE: " + kind + " (" + who.signer + ", " + (draft ? "DRAFT by rule of " + who.ruledOn + ": " + cut.looked.signed + " signed, " + cut.looked.notSigned.length + " not signed" : "owner's rule of " + who.ruledOn) + ")");
  throw new Done(0);
}

if (isMain(import.meta.url)) {
  try { run(process.argv.slice(2)); } catch (e) { if (e instanceof Done) process.exitCode = e.code; else throw e; }
}
