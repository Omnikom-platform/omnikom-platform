#!/usr/bin/env node
// A section with nothing true left goes whole; a refused table heading takes its table along; a topic with no section is left out. No model, no browser, no run folder.
// The untouched run of 2026-12-23: both points of "what rivals do" were refused, no line that passed was about it, and the whole report was thrown away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutRefused } from "./audit-writer.mjs";
import { takeOut } from "./lib-take-out.mjs";

const D = "Buyers ask for {{research/demand.json#rows[0].product}} most of all here.", S = "The home page needs {{psi/a.json#lcp}} on a phone.", R = "One firm beside you has {{research/reviews.json#rows[0].count}} reviews.";
const answer = () => ({ verdict: D, numbers: [{ label: "searches", value: "{{research/demand.json#n}}" }], have: [], back: [D], plan: [{ fix: "speed", why: S }],
  charts: [{ kind: "demand", title: "t" }],
  sections: [{ topic: "rivals", title: "What rivals do", lede: R, points: [R, R] }, { topic: "demand", title: "Buyers", lede: D, points: [D, D] }, { topic: "site", title: "Site", lede: S, points: [S], table: { columns: ["Page", "First"], rows: [["a", "b"]] } }] });
const none = { rows: [] };

test("a section whose lines are all refused goes whole; the program's own paths move with it", () => {
  const cut = takeOut(answer(), [{ at: "$.sections[0].lede" }, { at: "$.sections[0].points[0]" }, { at: "$.sections[0].points[1]" }, { at: "$.sections[1].title" }], none);
  assert.deepEqual(cut.answer.sections.map((s) => s.topic), ["demand", "site"]);
  assert.deepEqual(cut.dropped, ["rivals"]);
  assert.ok(!JSON.stringify(cut.answer).includes("beside you"));
  assert.deepEqual(cut.mine, ["$.sections[0].title"]);
});
test("cutRefused: the gate no longer asks for the topic that went, and nothing refused is left", () => {
  let asked = null;
  const r = cutRefused(answer(), ["$.sections[0].points[0]: the words \"x\": no", "$.sections[0].points[1]: no", "$.sections[0].lede: no"], none, (a, dropped) => { asked = dropped; return { lines: dropped.includes("rivals") ? [] : ["$.sections: a gathered topic has no section: rivals"] }; });
  assert.deepEqual(asked, ["rivals"]);
  assert.equal(r.answer.sections.length, 2);
});
test("cutRefused: a gathered topic the answer never wrote about is left out; any other line about the whole still refuses the answer", () => {
  const r = cutRefused(answer(), ["$.sections: a gathered topic has no section: reviews"], none, (a, dropped) => ({ lines: dropped.includes("reviews") ? [] : ["x"] }));
  assert.deepEqual(r.dropped, ["reviews"]);
  assert.equal(cutRefused(answer(), ["the answer holds two verdicts"], none, () => ({ lines: [] })), null);
});
test("a refused table heading takes the table out, the section stands", () => {
  const cut = takeOut(answer(), [{ at: "$.sections[2].table.columns[1]" }], none);
  assert.equal(cut.answer.sections[2].table, undefined);
  assert.equal(cut.dropped.length, 0);
});
test("nothing left at all: null, so nothing is printed", () => {
  const a = answer(); a.sections = [a.sections[0]]; a.numbers = [];
  assert.equal(takeOut(a, [{ at: "$.sections[0].lede" }], none), null);
});
