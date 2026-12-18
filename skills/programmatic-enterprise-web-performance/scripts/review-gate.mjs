// Usage: node review-gate.mjs <client-copy.pdf> [--log <file>]
// The review gate after client-copy-pdf: measures every printed page (lib-page-fill.mjs) and STOPs on a thin page.
// Prints one line per stopped page ("STOP: page 5 is 19% full, the floor is 47%") and exits 1; exit 0 = every page passes; exit 2 = usage or the PDF cannot be measured.
// --log appends one line (date, file name, pages, pages stopped) so the gate's own count of stopped pages can be read.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measurePdf, pageVerdict } from "./lib-page-fill.mjs";

export function gate(pdfPath, io = {}) {
  const pages = (io.measure || measurePdf)(pdfPath);
  const v = pageVerdict(pages);
  return { pages, ...v, lines: v.stops.map((s) => "STOP: " + s.why) };
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const a = process.argv.slice(2); const pdf = a.find((x, i) => !x.startsWith("--") && a[i - 1] !== "--log");
  if (!pdf || !fs.existsSync(pdf)) { console.log("usage: node review-gate.mjs <client-copy.pdf> [--log <file>]"); process.exit(2); }
  let r; try { r = gate(pdf); } catch (e) { console.log("BLOCKED: the page fill cannot be measured (" + e.message + ")"); process.exit(2); }
  for (const l of r.lines) console.log(l);
  const li = a.indexOf("--log");
  if (li >= 0 && a[li + 1]) fs.appendFileSync(a[li + 1], new Date().toISOString() + " " + path.basename(pdf) + " pages=" + r.pages.length + " stopped=" + r.stops.length + "\n");
  console.log(r.ok ? "PASS: " + r.pages.length + " pages, none under the floor" : "STOPPED: " + r.stops.length + " of " + r.pages.length + " pages");
  process.exit(r.ok ? 0 : 1);
}
