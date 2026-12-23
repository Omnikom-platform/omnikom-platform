// Usage: node test-analysis-copy.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of analysis-copy.mjs (AB-8, parts AU.S-4 and AU.D-47): the checked analysis of the judge printed as the client's report of 6 to 8 pages in the old
// copy's look, with its numbers sheet, every gate passed before anything is written. Run on INVENTED run folders (a profile with gathered stations and small
// invented files, an invented analysis), the REAL analysis-check.mjs makes the checked file and the sheet, the real analysis-copy.mjs runs as a child
// process with the real words and assets folders and the real product book. No network, no model, no browser.
// PDF-DESIGN: each section stands under its own label and heading, the summary is headed by the first finding, every figure points to the page that prints it (cases 24 to 28).
// AB-8c: the sections are packed onto pages by their size in lines (analysis-shape.mjs), the floor is counted on analysis pages at least half full, a page with little on it is set larger (roomy).
// Pinned: the pages and their order, the sheet (the month row, one row per pointer on the page that prints it, plan rows, step titles), every STOP with its own
// words and nothing written, the gates, the escaping of every value, the number format, the plan from fixes.json, the last page and the WORKS rule against the
// old data layer's rule, the manifest step. Mutants: a fault patched into a copy of the scripts must turn the named case red.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main, W as writeFile, J as readJson } from "./lib-test-kit.mjs";
import { readStamp } from "./lib-second-reader.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const WORDS = path.join(SKILL, "client-copy"), ASSETS = path.join(SKILL, "assets", "client-copy"), BOOK = path.join(SKILL, "..", "..", "docs", "product", "1-product.md");
const GEN = "2031-03-01T00:00:00.000Z";
const BT = String.fromCharCode(96);
const S = (f, p) => "{{" + f + "#" + p + "}}";
const EVIL = "<img src=x onerror=alert(1)>", AMP = 'Tom & "Jerry" <b>bold</b>';
const DATA = {
  site: { name: "Birchwood Plumbing", pages: 12, words: 1234567, route: "Route 66 Diner", paths: ["/", "/how-it-works", "/chimney-caps-1"], evil: EVIL, amp: AMP, term: "drain repair" },
  search: { share: 5, tier: 2, clicks: 40 },
  assistants: { named: 4, asked: 10, first: "Hilltop" },
  local: { name: "Acme Heating", photos: 3, n: 9, reviews: 41 },
  rivals: { top: "Hilltop Pipes", second: "Valley Pipes", third: "Creek Plumbing" },
};
const PTR = { site: ["pages", "words", "term"], search: ["share", "tier", "clicks"], local: ["photos", "n", "reviews"], rivals: ["top", "second", "third"], assistants: ["named", "asked", "first"] };
const ptrs = (topic) => PTR[topic].map((k) => S(topic + ".json", k));
// plain filler: a point or a table row with no pointer and no digit
const PT6 = ["Rivals send more words than you do.", "Search engines list only what they can read on a page.", "A page with few words is shown for few searches.", "Rivals give each product a page of its own.", "Your home page names the shop and little else.", "Buyers who search by town find a page for each town."];
const NAMES = ["Hilltop", "Valley", "Creek", "Meadow", "Harbor", "Summit", "Orchard", "Forest", "Lakeside", "Riverside", "Woodside", "Northgate"];
const plainRows = (k) => Array.from({ length: k }, (_, i) => [NAMES[i % NAMES.length] + " Bakery", "Fewer words"]);
// a section filled to 21 lines by the pack rule's own count (heading and lede 5, 6 points, a table of 8 rows 2 + 8): two of them never share a page, so each has a page of its own, as the cases below expect
const full = (s) => { const points = [...s.points]; while (points.length < 6) points.push(PT6[points.length]); const t = s.table || { columns: ["Business", "Words"], rows: [] }, rows = [...t.rows]; while (rows.length < 8) rows.push(plainRows(8)[rows.length]); return { ...s, points, table: { ...t, rows } }; };
const sec = (topic, extra = {}) => full({ topic, title: "What we read about " + topic, lede: "A plain sentence about " + topic + " in your market today.", points: ["A plain point about " + topic, "Here are " + ptrs(topic).join(", ") + " today"], ...extra });
// a section built to be exactly L lines (L up to 11 is points only, above that 6 points or fewer and a table), its first point holding one pointer
const sized = (topic, L) => { let p = L - 5, rows = 0; if (L > 11) for (p = 6; p >= 1; p--) { rows = L - 5 - p - 2; if (rows >= 1 && rows <= 12) break; } const points = PT6.slice(0, p); points[0] = "Here is " + S(topic + ".json", PTR[topic][0]); return { topic, title: "What we read about " + topic, lede: "A plain sentence about " + topic + " in your market today.", points, ...(rows ? { table: { columns: ["Business", "Words"], rows: plainRows(rows) } } : {}) }; };
const A1 = () => ({
  business: S("site.json", "name"),
  verdict: "Buyers who search for what you sell are shown other firms.",
  numbers: [{ value: S("site.json", "pages"), label: "pages Google can list for you" }, { value: S("site.json", "words"), label: "words your pages send to search engines" }, { value: S("local.json", "photos") + " of " + S("local.json", "n"), label: "photos on your map listing" }],
  have: [{ value: S("site.json", "pages"), text: "pages already built for you" }, { value: S("local.json", "reviews"), text: "reviews from happy buyers" }],
  back: ["Searches for " + S("site.json", "term") + " show other firms", "Your phone page is slow"],
  sections: [sec("site", { points: ["A plain point about site", "You have " + S("site.json", "pages") + " pages and " + S("site.json", "term") + " is a search buyers type"], table: { columns: ["Page", "Words"], rows: [[S("site.json", "route"), S("site.json", "words")]] } }), sec("local", { points: ["You have " + S("local.json", "photos") + " photos on your map listing", S("local.json", "n") + " spots were looked at and " + S("local.json", "reviews") + " reviews were read"] }), sec("rivals", { points: ["The other firm is " + S("rivals.json", "top"), "The map shows " + S("local.json", "reviews") + " reviews and " + S("site.json", "term") + " is the main one"] })],
  plan: [{ fix: "site", why: "Your map listing shows " + S("local.json", "reviews") + " reviews" }, { fix: "words", why: "Search engines read " + S("site.json", "pages") + " of your pages" }, { fix: "speed", why: "Buyers wait on each of your " + S("site.json", "pages") + " pages" }],
});

const profileOf = (topics) => ({ step: "client-profile", generatedAt: GEN, stations: [...topics.map((t) => ({ id: t, what: t, verdict: "OPEN", steps: [{ id: "step-" + t, what: t, state: "RUN", bucket: "gathered", partial: false, why: null, ruling: null, outputs: [t + ".json"], files: [], fileCount: 0, jsonFiles: [t + ".json"] }] })), { id: "ads", what: "ads", verdict: "OPEN", steps: [{ id: "step-ads", what: "ads", state: "SKIPPED", bucket: "not gathered", outputs: ["ads.json"], files: [], fileCount: 0 }] }], notGathered: [], counts: {} });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("acopy");
  const copyScript = path.join(dir, "analysis-copy.mjs"), checkScript = path.join(dir, "analysis-check.mjs");
  let n = 0;
  // the real book has rows that read PARTLY today (the alert, the export): the runs below use an invented book of which every row reads WORKS; the rule itself is compared on the real book in case 8
  const bk0 = readJson(path.join(WORDS, "backing.json")), BOOK_OK = path.join(tmp, "book-ok.md");
  fs.writeFileSync(BOOK_OK, Object.values(bk0).flat().map((id) => "| " + id + " a row | WORKS |").join("\n"));
  const node = (script, args) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 120000 }); return { code: r.status, stdout: r.stdout || "", stderr: r.stderr || "" }; };
  // a run folder: the data files, the profile, the analysis; the real analysis-check writes the checked file and the sheet
  const mk = (name, topics, analysis, { site = true, internal = null } = {}) => {
    const key = site ? "https://" + name + ".example.test/" : "profile:" + name;
    const root = path.join(tmp, "site-checks", site ? name + ".example.test" : name), pewp = path.join(root, ".pewp");
    for (const t of Object.keys(DATA)) writeFile(path.join(pewp, t + ".json"), DATA[t]);
    writeFile(path.join(pewp, "profile.json"), profileOf(topics));
    writeFile(path.join(pewp, "analysis.json"), analysis);
    if (internal) writeFile(path.join(pewp, "internal", "not-gathered.json"), { rows: internal.map((why) => ({ why })) });
    const c = node(checkScript, [key, "--cwd", tmp]);
    if (c.code !== 0) throw new Error("fixture refused by the real check: " + c.stdout.slice(0, 300) + c.stderr.slice(0, 200));
    // the copy prints only the audit writer's answer (owner via HEAD 19:19): the checked analysis stands in as the writer's three files (the same shape, no charts)
    for (const [from, to] of [["analysis.json", "writer.answer.json"], ["analysis.checked.json", "writer.json"], ["analysis.sheet.json", "writer.sheet.json"]]) fs.copyFileSync(path.join(pewp, from), path.join(pewp, to));
    fs.mkdirSync(path.join(pewp, "writer"), { recursive: true }); fs.writeFileSync(path.join(pewp, "writer", "run.json"), JSON.stringify({ outcome: "checked", reader: { passed: readStamp(pewp) } }));   // the second reader passed this answer
    return { key, pewp };
  };
  const copy = (r, over = {}) => {
    const out = path.join(tmp, "out-" + ++n);
    const x = node(copyScript, [r.key, "--pewp", r.pewp, "--out", out, "--words", over.words || WORDS, "--assets", over.assets || ASSETS, "--book", over.book || BOOK_OK]);
    const files = fs.existsSync(out) ? fs.readdirSync(out).sort() : [];
    const html = files.find((f) => f.endsWith(".html")), tsv = files.find((f) => f.endsWith(".tsv"));
    return { ...x, out, files, html: html ? fs.readFileSync(path.join(out, html), "utf8") : "", tsv: tsv ? fs.readFileSync(path.join(out, tsv), "utf8") : "", lines: x.stdout.trim().split(/\r?\n/), err: x.stderr.trim() };
  };
  const secs = (html) => html.match(/<section\b[\s\S]*?<\/section>/g) || [];
  const rowsOf = (tsv) => tsv.split("\n").slice(1).filter(Boolean).map((l) => l.split("\t"));
  const G = await import(pathToFileURL(path.join(dir, "client-copy-gates.mjs")).href);
  const LOGO = pathToFileURL(path.join(ASSETS, "omnikom-logo-full.png")).href;
  const FIX = readJson(path.join(WORDS, "fixes.json")), HW = readJson(path.join(WORDS, "how-we-work.json"));
  const stopped = (r, re, label) => { const bad = []; if (r.code !== 1) bad.push(label + ": exit " + r.code + " " + r.stdout.slice(0, 120)); if (!re.test(r.err)) bad.push(label + ": stderr " + JSON.stringify(r.err.slice(0, 200)) + " vs " + re); if (r.err.split("\n").length !== 1) bad.push(label + ": more than one line"); if (r.files.length) bad.push(label + ": wrote " + r.files.join()); return bad; };
  const A1_PTR = {
    1: [["$.business", "site.json#name"], ["$.numbers[0].value", "site.json#pages"], ["$.numbers[1].value", "site.json#words"], ["$.numbers[2].value", "local.json#photos"], ["$.numbers[2].value", "local.json#n"]],
    2: [["$.business", "site.json#name"], ["$.have[0].value", "site.json#pages"], ["$.have[1].value", "local.json#reviews"], ["$.back[0]", "site.json#term"]],
    3: [["$.business", "site.json#name"], ["$.sections[0].points[1]", "site.json#pages"], ["$.sections[0].points[1]", "site.json#term"], ["$.sections[0].table.rows[0][0]", "site.json#route"], ["$.sections[0].table.rows[0][1]", "site.json#words"]],
    4: [["$.business", "site.json#name"], ["$.sections[1].points[0]", "local.json#photos"], ["$.sections[1].points[1]", "local.json#n"], ["$.sections[1].points[1]", "local.json#reviews"]],
    5: [["$.business", "site.json#name"], ["$.sections[2].points[0]", "rivals.json#top"], ["$.sections[2].points[1]", "local.json#reviews"], ["$.sections[2].points[1]", "site.json#term"]],
    6: [["$.business", "site.json#name"], ["$.plan[0].why", "local.json#reviews"], ["$.plan[1].why", "site.json#pages"], ["$.plan[2].why", "site.json#pages"]],
    7: [["$.business", "site.json#name"], ["$.numbers[0].value", "site.json#pages"], ["$.numbers[1].value", "site.json#words"], ["$.numbers[2].value", "local.json#photos"], ["$.numbers[2].value", "local.json#n"]],
  };
  try {
    // ---- 1: three sections, two have, two back, three numbers, three plan rows
    const r1 = mk("c1", ["site", "local", "rivals"], A1());
    const c1 = copy(r1), sheet1 = readJson(path.join(r1.pewp, "writer.sheet.json")).rows;
    {
      const bad = [], s = secs(c1.html);
      if (c1.code !== 0) bad.push("exit " + c1.code + " " + c1.err.slice(0, 300));
      if (c1.files.join() !== "c1.example.test-audit-2031-03-01-draft.html,numbers-2031-03-01.tsv") bad.push("files " + c1.files.join());
      if (c1.lines.length !== 3 || !/^wrote .*-draft\.html$/.test(c1.lines[0]) || !/^wrote .*numbers-2031-03-01\.tsv$/.test(c1.lines[1]) || c1.lines[2] !== "sections: 7") bad.push("console " + JSON.stringify(c1.lines));
      if (s.length !== 7 || !s[0].startsWith('<section class="cover" id="p1">') || s.some((x, i) => i > 0 && !(x.startsWith('<section class="pg') && x.includes('id="p' + (i + 1) + '">') && /^<section class="pg( roomy)?" id=/.test(x)))) bad.push("sections " + s.length);
      try { G.gates({ html: c1.html, tsv: c1.tsv, pages: 7, logoUrl: LOGO, internal: [], title: "SEO and local audit", topics: ["site", "local", "rivals"] }); } catch (e) { bad.push("gates again: " + e.message); }
      const rows = rowsOf(c1.tsv);
      if (c1.tsv.split("\n")[0] !== ["page", "the text it stands in", "printed", "file", "where in the file", "value there", "measured", "kind"].join("\t")) bad.push("sheet header");
      const month = rows.find((r) => r[1] === "month of the audit");
      if (!month || month.join("|") !== ["1", "month of the audit", "March 2031", "profile.json", "generatedAt", GEN, GEN, "RUN"].join("|")) bad.push("month row " + JSON.stringify(month));
      const want = [];
      for (const [pg, list] of Object.entries(A1_PTR)) for (const [at, ptr] of list) { const sr = sheet1.find((x) => x.at === at && x.pointer === ptr); const printed = String(Number(sr.value)) === sr.value ? Number(sr.value).toLocaleString("en-US") : sr.value; want.push([pg, at, printed, sr.file, sr.where, sr.value, sr.measured, "RUN"].join("|")); }
      const got = rows.filter((r) => r[1].startsWith("$")).map((r) => r.join("|"));
      const uniq = [...new Set(want)].sort(), gotS = [...new Set(got)].sort();
      if (uniq.join("\n") !== gotS.join("\n")) bad.push("pointer rows differ: missing " + uniq.filter((x) => !gotS.includes(x)).slice(0, 3).join(" ; ") + " extra " + gotS.filter((x) => !uniq.includes(x)).slice(0, 3).join(" ; "));
      const plan = ["site", "words", "speed"].map((id) => FIX.find((f) => f.id === id)).map((f) => ["6", "plan row " + f.id, f.fix, "client-copy/fixes.json", "id=" + f.id, f.fix, "(not dated)", "STANDARD COPY"].join("|"));
      for (const p of plan) if (!rows.some((r) => r.join("|") === p)) bad.push("plan row missing " + p.slice(0, 60));
      HW.nextSteps.forEach((st, i) => { const w = ["7", "step " + (i + 1) + " title", st[1], "client-copy/how-we-work.json", "nextSteps[" + i + "]", st[1], "(not dated)", "STANDARD COPY"].join("|"); if (!rows.some((r) => r.join("|") === w)) bad.push("step row missing " + i); });
      if (!/What you already have going for you/.test(s[1] || "") || !/<h2>Searches for drain repair show other firms<\/h2>/.test(s[1] || "") || !/<h3>What else holds you back<\/h3>/.test(s[1] || "")) bad.push("summary words: the first finding is the headline, the others stand under What else holds you back");
      check("case 1: three sections (one with a table), two have, two back, three numbers, three plan rows: exit 0, 7 sections, sections: 7, the two files, the gates pass again, the sheet has the month row, one row per pointer on the page that prints it, the plan rows and the step titles", bad.length === 0, bad.join(" | "));
    }

    // ---- 2: no site (two sections, have empty), and four sections
    {
      const bad = [];
      const a2 = { ...A1(), business: S("local.json", "name"), have: [], numbers: [A1().numbers[2]], back: ["Your phone page is slow"], sections: [sec("local"), sec("rivals")], plan: [A1().plan[0]] };
      const r2 = mk("acme", ["local", "rivals"], a2, { site: false });
      const c2 = copy(r2), s2 = secs(c2.html);
      if (c2.code !== 0 || c2.lines[c2.lines.length - 1] !== "sections: 6" || s2.length !== 6) bad.push("two sections: exit " + c2.code + " " + c2.err.slice(0, 200) + " " + s2.length);
      if (c2.files.join() !== "acme-audit-2031-03-01-draft.html,numbers-2031-03-01.tsv") bad.push("files " + c2.files.join());
      if (/already have/.test(c2.html) || !/<h2>Your phone page is slow<\/h2>/.test(s2[1] || "") || /What else holds you back/.test(s2[1] || "")) bad.push("summary of an empty have and one finding");
      // a first finding too long for a headline stands in the list under a fixed one
      const long = copy(mk("long", ["site", "local", "rivals"], { ...A1(), back: ["Your phone page is slow and holds little to read, so the buyers who come to it from a search leave it again before they have seen one word about the work you do", "Your phone page is thin"] })), sl = secs(long.html)[1] || "";
      if (long.code !== 0 || !/<h2>What holds you back today<\/h2>/.test(sl) || (sl.match(/<ol class="back"[\s\S]*?<\/ol>/)?.[0].match(/<li>/g) || []).length !== 2) bad.push("a first finding of over 130 characters: exit " + long.code + " " + long.err.slice(0, 160));
      const a4 = { ...A1(), sections: [sec("site"), sec("search"), sec("local"), sec("rivals")] };
      const r4 = mk("four", ["site", "search", "local", "rivals"], a4);
      const c4 = copy(r4);
      if (c4.code !== 0 || c4.lines[c4.lines.length - 1] !== "sections: 8" || secs(c4.html).length !== 8) bad.push("four sections: exit " + c4.code + " " + c4.err.slice(0, 200));
      const last = secs(c4.html);
      if (last.length === 8 && (!/id="p7"/.test(last[6]) || !/<table class="plan">/.test(last[6]) || !/<ol class="steps"/.test(last[7]))) bad.push("plan and last page are not p7 and p8");
      check("case 2: a business with no site (two sections, have empty): 6 sections, the one finding is the headline of the summary, which has no already-have block and no list; a finding too long for a headline stands in the list; four sections: 8", bad.length === 0, bad.join(" | "));
    }

    // ---- 3: STOPs with nothing written
    {
      const bad = [];
      let r = mk("s1", ["site", "local", "rivals"], A1());
      fs.rmSync(path.join(r.pewp, "writer.json"));
      { const h = copy(r); if (h.code !== 3 || !/^BLOCKED: held: .*no writer\.json/.test(h.lines[h.lines.length - 1]) || h.files.length) bad.push("no writer.json: exit " + h.code + " " + JSON.stringify(h.lines[h.lines.length - 1]) + " wrote " + h.files.join()); }
      r = mk("s2", ["site", "local", "rivals"], A1()); fs.rmSync(path.join(r.pewp, "writer.sheet.json"));
      bad.push(...stopped(copy(r), /^STOP: writer\.sheet\.json is missing$/, "sheet missing"));
      r = mk("s3", ["site", "local", "rivals"], A1());
      const sp = path.join(r.pewp, "writer.sheet.json"), sh = readJson(sp); sh.rows = sh.rows.filter((x) => x.at !== "$.numbers[0].value"); writeFile(sp, sh);
      bad.push(...stopped(copy(r), /^STOP: the sheet has no row for .*site\.json#pages.* at \$\.numbers\[0\]\.value$/, "pointer without row"));
      r = mk("s4", ["site", "local", "rivals"], { ...A1(), sections: [A1().sections[0]] });
      bad.push(...stopped(copy(r), /^STOP: the analysis has the wrong shape \(\$\.sections: .*2 to 7 items/, "shape"));
      r = mk("s5", ["site", "local", "rivals"], A1()); fs.rmSync(path.join(r.pewp, "profile.json"));
      bad.push(...stopped(copy(r), /^STOP: profile\.json is missing$/, "profile missing"));
      const u = node(copyScript, ["https://x.example.test/", "--pewp", tmp]);
      if (u.code !== 2) bad.push("no --out is exit " + u.code);
      check("case 3: no writer.json is held (exit 3, the BLOCKED held line, nothing written, though the judge's files are there); the sheet missing, a pointer with no sheet row, a shape refusal (one section), no profile: each one STOP line, exit 1, nothing written; a missing --out is exit 2", bad.length === 0, bad.join(" | "));
    }

    // ---- 4: the analysis's words trip a gate
    {
      const bad = [], D = String.fromCharCode(8211);
      const trip = (name, text, re, internal = null) => { const a = A1(); a.back[1] = text; const r = mk(name, ["site", "local", "rivals"], a, { internal }); bad.push(...stopped(copy(r), re, name)); };
      trip("g1", "Your leads are pending", /^STOP: gate internal words: page 2 prints "pending"$/);
      trip("g2", "Your page is slow " + D + " and thin", /^STOP: gate dashes: /);
      trip("g3", "Write to boss@example.com", /^STOP: gate contact line: page 2 prints "boss@example\.com"$/);
      trip("g4", "See the full list in report.json", /^STOP: gate internal words: page 2 prints "report\.json"$/);
      trip("g5", "The listing capture needed a person to sign in", /^STOP: gate internal: page 2 holds a line of the internal sheet$/, ["The listing capture needed a person to sign in"]);
      check("case 4: the analysis's words trip a gate, one row each (the word pending, a dash, an e-mail address, a file name, a line of the internal sheet): the gate's own STOP line, nothing written", bad.length === 0, bad.join(" | "));
    }

    // ---- 5: escaping
    {
      const bad = [], a = A1();
      a.business = S("site.json", "evil"); a.have[0].text = "Seen as " + S("site.json", "amp"); a.sections[0].table.rows[0][0] = S("site.json", "evil"); a.sections[0].table.rows[0][1] = S("site.json", "amp");
      const r = mk("e1", ["site", "local", "rivals"], a), c = copy(r);
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      if (!c.html.includes("&lt;img src=x onerror=alert(1)&gt;")) bad.push("the img value is not printed escaped");
      if ((c.html.match(/<img\b/gi) || []).length !== 1) bad.push("img tags: " + (c.html.match(/<img\b/gi) || []).length);
      if (/<b>bold<\/b>/.test(c.html) || !c.html.includes('Tom &amp; "Jerry" &lt;b&gt;bold&lt;/b&gt;')) bad.push("the ampersand value is not escaped");
      check("case 5: a value that is an img tag with a handler, and one with & and double quotes and a b tag: printed escaped everywhere (cover, running head, title, lists, table), the gates pass, no second img in the html", bad.length === 0, bad.join(" | "));
    }

    // ---- 6: numbers
    {
      const bad = [], c = c1;
      if (!c.html.includes(">1,234,567<")) bad.push("no thousands mark");
      if (!rowsOf(c.tsv).some((r) => r[1] === "$.numbers[1].value" && r[2] === "1,234,567" && r[5] === "1234567")) bad.push("sheet row of the large number");
      if (!c.html.includes("Route 66 Diner")) bad.push("a text with digits in it is not printed");
      if (c.code !== 0) bad.push("exit " + c.code);
      check("case 6: a large number prints with its thousands mark (the sheet holds both forms) and passes the numbers gate; a text value with digits in it (a name) passes too", bad.length === 0, bad.join(" | "));
    }

    // ---- 7: the plan
    {
      const bad = [], s = secs(c1.html)[5] || "", t = (s.match(/<table class="plan">[\s\S]*?<\/table>/) || [""])[0];
      const rows = [...t.matchAll(/<tr\b[^>]*>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g)].map((m) => m.slice(1, 5).map((x) => x.replace(/<b class="n">[\s\S]*?<\/b>/, "").replace(/<[^>]+>/g, "").trim())), figures = [...t.matchAll(/<b class="n">([\s\S]*?)<\/b>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
      const ids = ["site", "words", "speed"], whys = ["Your map listing shows 41 reviews", "Search engines read 12 of your pages", "Buyers wait on each of your 12 pages"];
      if (rows.length !== 3) bad.push("plan rows " + rows.length);
      rows.forEach((r, i) => { const f = FIX.find((x) => x.id === ids[i]); if (r[0] !== String(i + 1) || r[1] !== f.fix || r[2] !== whys[i] || r[3] !== f.who) bad.push("row " + (i + 1) + " " + JSON.stringify(r)); });
      if (!/Action plan/.test(s) || !/<h2>3 fixes, in this order<\/h2>/.test(s) || !/What to do/.test(t) || !/>Why</.test(t) || !/>Who</.test(t)) bad.push("plan words");
      if (figures.join() !== "41 reviews,12,12 pages") bad.push("the figure over each reason: " + figures.join());
      check("case 7: the plan: the fix and the who come from fixes.json (never from the analysis), the why from the analysis with its figure over it, the headline counts the fixes, the row numbers run 1 to 3", bad.length === 0, bad.join(" | "));
    }

    // ---- 8: the last page
    {
      const bad = [], s = secs(c1.html), last = s[6] || "";
      if ((c1.html.match(/<ol class="steps/g) || []).length !== 1 || !last.includes('<ol class="steps">')) bad.push("the pipeline list is not on the last page only");
      const draft = (last.match(/<ul class="draft">[\s\S]*?<\/ul>/) || [""])[0], lis = [...draft.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
      if (lis.length !== 3 || lis.join("|") !== HW.draftContainsPlain.join("|") || HW.draftContainsPlain[0] !== "A page for each thing you sell, built from a plan you approve before anything goes live.") bad.push("the three plain lines " + JSON.stringify(lis));
      if (!last.includes("Your leads are yours.") || !last.includes("The numbers we report against, as they are today") || !last.includes(HW.goAhead) || !last.includes(HW.promise.replace("{outcome}", "customers"))) bad.push("last page words");
      const firstLi = (last.match(/<ol class="steps">\s*<li>[\s\S]*?<\/li>\s*<li>/) || [""])[0];
      if (!firstLi.includes('<ul class="draft">')) bad.push("the three lines are not under the first step");
      // the WORKS rule against the old data layer's rule, on the real backing.json and the real product book, and on invented books
      const M = await import(pathToFileURL(copyScript).href + "?" + Math.random());
      const backing = readJson(path.join(WORDS, "backing.json")), realBook = fs.readFileSync(BOOK, "utf8");
      const dataSrc = fs.readFileSync(path.join(dir, "client-copy-data.mjs"), "utf8");
      const at0 = dataSrc.indexOf('state: get("book", ' + BT + 'match:'), q0 = at0 < 0 ? -1 : dataSrc.indexOf(BT, at0), q1 = q0 < 0 ? -1 : dataSrc.indexOf(BT, q0 + 1);
      const tplText = q1 > q0 && q0 > 0 ? dataSrc.slice(q0 + 1, q1) : null;
      const escRe = (x) => x.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
      const oldRule = (bk, text) => { const out = {}; for (const [k, ids] of Object.entries(bk)) out[k] = ids.every((id) => { const field = new Function("id", "escRe", "return " + BT + tplText + BT + ";")(id, escRe); const m = text.match(new RegExp(field.slice(6), "m")); return (m ? (m[1] !== undefined ? m[1] : m[0]) : undefined) === "WORKS"; }); return out; };
      const allIds = Object.values(backing).flat(), books = { real: realBook };
      books.allWorks = allIds.map((id) => "| " + id + " a row | WORKS |").join("\n");
      books.oneNot = allIds.map((id, i) => "| " + id + " a row | " + (i === 1 ? "PARTIAL" : "WORKS") + " |").join("\n");
      books.oneMissing = allIds.slice(1).map((id) => "| " + id + " a row | WORKS |").join("\n");
      books.prefix = allIds.map((id) => "| " + id + "0 a row | WORKS |").join("\n");
      if (!tplText) bad.push("the old data layer's rule was not found in client-copy-data.mjs");
      else for (const [nm, text] of Object.entries(books)) { const mine = M.draftRowsWork(backing, text), old = oldRule(backing, text); if (JSON.stringify(mine) !== JSON.stringify(old)) bad.push("rule differs on " + nm + ": " + JSON.stringify(mine) + " vs " + JSON.stringify(old)); }
      const verdict = M.draftRowsWork(backing, books.oneNot), failing = Object.keys(verdict).filter((k) => !verdict[k]);
      if (!failing.length) bad.push("the control book with one row not WORKS gives no failing key");
      // the STOP, through the command
      const bookFile = path.join(tmp, "book-one-not.md"); fs.writeFileSync(bookFile, books.oneNot);
      const lineKeys = ["pages", "firstVisit", "forms", "crm", "alert"];
      const cb = copy(mk("b1", ["site", "local", "rivals"], A1()), { book: bookFile });
      // a line the product book does not fully back is LEFT OUT (the report says less, never more), the other lines stay, and the run says so (head, 2026-11-22: the real book reads PARTLY for two rows today)
      const failKey = lineKeys.find((k) => !verdict[k]) || "?", failLine = [["pages"], ["firstVisit"], ["forms", "crm", "alert"]].findIndex((ks) => ks.includes(failKey));
      if (cb.code !== 0) bad.push("a row not WORKS: exit " + cb.code + " " + cb.err.slice(0, 160));
      else {
        const lastB = secs(cb.html).pop() || "";
        HW.draftContainsPlain.forEach((t, j) => { const there = lastB.includes(t); if (j === failLine ? there : !there) bad.push("a row not WORKS: line " + (j + 1) + (there ? " is printed" : " is missing")); });
        if (!cb.stdout.includes("left out of the last page: line " + (failLine + 1) + " of what is in the draft (the product book rows of " + failKey + " do not all read WORKS)")) bad.push("a row not WORKS: the run does not say what it left out: " + cb.stdout.slice(0, 200));
      }
      const okFile = path.join(tmp, "book-all.md"); fs.writeFileSync(okFile, books.allWorks);
      const cg = copy(mk("b2", ["site", "local", "rivals"], A1()), { book: okFile });
      if (cg.code !== 0) bad.push("a book with every row WORKS: exit " + cg.code + " " + cg.err.slice(0, 200));
      check("case 8: the last page: the pipeline list is there and nowhere else, the three plain lines under the first step; the WORKS rule gives the old data layer's verdict on the real backing.json with the real book and four invented books; a book with a row not WORKS leaves that line out, keeps the others and says so", bad.length === 0, bad.join(" | "));
    }

    // ---- 9: the manifest
    {
      const L = await import(pathToFileURL(path.join(here, "lib-pipeline.mjs")).href), ml = L.loadManifest(path.join(SKILL, "pipeline.json")), st = ml.manifest?.steps || [];
      const c = st.find((x) => x.id === "client-copy") || {}, p = st.find((x) => x.id === "client-copy-pdf") || {}, bad = [], J = JSON.stringify;
      if (!ml.ok) bad.push("manifest invalid: " + ml.problems.map(L.describe).join("; "));
      if (c.script !== "scripts/analysis-copy.mjs" || J(c.args) !== J(["{key}", "--pewp", "{pewp}", "--out", "{pewp}/client-copy"])) bad.push("script/args " + J([c.script, c.args]));
      // HEAD 2026-12-23 4:02 AM: a refused judge must not stop the report; the copy prints only from the writer's answer, so the judge is waited for ("after"), never needed
      if (J(c.dependsOn) !== J(["audit-writer", "verify"]) || J(c.after) !== J(["analysis-judge"])) bad.push("dependsOn " + J(c.dependsOn) + " after " + J(c.after));
      if (J(c.inputs) !== J(["{pewp}/writer.json", "{pewp}/writer.sheet.json", "{pewp}/writer.answer.json", "{pewp}/profile.json"])) bad.push("inputs " + J(c.inputs));
      if (J(c.outputs) !== J(["{pewp}/client-copy/*.html", "{pewp}/client-copy/numbers-*.tsv", "{pewp}/domain-facts/lead.json"]) || J(c.evidence) !== J(["{pewp}/client-copy/*.html", "{pewp}/client-copy/numbers-*.tsv"]) || c.needsBrowser !== "none" || c.heavy !== false || c.needsAi !== false || c.kind !== "derived") bad.push("fields");
      if (p.script !== "scripts/client-copy-pdf.mjs" || J(p.args) !== J(["{pewp}/client-copy"]) || J(p.inputs) !== J(["{pewp}/client-copy/*.html"]) || J(p.outputs) !== J(["{pewp}/client-copy/*.pdf"]) || J(p.dependsOn) !== J(["client-copy"]) || p.needsBrowser !== "headless" || p.heavy !== true || p.timeoutMinutes !== 20) bad.push("client-copy-pdf is not as it was " + J(p).slice(0, 200));
      check("case 9: the manifest: client-copy runs analysis-copy.mjs after audit-writer and verify (dependsOn exactly [audit-writer, verify]) and once the judge has ended in any state (after exactly [analysis-judge]), on the three writer files and the profile, outputs unchanged; client-copy-pdf is as it was; the manifest is valid", bad.length === 0, bad.join(" | "));
    }

    // ---- 10: the module and this test hold no dash
    {
      const dashes = [String.fromCharCode(8212), String.fromCharCode(8211)];
      const bad = ["analysis-copy.mjs", "test-analysis-copy.mjs"].filter((f) => { let x = ""; try { x = fs.readFileSync(path.join(dir, f), "utf8"); } catch { return true; } return dashes.some((d) => x.includes(d)); });
      check("case 10: the module and this test hold no em dash and no en dash", bad.length === 0, bad.join());
    }

    // ---- 11 to 15 share these builders: the bakery case (site with a table of 3 rows, search with 2 points and 3 pointers in all and no table, local with a table of 3 rows)
    const table3 = (topic) => ({ columns: ["Name", "Figure"], rows: [0, 1, 2].map(() => [S(topic + ".json", PTR[topic][0]), S(topic + ".json", PTR[topic][1])]) });
    const searchRich = () => sec("search", { points: ["Here are " + S("search.json", "share") + " and " + S("search.json", "tier"), "And " + S("search.json", "clicks") + " too"] });
    const bakery = () => ({ ...A1(), sections: [sec("site", { table: table3("site") }), searchRich(), sec("local", { table: table3("local") })] });
    // the rule that puts space before a shared page's next title (roomy sets the text of a page with little on it one size larger; the heading and the label are never touched, and nothing is zoomed)
    const SPACE_RULE = ".shead.next{border-top-width:.75pt;margin:20pt 0 5pt}";
    // the direct children of a page's inner div, as { tag, cls, html } (a small tag walk: the report's html is regular)
    const kids = (page) => {
      const m = /<div class="in(?: (?:one|dense|roomy))*">/.exec(page); if (!m) return [];
      const re = /<(\/?)([a-z0-9]+)([^>]*)>/gi, out = [], VOID = new Set(["br", "img", "hr", "input", "meta", "link"]); re.lastIndex = m.index + m[0].length;
      let depth = 0, cur = null, x;
      while ((x = re.exec(page))) {
        const close = x[1] === "/", tag = x[2].toLowerCase();
        if (close) { if (depth === 0) break; depth--; if (depth === 0) { cur.html = page.slice(cur.start, re.lastIndex); out.push(cur); } continue; }
        if (depth === 0) cur = { tag, cls: (/class="([^"]*)"/.exec(x[3]) || [])[1] || "", start: x.index };
        if (VOID.has(tag)) { if (depth === 0) { cur.html = x[0]; out.push(cur); } continue; }
        depth++;
      }
      return out;
    };
    const labelsOf = (s) => [...s.matchAll(/<div class="label">([^<]*)<\/div>/g)].map((m) => m[1]).join(" / ");   // every section has its own label
    const labelOf = (s) => ((s.match(/<div class="label">([^<]*)<\/div>/) || [])[1] || "");
    const MAIL = "hello@omnikom.ai", OURS = /first response|words sent|sends its words/i;

    // ---- 11: the title says only what was read
    {
      const bad = [], r = mk("bk", ["site", "search", "local"], bakery()), c = copy(r), s = secs(c.html);
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      if (!c.html.includes("<h1>SEO and local audit</h1>")) bad.push("the cover title is not SEO and local audit");
      if (!c.html.includes(": SEO and local audit, March 2031 (draft)</title>")) bad.push("the html title");
      const heads = c.html.match(/<div class="rh">[\s\S]*?<\/div>/g) || [];
      if (heads.length !== 6 || heads.some((h) => !h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().endsWith("SEO and local audit, March 2031"))) bad.push("running heads: " + heads.length);
      if (/AI search/i.test(c.html)) bad.push("AI search is in the html");
      if (c.code === 0) { try { G.gates({ html: c.html, tsv: c.tsv, pages: 7, logoUrl: LOGO, internal: [], title: "SEO and local audit", topics: ["site", "search", "local"] }); } catch (e) { bad.push("gates again: " + e.message); } }
      if (s.length !== 7 || labelOf(s[3]) !== "Found in search") bad.push("the search section has no page of its own: " + s.length + " " + labelOf(s[3] || ""));
      check("case 11: the bakery case (site with a table of 3 rows, search with 3 pointers in all and no table, local with a table of 3 rows, no assistants): the title is SEO and local audit on the cover, in the html title and in every running head, AI search is nowhere in the html, the gates pass", bad.length === 0, bad.join(" | "));
    }

    // ---- 12: a section about the assistants puts AI search in the title
    {
      const bad = [], r = mk("as", ["site", "assistants", "local"], { ...A1(), sections: [sec("site"), sec("assistants"), sec("local")] }), c = copy(r), s = secs(c.html);
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      if (!c.html.includes("<h1>SEO, AI search and local audit</h1>") || !c.html.includes(": SEO, AI search and local audit, March 2031 (draft)</title>")) bad.push("the title");
      if (!s.some((x) => labelOf(x) === "Named in AI answers")) bad.push("no page labelled Named in AI answers");
      const r2 = mk("as2", ["assistants", "local"], { ...A1(), business: S("local.json", "name"), have: [], numbers: [A1().numbers[2]], back: ["Your phone page is slow"], sections: [sec("assistants"), sec("local")], plan: [A1().plan[0]] }, { site: false }), c2 = copy(r2);
      if (c2.code !== 0 || !c2.html.includes("<h1>AI search and local audit</h1>")) bad.push("assistants and local: " + c2.code + " " + c2.err.slice(0, 200));
      check("case 12: a case with an assistants section: AI search is in the title (all three words, and AI search and local with no SEO section) and a page labelled Named in AI answers exists", bad.length === 0, bad.join(" | "));
    }

    // ---- 13: our own words leave the report
    {
      const bad = [], texts = [...FIX.flatMap((f) => [f.fix, f.who]), ...HW.nextSteps.flat(), ...HW.draftContainsPlain, HW.goAhead, HW.promise];
      for (const t of texts) if (OURS.test(t)) bad.push("a real text holds our words: " + t.slice(0, 70));
      if (OURS.test(c1.html)) bad.push("the real report holds our words");
      const trip = (name, edit, re) => { const a = A1(); edit(a); bad.push(...stopped(copy(mk(name, ["site", "local", "rivals"], a)), re, name)); };
      trip("w1", (a) => { a.numbers[1].label = "words sent to search engines"; }, /^STOP: gate our words: page 1 prints "words sent"$/);
      trip("w2", (a) => { a.sections[0].points[0] = "The first   response is slow"; }, /^STOP: gate our words: page 3 prints "first response"$/);
      trip("w3", (a) => { a.back[1] = "Your page Sends Its Words late"; }, /^STOP: gate our words: page 2 prints "Sends Its Words"$/);
      check("case 13: our words: the real fixes.json and how-we-work.json hold none of first response, words sent, sends its words in the texts this builder prints, and the real report none; an analysis with words sent in a label, first response (spaced) in a point or Sends Its Words in a line of the back list is the STOP of gate our words, nothing written", bad.length === 0, bad.join(" | "));
    }

    // ---- 14: sections are packed onto pages by their size (AB-8c: this case held AB-8b's thin pages and the one merged page; it now holds the pack rule)
    {
      const bad = [], P = (n, ...a) => bad.push("(" + n + ") " + a.join(" "));
      const withSizes = (name, spec) => { const list = spec.map(([t, L]) => sized(t, L)); return copy(mk(name, [...new Set([...list.map((s) => s.topic), "site", "local"])], { ...A1(), sections: list })); };
      // (a) 22, 8, 22 lines: the small search section shares the first page with the website, the map section has the next
      const ca = withSizes("ta", [["site", 22], ["search", 8], ["local", 22]]), sa = secs(ca.html);
      if (ca.code !== 0 || sa.length !== 6) P("a", "exit " + ca.code + " " + ca.err.slice(0, 200) + " " + sa.length);
      else {
        if (labelsOf(sa[2]) !== "Your website / Found in search" || labelsOf(sa[3]) !== "Seen on the map") P("a", "the labels", [2, 3].map((i) => labelsOf(sa[i])).join(" | "));
        if (!/<h2>What we read about site<\/h2>[\s\S]*<h2>What we read about search<\/h2>/.test(sa[2]) || /<h3[^>]*>What we read about/.test(sa[2]) || !/<h2>What we read about local<\/h2>/.test(sa[3])) P("a", "the titles are not h2 headings in order on the shared page, and the page of one section has its h2");
        if (!sa[2].includes("A plain sentence about search in your market today.")) P("a", "the lede of the second section");
        if (!rowsOf(ca.tsv).some((x) => x[0] === "3" && x[1] === "$.sections[1].points[0]") || !rowsOf(ca.tsv).some((x) => x[0] === "4" && x[1] === "$.sections[2].points[0]")) P("a", "the sheet rows follow the pages");
        if (ca.lines[ca.lines.length - 1] !== "sections: 6" || ca.lines.some((l) => /under half full/.test(l))) P("a", "console " + JSON.stringify(ca.lines));
      }
      // (b) 10, 10, 10, 22: three sections on the first page, the label of three
      const cb = withSizes("tb", [["site", 10], ["search", 10], ["local", 10], ["rivals", 22]]), sb = secs(cb.html);
      if (cb.code !== 0 || sb.length !== 6) P("b", "exit " + cb.code + " " + cb.err.slice(0, 200) + " " + sb.length);
      else if (labelsOf(sb[2]) !== "Your website / Found in search / Seen on the map" || labelsOf(sb[3]) !== "What rivals do") P("b", "the labels", [2, 3].map((i) => labelsOf(sb[i])).join(" | "));
      // (c) four sections of 22 lines: a page each, 8 pages
      const cc = withSizes("tc", [["site", 22], ["search", 22], ["local", 22], ["rivals", 22]]);
      if (cc.code !== 0 || cc.lines[cc.lines.length - 1] !== "sections: 8") P("c", "four sections: exit " + cc.code + " " + cc.err.slice(0, 200));
      // (d) 22, 12, 8: the last page is under half and the page before holds two sections, so the balancing step moves the 12 over: two pages of 22
      const cd = withSizes("td", [["site", 22], ["search", 12], ["local", 8]]), sd = secs(cd.html);
      if (cd.code !== 0 || sd.length !== 6) P("d", "exit " + cd.code + " " + cd.err.slice(0, 200) + " " + sd.length);
      else if (labelsOf(sd[2]) !== "Your website" || labelsOf(sd[3]) !== "Found in search / Seen on the map") P("d", "the labels after balancing", [2, 3].map((i) => labelsOf(sd[i])).join(" | "));
      check("case 14: the pack rule: (a) sizes 22, 8, 22: the small section shares the first page, each section under its own label, both titles are headings (h2) in order, the sheet rows follow the pages; (b) 10, 10, 10, 22: three on the first page, a label each; (c) four sections of 22: 8 pages; (d) 22, 12, 8: balanced once into two pages of 22", bad.length === 0, bad.join(" | "));
    }

    // ---- 15: the last page holds one address, ours
    {
      const bad = [], s = secs(c1.html), last = s[6] || "", count = (t, x) => t.split(x).length - 1;
      const noStyle = c1.html.replace(/<style>[\s\S]*?<\/style>/g, ""), pr = HW.promise.replace("{outcome}", "customers");
      if ("contact" in HW) bad.push("how-we-work.json still has a contact key: " + JSON.stringify(HW.contact));
      if (c1.html.includes("mailto:") || count(noStyle, "@") !== 1 || count(last, '<p class="write">' + MAIL + "</p>") !== 1) bad.push("the html holds mailto:, or another @ than our address once on the last page");
      if (/contact address/.test(c1.tsv)) bad.push("the sheet still has a contact address row");
      if (!last.includes('<div class="goahead">') || !last.includes(HW.goAhead) || count(c1.html, pr) !== 1 || !last.includes(pr)) bad.push("the last page lacks the go-ahead box or the promise once");
      if (c1.code !== 0) bad.push("exit " + c1.code);
      // an address in the words file is not read: put one back and the page still has none
      const wd = path.join(tmp, "words-addr"); fs.mkdirSync(wd, { recursive: true });
      for (const f of ["fixes.json", "backing.json"]) fs.copyFileSync(path.join(WORDS, f), path.join(wd, f));
      writeFile(path.join(wd, "how-we-work.json"), { ...HW, contact: "owner@example.test" });
      const ca = copy(mk("nb1", ["site", "local", "rivals"], A1()), { words: wd });
      if (ca.code !== 0 || ca.html.includes("mailto:") || ca.html.includes("example.test")) bad.push("an address in the words file reaches the page, exit " + ca.code);
      // the address in the analysis is on the cover: refused
      const a = A1(); a.numbers[0].label = "Write to " + MAIL;
      bad.push(...stopped(copy(mk("ct1", ["site", "local", "rivals"], a)), /^STOP: gate contact line: page 1 prints "hello@omnikom\.ai"$/, "the address on the cover"));
      check("case 15: the last page has the go-ahead box, the promise and our one address as text: no mailto:, no other @, no contact row on the sheet, no contact key in how-we-work.json, an address put in the words file under contact is not read; an address typed into the analysis is refused", bad.length === 0, bad.join(" | "));
    }

    // ---- 16: the second analysis page holds two sections
    {
      const bad = [], list = [sized("site", 20), sized("search", 18), sized("local", 12)];   // 18 and 12 lines: what one sheet holds with every part across the page
      const r = mk("p16", ["site", "search", "local"], { ...A1(), sections: list }), c = copy(r), s = secs(c.html);
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      if (s.length !== 6 || c.lines[c.lines.length - 1] !== "sections: 6") bad.push("pages " + s.length + " " + c.lines[c.lines.length - 1]);
      else {
        if (labelsOf(s[2]) !== "Your website" || labelsOf(s[3]) !== "Found in search / Seen on the map") bad.push("labels " + [2, 3].map((i) => labelsOf(s[i])).join(" | "));
        // the title of each section is the same element, class and size as the heading of a single page: a bare h2 (the style has no rule for h2 on one page only), the first right under the label, and the page of one section is the model
        const heads = (page) => [...page.matchAll(/<(h[1-6])([^>]*)>([^<]*)<\/\1>/g)].map((m) => m[1] + "|" + m[2].trim() + "|" + m[3]);
        const single = heads(s[2]).filter((h) => h.startsWith("h2|")), shared = heads(s[3]);
        if (single.length !== 1 || single[0] !== "h2||What we read about site") bad.push("the heading of a single page is not a bare h2: " + JSON.stringify(heads(s[2])));
        if (shared.join() !== "h2||What we read about search,h2||What we read about local") bad.push("the titles of the shared page are not bare h2 headings in order: " + JSON.stringify(shared));
        for (const t of ["search", "local"]) if (!new RegExp('<div class="label">[^<]*</div>\\s*</div>\\s*<h2>What we read about ' + t + "</h2>").test(s[3])) bad.push("the title of " + t + " is not right under its label");
        if (!c.html.includes(SPACE_RULE)) bad.push("the style has no space before the next section's title: " + SPACE_RULE);
        if (!/<table class="plan">/.test(s[4]) || !/<ol class="steps"/.test(s[5])) bad.push("the plan and the last page are not the pages after");
      }
      try { G.gates({ html: c.html, tsv: c.tsv, pages: 6, logoUrl: LOGO, internal: [], title: "SEO and local audit", topics: ["site", "search", "local"] }); } catch (e) { bad.push("gates again: " + e.message); }
      check("case 16: sections of 20, 18 and 12 lines: 6 pages (cover, summary, two analysis pages, plan, last page); on the second analysis page each section has its own label, both titles are bare h2 headings in order (the element and class of a single page's heading), each right under its label, with a rule and space before the next, the gates pass", bad.length === 0, bad.join(" | "));
    }

    // ---- 17: the floor is counted on pages at least half full
    {
      const bad = [], floor = (k) => new RegExp("^STOP: too little for a client's report: " + k + " analysis page\\(s\\) at least half full \\(it needs 2\\); the run stays an internal draft$");
      const withSizes = (name, sizes) => copy(mk(name, ["site", "search", "local", "demand", "rivals"], { ...A1(), sections: ["site", "search", "local"].slice(0, sizes.length).map((t, i) => sized(t, sizes[i])) }));
      bad.push(...stopped(withSizes("f1", [13, 12, 13]), floor(1), "13, 12, 13"));
      bad.push(...stopped(withSizes("f2", [8, 8]), floor(0), "8, 8"));
      bad.push(...stopped(withSizes("f3", [11, 10]), floor(1), "11, 10"));
      const ok = withSizes("f4", [20, 23, 15]);
      if (ok.code !== 0) bad.push("20, 23, 15: exit " + ok.code + " " + ok.err.slice(0, 160));
      check("case 17: sections of 13, 12 and 13 lines (one page of 27 and one of 13, no move): the STOP line of the floor with 1 page, nothing written; 8 and 8: 0 pages; 11 and 10: 1 page; 20, 23, 15 is built", bad.length === 0, bad.join(" | "));
    }

    // ---- 18: a page with little on it is set larger
    {
      const bad = [], roomy = (x) => !!x && x.startsWith('<section class="pg" id="p') && /<div class="in(?: (?:one|dense))* roomy">/.test(x), plainPg = (x) => !!x && x.startsWith('<section class="pg" id="p') && /<div class="in(?: (?:one|dense))*">/.test(x);
      const s = secs(c1.html);
      if (c1.code !== 0) bad.push("the first run: exit " + c1.code + " " + c1.err.slice(0, 160));
      if (!roomy(s[1]) || !roomy(s[5])) bad.push("a summary of 2 have and 2 back, and a plan of 3 rows, are not both roomy");
      if (!(s[0] || "").startsWith('<section class="cover" id="p1">') || !plainPg(s[6])) bad.push("the cover or the last page is roomy");
      if (!s.slice(2, 5).every(plainPg)) bad.push("an analysis page of 21 lines is roomy");
      // roomy sets only what is under the label and the heading: no rule that mentions roomy selects them, and nothing on the page is zoomed; modelled on the page's own children
      const style = (/<style>([\s\S]*?)<\/style>/.exec(c1.html) || [])[1] || "", rules = style.match(/[^{}]*roomy[^{}]*\{[^}]*\}/g) || [];
      if (!rules.length || rules.some((r) => /shead|label|h[12]\b/.test(r)) || /\.pg[^{}]*\{[^}]*zoom/.test(style)) bad.push("the rules that mention roomy: " + JSON.stringify(rules));
      const model = (page, tag) => { const ks = kids(page), zoomed = (k) => !k.cls.split(/\s+/).includes("shead") && k.tag !== "h2";
        const heads = ks.filter((k) => /class="label"/.test(k.html) || k.tag === "h2");
        if (!ks.some((k) => /class="label"/.test(k.html)) || !ks.some((k) => k.tag === "h2")) bad.push(tag + ": the label or the heading is not a direct child of the inner div: " + ks.map((k) => k.tag + "." + k.cls).join(" "));
        if (heads.some(zoomed)) bad.push(tag + ": the style scales a child that holds the label or the heading");
        if (!ks.some(zoomed)) bad.push(tag + ": the style scales nothing under the heading"); };
      model(s[1], "summary"); model(s[5], "plan");
      if ((c1.html.match(/class="in(?: (?:one|dense))* roomy"/g) || []).length !== 2 || /<section class="pg roomy"/.test(c1.html)) bad.push("roomy is not on the inner div of the two pages, or it is on a section");
      const ids = FIX.filter((f) => f.evidence.some((t) => ["site", "local", "rivals"].includes(t))).slice(0, 8).map((f) => f.id), whyOf = (id) => { const t = ["site", "local", "rivals"].find((x) => FIX.find((f) => f.id === id).evidence.includes(x)); return "Counted " + S(t + ".json", PTR[t][0]) + " here"; }; if (ids.length < 6) bad.push("fixes.json holds fewer than 6 fixes");
      const big = { ...A1(), have: [0, 1, 2, 3, 4].map((i) => ({ value: S("site.json", "pages"), text: "something that already works: the " + ["menu", "booking", "photos", "hours", "map"][i] })), back: ["One thing holds you back", "Another thing holds you back", "A third thing holds you back", "A fourth thing holds you back", "A fifth thing holds you back"], plan: ids.map((id) => ({ fix: id, why: whyOf(id) })) };
      const cg = copy(mk("rm1", ["site", "local", "rivals"], big)), sg = secs(cg.html);
      if (cg.code !== 0) bad.push("a full summary and plan: exit " + cg.code + " " + cg.err.slice(0, 200));
      else if (!plainPg(sg[1]) || !plainPg(sg[sg.length - 2])) bad.push("a summary of 5 and 5, or a plan of " + ids.length + " rows, is roomy");
      // the last analysis page under half with the floor met without it: printed, roomy, and the run says so
      const cl = copy(mk("rm2", ["site", "search", "local"], { ...A1(), sections: [sized("site", 22), sized("search", 25), sized("local", 14)] })), sl = secs(cl.html);
      if (cl.code !== 0) bad.push("22, 25, 14: exit " + cl.code + " " + cl.err.slice(0, 200));
      else {
        if (sl.length !== 7 || !plainPg(sl[2]) || !plainPg(sl[3]) || !roomy(sl[4])) bad.push("pages 3 to 5 of 22, 25 and 14 lines: " + sl.slice(2, 5).map((x) => x.slice(0, 32)).join(" / "));
        else model(sl[4], "analysis page");
        if (!cl.lines.includes("page 5 is under half full (14 of 40 lines)")) bad.push("the run does not say the page is under half full: " + JSON.stringify(cl.lines));
      }
      if (c1.lines.some((l) => /under half full/.test(l))) bad.push("a run with no page under half says so");
      check("case 18: roomy: a summary of 2 have and 2 back and a plan of 3 rows are roomy; of 5 and 5 and a full plan are not; the cover, the last page and analysis pages of 21 lines never; roomy is the class of the page's inner div (the section keeps its class pg: the page gate counts only that form) and no rule for it touches the label's block or the heading, and nothing is zoomed; a last analysis page of 14 lines with the floor met without it is printed roomy and the run says page 5 is under half full (14 of 40 lines)", bad.length === 0, bad.join(" | "));
    }
    // ---- 19 (AB-8d): a fix rests on its own evidence
    {
      const bad = [], want = (fix, ev, into) => new RegExp("^STOP: the analysis has the wrong shape \\(\\$\\.plan\\[0\\]: the fix \"" + fix + "\" may rest only on " + ev + ", and its reason points only into " + into + ": ");
      const why = "Your map listing shows " + S("local.json", "reviews") + " reviews";
      const wrong = mk("ev1", ["site", "local", "rivals"], { ...A1(), plan: [{ fix: "chambers", why }] });
      bad.push(...stopped(copy(wrong), want("chambers", "who links to you", "the map listing"), "a fix on evidence of another kind"));
      const nowhy = mk("ev2", ["site", "local", "rivals"], { ...A1(), plan: [{ fix: "words", why: "Search engines must read it" }] });
      bad.push(...stopped(copy(nowhy), /^STOP: the analysis has the wrong shape \(\$\.plan\[0\]\.why: a reason needs at least one figure or name from a gathered file\)$/, "a reason with no pointer"));
      const right = copy(mk("ev3", ["site", "local", "rivals"], { ...A1(), plan: [{ fix: "listings", why }] }));
      if (right.code !== 0) bad.push("the right fix: exit " + right.code + " " + right.err.slice(0, 200));
      else { const t = ((secs(right.html)[5] || "").match(/<table class="plan">[\s\S]*?<\/table>/) || [""])[0], f = FIX.find((x) => x.id === "listings"); if (!t.includes(f.fix) || !t.includes(f.who) || !t.includes("Your map listing shows 41 reviews")) bad.push("the plan row of listings: " + t.slice(0, 300)); }
      // a fixes.json row with no evidence stops the copy
      const wd = path.join(tmp, "words-ev"); fs.mkdirSync(wd, { recursive: true });
      for (const x of ["backing.json", "how-we-work.json"]) fs.copyFileSync(path.join(WORDS, x), path.join(wd, x));
      writeFile(path.join(wd, "fixes.json"), FIX.map((x, i) => (i === 0 ? { id: x.id, fix: x.fix, who: x.who } : x)));
      bad.push(...stopped(copy(mk("ev4", ["site", "local", "rivals"], A1()), { words: wd }), new RegExp("^STOP: client-copy/fixes\\.json: the fix " + FIX[0].id + " names no evidence$"), "a fix with no evidence"));
      check("case 19: a plan row that rests a fix on evidence of another kind stops the copy with the row named and nothing written; a reason with no pointer stops it; the right fix prints, its sentence and who those of fixes.json; a fixes.json row with no evidence stops it", bad.length === 0, bad.join(" | "));
      // ---- 20: five sections (the audit writer may write six; the copy must not cap at the judge's four)
      {
        const bad = [], topics = ["site", "search", "local", "rivals", "assistants"];
        const a5 = { ...A1(), sections: topics.map((t) => sized(t, 13)) };
        const c5 = copy(mk("five", topics, a5));
        if (c5.code !== 0 || /wrong shape/.test(c5.err + c5.lines.join("\n"))) bad.push("five sections: exit " + c5.code + " " + (c5.err + c5.lines.join(" | ")).slice(0, 240));
        check("case 20: a writer's analysis of five sections is copied with no STOP on its shape (the copy takes the writer's limit, not the judge's four)", bad.length === 0, bad.join(" | "));
      }
    }

    // ---- 21: the plan row that builds pages names the audiences and the towns of the run's own phrases
    {
      const bad = [], TOWNS = ["Alderton", "Bexley Falls", "Corvane", "Dunmere"];
      const planOf = (a) => ({ ...a, plan: [{ fix: "other-pages", why: "Rivals give each of your " + S("site.json", "pages") + " products a page of its own" }, { fix: "words", why: "Search engines read " + S("site.json", "pages") + " of your pages" }, { fix: "speed", why: "Buyers wait on each of your " + S("site.json", "pages") + " pages" }] });
      const r = mk("pr1", ["site", "local", "rivals"], planOf(A1()));
      const lines = [];
      for (const t of TOWNS) for (const aud of ["buy", "sell"]) lines.push({ engine: "google", kind: "query", template: "t", audience: aud, place: t, phrase: aud + " in " + t, vars: {} });
      lines.push({ engine: "google", kind: "query", template: "t", audience: "brand", place: "Elsewhere", phrase: "x", vars: {} }, { engine: "google", kind: "query", template: "t", audience: "recruit", place: "Elsewhere", phrase: "y", vars: {} }, { engine: "chatgpt", kind: "ai-question", template: "t", audience: "buy", place: "Notatown", phrase: "z", vars: {} });
      writeFile(path.join(r.pewp, "phrases.json"), { hash: "h", lines, missing: [], dropped: [], counts: {}, caps: {} });
      writeFile(path.join(r.pewp, "business.json"), { audiences: ["Home buyers", "sellers in Alderton", "agents looking for a brokerage"] });
      const c = copy(r), want = "Build a buyer page and a seller page for each of your towns: Alderton, Bexley Falls, Corvane and Dunmere.";
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 200));
      if (!c.html.includes("<td>" + want + "</td>")) bad.push("the plan row does not say: " + want);
      const row = rowsOf(c.tsv).find((x) => x[1] === "plan row other-pages");
      if (!row || row[2] !== want || row[7] !== "STANDARD COPY" || !/fixes\.json/.test(row[3]) || !/phrases\.json/.test(row[3]) || !/business\.json/.test(row[3])) bad.push("sheet row " + JSON.stringify(row));
      check("case 21: the other-pages plan row is filled from the run's own phrases.json (query lines, no brand or recruit lines) and business.json: a buyer page and a seller page for each of the towns, and the sheet row names the three files", bad.length === 0, bad.join(" | "));
    }

    // ---- 23: with actions.json the plan is that list, in its order (REPORT-FACTS)
    {
      const bad = [], a1 = A1(), r = mk("act1", ["site", "local", "rivals"], { ...a1, plan: [...a1.plan, { fix: "other-pages", why: "Rivals give each of your " + S("site.json", "pages") + " products a page of its own" }] });
      const act = (order, id, fix, required, over = {}) => ({ order, id, fix, required, do: null, why: null, who: "Omnikom and you", ...over });
      writeFile(path.join(r.pewp, "actions.json"), { actions: [act(1, "new-pages", null, true, { do: "Build a page each for drain repair and pipe lining", why: "They stand on none of the 6 pages we read" }),
        act(2, "details", null, true, { do: "Put your company details on the 5 pages that lack them", why: "5 of 6 pages are without them" }), act(3, "speed", "speed", true, { do: "Load less code when a page opens", why: "In our test on a phone the page is frozen for 3.7 seconds while it loads" }),
        act(4, "site", "site", false), act(5, "reviews", "reviews", false), act(6, "other-pages", "other-pages", false)] });
      const c = copy(r), cells = (c.html.match(/<table class="plan">[\s\S]*?<\/table>/) || [""])[0].split("<tr").slice(2).map((x) => (x.match(/<td>[\s\S]*?<\/td>/g) || []).map((y) => y.slice(4, -5)));
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      const what = cells.map((x) => x[1]), want = ["Build a page each for drain repair and pipe lining", "Put your company details on the 5 pages that lack them", "Load less code when a page opens", FIX.find((f) => f.id === "site").fix];
      if (JSON.stringify(what) !== JSON.stringify(want)) bad.push("rows " + JSON.stringify(what));
      const said3 = G.visible(cells[2]?.[2] || "").replace(/\s+/g, " ").trim(); if (said3 !== "3.7 seconds In our test on a phone the page is frozen for 3.7 seconds while it loads.") bad.push("why " + said3);   // the figure of its reason stands large over it
      const row = rowsOf(c.tsv).find((x) => x[1] === "plan row details");
      if (!row || row[3] !== "actions.json") bad.push("sheet " + JSON.stringify(row));
      const zero = rowsOf(c.tsv).find((x) => x[1] === "plan row new-pages, the figure of its reason"); if (zero?.[2] !== "0 of 6") bad.push("the large figure has no row on the sheet: " + JSON.stringify(zero));   // omnikom.io, 2026-12-23 10:04 AM: no report at all
      check("case 23: with actions.json the plan is the actions in their order, the required ones always, a fix the writer chose only when it is listed, and no build row that names no page", bad.length === 0, bad.join(" | "));
    }

    // ---- 22: no usable phrases keep the fixed text
    {
      const bad = [], old = FIX.find((f) => f.id === "other-pages").fix;
      const planOf = (a) => ({ ...a, plan: [{ fix: "other-pages", why: "Rivals give each of your " + S("site.json", "pages") + " products a page of its own" }, { fix: "words", why: "Search engines read " + S("site.json", "pages") + " of your pages" }, { fix: "speed", why: "Buyers wait on each of your " + S("site.json", "pages") + " pages" }] });
      const q = (aud, place) => ({ engine: "google", kind: "query", template: "t", audience: aud, place, phrase: "p", vars: {} });
      const cases = [["no phrases.json", null, { audiences: ["Home buyers"] }], ["no town", { lines: [q("buy", "")] }, { audiences: ["Home buyers"] }], ["only brand lines", { lines: [q("brand", "Alderton")] }, { audiences: ["Home buyers"] }], ["no label for the audience", { lines: [q("buy", "Alderton")] }, { audiences: ["a mentor"] }], ["no business.json", { lines: [q("buy", "Alderton")] }, null]];
      cases.forEach(([label, ph, bz], i) => {
        const r = mk("pr2" + i, ["site", "local", "rivals"], planOf(A1()));
        if (ph) writeFile(path.join(r.pewp, "phrases.json"), ph);
        if (bz) writeFile(path.join(r.pewp, "business.json"), bz);
        const c = copy(r), row = rowsOf(c.tsv).find((x) => x[1] === "plan row other-pages");
        if (c.code !== 0 || !c.html.includes("<td>" + old + "</td>") || !row || row[2] !== old || row[3] !== "client-copy/fixes.json") bad.push(label + ": exit " + c.code + " " + (c.err || "").slice(0, 120) + " " + JSON.stringify(row));
      });
      check("case 22: no phrases.json, no town, only brand lines, no label for the audience, or no business.json: the row keeps today's fixed text and the sheet names fixes.json only", bad.length === 0, bad.join(" | "));
    }
    // ---- 23 (PDF-DESIGN): a label that ends with "page" and the figure after it are no page reference
    {
      const bad = [], a = A1();
      a.numbers = [{ value: S("site.json", "words"), label: "words on your home page" }, { value: S("local.json", "reviews"), label: "reviews on your map listing" }];
      a.have = [{ value: S("site.json", "pages"), text: "is what stands on your page" }, { value: S("local.json", "reviews"), text: "reviews from happy buyers" }];
      const c = copy(mk("pg1", ["site", "local", "rivals"], a));
      if (c.code !== 0 || !secs(c.html)[0].includes("words on your home page.")) bad.push("exit " + c.code + " " + c.err.slice(0, 200));
      check("case 23: a label that ends with the word page, with a figure after it (cover, summary, last page), is printed: the label ends with a full stop, so the two never read as a page of the report", bad.length === 0, bad.join(" | "));
    }

    // ---- 24 (PDF-DESIGN): every page reference is taken from the printed order
    {
      const bad = [], label = { site: "Your website", assistants: "Named in AI answers", local: "Seen on the map", rivals: "What rivals do" };
      for (const [name, topics] of [["all", ["site", "assistants", "local", "rivals"]], ["no assistants", ["site", "local", "rivals"]]]) {
        const a = { ...A1(), sections: topics.map((t) => sec(t)), plan: [{ fix: "reviews", why: "Your map listing shows " + S("local.json", "reviews") + " reviews" }, { fix: "words", why: "Search engines read " + S("site.json", "pages") + " of your pages" }] };
        const c = copy(mk("ref" + topics.length, topics, a)), s = secs(c.html), pageOf = (t) => String(1 + s.findIndex((x) => labelOf(x).toLowerCase().includes(label[t].toLowerCase())));
        if (c.code !== 0) { bad.push(name + ": exit " + c.code + " " + c.err.slice(0, 160)); continue; }
        const see = [...(s[s.length - 2].match(/<table class="plan">[\s\S]*?<\/table>/) || [""])[0].matchAll(/<td>(\d+)<\/td>\s*<\/tr>/g)].map((m) => m[1]);
        if (see.join() !== [pageOf("local"), pageOf("site")].join()) bad.push(name + ": the plan points to " + see.join() + ", the sections stand on " + [pageOf("local"), pageOf("site")].join());
        const toc = [...(s[1].match(/<ul class="toc"[\s\S]*?<\/ul>/) || [""])[0].matchAll(/Page (\d+)<\/span>/g)].map((m) => m[1]), want = [...topics.map(pageOf), String(s.length - 1), String(s.length)];
        if (toc.join() !== want.join()) bad.push(name + ": the list of the summary says " + toc.join() + ", printed " + want.join());
      }
      check("case 24: the plan and the list on the summary (every section, then the plan and the last page) name the page a part is printed on, with the assistants' section and without it", bad.length === 0, bad.join(" | "));
    }

    // ---- 25 (PDF-DESIGN): the drawings count when the sections are set on their pages
    {
      const bad = [], M = await import(pathToFileURL(copyScript).href + "?" + Math.random());
      const list = ["demand", "assistants", "local", "rivals"].map((t) => ({ topic: t, title: "What we read about " + t, lede: "A plain sentence about it in your market today.", points: PT6.slice(0, 4) }));
      const chart = (kind) => ({ kind, title: "t", items: Array.from({ length: 6 }, () => ({})) }), ids = (p) => p.map((x) => x.sections.join("+")).join(" / ");
      const none = M.layOut(list, []), with3 = M.layOut(list, ["demand", "ai", "rivals"].map(chart));
      if (none.length !== 2) bad.push("with no drawing: " + ids(none));
      if (with3.length < 3 || with3.length > 4 || with3.flatMap((p) => p.sections).join() !== "0,1,2,3") bad.push("with three drawings: " + ids(with3));
      if (with3.some((p) => !(p.high <= 720))) bad.push("a page runs off the sheet: " + with3.map((p) => p.high).join());   // 720 points: a page set closer
      check("case 25: four short sections fill two pages; with three drawings of six bars they are set on more pages, at most four, in their order, and none runs off the sheet", bad.length === 0, bad.join(" | "));
    }

    // ---- 26 (PDF-DESIGN): the page a fix or a finding names prints the figure it rests on, also when the figure stands in a section of another kind
    {
      const bad = [], reviews = S("local.json", "reviews"), photos = S("local.json", "photos");
      const local = sec("local", { points: ["A plain point about local", "Your listing holds " + photos + " photos"] }), rivals = sec("rivals", { points: ["The other firm is " + S("rivals.json", "top"), "The map shows " + reviews + " reviews of your work"] });
      const c = copy(mk("ev26", ["site", "local", "rivals"], { ...A1(), back: ["Your listing shows " + reviews + " reviews", "Your listing holds " + photos + " photos"], sections: [sec("site"), local, rivals], plan: [{ fix: "reviews", why: "Your map listing shows " + reviews + " reviews" }, { fix: "listings", why: "Your listing holds " + photos + " photos" }, { fix: "words", why: "Search engines read " + S("site.json", "pages") + " of your pages" }] })), s = secs(c.html);
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 200));
      else {
        const see = [...(s[5].match(/<table class="plan">[\s\S]*?<\/table>/) || [""])[0].matchAll(/<td>(\d+)<\/td>\s*<\/tr>/g)].map((m) => m[1]), found = [...s[1].split('<ul class="have"')[0].matchAll(/<span class="see">Page (\d+)<\/span>/g)].map((m) => m[1]), prints = (p, v) => new RegExp("(?<![\\d,.])" + v + "(?!\\d|[.,]\\d)").test(G.visible(s[Number(p) - 1] || ""));
        if (see.join() !== "5,4,3") bad.push("the plan names " + see.join() + ", the figures stand on 5,4,3");
        if (found.join() !== "5,4") bad.push("the findings name " + found.join() + ", the figures stand on 5,4");
        for (const [p, v] of [[see[0], "41"], [see[1], "3"], [see[2], "12"], [found[0], "41"], [found[1], "3"]]) if (!prints(p, v)) bad.push("page " + p + " does not print " + v);
      }
      check("case 26: every row of the plan and every finding names the page that prints its own figure (the reviews stand in the rivals' section, not in the map's)", bad.length === 0, bad.join(" | "));
    }

    // ---- 27 (PDF-DESIGN): a bar says more is better: none for a time or a rating
    {
      const bad = [], table = (head, values) => ({ columns: ["Business", head], rows: values.map((v, i) => [S("rivals.json", ["top", "second", "third"][i]), v]) }), W3 = [S("site.json", "pages"), S("local.json", "n"), S("local.json", "photos")];
      const bars = (name, head) => { const list = A1().sections; list[2] = { ...list[2], points: list[2].points.slice(0, 2), table: table(head, W3) }; const c = copy(mk(name, ["site", "local", "rivals"], { ...A1(), sections: list })); if (c.code !== 0) bad.push(head + ": exit " + c.code + " " + c.err.slice(0, 200)); return c.html.match(/<div class="bar">\s*<i style="--w:([\d.]+)">/g) || []; };
      const words = bars("bar1", "Pages of the site").map((x) => Math.round(Number(/--w:([\d.]+)/.exec(x)[1]) * 100));   // the share of the room beside the figure (the style), so the longest bar is never cut by its own figure
      if (words.join() !== "100,75,25") bad.push("a count: the bars are " + words.join() + ", the counts 12, 9 and 3");
      for (const [name, head] of [["bar2", "Seconds to show on a phone"], ["bar3", "Rating on Google"]]) { const b = bars(name, head); if (b.length) bad.push(head + ": " + b.length + " bars"); }
      check("case 27: a table of counts is drawn as bars in proportion, the longest first; a time and a rating stay figures", bad.length === 0, bad.join(" | "));
    }

    // ---- 28 (PDF-DESIGN): a figure that stands large beside its words is not said again in them
    {
      const bad = [], P = S("site.json", "pages"), a = { ...A1(), have: [{ value: P, text: P + " pages are listed for search engines" }, { value: S("local.json", "photos"), text: "Photos on your listing: " + S("local.json", "photos") }] };
      const c = copy(mk("once", ["site", "local", "rivals"], a)), li = [...((secs(c.html)[1] || "").match(/<ul class="have"[\s\S]*?<\/ul>/) || [""])[0].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => G.visible(m[1]).replace(/\s+/g, " ").trim());
      if (c.code !== 0 || li.join("|") !== "12 pages are listed for search engines.|3 Photos on your listing.") bad.push("exit " + c.code + " " + JSON.stringify(li));
      check("case 28: what works for you: the figure stands once, also when its sentence begins or ends with it", bad.length === 0, bad.join(" | "));
    }

    // ---- 29 (PROGRAM TABLES): who comes up and what people type are the program's own tables, in place of the writer's part about the same thing; a part the writer left out is added; page 1 opens with the program's facts
    {
      const bad = [], r = mk("own1", ["site", "search", "local"], { ...A1(), sections: [sec("site"), sec("search"), sec("local")] });
      writeFile(path.join(r.pewp, "approved", "business.json"), { name: "Birchwood Plumbing", kind: "plumbing company", market: { country: "US" }, locations: [{ name: "Quillford, NC" }] });
      writeFile(path.join(r.pewp, "research", "web-rivals.json"), { showing: { date: "2031-03-01", searches: 14, townSearches: 12, ownSite: 0, ownSiteTown: 0, listing: 9, googleListing: 9, directoriesOnly: 2, firms: [{ name: "Valley Pipes", domain: "valleypipes.example", searches: 5 }], named: [] } });
      const typed = (phrase, impressions, pagesWithPhrase) => ({ query: phrase + " near me", phrase, impressions, pagesWithPhrase, pagesRead: 7, days: 90, area: "the United States", unit: "Bing impressions 2030-12-01..2031-02-28 (an estimate)" });
      writeFile(path.join(r.pewp, "research", "bing.json"), { national: [typed("drain repair", 900, 3), typed("pipe lining", 4000, 0), typed("leak repair", 640, 2)], notOnPages: [{ words: "pipe lining", inSearches: 1, ofSearches: 9, examples: ["pipe lining quillford"], impressions: 4000, engine: "Bing", area: "the United States", from: "2030-12-01", to: "2031-02-28", days: 90, pagesRead: 7, pagesWithWords: 0 }], missingWords: [] });
      const c = copy(r), s = secs(c.html), say = (x) => G.visible(x || "").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim(), part = (t) => { const x = s.find((y) => y.includes("<h2>" + t + "</h2>")) || ""; return x.slice(x.indexOf("<h2>" + t)); };
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      const who = part("Who comes up when people search"), typ = part("What people type, and what your pages say"), rows = (x) => [...((x.match(/<table class="grid ladder">[\s\S]*?<\/table>/) || [""])[0]).matchAll(/<tr( class="you")?>([\s\S]*?)<\/tr>/g)].slice(1).map((m) => (m[1] ? "*" : "") + (m[2].match(/<td[\s\S]*?<\/td>/g) || []).map(say).join("|")).join("; ");
      if (rows(who) !== "*Your Google listing|9|a page of Google; Valley Pipes|5|its own website; *Your own website|0|in none of them") bad.push("who " + rows(who));
      if (rows(typ) !== '"pipe lining"|4,000|0 of 7; "drain repair"|900|3 of 7; "leak repair"|640|2 of 7') bad.push("typed " + rows(typ));
      if (c.html.includes("A plain sentence about search")) bad.push("the writer's part stands beside the program's");
      if (!who.includes("From a web search, not from Google")) bad.push("the table of who comes up names no source");
      if (!typ.includes("Bing's estimate for the whole US, December 1, 2030 to February 28, 2031") && !say(typ).includes("Bing's estimate for the whole US, December 1, 2030 to February 28, 2031")) bad.push("the counts name no days: " + say(typ).slice(-160));
      if (!/pipe lining/.test(say(s[0])) || !/4,000/.test(say(s[0])) || !/0 of 14/.test(say(s[0]))) bad.push("page 1 " + say(s[0]).slice(0, 300));
      if (!/things? holds? you back/.test(say(s[1]))) bad.push("page 2 " + say(s[1]).slice(0, 200));
      const sheet = rowsOf(c.tsv), five = sheet.find((x) => x[3] === "research/web-rivals.json" && x[4] === "showing.firms[0].searches" && x[2] === "5"), sum = sheet.find((x) => x[3] === "research/bing.json" && x[4] === "notOnPages[0].impressions" && x[2] === "4,000");
      if (!five || !sum) bad.push("the sheet has no row for a cell: " + JSON.stringify([five, sum]));
      check("case 29: the program's own tables of who comes up and what people type stand in place of the writer's part (its own part is added when the writer left it out), the client's rows marked, each with its source, every cell on the sheet; page 1 opens with the program's strongest fact", bad.length === 0, bad.join(" | "));
    }

    // ---- 30: a page is named by its name, never by its address; a line under a table that only says two of its numbers again is left out
    {
      const bad = [], list = A1().sections, W = [S("site.json", "pages"), S("local.json", "n"), S("local.json", "photos")];
      list[2] = { ...list[2], table: { columns: ["Page on your site", "Pages of text"], rows: W.map((v, i) => [S("site.json", "paths[" + i + "]"), v]) }, points: ["Your home page has " + W[0] + " and the page on how it works " + W[1], "The page on chimney caps has " + W[2] + " and buyers like it", "A page with few words is shown for few searches."] };
      const c = copy(mk("names", ["site", "local", "rivals"], { ...A1(), sections: list })), x = G.visible(secs(c.html).find((y) => y.includes("Page on your site")) || "").replace(/\s+/g, " ");
      if (c.code !== 0) bad.push("exit " + c.code + " " + c.err.slice(0, 300));
      for (const w of ["Home 12", "How it works 9", "Chimney caps 3", "The page on chimney caps has 3 and buyers like it"]) if (!x.includes(w)) bad.push("not there: " + w);
      if (x.includes("Your home page has 12")) bad.push("the table is said again");
      if (/\/how-it-works|\/chimney-caps/.test(x)) bad.push("an address is printed");
      check("case 30: a page stands under its name, never its address, and a line that only repeats two numbers of its table is left out while one with a word of its own stays", bad.length === 0, bad.join(" | "));
    }

    // ---- 31: the figure of a reason the program says itself
    {
      const F = (await import(pathToFileURL(path.join(dir, "analysis-copy.mjs")).href)).figureOf, one = (w) => F(w)?.[0] ?? null;
      const got = ['They stand on none of the 6 pages we read; "pipe lining" was typed about 13,000 times in 90 days on Bing in the US', 'They stand on none of the 14 pages we read; "held appointment" was typed about 70 times in 90 days on Bing in the US', "The page is frozen for 0.3 seconds while it loads and its main part shows after 4.9 seconds", "They hold 90, 81, 75 and 118 words", 'It stands as "1450 Mill Road" and as "1450 N Mill Road"', "No website that links to yours was found in the 5 lists", "6 of 6 pages have no description"].map(one);
      const want = ["13,000 times", "0 of 14", "4.9 seconds", "75 to 118 words", null, null, "6 of 6"];
      check("case 31: the figure beside a reason is the one that makes the point: how often typed (500 times or more), none of so many pages, the longest wait, the least to the most, never a number of a street and never a rival's", JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
    }
  } finally { rmTmp(tmp); }
  return results;
}

const AC = "analysis-copy.mjs";
const GATE_CALL = "gates({ html, tsv, pages, logoUrl, internal, title, topics: sections.map((s) => s.topic) });";
const MUTANTS = [
  { name: "the title is fixed again", patches: [{ file: AC, from: "const title = titleOf(sections.map((s) => s.topic)),", to: 'const title = "SEO, AI search and local audit",' }], expect: [/^case 11:/] },
  { name: "the writer's part stays beside the program's", patches: [{ file: AC, from: "const m = made[topic]; if (!m ||", to: "const m = null; if (!m ||" }], expect: [/^case 29:/] },
  { name: "a part the writer left out is not added", patches: [{ file: AC, from: "if (i < 0) i = analysis.sections.push({ topic }) - 1;", to: "if (i < 0) continue;" }], expect: [/^case 29:/] },
  { name: "a page is named by its address", patches: [{ file: AC, from: "k === 0 && IS_PATH.test(v[j][k]) ? pageLabel : null", to: "null" }], expect: [/^case 30:/] },
  { name: "a line says two numbers of its table again", patches: [{ file: AC, from: "return !(n.length > 1 && n.every((x) => held.has(x)));", to: "return true;" }], expect: [/^case 30:/] },
  { name: "the first number is the figure of every reason", patches: [{ file: AC, from: "return slow.length ? slow.sort(", to: "return false ? slow.sort(" }], expect: [/^case 31:/] },
  { name: "the our words gate is not called", patches: [{ file: AC, from: "ourWords(html);", to: "" }], expect: [/^case 13:/] },
  { name: "every section is put on one page", patches: [{ file: "analysis-shape.mjs", from: "if (cur && cur.lines + GAP_LINES + n <= PAGE_LINES) {", to: "if (cur) {" }], expect: [/^case 14:/, /^case 16:/] },
  { name: "a section always starts a new page", patches: [{ file: "analysis-shape.mjs", from: "if (cur && cur.lines + GAP_LINES + n <= PAGE_LINES) {", to: "if (false) {" }], expect: [/^case 14:/, /^case 16:/] },
  { name: "the balancing step is removed", patches: [{ file: "analysis-shape.mjs", from: "if (last && prev && last.lines < HALF_LINES && prev.sections.length > 1) {", to: "if (false) {" }], expect: [/^case 14:/] },
  { name: "the floor counts a page under half", patches: [{ file: "analysis-shape.mjs", from: "p.lines >= HALF_LINES).length", to: "p.lines > 0).length" }], expect: [/^case 17:/] },
  { name: "roomy scales the heading too", patches: [{ file: "client-copy-design.mjs", from: ".roomy .toc{", to: ".roomy h2{font-size:30pt}\n.roomy .toc{" }], expect: [/^case 18:/] },
  { name: "a label has no full stop", patches: [{ file: AC, from: 'return /[\\w)"\']$/.test(t) ? t + "." : t; };', to: "return t; };" }], expect: [/^case 23:/] },
  { name: "the plan's page is a fixed number", patches: [{ file: AC, from: 'si < 0 ? "" : String(3 + packed.findIndex((pg) => pg.sections.includes(si)))', to: 'si < 0 ? "" : "4"' }], expect: [/^case 24:/] },
  { name: "the drawings are not counted", patches: [{ file: AC, from: "if (!fits(best) && best.length < MAX_ANALYSIS_PAGES) {", to: "if (false) {" }], expect: [/^case 25:/] },
  { name: "a fix points to the page of its kind of source", patches: [{ file: AC, from: "return top > 0 && !(by >= 0 && points[by] === top) ? points.indexOf(top) : by;", to: "return by;" }], expect: [/^case 26:/] },
  { name: "a time is drawn as a bar", patches: [{ file: AC, from: "!NOT_A_COUNT.test(h) && !SLOW.test(h) && ", to: "!NOT_A_COUNT.test(h) && " }], expect: [/^case 27:/] },
  { name: "a rating is drawn as a bar", patches: [{ file: AC, from: "!NOT_A_COUNT.test(h) && !SLOW.test(h) && ", to: "!SLOW.test(h) && " }], expect: [/^case 27:/] },
  { name: "a figure is said twice", patches: [{ file: AC, from: "twice = Boolean(front) && ", to: "twice = false && " }], expect: [/^case 28:/] },
  { name: "a shared page's titles are smaller headings", patches: [{ file: AC, from: '"</div><h2>" + F(s.title, at + ".title") + "</h2>"', to: '"</div><h3>" + F(s.title, at + ".title") + "</h3>"' }], expect: [/^case 14:/, /^case 16:/] },
  { name: "roomy is never set", patches: [{ file: AC, from: "(lines !== undefined && lines < HALF_LINES ? \" roomy\" : \"\")", to: '""' }], expect: [/^case 18:/] },
  { name: "the contact box is back", patches: [{ file: AC, from: 'const box = \'<div class="goahead">', to: 'const box = \'<p class="note2"><a href="mailto:a@b.test">a@b.test</a></p><div class="goahead">' }], expect: [/^case 15:/] },
  { name: "a value is printed without escaping", patches: [{ file: AC, from: "return esc(printed); // @value", to: "return printed;" }], expect: [/^case 5:/] },
  { name: "the copy is not held without a writer answer", patches: [{ file: AC, from: "if (!fromWriter) held(heldWhy(pewp));", to: "" }], expect: [/^case 3:/] },
  { name: "the gates are not called", patches: [{ file: AC, from: GATE_CALL, to: "" }], expect: [/^case 4:/] },
  { name: "a file is written before the gates", patches: [{ file: AC, from: GATE_CALL, to: 'fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, "early.html"), html);\n  ' + GATE_CALL }], expect: [/^case 4:/] },
  { name: "the plan's fix is taken from the analysis", patches: [{ file: AC, from: "const fixText = byPhrases || fx.fix;", to: "const fixText = p.fix;" }], expect: [/^case 7:/] },
  { name: "the month row is left out", patches: [{ file: AC, from: 'add([1, "month of the audit", MONTH, "profile.json", "generatedAt", gen, gen, "RUN"]);', to: "" }], expect: [/^case 1:/] },
  { name: "the already-have heading is printed when the list is empty", patches: [{ file: AC, from: "have.length > 0 ?", to: "true ?" }], expect: [/^case 2:/] },
  { name: "the copy does not make the plan check", patches: [{ file: AC, from: "floor: false, fixEvidence: Object.fromEntries(fixes.map((f) => [f.id, f.evidence])), fileTopics: writerTopicsOf(profile), maxSections: WRITER_MAX_SECTIONS, maxPlan: WRITER_MAX_PLAN, topics: WRITER_TOPICS, minSections: minSectionsFor(gatheredStations) });", to: "floor: false });" }], expect: [/^case 19:/] },
  { name: "the WORKS rule is not applied", patches: [{ file: AC, from: 'state === "WORKS"', to: "true" }], expect: [/^case 8:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-analysis-copy.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "ANALYSIS COPY", scenarios, MUTANTS, scriptsDir, argv: A }));
}
