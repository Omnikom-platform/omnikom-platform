// A run goes on after a stop: classify reads business.json as the first pass left it, where sign-by-rule stamped each proposed field "delegated" with its record.
// Seen on the first untouched run of 2026-12-23: "NEEDS-INPUT classify: kind not answered by the owner". Usage: node test-second-pass.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { classify, OWNER_FIELDS } from "./classify-business.mjs";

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
