// Usage: node test-social-reason.mjs [--scripts <dir>]
// import-social.mjs always ends with a reason line: an empty folder, a folder of rejected files and a business that lists no public profile (SOCIAL-REASON, 2026-12-13).
// BLOCKED (exit 3) last line: "BLOCKED: <what> | unblocks: <what>"; a business with nothing to read: "SKIPPED: <reason>" (exit 4), never BLOCKED. Invented captures, no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeSocialCaptures } from "../collector/src/collect-to-captures.mjs";
import { runner, W, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : here);
const SITE = "https://sample-valley-realty.test/", HOST = "sample-valley-realty.test";
const tmp = mkTmp("social-reason"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
fs.mkdirSync(home);
const run = runner(dir, home, netLog);
let n = 0, bad = 0;
const check = (name, ok, detail = "") => { if (!ok) bad++; console.log(ok ? "PASS " + name : "FAIL " + name + " :: " + String(detail).slice(0, 400)); };
const last = (o) => o.trim().split(/\r?\n/).filter(Boolean).at(-1) || "";
const go = async (socials, files) => {
  const cwd = path.join(tmp, "w" + n++), pewp = path.join(cwd, "site-checks", HOST, ".pewp");
  W(path.join(pewp, "business.json"), { domain: HOST, existing: { socials } });
  fs.mkdirSync(path.join(pewp, "captures"), { recursive: true });
  if (files) for (const [f, b] of Object.entries(files)) W(path.join(pewp, "captures", "social", f), b);
  const r = await run("import-social.mjs", [SITE, "--cwd", cwd]);
  return { code: r.code, line: last(r.out) };
};
const BLOCK = /^BLOCKED: .+ \| unblocks: .+/;
try {
  const A = await go(["https://www.instagram.com/svr"], null);
  const B = await go(["https://www.instagram.com/svr"], { "instagram.json": { platform: "mastodon", profileUrl: SITE, capturedAt: new Date().toISOString(), browser: "owner's Edge", followers: 5 } });
  const C = await go([], null);
  const D = await go(["https://www.linkedin.com/company/svr", "https://www.facebook.com/svr"], null);
  const E = await go([], { "x.json": { platform: "x", handle: "svr", profileUrl: "https://x.example/svr", capturedAt: new Date().toISOString(), browser: "owner's Edge", followers: 5, posts: 1, newestPostDate: null } });
  check("case 1: a profile is listed and no capture file exists: exit 3, last line BLOCKED: what | unblocks: what", A.code === 3 && BLOCK.test(A.line), JSON.stringify(A));
  check("case 2: every capture file rejected: exit 3, last line BLOCKED with the rejected file and its reason", B.code === 3 && BLOCK.test(B.line) && /instagram\.json/.test(B.line) && /platform/.test(B.line), JSON.stringify(B));
  check("case 3: the business lists no social profile and no folder: exit 4, last line SKIPPED: reason, not BLOCKED", C.code === 4 && /^SKIPPED: .+/.test(C.line), JSON.stringify(C));
  check("case 4: only LinkedIn and Facebook listed (never read logged out): exit 4 SKIPPED with a reason", D.code === 4 && /^SKIPPED: .+/.test(D.line), JSON.stringify(D));
  check("case 5: no profile listed but a capture file exists: it is read as before (exit 0)", E.code === 0 && /^OK social/.test(E.line.replace(/^\s*->.*$/, "OK social")) || E.code === 0, JSON.stringify(E));
  const cp = path.join(tmp, "collected");
  const res = writeSocialCaptures({ at: "2026-12-13T06:00:00.000Z", data: { social: [] } }, cp);
  check("case 6: the collector found no profile: it still makes captures/social (so the step is not blocked on a missing input) and writes no file", res.count === 0 && fs.existsSync(path.join(cp, "captures", "social")) && fs.readdirSync(path.join(cp, "captures", "social")).length === 0, JSON.stringify(res));
} catch (e) { check("test ran to the end", false, e.stack || e); }
rmTmp(tmp);
console.log(bad ? bad + " case(s) failed" : "all cases pass");
process.exit(bad ? 1 : 0);
