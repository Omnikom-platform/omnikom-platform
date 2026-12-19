// gsc-inspect.mjs -- the Search Console URL Inspection reader (GOOGLE-CRAWL-CHECK R3): Google's INDEXED view of the client's home page and up to 4 key pages, for a domain Omnikom holds in its own
// Search Console account. A domain not held is a BLOCKED row (what unblocks it is in the row) and no request is made for it. Not a live test: google-crawl.mjs is the live Googlebot test.
// Usage: node gsc-inspect.mjs <pewp dir> [--urls a,b,c]
//   the addresses are the same as google-crawl.mjs takes (position.site, then the newest complete snapshot's pages, at most 5)
// Key: read BY NAME through lib-google-auth.mjs (GOOGLE_SERVICE_ACCOUNT_JSON, or GSC_SERVICE_ACCOUNT_FILE / GSC_SERVICE_ACCOUNT_JSON_B64, or the token file); never printed, never written.
// Output: <pewp>/google-crawl/url-inspection.json { generatedAt, rows: [{ url, property, status: READ | BLOCKED, index, richResults, reason, unblocks }] }; last line "READ: gsc-inspect <r> read, <b> blocked"
// (then "BLOCKED: <what> | unblocks: <what would>" when nothing was read). Exit: 0 at least one page read, 3 BLOCKED, 4 SKIPPED (no site), 2 usage.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { PositionError } from "./lib-position.mjs";
import { getGscToken, GoogleAuthBlocked } from "./lib-google-auth.mjs";
import { inspectUrls, API_BASE } from "./lib-gsc-inspect.mjs";
import { siteAddresses, addressesOf } from "./google-crawl.mjs";

const USAGE = "usage: node gsc-inspect.mjs <pewp dir> [--urls a,b,c]";
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run(argv, opts = {}) {
  const say = (line, isErr = false) => (opts.out ? opts.out(line) : (isErr ? console.error : console.log)(line));
  const bye = (code, line) => { say(line, code === 2); return { code }; };
  const env = opts.env || process.env, sleep = opts.sleep || realSleep, fetchFn = opts.fetchFn || fetch;
  const pos = [], opt = new Map();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) { pos.push(argv[i]); continue; }
    if (argv[i] !== "--urls") return bye(2, "unknown option " + argv[i] + "\n" + USAGE);
    if (i + 1 >= argv.length) return bye(2, argv[i] + " needs a value\n" + USAGE);
    opt.set("urls", argv[++i]);
  }
  if (pos.length !== 1) return bye(2, "the run's .pewp folder is needed\n" + USAGE);
  const pewp = path.resolve(pos[0]);
  let urls;
  if (opt.has("urls")) {
    urls = addressesOf("", opt.get("urls").split(",").map((s) => s.trim()).filter(Boolean));
    if (!urls.length || urls.some((u) => !/^https?:\/\//i.test(u))) return bye(2, "--urls takes full addresses, comma apart\n" + USAGE);
  } else {
    let sa; try { sa = siteAddresses(pewp); } catch (e) { if (e instanceof PositionError) return bye(2, e.message); throw e; }
    if (sa.skip) return bye(4, "SKIPPED: " + sa.skip);
    urls = sa.urls;
  }
  let tok;
  try { tok = await (opts.getToken || getGscToken)({ env, tokenFile: env.GSC_TOKEN_FILE || path.join(os.homedir(), ".config", "pewp", "gsc-token.json") }); }
  catch (e) { if (e instanceof GoogleAuthBlocked) return bye(3, "BLOCKED: " + e.reason + " | unblocks: " + e.unblock); throw e; }
  const rows = await inspectUrls({ urls, token: tok.token, fetchFn, base: opts.base || API_BASE(env), sleep });
  const outDir = path.join(pewp, "google-crawl"), file = path.join(outDir, "url-inspection.json");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 1) + "\n");
  for (const r of rows) say((r.status === "READ" ? "read " : "BLOCKED ") + r.url + (r.status === "READ" ? ": " + (r.index.coverageState || r.index.verdict || "no state") + (r.index.lastCrawlTime ? ", last crawl " + r.index.lastCrawlTime : "") : ": " + r.reason));
  const read = rows.filter((r) => r.status === "READ").length, blocked = rows.length - read;
  say("READ: gsc-inspect " + read + " read, " + blocked + " blocked");
  if (read > 0) return { code: 0 };
  const first = rows[0] || {};
  say("BLOCKED: " + (first.reason || "no page to inspect") + " | unblocks: " + (first.unblocks || "give the run a site"));
  return { code: 3 };
}

if (isMain(import.meta.url)) {
  let r;
  try { r = await run(process.argv.slice(2)); } catch (e) { console.error(e.stack || e); r = { code: 1 }; }
  process.exit(r.code);
}
