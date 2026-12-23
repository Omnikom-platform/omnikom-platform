// The business position as the engine reads it: the three rules, which engine parts apply, and the plan of every part and step BEFORE a step runs.
// ONE home for the rules (site-none, profile-none, not-local): plan(), the runners and the mixed steps (capture-maps, local) all ask this file; none holds a rule of its own.
// The list of parts, the steps each serves and the rule that turns each off is schemas/engine-parts.json (the one list; test-position.mjs holds it).
//
//   rulesOf(position)                               -> { fired: [rule id], notes: ["profile unknown", "reach unknown"] }   position null = not given: nothing fires
//   applies(part, position, switches, parts?)       -> { id, on, mode: "ON"|"OFF", rule, reason, by: "rule"|"manager"|null, blocked: null|"needs <question>: <what to give>" }
//                                                      part = a part id or a part object; on:true with blocked set = the manager turned it ON over a rule whose fact is missing
//   plan(position, switches, manifest, parts?)      -> { position: "given"|"not given", fired, notes, findings: [{rule, text}],
//                                                        parts: [{id, mode, rule, reason, by, blocked}], steps: [{id, mode: "ON"|"OFF"|"BLOCKED", rule, reason, by, halves: [{part, rule, reason}]}] }
//   loadParts(file?), validateParts(parts), validateSwitches(switches, parts), PositionError, RULE_IDS, RULE_TEXT, FINDING_TEXT, MISSING_FACT
//   positionOf(answers)                             -> the position object from a list of answer rows { question, item, value } (position.mjs, take.mjs, staff-beta build it here; no node: API, never throws); no place row = no places key
// switches = the manager's rows only: [{ part, mode: "on"|"off", reason (3-200 characters), by_staff, at }]. A part with no row is auto: the rule decides.
// position (position.json): { site: "<url>"|"none", reach: "local"|"one-state"|"several-states"|"country"|"online"|"<custom text>", places: [{ id, kind, city, state, address, profile: "<url or place id>"|"none"|"unknown" }], ... }
// A part may also carry betaSteps { "<step>": "<line>" }: only those steps are OFF by beta (SKIPPED with the line); the part stays ON, its other steps run, and a manager's word over the part wins.
// With no parts passed, loadParts() returns the list imported from engine-parts.json (a JSON import: a deployed bundle carries it, no disk read). Only a file argument or env PEWP_ENGINE_PARTS (a test's own list) reads a file from disk.
import fs from "node:fs";
import path from "node:path";
import engineParts from "../schemas/engine-parts.json" with { type: "json" };

export const RULE_IDS = ["site-none", "profile-none", "not-local"];
export const RULE_TEXT = {
  "site-none": "the business has no site (position.site is none)",
  "profile-none": "the business has no Google business profile (no place has one)",
  "not-local": "the business is not local (position.reach is not local and it has no branch)",
};
export const FINDING_TEXT = {
  "site-none": "has no site",
  "profile-none": "has no Google business profile",
  "not-local": "is not a local business",
};
// a rule that stays on although the manager turned its part ON: the fact the part needs is still missing, so nothing runs on a guess
export const MISSING_FACT = {
  "site-none": "needs position.site: give the live url",
  "profile-none": "needs position.place: give the Google business profile of a place",
};
export class PositionError extends Error {}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function loadParts(file) {
  const f = file || process.env.PEWP_ENGINE_PARTS;
  if (!f) { const own = structuredClone(engineParts); validateParts(own); return own; }
  let parts;
  try { parts = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch (e) { throw new PositionError("cannot read the engine parts " + f + ": " + (e.code || e.message)); }
  validateParts(parts);
  return parts;
}

// The position object from answer rows. Reads question, item and value only; a row that is not an object, or whose question does not start with "position.", is skipped; the last answer per question wins.
// No "position.place" row = no places key: an empty list would read as "no place has a profile" (rule profile-none) on a fact nobody gave. Node-free: it loads in Deno and in a browser.
export function positionOf(answers) {
  const byId = {}, places = [];
  for (const a of Array.isArray(answers) ? answers : []) {
    if (!isObj(a) || typeof a.question !== "string" || !a.question.startsWith("position.")) continue;
    if (a.question === "position.place") { places.push({ id: a.item, ...(isObj(a.value) ? a.value : {}) }); continue; }
    byId[a.question] = a;
  }
  const v = (id, d) => (byId[id] ? byId[id].value : d);
  const position = { industry: v("position.industry"), type: v("position.type"), site: v("position.site"), reach: v("position.reach"), states: v("position.states", []), cities: v("position.cities", []), serves: v("position.serves", []),
    showsAddress: v("position.showsAddress", null), licenceStates: v("position.licenceStates", []), country: v("position.country", "US"), language: v("position.language", "en") };
  if (places.length) position.places = places;
  return position;
}

export function validateParts(parts) {
  if (!Array.isArray(parts)) throw new PositionError("engine parts must be a list");
  const seen = new Set();
  for (const p of parts) {
    if (!isObj(p) || typeof p.id !== "string" || !p.id) throw new PositionError("an engine part has no id");
    if (seen.has(p.id)) throw new PositionError("engine part " + p.id + " is listed twice");
    seen.add(p.id);
    if (!Array.isArray(p.steps) || !Array.isArray(p.offWhen)) throw new PositionError("engine part " + p.id + " needs steps and offWhen lists");
    if (p.beta !== undefined && p.beta !== "off") throw new PositionError("engine part " + p.id + " has the beta value " + JSON.stringify(p.beta) + ": it is absent or \"off\"");
    if (p.beta === "off" && (typeof p.betaWhy !== "string" || p.betaWhy.trim() === "")) throw new PositionError("engine part " + p.id + " is beta-off and needs a betaWhy: the line that says why it is not in the beta");
    if (p.betaSteps !== undefined) {   // a step-level beta mark: { "<step of this part>": "<the line that says why it is not in the beta>" }; the part itself stays as it is
      if (!isObj(p.betaSteps)) throw new PositionError("engine part " + p.id + " has a betaSteps that is not a map of step to line");
      for (const [id, line] of Object.entries(p.betaSteps)) {
        if (!p.steps.includes(id)) throw new PositionError("engine part " + p.id + " has a betaSteps entry for " + id + ", a step it does not hold");
        if (typeof line !== "string" || line.trim() === "") throw new PositionError("engine part " + p.id + " has a betaSteps entry for " + id + " with no line: say why it is not in the beta");
      }
    }
    for (const r of p.offWhen) if (!RULE_IDS.includes(r)) throw new PositionError("engine part " + p.id + " names the unknown rule " + r);
  }
  return parts;
}

export function validateSwitches(switches, parts) {
  if (switches == null) return [];
  if (!Array.isArray(switches)) throw new PositionError("switches must be a list of rows");
  const seen = new Set();
  for (const s of switches) {
    if (!isObj(s)) throw new PositionError("a switch row must be an object");
    if (!parts.some((p) => p.id === s.part)) throw new PositionError("switch names the unknown part " + JSON.stringify(s.part));
    if (s.mode !== "on" && s.mode !== "off") throw new PositionError("switch " + s.part + ": mode must be on or off (auto is never stored), got " + JSON.stringify(s.mode));
    if (typeof s.reason !== "string" || s.reason.trim().length < 3 || s.reason.length > 200) throw new PositionError("switch " + s.part + ": the reason must be 3 to 200 characters");
    if (seen.has(s.part)) throw new PositionError("switch " + s.part + " has two rows");
    seen.add(s.part);
  }
  return switches;
}

// The engine part ids of migration 56 (PLATFORM): the ONE line that ends with "-- engine-parts:", its array['a', 'b', ...] in order. null when there is no such line or more than one (the caller fails closed).
export function migrationParts(sqlText) {
  const lines = String(sqlText).split(/\r?\n/).filter((l) => /--\s*engine-parts:\s*$/.test(l));
  if (lines.length !== 1) return null;
  const m = lines[0].match(/array\[([^\]]*)\]/);
  if (!m) return null;
  const ids = [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
  return ids.length ? ids : null;
}

// The place rules (one copy: position.mjs, which writes position.json, imports this).
export function placeFaults(v) {
  const f = [];
  if (!v || typeof v !== "object") return ["a place is { kind, city, state, address, profile }"];
  if (v.kind !== "branch" && v.kind !== "served") f.push("kind must be branch or served");
  if (!String(v.city || "").trim()) f.push("a place needs a city");
  if (!/^[A-Z]{2}$/.test(String(v.state))) f.push("state must be two capital letters");
  if (v.kind === "branch" && !String(v.address || "").trim()) f.push("a branch needs an address");
  if (v.kind === "served" && v.address != null) f.push("a city served has no address (the address is for a branch)");
  if (!/^(none|unknown|https?:\/\/\S+|[A-Za-z0-9_-]{10,})$/.test(String(v.profile))) f.push("profile must be a link, a place id, none or unknown");
  return f;
}

// the three rules; a fact nobody gave never fires a rule (it goes into notes instead)
export function rulesOf(position) {
  const fired = [], notes = [];
  if (!isObj(position)) return { fired, notes: ["profile unknown", "reach unknown"] };
  if (position.site === "none") fired.push("site-none");
  const places = position.places;
  if (places === undefined) notes.push("profile unknown");
  else {
    if (!Array.isArray(places)) throw new PositionError("position.places must be a list");
    const profiles = places.map((p) => (isObj(p) ? p.profile : undefined));
    const isUrl = (v) => typeof v === "string" && v !== "" && v !== "none" && v !== "unknown";
    if (profiles.some(isUrl)) { /* one place with a profile: the rule does not fire */ }
    else if (profiles.some((v) => !(v === "none"))) notes.push("profile unknown");
    else fired.push("profile-none");
  }
  const reach = position.reach;
  const hasBranch = Array.isArray(places) && places.some((p) => isObj(p) && p.kind === "branch");
  if (typeof reach === "string" && reach.trim() !== "") { if (reach !== "local" && !hasBranch) fired.push("not-local"); }   // a place customers can visit is local for maps and directories, whatever the reach (HEAD 2026-12-12)
  else notes.push("reach unknown");
  return { fired, notes };
}

const findPart = (part, parts) => {
  if (isObj(part)) return part;
  const p = (parts || loadParts()).find((x) => x.id === part);
  if (!p) throw new PositionError("unknown engine part " + JSON.stringify(part));
  return p;
};

export function applies(part, position, switches, parts) {
  const p = findPart(part, parts), { fired } = rulesOf(position);
  const hit = (p.offWhen || []).find((r) => fired.includes(r)) ?? null;
  const row = (switches || []).find((s) => s.part === p.id);
  const out = (on, rule, reason, by, blocked = null) => ({ id: p.id, on, mode: on ? "ON" : "OFF", rule, reason, by, blocked });
  if (row && row.mode === "off") return out(false, null, "OFF BY MANAGER: " + row.reason, "manager");
  if (row && row.mode === "on") return hit ? out(true, hit, "ON BY MANAGER over " + hit + ": " + row.reason, "manager", MISSING_FACT[hit] ?? null) : out(true, null, "ON BY MANAGER: " + row.reason, "manager");
  if (hit) return out(false, hit, RULE_TEXT[hit], "rule");
  if (p.beta === "off") return out(false, "beta", p.betaWhy, "rule");
  return out(true, null, null, null);
}

// The two files of a run folder (<pewp>/position.json, <pewp>/switches.json) read in ONE place: start.mjs, live-target.mjs and the profile all call this.
// position.json is { position: {...}, answers: [...] } (what position.mjs writes) or a bare position object; a file that is not there is null / []; a file that cannot be read is a PositionError that names it.
export function readPositionFiles(pewp) {
  const read = (name) => {
    const f = path.join(pewp, name);
    if (!fs.existsSync(f)) return { f: null, j: undefined };
    try { return { f, j: JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")) }; } catch (e) { throw new PositionError(name + " in " + pewp + " cannot be read: " + (e.code || e.message)); }
  };
  const p = read("position.json"), s = read("switches.json");
  if (p.f && !isObj(p.j)) throw new PositionError("position.json in " + pewp + " is refused: it holds " + (Array.isArray(p.j) ? "a list" : "no object") + ", not a position");
  if (s.f && !Array.isArray(s.j)) throw new PositionError("switches.json in " + pewp + " is refused: it is not a list of rows");
  return { position: p.f ? ("answers" in p.j && p.j.position === null ? null : (isObj(p.j.position) ? p.j.position : p.j)) : null, switches: s.f ? s.j : [], files: { position: p.f, switches: s.f } };
}

const skipList = (step) => (Array.isArray(step.skipWhen) ? step.skipWhen : step.skipWhen ? [step.skipWhen] : []);

export function plan(position, switches, manifest, parts) {
  const list = validateParts(parts || loadParts()), rows = validateSwitches(switches, list);
  const { fired, notes } = rulesOf(position);
  const partRows = list.map((p) => applies(p, position, rows, list));
  // the line that turns ONE step off by beta for one part: the whole part is beta-off, or the part is ON on its own (never over a manager's word) and names the step in betaSteps
  const betaLine = (p, a, id) => (a.rule === "beta" ? (isObj(p.betaSteps) && typeof p.betaSteps[id] === "string" ? p.betaSteps[id] : a.reason) : a.on && a.by !== "manager" && isObj(p.betaSteps) && typeof p.betaSteps[id] === "string" ? p.betaSteps[id] : null);
  const steps = [];
  for (const s of (isObj(manifest) && Array.isArray(manifest.steps)) ? manifest.steps : []) {
    const mine = partRows.filter((_, i) => list[i].steps.includes(s.id)), mineParts = list.filter((p) => p.steps.includes(s.id)), betaLines = mine.map((a, i) => betaLine(mineParts[i], a, s.id)), halves = mine.filter((a) => !a.on).map((a) => ({ part: a.id, rule: a.rule, reason: a.reason }));
    const row = (mode, rule, reason, by, h = []) => ({ id: s.id, mode, rule, reason, by, halves: h });
    const rule = skipList(s).find((r) => fired.includes(r));
    const forced = mine.filter((a) => a.by === "manager" && a.on);
    if (rule && !forced.length) steps.push(row("OFF", rule, RULE_TEXT[rule], "rule"));
    else if (rule && forced.every((a) => a.blocked)) steps.push(row("BLOCKED", rule, forced[0].blocked, "manager"));
    else if (betaLines.some(Boolean) && mine.every((a, i) => betaLines[i] || !a.on)) steps.push(row("OFF", "beta", betaLines.find(Boolean), "rule"));   // every part it serves is off or bars it: a rule that turns one part off never brings a barred reader back
    else if (mine.length && mine.every((a) => !a.on && a.by === "manager")) steps.push(row("OFF", null, mine[0].reason, "manager"));
    else steps.push(row("ON", forced.length ? forced[0].rule : null, forced.length ? forced[0].reason : null, forced.length ? "manager" : null, halves));
  }
  return { position: isObj(position) ? "given" : "not given", fired, notes, findings: fired.filter((r) => r === "profile-none" || r === "site-none").map((r) => ({ rule: r, text: FINDING_TEXT[r] })), parts: partRows, steps };
}
