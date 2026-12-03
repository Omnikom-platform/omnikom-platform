// board-server.mjs: the local client board app (CLIENT-BOARD-2). Read only, for staff on this laptop.
// Binds 127.0.0.1 and nothing else; answers only a loopback Host (DNS rebinding); GET only; every page is made from the files on each request.
// The default port is one fixed number; taken, it falls back to a free port and says so. A port the caller asks for and cannot get is an error.
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostsOf, renderApp } from "./board-app.mjs";

export const DEFAULT_PORT = 4717;
const here = path.dirname(fileURLToPath(import.meta.url));

export function startBoardServer({ skillDir = path.resolve(here, ".."), clientsDir = path.resolve(skillDir, "..", "..", "clients"), port, host = "127.0.0.1", log = () => {} } = {}) {
  if (host !== "127.0.0.1") return Promise.reject(new Error("the board binds 127.0.0.1 only, not " + host));
  let bound = 0;
  const server = http.createServer((req, res) => {
    const ok = [host + ":" + bound, "localhost:" + bound];
    const send = (code, type, text, extra = {}) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra }); res.end(text); };
    if (!ok.includes(String(req.headers.host ?? ""))) return send(403, "text/plain; charset=utf-8", "forbidden");
    if (req.method !== "GET") return send(405, "text/plain; charset=utf-8", "read only", { allow: "GET" });
    try {
      const u = new URL(req.url, "http://127.0.0.1"), m = /^\/client\/([^/]+)$/.exec(u.pathname);
      if (u.pathname !== "/" && !m) return send(404, "text/plain; charset=utf-8", "not found");
      const hostName = m ? decodeURIComponent(m[1]) : null;
      if (hostName && !hostsOf(skillDir).includes(hostName)) return send(404, "text/plain; charset=utf-8", "not found");
      const html = renderApp({ skillDir, clientsDir, host: hostName, query: Object.fromEntries(u.searchParams) });
      return html ? send(200, "text/html; charset=utf-8", html) : send(404, "text/plain; charset=utf-8", "no clients");
    } catch (e) { return send(500, "text/plain; charset=utf-8", "board error: " + e.message); }
  });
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
