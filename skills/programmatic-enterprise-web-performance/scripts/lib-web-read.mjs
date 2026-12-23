// lib-web-read.mjs: one web search by Claude's own WebSearch tool, for any step, with no person (WEB-READ slice 1).
// Only the list of links in the tool's own result is evidence: kept raw with the date and the exact query. The words around it are a model's and are read by nothing.
// The query in the tool call must be the one asked, letter for letter (and the domain limit the one asked): else it is asked once more, then "refused".
// It is not a search engine's results page: n is the order in the tool's list and is never a rank. The words for a sheet: "web search, <date>".
// The session has WebSearch and nothing else (no MCP, no Chrome), an empty folder, no API key.
//   webRead({ query, allowedDomains, cacheDir, now, run }) -> { status: "ok" | "refused" | "no-answer", query, askedAt, fromCache, links: [{ n, url, title }], rawFile, why }
//   webReadAll(rows, { cacheDir, now, run, max }) -> one result per row, in the order asked; 6 at a time, at most 60 searches. rows: a query, or { query, allowedDomains }.
// Test seam: run(prompt, opts) -> { code, stdout, stderr, timedOut } stands in for the command (lib-model.mjs io).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ask, modelRow } from "./lib-model.mjs";

export const AT_ONCE = 6, MAX_SEARCHES = 60, CACHE_DAYS = 14, TRIES = 2;
const TIMEOUT_MS = 150_000, DAY = 86_400_000;
const SYSTEM = "You run one web search. Call WebSearch exactly once with the query given, word for word, and nothing else. Then answer with the single word DONE.";
const SECRET_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_B64|_JSON)/i;

const domainsOf = (d) => [...new Set((d || []).map((x) => String(x).toLowerCase()))].sort();
export const keyOf = (query, allowedDomains) => createHash("sha256").update(query + "\n" + domainsOf(allowedDomains).join(",")).digest("hex").slice(0, 16);
const msOf = (now) => { const v = typeof now === "function" ? now() : now; const t = v === undefined || v === null ? Date.now() : new Date(v).getTime(); return Number.isFinite(t) ? t : Date.now(); };
const isWeb = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
const numbered = (list) => list.map((x, i) => ({ n: i + 1, url: x?.url, title: typeof x?.title === "string" ? x.title : "" })).filter((x) => isWeb(x.url));

function row() {
  const file = process.env.PEWP_MODELS_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schemas", "models.json");
  try { return modelRow(JSON.parse(fs.readFileSync(file, "utf8")), "web-read"); } catch { return null; }
}

function cached(cacheDir, key, now) {
  let names; try { names = fs.readdirSync(cacheDir).filter((f) => f.startsWith(key + "-") && f.endsWith(".json")).sort().reverse(); } catch { return null; }
  for (const f of names) {
    const file = path.join(cacheDir, f);
    try { const j = JSON.parse(fs.readFileSync(file, "utf8")), age = now - Date.parse(j.askedAt); if (age < CACHE_DAYS * DAY && Array.isArray(j.links) && j.links.length) return { file, j }; } catch { /* a broken file is asked again */ }
  }
  return null;
}

// one run of the command -> { links, input, list } | { refused: why } | { none: why }
async function askOnce(query, domains, model, run) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^CLAUDE/i.test(k) || !SECRET_NAME.test(k)));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-web-read-"));
  let r;
  try {
    r = await ask({ prompt: "Query: " + query + (domains.length ? "\nSearch only these domains: " + domains.join(", ") : ""), ...model, tools: ["WebSearch"], restricted: true, stream: true, noChrome: true, settingSources: "", systemPrompt: SYSTEM + (domains.length ? " Pass the domains given as allowed_domains." : " Set no domain limit."), cwd, env, timeoutMs: TIMEOUT_MS, io: run });
  } finally { try { fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the folder is empty and in the temp folder */ } }
  const blocks = (type) => (r.events || []).filter((e) => e.type === type).flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content.map((c) => ({ e, c })) : []));
  const calls = blocks("assistant").map((x) => x.c).filter((c) => c.type === "tool_use" && c.name === "WebSearch");
  if (!calls.length) return { none: "no search was run" + (r.state === "ok" ? "" : " (" + (r.kind || r.state) + (r.said ? ": " + r.said : "") + ")") };
  const other = calls.find((c) => c.input?.query !== query || domainsOf(c.input?.allowed_domains).join() !== domains.join() || c.input?.blocked_domains?.length);
  if (other) return { refused: "the search asked was not the one ordered: " + JSON.stringify(other.input).slice(0, 200) };
  for (const { e, c } of blocks("user")) {
    if (c.type !== "tool_result" || c.tool_use_id !== calls[0].id) continue;
    if (c.is_error) return { none: "the search tool said: " + String(typeof c.content === "string" ? c.content : JSON.stringify(c.content)).slice(0, 300) };
    const list = (e.tool_use_result?.results || []).flatMap((x) => (Array.isArray(x?.content) ? x.content : []));
    const links = numbered(list);
    return links.length ? { links, input: calls[0].input, list: list.map((x) => ({ title: x?.title, url: x?.url })) } : { none: "the search returned no links" };
  }
  return { none: "the search gave no result" + (r.state === "ok" ? "" : " (" + (r.kind || r.state) + ")") };
}

export async function webRead({ query, allowedDomains, cacheDir, now, run, budget } = {}) {
  const t = msOf(now), askedAt = new Date(t).toISOString(), domains = domainsOf(allowedDomains);
  const out = (status, extra = {}) => ({ status, query, askedAt, fromCache: false, links: [], rawFile: null, why: null, ...extra });
  if (typeof query !== "string" || !query.trim() || /[\r\n]/.test(query)) return out("no-answer", { why: "no query" });
  const key = keyOf(query, domains), hit = cacheDir ? cached(cacheDir, key, t) : null;
  if (hit) return out("ok", { askedAt: hit.j.askedAt, fromCache: true, links: numbered(hit.j.links), rawFile: hit.file });
  const model = row();
  if (!model) return out("no-answer", { why: "no web-read row in schemas/models.json" });
  let refused = null;
  for (let n = 0; n < TRIES; n++) {
    if (budget && budget.left < 1) return refused ? out("refused", { why: refused }) : out("no-answer", { why: "not asked: the run's " + budget.max + " searches are used up" });
    if (budget) budget.left--;
    let a; try { a = await askOnce(query, domains, model, run); } catch (e) { a = { none: "the command failed: " + String(e?.message || e).slice(0, 200) }; }
    if (a.refused) { refused = a.refused; continue; }
    if (a.none) return out("no-answer", { why: a.none });
    let rawFile = null;
    if (cacheDir) {
      fs.mkdirSync(cacheDir, { recursive: true });
      rawFile = path.join(cacheDir, key + "-" + askedAt.replace(/\D/g, "").slice(0, 14) + ".json");
      fs.writeFileSync(rawFile, JSON.stringify({ query, allowedDomains: domains, askedAt, tool: "WebSearch", model: model.model, input: a.input, links: a.list }, null, 1));
    }
    return out("ok", { links: a.links, rawFile });
  }
  return out("refused", { why: refused });
}

export async function webReadAll(rows, opts = {}) {
  const max = Math.max(0, Math.min(MAX_SEARCHES, opts.max ?? MAX_SEARCHES)), budget = { left: max, max }, seen = new Map();
  const list = (rows || []).map((r) => (typeof r === "string" ? { query: r } : r)), out = new Array(list.length);
  let next = 0;
  const lane = async () => {
    while (next < list.length) {
      const i = next++, x = list[i], key = keyOf(String(x.query), x.allowedDomains);
      if (!seen.has(key)) seen.set(key, webRead({ cacheDir: opts.cacheDir, now: opts.now, run: opts.run, query: x.query, allowedDomains: x.allowedDomains, budget }));
      out[i] = await seen.get(key);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, lane));
  return out;
}
