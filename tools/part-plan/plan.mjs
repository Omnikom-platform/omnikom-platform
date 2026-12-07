// The glue between the answer rows of a workspace and the one rule, lib-position.mjs plan(). It holds no rule of its own: it only turns rows into the input plan() reads.
// Node-free (no fs, no process): it loads in Deno (the staff-beta door) and in node (the CLI tests).
import { plan, positionOf, loadParts } from "../../skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs";

export { plan, positionOf, loadParts };

/** answer rows { question, item, value } + switch rows + the parts list (or none: the shipped list) -> the plan of lib-position */
export function planOfAnswers(answers, switches, parts) {
  return plan(positionOf(answers), switches, undefined, parts);
}

/** engine_parts rows { part, mode, reason, by_staff } -> the switch rows plan() reads: only a part a manager holds (by_staff set) is a switch */
export function switchesOfRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && r.by_staff).map((r) => ({
    part: r.part,
    mode: r.mode === "on" ? "on" : "off",
    reason: typeof r.reason === "string" && r.reason.trim().length >= 3 ? r.reason.slice(0, 200) : "held by a manager",
  }));
}

/** the plan -> the list service.apply_plan takes: [{ part, mode: on|off, reason: the rule id when off }] (the database skips a part a manager holds) */
export function applyListOf(result) {
  return result.parts.map((p) => (p.on ? { part: p.id, mode: "on" } : { part: p.id, mode: "off", reason: p.rule ?? "rule" }));
}
