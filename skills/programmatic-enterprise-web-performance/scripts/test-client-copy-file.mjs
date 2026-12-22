// Proof that a client report is final only after a named staff sign (analysis-copy.mjs --sign-by / --final; client-copy-final.mjs). Invented bakery and cafe only; the real analysis-check and analysis-copy run as child processes. No network, no model, no browser.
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
  site: { name: "Crumb Lane Bakery", pages: 12, words: 1234567, route: "Route 66 Diner", evil: EVIL, amp: AMP, term: "drain repair" },
  search: { share: 5, rank: 2, clicks: 40 },
  assistants: { named: 4, asked: 10, first: "Hilltop" },
  local: { name: "Rye Street Cafe", photos: 3, n: 9, reviews: 41 },
  rivals: { top: "Hilltop Pipes", second: "Valley Pipes", third: "Creek Plumbing" },
};
const PTR = { site: ["pages", "words", "term"], search: ["share", "rank", "clicks"], local: ["photos", "n", "reviews"], rivals: ["top", "second", "third"], assistants: ["named", "asked", "first"] };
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
const HDR = "// Usage: node test-client-copy-file.mjs [--scripts <dir>] [--no-mutants]\n";
async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("ccfile");
  const copyScript = path.join(dir, "analysis-copy.mjs"), checkScript = path.join(dir, "analysis-check.mjs");
  let n = 0;
  const bk0 = readJson(path.join(WORDS, "backing.json")), BOOK_OK = path.join(tmp, "book-ok.md");
  fs.writeFileSync(BOOK_OK, Object.values(bk0).flat().map((id) => "| " + id + " a row | WORKS |").join("\n"));
  const node = (script, args) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 120000 }); return { code: r.status, out: r.stdout || "", err: (r.stderr || "").trim() }; };
  const mk = (name) => {
    const key = "https://" + name + ".example.test/", root = path.join(tmp, "site-checks", name + ".example.test"), pewp = path.join(root, ".pewp");
    for (const t of Object.keys(DATA)) writeFile(path.join(pewp, t + ".json"), DATA[t]);
    writeFile(path.join(pewp, "profile.json"), profileOf(["site", "local", "rivals"]));
    writeFile(path.join(pewp, "analysis.json"), A1());
    const c = node(checkScript, [key, "--cwd", tmp]);
    if (c.code !== 0) throw new Error("fixture refused by the real check: " + c.out.slice(0, 300) + c.err.slice(0, 200));
    // the copy prints only the audit writer's answer (owner via HEAD 19:19): the checked analysis stands in as the writer's three files (the same shape, no charts)
    for (const [from, to] of [["analysis.json", "writer.answer.json"], ["analysis.checked.json", "writer.json"], ["analysis.sheet.json", "writer.sheet.json"]]) fs.copyFileSync(path.join(pewp, from), path.join(pewp, to));
    fs.mkdirSync(path.join(pewp, "writer"), { recursive: true }); fs.writeFileSync(path.join(pewp, "writer", "run.json"), JSON.stringify({ outcome: "checked", reader: { passed: readStamp(pewp) } }));   // the second reader passed this answer
    return { key, pewp };
  };
  const run = (r, extra = []) => {
    const out = path.join(tmp, "out-" + ++n);
    const x = node(copyScript, [r.key, "--pewp", r.pewp, "--out", out, "--words", WORDS, "--assets", ASSETS, "--book", BOOK_OK, ...extra]);
    const files = fs.existsSync(out) ? fs.readdirSync(out).sort() : [];
    const h = files.find((f) => f.endsWith(".html"));
    return { ...x, out, files, html: h ? fs.readFileSync(path.join(out, h), "utf8") : "" };
  };
  const signFile = (r) => path.join(r.pewp, "approved", "report-sign.json");
  try {
    for (const [i, name] of ["crumb-lane-bakery", "rye-street-cafe"].entries()) {
      const r = mk(name), pre = "case " + (i * 5 + 1);
      const d = run(r);
      check(pre + ": the draft is built with no sign and no hand file", d.code === 0 && d.files.some((f) => f.endsWith("-audit-2031-03-01-draft.html")), "exit " + d.code + " " + d.err.slice(0, 200) + " " + d.files.join());
      const f0 = run(r, ["--final"]);
      check("case " + (i * 5 + 2) + ": --final with no staff sign stops, one line, writes nothing", f0.code === 1 && /^STOP: no staff sign/.test(f0.err) && f0.err.split("\n").length === 1 && f0.files.length === 0, "exit " + f0.code + " " + JSON.stringify(f0.err.slice(0, 200)) + " files " + f0.files.join());
      const bad = run(r, ["--sign-by", "  "]);
      check("case " + (i * 5 + 3) + ": a sign with no name is a usage fault and writes no sign file", bad.code === 2 && /--sign-by needs the name of the member of staff/.test(bad.err) && !fs.existsSync(signFile(r)), "exit " + bad.code + " " + bad.err.slice(0, 160));
      // --final and --sign-by in one go is refused before anything is built: two steps, nothing written
      const both = run(r, ["--final", "--sign-by", "Abdo"]);
      check("case " + (i * 5 + 19) + ": --final with --sign-by together is a usage fault (exit 2, the two-steps line) and writes no sign file and no final file", both.code === 2 && /--final and --sign-by are two steps/.test(both.err) && both.files.length === 0 && !fs.existsSync(signFile(r)), "exit " + both.code + " " + both.err.slice(0, 200) + " files " + both.files.join());
      const s = run(r, ["--sign-by", i === 0 ? "Abdo" : "Dave"]);
      const sign = fs.existsSync(signFile(r)) ? readJson(signFile(r)) : null;
      check("case " + (i * 5 + 4) + ": a named staff sign writes the sign file for the draft it covers", s.code === 0 && sign && sign.by === (i === 0 ? "Abdo" : "Dave") && /^[0-9a-f]{64}$/.test(sign.draftSha256 || "") && /^\d{4}-\d{2}-\d{2}T/.test(sign.at || ""), "exit " + s.code + " " + s.err.slice(0, 160) + " sign " + JSON.stringify(sign));
      // a name that is not on client-copy/signers.json is refused with a usage line naming the file; nothing is written
      const un = run(r, ["--sign-by", "Dana Reyes"]);
      check("case " + (i * 5 + 18) + ": a --sign-by name not on signers.json is refused (exit 2, the usage line names signers.json) and writes no sign file and no copy", un.code === 2 && /signers\.json/.test(un.err) && !un.files.length && /Abdo/.test(un.err) && (!fs.existsSync(signFile(r)) || readJson(signFile(r)).by !== "Dana Reyes"), "exit " + un.code + " " + un.err.slice(0, 200) + " files " + un.files.join());
      const f1 = run(r, ["--final"]);
      check(pre.replace(/\d+/, String(i * 5 + 5)) + ": --final after the sign writes a copy named without draft and titled without draft", f1.code === 0 && f1.files.some((f) => f === name + ".example.test-audit-2031-03-01.html") && !f1.files.some((f) => /draft/.test(f)) && !/\(draft\)/.test(f1.html) && f1.html.length > 1000, "exit " + f1.code + " " + f1.err.slice(0, 200) + " files " + f1.files.join());
      if (i === 0) {
        const t = fs.existsSync(signFile(r)) ? readJson(signFile(r)) : {};
        check("case 13: the sign holds a name, a time, the draft's name and its hash and nothing else (no key, no address)", JSON.stringify(Object.keys(t).sort()) === JSON.stringify(["at", "by", "draft", "draftSha256"]), JSON.stringify(Object.keys(t)));
        const good = { ...t };
        for (const [k, edit, line] of [[14, { by: "  " }, "no name"], [15, { by: 7 }, "no name"], [16, { draftSha256: undefined }, "no name or no draft hash"]]) {
          writeFile(signFile(r), { ...good, ...edit });
          const x = run(r, ["--final"]);
          check("case " + k + ": a sign with " + JSON.stringify(edit) + " stops with the one line and writes nothing", x.code === 1 && /^STOP: the staff sign has no name or no draft hash/.test(x.err) && x.files.length === 0, "exit " + x.code + " " + JSON.stringify(x.err.slice(0, 200)) + " files " + x.files.join());
        }
        fs.writeFileSync(signFile(r), "not json");
        const xj = run(r, ["--final"]);
        check("case 17: a sign that is not JSON stops with the one line and writes nothing", xj.code === 1 && /^STOP: the staff sign is not JSON/.test(xj.err) && xj.files.length === 0, "exit " + xj.code + " " + JSON.stringify(xj.err.slice(0, 200)));
        t.draftSha256 = "0".repeat(64); writeFile(signFile(r), t);
        const f2 = run(r, ["--final"]);
        check("case 11: a sign whose hash is not the draft's stops and writes nothing", f2.code === 1 && /^STOP: the staff sign does not cover this draft/.test(f2.err) && f2.files.length === 0, "exit " + f2.code + " " + JSON.stringify(f2.err.slice(0, 200)) + " files " + f2.files.join());
      }
    }
    check("case 20: client-copy/signers.json holds exactly two first names and nothing else (no address)", JSON.stringify(Object.keys(readJson(path.join(WORDS, "signers.json")))) === '["signers"]' && JSON.stringify(readJson(path.join(WORDS, "signers.json")).signers) === '["Abdo","Dave"]', JSON.stringify(readJson(path.join(WORDS, "signers.json"))));
    const step = readJson(path.join(dir, "..", "pipeline.json")).steps.find((s) => s.id === "client-copy");
    check("case 12: the pipeline step never signs or finalizes", step && step.script === "scripts/analysis-copy.mjs" && !step.args.some((a) => /^--(final|sign-by)/.test(a)), JSON.stringify(step && step.args));
  } finally { rmTmp(tmp); }
  return results;
}
const MUTANTS = [
  { name: "any name signs", patches: [{ file: "client-copy-final.mjs", from: "return list.includes(String(by).trim()) ? null :", to: "return true ? null :" }], expect: [/^case 18:/, /^case 23:/] },
  { name: "no sign passes", patches: [{ file: "client-copy-final.mjs", from: "if (!fs.existsSync(f)) return \"STOP: no staff sign", to: "if (!fs.existsSync(f)) return null; if (false) return \"STOP: no staff sign" }], expect: [/^case 2:/, /^case 7:/] },
  { name: "any hash passes", patches: [{ file: "client-copy-final.mjs", from: "if (s.draftSha256 !== sha256(draftHtml)) return", to: "if (false) return" }], expect: [/^case 11:/] },
  { name: "nameless sign passes", patches: [{ file: "client-copy-final.mjs", from: "if (!s || typeof s.by !== \"string\" || !s.by.trim() || typeof s.draftSha256 !== \"string\") return", to: "if (false) return" }], expect: [/^case 14:/, /^case 15:/, /^case 16:/] },
  { name: "not-JSON sign passes", patches: [{ file: "client-copy-final.mjs", from: "catch { return \"STOP: the staff sign is not JSON\"; }", to: "catch { s = { by: \"x\", draftSha256: sha256(draftHtml) }; }" }], expect: [/^case 17:/] },
  { name: "final and sign in one go", patches: [{ file: "analysis-copy.mjs", from: "if (opt.final && \"--sign-by\" in opt) usage(", to: "if (false) usage(" }], expect: [/^case 19:/, /^case 24:/] },
  { name: "pipeline step signs", patches: [{ file: "../pipeline.json", from: "   \"script\": \"scripts/analysis-copy.mjs\",\n   \"args\": [\n    \"{key}\",\n", to: "   \"script\": \"scripts/analysis-copy.mjs\",\n   \"args\": [\n    \"{key}\",\n    \"--final\",\n" }], expect: [/^case 12:/] },
  { name: "empty sign-by signs", patches: [{ file: "analysis-copy.mjs", from: "if (\"--sign-by\" in opt && !opt[\"--sign-by\"].trim()) usage(", to: "if (false) usage(" }], expect: [/^case 3:/, /^case 8:/] },
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-copy-file.mjs [--scripts <dir>] [--no-mutants]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT COPY FILE", scenarios, MUTANTS, scriptsDir, argv: A }));
}