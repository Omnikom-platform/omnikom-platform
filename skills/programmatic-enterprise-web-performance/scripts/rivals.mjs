// The rivals step's runner (the step's mark names it: runsClaude.runner "rivals"; tools/omnikom-cli/lib/seo-run.mjs maps the name to this file).
// Same contract as phrases-check.mjs runClaudeStep: -> { state: "RUN" | "BLOCKED" | "WAITING", line }; every failure is BLOCKED with its line and nothing is written.
// A Claude session with the playbook proposes the rivals; the answer is checked for its shape and for the business itself; research/competitors-candidates.json is written
// in the shape competitors-discover.mjs reads. rivals-check.mjs then checks every row against a fetched page.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { whichExe } from "./lib-freshness.mjs";
import { readModels } from "./lib-pipeline.mjs";
import { FENCE_START, FENCE_END, DATA_RULE, claudeArgs } from "./phrases-check.mjs";
import { PLATFORMS, KINDS } from "./competitors-discover.mjs";

const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const jwrite = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1) + "\n"); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const firstLine = (s) => String(s ?? "").split(/\r?\n/).map((x) => x.trim()).find(Boolean)?.slice(0, 200) ?? "";
const blocked = (what, unblocks) => ({ state: "BLOCKED", line: "BLOCKED: " + what + " | unblocks: " + unblocks });
const host = (d) => String(d ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0];
const nameKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const escapeFence = (s) => String(s).split(FENCE_END).join("BUSINESS-DATA>> >");

// names found in the Maps pack results the step before wrote (title or name fields, at most 20)
function mapsPack(pewp) {
  const dir = path.join(pewp, "captures", "local", "grid"), names = [];
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /__.*\.json$/.test(f)).sort(); } catch { /* none */ }
  const walk = (v, d) => { if (names.length >= 20 || d > 4 || !v || typeof v !== "object") return; for (const [k, x] of Object.entries(v)) { if ((k === "title" || k === "name") && typeof x === "string" && x.length < 80 && !names.includes(x)) names.push(x); else walk(x, d + 1); } };
  for (const f of files) { walk(jread(path.join(dir, f)), 0); if (names.length >= 20) break; }
  return names;
}

export function buildPrompt(playbook, business, position, pack) {
  const data = { name: business.name ?? null, domain: business.domain ?? null, offer: business.offer ?? null, description: business.description ?? null, serviceArea: business.serviceArea ?? [], locations: business.rankTracking?.locations ?? [], market: business.market ?? null, position: position ?? null, mapsPack: pack };
  return playbook.trimEnd() + "\n\n" + FENCE_START + "\n" + escapeFence(JSON.stringify(data, null, 1)) + "\n" + FENCE_END + "\n";
}

// the business itself is never its own rival: by domain or by name
export const isSelf = (row, business) => (row.domain && business.domain && host(row.domain) === host(business.domain)) || (business.name && nameKey(row.name) === nameKey(business.name));

export function parseAnswer(text, business) {
  let obj = null;
  const t = String(text);
  for (const c of [t.trim(), (/\u0060\u0060\u0060(?:json)?\s*([\s\S]*?)\u0060\u0060\u0060/.exec(t) || [])[1], t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)]) { if (!c) continue; try { const j = JSON.parse(c); if (j && typeof j === "object") { obj = j; break; } } catch { /* next */ } }
  if (!obj) return { reason: "no JSON in the result" };
  const list = Array.isArray(obj) ? obj : obj.rows;
  if (!Array.isArray(list)) return { reason: "the JSON has no rows list" };
  if (list.length < 1 || list.length > 40) return { reason: "the list holds " + list.length + " rows; it must hold 1 to 40" };
  const rows = [];
  for (const [i, r] of list.entries()) {
    const at = "row " + (i + 1);
    if (!r || typeof r !== "object" || Array.isArray(r)) return { reason: at + " is not an object" };
    if (typeof r.name !== "string" || !r.name.trim()) return { reason: at + " has no name" };
    if (!(typeof r.domain === "string" && r.domain.trim()) && !(typeof r.handle === "string" && r.handle.trim())) return { reason: at + " has no domain and no handle" };
    if (!PLATFORMS.includes(r.platform)) return { reason: at + ": platform must be one of " + PLATFORMS.join(", ") };
    if (!KINDS.includes(r.kind)) return { reason: at + ": kind must be one of " + KINDS.join(", ") };
    if (typeof r.evidenceUrl !== "string" || !/^https?:\/\/\S+$/i.test(r.evidenceUrl.trim())) return { reason: at + " has no evidence page URL" };
    if (!Number.isInteger(r.closeness) || r.closeness < 1 || r.closeness > 5) return { reason: at + ": closeness must be a whole number 1 to 5" };
    if (isSelf(r, business)) return { reason: at + " (" + r.name.trim() + ") is the business itself" };
    rows.push({ name: r.name.trim(), domain: r.domain ? String(r.domain).trim() : null, handle: r.handle ? String(r.handle).trim() : null, platform: r.platform, kind: r.kind, evidenceUrl: r.evidenceUrl.trim(), closeness: r.closeness, note: typeof r.note === "string" ? r.note.trim().slice(0, 200) : "" });
  }
  return { rows };
}

export async function runClaudeStep({ mark, skillDir, pewp, env = process.env, timeoutMs, kill, now = () => Date.now() }) {
  const rdir = path.join(pewp, "research"), pdir = path.join(rdir, "rivals"), lockFile = path.join(pdir, ".session.lock");
  let playbook;
  try { playbook = fs.readFileSync(path.join(skillDir, mark.playbook), "utf8"); } catch { return blocked("the playbook " + mark.playbook + " is not readable", "put the playbook there"); }
  if (!playbook.includes(DATA_RULE)) return blocked("the playbook " + mark.playbook + " lacks its rule line (\"" + DATA_RULE + "\")", "put the rule line back into the playbook");
  const model = readModels(skillDir)?.[mark.modelKey];
  if (typeof model !== "string" || !model) return blocked("schemas/models.json has no model for " + mark.modelKey, "add the key to schemas/models.json");
  const business = jread(path.join(pewp, "approved", "business.json"));
  if (!business) return blocked("approved/business.json is not readable", "run the steps that write it");
  const held0 = jread(lockFile), held = held0 && Number.isInteger(held0.pid) && alive(held0.pid);
  if (held) return { state: "WAITING", line: "a Claude session is running, pid " + held0.pid };
  fs.mkdirSync(pdir, { recursive: true });
  jwrite(lockFile, { pid: process.pid, startedAt: new Date(now()).toISOString() });
  const release = () => { try { fs.rmSync(lockFile, { force: true, maxRetries: 0 }); } catch { /* the next run takes a dead lock over */ } };
  try {
    const args = claudeArgs(model), cmd = env.PEWP_CLAUDE_CMD;
    let argv;
    if (cmd) argv = fs.existsSync(cmd) ? [process.execPath, cmd, ...args] : null;
    else { const exe = whichExe("claude"); argv = exe ? [exe, ...args] : null; }
    const notFound = () => blocked("claude command not found", "install Claude Code and make sure \"claude\" runs in a terminal");
    if (!argv) return notFound();
    const childEnv = { ...env, CLAUDE_SYNC_SKIP: "1", CLAUDE_LEARN_SKIP: "1" };
    const prompt = buildPrompt(playbook, business, jread(path.join(pewp, "position.json")), mapsPack(pewp));
    const t0 = now();
    const r = await new Promise((resolve) => {
      let out = "", err = "", timedOut = false, done = false, spawnError = null, child, timer = null;
      const end = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err, timedOut, spawnError }); };
      try { child = spawn(argv[0], argv.slice(1), { cwd: pdir, env: childEnv, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" }); } catch (e) { spawnError = e; end(null); return; }
      jwrite(lockFile, { pid: child.pid, startedAt: new Date(now()).toISOString() });
      child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
      child.stdin.on("error", () => { /* the child ended before it read the prompt */ });
      child.stdin.end(prompt);
      child.on("error", (e) => { spawnError = e; end(null); });
      child.on("close", (code) => end(code));
      timer = setTimeout(() => { timedOut = true; kill(child.pid); setTimeout(() => end(null), 5000); }, timeoutMs);
    });
    if (r.spawnError) return r.spawnError.code === "ENOENT" ? notFound() : blocked("claude could not be started (" + firstLine(r.spawnError.message) + ")", "check that \"claude\" runs in a terminal");
    let cli = null; try { cli = JSON.parse(r.out); } catch { /* not JSON */ }
    jwrite(path.join(pdir, "run.json"), { model, seconds: Math.round((now() - t0) / 1000), exitCode: r.code, timedOut: r.timedOut, usage: cli?.usage ?? null, total_cost_usd: typeof cli?.total_cost_usd === "number" ? cli.total_cost_usd : null, at: new Date(now()).toISOString() });
    if (r.timedOut) { const min = Math.round((timeoutMs / 60000) * 100) / 100; return blocked("timed out after " + min + " min (the process tree was stopped)", "run the step again; raise the step's timeoutMinutes if it repeats"); }
    const said = firstLine((cli && typeof cli.result === "string" ? cli.result : "") || r.err || r.out);
    if (r.code !== 0 || (cli && cli.is_error === true)) {
      if (/not logged in|please run \/login|log in|login|sign in|authenticat|invalid api key/i.test(said + " " + r.err)) return blocked("claude not signed in: " + said, "sign in once with claude in a terminal (run /login)");
      if (/rate.?limit|usage limit|too many requests|429|overloaded/i.test(said + " " + r.err)) return blocked("rate limited: " + said, "run the step again later");
      return blocked("answer not usable: claude ended with code " + r.code + (said ? ": " + said : ""), "run the step again; if it repeats read research/rivals/run.json");
    }
    if (!cli || typeof cli.result !== "string") return blocked("answer not usable: the CLI printed no result text", "run the step again");
    const a = parseAnswer(cli.result, business);
    if (a.reason) return blocked("answer not usable: " + a.reason, "run the step again; approve-competitors stays blocked until a list exists");
    jwrite(path.join(rdir, "competitors-candidates.json"), { by: "claude", model, playbook: path.basename(mark.playbook), at: new Date(now()).toISOString(), rows: a.rows });
    return { state: "RUN", line: "RIVALS OK: " + a.rows.length + " rivals proposed by claude (" + model + "); rivals-check checks each against its page" };
  } finally { release(); }
}
