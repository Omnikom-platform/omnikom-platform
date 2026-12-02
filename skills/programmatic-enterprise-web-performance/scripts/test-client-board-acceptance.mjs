// Usage: node test-client-board-acceptance.mjs        (LAPTOP ONLY: reads real client data, which is git-ignored; never in ci-tests.json)
// The acceptance test of CLIENT-BOARD on the real VTV .pewp: the coverage must put "demand phrases" and "trends" in the gap list, and row 14
// must say "cannot check: demand below floor". It fails when the data or the built site is absent (it never skips). Reads only; no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PEWP = process.env.BOARD_VTV_PEWP || "E:/Omnikom Platform/code/main/skills/programmatic-enterprise-web-performance/site-checks/valleytovalleyrealty.com/.pewp";
const SITE = process.env.BOARD_VTV_SITE || "E:/Francine & Eli/proposals/vtv/_out";
let bad = 0;
const check = (name, ok, detail) => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "\n     " + detail)); if (!ok) bad++; };
check("A0: VTV .pewp present", fs.existsSync(path.join(PEWP, "research", "trends.json")), "missing " + PEWP);
check("A0: VTV built site present", fs.existsSync(path.join(SITE, "sell", "index.html")), "missing " + SITE);
let lib;
try { lib = await import(pathToFileURL(path.join(here, "lib-board.mjs")).href); } catch (e) { check("A1: lib-board.mjs loads", false, e.message); process.exit(1); }
const contract = JSON.parse(fs.readFileSync(path.join(here, "client-board-contract.json"), "utf8"));
const cov = lib.buildCoverage({ pewp: PEWP, contract, siteRoot: SITE });
const row = (id) => cov.rows.find((r) => r.id === id);
check("A2: the gap list holds demand phrases", cov.gaps.includes("demand phrases"), JSON.stringify(cov.gaps));
check("A3: the gap list holds trends", cov.gaps.includes("trends"), JSON.stringify(cov.gaps));
check("A4: row 14 says cannot check: demand below floor", /cannot check: demand below floor/.test(row("site-phrases")?.detail || ""), row("site-phrases")?.detail);
check("A5: demand names the services with under 10 phrases", /home valuation/.test(row("demand")?.detail || "") && /relocating/.test(row("demand")?.detail || ""), row("demand")?.detail);
check("A6: trends shows 1 row and 0 related queries", row("trends")?.got.count === 1 && /0 related/.test(row("trends")?.detail || ""), JSON.stringify(row("trends")));
process.exit(bad ? 1 : 0);
