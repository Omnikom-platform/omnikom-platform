// Page-fill measure: how much of each printed page carries content.
// Renders each PDF page to a gray PGM with pdftoppm (poppler), then counts the body rows that hold ink.
// A row counts as filled when ink sits within GAP_PX rows of it (gaps between text lines close up); header and footer bands are left out.
// Floor and its source: see FILL_FLOOR below.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DPI = 50;
export const GAP_PX = 6; // 0.12 inch: the gap between two lines of text or two table rows
export const BAND = 0.06; // top and bottom share of the page left out (running header, footer, page number)
// Floors, measured 2026-12-13 on the reference PDFs (files and numbers in the job's build.md, never in the repo):
//   lowest body page of client report A 0.51, of client report B 0.48, of client report C 0.48; client report D (an HTML print) has two short pages (0.31, 0.34) in 17;
//   client report E (a draft) has pages at 0.19 and 0.44. A page under FILL_FLOOR is thin; a page under HARD_FLOOR always stops.
export const FILL_FLOOR = 0.47;
export const HARD_FLOOR = 0.25;
export const THIN_PER_PAGES = 8; // a report may carry one thin page for every 8 pages (floor(n / 8)); report D: 2 in 17
export const pdftoppm = () => process.env.PDFTOPPM || "pdftoppm";

export function parsePgm(buf) { // binary P5 gray image -> { w, h, px }
  let i = 0; const tok = [];
  while (tok.length < 4) {
    while (buf[i] === 0x20 || buf[i] === 0x0a || buf[i] === 0x0d || buf[i] === 0x09) i++;
    if (buf[i] === 0x23) { while (buf[i] !== 0x0a) i++; continue; }
    let s = ""; while (i < buf.length && ![0x20, 0x0a, 0x0d, 0x09].includes(buf[i])) s += String.fromCharCode(buf[i++]);
    tok.push(s);
  }
  i++; // one whitespace byte after maxval
  if (tok[0] !== "P5") throw new Error("not a P5 pgm");
  return { w: +tok[1], h: +tok[2], px: buf.subarray(i) };
}

/** share of body rows that carry content (0..1), plus the last inked row as a share of the page. */
export function measureImage({ w, h, px }) {
  const hist = new Array(256).fill(0); for (let k = 0; k < px.length; k++) hist[px[k]]++;
  let bg = 0; for (let v = 1; v < 256; v++) if (hist[v] > hist[bg]) bg = v;
  const y0 = Math.floor(h * BAND), y1 = Math.ceil(h * (1 - BAND));
  const ink = new Array(h).fill(false);
  for (let y = y0; y < y1; y++) { const o = y * w; for (let x = 0; x < w; x++) if (Math.abs(px[o + x] - bg) > 24) { ink[y] = true; break; } }
  let filled = 0, last = -1, lastIdx = -1;
  for (let y = y0; y < y1; y++) { if (ink[y]) { last = y; lastIdx = y; } }
  for (let y = y0; y < y1; y++) {
    let near = false;
    for (let d = -GAP_PX; d <= GAP_PX && !near; d++) { const yy = y + d; if (yy >= y0 && yy < y1 && ink[yy]) near = true; }
    if (near) filled++;
  }
  // a gap closed only between two inked rows, not before the first or after the last
  let first = -1; for (let y = y0; y < y1; y++) if (ink[y]) { first = y; break; }
  if (first < 0) return { fill: 0, reach: 0 };
  filled = 0; for (let y = first; y <= lastIdx; y++) { let near = ink[y]; for (let d = 1; d <= GAP_PX && !near; d++) if ((y - d >= first && ink[y - d]) || (y + d <= lastIdx && ink[y + d])) near = true; if (near) filled++; }
  return { fill: filled / (y1 - y0), reach: (lastIdx - y0 + 1) / (y1 - y0) };
}

/** every page of a PDF: [{ page, fill, reach }]. */
export function measurePdf(pdfPath, io = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-fill-"));
  try {
    const r = (io.spawnSync || spawnSync)(pdftoppm(), ["-gray", "-r", String(DPI), pdfPath, path.join(dir, "p")], { timeout: 120000 });
    if (r.status !== 0) throw new Error("pdftoppm failed: " + String(r.stderr || r.error || "").slice(0, 200));
    return fs.readdirSync(dir).filter((f) => f.endsWith(".pgm")).sort().map((f, n) => ({ page: n + 1, ...measureImage(parsePgm(fs.readFileSync(path.join(dir, f)))) }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** pages under the floor: [{ page, fill, why }] (a cover page may be given in skip: set of page numbers). */
export function thinPages(pages, { floor = FILL_FLOOR, skip = [] } = {}) {
  return pages.filter((p) => !skip.includes(p.page) && p.fill < floor).map((p) => ({ page: p.page, fill: p.fill, why: "page " + p.page + " is " + Math.round(p.fill * 100) + "% full, the floor is " + Math.round(floor * 100) + "%" }));
}

/** the gate verdict for a report: { ok, stops: [{ page, fill, why }] }. A page under HARD_FLOOR stops; thin pages stop when there are more than floor(n / THIN_PER_PAGES). */
export function pageVerdict(pages, { floor = FILL_FLOOR, hard = HARD_FLOOR } = {}) {
  if (!pages.length) return { ok: false, stops: [{ page: 0, fill: 0, why: "the report has no pages" }] };
  const thin = thinPages(pages, { floor });
  const allowed = Math.floor(pages.length / THIN_PER_PAGES);
  const stops = thin.filter((p) => p.fill < hard || thin.length > allowed);
  return { ok: stops.length === 0, stops };
}
