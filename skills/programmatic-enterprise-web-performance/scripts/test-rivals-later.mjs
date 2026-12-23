// The run signs the rivals while research is still to come: research leaves them to the competitors step (--rivals-later), so the signed cost stays true
// (seen on the first untouched run, 2026-12-23: "the competitor list is not the approved plan's"). Usage: node test-rivals-later.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { plannedCompetitors, costDocument, costGate } from "./research.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

test("a rival list signed after the cost changes nothing for research with --rivals-later, and does without it", () => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), "rivals-later-")), dir = path.join(pewp, "approved");
    fs.mkdirSync(dir);
    const ctx = { pewp, business: {}, loc: { target: "https://made-up.example/" } }, plan = (o) => ({ calls: { Bing: 61 }, total: 61, sites: plannedCompetitors(ctx, o) });
    const cost = Buffer.from(JSON.stringify(costDocument(plan({ rivalsLater: true }))));
    fs.writeFileSync(path.join(dir, "research-cost.json"), cost);
    fs.writeFileSync(path.join(dir, "approved.json"), JSON.stringify({ "research-cost": { approvedBy: "rule", approvedAt: "2026-12-23T00:00:00Z", files: { "research-cost.json": sha(cost) }, sha256: sha(cost) } }));
    fs.writeFileSync(path.join(dir, "competitors.json"), JSON.stringify({ rows: [{ name: "Made Up Rival", domain: "rival.example" }] }));
    assert.deepEqual(plannedCompetitors(ctx, {}), ["rival.example"]);
    assert.deepEqual(plannedCompetitors(ctx, { rivalsLater: true }), []);
    const later = costGate(ctx, plan({ rivalsLater: true }), 40), now = costGate(ctx, plan({}), 40);
    assert.doesNotMatch(String(later.reason || ""), /competitor list is not the approved/);
    assert.equal(now.ok, false);
});

test("the run gives the option to the plan and to the research, and the competitors step comes after both and after the signature", () => {
  const steps = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")).steps, of = (id) => steps.find((s) => s.id === id);
  for (const id of ["research-plan", "research"]) assert.ok(of(id).args.includes("--rivals-later"), id);
  for (const id of ["research", "approve-competitors"]) assert.ok(of("competitors").dependsOn.includes(id), id);
});
