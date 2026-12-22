// list-audience.mjs: does each gathered list still belong to the audience the business read shows? (job AUDIENCE-CONFIRM, point 3)
// Usage: node list-audience.mjs mark <pewp dir> <searches|rivals|ai-questions> --by NAME
// Every list records the audience it was chosen for (chosenFor). A list made for another audience, or one that records none, stops the page plan (plan-site.mjs)
// until it is gathered again, or staff look at it and mark it "made for this audience" with this command. The mark stands in {pewp}/list-audience-marks.json with the
// name and the date; it is for that file's bytes and that audience only, and it never touches the list, so the list keeps its own date.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { samePeopleSet } from "./lib-phrase-sheet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const script = (name) => "node " + path.join(HERE, name).split(path.sep).join("/");
// the file a list is read from: the signed copy where there is one
export const LISTS = [
  { id: "searches", files: ["approved/seeds.json", "research/seeds.json"], again: (pewp) => script("phrase-sheet.mjs") + ' build "' + pewp + '" --force, read phrases.tsv, then: ' + script("phrase-sheet.mjs") + ' ok "' + pewp + '", then run the seeds step again (omnikom seo run <url> --client <slug> --again seeds)' },
  { id: "rivals", files: ["approved/competitors.json", "research/competitors-proposed.json", "research/competitors-candidates.json"], again: () => "run the rivals step again (omnikom seo run <url> --client <slug> --again rivals)" },
  { id: "ai-questions", files: ["research/ai-oneshot-prompt.json"], again: () => "build the questions again (omnikom seo run <url> --client <slug> --again ai-prompt)" },
];
const PLACEHOLDER = "YOUR NAME";   // stands in the command the plan prints; pasted as it is, it names nobody
const MARKS = "list-audience-marks.json";
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const day = (t) => String(t).slice(0, 10);

function listOf(pewp, spec) {
  for (const rel of spec.files) {
    const file = path.join(pewp, rel);
    let bytes; try { bytes = fs.readFileSync(file); } catch { continue; }
    const doc = jread(file);
    if (doc?.status === "blocked") continue;   // a step that stopped made no list
    const made = doc?.chosenFor?.at || doc?.at || doc?.generatedAt || doc?.approvedAt || fs.statSync(file).mtime.toISOString();
    return { rel, doc, made: String(made), sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
  }
  return null;
}

// audiences = the business read's. -> { stale: [{ id, why, again }], marked: [line] }
export function checkLists(pewp, audiences, today) {
  const marks = jread(path.join(pewp, MARKS))?.marks || {}, stale = [], marked = [];
  for (const spec of LISTS) {
    const list = listOf(pewp, spec);
    if (!list) continue;
    const was = Array.isArray(list.doc?.chosenFor?.audiences) && list.doc.chosenFor.audiences.length ? list.doc.chosenFor.audiences : null;
    if (was && samePeopleSet(was, audiences)) continue;
    const age = "the list is from " + day(list.made) + " (" + Math.max(0, Math.round((Date.parse(today) - Date.parse(day(list.made))) / 86400000)) + " days old)";
    const m = marks[spec.id];
    if (m && samePeopleSet(m.audiences, audiences) && m.sha256 === list.sha256) { marked.push(spec.id + " list: marked made for this audience by " + m.approvedBy + " on " + day(m.approvedAt) + "; " + age); continue; }
    stale.push({ id: spec.id, why: "the " + spec.id + " list (" + list.rel + ") " + (was ? "was chosen for another audience: " + was.join(", ") : "records no audience: audience unknown") + "; the business read says " + audiences.join(", ") + "; " + age, again: spec.again(pewp) });
  }
  return { stale, marked };
}
export const markCommand = (pewp, id) => script("list-audience.mjs") + ' mark "' + pewp + '" ' + id + ' --by "' + PLACEHOLDER + '"';

// -> the line to print; throws with the reason when the mark cannot be made
export function markList(pewp, id, by, now = new Date()) {
  const spec = LISTS.find((x) => x.id === id), name = String(by ?? "").trim();
  if (!spec) throw new Error("name the list: " + LISTS.map((x) => x.id).join(", "));
  if (!name || name.startsWith("--") || name === PLACEHOLDER) throw new Error("--by NAME is needed: the mark says who looked at the list");
  const audiences = (jread(path.join(pewp, "business-read.json"))?.read?.audiences || []).map((a) => String(a?.value ?? "").trim()).filter(Boolean);
  if (!audiences.length) throw new Error("there is no business read to mark the list for: run the business-read step first");
  const list = listOf(pewp, spec);
  if (!list) throw new Error("there is no " + id + " list in " + pewp);
  const file = path.join(pewp, MARKS), marks = jread(file)?.marks || {};
  marks[id] = { audiences, approvedBy: name, approvedAt: now.toISOString(), file: list.rel, sha256: list.sha256 };
  fs.writeFileSync(file, JSON.stringify({ version: 1, marks }, null, 1) + "\n");
  return "OK the " + id + " list (" + list.rel + ", from " + day(list.made) + ") is marked made for " + audiences.join(", ") + " by " + name;
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), by = a.indexOf("--by");
  if (a[0] !== "mark" || !a[1] || !a[2]) { console.log("usage: node list-audience.mjs mark <pewp dir> <" + LISTS.map((x) => x.id).join("|") + "> --by NAME"); process.exit(a.includes("--help") ? 0 : 2); }
  try { console.log(markList(path.resolve(a[1]), a[2], by < 0 ? "" : a[by + 1])); } catch (e) { console.log("REFUSED: " + e.message); process.exit(1); }
}
