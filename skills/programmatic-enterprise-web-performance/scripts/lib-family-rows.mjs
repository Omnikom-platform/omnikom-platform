// The 14 family rows and the client score of one run folder, as the run_families call sends them (job J1-FAMILY-ROWS; the wall is migration 20261206000060).
// Reads only the run folder (.pewp) and the contract file; no network. The chain that names the first break has one home: BREAK_CHAIN in lib-board.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCoverage, readJson, BREAK_CHAIN } from "./lib-board.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// the writer sends the families after the run documents and BEFORE the one run_wait (58:166 refuses every call after run_wait)
export const SEND_BEFORE_WAIT = true;
const CAP = { example: 200, short: 1000, detail: 1000, text: 300 };
const cut = (s, n = CAP.text) => (s == null ? s : String(s).slice(0, n));
const day = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

// the files a contract row names that exist under pewp (one "*" segment expanded); entries with <siteRoot> or a space are skipped
function filesOf(pewp, patterns) {
  const out = [];
  for (const p of patterns || []) {
    if (/<|\s/.test(p)) continue;
    const parts = p.split("/"), star = parts.findIndex((x) => x.includes("*"));
    if (star < 0) { const f = path.join(pewp, ...parts); if (fs.existsSync(f)) out.push(f); continue; }
    const dir = path.join(pewp, ...parts.slice(0, star));
    const re = new RegExp("^" + parts[star].split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
    let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.filter((x) => re.test(x))) {
      const rest = parts.slice(star + 1), f = path.join(dir, n, ...rest);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) out.push(f);
    }
  }
  return out;
}
// the newest generatedAt over a family's own files, YYYY-MM-DD, or null
function readOn(pewp, crow) {
  let best = null;
  for (const f of filesOf(pewp, crow && crow.files)) { const d = day(readJson(f)?.generatedAt); if (d && (!best || d > best)) best = d; }
  return best;
}
const breakId = (rows) => { for (const id of BREAK_CHAIN) { const r = rows.find((x) => x.id === id); if (r && !["OK", "NOT BUILT"].includes(r.state)) return id; } return null; };

export function familiesOf(pewp, contract = readJson(path.join(here, "client-board-contract.json"))) {
  const cov = buildCoverage({ pewp, contract, siteRoot: null, client: null });
  const rows = cov.rows.map((r) => {
    const lo = r.score && r.score.lowest, svc = lo && lo.per === "service";
    const row = { family: r.id, n: r.n, state: cut(r.state), score: r.score ? r.score.value : null,
      have: lo ? (svc ? lo.atFloor : lo.have) : null, of: lo ? (svc ? lo.services : lo.floor) : null,
      needs: cut(r.needs), fixedBy: Array.isArray(r.fixedBy) ? r.fixedBy.map((x) => cut(x)) : r.fixedBy,
      reading: r.reading === "national" ? "national" : undefined,
      example: cut(r.got && r.got.example, CAP.example), note: cut(r.note), source: cut(r.source),
      short: cut(r.short, CAP.short), detail: cut(r.detail, CAP.detail),
      read_on: readOn(pewp, contract.rows.find((c) => c.id === r.id)) };
    for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
    return row;
  });
  const s = cov.score;
  return { rows, client: { pct: s.pct, value: s.value, atFloor: s.atFloor, of: s.of, na: s.na, firstBreak: breakId(cov.rows), read_at: null } };
}
