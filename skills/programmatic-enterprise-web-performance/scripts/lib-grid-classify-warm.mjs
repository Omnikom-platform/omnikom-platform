// lib-grid-classify-warm.mjs — a PERSISTENT classifier: one `claude` streaming session reused across rounds, so the
// ~15s cold-start is paid ONCE and each subsequent round costs only inference (~3-5s). This is what lets a dynamic
// multi-round grid finish inside the ~2-min token. Authenticated by the terminal login (no API key). Haiku 5.5.
//
// startWarmClassifier(opts) -> { classify(png, prompt, grid) -> {tiles,action}, close() }
// Transport: claude -p --input-format stream-json --output-format stream-json. We write one user turn per round and
// read events until that turn's {"type":"result"} arrives, then parse the verdict from its text.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { buildPrompt, parseVerdict } from "./lib-grid-classify.mjs";

export function startWarmClassifier({ model = "claude-haiku-5-5", tmpDir = os.tmpdir(), extraArgs = ["--strict-mcp-config"], perTurnMs = 45000, log } = {}) {
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", model, "--allowedTools", "Read", ...extraArgs];
  const child = spawn("claude", args, { shell: true, stdio: ["pipe", "pipe", "pipe"] });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");

  let buf = "";
  let waiter = null; // { resolve, done:false }
  const flush = (line) => {
    let ev; try { ev = JSON.parse(line); } catch { return; }
    if (log) log(`ev ${ev.type}${ev.subtype ? "/" + ev.subtype : ""}`);
    if (ev.type === "result" && waiter && !waiter.done) {
      waiter.done = true;
      const text = typeof ev.result === "string" ? ev.result : "";
      waiter.resolve(parseVerdict(text) || { tiles: [], action: "none" });
    }
  };
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) flush(line); } });
  child.stderr.on("data", (d) => { if (log) log(`stderr ${String(d).slice(0, 120)}`); });

  let closed = false;
  child.on("exit", (code) => { closed = true; if (waiter && !waiter.done) { waiter.done = true; waiter.resolve({ tiles: [], action: "none", _exit: code }); } });

  function send(text) {
    const msg = { type: "user", message: { role: "user", content: [{ type: "text", text }] } };
    child.stdin.write(JSON.stringify(msg) + "\n");
  }

  async function classify(png, prompt, grid) {
    if (closed) return { tiles: [], action: "none", _closed: true };
    const file = path.join(tmpDir, `grid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
    fs.writeFileSync(file, png);
    try {
      const p = new Promise((resolve) => {
        waiter = { resolve, done: false };
        const to = setTimeout(() => { if (waiter && !waiter.done) { waiter.done = true; resolve({ tiles: [], action: "none", _timeout: true }); } }, perTurnMs);
        const orig = waiter.resolve; waiter.resolve = (v) => { clearTimeout(to); orig(v); };
      });
      send(buildPrompt(file, prompt, grid));
      return await p;
    } finally { try { fs.unlinkSync(file); } catch {} }
  }

  function close() { try { child.stdin.end(); } catch {} try { child.kill(); } catch {} }
  return { classify, close };
}
