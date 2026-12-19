// The row rules of client-copy/fixes.json, in one place so test-judge.mjs check 8 and its mutants (a patch to a copy of this file) prove them.
// A row is { id, fix, who, evidence } and may carry one optional key, fixByPhrases (read by analysis-copy.mjs phrasedFix): a text whose only braces are
// the two places {audiences} and {towns}. Three non-empty texts each, ids unique, no brace and no digit in any text (the two places excepted).
export const OPT = "fixByPhrases";
export const fixBraces = (s) => (typeof s === "string" ? s.replace(/\{(audiences|towns)\}/g, "") : s);
export function checkFixRows(file) {
  const bad = [];
  if (!Array.isArray(file) || !file.length) bad.push("not a list");
  for (const r of Array.isArray(file) ? file : []) { const keys = Object.keys(r).filter((k) => k !== OPT).sort().join(); if (keys !== "evidence,fix,id,who" || (OPT in r && (typeof r[OPT] !== "string" || r[OPT].trim() === "")) || !["id", "fix", "who"].every((k) => typeof r[k] === "string" && r[k].trim() !== "") || !Array.isArray(r.evidence)) bad.push("row " + JSON.stringify(r).slice(0, 60)); if (/[{}]|\d/.test([r.fix, r.who, r.id, fixBraces(r[OPT]) ?? ""].join(" "))) bad.push("brace or digit in " + r.id); }
  const ids = (Array.isArray(file) ? file : []).map((r) => r?.id);
  if (new Set(ids).size !== ids.length) bad.push("an id twice");
  return bad;
}
