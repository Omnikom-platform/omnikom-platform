// The verify step (ENGINE-F9, owner fix 9: verify without AI). Usage: node verify.mjs <key> --pewp <dir> --work <dir> [--remeasure]
// Reads <pewp>/writer.sheet.json and <pewp>/analysis.sheet.json (the number guard's pointers: {rows:[{pointer, file, where, value}]}; the writer's are the numbers the client's copy prints) and
// <pewp>/report.json (every number is {value, source, fetchedAt, cacheFile}, and may name where in its file: "where"), looks for each file in <pewp>, then in the run folder above it, re-reads each cited capture and compares the value, and writes
// <work>/verifier-table.json and verifier-table.md: one row per claim with MATCH, MISMATCH, OVERSTATED, NO SOURCE or UNPROVEN.
// A claim the program cannot check stays UNPROVEN and is listed; verify-ai (an AI step) reviews only those rows. No model, no network unless --remeasure
// (a fact with {remeasure:{kind:"status", url}} is read again, 1 request per POLITE_GAP_MS). Speed (PageSpeed median of 3) needs a browser: not done here, UNPROVEN.
// The numbers the client's copy prints are also counted again from the RAW files (lib-recount.mjs: saved pages, cached answers, captures): one that differs is a MISMATCH and the step is BLOCKED, so no copy is
// printed with it (a file of the run can agree with itself and still be wrong: "your address is on 6 pages", the raw pages show it on 2).
// Exit 0 with the table written (the last line says VERIFY OK only when at least one number was matched, else VERIFY: NOTHING MATCHED); exit 3 "BLOCKED: INPUT_MISSING ... | unblocks: ..." when report.json is missing or not JSON, and "BLOCKED: <n> printed numbers ..." with the table written.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { parsePath, walk } from "./client-copy-data.mjs";
import { isKnownAbove } from "./analysis-check.mjs";
import { POLITE_GAP_MS } from "./lib-polite.mjs";
import { recounter } from "./lib-recount.mjs";

export const TOLERANCE = 0.05;   // a claim above its capture by more than this share is OVERSTATED; within it a rounded figure still MATCHES
export const VERDICTS = ["MATCH", "MISMATCH", "OVERSTATED", "NO SOURCE", "UNPROVEN"];
const SAFE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const num = (v) => { if (typeof v === "number") return Number.isFinite(v) ? v : null; if (typeof v !== "string") return null; const t = v.trim().replace(/,/g, "").replace(/%$/, ""); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };

/** claimed vs captured -> MATCH | MISMATCH | OVERSTATED */
export function compareValues(claimed, captured) {
  const a = num(claimed), b = num(captured);
  if (a === null || b === null) return String(claimed).trim() === String(captured).trim() ? "MATCH" : "MISMATCH";
  if (a === b) return "MATCH";
  const rel = Math.abs(a - b) / Math.max(Math.abs(b), 1e-9);
  if (b === 0) return a > 0 ? "OVERSTATED" : "MISMATCH";
  if (rel <= TOLERANCE) return "MATCH";
  return a > b ? "OVERSTATED" : "MISMATCH";
}

function readCapture(pewp, file, cache) {
  if (typeof file !== "string" || !(isKnownAbove(file) || (SAFE.test(file) && !file.split("/").includes("..")))) return { error: "the file name is not a safe path inside the run" };
  if (!cache.has(file)) {
    const abs = [path.join(pewp, file), path.join(pewp, "..", file)].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());   // the run folder is one above .pewp (snapshots/, work/)
    cache.set(file, abs ? { json: jread(abs), text: fs.readFileSync(abs, "utf8") } : { error: "the file is not in the run" });
  }
  return cache.get(file);
}
const pick = (cap, where) => { if (cap.json === null) return undefined; const segs = parsePath(String(where)); return segs.length ? walk(cap.json, segs) : undefined; };

/** report.json leaves: objects with a value and a source or cacheFile */
export function factsOf(report) {
  const out = [];
  (function visit(v, at) {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, at + "[" + i + "]"));
    if (!v || typeof v !== "object") return;
    if ("value" in v && ("source" in v || "cacheFile" in v)) return void out.push({ id: at, fact: v });
    for (const [k, x] of Object.entries(v)) visit(x, at ? at + "." + k : k);
  })(report, "");
  return out;
}

/** The table. remeasure(spec) -> the value read again; sleep(ms) paces it. Both are given by the caller; a missing remeasure leaves those claims UNPROVEN. */
export async function verifyRun({ pewp, remeasure = null, sleep = async () => {} }) {
  const report = jread(path.join(pewp, "report.json"));
  if (!report || typeof report !== "object") return { error: "report.json is not in the run or not JSON" };
  const cache = new Map(), rows = [];
  let paced = false;
  const push = (r) => rows.push({ claim: r.claim, source: r.source ?? null, where: r.where ?? null, claimed: r.claimed ?? null, captured: r.captured ?? null, verdict: r.verdict, note: r.note || "" });
  const raw = recounter(pewp), recount = { checked: 0, wrong: [] };
  const sheetRows = (name, file, printed = false) => {
    const sheet = jread(path.join(pewp, file));
    for (const r of Array.isArray(sheet?.rows) ? sheet.rows : []) {
      const base = { claim: name + " " + (r.at ?? "?"), source: r.file ?? null, where: r.where ?? null, claimed: r.value };
      const cap = readCapture(pewp, r.file, cache);
      if (cap.error) { push({ ...base, verdict: "NO SOURCE", note: cap.error }); continue; }
      const got = pick(cap, r.where);
      if (got === undefined || got === null || typeof got === "object") { push({ ...base, verdict: "NO SOURCE", note: "the path leads to no single value in the file" }); continue; }
      const again = printed ? raw(r.file, r.where) : undefined;
      if (again !== undefined) recount.checked++;
      if (again !== undefined && num(again) !== num(r.value)) { recount.wrong.push({ file: r.file, where: r.where, printed: r.value, raw: again }); push({ ...base, captured: again, verdict: "MISMATCH", note: "counted again from the raw files: " + again + "; the run's file says " + got }); continue; }
      push({ ...base, captured: got, verdict: compareValues(r.value, got) });
    }
  };
  sheetRows("writer", "writer.sheet.json", true);
  for (const { id, fact } of factsOf(report)) {
    const base = { claim: "report.json " + id, source: fact.cacheFile ?? fact.source ?? null, where: fact.where ?? null, claimed: fact.value };
    if (!fact.cacheFile) { push({ ...base, verdict: "NO SOURCE", note: "the number names no file of the run" }); continue; }
    const cap = readCapture(pewp, fact.cacheFile, cache);
    if (cap.error) { push({ ...base, verdict: "NO SOURCE", note: cap.error }); continue; }
    if (fact.remeasure && typeof fact.remeasure === "object") {
      if (!remeasure) { push({ ...base, verdict: "UNPROVEN", note: "a re-measure is named and --remeasure was not given" }); continue; }
      if (paced) await sleep(POLITE_GAP_MS);
      paced = true;
      let now; try { now = await remeasure(fact.remeasure); } catch (e) { push({ ...base, verdict: "UNPROVEN", note: "the re-measure failed: " + String(e?.message ?? e).slice(0, 120) }); continue; }
      push({ ...base, captured: now, verdict: compareValues(fact.value, now), note: "measured again" });
      continue;
    }
    if (fact.where === undefined || fact.where === null || fact.where === "") { push({ ...base, verdict: "UNPROVEN", note: "the number does not say where in its file it sits" }); continue; }
    const got = pick(cap, fact.where);
    if (got === undefined || got === null || typeof got === "object") { push({ ...base, verdict: "NO SOURCE", note: "the path leads to no single value in the file" }); continue; }
    push({ ...base, captured: got, verdict: compareValues(fact.value, got) });
  }
  sheetRows("analysis", "analysis.sheet.json");
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, rows.filter((r) => r.verdict === v).length]));
  return { rows, counts, recount, unproven: rows.filter((r) => r.verdict === "UNPROVEN").map((r) => r.claim) };
}

export function tableMd(t) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\r?\n/g, " ");
  const L = ["# Verifier table", "", VERDICTS.map((v) => v + ": " + t.counts[v]).join(", "), "", "| Claim | Verdict | Claimed | In the capture | Source | Note |", "|---|---|---|---|---|---|"];
  for (const r of t.rows) L.push("| " + [r.claim, r.verdict, r.claimed, r.captured, r.source ? r.source + (r.where ? "#" + r.where : "") : "", r.note].map(esc).join(" | ") + " |");
  L.push("", "Claims the program could not check (UNPROVEN): " + (t.unproven.length ? t.unproven.map(esc).join("; ") : "none"), "");
  return L.join("\n");
}

async function main() {
  const A = process.argv.slice(2), opt = (n) => (A.includes(n) ? A[A.indexOf(n) + 1] : null);
  const pewp = opt("--pewp"), work = opt("--work");
  if (!pewp || !work) { console.error("usage: node verify.mjs <key> --pewp <dir> --work <dir> [--remeasure]"); process.exit(2); }
  let remeasure = null;
  if (A.includes("--remeasure")) remeasure = async (spec) => { if (spec.kind !== "status" || !/^https?:\/\//.test(String(spec.url))) throw new Error("only a status read of an http(s) address"); const r = await fetch(spec.url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(20000) }); return r.status; };
  const t = await verifyRun({ pewp, remeasure, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  if (t.error) { console.log("BLOCKED: INPUT_MISSING " + t.error + " | unblocks: run report-live so " + path.join(pewp, "report.json") + " exists"); process.exit(3); }
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, "verifier-table.json"), JSON.stringify(t, null, 1) + "\n");
  fs.writeFileSync(path.join(work, "verifier-table.md"), tableMd(t));
  const bad = [...new Map(t.recount.wrong.map((x) => [x.file + "#" + x.where, x])).values()];
  if (bad.length) { console.log("BLOCKED: " + bad.length + " printed number" + (bad.length > 1 ? "s are" : " is") + " not what the raw files hold: " + bad.slice(0, 5).map((x) => "printed " + x.printed + ", counted again " + x.raw + " (" + x.file + "#" + x.where + ")").join("; ") + (bad.length > 5 ? "; and " + (bad.length - 5) + " more" : "") + " | unblocks: run the step that writes that file again (mend it when it still counts wrong), then the writer and verify"); process.exit(3); }
  console.log((t.counts.MATCH ? "VERIFY OK: " : "VERIFY: NOTHING MATCHED, no number of this run was proved against its file: ") + t.rows.length + " claims; " + VERDICTS.map((v) => v + " " + t.counts[v]).join(", "));
}
if (isMain(import.meta.url)) main();
