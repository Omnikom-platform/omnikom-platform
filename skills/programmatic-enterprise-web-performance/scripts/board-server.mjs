// board-server.mjs: the local client board app (CLIENT-BOARD-2). Read only, for staff on this laptop, except ONE route: POST /gather (CLIENT-BOARD-GATHER, owner M386).
// Binds 127.0.0.1 and nothing else; answers only a loopback Host (DNS rebinding); GET only, and POST /gather with the board's own Origin and a per-start token served only inside the page; every page is made from the files on each request.
// The default port is one fixed number; taken, it falls back to a free port and says so. A port the caller asks for and cannot get is an error.
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { hostsOf, renderApp, contractOf } from "./board-app.mjs";
import { readClient } from "./board.mjs";
import { readStatus } from "./gather-gate.mjs";
import { runGather } from "./gather-agent.mjs";

export const DEFAULT_PORT = 4717;
const here = path.dirname(fileURLToPath(import.meta.url));

export function startBoardServer({ skillDir = path.resolve(here, ".."), clientsDir = path.resolve(skillDir, "..", "..", "clients"), port, host = "127.0.0.1", log = () => {}, launch = (a) => runGather(a) } = {}) {
  const token = crypto.randomBytes(18).toString("base64url"), running = new Set();
  const same = (a, b) => { const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
  if (host !== "127.0.0.1") return Promise.reject(new Error("the board binds 127.0.0.1 only, not " + host));
  let bound = 0;
  const server = http.createServer((req, res) => {
    const ok = [host + ":" + bound, "localhost:" + bound];
    const send = (code, type, text, extra = {}) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra }); res.end(text); };
    if (!ok.includes(String(req.headers.host ?? ""))) return send(403, "text/plain; charset=utf-8", "forbidden");
    if (req.method === "POST" && String(req.url).split("?")[0] === "/gather") return press(req, send);
    if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "read only", { allow: "GET" });
    try {
      const u = new URL(req.url, "http://127.0.0.1"), m = /^\/client\/([^/]+)$/.exec(u.pathname);
      if (u.pathname === "/gather/status") { const h = u.searchParams.get("client"), cl = hostsOf(skillDir, clientsDir).includes(h) ? readClient({ skillDir, clientsDir, host: h, contract: contractOf(skillDir) }) : null; return cl?.folder ? send(200, "application/json; charset=utf-8", JSON.stringify(readStatus(skillDir, cl.folder))) : send(404, "text/plain; charset=utf-8", "not found"); }
      if (u.pathname !== "/" && !m) return send(404, "text/plain; charset=utf-8", "not found");
      const hostName = m ? decodeURIComponent(m[1]) : null;
      if (hostName && !hostsOf(skillDir, clientsDir).includes(hostName)) return send(404, "text/plain; charset=utf-8", "not found");
      const html = renderApp({ skillDir, clientsDir, host: hostName, query: Object.fromEntries(u.searchParams), token });
      return html ? send(200, "text/html; charset=utf-8", html) : send(404, "text/plain; charset=utf-8", "no clients");
    } catch (e) { return send(500, "text/plain; charset=utf-8", "board error: " + e.message); }
  });
  // POST /gather: Host is already checked; the Origin must be the board's own, the body carries this start's token; any failure is 403 and starts nothing
  function press(req, send) {
    const j = (code, o) => send(code, "application/json; charset=utf-8", JSON.stringify(o));
    if (req.headers.origin !== "http://" + req.headers.host) { req.resume(); return j(403, { error: "forbidden" }); }
    let raw = ""; req.on("data", (d) => { raw += d; if (raw.length > 4096) req.destroy(); });
    req.on("end", () => {
      let b; try { b = JSON.parse(raw); } catch { return j(400, { error: "bad body" }); }
      if (typeof b?.token !== "string" || !same(b.token, token)) return j(403, { error: "forbidden" });
      if (typeof b.client !== "string" || !hostsOf(skillDir, clientsDir).includes(b.client)) return j(404, { error: "no such client" });
      const contract = contractOf(skillDir), row = contract.rows.find((r) => r.id === b.family);
      if (!row) return j(400, { error: "no such family" });
      if (row.gather?.live !== true) return j(403, { error: "gather is disabled", reason: row.gather?.reason ?? null });
      const folder = readClient({ skillDir, clientsDir, host: b.client, contract }).folder;
      if (!folder) return j(422, { error: "no client folder" });
      if (running.has(b.client)) return j(409, { error: "a gather is running for this client" });
      running.add(b.client);
      Promise.resolve().then(() => launch({ host: b.client, client: folder, family: b.family, skillDir, clientsDir })).catch(() => {}).finally(() => running.delete(b.client));
      return j(202, { started: true });
    });
  }
  const listen = (p) => new Promise((resolve, reject) => { const onErr = (e) => reject(e); server.once("error", onErr); server.listen(p, host, () => { server.off("error", onErr); resolve(server.address().port); }); });
  return (async () => {
    let usedFallback = false;
    try { bound = await listen(port === undefined ? DEFAULT_PORT : port); }
    catch (e) {
      if (port !== undefined || e.code !== "EADDRINUSE") throw e;
      bound = await listen(0); usedFallback = true;
      log("default port " + DEFAULT_PORT + " is taken; using 127.0.0.1:" + bound + " instead");
    }
    const url = "http://" + host + ":" + bound + "/";
    log("client board (read only, this laptop only): " + url);
    return { server, port: bound, url, usedFallback };
  })();
}
