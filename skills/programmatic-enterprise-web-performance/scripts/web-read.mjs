// web-read.mjs: who shows for each search the plan asks, with no person and no browser (WEB-READ slice 1). Reads research/capture-requests.json (the distinct queries,
// the plan's order; engine and device do not matter), asks each once through lib-web-read.mjs and writes captures/web/<id>.web.json, its own folder, which research-serp-import.mjs reads too.
// With no results search in that file, the searches of the approved phrase sheet are asked, most wanted first; the report line says which list was used.
// A web capture is never a place, a rank or a share: the importer lets it count for demand only, and only for a query with no held Google page.
// Usage: node web-read.mjs <url> [--cwd DIR] [--max 60]. Exit 0 also when searches are not answered: research/web-read.json says why, and when
// none of them is answered it is a blocked record, so the step runs again.
import path from "node:path";
import { createHash } from "node:crypto";
import { J, W, context, runCli, readStep, writeStep, normQuery, allPlaces, placeInQuery } from "./research-lib.mjs";
import { webReadAll, MAX_SEARCHES } from "./lib-web-read.mjs";
import { requireSheetOk } from "./lib-phrase-sheet.mjs";
import { judgePhrases, contextOf, NEAR } from "./lib-phrase-worth.mjs";

const idOf = (q) => (normQuery(q).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "query") + "-" + createHash("sha256").update(q).digest("hex").slice(0, 6);

const distinct = (list) => { const seen = new Set(); return list.filter((q) => { const k = normQuery(q); if (!k || seen.has(k)) return false; seen.add(k); return true; }).map(String); };

// the approved sheet's searches, most wanted first: what the client sells before what it may sell, then how near the searcher is to choosing, else the sheet's order; a "no" is not asked
function sheetQueries(ctx) {
  let lines; try { lines = requireSheetOk(ctx.pewp).filter((l) => l.kind === "query"); } catch (e) { return { queries: [], why: String(e.message) }; }
  const judged = judgePhrases(distinct(lines.map((l) => l.phrase)), contextOf(ctx.pewp));
  const near = (j) => { const i = NEAR.indexOf(j.near?.value); return i < 0 ? NEAR.indexOf("learning") : i; }, sells = (j) => ["yes", "maybe"].indexOf(j.sells.value);
  return { queries: judged.filter((j) => sells(j) >= 0).sort((a, b) => sells(a) - sells(b) || near(a) - near(b)).map((j) => j.phrase), why: null };
}

export async function run(ctx, { max = MAX_SEARCHES, now, run: command } = {}) {
  let queries = distinct((J(path.join(ctx.rdir, "capture-requests.json"))?.items || []).map((x) => x?.query)), list = "research/capture-requests.json", why = null;
  if (!queries.length) { const s = sheetQueries(ctx); queries = s.queries; why = s.why; if (queries.length) list = "the approved phrase sheet (research/capture-requests.json holds no results search)"; }
  const cut = Math.max(0, Math.min(MAX_SEARCHES, max)), asked = queries.slice(0, cut), leftOut = queries.length - asked.length;
  const answers = await webReadAll(asked, { cacheDir: path.join(ctx.rdir, "web-read-cache"), now, run: command, max: cut });
  const places = ctx.business ? allPlaces(ctx, (n) => readStep(ctx, n)) : [], dir = path.join(ctx.pewp, "captures", "web");
  const rows = answers.map((a) => {
    let file = null;
    if (a.status === "ok") {
      const p = placeInQuery(a.query, places);
      file = path.join(dir, idOf(a.query) + ".web.json");
      W(file, { query: a.query, engine: "web", capturedAt: a.askedAt, browser: "Claude web search tool", device: "desktop", deviceSource: "not a device: a search by Claude", language: "en",
        location: { requested: p && !p.inferred ? p.label : "United States", basis: "words of the search" }, organic: a.links.map((l) => ({ url: l.url, title: l.title })) });
    }
    return { query: a.query, status: a.status, links: a.links.length, askedAt: a.askedAt, fromCache: a.fromCache, why: a.why, file };
  });
  const answered = rows.filter((r) => r.status === "ok").length;
  const out = { list, why, queries: queries.length, asked: asked.length, answered, leftOut, rows };
  const none = asked.length && !answered ? { status: "blocked", blocked: "no search was answered: " + [...new Set(rows.map((r) => r.why))].slice(0, 3).join("; ") } : {};
  writeStep(ctx, "web-read", { ...none, ...out });
  return out;
}

await runCli(import.meta.url, "node web-read.mjs <url> [--cwd DIR] [--max 60]", [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await run(ctx, { max: a.num("max", MAX_SEARCHES) });
  if (!r.queries) return "OK web-read: no searches to read (research/capture-requests.json is missing or holds none" + (r.why ? "; the phrase sheet: " + r.why : "; the phrase sheet holds none either") + ")";
  const no = r.rows.filter((x) => x.status !== "ok"), why = [...new Set(no.map((x) => x.why))].slice(0, 3).join("; ");
  return "OK web-read: " + r.answered + " of " + r.asked + " searches answered (web search, " + new Date().toISOString().slice(0, 10) + "), list: " + r.list + ", " + r.rows.filter((x) => x.fromCache).length + " from the cache" + (r.leftOut ? ", " + r.leftOut + " left out over the cut" : "") + (no.length ? "; " + no.length + " not answered: " + why : "");
});
