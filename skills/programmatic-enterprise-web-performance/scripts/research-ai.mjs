// AI citations: who do the AI engines name and cite for our target questions, and are we one of them?
// Answers vary from run to run, so every question is asked N times and we record the SHARE of runs that cite our domain.
// Two inputs (the Gemini API path is removed; no key and no terms acknowledgement are read):
//   1. Owner-captured ChatGPT / Perplexity / Gemini / Copilot answers (the main session reads them in the owner's browser at human pace,
//      stop at the first robot check, never signs in): <pewp>/captures/ai/*.json (the sources are the first list found of `citedDomains`, `sources`,
//      `citedSources` (import-ai.mjs); the answer text is `answer` or `answerText`; a `blocked` text is no answer and no run: its engine is listed in
//      `owner.blocked` when the folder holds no answer of it), or the project's AI-<ID>.<engine>.md files.
//   2. Google AI Overviews already inside the SERP captures (research/serp.json): one run per capture.
// Usage: node research-ai.mjs <target> [--dir DIR (owner captures, default <pewp>/captures/ai)] [--cwd DIR]
// --gemini is refused. Output: research/ai-citations.json.
import fs from "node:fs";
import path from "node:path";
import { Blocked, Usage, J, stripBom, context, needBusiness, runCli, readStep, writeStep, writeBlocked, factor, domainOf, normQuery } from "./research-lib.mjs";

// --gemini is refused: the Gemini API path is removed; Gemini is asked in the browser by the two-prompt commands.
const GEMINI_REFUSED = "--gemini is refused: the Gemini API path is removed; Gemini is asked in the browser by ai-prompt, ai-lock, ai-ask, ai-count, ai-import";
const LOC = "unspecified (API call: Google Search grounding uses the server's location; the city is only in the question text)";
const hit = (domains, own) => domains.some((d) => d === own || d.endsWith("." + own));

function rowsFromRuns(ctx, engine, model, groups, source, fetchedAt, cacheFile, extra = {}) {
  const own = ctx.business.domain;
  return groups.map((g) => {
    const f = factor(source, fetchedAt, cacheFile, { location: g.location || LOC });
    const counts = new Map(); g.runs.forEach((r) => r.citedSources.forEach((d) => counts.set(d, (counts.get(d) || 0) + 1)));
    const cites = g.runs.filter((r) => r.ourDomainCited).length, names = g.runs.filter((r) => r.nameMentioned).length;
    return { question: g.question, engine, model: model || g.model || "model not shown by the app", prompt: g.prompt || g.question, runs: g.runs.length, citedShare: f(cites / g.runs.length, { unit: `share of ${g.runs.length} run(s) whose cited sources include ${own}` }),
      citedSources: [...counts].sort((a, b) => b[1] - a[1]).map(([d]) => d), sourceCounts: Object.fromEntries(counts), ourDomainCited: cites > 0, ourNameMentionedShare: f(names / g.runs.length, { unit: "share of runs whose answer text names the business (not necessarily a cited link)" }),
      location: g.location || LOC, lowRuns: g.runs.length < 3, dates: [...new Set(g.runs.map((r) => String(r.at).slice(0, 10)))], ...extra };
  });
}

// ---------- 2. owner-captured answers ----------
const domainsIn = (s) => [...new Set([...String(s || "").matchAll(/\b([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|org|net|gov|edu|io|co|us|info|biz|app|dev|ai|news|realty|homes))\b/gi)].map((m) => m[1].toLowerCase().replace(/^www\./, "")))];
export function parseOwnerMarkdown(text, file) {
  const t = stripBom(text).replace(/\r/g, ""); // a BOM in front of line 1 hid the question line
  const head = t.split("\n")[0];
  const m = head.match(/^#\s*\S+\s+[—-]\s+"([^"]+)"\s+[—-]\s+([^—-]+?)\s+[—-]\s+(\d{4}-\d{2}-\d{2})/);
  const engine = (path.basename(file).match(/\.(chatgpt|gemini|perplexity|copilot)\.md$/i) || [])[1]?.toLowerCase() || (m ? m[2].toLowerCase().replace(/^google /, "") : null);
  const ans = (t.match(/##\s*Answer[^\n]*\n([\s\S]*?)(?=\n##\s|$)/) || [])[1] || "";
  const srcSec = (t.match(/##\s*Sources cited[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i) || [])[1] || "";
  const loc = (t.match(/Location the assistant assumed or stated:\s*([^\n]+)/i) || [])[1];
  return { question: m?.[1] || null, engine, capturedAt: m?.[3] || null, browser: /Edge/i.test(head) ? "owner's Edge" : null, location: loc ? `assistant-stated: ${loc.trim().slice(0, 120)}` : null, answer: ans.trim(), sources: domainsIn(srcSec), file };
}
export function importOwner(ctx, dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.json$|\.(chatgpt|gemini|perplexity|copilot)\.md$/i.test(f)).sort() : [];
  const own = ctx.business.domain, nameRe = new RegExp(ctx.business.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const runs = [], rejected = [], blockedCaps = [];
  for (const f of files) {
    const file = path.join(dir, f);
    let c; try { c = /\.json$/i.test(f) ? { ...J(file), file } : parseOwnerMarkdown(fs.readFileSync(file, "utf8"), file); } catch (e) { rejected.push({ file, reason: e.message }); continue; }
    if (typeof c.blocked === "string" && c.blocked.trim() && c.engine) { blockedCaps.push({ engine: String(c.engine).toLowerCase(), reason: c.blocked.trim(), file }); continue; } // not an answer: no run, not a fault
    const why = [];
    if (!c.question) why.push("no question"); if (!c.engine) why.push("no engine"); if (!c.capturedAt || Number.isNaN(Date.parse(c.capturedAt))) why.push("no capture date");
    if (why.length) { rejected.push({ file, reason: why.join("; ") }); continue; }
    // three capture forms, one folder: the first of `citedDomains`, `sources` (research), `citedSources` (import-ai.mjs) that is a list; items texts or {url|domain}
    const srcs = (["citedDomains", "sources", "citedSources"].map((k) => c[k]).find(Array.isArray) || []).map((s) => domainOf(typeof s === "string" ? s : s.url || s.domain || "")).filter(Boolean);
    runs.push({ question: c.question, engine: String(c.engine).toLowerCase(), model: c.model || null, prompt: c.prompt || c.question, at: c.capturedAt, location: c.location || "unspecified (consumer app in the owner's browser; the assistant's own location guess is not recorded)", citedSources: [...new Set(srcs)], ourDomainCited: hit(srcs, own), nameMentioned: nameRe.test(c.answer || c.answerText || ""), file, browser: c.browser || null });
  }
  const groups = new Map();
  for (const r of runs) { const k = `${r.engine}|${normQuery(r.question)}`; (groups.get(k) || groups.set(k, { question: r.question, engine: r.engine, model: r.model, prompt: r.prompt, location: r.location, runs: [] }).get(k)).runs.push(r); }
  const rows = [];
  for (const g of groups.values()) {
    const last = g.runs.map((r) => r.at).sort().at(-1);
    rows.push(...rowsFromRuns(ctx, g.engine, g.model, [g], `${g.engine} answer captured in the owner's browser (${g.runs.length} capture(s))`, `${String(last).slice(0, 10)}T00:00:00.000Z`, g.runs[0].file, { capturedBy: "owner-supervised browser capture" }));
  }
  const answered = new Set(runs.map((r) => r.engine)), blocked = [];
  for (const b of blockedCaps) if (!answered.has(b.engine) && !blocked.some((x) => x.engine === b.engine)) blocked.push(b);
  return { rows, rejected, blocked, files: files.length };
}

// ---------- 3. Google AI Overviews inside the SERP captures ----------
export function fromSerp(ctx) {
  const serp = readStep(ctx, "serp"); if (serp?.status !== "ok") return [];
  const own = ctx.business.domain, nameRe = new RegExp(ctx.business.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const groups = new Map();
  for (const c of serp.captures.filter((c) => c.engine === "google" && c.aiOverview?.present)) {
    const k = `${normQuery(c.query)}|${c.locationLabel}`;
    const run = { at: c.capturedAt, citedSources: c.aiOverview.sources || [], ourDomainCited: hit(c.aiOverview.sources || [], own), nameMentioned: nameRe.test(`${c.aiOverview.text || ""} ${c.aiOverview.named || ""}`), file: c.file };
    (groups.get(k) || groups.set(k, { question: c.query, location: c.locationLabel, runs: [] }).get(k)).runs.push(run);
  }
  return [...groups.values()].flatMap((g) => rowsFromRuns(ctx, "google-ai-overview", "Google AI Overview (not versioned)", [g], "Google AI Overview captured in the browser (inside a SERP capture)", `${String(g.runs.map((r) => r.at).sort().at(-1)).slice(0, 10)}T00:00:00.000Z`, g.runs[0].file, { capturedBy: "owner-supervised browser capture", note: "sources are the domains the capture lists; an AI Overview that cites no domain counts as 0 citations" }));
}

export async function run(ctx, { gemini = false, dir = null } = {}) {
  const b = needBusiness(ctx);
  const out = { rows: [], gemini: { status: "not-run" }, owner: { files: 0, rejected: [], blocked: [] }, serpOverviews: 0 };
  if (gemini) throw new Usage(GEMINI_REFUSED);
  const owner = importOwner(ctx, dir || path.join(ctx.pewp, "captures", "ai"));
  out.rows.push(...owner.rows); out.owner = { files: owner.files, rejected: owner.rejected, blocked: owner.blocked };
  const ov = fromSerp(ctx); out.rows.push(...ov); out.serpOverviews = ov.length;
  if (!out.rows.length) { const m = "no AI answers yet: the main session asks the engines in the owner's browser (human pace, no sign-in by agents) with ai-prompt, ai-lock, ai-ask, ai-count and ai-import, or saves them into <pewp>/captures/ai/*.json (format in stages/research.md)"; writeBlocked(ctx, "ai-citations", m); throw new Blocked(m); }
  const instead = new Map();
  for (const r of out.rows) for (const d of r.citedSources) if (d !== b.domain) instead.set(d, (instead.get(d) || 0) + 1);
  return writeStep(ctx, "ai-citations", { ...out, citedInstead: [...instead].sort((a, c) => c[1] - a[1]).slice(0, 25).map(([domain, answers]) => ({ domain, answers })) });
}

await runCli(import.meta.url, "node research-ai.mjs <target> [--dir DIR] [--cwd DIR]", ["gemini"], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await run(ctx, { gemini: a.has("gemini"), dir: a.get("dir") });
  return `OK ai-citations: ${r.rows.length} rows (gemini: ${r.gemini.status}${r.gemini.stoppedBy ? ", stopped by " + r.gemini.stoppedBy : ""}; owner captures: ${r.owner.files} files, ${r.owner.rejected.length} rejected; AI Overviews in SERP captures: ${r.serpOverviews}) -> ${path.join(ctx.rdir, "ai-citations.json")}`;
});