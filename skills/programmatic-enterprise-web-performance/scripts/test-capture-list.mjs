// Tests for AUDIT-MINUTES decision 4: the capture list asks ONE results search per cluster (not per seed, no hidden cut), and the autocomplete run line counts what it set aside.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = process.env.SCRIPTS_UNDER_TEST || path.dirname(fileURLToPath(import.meta.url));
const RS = await import(pathToFileURL(path.join(HERE, "research.mjs")).href);
const AC = await import(pathToFileURL(path.join(HERE, "research-autocomplete.mjs")).href);
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const J = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };

await t("the capture list is one results search per cluster, nothing cut, and the master case (clusters older than the approved seeds) is the same", async () => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), "caplist-")), market = { country: "US", language: "en" };
  const heads = Array.from({ length: 40 }, (_, i) => "cluster head " + i + " in fremont");
  J(path.join(pewp, "research", "clusters.json"), { step: "clusters", status: "ok", generatedAt: "2026-11-30T10:00:00Z", market, clusters: heads.map((h) => ({ head: h })) });
  J(path.join(pewp, "approved", "seeds.json"), { queries: Array.from({ length: 76 }, (_, i) => "seed query " + i + " in fremont") });
  J(path.join(pewp, "approved", "lock.json"), { seeds: { approvedAt: "2026-11-30T12:00:00Z" } });   // the seeds were approved AFTER the clusters
  const ctx = { pewp, rdir: path.join(pewp, "research"), business: { market, rankTracking: { devices: ["mobile"] } }, market };
  const req = RS.captureRequests(ctx, {}, {});
  const g = req.items.filter((x) => x.engine === "google");
  eq(g.length, 40); eq(new Set(g.map((x) => x.query)).size, 40); eq(g.every((x) => heads.includes(x.query)), true);
  eq(req.truncated, 0); eq(req.count, req.items.length);
  eq("aiRequests" in req, false, "owner M380: no AI question in the capture list");   // the assistants get the two locked texts, never a search phrase
  eq(req.items.some((x) => !["google", "bing"].includes(x.engine)), false, "only results searches");
  const cut = RS.captureRequests(ctx, {}, { maxRequests: 30 }); eq([cut.items.length, cut.truncated], [30, req.count - 30]);   // an explicit cap still says what it cut
});
await t("the autocomplete run line counts the files, what it kept and what it set aside as not localized", () => {
  const line = AC.runLine({ rows: [], seeds: [], files: 30, setAsideNotLocalized: 412, rejected: [] });
  eq(/0 suggestions kept for 0 seeds from 30 capture files, 412 set aside as not localized, 0 files rejected/.test(line), true, line);
  eq(/0 set aside/.test(AC.runLine({ rows: [{}], seeds: ["a"], files: 1, rejected: [] })), true);
});
await t("the command line does not cut the list either: --max-requests has no default (the old default 60 cut Amrit's 80 searches to 60 without a word)", () => {
  const src = fs.readFileSync(path.join(HERE, "research.mjs"), "utf8");
  eq(/a\.num\("max-requests", \d+/.test(src), false);
  eq(/a\.num\("max-requests"\)/.test(src), true);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
