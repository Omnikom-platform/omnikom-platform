// client-copy-core.mjs: what the copy needs to be made. The CORE is the business file (name, service area, vocabulary), the client file and the run log:
// a core file that is missing still STOPs, in client-copy-data.mjs. On top of the core the copy needs ONE evidence section: local ranking, search results,
// AI answers or speed. A section with no data is left out (client-copy-data.mjs section()); with every evidence section left out there is no copy.
export const EVIDENCE = ["local-ranking", "search-results", "ai", "speed"];

/** dropped: [{section, reason}] -> { make: true, evidence: [the evidence sections held] } or { make: false, reason } (the reason is for the internal file only). */
export function evidenceVerdict(dropped) {
  const gone = new Set((dropped || []).map((d) => d.section));
  const held = EVIDENCE.filter((s) => !gone.has(s));
  if (held.length) return { make: true, evidence: held };
  const why = (dropped || []).filter((d) => EVIDENCE.includes(d.section)).map((d) => `${d.section}: ${d.reason}`).join("; ");
  return { make: false, reason: `no evidence section (local ranking, search results, AI answers or speed) is left: ${why}` };
}
