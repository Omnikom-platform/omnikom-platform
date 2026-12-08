// gather-agent.mjs: the board's gather button (CLIENT-BOARD-GATHER). A plain program: it runs the row's fixedBy steps in order, one gate call each, and starts no model.
// Each step is node + the gate path + client + family + step, by an argv array, never a shell, in a scratch folder outside the repo, without a model login in the environment.
// It stops at the first AT FLOOR or BLOCKED line. Its state file holds the gate's own JSON line fields only: never a step's output.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readClient } from "./board.mjs";
import { readJson } from "./lib-board.mjs";
import { gatherFiles, readStatus, REASONS, familySteps } from "./gather-gate.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const STEP_TIMEOUT_MS = 300000;

const writeState = (skillDir, client, o) => { const f = gatherFiles(skillDir, client); fs.mkdirSync(f.dir, { recursive: true }); fs.writeFileSync(f.state, JSON.stringify(o)); };
const lastLine = (skillDir, client) => readStatus(skillDir, client).log.at(-1) ?? null;

// runs one step and returns the gate's last stdout line as an object, or null on any error
export async function defaultRunStep({ client, family, step, gatePath, spawnFn = spawn }) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "gather-step-"));
  const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  try {
    const child = spawnFn(process.execPath, [gatePath, client, family, step], { cwd: scratch, env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    await new Promise((res) => {
      const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } res(); }, STEP_TIMEOUT_MS);
      const done = () => { clearTimeout(timer); res(); };
      child.on("close", done); child.on("error", done);
    });
    const last = out.split("\n").map((l) => l.trim()).filter(Boolean).at(-1);
    return last ? JSON.parse(last) : null;
  } catch { return null; } finally { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* left */ } }
}

export async function runGather({ host, client, family, skillDir, clientsDir, gatePath = path.join(here, "gather-gate.mjs").replace(/\\/g, "/"), runStep, spawnFn = spawn }) {
  const run = runStep ?? ((a) => defaultRunStep({ ...a, spawnFn }));
  const contract = readJson(path.join(skillDir, "client-board-contract.json")) ?? readJson(path.join(here, "client-board-contract.json"));
  const row = readClient({ skillDir, clientsDir, host, contract }).cov.rows.find((r) => r.id === family);
  const f = gatherFiles(skillDir, client), startedAt = new Date().toISOString();
  fs.mkdirSync(f.dir, { recursive: true }); fs.rmSync(f.log, { force: true });
  const st = { client, host, family, status: "running", reason: null, startedAt, endedAt: null };
  writeState(skillDir, client, st);
  let fam; try { fam = familySteps(family, { skillDir }); } catch { fam = null; }
  const ids = fam?.own ?? [];
  for (const step of ids) {
    const line = await run({ client, family, step, gatePath });
    if (line?.state === "AT FLOOR" || line?.state === "BLOCKED") break;
  }
  const last = lastLine(skillDir, client);
  const end = fam === null ? { status: "blocked", reason: REASONS.drift } : last?.state === "AT FLOOR" ? { status: "at floor", reason: null } : last?.state === "BLOCKED" ? { status: "blocked", reason: last.reason ?? null } : last ? { status: "blocked", reason: REASONS.belowFloor } : { status: "blocked", reason: REASONS.noResult };
  Object.assign(st, end, { endedAt: new Date().toISOString() }); writeState(skillDir, client, st);
  return end;
}
