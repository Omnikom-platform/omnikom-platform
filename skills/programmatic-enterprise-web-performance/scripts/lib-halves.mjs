// The halves of the mixed steps (capture-maps, local): which half runs, and the words of each half that does not. Never silence.
// The rule is lib-position.mjs applies(): this file holds no rule, only the reading of position.json / switches.json and the wording.
//   halvesOf(pewp, partIds) -> { halves: { <part>: { on, rule, blocked, line } }, findings: [text], notes: [text] }
//     line = null when the half runs; "not applicable: <rule id>" | "not applicable: OFF BY MANAGER: <reason>" | "BLOCKED: <question>"
//   recordHalves(pewp, result) -> <pewp>/captures/local/halves.json, merged across the steps (a half that runs clears its old line)
// No position.json = every half runs (nothing is guessed). A position.json or switches.json that cannot be read stops the run (PositionError).
import fs from "node:fs";
import path from "node:path";
import { applies, rulesOf, loadParts, validateSwitches, FINDING_TEXT, PositionError } from "./lib-position.mjs";

function readFile(f, what) {
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch (e) { throw new PositionError("cannot read " + what + " (" + f + "): " + e.message); }
}

export function readPosition(pewp) {
  const p = readFile(path.join(pewp, "position.json"), "position.json");
  const s = readFile(path.join(pewp, "switches.json"), "switches.json");
  return { position: p && typeof p === "object" ? (p.position ?? null) : null, switches: s ?? [] };
}

export function halvesOf(pewp, partIds) {
  const { position, switches } = readPosition(pewp);
  validateSwitches(switches, loadParts());
  const halves = {}, findings = [];
  for (const id of partIds) {
    const r = applies(id, position, switches);
    const line = r.blocked ? "BLOCKED: " + r.blocked : r.on ? null : "not applicable: " + (r.rule === "beta" ? r.reason : r.rule ?? r.reason);   // a part off by beta says its own betaWhy, not the rule id
    halves[id] = { on: r.on, rule: r.rule, blocked: r.blocked, line };
    if (!r.on && r.rule === "profile-none" && r.by === "rule") findings.push(FINDING_TEXT["profile-none"]);
  }
  return { halves, findings: [...new Set(findings)], notes: rulesOf(position).notes.filter((n) => position && n === "profile unknown") };
}

export function recordHalves(pewp, result) {
  const f = path.join(pewp, "captures", "local", "halves.json");
  let cur = { halves: {}, findings: [] };
  try { cur = JSON.parse(fs.readFileSync(f, "utf8")); } catch { /* first write */ }
  for (const [id, h] of Object.entries(result.halves)) { if (h.line) cur.halves[id] = h.line; else delete cur.halves[id]; }
  const ids = Object.keys(result.halves);
  cur.findings = [...new Set([...(cur.findings || []).filter((t) => !(ids.includes("listing") && t === FINDING_TEXT["profile-none"])), ...result.findings])];
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(cur, null, 1) + "\n");
  return f;
}
