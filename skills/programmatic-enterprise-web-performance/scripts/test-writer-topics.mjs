// the report has a part about rivals only when one is approved (Rock City, 2026-12-23: an empty approved list, and the writer was asked for the part anyway)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reportTopics } from "./lib-writer-check.mjs";

const run = (competitors) => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), "writer-topics-"));
  fs.mkdirSync(path.join(pewp, "research"), { recursive: true }); fs.mkdirSync(path.join(pewp, "approved"), { recursive: true });
  fs.writeFileSync(path.join(pewp, "research", "rivals.json"), JSON.stringify({ rows: [{ name: "A listing site", domain: "list.test" }] }));
  if (competitors !== undefined) fs.writeFileSync(path.join(pewp, "approved", "competitors.json"), JSON.stringify(competitors));
  return reportTopics(pewp, { stations: [{ id: "rivals", steps: [{ id: "rivals", bucket: "gathered", jsonFiles: ["research/rivals.json"] }] }] });
};

test("an empty approved list: no part about rivals, and the internal sheet says why", () => {
  const r = run({ rows: [] });
  assert.ok(!r.topics.includes("rivals")); assert.deepEqual(r.left.filter((x) => x.topic === "rivals"), [{ topic: "rivals", why: "no rival was approved" }]);
});
test("one approved rival, also one without a site: the part stays", () => {
  for (const rows of [[{ name: "Real Firm", domain: "real.test" }], [{ name: "Real Firm" }]]) assert.ok(run({ rows }).topics.includes("rivals"));
});
const place = (business) => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), "writer-topics-")); fs.mkdirSync(path.join(pewp, "local"), { recursive: true });
  fs.writeFileSync(path.join(pewp, "local", "nap.json"), JSON.stringify({ site: { pages: 6, pagesWithNap: 2 } })); fs.writeFileSync(path.join(pewp, "business.json"), JSON.stringify(business));
  return reportTopics(pewp, { stations: [{ id: "local", steps: [{ id: "local", bucket: "gathered", jsonFiles: ["local/nap.json"] }] }] });
};
test("a business that names no town: no local part; one that names a town, or a file that says nothing about places: as before", () => {
  const r = place({ name: "A", reach: "country", locations: [] });
  assert.ok(!r.topics.includes("local")); assert.equal(r.left.find((x) => x.topic === "local")?.why, "the business names no town");
  for (const b of [{ name: "A", locations: [{ name: "Quillford, OR" }] }, { name: "A", locations: [{ serviceArea: ["Quillford"] }] }, { name: "A" }]) assert.ok(place(b).topics.includes("local"), JSON.stringify(b));
});
test("no approved list at all (an older run): as before", () => { assert.ok(run(undefined).topics.includes("rivals")); });
