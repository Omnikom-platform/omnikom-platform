// The stations of the audit (AB-1): pipeline.json groups its steps into stations; a station is CLOSED when nothing in it is left for an agent to judge.
// Pure functions only: no file is read or written here, nothing is printed, the process is never exited. `omnikom seo station` and `omnikom seo rule` (tools/omnikom-cli/commands/seo.mjs)
// take the rows from statusSeo, read and write the two files, and call this.
//
// API (named exports):
//   stationsOf(manifest)                                    -> [{ id, what, steps: [step id, in file order] }]   [] when the manifest declares no stations; an onDemand step is in no station's list (nothing owes it)
//   isApproval(def)                                         -> true for a step that is signed or confirmed: def.needsPerson is true, or its id starts with approve- or confirm- (lib-pipeline.mjs [approval-id] keeps the ids so)
//   waitsOnly(row, stateOf)                                 -> true for a row that only waits for other steps ("BLOCKED: waits for ..." or "BLOCKED: missing input ... (written by ...)" with a writer not RUN); stateOf(id) -> state, without it a "written by" row waits
//   rulingCounts(ruling, row, def, stateOf)                 -> true when the ruling counts for the row (the one test: the sheet and the runner both use it; def is the manifest step)
//   kindOf(row)                                             -> "done" | "not-run" | "by-rule" | "judge"
//   buildSheet(manifest, rows, rulings, { station })        -> { ok, stations: [{ id, what, verdict, toJudge, notRun, counts, open: [{ id, state, detail, ruling }] }] }   throws StationError (exit 2) for an unknown station id
//   sheetText(sheet)                                        -> the sheet as text: one verdict line per station, then one line per listed step
//   ruleStep(manifest, rows, rulings, { step, why, by, now }) -> the new rulings object, or throws StationError ("REFUSED: ...", exit 1; exit 2 for a step the manifest does not have)
// What an agent must judge (kind "judge"): a row whose state is BLOCKED, WAITING, PARTIAL or FAILED, or SKIPPED by the step's own script (the row has no `rule`).
// Not to judge: RUN; SKIPPED with a `rule` (the manifest's own skip, kind "by-rule"); NOT RUN (nothing happened yet: it only keeps its station OPEN).
// Never ruled away: an approval (isApproval: it is signed) and a row that only waits (waitsOnly: judge the steps it waits for instead).
// A ruling is { ruling: "not gathered", why, by, at, state, detail } (state and detail are the row's at ruling time). It counts only while the row still has that state and detail.
// A station is CLOSED when every step is RUN, skipped by rule, PARTIAL where the manifest says partialSettles, or to judge with a ruling that counts.
import { RULE_IDS } from "./lib-position.mjs";

// The `rule` value of a step the runner skipped because every source it depends on was ruled "not gathered" (AB-11: tools/omnikom-cli/lib/seo-run.mjs writes it, scripts/client-profile.mjs reads it).
// The sheet reads such a row as skipped by rule; the client profile reads it as NOT GATHERED (only the rules below are "not applicable").
export const SOURCE_RULED = "source-ruled";
// The `rule` values of a step the runner skipped because of the business's position (the three rule ids of lib-position.mjs) or because the manager turned its part OFF ("manager"):
// the client profile reads them as NOT APPLICABLE, never as missing.
export const NOT_APPLICABLE_RULES = [...RULE_IDS, "manager"];

export const STATES = ["RUN", "SKIPPED", "BLOCKED", "WAITING", "PARTIAL", "FAILED", "NOT RUN", "HELD"];

export class StationError extends Error {
  constructor(message, exit = 1) { super(message); this.name = "StationError"; this.exit = exit; }
}
const refused = (what, exit = 1) => new StationError(`REFUSED: ${what}`, exit);

export function stationsOf(manifest) {
  const steps = Array.isArray(manifest && manifest.steps) ? manifest.steps : [];
  return (Array.isArray(manifest && manifest.stations) ? manifest.stations : []).map((s) => ({ id: s.id, what: s.what, steps: steps.filter((x) => x.station === s.id && !x.onDemand).map((x) => x.id) }));
}

const byRule = (row) => row.state === "SKIPPED" && Boolean(row.rule);
export const kindOf = (row) => (row.state === "RUN" ? "done" : row.state === "NOT RUN" ? "not-run" : row.state === "HELD" || byRule(row) ? "by-rule" : "judge");
// THE ONE TEST OF "THIS RULING COUNTS" (AB-11), used by the sheet below and by the runner (tools/omnikom-cli/lib/seo-run.mjs): the ruling says "not gathered", its state and detail
// equal the row of THIS run, the row is one an agent judges, the step is not an approval (isApproval: an approval is signed, never ruled away) and the row does not only wait (waitsOnly: judge what it waits for).
// def is the step of the manifest; without it the approval check is left out. stateOf(id) gives the state of a step; without it a "written by" row counts as waiting (fail closed).
const WAITS = "BLOCKED: waits for ", MISSING = "BLOCKED: missing input ", UNBLOCKS = " | unblocks: ";
export const isApproval = (def) => def?.needsPerson === true || /^(approve|confirm)-/.test(def?.id ?? "");
// the steps a row waits for: the ones named after "waits for", or the writers named in "(written by a, b)" that are not RUN or SKIPPED (a done source: the block is the step's own); [] when the row does not only wait
const waitedFor = (row, stateOf) => {
  const detail = String(row?.detail ?? ""), head = detail.split(UNBLOCKS)[0];
  if (row?.state === "BLOCKED" && detail.startsWith(WAITS)) return head.slice(WAITS.length).split(", ").map((x) => x.replace(/\s*\(.*$/, "").trim()).filter(Boolean);
  if (!detail.startsWith(MISSING)) return [];
  return [...head.matchAll(/\(written by ([^)]*)\)/g)].flatMap((m) => m[1].split(",").map((x) => x.trim()).filter(Boolean)).filter((id) => !stateOf || !["RUN", "SKIPPED"].includes(stateOf(id)));
};
export const waitsOnly = (row, stateOf) => (row?.state === "BLOCKED" && String(row.detail ?? "").startsWith(WAITS)) || waitedFor(row, stateOf).length > 0;
export const rulingCounts = (ruling, row, def, stateOf) => Boolean(ruling) && kindOf(row) === "judge" && !(def && isApproval(def)) && !waitsOnly(row, stateOf) && ruling.ruling === "not gathered" && ruling.state === row.state && ruling.detail === row.detail;
const closes = (row, ruling, def, stateOf) => {
  const kind = kindOf(row);
  // a step that ended PARTIAL and whose manifest entry says partialSettles gave what it has: nobody has to judge it (HEAD 2026-12-23 4:02 AM); it stays listed on the sheet with its line
  const settled = row.state === "PARTIAL" && def?.partialSettles === true;
  return kind === "done" || kind === "by-rule" || settled || (kind === "judge" && rulingCounts(ruling, row, def, stateOf));
};
const listed = (row) => kindOf(row) !== "done" && kindOf(row) !== "by-rule";
const rulingText = (row, ruling, def, stateOf) => (kindOf(row) !== "judge" || !ruling ? "no ruling" : rulingCounts(ruling, row, def, stateOf) ? `not gathered: ${ruling.why}` : "ruling out of date");

export function buildSheet(manifest, rows, rulings = {}, { station } = {}) {
  const all = stationsOf(manifest);
  if (station !== undefined && !all.some((s) => s.id === station)) throw new StationError(`unknown station '${station}'; the stations are: ${all.map((s) => s.id).join(", ")}`, 2);
  const byId = new Map((rows || []).map((r) => [r.id, r]));
  const stateOf = (id) => (byId.get(id) || { state: "NOT RUN" }).state;
  const defs = new Map((Array.isArray(manifest && manifest.steps) ? manifest.steps : []).map((x) => [x.id, x]));
  const stations = all.filter((s) => station === undefined || s.id === station).map((s) => {
    const counts = Object.fromEntries(STATES.map((k) => [k, 0])), open = [];
    let toJudge = 0, notRun = 0;
    for (const id of s.steps) {
      const row = byId.get(id) || { id, state: "NOT RUN", detail: "not run yet" }, ruling = (rulings || {})[id], def = defs.get(id);
      counts[row.state] = (counts[row.state] || 0) + 1;
      if (!closes(row, ruling, def, stateOf)) { if (kindOf(row) === "judge") toJudge++; else notRun++; }
      if (listed(row)) open.push({ id, state: row.state, detail: row.detail, ruling: rulingText(row, ruling, def, stateOf) });
    }
    return { id: s.id, what: s.what, verdict: toJudge + notRun === 0 ? "CLOSED" : "OPEN", toJudge, notRun, counts, open };
  });
  return { ok: stations.every((s) => s.verdict === "CLOSED"), stations };
}

export function sheetText(sheet) {
  const out = [];
  for (const s of sheet.stations) {
    out.push(s.verdict === "CLOSED" ? `STATION ${s.id}: CLOSED` : `STATION ${s.id}: OPEN (${s.toJudge} to judge, ${s.notRun} not run)`);
    for (const o of s.open) out.push(`${o.id} | ${o.state} | ${o.detail} | ${o.ruling}`);
  }
  return out.join("\n");
}

export function ruleStep(manifest, rows, rulings, { step, why, by, now } = {}) {
  const def = (Array.isArray(manifest && manifest.steps) ? manifest.steps : []).find((s) => s.id === step);
  if (!def) throw refused(`no step '${step}' in the manifest`, 2);
  if (isApproval(def)) throw refused(`step ${step} is an approval: it is signed, never ruled away`);
  if (!String(why ?? "").trim()) throw refused("a ruling needs a why (say what was tried and why it cannot be gathered)");
  if (!String(by ?? "").trim()) throw refused("a ruling needs a by (who judged it)");
  const row = (rows || []).find((r) => r.id === step) || { id: step, state: "NOT RUN", detail: "not run yet" };
  if (kindOf(row) !== "judge") throw refused(`step ${step} is ${row.state}${byRule(row) ? " by the manifest's own rule" : ""}: only a step the script left BLOCKED, WAITING, PARTIAL, FAILED or SKIPPED can be ruled not gathered`);
  const stateOf = (id) => ((rows || []).find((r) => r.id === id) || { state: "NOT RUN" }).state;
  if (waitsOnly(row, stateOf)) throw refused(`step ${step} only waits for ${waitedFor(row, stateOf).join(", ")}: judge them instead`);
  return { ...(rulings || {}), [step]: { ruling: "not gathered", why: String(why).trim(), by: String(by).trim(), at: now ?? new Date().toISOString(), state: row.state, detail: row.detail } };
}
