// board.mjs: the client board (CLIENT-BOARD). Reads clients/<slug>/ and site-checks/<host>/.pewp and writes ONE self-contained HTML:
// an index of clients, then one profile per client: what we are not collecting, the condition, then each data family with real titles.
// Reads only: it never writes to a .pewp or a client folder. The output goes where --out says (default: site-checks/_board/, which is git-ignored).
// Usage: node board.mjs [--root <skill dir>] [--clients <records dir>] [--out <file>] [--only <host part>]   Prints the HTML path.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceRoot, runFolderOf } from "./lib-home.mjs";
import { isMain } from "./lib-main.mjs";
import { LATER_LABEL } from "./lib-next-step.mjs";
import { buildCoverage, reviewSubjects, hidePaths, readJson, servicesOf, demandOf, topPhrases, slug } from "./lib-board.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const esc = (s) => String(hidePaths(s ?? "")).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n) => (Number.isFinite(n) ? n.toLocaleString("en-US") : "");
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
export const lc = (s) => String(s ?? "").toLowerCase();

// The client folder of a host: the one whose profile title starts with the business name, else whose name starts the host's first label.
// First: the folder whose board.json "host" is this host (lowercase, no leading www.). Never TEMPLATE, test or a name starting with "_".
const nh = (h) => lc(h).replace(/^www\./, "");
const skipDir = (d) => lc(d) === "template" || lc(d) === "test" || d.startsWith("_");
// The records: clientsDir is a folder of record folders (--clients, the tests) or a Map slug -> record folder (the default, below).
export const recDir = (clientsDir, slugName) => (clientsDir instanceof Map ? clientsDir.get(slugName) : path.join(clientsDir, slugName));
const dirsOf = (clientsDir) => { if (clientsDir instanceof Map) return [...clientsDir.keys()]; try { return fs.readdirSync(clientsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; } };
const hostOfBoard = (clientsDir, d) => { const h = readJson(path.join(recDir(clientsDir, d), "board.json"))?.host; return typeof h === "string" && h.trim() ? nh(h.trim()) : null; };
export function clientFolder(clientsDir, host, name) {
  const dirs = dirsOf(clientsDir); if (!dirs.length) return null;
  const byHost = dirs.find((d) => !skipDir(d) && hostOfBoard(clientsDir, d) === nh(host)); if (byHost) return byHost;
  const title = (d) => { try { return /^#\s*(.+)/m.exec(fs.readFileSync(path.join(recDir(clientsDir, d), "profile.md"), "utf8"))?.[1] ?? ""; } catch { return ""; } };
  const label = lc(host).split(".")[0];
  return dirs.find((d) => name && lc(title(d)).startsWith(lc(name))) ?? dirs.find((d) => d.length > 2 && label.startsWith(lc(d)) && d !== "test") ?? null;
}
// The default records list: every <workspace>/clients/*/record/<slug> folder (the workspace is found as lib-home.mjs finds it). None = BLOCKED, exit 3, never an empty board.
export class NoRecordsError extends Error { constructor(msg) { super(msg); this.name = "NoRecordsError"; this.exitCode = 3; } }
export function defaultRecords(env = process.env) {
  const ws = workspaceRoot(env), base = ws ? path.join(ws, "clients") : null, map = new Map();
  if (base) for (const c of dirsOf(base)) for (const s of dirsOf(path.join(base, c, "record"))) if (!skipDir(s) && !map.has(s)) map.set(s, path.join(base, c, "record", s));
  if (!map.size) throw new NoRecordsError("BLOCKED: no client records folder (" + (base ? base + "/<client folder>/record/<slug>" : "no workspace found") + ") | unblocks: run from the workspace or pass --clients");
  return map;
}
// Every client host: the union of the hosts with a .pewp and the hosts named in clients/*/board.json, each once, sorted. One list for the board and the app.
export function clientHostsOf(skillDir, clientsDir = defaultRecords()) {
  const sc = path.join(skillDir, "site-checks"), out = new Set();
  try { for (const d of fs.readdirSync(sc, { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith("_") && fs.existsSync(path.join(sc, d.name, ".pewp"))) out.add(d.name); } catch { /* no site-checks */ }
  // JOB-13 A12b2: a run home under <workspace>/clients/*/site-checks/<host> lists its host too (no workspace: as today)
  const ws = workspaceRoot();
  if (ws) for (const c of dirsOf(path.join(ws, "clients"))) { const csc = path.join(ws, "clients", c, "site-checks"); for (const d of dirsOf(csc)) if (!d.startsWith("_") && fs.existsSync(path.join(csc, d, ".pewp"))) out.add(d); }
  for (const d of dirsOf(clientsDir)) { const h = skipDir(d) ? null : hostOfBoard(clientsDir, d); if (h) out.add(h); }
  return [...out].sort();
}
const builtSiteOf = (clientsDir, folder) => { const j = folder ? readJson(path.join(recDir(clientsDir, folder), "board.local.json")) : null; return j?.builtSite && fs.existsSync(j.builtSite) ? j.builtSite : null; };

// board.json beside the record (committed): rows -> {applies:false, why, source} | {applies:"unknown", why} | {reading:"national"}; the ids of the facts.md rows (F-...) are what a NOT APPLICABLE source may name
export function clientRulesOf(clientsDir, folder) {
  const bj = folder ? readJson(path.join(recDir(clientsDir, folder), "board.json")) : null;
  if (!bj || typeof bj.rows !== "object" || !bj.rows) return null;
  let facts = ""; try { facts = fs.readFileSync(path.join(recDir(clientsDir, folder), "facts.md"), "utf8"); } catch { /* no facts file: no fact ids */ }
  const factIds = new Set(facts.split("\n").map((l) => /^\|\s*(F-[A-Z0-9-]+)/.exec(l)?.[1]).filter(Boolean));
  return { rows: bj.rows, factIds };
}
export function readClient({ skillDir, clientsDir, host, contract }) {
  // BOARD-HOME: a run in a client home (<workspace>/clients/*/site-checks/<host>) is read from there; two homes (HomeError) or none keep the repo path
  let home = null; try { const f = runFolderOf("https://" + host); if (f.home === "client") home = f.pewp; } catch { /* two homes: today's path */ }
  const pewp = home ?? path.join(skillDir, "site-checks", host, ".pewp");
  const { business, services } = servicesOf(pewp);
  const folder = clientFolder(clientsDir, host, business.name), siteRoot = builtSiteOf(clientsDir, folder);
  const cov = buildCoverage({ pewp, contract, siteRoot, client: clientRulesOf(clientsDir, folder) });
  const J = (f) => readJson(path.join(pewp, f));
  const report = J("report.json");
  const status = folder ? (() => { try { return /\*\*One line[^*]*\*\*\s*(.+)/.exec(fs.readFileSync(path.join(recDir(clientsDir, folder), "status.md"), "utf8"))?.[1] ?? null; } catch { return null; } })() : null;
  const dates = ["research/seeds.json", "research/autocomplete.json", "research/serp.json", "research/trends.json", "research/ads.json"].map((f) => J(f)?.generatedAt).filter(Boolean).sort();
  return { host, pewp, business, services, cov, report, status, siteRoot, readOn: dates.length ? dates[dates.length - 1].slice(0, 10) : null, J, folder };
}

// ---- sections: real titles and names from the files
const table = (head, rows, cls = "") => rows.length ? "<table" + (cls ? ' class="' + cls + '"' : "") + "><thead><tr>" + head.map((h) => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" +
  rows.map((r) => "<tr>" + r.map((c, i) => '<td data-label="' + esc(head[i]) + '">' + (c && c.html ? c.html : esc(c)) + "</td>").join("") + "</tr>").join("") + "</tbody></table>" : "";
export const SECTION = {
  demand: (c) => { const d = demandOf(c.pewp, c.services); return table(["Service", "Phrases", "Needed", "Top searcher phrases"], c.services.map((s) => [s, num(d.per[s].length), "10", topPhrases(d.per[s], 5).join("; ") || "none"])); },
  trends: (c) => table(["Service", "State rank", "Metro rank", "Period"], (c.J("research/trends.json")?.rows ?? []).map((r) => [r.service, r.stateRank + " of " + r.statesCount, r.metroRank + " of " + r.metrosCount, r.period])),
  serp: (c) => table(["Search", "Location read", "Top results"], (c.J("research/serp.json")?.captures ?? []).slice(0, 8).map((x) => [x.query, x.location?.localized ? "localized" : "not localized (" + (x.location?.footer ?? "?") + ")", (x.organic ?? []).slice(0, 3).map((o) => o.title).join(" | ")])),
  bing: (c) => table(["Keyword", "Bing volume"], (c.J("research/bing.json")?.keywords ?? []).filter((k) => k.volume?.value != null).sort((a, b) => b.volume.value - a.volume.value).slice(0, 10).map((k) => [k.query, num(k.volume.value)])),
  maps: (c) => { const base = path.join(c.pewp, "local"), dir = fs.existsSync(base) ? fs.readdirSync(base).filter((f) => /^\d{4}-/.test(f)).sort().pop() : null; const g = dir ? readJson(path.join(base, dir, "grid.json")) : null;
    const rows = (g?.solv ?? []).map((s) => [s.query, s.city, s.localizedPoints + " of " + s.plannedPoints, s.pointsIn3Pack]);
    return rows.length ? "<p class=\"note\">" + esc(LATER_LABEL) + "</p>" + table(["Search", "City", "Points read", "Points in the top 3"], rows) : ""; },
  competitors: (c) => table(["Competitor", "Site", "Closeness"], (c.J("approved/competitors.json")?.rows ?? []).slice(0, 15).map((r) => [r.name, r.domain ?? "none", r.closeness ?? ""])),
  reviews: (c) => table(["Subject", "Sites listed", "Reviews", "Rating"], reviewSubjects(c.J("research/reputation.json")).map((s) => [s.subject, s.notReadable && !s.sitesChecked ? s.notReadable + " not readable" : s.sitesListed + " of " + s.sitesChecked, s.totalReviews ?? "", s.weightedRating ?? "none"])),
  ai: (c) => { const o = c.J("research/ai-oneshot.json"); return table(["Assistant", "Status", "Answers counted", "Business listed"], (o?.engines ?? []).map((e) => [e.engine, e.status, e.counted ?? "", e.listed ?? ""])) + (o?.instead?.length ? "<p class=\"note\">Named instead: " + esc(o.instead.slice(0, 5).map((x) => x.name + " (" + x.count + ")").join(", ")) + "</p>" : ""); },
  ads: (c) => table(["Advertiser", "Libraries read", "Running", "Ads"], (c.J("research/ads.json")?.summary?.advertisers ?? []).slice(0, 12).map((a) => [a.advertiser, a.librariesRead?.join(", ") || "none", a.running == null ? "not known" : a.running ? "yes" : "no", a.adCount ?? ""])),
  index: (c) => table(["Engine", "Pages counted", "Read on"], (c.J("research/index.json")?.rows ?? []).map((r) => [r.engine, r.countText ?? r.resultCount, String(r.capturedAt ?? "").slice(0, 10)])),
  social: (c) => table(["Platform", "Profile", "Status"], (c.J("research/social.json")?.rows ?? []).map((r) => [r.platform, r.handle ?? r.profileUrl ?? "", r.status + (r.blocked ? ": " + r.blocked : "")])),
  speed: (c) => { const d = fs.existsSync(path.join(c.pewp, "psi")) ? fs.readdirSync(path.join(c.pewp, "psi")).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().pop() : null; const ps = d ? readJson(path.join(c.pewp, "psi", d)) : null;
    return table(["Page", "Device", "Score", "Main content shows (s)"], (ps?.pages ?? []).map((p) => [p.url, p.strategy, p.performance, (p.lcpMs / 1000).toFixed(1)])); },
  authority: (c) => table(["Domain", "In the link data", "Links to competitors"], (c.J("authority.json")?.results ?? []).slice(0, 10).map((r) => [r.domain, r.inGraph === false ? "no" : "yes", r.linksToCompetitors ?? ""])),
  "site-phrases": (c) => table(["Service", "Result"], (c.cov.rows.find((r) => r.id === "site-phrases").got.perService ?? []).map((r) => [r.s, r.none ? "no page found" : r.hit + " of 10 phrases in title, H1 or H2"])),
};

// one accent means "short" (GAP, NOT COLLECTED); OK stays neutral; CANNOT CHECK and NOT BUILT get a neutral hollow mark. The word is always shown.
const stateHtml = (s) => '<span class="state ' + (s === "GAP" || s === "NOT COLLECTED" || s === "UNKNOWN" ? "s-short" : s === "OK" ? "s-ok" : s === "NOT APPLICABLE" ? "s-na" : "s-cc") + '">' + esc(s) + "</span>";
// the gap list follows the pipeline's order, demand first: pipeline.json is read from the skill folder the board is run on
let ORDER = {};
const rank = (r) => (r.id === "demand" ? -1 : Math.min(999, ...(r.fixedBy ?? []).map((id) => ORDER[id] ?? 999)));
const short = (c) => c.cov.rows.filter((r) => !["OK", "NOT BUILT", "NOT APPLICABLE"].includes(r.state));

function profileHtml(c) {
  const name = c.business.name ?? c.host, rows = c.cov.rows, gaps = short(c).sort((a, b) => rank(a) - rank(b) || a.n - b.n);
  const ledger = (gaps.length ? "<div class=\"row first\"><p class=\"first\">" + esc(c.cov.firstBreak) + "</p></div>" : "") + gaps.map((r) => "<div class=\"row\"><div class=\"fam\">" + esc(cap(r.family)) + stateHtml(r.state) + "</div><div><b>Got</b> " + esc(r.got.count == null ? "nothing. " + cap(r.detail) : r.short) + (r.got.example ? ". For example: " + esc(r.got.example) : "") + "</div><div><b>Needs</b> " + esc(r.needs) + "</div><div class=\"src\">" + esc(r.source) + "<span class=\"fix\">Fixed by: " + esc((r.fixedBy ?? []).join(", ")) + "</span></div></div>").join("");
  const q = c.report?.questions ?? [];
  const cond = c.report ? "<p>" + esc(c.report.shortAnswer) + "</p><ol>" + q.map((x) => "<li><b>" + esc(x.q) + "</b> " + esc(x.status) + (x.problems?.length ? "<ul>" + x.problems.map((p) => "<li>" + esc(p) + "</li>").join("") + "</ul>" : "") + "</li>").join("") + "</ol>"
    : "<p>No audit report has been written for this client yet.</p>" + (c.status ? "<p>" + esc(c.status) + "</p>" : "");
  const secs = rows.map((r) => "<section class=\"fam-sec\" id=\"" + slug(c.host) + "-" + r.id + "\"><h3>" + r.n + ". " + esc(cap(r.family)) + " " + stateHtml(r.state) + "</h3><p class=\"muted\">" + esc(r.detail || "") + (r.got.example ? " Example: " + esc(r.got.example) + "." : "") + (r.note ? " Note: " + esc(r.note) + "." : "") + " Source: " + esc(r.source) + "</p>" +
    (["NOT COLLECTED", "NOT BUILT", "NOT APPLICABLE", "UNKNOWN"].includes(r.state) ? "" : (SECTION[r.id]?.(c) ?? "")) + "</section>").join("");
  return "<article id=\"" + slug(c.host) + "\"><p class=\"crumb\"><a href=\"#index\">Clients</a> / " + esc(name) + "</p><h1>" + esc(name) + "</h1><p class=\"meta\">" + esc(c.host) + (c.readOn ? ", data read " + esc(c.readOn) : "") + ", " + gaps.length + " of " + c.cov.score.of + " families short</p>" +
    "<h2>What we are not collecting</h2>" + (ledger ? "<div class=\"ledger\">" + ledger + "</div>" : "<p class=\"first\">" + esc(c.cov.firstBreak) + "</p><p>Every family meets its floor.</p>") + "<h2>Condition</h2>" + cond + "<h2>Data, family by family</h2>" + secs + "</article>";
}

export function renderBoard(clients) {
  const fams = clients[0]?.cov.rows.map((r) => r.family) ?? [];
  const idx = "<section id=\"index\"><h1>Client profiles</h1><p class=\"meta\">Built from the files on this laptop. A floor is set in client-board-contract.json; a gap is a count under its floor, and NOT COLLECTED means there is no file.</p>" +
    "<div class=\"ledger\">" + clients.map((c) => "<div class=\"row idx\"><div class=\"fam\"><a href=\"#" + slug(c.host) + "\">" + esc(c.business.name ?? c.host) + "</a><span class=\"muted\">" + esc(c.host) + "</span></div><div>" + short(c).length + " of " + c.cov.score.of + " families short</div><div class=\"wide\">" + esc(c.cov.firstBreak) + "</div></div>").join("") + "</div>" +
    "<h2>Every family, every client</h2>" + table(["Family", ...clients.map((c) => c.business.name ?? c.host)], fams.map((f, i) => [cap(f), ...clients.map((c) => ({ html: stateHtml(c.cov.rows[i].state) }))])) + "</section>";
  const css = ":root{--ink:#111;--ink2:#444;--mute:#6b6b6b;--line:#d9d9d9;--band:#f5f5f3;--accent:#b3261e}*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,'Segoe UI',sans-serif;color:var(--ink);background:#fff}" +
    "main{max-width:1080px;margin:0 auto;padding:32px 24px 64px}h1{font-size:28px;line-height:1.2;margin:0 0 8px;font-weight:600}h2{font-size:20px;margin:48px 0 16px;font-weight:600}h3{font-size:16px;margin:32px 0 8px;font-weight:600}" +
    "article,#index{padding-top:16px;margin-bottom:64px;border-top:1px solid var(--line)}#index{border-top:0}a{color:var(--ink);text-decoration:underline}.crumb,.meta,.muted,.src,.note{overflow-wrap:anywhere;font-size:14px;color:var(--mute);margin:0 0 8px}.meta{color:var(--ink2);margin-bottom:16px}.first{margin:16px 0;padding-left:16px;border-left:4px solid var(--accent);color:var(--ink)}" +
    ".ledger .row{display:grid;grid-template-columns:200px 1.3fr 1fr 224px;gap:16px;padding:16px 0;border-bottom:1px solid var(--line)}.ledger .row.idx{grid-template-columns:240px 200px 1fr}.fam{font-weight:600;display:flex;flex-direction:column}.state{font-size:14px;font-weight:600;color:var(--ink2)}.state:before{content:'';display:inline-block;width:8px;height:8px;margin-right:8px;box-sizing:border-box}.s-short{color:var(--accent)}.s-short:before{background:var(--accent)}.s-ok{font-weight:400;color:var(--mute)}.s-ok:before{display:none}.s-cc{font-style:italic}.s-cc:before{border:1px solid var(--ink2)}.s-na{font-weight:400;color:var(--mute)}.s-na:before{border:1px solid var(--mute)}.row.first{grid-template-columns:1fr}.row.first .first{margin:0}.fix{display:block;margin-top:4px;color:var(--ink2)}.fam .muted{font-weight:400}" +
    "table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 16px}th{text-align:left;font-weight:600;color:var(--ink2);border-bottom:1px solid var(--ink);padding:8px 16px 8px 0}td{padding:8px 16px 8px 0;border-bottom:1px solid var(--line);vertical-align:top;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}" +
    "@media(max-width:700px){main{padding:24px 16px 48px}.ledger .row,.ledger .row.idx{grid-template-columns:1fr;gap:8px}thead{display:none}tr{display:block;padding:8px 0;border-bottom:1px solid var(--line)}td{display:block;border:0;padding:4px 0}td:before{content:attr(data-label) ': ';color:var(--mute)}td:first-child{font-weight:600;padding-top:0}td:first-child:before{content:none}}";
  return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Client board</title><style>" + css + "</style></head><body><main>" + idx + clients.map(profileHtml).join("") + "</main></body></html>\n";
}

export function buildBoard({ skillDir = path.resolve(here, ".."), clientsDir = defaultRecords(), only = null, contract = readJson(path.join(here, "client-board-contract.json")) } = {}) {
  try { ORDER = Object.fromEntries((readJson(path.join(skillDir, "pipeline.json"))?.steps ?? []).map((s, i) => [s.id, i])); } catch { ORDER = {}; }
  if (!fs.existsSync(path.join(skillDir, "site-checks"))) throw new Error("no site-checks folder in " + path.basename(skillDir));
  const hosts = clientHostsOf(skillDir, clientsDir).filter((h) => !only || h.includes(only));
  return renderBoard(hosts.map((host) => readClient({ skillDir, clientsDir, host, contract })));
}

if (isMain(import.meta.url)) {
  const A = process.argv.slice(2), opt = (k) => (A.includes(k) ? A[A.indexOf(k) + 1] : null);
  if (A.includes("--help")) { console.log("usage: node board.mjs [--root <skill dir>] [--clients <clients dir>] [--out <file>] [--only <host part>]   (reads only; prints the HTML path)\n       node board.mjs --serve [--port <n>] [--root <skill dir>] [--clients <clients dir>]   (the local app on 127.0.0.1 only; prints its URL; Ctrl+C stops it)"); process.exit(0); }
  const skillDir = path.resolve(opt("--root") ?? path.resolve(here, ".."));
  if (A.includes("--serve")) {
    const port = opt("--port") == null ? undefined : Number(opt("--port"));
    if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port < 65536)) { console.error("board: --port needs a whole number"); process.exit(2); }
    // not awaited: board-server imports board-app, which imports this file; awaiting here would wait on itself
    import("./board-server.mjs").then(({ startBoardServer }) => startBoardServer({ skillDir, clientsDir: opt("--clients") ? path.resolve(opt("--clients")) : undefined, port, log: (l) => console.log(l) }))
      .catch((e) => { console.error(e.exitCode === 3 ? e.message : "board: " + e.message); process.exit(e.exitCode === 3 ? 3 : 1); });
  } else {
  const out = path.resolve(opt("--out") ?? path.join(skillDir, "site-checks", "_board", "board.html"));
  try {
    const html = buildBoard({ skillDir, clientsDir: opt("--clients") ? path.resolve(opt("--clients")) : undefined, only: opt("--only") });
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html);
    console.log(out);
  } catch (e) { console.error(e.exitCode === 3 ? e.message : "board: " + e.message); process.exit(e.exitCode === 3 ? 3 : 1); }
  }
}
