// Usage: node test-next-step.mjs
// NEXT-STEP-MEASURED: in the beta no client-facing or staff copy names Maps or another channel as current or next work.
// Reads: client-copy/how-we-work.json (nextSteps), the board's Maps section (rendered on an invented grid), the report page 5 source,
// the product book row. A planted copy of board.mjs with the later label taken out must be caught. Exit 0 = all pass.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MONTHLY_LOOP, LATER_LABEL, CHANNEL_WORDS, channelAsNext } from "./lib-next-step.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.dirname(here);
const repo = path.resolve(skill, "..", "..");
const res = [];
const check = (name, ok, detail = "") => { res.push(ok); console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " :: " + String(detail).slice(0, 300))); };

// 1. the standard copy: no step names a channel; step 4 is the monthly loop
const hw = JSON.parse(fs.readFileSync(path.join(skill, "client-copy", "how-we-work.json"), "utf8"));
check("1a: no next step names a channel", hw.nextSteps.every((s) => !CHANNEL_WORDS.test(s.join(" "))), JSON.stringify(hw.nextSteps));
check("1b: step 4 text is the monthly loop on the website", hw.nextSteps[3][2].includes(MONTHLY_LOOP), hw.nextSteps[3][2]);
check("1c: step 4 keeps its title", hw.nextSteps[3][1] === "12 months", hw.nextSteps[3][1]);

// 2. the board's Maps section on an invented grid
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-nextstep-"));
try {
  fs.mkdirSync(path.join(tmp, "local", "2026-12-01"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "local", "2026-12-01", "grid.json"), JSON.stringify({ solv: [{ query: "invented service", city: "Alder Bay", localizedPoints: 9, plannedPoints: 9, pointsIn3Pack: 4 }] }));
  const runOn = async (file) => { const m = await import(pathToFileURL(file).href + "?" + Math.random()); return m.SECTION.maps({ pewp: tmp }); };
  const html = await runOn(path.join(here, "board.mjs"));
  check("2a: the Maps section still shows the measurement", html.includes("Points in the top 3") && html.includes("invented service"), html);
  check("2b: the Maps section carries the later label", html.includes(LATER_LABEL), html);
  check("2c: no channel text without the label", !channelAsNext(html), html);
  // planted fault: the label taken out of a copy of board.mjs must be caught
  const planted = path.join(here, "zz-board-planted.mjs");
  const src = fs.readFileSync(path.join(here, "board.mjs"), "utf8");
  const needle = '"<p class=\\"note\\">" + esc(LATER_LABEL) + "</p>" + ';
  check("2d: the planted-fault anchor exists once", src.split(needle).length === 2, needle);
  try { fs.writeFileSync(planted, src.replace(needle, "")); const bad = await runOn(planted); check("2e: a Maps table shown as current work (no label) is caught", channelAsNext(bad), bad); }
  finally { fs.rmSync(planted, { force: true }); }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// 3. the report page that shows Maps carries the label
const design = fs.readFileSync(path.join(here, "client-copy-design.mjs"), "utf8");
check("3: report page 5 prints the later label", /import \{ LATER_LABEL \}/.test(design) && design.includes("${esc(LATER_LABEL)}"));

// 4. the book row holds the measurement, marked UNPROVEN
const book = fs.readFileSync(path.join(repo, "docs", "product", "1-product.md"), "utf8");
const row = book.split("\n").find((l) => l.startsWith("| B30 ") || l.includes("NEXT-STEP-MEASURED")) ?? "";
check("4: the book row has both conditions and UNPROVEN", /UNPROVEN/.test(row) && /3 monthly reads in a row/.test(row) && /open website fixes/.test(row), row.slice(0, 200));

process.exit(res.every(Boolean) ? 0 : 1);
