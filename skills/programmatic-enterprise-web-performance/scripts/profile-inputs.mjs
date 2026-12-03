// Profile input contract (INPUT-CONTRACT, K1): schemas/profile-inputs.json holds one row per fact the profile needs. This module loads it, validates it,
// validates a filled run (collected.json + answers.json) and gives intake.mjs its list of needed fields. Row shape: { id, group, type, check, who, writer?,
// firstStep, requiredAt[], routes[], sourceOrder?, aliases?, private?, personOwned?, noneOk?, appliesTo?, values?, why }. A filled value is
// { value, source: { kind, address, capture }, date, by, state } and state is read | none | not-read | blocked | ambiguous; only "read" carries a value.
// The file is found beside the scripts (../schemas) or at PEWP_PROFILE_INPUTS (a copy of the scripts folder, as the mutant runs use, has no schemas folder).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const contractFile = () => process.env.PEWP_PROFILE_INPUTS || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schemas", "profile-inputs.json");
export const loadContract = (file = contractFile()) => JSON.parse(fs.readFileSync(file, "utf8"));
export const STEPS = ["collect", "intake", "plan", "contract", "site", "go-live"];
export const STATES = ["read", "none", "not-read", "blocked", "ambiguous"];
const WHO = ["collector", "client", "operator", "build", "default"], SOURCE_ORDER = ["old-site", "public-profile", "form", "default-or-none"], ROUTES = ["with-site", "no-site"];
// The floor: ids no contract may lose (the intake need list, the seed, the no-site proof and the five groups' anchors).
export const REQUIRED_IDS = ["name", "market.language", "market.country", "domain", "kind", "offer", "audience", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState", "proof.primary", "proof.second", "demand.searches", "content.about", "leads.recipients"];
const rowsOf = (c) => (c.rows || []).filter((r) => r.id);

// one named check per row; intake and the fixture validator use the same table
export const CHECKS = {
  any: () => true,
  text: (v) => !!String(v ?? "").trim(),
  present: (v) => !!v,
  country2: (v) => /^[A-Z]{2}$/.test(String(v ?? "")),
  lang2: (v) => /^[a-z]{2}$/.test(String(v ?? "")),
  nonEmptyList: (v) => Array.isArray(v) ? v.length > 0 : !!v && typeof v === "object",
  arrayDefined: (v) => Array.isArray(v),
  defined: (v) => v !== undefined,
  bool: (v) => typeof v === "boolean",
  enum: (v, row) => (row.values || []).includes(v),
};

export function validateContract(c) {
  const errors = [], ids = new Set(), seen = {};
  for (const r of rowsOf(c)) {
    if (ids.has(r.id)) errors.push("duplicate row id: " + r.id); ids.add(r.id);
    if (!/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/.test(r.id)) errors.push("row id is not one dotted name: " + r.id);
    if (!WHO.includes(r.who)) errors.push("unknown who \"" + r.who + "\": " + r.id);
    if (!(r.check in CHECKS)) errors.push("unknown check \"" + r.check + "\": " + r.id);
    if (!STEPS.includes(r.firstStep)) errors.push("unknown firstStep \"" + r.firstStep + "\": " + r.id);
    if (!Array.isArray(r.requiredAt) || r.requiredAt.some((s) => !STEPS.includes(s))) errors.push("requiredAt is not a list of steps: " + r.id);
    if (!Array.isArray(r.routes) || !r.routes.length || r.routes.some((x) => !ROUTES.includes(x))) errors.push("routes is not a list of routes: " + r.id);
    if (r.sourceOrder && r.sourceOrder.some((s) => !SOURCE_ORDER.includes(s))) errors.push("unknown sourceOrder: " + r.id);
    if (r.who === "collector" && !r.writer) errors.push("collector row has no writer: " + r.id);
    for (const a of r.aliases || []) { if (seen[a] && seen[a] !== r.id) errors.push("alias " + a + " is claimed by " + seen[a] + " and " + r.id); seen[a] = r.id; }
  }
  for (const id of REQUIRED_IDS) if (!ids.has(id)) errors.push("required row missing from the contract: " + id);
  return { ok: !errors.length, errors };
}
export function aliasMap(c) { const m = {}; for (const r of rowsOf(c)) for (const a of r.aliases || []) m[a] = r.id; return m; }
// intake.mjs: the rows it must have answered before it writes business.json, in contract order
export const intakeNeed = (c) => rowsOf(c).filter((r) => ["collect", "intake"].includes(r.firstStep) && r.requiredAt.includes("intake") && r.check !== "any");

// Validate one filled run at a step. collected = { route, scope, values: { id: filled } }, answers = { values, publishes?: [ids a page would show] }.
export function validateFixture(c, collected, answers, { step = "plan" } = {}) {
  const errors = [], resolved = {}, route = collected.route, scope = collected.scope || "local";
  const rows = Object.fromEntries(rowsOf(c).map((r) => [r.id, r]));
  const both = { ...(collected.values || {}) };
  for (const [id, f] of Object.entries(answers.values || {})) { const r = rows[id]; if (!both[id] || !r || r.who !== "collector" || r.personOwned) both[id] = f; } // a person's answer wins on a personOwned row
  for (const [id, f] of Object.entries(both)) {
    const r = rows[id];
    if (!r) { errors.push("value for a row the contract does not have: " + id); continue; }
    if (!STATES.includes(f.state)) { errors.push("unknown state \"" + f.state + "\": " + id); continue; }
    if (f.state !== "read" && f.value !== undefined) errors.push("state \"" + f.state + "\" carries a value: " + id);
    if (f.state === "read") { if (f.value === undefined || !f.source?.kind || !f.date || !f.by) errors.push("a read value needs value, source, date and by: " + id); else if (!CHECKS[r.check](f.value, r)) errors.push("value fails check " + r.check + ": " + id); }
    if (r.who === "collector" && f.by && f.by !== r.writer && collected.values?.[id] === f) errors.push("written by " + f.by + ", row writer is " + r.writer + ": " + id);
    if (f.private && !r.private) errors.push("private value on a row not flagged private: " + id);
    resolved[id] = f;
  }
  for (const id of answers.publishes || []) if (rows[id]?.private) errors.push("private row published: " + id);
  for (const r of rowsOf(c)) {
    if (!r.requiredAt.includes(step) || !r.routes.includes(route) || (r.appliesTo === "local" && scope !== "local") || (r.appliesTo === "licensed" && !both["credentials.licenseNumber"])) continue;
    const f = both[r.id], filled = f && (f.state === "read" || (f.state === "none" && r.noneOk));
    if (!filled) errors.push("required row missing: " + r.id);
  }
  return { ok: !errors.length, errors, resolved };
}
