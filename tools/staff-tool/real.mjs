// real.mjs: the only file of the sketch that reads this laptop. Read only. Node built-ins plus the board's own functions, by import.
// doc() returns null for a refusal (API.md: null gives 404). Exports (all take the host from the URL; a host that clientHostsOf does not list gives null / {status:404}):
//   hosts() -> [host]; rail() -> [...]; client(host) -> {...} | null; family(host,id) -> {items} | null;
//   run(host) -> Promise<{steps,dry,docs}> | null; doc(host,name) -> {status,type,body}
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CFG_FILE = process.env.STAFF_TOOL_CONFIG || path.join(path.dirname(fileURLToPath(import.meta.url)), "config.local.json");
const CFG = Object.assign({ repo: "", envFile: "", ledgers: {}, registers: {}, files: {} }, (() => { try { return JSON.parse(fs.readFileSync(CFG_FILE, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; } })());
const REPO = CFG.repo || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), S = REPO + "/skills/programmatic-enterprise-web-performance";
const U = (f) => pathToFileURL(S + "/scripts/" + f).href;
const { railOf, contractOf } = await import(U("board-app.mjs"));
const { readClient, clientHostsOf } = await import(U("board.mjs"));
const { stepsRun, gatherOf, detailOf, hidePaths } = await import(U("lib-board.mjs"));
const { runImport } = await import(U("run-import.mjs"));

const contract = contractOf(S);
const pipeline = JSON.parse(fs.readFileSync(S + "/pipeline.json", "utf8"));
const DRY_WORKSPACE = "00000000-0000-4000-8000-000000000000"; // a placeholder; --dry returns before any sink exists
const cutText = (s, n) => { s = hidePaths(String(s ?? "")); return s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "..." : s; };
const label = (id) => { const st = pipeline.steps.find((s) => s.id === id); return st ? String(st.what).split(/[:;(]/)[0].trim() : null; };

// host comes only from the board's own list, never from a typed string
export const hosts = () => clientHostsOf(S);
const known = (host) => hosts().includes(host) ? host : null;
const read = (host) => readClient({ skillDir: S, host, contract });

export function rail() {
  return railOf({ skillDir: S }).map((r) => {
    const c = read(r.host);
    return { host: r.host, name: r.name, score: { pct: r.pct, text: c.cov.score.text }, steps: { text: stepsRun(c.pewp, pipeline).text }, noData: r.noData };
  });
}

export function client(host) {
  if (!known(host)) return null;
  const c = read(host);
  const rows = c.cov.rows.map((r) => ({
    id: r.id, family: r.family, state: r.state,
    have: r.got?.count ?? 0, needs: r.needs ?? null,
    example: r.got?.example ? cutText(r.got.example, 160) : null,
    source: r.source ?? null,
    gather: { sentence: gatherOf(r), ...(contract.rows.find((x) => x.id === r.id)?.gather ?? { live: false, reason: "no gather rule" }) },
  }));
  return { host, name: c.business.name ?? host, score: c.cov.score, steps: stepsRun(c.pewp, pipeline), status: c.status, readOn: c.readOn, siteRoot: c.siteRoot ? true : false, rows };
}

export function family(host, id) {
  if (!known(host)) return null;
  const c = read(host);
  if (!c.cov.rows.some((r) => r.id === id)) return null;
  const items = detailOf({ pewp: c.pewp, contract, id, cov: c.cov });
  const hide = (v) => typeof v === "string" ? hidePaths(v) : Array.isArray(v) ? v.map(hide) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hide(x)])) : v;
  return hide(items);
}

const seoRun = (pewp) => { try { return JSON.parse(fs.readFileSync(path.join(pewp, "seo-run.json"), "utf8")); } catch { return null; } };

// a path stays inside the run folder: resolve it and compare against the folder
export function inside(pewp, name) {
  if (typeof name !== "string" || !name || name.includes("\0")) return null;
  const root = path.resolve(pewp), abs = path.resolve(root, name);
  return abs.startsWith(root + path.sep) ? abs : null;
}

const docNamesOf = (c) => {
  const names = new Set(), log = seoRun(c.pewp);
  for (const f of ["report.md", "report.json"]) if (fs.existsSync(path.join(c.pewp, f))) names.add(f);
  for (const s of log?.steps ?? []) for (const p of s.evidence ?? []) {
    const abs = inside(c.pewp, p);
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) names.add(path.relative(c.pewp, abs).split(path.sep).join("/"));
  }
  return [...names].sort();
};

export async function run(host) {
  if (!known(host)) return null;
  const c = read(host), log = seoRun(c.pewp), ids = new Set(pipeline.steps.map((s) => s.id));
  const steps = (log?.steps ?? []).filter((s) => ids.has(s.id)).map((s) => ({ id: s.id, label: label(s.id), state: s.state }));
  const dry = [];
  if (log) { try { await runImport({ argv: [c.pewp, "--workspace", DRY_WORKSPACE, "--dry"], pipeline, out: (l) => dry.push(hidePaths(l)), err: (l) => dry.push(hidePaths(l)) }); } catch (e) { dry.push("dry read failed: " + cutText(e.message, 120)); } }
  return { steps, dry, docs: docNamesOf(c).map((n) => hidePaths(n)) };
}

const TYPES = { ".md": "text/plain; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf", ".html": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8" };
export function doc(host, name) {
  const none = null; // serve.mjs answers 404 for null
  if (!known(host)) return none;
  const c = read(host), abs = inside(c.pewp, name);
  if (!abs || !docNamesOf(c).includes(String(name).replace(/\\/g, "/"))) return none;
  try { if (!fs.statSync(abs).isFile()) return none; return { status: 200, type: TYPES[path.extname(abs).toLowerCase()] ?? "application/octet-stream", body: fs.readFileSync(abs) }; } catch { return none; }
}

// set-up read (added by the head, 2026-12-06): business facts, the engine parts on or off, the report, the built site. Read only.
const P = await import(U("lib-position.mjs"));
const PARTS = P.loadParts(S + "/schemas/engine-parts.json");
const flat = (v) => typeof v === "string" ? v : typeof v === "number" ? String(v) : Array.isArray(v) ? v.map(flat).filter(Boolean).join(", ") : v && typeof v === "object" ? flat(v.name ?? v.city ?? v.label ?? v.value ?? v.summary ?? null) : null;
export function setup(host) {
  if (!known(host)) return null;
  const c = read(host), b = c.business || {};
  let pl = null, perr = null;
  try { const pf = P.readPositionFiles(c.pewp); pl = P.plan(pf.position, pf.switches, pipeline, PARTS); } catch (e) { perr = cutText(e.message, 160); }
  const places = (Array.isArray(b.locations) ? b.locations : []).map(flat).filter(Boolean).slice(0, 12);
  return {
    facts: Object.keys(b).length > 0 || !!(pl && pl.position === "given"), name: flat(b.name), domain: flat(b.domain), kind: flat(b.kind), industry: flat(b.industry),
    offer: cutText(flat(b.offer) || "", 320), audience: cutText(flat(b.audience) || "", 320), notOffer: cutText(flat(b.notOffer) || "", 320),
    phrases: (Array.isArray(b.vocabulary) ? b.vocabulary : []).map(flat).filter(Boolean).slice(0, 60), places,
    positionGiven: pl ? pl.position === "given" : false, notes: pl ? pl.notes : [], partsError: perr,
    parts: (pl ? pl.parts : []).map((p) => ({ id: p.id, label: (PARTS.find((x) => x.id === p.id) || {}).label || p.id, on: p.on, by: p.by, reason: p.reason ? cutText(p.reason, 200) : null })),
    report: c.report ? { writtenAt: flat(c.report.writtenAt), shortAnswer: cutText(flat(c.report.shortAnswer) || "", 420) } : null,
    site: c.siteRoot ? true : false,
  };
}


// ---------- v2 (head, 2026-12-06): site status, the client record, the starting-point numbers. Read only, except siteCheck (two public GETs, on a button).
const CL = REPO + "/clients";
const J = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const T = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const folderOf = (host) => { try { for (const d of fs.readdirSync(CL)) { const b = J(path.join(CL, d, "board.json")); if (b && b.host === host) return path.join(CL, d); } } catch { /* no folder */ } return null; };
const cells = (line) => line.split("|").slice(1, -1).map((c) => c.trim());
const plain = (s) => hidePaths(String(s ?? "")).replace(/`[^`]*`/g, "").replace(/\s*\((planning\/)?DECISIONS[^)]*\)|\s*\((owner\s+)?M\d+[^)]*\)|\s*\(log claims[^)]*\)/gi, "").replace(/\*\*/g, "").replace(/S5G \(the Google reader\)/g, "the Google reader").replace(/\s+([,.;)])/g, "$1").replace(/,\s*\)/g, ")").replace(/\(\s*\)/g, "").replace(/(;\s*){2,}/g, "; ").replace(/\s{2,}/g, " ").trim();
const sentence = (s) => { s = String(s || "").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
// "NOT STARTED. Needs: ..." -> head "Not started", rest "Needs: ..."
const headOf = (cell) => {
  const t = plain(cell), m = t.match(/^([A-Z][A-Z ,]*[A-Z])(?![a-z])/);
  const head = m ? m[1].replace(/[ ,]+$/, "") : (t.match(/^[^.:;(]{1,40}/) || [""])[0].trim();
  const rest = t.slice(m ? m[1].length : head.length).replace(/^[\s.:;,]+/, "");
  const tone = /^(DONE|LIVE)\b/i.test(head) && !/PAUSED|NOT/i.test(head) ? "ok" : /^(NOT |NONE|UNKNOWN|not applicable|planned|waiting)/i.test(head) ? "" : "short";
  return { head: sentence(head), rest: cutText(rest, 240), tone };
};
const mdDate = (f) => { try { return fs.statSync(f).mtime.toISOString().slice(0, 10); } catch { return null; } };
const countPages = (root) => { let n = 0, newest = 0; const walk = (d, depth) => { if (depth > 6 || n > 5000) return; let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of list) { const f = path.join(d, e.name); if (e.isDirectory()) { if (!/^(node_modules|\.git|_build)$/.test(e.name)) walk(f, depth + 1); } else if (/\.html?$/i.test(e.name)) { n++; try { const m = fs.statSync(f).mtimeMs; if (m > newest) newest = m; } catch { /* skip */ } } } }; walk(root, 0); return { pages: n, newest: newest ? new Date(newest).toISOString().slice(0, 10) : null }; };

const SITE_WORD = {
  none: ["No site of ours", ""], planned: ["Planned", ""], draft: ["Draft on this laptop", "short"], preview: ["Preview", "short"], live: ["Live", "ok"], outside: ["Live, not by our launch", "bad"],
};
function siteRead(host) {
  const dir = folderOf(host), c = read(host);
  const out = { record: !!dir, recordDate: null, oneLine: null, state: "none", preview: null, paused: false, built: null, sites: [], phases: [], waits: null, phaseNow: null };
  { const bl = dir ? J(path.join(dir, "board.local.json")) : null, root = c.siteRoot || (bl && bl.builtSite); if (root && fs.existsSync(root)) out.built = countPages(root); }
  let text = "";
  if (dir) {
    const sm = T(path.join(dir, "sites.md")) || "", st = T(path.join(dir, "status.md")) || "";
    text = sm + "\n" + st;
    out.recordDate = [mdDate(path.join(dir, "sites.md")), mdDate(path.join(dir, "status.md"))].filter(Boolean).sort().pop() || null;
    const one = st.match(/^\*\*One line[^*]*\*\*\s*(.+)$/m); if (one) out.oneLine = cutText(plain(one[1]), 420);
    for (const part of sm.split(/^## (?:\d+\.\s*)?(?:The site|Site)[^\n:]*:\s*/m).slice(1)) {
      const title = plain(part.split("\n")[0]), row = (k) => { const l = part.split("\n").find((x) => x.startsWith("| " + k)); return l ? cells(l)[1] : null; };
      const stt = row("Status"), dom = row("Domain"), pages = row("Pages");
      const url = ((stt || "") + " " + (dom || "")).match(/https:\/\/[a-z0-9-]+\.pages\.dev/i);
      out.sites.push({ title, status: stt ? headOf(stt) : null, statusText: stt ? cutText(plain(stt), 320) : null, domain: dom ? cutText(plain(dom), 200) : null, pages: pages ? cutText(plain(pages), 220) : null, preview: url ? url[0] : null });
    }
    const lines = st.split("\n"), i0 = lines.findIndex((l) => /^\|\s*Phase\s*\|/i.test(l));
    if (i0 >= 0) for (const l of lines.slice(i0 + 2)) { if (!l.startsWith("|")) break; const k = cells(l); if (k.length < 2) continue; const hd = headOf(k[1]); out.phases.push({ phase: plain(k[0]).replace(/\s*\(.*$/, ""), state: hd.head, tone: hd.tone, detail: hd.rest, waits: k[3] ? cutText(plain(k[3]).replace(/the [^,;]*?lead session \(Omnikom\)/i, "our team").replace(/\s*\((?:build step|see)[^)]*\)/gi, "").replace(/\bM\d+ work order/g, "the design work order"), 160) : "" }); }
    const open = out.phases.find((p) => p.tone !== "ok" && !/^not (applicable|run)/i.test(p.state));
    if (open) { out.phaseNow = open.phase; out.waits = open.waits && !/^nothing$/i.test(open.waits) ? open.waits : null; }
  }
  const first = out.sites[0] || null, any = out.sites.find((s) => s.preview) || null;
  const prev = (any && any.preview) || ((text.match(/https:\/\/[a-z0-9-]+\.pages\.dev/i) || [null])[0]);
  const launch = out.phases.find((p) => /^launch$/i.test(p.phase));
  const stText = (first && first.statusText) || "";
  if (/^LIVE OUTSIDE OUR PROCESS/i.test(out.oneLine || "")) out.state = "outside";
  else if ((launch && launch.tone === "ok") || (/^live\b/i.test(stText) && !/noindex|preview/i.test(stText.slice(0, 60)))) out.state = "live";
  else if (prev) out.state = "preview";
  else if (out.built && out.built.pages) out.state = "draft";
  else if (dir) out.state = "planned";
  out.preview = out.state === "preview" || out.state === "outside" || out.state === "live" ? prev : prev;
  out.paused = /PAUSED/.test(stText) || out.phases.some((p) => /PAUSED/.test(p.detail || ""));
  out.word = SITE_WORD[out.state][0]; out.tone = SITE_WORD[out.state][1];
  return out;
}
export function site(host) { return known(host) ? siteRead(host) : null; }

export function overview() {
  return railOf({ skillDir: S }).map((r) => {
    const c = read(r.host), s = siteRead(r.host), log = seoRun(c.pewp), by = {}, sr = stepsRun(c.pewp, pipeline);
    for (const x of log?.steps ?? []) by[x.state] = (by[x.state] || 0) + 1;
    return { host: r.host, name: r.name, pct: r.pct, noData: r.noData, atFloor: c.cov.score.atFloor, of: c.cov.score.of, steps: { n: sr.n ?? null, N: sr.N ?? null }, blocked: by.BLOCKED || 0, failed: by.FAILED || 0,
      facts: Object.keys(c.business || {}).length > 0 || fs.existsSync(path.join(c.pewp, "position.json")), report: c.report ? (String(flat(c.report.writtenAt) || "").slice(0, 10) || "yes") : null,
      site: { state: s.state, word: s.word, tone: s.tone, preview: s.preview, paused: s.paused, record: s.record }, waits: s.waits, phaseNow: s.phaseNow };
  });
}

// two public GETs, asked for by a button: the recorded preview address and the client's own domain. Nothing is stored.
const checked = new Map();
async function look(what, url) {
  const r = { what, url, at: new Date().toISOString(), answers: false, code: null, hidden: null, namesUs: null, endedAt: null, error: null };
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(9000), headers: { "user-agent": "Mozilla/5.0 (compatible; site-status-check)", accept: "text/html" } });
    const body = (await res.text()).slice(0, 600000);
    r.code = res.status; r.answers = res.ok; r.endedAt = new URL(res.url).host;
    r.hidden = /noindex/i.test(res.headers.get("x-robots-tag") || "") || /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(body);
    r.namesUs = /powered by[\s\S]{0,300}omnikom/i.test(body);
  } catch (e) { r.error = /timeout|aborted/i.test(String(e && e.name) + String(e && e.message)) ? "No answer in 9 seconds" : "Could not connect"; }
  return r;
}
export async function siteCheck(host) {
  if (!known(host)) return null;
  const hit = checked.get(host); if (hit && Date.now() - hit.t < 600000) return hit.v;
  const s = siteRead(host), jobs = [];
  if (s.preview && /^https:\/\/[a-z0-9-]+\.pages\.dev$/i.test(s.preview)) jobs.push(look("Preview address", s.preview + "/"));
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)) jobs.push(look("Client's domain", "https://" + host + "/"));
  const v = { checks: await Promise.all(jobs) }; checked.set(host, { t: Date.now(), v }); return v;
}

// the numbers we hold for a client, by date. Before go-live they are the starting point.
export function perf(host) {
  if (!known(host)) return null;
  const c = read(host), p = c.pewp;
  const num = (x) => x && typeof x === "object" ? num(x.value) : (typeof x === "number" && isFinite(x) ? x : null);
  const dated = (dir, re) => { try { return fs.readdirSync(path.join(p, dir)).filter((x) => re.test(x)).sort(); } catch { return []; } };
  const speed = dated("psi", /^\d{4}-\d{2}-\d{2}\.json$/).map((f) => { const d = J(path.join(p, "psi", f)), pg = d?.pages ?? [], m = pg.find((x) => x.strategy === "mobile"), k = pg.find((x) => x.strategy === "desktop"); const sc = (x) => { const v = num(x?.performance); return v == null ? null : Math.round(v <= 1 ? v * 100 : v); }; return { date: f.slice(0, 10), mobile: sc(m), desktop: sc(k), lcp: num(m?.lcpMs) }; }).filter((x) => x.mobile != null || x.desktop != null);
  const maps = [], reviews = [];
  for (const d of dated("local", /^\d{4}-\d{2}-\d{2}$/)) {
    const g = J(path.join(p, "local", d, "grid.json")), pts = g?.points ?? [];
    if (pts.length) { const pos = pts.map((x) => num(x.position)); maps.push({ date: d, points: pts.length, first3: pos.filter((v) => v != null && v <= 3).length, found: pos.filter((v) => v != null).length, searches: new Set(pts.map((x) => x.query)).size }); }
    const rv = J(path.join(p, "local", d, "reviews.json")), row = (rv?.rows ?? []).find((x) => num(x.ourReviews) != null || num(x.ourRating) != null);
    if (row) reviews.push({ date: d, count: num(row.ourReviews), rating: num(row.ourRating) });
  }
  const aiF = J(path.join(p, "research", "ai-answers.json")), byDay = {};
  for (const r of aiF?.rows ?? []) { if (r.status && r.status !== "ok") continue; const d = String(r.capturedAt || "").slice(0, 10); if (!/^\d{4}-/.test(d)) continue; const b = byDay[d] = byDay[d] || { date: d, asked: 0, named: 0 }; b.asked++; if (r.named) b.named++; }
  const ai = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date));
  const aiSum = aiF?.summary ? { asked: num(aiF.summary.questions), named: num(aiF.summary.namedAnswers), engines: (aiF.summary.engines ?? []).filter((e) => e.status === "ok").map((e) => e.engine), blocked: (aiF.summary.engines ?? []).filter((e) => e.status !== "ok").map((e) => e.engine) } : null;
  const serp = J(path.join(p, "research", "serp.json")), gsc = J(path.join(p, "research", "gsc.json"));
  const reads = dated("measure", /^\d{4}-\d{2}-\d{2}$/).map((d0) => { const s0 = J(path.join(p, "measure", d0, "summary.json")), parts = (s0 && s0.parts) || {}, ids = Object.keys(parts); return { date: d0, of: ids.length, got: ids.filter((k) => parts[k] && parts[k].status !== "BLOCKED"), missing: ids.filter((k) => !parts[k] || parts[k].status === "BLOCKED").map((k) => ({ id: k, why: cutText(flat(parts[k] && parts[k].reason) || "", 160) })) }; });
  const after = reads.map((x) => x.date);
  const newest = reads.length ? reads[reads.length - 1].date : null, gm = newest ? J(path.join(p, "measure", newest, "gsc.json")) : null;
  const t4 = (x, w) => ({ start: (w && w.start) || null, end: (w && w.end) || null, clicks: num(x && x.clicks), shown: num(x && x.impressions), position: num(x && x.position) });
  const rowsOf = (a, n) => (Array.isArray(a) ? a : []).slice().sort((x, y) => (num(y.clicks) || 0) - (num(x.clicks) || 0) || (num(y.impressions) || 0) - (num(x.impressions) || 0)).slice(0, n).map((x) => ({ key: cutText(String((x.keys || [])[0] || ""), 110), clicks: num(x.clicks), shown: num(x.impressions), position: num(x.position) }));
  const gt = gm && gm.tables && gm.tables.current ? gm.tables.current : {};
  const searchRead = gm && gm.status === "ok" && gm.totals ? { date: newest, cur: t4(gm.totals.current, gm.windows && gm.windows.current), prev: t4(gm.totals.previous, gm.windows && gm.windows.previous), phrases: rowsOf(gt.query, 8), pages: rowsOf(gt.page, 5), nPhrases: (gt.query || []).length, nPages: (gt.page || []).length } : null;
  return { speed, maps, reviews, ai, aiSum, search: { pagesSaved: Array.isArray(serp?.captures) ? serp.captures.length : null, console: gsc ? (gsc.status === "ok" ? "connected" : "not connected") : "never asked" }, after, reads, searchRead, measureSetUp: fs.existsSync(path.join(p, "measure", "config.json")), hasRun: fs.existsSync(p) };
}
