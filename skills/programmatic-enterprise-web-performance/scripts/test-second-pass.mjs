// A run goes on after a stop: classify reads business.json as the first pass left it, where sign-by-rule stamped each proposed field "delegated" with its record.
// Seen on the first untouched run of 2026-12-23: "NEEDS-INPUT classify: kind not answered by the owner". Usage: node test-second-pass.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classify, OWNER_FIELDS } from "./classify-business.mjs";
import { stateGaps } from "./phrases-check.mjs";

const rec = { by: "head: the written rule", delegatedBy: "owner", at: "2026-12-23T03:00:00.000Z", from: "proposed" };
const made = (stamp, records) => ({ name: "Alder Sweep", domain: "alder.example", kind: "chimney service", industry: "general", offer: "chimney repair", audience: "homeowners", goals: ["leads"], competitors: [], brand: { constraints: [] }, vocabulary: ["chimney repair"],
  market: { country: "US", language: "en" }, provenance: Object.fromEntries(OWNER_FIELDS.map((f) => [f, stamp])), delegations: records ? Object.fromEntries(OWNER_FIELDS.map((f) => [f, rec])) : {} });

test("the second pass takes what the rule signed on the first", () => {
  assert.equal(classify(made("proposed", false)).ready, true);
  assert.deepEqual(classify(made("delegated", true)).notOwner, []);
});
test("a delegation with no record of who and when is still asked about", () => {
  assert.ok(classify(made("delegated", false)).notOwner.length >= 6);
});
test("phrases-check states a missing kind of search as a gap and goes on; its command never throws for it", () => {
  const rdir = fs.mkdtempSync(path.join(os.tmpdir(), "gap-")), f = path.join(rdir, "phrases-checked.json");
  fs.writeFileSync(f, JSON.stringify({ status: "ok", kept: [], missingKinds: ["compare"] }));
  assert.deepEqual(Object.keys(stateGaps({ rdir }, { missingKinds: ["compare"] })), ["compare"]);
  assert.match(JSON.parse(fs.readFileSync(f, "utf8")).gapsStated.compare, /no search of this kind/);
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "phrases-check.mjs"), "utf8");
  assert.doesNotMatch(src.slice(src.indexOf("if (isMain(")), /assertKinds/);
});
test("the signed plan's file carries the time of the signature (Windows keeps the old time on a copy)", () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "sign-by-rule.mjs"), "utf8");
  assert.equal(src.split("fs.utimesSync(path.join(approvedDir(pewp), spec.dst), t, t)").length, 3);
});
test("rivals runs again when the web search found names after its list was made", () => {
  const p = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "pipeline.json"), "utf8")).steps.find((s) => s.id === "rivals");
  assert.deepEqual(p.staleOn, ["{pewp}/research/web-rivals.json"]);

  assert.ok(p.after.includes("web-rivals"));
});
test("a held step runs again when its own program or what it reads is newer: nobody deletes a file for that (Rock City's fourth pass printed the old text)", async () => {
  const { inputNewer, evidenceState } = await import("./lib-pipeline.mjs");
  const steps = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "pipeline.json"), "utf8")).steps, w = steps.find((s) => s.id === "audit-writer");
  for (const f of ["{skill}/scripts/audit-writer.mjs", "{pewp}/research/web-rivals.json", "{pewp}/research/bing.json", "{pewp}/report.json"]) assert.ok(w.staleOn.includes(f), f);
  for (const id of ["web-rivals", "research", "local", "report-live", "client-copy"]) assert.ok(steps.find((s) => s.id === id).staleOn.some((f) => f.startsWith("{skill}/scripts/")), id);
  const at = new Map(), T = 1.7e12, io = { existsSync: (p) => at.has(p), statSync: (p) => { if (!at.has(p)) { const e = new Error("ENOENT"); e.code = "ENOENT"; throw e; } return { mtimeMs: at.get(p), size: 9, isFile: () => true, isDirectory: () => false }; }, readdirSync: () => [], readFileSync: () => "{}" };
  const vars = { pewp: "/r/.pewp", skill: "/s" }, files = [{ path: "/r/.pewp/writer.json", out: true, glob: "g", mtimeMs: T }];
  at.set("/s/scripts/audit-writer.mjs", T - 60000);
  assert.equal(inputNewer(w, vars, files, { io }), null);
  at.set("/s/scripts/audit-writer.mjs", T + 60000);
  assert.match(String(inputNewer(w, vars, files, { io })?.input), /audit-writer\.mjs$/);
});
