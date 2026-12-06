// The staff tool's server. Node built-ins only. 127.0.0.1 only. It reads no key: the engine reads its own env file by name.
// GET reads. POST /api/do is the one door for an action that changes something: same-origin, JSON, and the token of this start.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const PORT = Number(arg("port", "4540"));
const BOARD = arg("board", "http://127.0.0.1:4531");
const TOKEN = crypto.randomBytes(18).toString("hex");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".md": "text/plain; charset=utf-8", ".svg": "image/svg+xml" };
const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const ORIGIN = new RegExp("^http://(127\\.0\\.0\\.1|localhost):" + PORT + "$");
const PRIVATE = /\/(real\.mjs|serve\.mjs|ops\.mjs|config\.local\.json|config\.example\.json|README\.md|\.gitignore)$|^\/(data|v1|v2|next|build|style|test)\//;

const real = await import(pathToFileURL(path.join(ROOT, "real.mjs")).href);
const ops = await import(pathToFileURL(path.join(ROOT, "ops.mjs")).href);
const json = (res, code, obj) => { res.writeHead(code, { "content-type": TYPES[".json"], "cache-control": "no-store", "x-content-type-options": "nosniff" }); res.end(JSON.stringify(obj)); };
const D = decodeURIComponent;

async function api(url, res) {
  const p = url.pathname;
  let m, out;
  try {
    if (p === "/api/config") out = { board: BOARD, token: TOKEN, canGather: ops.canGather() };
    else if (p === "/api/rail") out = await real.rail();
    else if (p === "/api/overview") out = await real.overview();
    else if (p === "/api/today") out = ops.today();
    else if (p === "/api/waiting") out = ops.waitingAll();
    else if (p === "/api/activity") out = ops.activity();
    else if (p === "/api/jobs") out = ops.jobList();
    else if (p === "/api/questions") out = ops.questions();
    else if (p === "/api/extras") out = ops.extras();
    else if (p === "/api/progress") out = ops.progressAll();
    else if ((m = p.match(/^\/api\/job\/([a-z0-9]+)$/))) out = ops.job(m[1]);
    else if ((m = p.match(/^\/api\/client\/([^/]+)\/(site|perf|sitecheck)$/))) out = await (m[2] === "site" ? real.site : m[2] === "perf" ? real.perf : real.siteCheck)(D(m[1]));
    else if ((m = p.match(/^\/api\/client\/([^/]+)\/(requests|waiting|files|history|alerts|deploys|position|difference|progress|intake)$/))) out = ops[m[2]](D(m[1]));
    else if ((m = p.match(/^\/api\/client\/([^/]+)\/family\/([^/]+)$/))) out = await real.family(D(m[1]), D(m[2]));
    else if ((m = p.match(/^\/api\/client\/([^/]+)\/run$/))) out = await real.run(D(m[1]));
    else if ((m = p.match(/^\/api\/client\/([^/]+)\/(doc|file)$/))) {
      out = m[2] === "doc" ? await real.doc(D(m[1]), url.searchParams.get("name") || "") : ops.fileBody(D(m[1]), url.searchParams.get("id") || "");
      if (!out) return json(res, 404, { error: "Not found" });
      const head = { "content-type": out.type === "text/html; charset=utf-8" ? "text/plain; charset=utf-8" : out.type || "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" };
      if (out.name) head["content-disposition"] = "inline; filename=\"" + String(out.name).replace(/[^A-Za-z0-9._ -]/g, "_") + "\"";
      res.writeHead(200, head);
      return res.end(out.body);
    } else if ((m = p.match(/^\/api\/client\/([^/]+)\/setup$/))) out = await real.setup(D(m[1]));
    else if ((m = p.match(/^\/api\/client\/([^/]+)$/))) out = await real.client(D(m[1]));
    else return json(res, 404, { error: "Not found" });
  } catch (e) { return json(res, 500, { error: String(e && e.message || e) }); }
  if (out == null) return json(res, 404, { error: "Not found" });
  return json(res, 200, out);
}

function post(req, res) {
  if (!ORIGIN.test(req.headers.origin || "")) return json(res, 403, { error: "This action must come from the tool's own page." });
  if (!/^application\/json/i.test(req.headers["content-type"] || "")) return json(res, 415, { error: "JSON only" });
  let body = "", over = false;
  req.on("data", (c) => { body += c; if (body.length > 200000) { over = true; req.destroy(); } });
  req.on("end", () => {
    if (over) return;
    let b; try { b = JSON.parse(body); } catch { return json(res, 400, { error: "Bad JSON" }); }
    const given = Buffer.from(String(b && b.token || "")), want = Buffer.from(TOKEN);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return json(res, 403, { error: "The page is older than the tool. Reload the page." });
    try { const out = ops.act(b); return json(res, out.refused ? 409 : 200, out.refused ? { error: out.refused } : out); }
    catch (e) { return json(res, 500, { error: String(e && e.message || e) }); }
  });
}

function serveFile(rel, res) {
  const f = path.resolve(ROOT, "." + rel);
  if (!f.startsWith(ROOT + path.sep) || PRIVATE.test("/" + path.relative(ROOT, f).split(path.sep).join("/")) || !fs.existsSync(f) || !fs.statSync(f).isFile() || !TYPES[path.extname(f)]) return false;
  res.writeHead(200, { "content-type": TYPES[path.extname(f)], "cache-control": "no-store" });
  fs.createReadStream(f).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  if (!LOOPBACK.test(req.headers.host || "")) { res.writeHead(403); return res.end("Loopback only"); }
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.method === "POST" && url.pathname === "/api/do") return post(req, res);
  if (req.method !== "GET") { res.writeHead(405, { allow: "GET" }); return res.end("GET only"); }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end("Bad path"); }
  if (rel.startsWith("/api/")) return api(url, res);
  if (rel !== "/" && serveFile(rel, res)) return;
  if (path.extname(rel) && rel !== "/") { res.writeHead(404); return res.end("Not found"); }
  res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
  fs.createReadStream(path.join(ROOT, "index.html")).pipe(res);
});
server.listen(PORT, "127.0.0.1", () => console.log("staff tool on http://127.0.0.1:" + PORT));
