// Checks of tools/audit/metrics/gsc-sitemap.mjs (job GSC-SITEMAP; owner M388 section 30): omnikom gsc sitemap <host> <sitemap-url>.
// Called by test/run.mjs with its check. Module cases use a fake fetch with call counts and an injected now() and sleep(); E1-E3 start the real entry
// (node tools/omnikom-cli/omnikom.mjs gsc sitemap ...) with the key DELETED from the child's environment. No case calls Google or any outside host.
// Every fixture follows the real shape of sitemaps.get (shape.json of the job, 2026-12-03): errors, warnings, submitted and indexed are STRINGS.
import { readdirSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { pathToFileURL } from "node:url";

export async function gscSitemapChecks({ check, AUDIT }) {
  const mod = await import(pathToFileURL(join(AUDIT, "metrics", "gsc-sitemap.mjs")).href);
  const { runGscSitemap } = mod;
  const REPO = existsSync(join(AUDIT, "..", "omnikom-cli")) ? resolve(AUDIT, "..", "..") : process.cwd();
  const kp = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const EMAIL = "sa@example-property.test";
  const CRED = Buffer.from(JSON.stringify({ client_email: EMAIL, private_key: kp.privateKey })).toString("base64");
  const TOKEN = "TOKEN-gsc-secret-9";
  const KEYS = { GOOGLE_SERVICE_ACCOUNT_JSON: CRED };
  const HOST = "example-property.test", SM = "https://example-property.test/sitemap.xml";
  const T = Date.parse("2026-12-03T00:40:00Z"), HOUR = 3600000;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  const loc = (n) => "https://example-property.test/p" + n;
  const urlset = (n) => '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + Array.from({ length: n }, (_, i) => "<url><loc>" + loc(i) + "</loc></url>").join("") + "</urlset>";
  const reply = (status, body = "", headers = {}) => ({ status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, text: async () => body, body: { cancel: async () => {} } });
  const entry = (over = {}) => ({ path: SM, lastSubmitted: iso(T - 5000), lastDownloaded: iso(T - 4000), isPending: false, isSitemapsIndex: false, type: "sitemap", warnings: "0", errors: "0", contents: [{ type: "web", submitted: "3", indexed: "0" }], ...over });
  // o: sitemapStatus, sitemapBody, locs (n), locStatus (url -> status | "timeout"), putStatus, date (header, undefined = none), entries (fn read-number -> object | status number), tokenStatus
  const mk = (o = {}) => {
    const c = { token: 0, put: 0, get: 0, loc: 0, sitemap: 0, urls: [], after: [] };
    const f = async (url, init = {}) => {
      url = String(url); c.urls.push(url);
      if (url === "https://oauth2.googleapis.com/token") { c.token++; return o.tokenStatus ? reply(o.tokenStatus, "{}") : reply(200, JSON.stringify({ access_token: TOKEN })); }
      if (url.startsWith("https://www.googleapis.com/webmasters/v3/")) {
        if (init.method === "PUT") { c.put++; return reply(o.putStatus ?? 204, "", o.date === undefined ? {} : { date: new Date(o.date).toUTCString() }); }
        c.get++; const e = (o.entries || (() => entry()))(c.get);
        return typeof e === "number" ? reply(e, "{}") : reply(200, JSON.stringify(e));
      }
      if (url === SM) { c.sitemap++; return reply(o.sitemapStatus ?? 200, o.sitemapBody ?? urlset(o.locs ?? 3)); }
      c.loc++; c.after.push(url);
      const s = o.locStatus ? o.locStatus(url) : 200;
      if (s === "timeout") { const e = new Error("t"); e.name = "TimeoutError"; throw e; }
      return reply(s);
    };
    return { f, c };
  };
  const go = async (o = {}, args = {}, deps = {}) => {
    const { f, c } = mk({ date: T, ...o });
    const out = await runGscSitemap({ host: HOST, sitemapUrl: SM, maxLocs: 1000, ...args }, { fetch: f, keys: KEYS, now: () => T, sleep: async () => {}, ...deps });
    return { ...out, c, last: out.lines[out.lines.length - 1], all: out.lines.join("\n") };
  };
  const slept = [];

  const ok = await go();
  check("gsc-sitemap T-pass: all good is exit 0 and the PASS line", ok.exit === 0 && ok.last === "PASS gsc-sitemap " + HOST + ": 3 locs 200, errors 0, warnings 0, lastSubmitted " + iso(T - 5000) + " fresh, google submitted 3 of 3 (isPending false)", ok.exit + " " + ok.last);
  check("gsc-sitemap T-lines: one line per step in the brief's words", ok.lines[0] === "submitted " + SM + " HTTP 204" && ok.lines[1] === "lastSubmitted " + iso(T - 5000) + " fresh (clock google, ref " + iso(T - 120000) + ")" && ok.lines[2] === "isPending false lastDownloaded " + iso(T - 4000) && ok.lines[3] === "errors 0 warnings 0" && ok.lines[4] === "contents web submitted 3 (sitemap has 3 locs)", JSON.stringify(ok.lines.slice(0, 5)));
  check("gsc-sitemap T-once: exactly 1 token call, 1 PUT, 1 GET read-back", ok.c.token === 1 && ok.c.put === 1 && ok.c.get === 1, JSON.stringify(ok.c.urls.length) + " " + ok.c.token + "/" + ok.c.put + "/" + ok.c.get);

  const stale = await go({ entries: () => entry({ lastSubmitted: iso(T - 30 * 86400000) }) });
  check("gsc-sitemap T-stale: an old lastSubmitted is FAIL STALE, exit 1", stale.exit === 1 && /^FAIL gsc-sitemap .*: lastSubmitted \S+ STALE \(clock google, ref \S+, 3 reads\); 3 locs 200, errors 0, warnings 0$/.test(stale.last), stale.exit + " " + stale.last);
  check("gsc-sitemap T-stale-reads: STALE throughout is exactly 3 GETs and 1 PUT", stale.c.get === 3 && stale.c.put === 1 && stale.c.token === 1, stale.c.get + "/" + stale.c.put);
  const waits = []; await go({ entries: () => entry({ lastSubmitted: iso(T - 86400000) }) }, {}, { sleep: async (ms) => { waits.push(ms); } });
  check("gsc-sitemap T-wait: the reads are 5 s apart (2 waits of 5000)", JSON.stringify(waits) === "[5000,5000]", JSON.stringify(waits));
  const lag = await go({ entries: (n) => entry({ lastSubmitted: n < 3 ? iso(T - 86400000) : iso(T - 1000) }) });
  check("gsc-sitemap T-lag: a read-back that is old twice and fresh on the third is PASS after 3 GETs", lag.exit === 0 && lag.c.get === 3, lag.exit + " " + lag.c.get);

  const er = await go({ entries: () => entry({ errors: "1" }) });
  check("gsc-sitemap T-errors: errors \"1\" (a string, as Google sends it) is FAIL", er.exit === 1 && /^FAIL gsc-sitemap .*: errors 1/.test(er.last), er.exit + " " + er.last);
  const l301 = await go({ locStatus: (u) => u === loc(1) ? 301 : 200 });
  check("gsc-sitemap T-loc301: one loc that answers 301 is FAIL naming it", l301.exit === 1 && l301.all.includes("loc 301 " + loc(1)) && l301.last.startsWith("FAIL gsc-sitemap " + HOST + ": ") && l301.last.includes(loc(1)), l301.exit + " " + l301.last);
  const lto = await go({ locStatus: (u) => u === loc(2) ? "timeout" : 200 });
  check("gsc-sitemap T-loc-timeout: a loc with no answer prints loc timeout <url> and is FAIL exit 1, not 3", lto.exit === 1 && lto.all.includes("loc timeout " + loc(2)), lto.exit + " " + lto.all);
  const many = await go({ locs: 8, locStatus: () => 500 });
  check("gsc-sitemap T-bad-first-3: eight bad locs give the first 3 and +5 more", many.exit === 1 && many.last.includes("+5 more") && many.last.includes(loc(0)) && !many.last.includes(loc(4)), many.last);
  const s404 = await go({ sitemapStatus: 404 });
  check("gsc-sitemap T-sitemap404: FAIL sitemap 404, exit 1, nothing sent to Google", s404.exit === 1 && s404.last === "FAIL gsc-sitemap " + HOST + ": sitemap 404" && s404.c.token === 0 && s404.c.put === 0, s404.last);
  const idx = await go({ sitemapBody: '<sitemapindex xmlns="x"><sitemap><loc>https://example-property.test/a.xml</loc></sitemap></sitemapindex>' });
  check("gsc-sitemap T-index: a sitemapindex is exit 1 'sitemap index not handled'", idx.exit === 1 && idx.last.includes("sitemap index not handled") && idx.c.put === 0, idx.last);
  const nokey = await go({}, {}, { keys: {} });
  check("gsc-sitemap T-nokey: no key is exit 3 NOT_CONNECTED, no Google call", nokey.exit === 3 && /^BLOCKED: .*not connected.* \| unblocks: /.test(nokey.last) && nokey.c.token === 0, nokey.last);
  const p403 = await go({ putStatus: 403 }), p404 = await go({ putStatus: 404 });
  check("gsc-sitemap T-403: the PUT answers 403, exit 3 with the owner-or-property line naming the service account, 1 PUT, 0 GET", p403.exit === 3 && p403.last === "BLOCKED: gsc-sitemap " + HOST + ": Google refused sc-domain:" + HOST + " (403): the service account is not an owner or full user of the property, or the property is not in our account | unblocks: verify the domain in the Omnikom Search Console account and add " + EMAIL + " as Owner" && p403.c.put === 1 && p403.c.get === 0, p403.last);
  check("gsc-sitemap T-404: the PUT answers 404, exit 3 with the no-property line", p404.exit === 3 && p404.last === "BLOCKED: gsc-sitemap " + HOST + ": no property sc-domain:" + HOST + " in our Search Console account (404) | unblocks: verify the domain (DNS record) in the Omnikom Search Console account" && p404.c.get === 0, p404.last);
  const p401 = await go({ putStatus: 401 }), tok = await go({ tokenStatus: 400 });
  check("gsc-sitemap T-401: a 401 and a refused token are exit 3 with the credential text, no GET", p401.exit === 3 && p401.last.includes("did not accept") && tok.exit === 3 && tok.last.includes("did not accept") && tok.c.put === 0, p401.last + " | " + tok.last);
  const rb404 = await go({ entries: () => 404 });
  check("gsc-sitemap T-readback404: a 404 on the read-back is FAIL exit 1 'read-back found no entry for <url>', 1 GET", rb404.exit === 1 && rb404.last === "FAIL gsc-sitemap " + HOST + ": read-back found no entry for " + SM && rb404.c.get === 1, rb404.last);
  const t429 = await go({ putStatus: 429 }), r429 = await go({ entries: () => 429 });
  check("gsc-sitemap T-429: the PUT answers 429, exit 3, 1 PUT and 0 GET; a 429 on a read ends the reads with exit 3", t429.exit === 3 && t429.c.put === 1 && t429.c.get === 0 && t429.last.startsWith("BLOCKED: ") && r429.exit === 3 && r429.c.get === 1, t429.last + " | " + r429.last);

  const skewUp = await go({ date: T, entries: () => entry({ lastSubmitted: iso(T - 5000) }) }, {}, { now: () => T + HOUR });
  const skewDn = await go({ date: T, entries: () => entry({ lastSubmitted: iso(T - 86400000) }) }, {}, { now: () => T - HOUR });
  check("gsc-sitemap T-clock-skew: laptop +1 h, Date T, lastSubmitted T-5 s is PASS 'clock google'; laptop -1 h, lastSubmitted T-1 day is STALE 'clock google'", skewUp.exit === 0 && skewUp.all.includes("(clock google, ref " + iso(T - 120000) + ")") && skewDn.exit === 1 && skewDn.all.includes("STALE (clock google"), skewUp.all + " | " + skewDn.all);
  const noDate = await go({ date: undefined });
  check("gsc-sitemap T-clock-fallback: no Date header uses the laptop clock and says 'clock laptop'", noDate.exit === 0 && noDate.all.includes("fresh (clock laptop, ref " + iso(T - 120000) + ")"), noDate.all);
  const eq = await go({ entries: () => entry({ lastSubmitted: iso(T - 120000) }) }), before = await go({ entries: () => entry({ lastSubmitted: iso(T - 121000) }) });
  check("gsc-sitemap T-edge: lastSubmitted equal to the reference is fresh; one second earlier is STALE", eq.exit === 0 && eq.all.includes(" fresh (") && before.exit === 1 && before.all.includes(" STALE ("), eq.last + " | " + before.last);

  const long = await go({ locs: 50 });
  check("gsc-sitemap T-long: a 50-loc sitemap has all 50 locs fetched (the sitemap is not cut at 300 characters)", long.exit === 0 && long.c.loc === 50 && long.last.includes("50 locs 200"), long.c.loc + " " + long.last);
  const cap = await go({ locs: 4 }, { maxLocs: 3 }), cap4 = await go({ locs: 4 }, { maxLocs: 4 });
  check("gsc-sitemap T-cap: --max-locs 3 with 4 locs is exit 3 and the BLOCKED line, 0 PUT, 0 loc fetches; --max-locs 4 goes on with 1 PUT and 4 loc fetches", cap.exit === 3 && cap.last === "BLOCKED: gsc-sitemap " + HOST + ": the sitemap has 4 locs, above the cap of 3; nothing was submitted and no loc was fetched | unblocks: run again with --max-locs 4" && cap.c.put === 0 && cap.c.token === 0 && cap.c.loc === 0 && cap4.c.put === 1 && cap4.c.loc === 4, cap.last + " | " + cap4.c.put + "/" + cap4.c.loc);

  let stopped = false;
  const dl = mk({ date: T, locs: 10 }); let mark = 0;
  const dlOut = await runGscSitemap({ host: HOST, sitemapUrl: SM, maxLocs: 1000 }, { fetch: dl.f, keys: KEYS, now: () => T + (dl.c.loc >= 3 ? 26 * 60000 : 0), sleep: async () => {} });
  check("gsc-sitemap T-deadline: past 25 minutes mid-walk no fetch starts, and the run ends with its own deadline line, exit 1", dlOut.exit === 1 && dl.c.loc === 3 && dlOut.lines[dlOut.lines.length - 1] === "FAIL gsc-sitemap " + HOST + ": loc walk stopped at deadline, 3 of 10 checked", dl.c.loc + " " + dlOut.lines[dlOut.lines.length - 1]);

  // review fix: a walk that finished every loc is not "stopped at deadline" because the clock passed 25 minutes after the last fetch
  const dl2 = mk({ date: T, locs: 3 });
  const dl2Out = await runGscSitemap({ host: HOST, sitemapUrl: SM, maxLocs: 1000 }, { fetch: dl2.f, keys: KEYS, now: () => T + (dl2.c.loc >= 3 ? 26 * 60000 : 0), sleep: async () => {} });
  check("gsc-sitemap T-deadline-done: all locs fetched before the deadline passed is a finished walk (PASS), not 'stopped at deadline'", dl2Out.exit === 0 && dl2.c.loc === 3 && dl2Out.lines[dl2Out.lines.length - 1].startsWith("PASS gsc-sitemap " + HOST + ": 3 locs 200"), dl2Out.exit + " " + dl2Out.lines[dl2Out.lines.length - 1]);

  const leak = await go({ putStatus: 403 });
  const leak2 = await go({ entries: () => entry({ lastSubmitted: iso(T - 86400000) }) });
  const hay = [leak.all, leak2.all, ok.all].join("\n");
  check("gsc-sitemap T-secrets: the key, the private key and the token are in no output line", ![CRED, TOKEN, kp.privateKey.split("\n")[1], "BEGIN PRIVATE"].some((s) => hay.includes(s)), "a secret was printed");

  const badHost = await go({}, { host: "other.test" });
  const parent = await go({}, { host: "example-property.test", sitemapUrl: "https://www.example-property.test/sitemap.xml" });
  check("gsc-sitemap T-host: a host that is neither the sitemap's host nor its parent domain is exit 2, nothing fetched; the parent domain is accepted", badHost.exit === 2 && badHost.c.sitemap === 0 && badHost.c.token === 0 && parent.exit !== 2, badHost.last + " " + parent.exit);

  // util: the additive field
  const util = await import(pathToFileURL(join(AUDIT, "metrics", "util.mjs")).href);
  const r1 = await util.client({ fetch: async () => reply(200, "{}", { date: "Thu, 03 Dec 2026 00:40:00 GMT" }) }).request("x", "https://a.test/"), r2 = await util.client({ fetch: async () => ({ status: 200, text: async () => "{}" }) }).request("x", "https://a.test/");
  check("gsc-sitemap util: client().request() carries the response's Date header as date, null when there is none", r1.date === "Thu, 03 Dec 2026 00:40:00 GMT" && r2.date === null && r2.ok === true, JSON.stringify([r1.date, r2.date]));

  // the real entry
  const runEntry = (args, cwd) => new Promise((res) => {
    const env = { ...process.env }; delete env.GOOGLE_SERVICE_ACCOUNT_JSON;
    const ch = spawn(process.execPath, [join(REPO, "tools", "omnikom-cli", "omnikom.mjs"), "gsc", "sitemap", ...args], { cwd, env, windowsHide: true });
    let out = "", err = ""; ch.stdout.on("data", (d) => (out += d)); ch.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => ch.kill(), 60000);
    ch.on("close", (code) => { clearTimeout(timer); res({ code, out, err }); });
  });
  const porcelain = () => spawnSync("git", ["-C", REPO, "status", "--porcelain"], { encoding: "utf8", timeout: 60000 }).stdout;
  const dir = mkdtempSync(join(tmpdir(), "gsc-sitemap-cwd-"));
  const e1 = await runEntry([], dir);
  check("gsc-sitemap E1: no arguments is exit 2 and the usage line", e1.code === 2 && (e1.out + e1.err).includes("omnikom gsc sitemap <host> <sitemap-url> [--max-locs <n>]"), e1.code + " " + (e1.out + e1.err).slice(0, 300));
  const srv = createServer((req, res) => { if (srv.mode === 404) { res.statusCode = 404; res.end("no"); } else { res.setHeader("content-type", "application/xml"); res.end('<urlset><url><loc>http://127.0.0.1/a</loc></url><url><loc>http://127.0.0.1/b</loc></url></urlset>'); } });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port + "/sitemap.xml";
  const listBefore = readdirSync(dir).join(), gitBefore = porcelain();
  srv.mode = 404; const e2 = await runEntry(["127.0.0.1", base], dir);
  srv.mode = 200; const e3 = await runEntry(["127.0.0.1", base], dir);
  srv.close();
  check("gsc-sitemap E2: the sitemap answers 404, exit 1 and 'FAIL gsc-sitemap 127.0.0.1: sitemap 404'", e2.code === 1 && e2.out.trim().split("\n").pop() === "FAIL gsc-sitemap 127.0.0.1: sitemap 404", e2.code + " " + e2.out.slice(0, 300) + e2.err.slice(0, 200));
  check("gsc-sitemap E3: 2 locs and no key in the child's environment is exit 3, BLOCKED, not connected", e3.code === 3 && /^BLOCKED: .*not connected/m.test(e3.out), e3.code + " " + e3.out.slice(0, 300) + e3.err.slice(0, 200));
  check("gsc-sitemap T-nowrite: E2 and E3 leave the cwd folder and the worktree's git status as they were", readdirSync(dir).join() === listBefore && porcelain() === gitBefore, "something was written");
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
