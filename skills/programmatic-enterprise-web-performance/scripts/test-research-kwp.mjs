// Usage: node test-research-kwp.mjs [--scripts <dir>]
// LOCAL-DEMAND slice 1: a Keyword Planner export is set to one place in Google's tool, and the reader knows which place a file is for.
// Made-up business, towns and numbers. No network. Every case writes its own folder under a temporary directory and runs the step on it.
// Exit 0 = all pass.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-kwp-"));
let ok = 0, n = 0;
const check = (name, cond, detail = "") => { n++; if (cond) { ok++; console.log("PASS " + name); } else console.log("FAIL " + name + ": " + String(detail).replace(/\s+/g, " ").slice(0, 500)); };
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof s === "string" ? s : JSON.stringify(s, null, 1)); };
const J = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const HOST = "marlowhomes.test", URLT = `https://${HOST}/`;
// the client's own order (Elm Ford first) is neither the alphabetical order nor the order by name length
const BUSINESS = { name: "Marlow Home Group", domain: HOST, market: { country: "US", language: "en" }, locations: [{ name: "Alder Bay, CA", serviceArea: ["Elm Ford, CA", "Alder Bay, CA"] }] };

// an export as the planner writes it; rows: [phrase, "Avg. monthly searches" cell, low bid, high bid]
const csv = (date, rows) => [`Keyword Stats ${date} to ${date}`, "", ["Keyword", "Currency", "Avg. monthly searches", "Competition", "Top of page bid (low range)", "Top of page bid (high range)"].join("\t"),
  ...rows.map(([k, v, lo = "", hi = ""]) => [k, "USD", v, "Low", lo, hi].join("\t"))].join("\r\n");

// one case: files = { "<path under inputs/keyword-planner>": text }
function run(name, files, extra = [], business = BUSINESS) {
  const cwd = path.join(tmp, name), pewp = path.join(cwd, "site-checks", HOST, ".pewp"), inputs = path.join(pewp, "inputs", "keyword-planner");
  w(path.join(pewp, "business.json"), business);
  for (const [f, text] of Object.entries(files)) w(path.join(inputs, f), text);
  const r = spawnSync(process.execPath, [path.join(dir, "research-kwp.mjs"), URLT, "--cwd", cwd, ...extra], { cwd, encoding: "utf8", timeout: 120000 });
  const doc = J(path.join(pewp, "research", "kwp.json"));
  const kw = (q) => doc?.keywords?.find((k) => k.query === q);
  return { r, doc, kw, out: String(r.stdout || "") + String(r.stderr || "") };
}
const at = (k) => (k?.byPlace || []).map((x) => `${x.place}=${x.volume.value}`).sort().join("|");
const got = (x, q) => JSON.stringify({ status: x.r.status, volume: x.kw(q)?.volume.value, location: x.kw(q)?.volume.location, byPlace: at(x.kw(q)), out: x.out.slice(0, 300) });

try {
  const TOWN = "Alder Bay, CA/export.csv", Q = "sell my house", NAMED = "realtor in alder bay ca";
  const town = csv("2026-10-10", [[Q, "90", "1.00", "3.00"], [NAMED, "300"]]), country = csv("2026-10-11", [[Q, "40000", "5.00", "9.00"], [NAMED, "2000"]]);

  const a = run("town", { [TOWN]: town });
  check("a town folder: the volume's location is the town, not the country", a.r.status === 0 && a.kw(Q)?.volume.value === 90 && a.kw(Q).volume.location === "Alder Bay, CA" && at(a.kw(Q)) === "Alder Bay, CA=90" && a.kw(Q).byPlace[0].file.endsWith("export.csv"), got(a, Q));

  check("the source says where the place came from: the folder", /location = Alder Bay, CA, from its folder/.test(a.kw(Q)?.volume.source || ""), a.kw(Q)?.volume.source);

  const b = run("town-and-country", { [TOWN]: town, "all.csv": country });
  check("a town file and a country file, a phrase that names no town: the town's number is the volume, both are in byPlace", b.kw(Q)?.volume.value === 90 && b.kw(Q).volume.location === "Alder Bay, CA" && at(b.kw(Q)) === "Alder Bay, CA=90|US=40000", got(b, Q));
  check("the click price comes from the same place as the volume", b.kw(Q)?.value?.value === 2 && b.kw(Q).value.location === "Alder Bay, CA" && b.kw(Q).byPlace.find((x) => x.place === "US")?.value.value === 7, JSON.stringify(b.kw(Q)?.value));
  check("the same files, a phrase that names the town: the country's number, labelled as the country", b.kw(NAMED)?.volume.value === 2000 && b.kw(NAMED).volume.location === "US" && at(b.kw(NAMED)) === "Alder Bay, CA=300|US=2000", got(b, NAMED));

  const c = run("two-dates", { "Alder Bay, CA/a.csv": csv("2026-11-20", [[Q, "50"]]), "Alder Bay, CA/b.csv": csv("2026-10-01", [[Q, "900"]]) });
  check("two exports of one place: the later export date wins although its number is smaller", c.kw(Q)?.volume.value === 50 && c.kw(Q).volume.fetchedAt.startsWith("2026-11-20") && at(c.kw(Q)) === "Alder Bay, CA=50", got(c, Q));

  const d = run("unknown-folder", { [TOWN]: town, "Nowhere Ridge, CA/export.csv": csv("2026-10-10", [["only in the ridge file", "70"]]), "Alder Bay, OR/export.csv": csv("2026-12-01", [[Q, "5"]]) });
  check("an unknown folder, and the same town name in another state: each is named and left out, the rest is read, exit 0", d.r.status === 0 && d.out.includes("Nowhere Ridge, CA") && d.out.includes("Alder Bay, OR") && !d.kw("only in the ridge file") && d.kw(Q)?.volume.value === 90 && at(d.kw(Q)) === "Alder Bay, CA=90"
    && (d.doc?.refused || []).map((x) => x.place).sort().join("|") === "Alder Bay, OR|Nowhere Ridge, CA", got(d, Q) + JSON.stringify(d.doc?.refused));
  const d2 = run("only-unknown", { "Nowhere Ridge, CA/export.csv": town });
  check("only unknown folders: BLOCKED exit 3, and the folder is named", d2.r.status === 3 && /BLOCKED: /.test(d2.out) && d2.out.includes("Nowhere Ridge, CA"), d2.r.status + " " + d2.out);

  const e = run("wider", { "Alder County, CA/e.csv": csv("2026-10-10", [[Q, "600"], [NAMED, "700"]]), "California/e.csv": csv("2026-10-10", [[Q, "9000"], [NAMED, "800"]]), "Elm Metro/e.csv": csv("2026-10-10", [[Q, "2500"]]), "United States/e.csv": country });
  check("a county, a metro, a state written in full and the country are accepted; with no town file the smallest held is the volume", e.r.status === 0 && !(e.doc?.refused || []).length && e.kw(Q)?.volume.value === 600 && e.kw(Q).volume.location === "Alder County, CA" && at(e.kw(Q)) === "Alder County, CA=600|California=9000|Elm Metro=2500|US=40000", got(e, Q) + JSON.stringify(e.doc?.refused));
  check("a phrase that names a town takes the widest place held", e.kw(NAMED)?.volume.value === 2000 && e.kw(NAMED).volume.location === "US", got(e, NAMED));

  const two = { "Alder Bay, CA/x.csv": csv("2026-10-10", [[Q, "90"], [NAMED, "300"]]), "elm ford/x.csv": csv("2026-10-10", [[Q, "40"], [NAMED, "7"]]) };
  const f = run("two-towns", two);
  check("several towns held, a phrase that names none: the first in the client's own order, the others stay in byPlace", f.kw(Q)?.volume.value === 40 && f.kw(Q).volume.location === "Elm Ford, CA" && at(f.kw(Q)) === "Alder Bay, CA=90|Elm Ford, CA=40", got(f, Q));
  check("only town files held, a phrase that names one of them: that town's number", f.kw(NAMED)?.volume.value === 300 && f.kw(NAMED).volume.location === "Alder Bay, CA", got(f, NAMED));

  const old = run("old-layout", { "export.csv": csv("2026-10-10", [[Q, "100 - 1K", "1.00", "3.00"]]) });
  check("a file straight in inputs/keyword-planner: the same volume and value as before, labelled the country", old.r.status === 0 && old.kw(Q)?.volume.value === 550 && old.kw(Q).volume.estimate === true && old.kw(Q).volume.range.join() === "100,1000" && old.kw(Q).volume.location === "US" && old.kw(Q).value.value === 2, got(old, Q));
  check("a file with no place: the output says it was read as the country", /place not stated, read as the country/.test(old.out) && /place not stated, read as the country/.test(old.doc?.files?.[0]?.note || "") && /place not stated, read as the country/.test(old.kw(Q)?.volume.source || ""), old.out + JSON.stringify(old.doc?.files));

  const blank = run("blank-and-zero", { [TOWN]: csv("2026-10-10", [[Q, ""], [NAMED, "0"]]) });
  const none = (k) => k?.volume.value === null && /no number shown by the planner/.test(k.volume.source) && k.volume.location === "Alder Bay, CA";
  check("a blank and a 0 are kept as 'no number shown by the planner', never as zero demand", blank.r.status === 0 && none(blank.kw(Q)) && none(blank.kw(NAMED)), JSON.stringify([blank.kw(Q)?.volume, blank.kw(NAMED)?.volume]));
  const zero = run("country-zero", { "all.csv": csv("2026-10-10", [[Q, "0"]]) });
  check("a 0 in the country's own file is a measured 0, as before", zero.r.status === 0 && zero.kw(Q)?.volume.value === 0, JSON.stringify(zero.kw(Q)?.volume));
  const blank2 = run("blank-town", { [TOWN]: csv("2026-10-10", [[Q, ""]]), "all.csv": country });
  check("a place with no number does not hide another place's number; it stays in byPlace", blank2.kw(Q)?.volume.value === 40000 && blank2.kw(Q).volume.location === "US" && at(blank2.kw(Q)) === "Alder Bay, CA=null|US=40000", got(blank2, Q));

  check("the number of a wider place that stands in names that place and says the town's file showed none", /Alder Bay, CA file showed no number/.test(blank2.kw(Q)?.volume.source || "") && !/showed no number/.test(b.kw(Q)?.volume.source || "") && !/showed no number/.test(blank2.kw(Q)?.byPlace.find((x) => x.place === "US")?.volume.source || ""), blank2.kw(Q)?.volume.source);
  const blank3 = run("blank-country", { [TOWN]: town, "United States/e.csv": csv("2026-10-10", [[NAMED, ""]]) });
  check("a phrase that names the town, blank in the country's file: the town's number, and the source says the country's file showed none", blank3.kw(NAMED)?.volume.value === 300 && blank3.kw(NAMED).volume.location === "Alder Bay, CA" && /US file showed no number/.test(blank3.kw(NAMED).volume.source), JSON.stringify(blank3.kw(NAMED)?.volume));

  const far = run("another-state", { "Texas/e.csv": csv("2026-10-10", [[Q, "800"], [NAMED, "11"]]), "Far County, TX/e.csv": csv("2026-10-10", [[Q, "60"]]), "United States/e.csv": csv("2026-10-10", [[Q, "40000"]]), [TOWN]: csv("2026-10-10", [[NAMED, "300"]]) });
  check("a county or state the client is not in never stands for it: the country does", far.kw(Q)?.volume.value === 40000 && far.kw(Q).volume.location === "US" && at(far.kw(Q)) === "Far County, TX=60|Texas=800|US=40000", got(far, Q));
  check("a phrase that names a town never takes the number of a state the town is not in", far.kw(NAMED)?.volume.value === 300 && far.kw(NAMED).volume.location === "Alder Bay, CA", got(far, NAMED));
  const seeds = { "../../research/seeds.json": { queries: [{ query: "x", location: "Pine Hollow, CA" }] } };
  const near = run("town-not-served", { ...seeds, [TOWN]: csv("2026-10-10", [[Q, ""], [NAMED, ""]]), "Pine Hollow, CA/e.csv": csv("2026-10-10", [[Q, "70"], [NAMED, "20"]]) });
  check("a town the client does not serve never fills the blank of its own town", near.r.status === 0 && [Q, NAMED].every((k) => near.kw(k)?.volume.value === null && near.kw(k).volume.location === "Alder Bay, CA") && at(near.kw(Q)) === "Alder Bay, CA=null|Pine Hollow, CA=70", got(near, Q) + got(near, NAMED));
  const VAL = "home value", cannot = run("only-places-that-cannot-hold", { ...seeds, "Pine Hollow, CA/e.csv": csv("2026-10-10", [[Q, "70", "1.00", "3.00"]]), "Elm Ford, CA/e.csv": csv("2026-10-10", [[NAMED, "7", "1.00", "3.00"]]), "Texas/e.csv": csv("2026-10-10", [[Q, "800", "1.00", "3.00"], [VAL, "900", "1.00", "3.00"]]) });
  const empty = (q, held) => { const k = cannot.kw(q); return !!k && k.volume.value === null && !k.volume.location && k.value === null && k.competition === null && k.volume.source.endsWith("no file for this client's place; held for: " + held); };
  check("only a town not served and another state held: no volume, click price or competition, the source names the places held, the numbers stay in byPlace", empty(Q, "Pine Hollow, CA, Texas") && at(cannot.kw(Q)) === "Pine Hollow, CA=70|Texas=800", got(cannot, Q) + cannot.kw(Q)?.volume.source);
  check("only another town than the one the phrase names: the same", empty(NAMED, "Elm Ford, CA") && at(cannot.kw(NAMED)) === "Elm Ford, CA=7", got(cannot, NAMED) + cannot.kw(NAMED)?.volume.source);
  check("only a state the client is not in: the same", empty(VAL, "Texas") && at(cannot.kw(VAL)) === "Texas=900", got(cannot, VAL) + cannot.kw(VAL)?.volume.source);
  const next = run("next-served-town", { "Elm Ford, CA/e.csv": csv("2026-10-10", [[Q, ""]]), [TOWN]: town, "all.csv": country });
  check("the first served town is blank, a phrase that names no town: the next served town stands in before the country, named, and the source says whose file showed none", next.kw(Q)?.volume.value === 90 && next.kw(Q).volume.location === "Alder Bay, CA" && /Elm Ford, CA file showed no number/.test(next.kw(Q).volume.source), got(next, Q) + next.kw(Q)?.volume.source);
  const ny = run("state-named-as-a-city", { "New York/e.csv": csv("2026-10-10", [[Q, "9000"]]), "New York, NY/e.csv": csv("2026-10-10", [[Q, "500"]]) }, [], { ...BUSINESS, locations: [{ name: "New York, NY", serviceArea: ["New York, NY"] }] });
  check("a folder with only a state's name is the state, never the city of that name", ny.kw(Q)?.volume.value === 500 && at(ny.kw(Q)) === "New York, NY=500|New York=9000", got(ny, Q));
  const deep = run("no-export-in-folder", { [TOWN]: town, "Elm Ford, CA/2026/export.csv": town });
  check("a folder with no export straight in it is named, never skipped in silence", deep.r.status === 0 && deep.out.includes("Elm Ford, CA") && /no [.]csv/.test(deep.out) && deep.doc?.refused?.[0]?.place === "Elm Ford, CA", deep.out);

  const loose = path.join(tmp, "loose");
  w(path.join(loose, "town.csv"), town); w(path.join(loose, "whole.csv"), country); w(path.join(loose, "bad.csv"), csv("2026-10-10", [["only in the ridge file", "70"]]));
  const p = run("place-flag", {}, ["--place", "Alder Bay, CA", "--file", path.join(loose, "town.csv"), "--file", path.join(loose, "whole.csv"), "--place", "Nowhere Ridge, CA", "--file", path.join(loose, "bad.csv")]);
  check("--place names the place of the --file that follows it, and of no other", p.r.status === 0 && at(p.kw(Q)) === "Alder Bay, CA=90|US=40000" && p.kw(Q).volume.location === "Alder Bay, CA" && /from --place/.test(p.kw(Q).volume.source), got(p, Q));
  check("an unknown --place is named and its file left out", p.out.includes("Nowhere Ridge, CA") && !p.kw("only in the ridge file"), p.out);
  const inside = run("file-in-a-town-folder", { [TOWN]: town }, ["--file", path.join(tmp, "file-in-a-town-folder", "site-checks", HOST, ".pewp", "inputs", "keyword-planner", "Alder Bay, CA", "export.csv")]);
  check("a --file that lies in a town folder takes that folder's place", inside.kw(Q)?.volume.value === 90 && inside.kw(Q).volume.location === "Alder Bay, CA", got(inside, Q));
  const q = run("place-alone", {}, ["--file", path.join(loose, "town.csv"), "--place", "Alder Bay, CA"]);
  check("a --place with no --file after it is a usage error (exit 2)", q.r.status === 2 && /--place/.test(q.out), q.r.status + " " + q.out);
  const v = run("file-alone", {}, ["--file"]);
  check("a --file with no value is a usage error (exit 2)", v.r.status === 2 && /--file/.test(v.out), v.r.status + " " + v.out);
} catch (x) { check("the test ran to its end", false, x.stack || x); }
// the temporary folder is left in place: this test removes nothing
console.log(`test-research-kwp: ${ok}/${n}`);
process.exit(ok === n ? 0 : 1);
