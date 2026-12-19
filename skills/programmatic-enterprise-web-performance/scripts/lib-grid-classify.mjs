// lib-grid-classify.mjs — the in-loop vision classifier for the grid solver. Spawns a headless `claude -p` that READS
// the grid screenshot and returns which tiles match. Authenticated by the terminal login (no API key). Sonnet 5.5 by
// default: a bounded perception job, fast and cheap. Returns { tiles:number[], action:'verify'|'skip'|'none' }.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Pull the challenge target ("cars", "a bus", "motorcycles") from the prompt, best-effort; the model also sees the
// full prompt, so exactness here is not load-bearing.
export function targetOf(prompt) {
  const m = String(prompt || "").match(/with\s+(.+?)(?:\s+click|\s+if|\s+once|\s*$)/i) || String(prompt || "").match(/all\s+(?:images|squares)\s+(?:with\s+)?(.+?)(?:\s+click|\s+if|\s*$)/i);
  return m ? m[1].trim() : "the requested object";
}

export function parseVerdict(stdout) {
  const text = String(stdout || "");
  // last JSON object on any line
  const matches = text.match(/\{[^{}]*"tiles"[^{}]*\}/g);
  if (!matches || !matches.length) return null;
  try {
    const j = JSON.parse(matches[matches.length - 1]);
    const tiles = Array.isArray(j.tiles) ? j.tiles.filter((n) => Number.isInteger(n) && n >= 0) : [];
    const action = j.action === "skip" || j.action === "none" ? j.action : "verify";
    return { tiles, action };
  } catch { return null; }
}

export function buildPrompt(file, prompt, grid) {
  const n = grid === "4x4" ? 16 : 9;
  const t = targetOf(prompt);
  return [
    `Look at the reCAPTCHA image at this path and use your Read tool to open it: ${file}`,
    `It shows a ${grid} grid of ${n} photo tiles below a blue instruction banner.`,
    `Number the tiles 0-based, left-to-right then top-to-bottom (row-major): top row 0,1,2; next row 3,4,5; and so on.`,
    `The instruction is: "${prompt}".`,
    `Decide which tiles clearly contain ${t}. Include a tile if any visible part of ${t} is in it.`,
    `Reply with ONLY one line of JSON and nothing else: {"tiles":[matching indices],"action":"verify"}.`,
    `If NO tile contains ${t}, reply exactly {"tiles":[],"action":"skip"}.`,
  ].join("\n");
}

export function makeVisionClassify({ model = "claude-haiku-5-5", tmpDir = os.tmpdir(), timeoutMs = 90000, log, extraArgs = ["--strict-mcp-config"] } = {}) {
  return async function classify(png, prompt, grid) {
    const file = path.join(tmpDir, `grid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
    fs.writeFileSync(file, png);
    try {
      const ask = buildPrompt(file, prompt, grid);
      const r = spawnSync("claude", ["-p", "--model", model, "--allowedTools", "Read", ...extraArgs], { input: ask, encoding: "utf8", timeout: timeoutMs, shell: true, maxBuffer: 8 * 1024 * 1024 });
      if (log) log(`classify rc=${r.status} err=${(r.stderr || "").slice(0, 120)}`);
      const v = parseVerdict(r.stdout);
      return v || { tiles: [], action: "none" };
    } finally {
      try { fs.unlinkSync(file); } catch {}
    }
  };
}
