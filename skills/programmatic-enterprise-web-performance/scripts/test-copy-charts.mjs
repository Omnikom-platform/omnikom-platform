// Usage: node test-copy-charts.mjs [--scripts <dir>] [--quiet] [--mutants] [--only <id>]
// Test of client-copy-charts.mjs: the four charts of part 10 of the playbook (map, rivals, demand, ai) drawn as inline svg from resolved run data, on INVENTED data.
// Pinned: each kind draws one svg of class chart with its data-chart and only plain shapes and text; every printed label and value gets its own sheet row (8 columns,
// the page it is on); no items = no chart (null, never an empty frame); markup in a label is escaped; a chart passes the gates of the copy with its own rows
// and is refused when one row is missing. --mutants: watched-fail on a copy of the skill. Exit 0 = all pass, exit 1 = a case failed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : here);
const quiet = args.includes("--quiet");
const skill = path.dirname(dir);

if (args.includes("--mutants")) {
  const C = "client-copy-charts.mjs";
  const MUT = [
    { id: "no-items-draws-frame", file: C, from: "if (!items.length) return null;", to: "", red: "case 2:" },
    { id: "label-not-escaped", file: C, from: 'const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");', to: "const esc = (x) => String(x);", red: "case 3:" },
    { id: "value-row-dropped", file: C, from: "const cell = (src, printed, stands, what) => rows.push(", to: 'const cell = (src, printed, stands, what) => what !== "chart value" && rows.push(', red: "case 1:" },
    { id: "label-row-dropped", file: C, from: "const cell = (src, printed, stands, what) => rows.push(", to: 'const cell = (src, printed, stands, what) => what !== "chart label" && rows.push(', red: "case 1:" },
    { id: "kind-not-marked", file: C, from: 'data-chart="${spec.kind}"', to: 'data-chart="map"', red: "case 1:" },
    { id: "bar-length-fixed", file: C, from: "w = r2((num(it.value) / most) * room)", to: "w = 60", red: "case 5:" },
    { id: "map-count-fixed", file: C, from: "items.filter((it) => STATE(it.value) === s).length", to: "3", red: "case 6:" },
    { id: "map-tile-moved", file: C, from: "return cells.map(([x, y]) => [x + 1, y + 1]);", to: "return cells.map(([x, y]) => [y + 1, x + 1]);", red: "case 6:" },
  ];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "charts-mut-"));
  let ok = 0;
  const runOne = (m) => new Promise((resolve) => {
    const copy = path.join(root, m.id);
    fs.cpSync(skill, copy, { recursive: true, filter: (s) => !/[\\/](runs|site-checks|\.git)([\\/]|$)/.test(s) });
    const f = path.join(copy, "scripts", m.file); const src = fs.readFileSync(f, "utf8");
    const hits = src.split(m.from).length - 1;
    if (hits !== 1) return resolve({ good: false, line: "MUTANT " + m.id + ": PATCH DID NOT APPLY (target text found " + hits + " times in " + m.file + ")" });
    fs.writeFileSync(f, src.replace(m.from, () => m.to));
    const c = spawn(process.execPath, [path.join(copy, "scripts", "test-copy-charts.mjs"), "--scripts", path.join(copy, "scripts"), "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => c.kill(), 120000);
    c.on("close", (code) => {
      clearTimeout(t);
      const failed = (out.match(/^FAIL .*$/gm) || []).map((l) => l.slice(5).split(" :: ")[0]);
      const hit = failed.some((n) => n.startsWith(m.red));
      // a crash is never a catch (UNIFY m-sweep2, as test-run-home): a missing module (since d2548e63 lib-position.mjs imports ../schemas/engine-parts.json) or a kill at the time limit counts as survived
      const crash = code === null ? "killed (no exit code)" : ((out.match(/ERR_MODULE_NOT_FOUND[^\n]*|Cannot find (?:module|package)[^\n]*/) || [])[0] || "");
      resolve({ good: code !== 0 && hit && !crash, line: "MUTANT " + m.id + ": " + (crash ? "CRASHED, counted as survived (" + crash.slice(0, 160) + ")" : code === 0 ? "STAYED GREEN (case measures nothing)" : hit ? "red for the right reason" : "red, but NOT the expected case") + " | expected " + m.red + " | failed: " + (failed.join(" ; ").slice(0, 160) || "(none)") });
    });
  });
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const queue = MUT.filter((m) => !only || m.id === only);
  await Promise.all(Array.from({ length: 2 }, async () => { while (queue.length) { const r = await runOne(queue.shift()); console.log(r.line); if (r.good) ok++; else process.exitCode = 1; } }));
  console.log("mutants: " + ok + "/" + (only ? 1 : MUT.length) + " red for the right reason");
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); if (!quiet) console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " :: " + String(detail).slice(0, 400))); else if (!ok) console.log("FAIL " + name + " :: " + String(detail).slice(0, 200)); };
const run = (name, fn) => { let r; try { r = fn(); } catch (e) { r = [false, e.stack || String(e)]; } check(name, r[0], r[1]); };
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random()).catch((e) => (console.error(String(e)), { error: e }));   // printed: a mutant run reads a missing module as a crash, never a catch
const { drawChart, CHART_KINDS, ...rest } = await imp("client-copy-charts.mjs");
const { gates } = await imp("client-copy-gates.mjs");
const src = (file, where, value) => ({ file, where, value: String(value), measured: "2031-03-01T00:00:00.000Z" });
const item = (label, value, f = "x/data.json", w = "rows[0]", extra = {}) => ({ label, value: String(value), labelSrc: src(f, w + ".name", label), valueSrc: src(f, w + ".n", value), ...extra });
const SPECS = {
  map: { kind: "map", title: "Where you show on the map", items: [item("North Gate", 2), item("Mill Road", 7), item("Quay", 0), item("Hilltop", 1)] },
  rivals: { kind: "rivals", title: "Words of text on the home page", items: [item("Birchwood Plumbing", 212, "x/a.json", "rows[0]", { you: true }), item("Hilltop Pipes", 640, "x/a.json", "rows[1]"), item("Creek Drains", 455, "x/a.json", "rows[2]")] },
  demand: { kind: "demand", title: "How often buyers search each month", items: [item("boiler repair", 880), item("drain cleaning", 590)] },
  ai: { kind: "ai", title: "Answers that name you and answers that name rivals", items: [{ ...item("ChatGPT", 1), other: "7", otherSrc: src("x/data.json", "rows[0].m", 7) }, { ...item("Gemini", 0, "x/data.json", "rows[1]"), other: "8", otherSrc: src("x/data.json", "rows[1].m", 8) }] },
};

run("case 1: THE FOUR KINDS: each draws one svg of class chart with its own data-chart, only rect, line, circle, g, text and title inside; every label and every value gets its own sheet row of 8 columns on the page asked for", () => {
  const bad = [];
  if (!drawChart) return [false, "client-copy-charts.mjs has no drawChart: " + (rest.error || "")];
  if (JSON.stringify(Object.keys(CHART_KINDS || {}).sort()) !== JSON.stringify(["ai", "demand", "map", "rivals"])) bad.push("kinds: " + JSON.stringify(Object.keys(CHART_KINDS || {})));
  for (const [k, spec] of Object.entries(SPECS)) {
    const r = drawChart(spec, { page: 4 });
    if (!r) { bad.push(k + ": null"); continue; }
    if ((r.html.match(/<svg\b/g) || []).length !== 1 || !r.html.startsWith('<svg class="chart" data-chart="' + k + '"')) bad.push(k + ": not one svg of its kind: " + r.html.slice(0, 80));
    const tags = [...new Set((r.html.match(/<([a-z]+)\b/g) || []).map((t) => t.slice(1)))].filter((t) => !["svg", "rect", "line", "circle", "g", "text", "title"].includes(t));
    if (tags.length) bad.push(k + ": other tags " + tags.join());
    const n = spec.items.length, want = k === "ai" ? n * 3 : n * 2;
    if (r.rows.length !== want) bad.push(k + ": " + r.rows.length + " rows, expected " + want);
    if (r.rows.some((x) => x.length !== 8 || x[0] !== 4)) bad.push(k + ": a row is not 8 columns on page 4");
    for (const it of spec.items) if (!r.rows.some((x) => x[5] === it.value && x[3] === it.valueSrc.file)) bad.push(k + ": no row for the value " + it.value);
  }
  return [bad.length === 0, bad.join(" | ")];
});
run("case 2: NO ITEMS, NO CHART: an empty or missing item list gives null, never an empty frame", () => {
  const bad = [];
  if (drawChart({ ...SPECS.map, items: [] }, { page: 4 }) !== null) bad.push("empty");
  if (drawChart({ kind: "demand", title: "x" }, { page: 4 }) !== null) bad.push("missing");
  return [bad.length === 0, bad.join(" | ")];
});
run("case 3: A LABEL IS TEXT: markup in a label is escaped, never a tag", () => {
  const r = drawChart({ ...SPECS.demand, items: [item('<script>x</script> & "co"', 5)] }, { page: 4 });
  return [!!r && !r.html.includes("<script") && r.html.includes("&lt;script&gt;") && r.html.includes("&amp;"), r && r.html.slice(0, 300)];
});
run("case 4: THE GATES: each chart in a page with its own rows passes every gate; the same page with the rows of one chart missing is refused by the gate numbers", () => {
  const bad = [], LOGO = "file:///logo.png", MONTH = "March 2031";
  const HEAD = '<div class="rh"><span>SEO, AI search and local audit, ' + MONTH + "</span></div>", FOOT = (i) => '<div class="rf"><span>Prepared by Omnikom</span><b>' + i + " / 6</b></div>";
  for (const k of ["map", "rivals", "demand", "ai"]) {
    const r = drawChart(SPECS[k], { page: 3 });
    const doc = '<!doctype html><html><body>' + [1, 2, 3, 4, 5, 6].map((i) => i === 1 ? '<section class="cover" id="p1"><img class="logo" src="' + LOGO + '" alt="O"><h1>Birchwood Plumbing</h1></section>' : '<section class="pg" id="p' + i + '">' + HEAD + '<div class="in">' + (i === 3 ? "<p>Rivals show more.</p>" + r.html : i === 6 ? '<h2>How we work</h2><ol class="steps"><li><span class="sn">1</span></li></ol>' : "<p>More text.</p>") + "</div>" + FOOT(i) + "</section>").join("") + "</body></html>";
    const tsv = (rows) => ["page\ttext\tprinted\tfile\twhere\tvalue\tmeasured\tkind", ["1", "month of the audit", MONTH, "f", "w", "v", "m", "k"].join("\t"), ...rows.map((x) => x.join("\t"))].join("\n") + "\n";
    let g = ""; try { gates({ html: doc, tsv: tsv(r.rows), pages: 6, logoUrl: LOGO }); } catch (e) { g = e.message; }
    if (g) bad.push(k + ": " + g);
    const num = r.rows.filter((x) => /\d/.test(String(x[2])));
    if (num.length) { let g2 = ""; try { gates({ html: doc, tsv: tsv(r.rows.filter((x) => x !== num[0])), pages: 6, logoUrl: LOGO }); } catch (e) { g2 = e.message; } if (!/^STOP: gate numbers: page 3 prints /.test(g2)) bad.push(k + ": a missing row was not refused: " + JSON.stringify(g2)); }
  }
  return [bad.length === 0, bad.join(" | ")];
});
run("case 5: BARS ARE TO SCALE: the longest value is the longest bar and stands first, a bar is in proportion, a zero has no bar", () => {
  const r = drawChart(SPECS.rivals, { page: 4 }), w = (r?.html.match(/<rect[^>]*class="bar"[^>]*>/g) || []).map((t) => Number(/width="([\d.]+)%"/.exec(t)?.[1]));
  const z = drawChart({ ...SPECS.demand, items: [item("a", 10), item("b", 0)] }, { page: 4 }), zw = (z?.html.match(/<rect[^>]*class="bar"[^>]*>/g) || []).map((t) => Number(/width="([\d.]+)%"/.exec(t)?.[1]));
  return [w.length === 3 && w[0] === Math.max(...w) && Math.abs(w[2] / w[0] - 212 / 640) < 0.02 && Math.abs(w[1] / w[0] - 455 / 640) < 0.02 && zw.length === 1, JSON.stringify({ w, zw })];
});
run("case 6: THE MAP IS A FIELD: nine spots named by their way from the town stand as three by three with the town in the middle, each with its state in words, the states counted; spots whose names hold no way stand as a list, with no key", () => {
  const spots = [["Middle of town", 1], ["2 miles north", 2], ["2 miles east", 7], ["2 miles south", 0], ["2 miles west", 0], ["2.5 miles north-east", 0], ["2.5 miles south-west", 9]], r = drawChart({ ...SPECS.map, items: spots.map(([l, v]) => item(l, v)) }, { page: 4 }), bad = [];
  if (!r?.field) return [false, "no field"];
  const tiles = (r.html.match(/<rect class="spot"[^>]*>/g) || []).map((t) => [Number(/ x="([\d.]+)"/.exec(t)[1]), Number(/ y="([\d.]+)"/.exec(t)[1])]), xs = [...new Set(tiles.map((t) => t[0]))].sort((a, b) => a - b), ys = [...new Set(tiles.map((t) => t[1]))].sort((a, b) => a - b), at = tiles.map(([x, y]) => xs.indexOf(x) + "," + ys.indexOf(y)).join(" ");
  if (at !== "1,1 1,0 2,1 1,2 0,1 2,0 0,2") bad.push("the tiles stand at " + at);
  const counts = [...r.key.matchAll(/<span>([^<]*)<\/span><b>(\d+)<\/b>/g)].map((m) => m[1] + " " + m[2]).join(", ");
  if (counts !== "In the first three 2, Listed lower down 2, Not shown 3") bad.push("the key says " + counts);
  if (r.rows.filter((x) => x[7] === "chart count").length !== 3) bad.push("the counts have no sheet rows");
  if ((r.html.match(/>Not shown<\/text>/g) || []).length !== 3) bad.push("a tile does not say its state");
  const list = drawChart(SPECS.map, { page: 4 });
  if (list.field || list.key || (list.html.match(/<rect class="spot"/g) || []).length !== 4) bad.push("spots with no way in their names are not a list");
  return [bad.length === 0, bad.join(" | ")];
});

const failed = results.filter((r) => !r.ok);
console.log(results.length - failed.length + "/" + results.length + " passed" + (failed.length ? "; FAILED: " + failed.map((r) => r.name.split(":")[0]).join(" | ") : ""));
process.exit(failed.length ? 1 : 0);
