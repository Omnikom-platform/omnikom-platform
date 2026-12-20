// Usage: node test-copy-charts-gates.mjs [--scripts <dir>] [--quiet] [--mutants] [--only <id>]
// Test of the chart changes to client-copy-gates.mjs (playbook parts 10 and 5, build note V8) on INVENTED pages: the gate "pictures" allows the logo and
// the four charts of part 10 drawn in the page (inline svg of class chart and data-chart map, rivals, demand or ai; no image, no use, no link in it) and nothing
// else that is a picture; the gate "numbers" reads the text of a chart (text and title elements) like any other text of the page: every number needs a printed
// cell of that page's sheet rows; the gate "internal words" reads it too. --mutants: watched-fail, one break at a time on a copy of the skill.
// Exit 0 = all pass, exit 1 = a case failed.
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
  const G = "client-copy-gates.mjs";
  const MUT = [
    { id: "numbers-ignore-chart-text", file: G, from: 'const v = (visible(t) + " " + chartText(t)).replace(', to: 'const v = visible(t).replace(', red: "case 1:" },
    { id: "numbers-chart-title-ignored", file: G, from: '(c.match(/<(?:text|title)\\b[^>]*>[\\s\\S]*?<\\/(?:text|title)>/g) || [])', to: '(c.match(/<(?:text)\\b[^>]*>[\\s\\S]*?<\\/(?:text)>/g) || [])', red: "case 1:" },
    { id: "pictures-any-chart-kind", file: G, from: "(?:map|rivals|demand|ai)", to: "[a-z]+", red: "case 3:" },
    { id: "pictures-chart-image-allowed", file: G, from: 'const CHART_BAD = /<(?:image|use|foreignObject|a)\\b|href=|url\\(/i;', to: 'const CHART_BAD = /<(?:foreignObject)\\b/i;', red: "case 3:" },
    { id: "pictures-chart-unmarked", file: G, from: 'class="chart"[^>]*>[\\s\\S]*?<\\/svg>/g) || []).forEach', to: 'class="chartx"[^>]*>[\\s\\S]*?<\\/svg>/g) || []).forEach', red: "case 3:" },
    { id: "words-ignore-chart-text", file: G, from: 'const text = secs.map((s) => visible(s) + " " + chartText(s));', to: "const text = secs.map(visible);", red: "case 4:" },
  ];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "copycharts-mut-"));
  let ok = 0;
  const runOne = (m) => new Promise((resolve) => {
    const copy = path.join(root, m.id);
    fs.cpSync(skill, copy, { recursive: true, filter: (s) => !/[\\/](runs|site-checks|\.git)([\\/]|$)/.test(s) });
    const f = path.join(copy, "scripts", m.file); const src = fs.readFileSync(f, "utf8");
    const hits = src.split(m.from).length - 1;
    if (hits !== 1) return resolve({ good: false, line: "MUTANT " + m.id + ": PATCH DID NOT APPLY (target text found " + hits + " times in " + m.file + ")" });
    fs.writeFileSync(f, src.replace(m.from, () => m.to));
    const c = spawn(process.execPath, [path.join(copy, "scripts", "test-copy-charts-gates.mjs"), "--scripts", path.join(copy, "scripts"), "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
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
const { gates } = await import(pathToFileURL(path.join(dir, "client-copy-gates.mjs")).href + "?" + Math.random()).catch((e) => (console.error(String(e)), {}));   // the error is printed: a mutant run reads a missing module as a crash, never a catch
const LOGO = "file:///logo.png", MONTH = "March 2031", NAME = "Birchwood Plumbing";
const HEAD = '<div class="rh"><span class="nm">' + NAME + '</span><span>SEO, AI search and local audit, ' + MONTH + '</span></div>';
const FOOT = (i, n) => '<div class="rf"><span>Prepared by Omnikom</span><b>' + i + " / " + n + "</b></div>";
const STEPS = '<ol class="steps"><li><span class="sn">1</span><div><b>We draft</b></div></li></ol>';
const W = (i, n, body) => HEAD + '<div class="in">' + body + "</div>" + FOOT(i, n);
const chart = (kind, inner, cls = "chart") => '<svg class="' + cls + '" data-chart="' + kind + '" viewBox="0 0 200 100" role="img">' + inner + "</svg>";
const BARS = '<title>Reviews</title><rect x="0" y="0" width="80" height="10"/><text x="0" y="20">Birchwood Plumbing 31</text><text x="0" y="40">Hilltop Pipes 120</text>';
const doc = (p3) => '<!doctype html><html><head><style>@font-face{font-family:X;src:url(f.woff2) format("woff2")}</style></head><body>' + Array.from({ length: 6 }, (_, k) => k + 1).map((i) => i === 1
  ? '<section class="cover" id="p1"><img class="logo" src="' + LOGO + '" alt="Omnikom"><h1>' + NAME + "</h1></section>"
  : '<section class="pg" id="p' + i + '">' + W(i, 6, i === 6 ? "<h2>How we work</h2>" + STEPS : i === 3 ? p3 : "<p>More text.</p>") + "</section>").join("\n") + "</body></html>";
const ROWS = [["month of the audit", "1", MONTH], ["reviews", "3", "31"], ["rival reviews", "3", "120"]];
const mkTsv = (rows = ROWS) => ["page\ttext\tprinted\tfile\twhere\tvalue\tmeasured\tkind", ...rows.map(([l, p, v]) => [p, l, v, "f.json", "w", "v", "m", "k"].join("\t"))].join("\n") + "\n";
const stopOf = (fn) => { try { fn(); return ""; } catch (e) { return e.isStop ? e.message : "NOT A STOP: " + e.message; } };
const ask = (html, tsv = mkTsv()) => stopOf(() => gates({ html, tsv, pages: 6, logoUrl: LOGO }));
const P3 = (x) => doc("<p>Rivals have more reviews.</p>" + x);
const want = (msg, re) => (re.test(msg) ? [] : [JSON.stringify(msg) + " vs " + re]);

run("case 1: THE NUMBERS GATE READS CHART TEXT: a chart label with a number that no printed cell of its page holds is refused; a title number too; with the cells it passes; drawn on page 3 it needs the rows of page 3", () => {
  const bad = [];
  bad.push(...want(ask(P3(chart("rivals", BARS)), mkTsv(ROWS.slice(0, 2))), /^STOP: gate numbers: page 3 prints 120 and no printed cell of page 3 of the sheet holds it$/));
  bad.push(...want(ask(P3(chart("rivals", BARS.replace("<title>Reviews", "<title>Reviews 777")))), /^STOP: gate numbers: page 3 prints 777 /));
  const g = ask(P3(chart("rivals", BARS))); if (g !== "") bad.push("green half: " + g);
  bad.push(...want(ask(P3(chart("rivals", BARS)), mkTsv([ROWS[0], ["reviews", "2", "31"], ["rival reviews", "2", "120"]])), /^STOP: gate numbers: page 3 prints 31, 120 /));
  return [bad.length === 0, bad.join(" | ")];
});
run("case 2: PICTURES STAY CLOSED: a second img, a stock image src, a data image and a site screenshot are still refused; an svg drawn in the page is not a picture", () => {
  const bad = [], re = /^STOP: gate pictures: /;
  for (const x of ['<img src="stock.jpg">', '<img class="logo" src="shot.png">', '<img src="data:image/png;base64,AAAA">', '<picture><source srcset="a.webp"></picture>']) { const m = ask(P3(x)); if (!re.test(m)) bad.push(x + ": " + JSON.stringify(m)); }
  const g = ask(P3(chart("rivals", BARS))); if (g !== "") bad.push("a drawn chart: " + g);
  return [bad.length === 0, bad.join(" | ")];
});
run("case 3: A CHART IS ONE OF THE FOUR: a chart of another kind, an image, a use, a link or a url() inside a chart is refused; each of map, rivals, demand, ai passes", () => {
  const bad = [], re = /^STOP: gate pictures: /;
  for (const k of ["map", "rivals", "demand", "ai"]) { const g = ask(P3(chart(k, "<rect/>"))); if (g !== "") bad.push(k + ": " + g); }
  for (const [n, x] of [["kind", chart("photo", "<rect/>")], ["no kind", '<svg class="chart" viewBox="0 0 1 1"><rect/></svg>'], ["image", chart("map", '<image href="a.png"/>')], ["use", chart("map", '<use href="#a"/>')], ["link", chart("map", '<a href="x"><rect/></a>')], ["url", chart("map", '<rect style="fill:url(#g)"/>')]]) { const m = ask(P3(x)); if (!re.test(m)) bad.push(n + ": " + JSON.stringify(m)); }
  return [bad.length === 0, bad.join(" | ")];
});
run("case 4: INTERNAL WORDS IN A CHART: a code word or a status word in a chart label is refused like one in the text", () => {
  const bad = [];
  bad.push(...want(ask(P3(chart("rivals", BARS.replace("Hilltop Pipes", "sitemapPages")))), /^STOP: gate internal words: page 3 prints "sitemapPages"$/));
  bad.push(...want(ask(P3(chart("rivals", BARS.replace("Hilltop Pipes", "pending")))), /^STOP: gate internal words: page 3 prints "pending"$/));
  return [bad.length === 0, bad.join(" | ")];
});

const failed = results.filter((r) => !r.ok);
console.log(results.length - failed.length + "/" + results.length + " passed" + (failed.length ? "; FAILED: " + failed.map((r) => r.name.split(":")[0]).join(" | ") : ""));
process.exit(failed.length ? 1 : 0);
