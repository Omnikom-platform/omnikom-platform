// lib-sitting.mjs: the one reader of "the current AI sitting" (owner 2026-12-10, AI-CITATIONS). captures/ai-oneshot/ holds the FIRST sitting's files flat and every later
// sitting in captures/ai-oneshot/<YYYY-MM-DD>/. The CURRENT sitting is the newest dated folder (even an empty one: it is the sitting that has begun), else the flat folder. Nothing is moved.
// Used by ai-oneshot.mjs (lock, save, count), ai-ask-engine.mjs (asked.json) and lib-pipeline.mjs (the {sitting} placeholder of the evidence paths).
import fs from "node:fs";
import path from "node:path";

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
// the newest dated folder's name, or null when the sitting is the flat one
export function sittingName(pewp, io = fs) {
  const base = path.join(pewp, "captures", "ai-oneshot");
  let days = [];
  try { if (io.existsSync(base)) days = io.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory() && DAY.test(e.name)).map((e) => e.name).sort(); } catch { days = []; }
  return days.length ? days[days.length - 1] : null;
}
// the folder of the current sitting
export const sittingDir = (pewp, io = fs) => path.join(pewp, "captures", "ai-oneshot", sittingName(pewp, io) || "");
// the {sitting} path segment: the dated folder's name, or "." for the flat sitting
export const sittingToken = (pewp, io = fs) => sittingName(pewp, io) || ".";
