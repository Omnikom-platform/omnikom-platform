// gather-agent.mjs: one Sonnet agent per press (CLIENT-BOARD-GATHER). It starts claude -p with the prompt on STDIN, by an argv array, never a shell,
// and with EXPLICIT isolation flags: dontAsk, the Bash tool only, an allow-list that holds the gate command alone, no MCP server, the narrowest
// setting sources, no session file. Never --bare (it allows an API key only; we use the CLI login), never a skip-permissions flag. The agent's working
// folder is a scratch folder outside the repo, and ANTHROPIC_API_KEY is not passed on. UNPROVEN-OFF: the user's own CLAUDE.md may still load (instructions only).
// Its state file holds the gate's own JSON line fields, the turns and the spend: never the agent's words and never a step's output.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readClient } from "./board.mjs";
import { readJson } from "./lib-board.mjs";
import { gatherFiles, readStatus, REASONS, MAX_CALLS } from "./gather-gate.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_TURNS = 40;

export function agentArgv({ gatePath, maxTurns = MAX_TURNS }) {
  return ["-p", "--model", "sonnet", "--permission-mode", "dontAsk", "--tools", "Bash", "--allowedTools", 'Bash(node "' + gatePath + '":*)',
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "", "--max-turns", String(maxTurns), "--no-session-persistence", "--no-chrome", "--disable-slash-commands", "--max-budget-usd", "1",
    "--settings", JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: 'node "' + gatePath + '" --pretool || exit 2' }] }] } }),
    "--output-format", "stream-json", "--verbose"];
}

export function buildPrompt({ row, client, family, gatePath }) {
  const lo = row.score?.lowest, need = lo ? (lo.per === "service" ? lo.atFloor + " of " + lo.services + " services at floor" : lo.have + " of " + (lo.floor ?? "every one found")) : "nothing collected yet";
  return [
    "You collect one family of audit data for the client " + client + ": " + row.family + " (id " + family + ").",
    "What is needed: " + row.count,
    "The floor: " + row.floor,
    "Now: " + (lo ? lo.label + ", " + need : need),
    "The steps that collect it (ids): " + (row.fixedBy ?? []).join(", ") + ".",
    'Your only command is: node "' + gatePath + '" ' + client + " " + family + " <step-id>   (keep the quotes around the path)",
    "It runs one step and prints one JSON line {family, step, exit, have, floor, state, reason}. Run the steps in the order listed, one per call, and read each line.",
    "Stop when a line says state AT FLOOR or state BLOCKED, or when every step has run once. Then answer in one short sentence.",
    "Rules: never retry a step. Never run any other command, read any other file or ask for one. Never ask for a key or a password. At most " + MAX_CALLS + " calls.",
  ].join("\n");
}

const writeState = (skillDir, client, o) => { const f = gatherFiles(skillDir, client); fs.mkdirSync(f.dir, { recursive: true }); fs.writeFileSync(f.state, JSON.stringify(o)); };
const lastLine = (skillDir, client) => readStatus(skillDir, client).log.at(-1) ?? null;

export async function runGather({ host, client, family, skillDir, clientsDir, gatePath = path.join(here, "gather-gate.mjs").replace(/\\/g, "/"), spawnFn = spawn, claudeBin = "claude" }) {
  const contract = readJson(path.join(skillDir, "client-board-contract.json")) ?? readJson(path.join(here, "client-board-contract.json"));
  const row = readClient({ skillDir, clientsDir, host, contract }).cov.rows.find((r) => r.id === family);
  const f = gatherFiles(skillDir, client), startedAt = new Date().toISOString();
  fs.mkdirSync(f.dir, { recursive: true }); fs.rmSync(f.log, { force: true });
  const st = { client, host, family, status: "running", reason: null, startedAt, endedAt: null, turns: 0, costUsd: 0 };
  writeState(skillDir, client, st);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "gather-agent-"));
  const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  const child = spawnFn(claudeBin, agentArgv({ gatePath }), { cwd: scratch, env, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const keep = (ev) => { if (ev?.type === "result") { if (Number.isFinite(ev.num_turns)) st.turns = ev.num_turns; if (Number.isFinite(ev.total_cost_usd)) st.costUsd = ev.total_cost_usd; } };
  let buf = "", stopped = false;
  const terminal = () => { const l = lastLine(skillDir, client); return l && (l.state === "AT FLOOR" || l.state === "BLOCKED"); };
  const check = () => { if (!stopped && terminal()) { stopped = true; try { child.kill(); } catch { /* gone */ } } };
  child.stdout.on("data", (d) => { buf += d; const lines = buf.split("\n"); buf = lines.pop(); for (const l of lines) { try { keep(JSON.parse(l)); } catch { /* not json */ } } check(); });
  const timer = setInterval(check, 500);
  const closed = new Promise((res) => { child.on("close", res); child.on("error", res); });
  child.stdin.end(buildPrompt({ row, client, family, gatePath }));
  await closed; clearInterval(timer);
  if (buf) { try { keep(JSON.parse(buf)); } catch { /* not json */ } }
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* left */ }
  const last = lastLine(skillDir, client);
  const end = last?.state === "AT FLOOR" ? { status: "at floor", reason: null } : last?.state === "BLOCKED" ? { status: "blocked", reason: last.reason ?? null } : last ? { status: "blocked", reason: REASONS.belowFloor } : { status: "blocked", reason: REASONS.noResult };
  Object.assign(st, end, { endedAt: new Date().toISOString() }); writeState(skillDir, client, st);
  return end;
}
