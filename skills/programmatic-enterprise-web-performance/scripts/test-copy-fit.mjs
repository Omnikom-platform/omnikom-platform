#!/usr/bin/env node
// test-copy-fit.mjs: every page of the client's copy fits its sheet (analysis-copy.mjs FIT, run by the browser before it prints). No browser starts in a test: the script runs on a small page of its own here (tags,
// classes, a height for each line of text), which is all it reads. A page too full is set closer, then the last of its least rows leave it, whole; the client's own row and the count in the headline stay right; a page
// that still does not fit is named in the title (client-copy-pdf.mjs refuses that print: test-client-copy-pdf.mjs case 21). That it holds in Chrome is seen on the printed reports.
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker } from "./lib-test-kit.mjs";

if (process.argv.includes("--help")) { console.log("Usage: node test-copy-fit.mjs [--no-mutants] [--mutant NAME] [--json]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));

// ---- a page to run the script on
class El {
  constructor(tag, cls, up) { this.tagName = tag.toUpperCase(); this.cls = new Set(cls); this.up = up; this.children = []; this.text = ""; this.classList = { add: (c) => this.cls.add(c), contains: (c) => this.cls.has(c) }; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); } set textContent(t) { this.children = []; this.text = t; }
  get previousElementSibling() { const l = this.up.children; return l[l.indexOf(this) - 1] || null; }
  remove() { this.up.children.splice(this.up.children.indexOf(this), 1); }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  is(one) { const [tag, ...cls] = one.split("."); return (!tag || tag === "*" || tag.toUpperCase() === this.tagName) && cls.every((c) => this.cls.has(c)); }
  fits(sel) { return sel.split(",").some((s) => { const p = s.trim().split(/\s+/); if (!this.is(p.pop())) return false; let n = this.up; while (p.length && n) { if (n.is(p.at(-1))) p.pop(); n = n.up; } return !p.length; }); }
  querySelectorAll(sel) { return this.all().filter((x) => x.fits(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { let n = this; while (n && !n.fits(sel)) n = n.up; return n; }
  // a line of 80 letters is 20 high; what stands in a row stands side by side; "dense" and "close" take air out
  get high() { const own = this.text.trim() ? Math.ceil(this.text.trim().length / 80) * 20 : 0, hs = this.children.map((c) => c.high), h = own + (this.tagName === "TR" || this.tagName === "LI" ? Math.max(0, ...hs) + 14 : hs.reduce((a, b) => a + b, 0)); return this.cls.has("dense") ? h * 0.95 : this.cls.has("close") ? h * 0.6 : h; }
  get scale() { return (this.up ? this.up.scale : 1) * (this.cls.has("dense") ? 0.95 : this.cls.has("close") ? 0.6 : 1); }
  get top() { if (this.is(".rf")) return 1000; if (this.is(".in")) return 80; if (!this.up || this.is("section")) return 0; const l = this.up.children, side = this.up.tagName === "TR" || this.up.tagName === "LI"; return this.up.top + (side ? 0 : l.slice(0, l.indexOf(this)).reduce((a, c) => a + c.high, 0) * this.up.scale); }
  getBoundingClientRect() { const height = this.high * (this.up ? this.up.scale : 1); return { top: this.top, bottom: this.top + height, height, width: 700 }; }
}
function parse(html) {
  const root = new El("body", [], null); let at = root;
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (m[4]) at.text += m[4]; else if (m[1]) at = at.up; else { const e = new El(m[2], ((/class="([^"]*)"/.exec(m[3]) || [])[1] || "").split(" ").filter(Boolean), at); at.children.push(e); at = e; }
  }
  return root;
}
const LONG = "A sentence that is long enough to stand on two lines of the page when it is set in the size the report uses for its lines. ";
const page = (n, inner) => '<section class="pg" id="p' + n + '"><div class="rh"><span>Alder Plumbing</span></div><div class="in">' + inner + '</div><div class="rf"><span>Prepared by Omnikom</span><b>' + n + "</b></div></section>";
const grid = (n) => '<h2>Who comes up</h2><div class="body lead"><div class="tb"><table class="grid"><tr><th>Who</th><th>How</th></tr>' + Array.from({ length: n }, (_, i) => "<tr><td>Firm " + (i + 1) + "</td><td>" + LONG + "</td></tr>").join("") + '<tr class="you"><td>Your own website</td><td>none</td></tr></table></div><ul class="pts c1"><li><span>First point.</span></li><li><span>Second point.</span></li><li><span>Third point.</span></li></ul></div>';
const summary = (n) => '<h2>Six things hold you back</h2><ol class="back own">' + Array.from({ length: n }, (_, i) => '<li><b class="i">' + (i + 1) + "</b><span>" + LONG.repeat(3) + '</span><span class="see">Page 3</span></li>').join("") + '</ol><h3>What works</h3><ul class="have">' + "<li><b>6</b><span>pages</span></li>".repeat(4) + "</ul>";
const plan = (n, times) => '<h2>' + n + ' fixes</h2><div class="planw tall" style="--n:' + n + '"><table class="plan"><tr><th>#</th></tr>' + Array.from({ length: n }, (_, i) => "<tr><td>" + (i + 1) + "</td><td>" + LONG + '</td><td><b class="n">4.9<small> seconds</small></b>' + LONG.repeat(times) + "</td><td>Omnikom</td><td>4</td></tr>").join("") + "</table></div>";

export async function scenarios(dir) {
  const results = [], check = checker(results);
  let A; try { A = await import(pathToFileURL(path.join(dir, "analysis-copy.mjs")).href); } catch (e) { check("the report's program loads", false, String(e).slice(0, 300)); return results; }
  const lay = (body) => {
    const root = parse(body), doc = { title: "Alder Plumbing: SEO audit", querySelectorAll: (s) => root.querySelectorAll(s) };
    vm.runInNewContext(String(A.FIT).replace(/^<script>|<\/script>$/g, ""), { document: doc });
    const pages = root.querySelectorAll("section.pg"), rows = (p, s) => p.querySelectorAll(s);
    return { pages, rows, title: doc.title, low: (p) => Math.max(...p.querySelectorAll(".in *").map((e) => e.getBoundingClientRect().bottom)) };
  };
  try {
    { const o = lay(page(2, grid(4)) + page(3, grid(40))), [small, big] = o.pages;
      check("a page that fits is left as it is", o.rows(small, "table.grid tr").length === 6 && o.rows(small, "ul.pts li").length === 3 && !small.querySelector(".dense"), o.title);
      const left = o.rows(big, "table.grid tr").map((r) => /Firm (\d+)/.exec(r.textContent)?.[1]).filter(Boolean).map(Number);
      check("a table too long loses its last rows, whole, and the page is not named", left.length >= 5 && left.length < 40 && left.every((x, i) => x === i + 1) && o.low(big) <= 997 && !/TOO-FULL/.test(o.title), JSON.stringify([left.length, o.low(big), o.title]));
      check("the client's own row stays", o.rows(big, "tr.you").length === 1, String(o.rows(big, "tr.you").length)); }
    { const o = lay(page(2, summary(9))), p = o.pages[0], held = o.rows(p, "ol.back li").length, words = ["", "One thing holds", "Two things hold", "Three things hold", "Four things hold", "Five things hold", "Six things hold"][held] || held + " things hold";
      check("the headline of the summary counts the things that are left", held >= 3 && held < 9 && p.querySelector("h2").textContent === words + " you back" && o.rows(p, "ul.have li").length === 2 && !/TOO-FULL/.test(o.title), JSON.stringify([held, p.querySelector("h2").textContent, o.title])); }
    { const o = lay(page(2, plan(5, 5)) + page(3, plan(9, 12)) + page(4, plan(9, 5))), [fits, full, long] = o.pages, held = o.rows(long, ".n").length;
      check("a plan too tall is set closer and keeps every row", Boolean(fits.querySelector(".planw.close")) && o.rows(fits, ".n").length === 5 && fits.querySelector("h2").textContent === "5 fixes" && o.low(fits) <= 997, o.title + " " + o.low(fits));
      check("a plan of many fixes loses the last ones, never the first five, and its headline counts those that are left", held >= 5 && held < 9 && o.low(long) <= 997 && long.querySelector("h2").textContent === held + " fixes" && o.rows(full, ".n").length === 5, JSON.stringify([held, o.low(long), long.querySelector("h2").textContent, o.rows(full, ".n").length]));
      check("a page that still holds more than a sheet is named in the title", /TOO-FULL-3$/.test(o.title), o.title); }
  } catch (e) { check("the test ran to its end", false, e.stack); }
  return results;
}

const P = "analysis-copy.mjs";
export const MUTANTS = [
  { name: "nothing is taken out", patches: [{ file: P, from: "while(over(pg)&&n++<60){", to: "while(false){" }], expect: [/loses its last rows/] },
  { name: "the client's own row is cut", patches: [{ file: P, from: "&&!r.classList.contains(\"you\");});", to: ";});" }], expect: [/own row stays/] },
  { name: "the headline keeps the old number", patches: [{ file: P, from: "pg.querySelector(\"h2\").textContent=", to: "pg.lang=" }], expect: [/headline of the summary/] },
  { name: "a plan too tall is not set closer", patches: [{ file: P, from: "pw.classList.add(\"close\");continue;", to: "break;" }], expect: [/set closer/] },
  { name: "the plan keeps its old count", patches: [{ file: P, from: "e.textContent=e.textContent.replace(/^\\d+/,left);", to: "void 0;" }], expect: [/headline counts those/] },
  { name: "a page too full is not named", patches: [{ file: P, from: "if(bad.length)document.title+=", to: "if(false)document.title+=" }], expect: [/named in the title/] },
];

process.exit(await main({ label: "COPY FIT", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
