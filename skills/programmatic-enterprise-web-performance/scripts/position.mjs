// position.mjs (BETA-POSITION B4): writes the business position, once, from checked answers.
//   node position.mjs --answers <file> --pewp <dir> [--industries <dir>]
// <file> is a JSON list of ANSWER rows { question, item, value, source, evidence, by_staff, by_step, at, confirmed }, the question an id of schemas/profile-inputs.json ("position.<field>";
// the places are answers "position.place", item = the place id). Every answer is checked against the list (its check, its values), the industry's own types list and the place rules.
// A fault is one line "<question id>: <question text> -> <what is wrong>", then exit 3 (nothing is written, an earlier position.json stays). Exit 2: usage, or a --pewp inside a git
// repository that does not ignore it (client facts never reach the repository). Output: <pewp>/position.json = { position: {fields, places}, answers }.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { loadContract, CHECKS, typeOptions } from "./profile-inputs.mjs";

export const REQUIRED_POSITION = ["position.industry", "position.type", "position.site", "position.reach"];
const SOURCES = ["told", "found-on-them", "found-in-market", "default"];
class Usage extends Error {}
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

// The place rules, in one small function (a local copy: the reviewer replaces it with the lib-position import at the join, one copy of each rule).
function placeFaults(v) {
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

export function checkAnswers(answers, contract, industriesDir) {
  const errs = [], rows = Object.fromEntries(contract.rows.filter((r) => r.id).map((r) => [r.id, r]));
  const text = (id) => rows[id]?.question?.question || "";
  const fault = (id, why) => errs.push(`${id}: ${text(id)}${text(id) ? " -> " : ""}${why}`);
  const given = new Set(), ids = new Set(), byId = {}, places = [];
  for (const a of answers) {
    const id = a?.question, row = rows[id];
    if (!row || !String(id).startsWith("position.")) { errs.push(`${id}: not in the list of position questions (schemas/profile-inputs.json)`); continue; }
    given.add(id);
    if (!SOURCES.includes(a.source)) fault(id, `source "${a.source}" is not one of ${SOURCES.join(", ")}`);
    if (/^found-/.test(a.source) && !String(a.evidence || "").trim()) fault(id, `source ${a.source} needs evidence (a link or a step output path)`);
    if (a.by_staff && a.by_step) fault(id, "by_staff and by_step are both set: at most one");
    if (!ISO.test(String(a.at))) fault(id, "at is not an ISO time");
    if (a.confirmed != null && !(a.confirmed.by && ISO.test(String(a.confirmed.at)))) fault(id, "confirmed is null or { by, at }");
    if (id === "position.place") {
      if (!String(a.item || "").trim()) fault(id, "a place answer needs an item (the place id)");
      else if (ids.has(a.item)) fault(id, `place id ${a.item} is used twice`);
      ids.add(a.item);
      for (const w of placeFaults(a.value)) fault(id, w);
      places.push({ id: a.item, ...(a.value && typeof a.value === "object" ? a.value : {}) });
      continue;
    }
    byId[id] = a;
    if (!CHECKS[row.check](a.value, row)) fault(id, `the value ${JSON.stringify(a.value)} does not pass the check ${row.check}`);
  }
  for (const id of REQUIRED_POSITION) if (!given.has(id)) fault(id, "required: no answer");
  const industry = byId["position.industry"], type = byId["position.type"];
  if (industry && CHECKS.text(industry.value)) {
    const opts = typeOptions(String(industry.value), industriesDir);
    if (!opts.ok) errs.push(`position.industry: ${text("position.industry")} -> ${opts.error}`);
    else if (type) {
      if (opts.options && !opts.options.includes(String(type.value))) fault("position.type", `"${type.value}" is not in the types of ${industry.value} (${opts.options.join(", ")})`);
      if (!opts.options && type.value !== "not decided yet") fault("position.type", `${industry.value} has no types list yet: the only answer is "not decided yet"`);
    }
  }
  const v = (id, d) => (byId[id] ? byId[id].value : d);
  const position = { industry: v("position.industry"), type: v("position.type"), site: v("position.site"), reach: v("position.reach"), states: v("position.states", []), cities: v("position.cities", []), serves: v("position.serves", []),
    showsAddress: v("position.showsAddress", null), licenceStates: v("position.licenceStates", []), country: v("position.country", "US"), language: v("position.language", "en"), places };
  return { errors: errs, position };
}

// client facts live in the run folder only: inside a git repository the folder must be ignored by it
function repoGuard(pewp) {
  const full = path.resolve(pewp); let dir = full;
  while (!fs.existsSync(dir)) dir = path.dirname(dir);
  const top = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8", timeout: 20000 });
  if (top.status !== 0) return; // not inside a repository
  const r = spawnSync("git", ["-C", dir, "check-ignore", "-q", "--", full + "/"], { encoding: "utf8", timeout: 20000 });
  if (r.status === 1) throw new Usage(`--pewp ${pewp} is inside the git repository ${top.stdout.trim()} and git does not ignore it: client facts must not reach the repository; ignore the folder or use one outside it`);
}

async function cli(argv) {
  const get = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const af = get("--answers"), pewp = get("--pewp"), ind = get("--industries") || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "rules", "industries");
  if (!af || !pewp) throw new Usage("node position.mjs --answers <file> --pewp <dir> [--industries <dir>]");
  let answers; try { answers = JSON.parse(fs.readFileSync(af, "utf8")); } catch (e) { throw new Usage(`--answers ${af}: ${e.message}`); }
  if (!Array.isArray(answers)) throw new Usage(`--answers ${af}: a JSON list of answers`);
  repoGuard(pewp);
  const { errors: errs, position } = checkAnswers(answers, loadContract(), ind);
  if (errs.length) {
    for (const e of errs) console.log(e);
    console.log(`BLOCKED: position answers are wrong (${errs.length}) | unblocks: fix the lines above in ${af} and run position.mjs again`);
    return 3;
  }
  fs.mkdirSync(pewp, { recursive: true });
  const out = path.join(pewp, "position.json"), tmp = out + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ position, answers }, null, 1) + "\n"); fs.renameSync(tmp, out);
  console.log(`POSITION WRITTEN ${out} (${position.places.length} places)`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exitCode = await cli(process.argv.slice(2)); } catch (e) {
    if (e instanceof Usage) { console.log(`REFUSED: ${e.message}`); process.exitCode = 2; } else { console.error(e.stack || String(e)); process.exitCode = 1; }
  }
}
