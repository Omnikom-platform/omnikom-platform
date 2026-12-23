// Profile input list (BETA-POSITION B2): schemas/profile-inputs.json holds one row per answer intake asks and per answer of the business position, each with the question text
// the person sees (the only place those texts live). This module loads and validates the list (a bad row stops the load and is named), gives intake its need rows, holds the ONE
// answer rule (a person's answer beats the collector's value) and reads the options of "type of business" from the industry's own rules file (rules/industries/<industry>.json, "types").
// Row: { id, group, check, who, requiredAt[], question{header, question, options[], ...}, values?, noneOk?, personOwned?, optionsFrom?, why }.
// The file is found beside the scripts (../schemas) or at PEWP_PROFILE_INPUTS (a mutant copy of the scripts folder has no schemas folder).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPacks, INDUSTRIES_DIR, GENERAL } from "./lib-industry.mjs";

export const contractFile = () => process.env.PEWP_PROFILE_INPUTS || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schemas", "profile-inputs.json");
export const STEPS = ["intake", "plan", "position"];
const WHO = ["collector", "client", "operator", "default"];
// The floor: ids no list may lose (intake's need list and the position rows every plan reads).
export const REQUIRED_IDS = ["name", "domain", "kind", "offer", "audience", "market.country", "market.language", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState", "position.industry", "position.type", "position.site", "position.profile", "position.reach"];
const rowsOf = (c) => (c.rows || []).filter((r) => r.id);
const isUrlish = (v) => /^(https?:\/\/)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/\S*)?$/i.test(String(v));

// one named check per row; intake and the position writer use the same table
export const CHECKS = {
  any: () => true,
  text: (v) => !!String(v ?? "").trim(),
  present: (v) => !!v,
  country2: (v) => /^[A-Z]{2}$/.test(String(v ?? "")),
  lang2: (v) => /^[a-z]{2}$/.test(String(v ?? "")),
  nonEmptyList: (v) => (Array.isArray(v) ? v.length > 0 : !!v && typeof v === "object"),
  arrayDefined: (v) => Array.isArray(v),
  defined: (v) => v !== undefined,
  bool: (v) => typeof v === "boolean",
  enum: (v, row) => (row.values || []).includes(v),
  domainOrNotDecided: (v) => v === "not decided yet" || !!v,
  siteOrNone: (v) => v === "none" || isUrlish(v),
  profileLink: (v) => v === "none" || v === "unknown" || isUrlish(v),
  reachValue: (v, row) => (row.values || []).includes(v) || (typeof v === "string" && !!v.trim()),
  stateList: (v) => Array.isArray(v) && v.every((s) => /^[A-Z]{2}$/.test(String(s))),
  servesList: (v, row) => Array.isArray(v) && v.length > 0 && v.every((s) => (row.values || []).includes(s)),
  licenceList: (v) => Array.isArray(v) && v.every((x) => x && /^[A-Z]{2}$/.test(String(x.state))),
  placeList: (v) => Array.isArray(v),
};

const STAFF_KEYS = ["question", "noLinkReason", "noneFoundAnswer", "notConfirmed", "waitingOne", "waitingMany", "waitingGeneral"]; // the staff dashboard's words for the profile question
export function validateContract(c) {
  const errors = [], ids = new Set();
  for (const r of rowsOf(c)) {
    if (ids.has(r.id)) errors.push("duplicate row id: " + r.id); ids.add(r.id);
    if (!/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/.test(r.id)) errors.push("row id is not one dotted name: " + r.id);
    if (!WHO.includes(r.who)) errors.push("unknown who \"" + r.who + "\": " + r.id);
    if (!(r.check in CHECKS)) errors.push("unknown check \"" + r.check + "\": " + r.id);
    if (!Array.isArray(r.requiredAt) || r.requiredAt.some((s) => !STEPS.includes(s))) errors.push("requiredAt is not a list of steps: " + r.id);
    const asked = r.who !== "default";
    if (asked && !String(r.question?.question || "").trim()) errors.push("row has no question text (question.question): " + r.id);
    if (r.id === "position.place") for (const k of STAFF_KEYS) if (!String(r.question?.staff?.[k] || "").trim()) errors.push("staff word missing (question.staff." + k + "): " + r.id);
    if (r.check === "enum" && !(r.values || []).length) errors.push("enum row has no values: " + r.id);
  }
  for (const id of REQUIRED_IDS) if (!ids.has(id)) errors.push("required row missing from the list: " + id);
  return { ok: !errors.length, errors };
}
export function loadContract(file = contractFile()) {
  const c = JSON.parse(fs.readFileSync(file, "utf8")), v = validateContract(c);
  if (!v.ok) throw new Error("profile-inputs.json is not valid: " + v.errors.join("; "));
  return c;
}
export const intakeNeed = (c) => rowsOf(c).filter((r) => r.requiredAt.includes("intake") && r.check !== "any");

// The one answer rule (intake.mjs takes each site or target value through it; intake's behaviour is the truth, HEAD 2026-12-20 13:44): a person's answer beats the
// collector's value unless it is empty; then a collector value that is there (truthy) is taken; else there is no answer (value: the person's empty answer, by null).
// What counts as empty depends on the field: for name, domain, market, locations and launchState any falsy answer ("", null; [] is an answer for locations);
// for existing.socials a list with nothing in it; for every other row (existing.site, existing.businessProfile, kind ...) only no answer at all, so null ("none",
// "not decided yet") is an answer and wins.
const EMPTY_WHEN = { name: "falsy", domain: "falsy", "market.country": "falsy", "market.language": "falsy", locations: "falsy", launchState: "falsy", "existing.socials": "no-length" };
const isEmpty = (v, how) => (how === "falsy" ? !v : how === "no-length" ? !v?.length : v === undefined);
export function pickAnswer(row, { person, collector } = {}) {
  const how = EMPTY_WHEN[row?.id] || "undefined";
  if (!isEmpty(person, how)) return { value: person, by: "person" };
  if (collector) return { value: collector, by: "collector" };
  return { value: person, by: null };
}

// The options of "type of business": the "types" list of rules/industries/<industry>.json. No list = "not decided yet" (never a guess). dir = the industries folder.
export function typeOptions(industry, dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "rules", "industries")) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(industry))) return { ok: false, error: "industry is not a plain name: " + industry };
  const f = path.join(dir, industry + ".json");
  if (!fs.existsSync(f)) return { ok: false, error: "no rules/industries/" + industry + ".json" };
  const types = JSON.parse(fs.readFileSync(f, "utf8")).types;
  if (!Array.isArray(types) || !types.length) return { ok: true, options: null, note: "not decided yet" };
  return { ok: true, options: types.map(String) };
}

// One question from a row (the shape AskUserQuestion takes): header, question, options [{label, description, value}]. The row may add an option found on the site
// (factOption: label and description templates with {value}, {value:110} = the first 110 characters, as "location" the value is {name, address, serviceArea}),
// replace its options by the words the site repeats (candidates), or name the candidate's domain in its first option (candOption). dedupe/maxOptions: one value once, at most N options.
const fill = (t, v) => String(t).split("{value:110}").join(String(v).slice(0, 110)).split("{value}").join(String(v));
const PACKS_FROM = "rules/industries/*.json";
export function rowQuestion(row, { facts = [], cand = {} } = {}) {
  let question = row.question.question;
  const q = row.question, fact = (f) => facts.find((x) => x.field === f);
  let options = (q.options || []).map((o) => ({ label: o.label, description: o.description, value: o.value }));
  if (q.candOption && cand[q.candOption.key]) options[0] = { ...options[0], label: fill(q.candOption.label, cand[q.candOption.key]) };
  const fo = q.factOption, f = fo && fact(fo.fact);
  if (f) {
    const plus = fo.plus && fact(fo.plus.fact), label = fill(fo.label, f.value) + (plus ? fill(fo.plus.text, "").split("{n}").join(String(plus.value.length)) : "");
    const value = fo.as === "location" ? { name: f.value, address: fact("locations.address")?.value ?? null, serviceArea: plus?.value || [] } : f.value;
    options.unshift({ label, description: fill(fo.description, f.value), value });
  }
  const top = q.candidates ? (fact(q.candidates.fact)?.value || []).slice(0, q.candidates.max) : [];
  if (top.length) options = top.map((w) => ({ label: w, description: q.candidates.description, value: w }));
  let allOptions;
  if (row.optionsFrom === PACKS_FROM) {
    // the packs are the options: label = slug, description = the pack's title. optionsFirst orders the shown ones; local-service (the row's own option) is always the last shown
    // the general file is no kind of business: it is where a kind with no file of its own ends up
    const packs = readPacks(INDUSTRIES_DIR).filter((p) => p.slug !== GENERAL).map((p) => ({ label: p.slug, description: String(p.title ?? ""), value: p.slug })).sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
    const own = (q.options || []).map((o) => ({ label: o.label, description: o.description, value: o.value }));
    const first = (row.optionsFirst || []).map((s) => packs.find((p) => p.value === s)).filter(Boolean); // optionsFirst: a slug with no pack file is skipped
    const cap = Math.max(0, (q.maxOptions || 1e9) - own.length);
    const lead = [...(f ? options.slice(0, 1) : []), ...first, ...packs.filter((p) => !first.includes(p))]
      .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);
    options = [...lead.slice(0, cap), ...own];
    allOptions = [...packs, ...own];
    question = question.split("{packs}").join(packs.map((p) => p.value).join(", "));
  }
  if (q.dedupe) options = options.filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);
  if (q.maxOptions) options = options.slice(0, q.maxOptions);
  return { header: q.header, ...(q.multiSelect ? { multiSelect: true } : {}), question, ...(allOptions ? { allOptions } : {}), options };
}
