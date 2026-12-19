// Proof of tools/part-plan/plan.mjs: the glue gives the same plan as lib-position plan() on every case of cases.json (TEST rows, invented businesses).
// Standalone: node tools/part-plan/test/plan.test.mjs. tools/omnikom-cli/test/run.mjs imports it, so a failure throws at the end.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { planOfAnswers, applyListOf } from "../plan.mjs";
import { plan, positionOf, loadParts } from "../../../skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs";

const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL("./cases.json", import.meta.url)), "utf8"));
const parts = loadParts();
const J = (v) => JSON.stringify(v);
const results = [];
const test = (name, fn) => { try { const bad = fn(); results.push({ name, bad: bad || null }); } catch (e) { results.push({ name, bad: String(e && e.message || e) }); } };

test("the glue equals lib-position plan() on every case", () => {
  const bad = [];
  for (const c of cases) {
    const got = planOfAnswers(c.answers, c.switches, parts);
    const want = plan(positionOf(c.answers), c.switches, undefined, parts);
    if (J(got) !== J(want)) { bad.push(c.name + ": the glue differs from lib plan()"); continue; }
    const off = got.parts.filter((r) => r.mode === "OFF" && r.by === "rule" && r.rule !== "beta").map((r) => r.id).sort();
    if (J(off) !== J(c.off)) bad.push(c.name + ": rule-off " + J(off) + " want " + J(c.off));
    for (const r of c.noRule || []) if (got.fired.includes(r)) bad.push(c.name + ": fired " + r);
    const forums = got.parts.find((p) => p.id === "forums");
    if (!forums || forums.mode !== "OFF" || forums.rule !== "beta") bad.push(c.name + ": forums is not OFF by beta");
    for (const id of c.managerOn || []) { const p = got.parts.find((x) => x.id === id); if (!p || p.mode !== "ON" || p.by !== "manager") bad.push(c.name + ": " + id + " not ON by manager"); }
    for (const id of c.managerOff || []) { const p = got.parts.find((x) => x.id === id); if (!p || p.mode !== "OFF" || p.by !== "manager") bad.push(c.name + ": " + id + " not OFF by manager"); }
  }
  return bad.length ? bad.join("; ") : null;
});

test("the half-filled position (site and reach, no place row) does not fire profile-none", () => {
  const c = cases.find((x) => x.name.startsWith("half-filled"));
  if (!c) return "no half-filled row in cases.json";
  const got = planOfAnswers(c.answers, c.switches, parts);
  return got.fired.includes("profile-none") ? "profile-none fired" : (got.parts.find((p) => p.id === "listing").mode === "ON" ? null : "listing is not ON");
});

test("applyListOf is the whole board: one entry per part, off with its rule id for a criteria part, on for the rest", () => {
  const c = cases.find((x) => x.off.length > 0);
  if (!c) return "no case with a rule-off part";
  const got = planOfAnswers(c.answers, c.switches, parts);
  const list = applyListOf(got);
  if (list.length !== got.parts.length) return "entries " + list.length + " want " + got.parts.length;
  if (new Set(list.map((e) => e.part)).size !== list.length) return "a part appears twice";
  const bad = [];
  for (const r of got.parts) {
    const e = list.find((x) => x.part === r.id);
    if (!e) { bad.push(r.id + ": no entry"); continue; }
    if (r.on) { if (e.mode !== "on" || "reason" in e) bad.push(r.id + ": want on, got " + J(e)); }
    else if (e.mode !== "off" || e.reason !== r.rule || !e.reason) bad.push(r.id + ": want off with " + r.rule + ", got " + J(e));
  }
  if (!list.some((e) => e.mode === "on") || !list.some((e) => e.mode === "off")) bad.push("the case must hold both on and off entries");
  return bad.length ? bad.join("; ") : null;
});

test("20 parts are planned with no engine-parts.json read from disk (no parts passed, no env file)", () => {
  const was = process.env.PEWP_ENGINE_PARTS, real = fs.readFileSync, reads = [];
  delete process.env.PEWP_ENGINE_PARTS;
  fs.readFileSync = function (f, ...rest) { if (/engine-parts/.test(String(f))) { reads.push(String(f)); throw Object.assign(new Error("ENOENT " + f), { code: "ENOENT" }); } return real.call(this, f, ...rest); };
  try {
    const got = planOfAnswers([], []);
    if (got.parts.length !== 20) return "parts planned: " + got.parts.length;
    return reads.length ? "read from disk: " + reads.join(", ") : null;
  } catch (e) { return "threw: " + (e && e.message || e); } finally { fs.readFileSync = real; if (was === undefined) delete process.env.PEWP_ENGINE_PARTS; else process.env.PEWP_ENGINE_PARTS = was; }
});

test("cases.json holds the 14 rows", () => (cases.length === 14 ? null : "rows: " + cases.length));

let failed = 0;
for (const r of results) { console.log((r.bad ? "FAIL " : "ok   ") + r.name + (r.bad ? " :: " + r.bad : "")); if (r.bad) failed++; }
if (failed) throw new Error("part-plan: " + failed + " failed");
