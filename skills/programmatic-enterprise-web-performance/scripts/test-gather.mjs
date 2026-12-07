// Usage: node test-gather.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the Gather button (CLIENT-BOARD-GATHER): POST /gather (Host, Origin, token, 409), the gate (strict arguments, closure, re-count,
// BLOCKED causes, cap, no raw output), the agent launcher (stdin prompt, explicit isolation flags) and the contract's gather rows.
// A FAKE start script and a FAKE agent stand in for the runner and for claude: nothing reaches the network or a model.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FX = path.join(here, "board-fixtures");
const SECRET = "SECRET123";
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());

const req = (port, { method = "GET", p = "/", headers = {}, body } = {}) => new Promise((res) => {
  const q = http.request({ host: "127.0.0.1", port, method, path: p, headers, timeout: 5000 }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => res({ status: r.statusCode, body: b })); });
  q.on("error", (e) => res({ status: 0, body: "", error: e.code })); q.on("timeout", () => { q.destroy(); res({ status: 0, body: "", error: "timeout" }); });
  if (body !== undefined) q.write(body); q.end();
});
const treeHash = (d) => { const h = crypto.createHash("sha1"); const w = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(x, e.name); if (e.isDirectory()) w(p); else h.update(p + fs.statSync(p).size); } }; w(d); return h.digest("hex"); };

// a world: a skill folder with one client (fixture-one.example, clients/fixture-one) and a fake start script that obeys fake.json
function world(tmp, name, edit, opt = {}) {
  const root = path.join(tmp, name, "skill"), clients = path.join(tmp, name, "clients"), pewp = path.join(root, "site-checks", "fixture-one.example", ".pewp");
  fs.cpSync(path.join(FX, "vtv-shape", "pewp"), pewp, { recursive: true });
  fs.mkdirSync(path.join(clients, "fixture-one"), { recursive: true }); fs.writeFileSync(path.join(clients, "fixture-one", "profile.md"), "# Fixture Co One\n");
  const pjw = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")); if (opt.pipeline) opt.pipeline(pjw); W(path.join(root, "pipeline.json"), pjw);
  // the runner's own state: every step done, except the ones a case names (the gate reads it before it spawns anything)
  W(path.join(pewp, "state.json"), { start: { mode: "audit-live", targets: ["https://www.fixture-one.example/"] }, stages: Object.fromEntries(pjw.steps.filter((s) => !(opt.undone ?? []).includes(s.id)).map((s) => [s.id, { doneAt: "2026-12-01T00:00:00.000Z" }])) });
  const contract = JSON.parse(fs.readFileSync(path.join(scriptsDir, "client-board-contract.json"), "utf8")); if (edit) edit(contract);
  W(path.join(root, "client-board-contract.json"), contract);
  W(path.join(pewp, "seo-run.json"), { steps: [{ id: "doctor", state: "RUN" }] });
  const fake = path.join(tmp, name, "fake-start.mjs"), cfg = path.join(tmp, name, "fake.json"), log = path.join(tmp, name, "fake.log");
  fs.writeFileSync(cfg, JSON.stringify({ exit: 0, writes: [], pewp, log }));
  fs.writeFileSync(fake, 'import fs from "node:fs"; import path from "node:path";\nconst c = JSON.parse(fs.readFileSync(process.env.FAKE_CFG, "utf8"));\nfs.appendFileSync(c.log, JSON.stringify(process.argv.slice(2)) + "\\n");\nconsole.log("calling https://x/?key=SECRET123"); console.error("key=SECRET123");\nfor (const w of c.writes) { if (w.json?.start?.updatedAt === "@now") w.json.start.updatedAt = new Date().toISOString(); fs.mkdirSync(path.dirname(path.join(c.pewp, w.file)), { recursive: true }); fs.writeFileSync(path.join(c.pewp, w.file), JSON.stringify(w.json)); }\nprocess.exit(c.exit);\n');
  const set = (o) => fs.writeFileSync(cfg, JSON.stringify({ exit: 0, writes: [], pewp, log, ...o }));
  return { root, clients, pewp, fake, cfg, log, set, host: "fixture-one.example", client: "fixture-one", calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) };
}
const PSI = { pages: [{ url: "https://fixture-one.example/", strategy: "mobile", performance: 80, medianOf: 3 }, { url: "https://fixture-one.example/", strategy: "desktop", performance: 90, medianOf: 3 }] };

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("gather-");
  const closers = [];
  try {
    let gate, agent;
    try { gate = await imp(dir, "gather-gate.mjs"); agent = await imp(dir, "gather-agent.mjs"); } catch (e) { check("1: gather-gate.mjs and gather-agent.mjs load", false, e.message); return results; }
    const contractPath = path.join(dir, "client-board-contract.json"), contract = JSON.parse(fs.readFileSync(contractPath, "utf8"));
    const pj = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8"));
    const liveIds = contract.rows.filter((r) => r.gather?.live === true).map((r) => r.id).sort().join(",");

    // ---- 2 the contract: one gather fact per row, from the contract only
    check("2a: every one of the 14 rows has gather {live:true} or {live:false, reason}", contract.rows.length === 14 && contract.rows.every((r) => r.gather && (r.gather.live === true || (r.gather.live === false && typeof r.gather.reason === "string" && r.gather.reason.length > 8))), JSON.stringify(contract.rows.map((r) => r.gather)));
    check("2b: exactly speed, ai, maps, bing and reviews are live", liveIds === "ai,bing,maps,reviews,speed", liveIds);
    const reason = (id) => contract.rows.find((r) => r.id === id)?.gather?.reason;
    check("2c: the disabled reasons are the head's words", ["demand", "ads", "index", "social"].every((i) => reason(i) === "needs capture-collect for one family (OMNIFRAME)") && reason("serp") === "Google waits for S5G" && reason("trends") === "Google waits for S5G" && reason("competitors") === "needs the research chain" && reason("authority") === "needs the research chain" && reason("site-phrases") === "verify has no script", JSON.stringify(contract.rows.map((r) => [r.id, r.gather?.reason])));
    check("2d: the contract names no collector source (one list, one home)", !/collectorFamilies/.test(JSON.stringify(contract)), "");

    // ---- 3 the gate: strict arguments, nothing spawned
    const w = world(tmp, "w3"); process.env.FAKE_CFG = w.cfg;
    const run = (o) => gate.runGate({ client: w.client, family: "speed", step: "psi", skillDir: w.root, clientsDir: w.clients, startScript: w.fake, portOf: async () => 1, ...o });
    const closure = [...gate.closureOf(pj, ["psi", "crux"])].sort().join(",");
    check("3a: the closure of speed is psi, crux and the doctor they depend on, nothing more", closure === "crux,doctor,psi", closure);
    const bad = [["Bad_Slug", "speed", "psi"], ["../x", "speed", "psi"], ["fixture-one ", "speed", "psi"], ["nofolder", "speed", "psi"], ["fixture-one", "nonsense", "psi"], ["fixture-one", "speed", "ai-ask"], ["fixture-one", "speed", "nope"], ["fixture-one", "speed", "psi;calc"], ["fixture-one", "serp", "capture-collect"]];
    const refusals = []; const slugMsgs = [];
    for (const [client, family, step] of bad) { const r = await run({ client, family, step }); refusals.push([client, family, step, r.code]); if (/^(Bad_Slug|\.\.\/x|fixture-one )$/.test(client)) slugMsgs.push(r.error); }
    check("3b: a bad slug, an unknown folder, family or step, a step outside the closure and a disabled family all give exit 2", refusals.every((r) => r[3] === 2), JSON.stringify(refusals));
    check("3b2: a name that is not a plain slug is refused as such, before any folder is looked at", slugMsgs.length === 3 && slugMsgs.every((m) => /slug/.test(m)), JSON.stringify(slugMsgs));
    check("3c: nothing was spawned for any of them", w.calls().length === 0, JSON.stringify(w.calls()));
    const cli = (args) => spawnSync(process.execPath, [path.join(dir, "gather-gate.mjs"), ...args], { encoding: "utf8", timeout: 30000 });
    const c1 = cli(["Bad_Slug", "speed", "psi"]), c2 = cli(["vtv", "speed"]), c3 = cli(["vtv", "nonsense", "psi"]);
    check("3d: the command line itself: a bad slug, a missing argument and a bad family exit 2", c1.status === 2 && c2.status === 2 && c3.status === 2, JSON.stringify([c1.status, c2.status, c3.status, c1.stderr.slice(0, 200)]));
    const srcGate = fs.readFileSync(path.join(dir, "gather-gate.mjs"), "utf8");
    check("3e: the gate spawns by an argv array and never through a shell", /shell:\s*false/.test(srcGate) && !/shell:\s*true/.test(srcGate) && !/\bexec(Sync)?\(/.test(srcGate), "");

    // ---- 4 a step runs through the runner; the count is read again
    let seen = null; const spy = (cmd, args, opts) => { seen = { cmd, args, opts }; return spawn(cmd, args, opts); };
    const readRow = (await import(pathToFileURL(path.join(dir, "board.mjs")).href + "?" + Math.random())).readClient, speedRow = () => readRow({ skillDir: w.root, clientsDir: w.clients, host: w.host, contract: JSON.parse(fs.readFileSync(path.join(w.root, "client-board-contract.json"), "utf8")) }).cov.rows.find((r) => r.id === "speed");
    const before = speedRow();
    w.set({ writes: [{ file: "psi/2026-12-01.json", json: PSI }] });
    const r4 = await run({ spawnFn: spy });
    check("4a: the step runs by node, start.mjs --stage <id> --go, with an argv array, no shell, output not inherited", r4.code === 0 && seen && seen.cmd === process.execPath && Array.isArray(seen.args) && seen.args.includes("--stage") && seen.args[seen.args.indexOf("--stage") + 1] === "psi" && seen.args.includes("--go") && seen.args.includes("--client") && seen.opts.shell !== true && !seen.opts.stdio.includes("inherit") && !seen.opts.stdio.includes("pipe"), JSON.stringify([r4.code, r4.error, seen && seen.args, seen && seen.opts]));
    const l4 = r4.line || {};
    check("4b: it prints one JSON line {family, step, exit, have, floor, state} from a fresh count: the count moved", l4.family === "speed" && l4.step === "psi" && l4.exit === 0 && "have" in l4 && "floor" in l4 && typeof l4.state === "string" && before.state === "NOT COLLECTED" && speedRow().state !== "NOT COLLECTED" && l4.state === "GAP" && l4.have === speedRow().score.lowest.have && l4.floor === speedRow().score.lowest.floor, JSON.stringify([before.state, speedRow().state, speedRow().score.lowest, l4]));
    w.set({ writes: [{ file: "crux/2026-12-01.json", json: { rows: [{ scope: "origin", formFactor: "PHONE" }] } }] }); const r4b = await run({ step: "crux" });
    check("4c: each call counts again: the second call sees the CrUX file the first did not have, and ends AT FLOOR", r4b.code === 0 && r4b.line?.step === "crux" && l4.state === "GAP" && r4b.line.state === "AT FLOOR", JSON.stringify([l4, r4b]));
    check("4d: the runner's own checks are not repeated: the gate passes no pace, lock or timeout flag", !/--stage-timeout|--gap-ms|heavy\.mjs|browser\.lock/.test(srcGate), "");

    // ---- 5 BLOCKED, 4 causes and the two guards; never a retry
    const wb = world(tmp, "wb"); process.env.FAKE_CFG = wb.cfg;
    const runb = (o) => gate.runGate({ client: wb.client, family: "speed", step: "psi", skillDir: wb.root, clientsDir: wb.clients, startScript: wb.fake, portOf: async () => 1, ...o });
    wb.set({ exit: 3 }); const b1 = await runb(); const n1 = wb.calls().length;
    // 5a1-5a9: after an exit 3 the gate reads the runner's own reason from state.json start.{status,stage,message} (a fake runner writes it, then exits 3)
    const bs = (x, start, extra = {}) => { const sf = path.join(x.pewp, "state.json"), cur = JSON.parse(fs.readFileSync(sf, "utf8")); x.set({ exit: 3, writes: [{ file: "state.json", json: { ...cur, ...extra, start: { ...cur.start, updatedAt: "@now", ...start } } }] }); };
    const rb3 = async (start, o = {}) => { fs.rmSync(wb.log, { force: true }); bs(wb, start); const r = await runb(o); return r; };
    const lineOk = (r, state, re) => r.line?.state === state && r.line?.exit === 3 && re.test(r.line?.reason ?? "");
    const x1 = await rb3({ status: "adopt-refused", stage: "psi", message: "cannot adopt psi: input newer" });
    check("5a1: an adopt refusal gives BLOCKED 'runner refused to adopt: <stage>: <message>', one spawn, no retry", lineOk(x1, "BLOCKED", /^runner refused to adopt: psi: cannot adopt psi: input newer$/) && wb.calls().length === 1, JSON.stringify([x1.line, wb.calls().length]));
    const x2 = await rb3({ status: "waiting-for-dependency", stage: "psi", message: "doctor" }), x2b = await rb3({ status: "waiting-for-dependency", stage: "psi", message: "not-a-step" });
    check("5a2: waiting-for-dependency gives NEEDS <dep> inside the closure, and BLOCKED 'run the audit first' for one outside it", x2.line?.state === "NEEDS" && x2.line?.step === "doctor" && x2.line?.reason === gate.REASONS.needsStep && x2b.line?.state === "BLOCKED" && x2b.line?.reason === gate.REASONS.runFirst, JSON.stringify([x2.line, x2b.line]));
    const x3 = await rb3({ status: "needs-approval", stage: "psi", message: "plan-ok" }), x3b = await rb3({ status: "needs-approval", stage: "psi", message: "plan-ok | unblocks: the owner records --ack plan-ok" });
    check("5a3: plan-ok gives BLOCKED 'needs a person: plan-ok', and the unblock text only when the message carries 'unblocks:'", lineOk(x3, "BLOCKED", /^needs a person: plan-ok$/) && lineOk(x3b, "BLOCKED", /^needs a person: plan-ok \| unblocks: the owner records --ack plan-ok$/), JSON.stringify([x3.line, x3b.line]));
    const x4 = await rb3({ status: "needs-input", stage: "psi", message: "the placeholder {client} has no value" });
    check("5a4: needs-input (the command threw) gives BLOCKED 'needs input: <stage>: <message>'", lineOk(x4, "BLOCKED", /^needs input: psi: the placeholder \{client\} has no value$/), JSON.stringify(x4.line));
    const x5 = await rb3({ status: "needs-input", stage: "intake", message: "NEEDS-INPUT stage=intake: 1 question(s)" });
    check("5a5: needs-input (the verdict) gives the same, with the verdict's own message", lineOk(x5, "BLOCKED", /^needs input: intake: NEEDS-INPUT stage=intake: 1 question\(s\)$/), JSON.stringify(x5.line));
    const x6 = await rb3({ status: "needs-approval", stage: "capture-x", message: "capture-x, capture-y" }), x6b = await rb3({ status: "waiting-for-browser", stage: "capture-x", message: "capture-x" }), x6c = await rb3({ status: "waiting-for-agent", stage: "checker", message: "checker" });
    check("5a6: an evidence wait names its stage: needs a person, work browser not open, waiting for an agent step", lineOk(x6, "BLOCKED", /^needs a person: capture-x$/) && lineOk(x6b, "BLOCKED", /^work browser not open: capture-x$/) && lineOk(x6c, "BLOCKED", /^waiting for an agent step: checker$/), JSON.stringify([x6.line, x6b.line, x6c.line]));
    const x7 = await rb3({ status: "", stage: "psi", message: "" }), x7b = await rb3({ status: "running", stage: "psi", message: "" });
    fs.rmSync(wb.log, { force: true }); wb.set({ exit: 3 }); const x7c = await runb();
    check("5a7: exit 3 with an empty status, a status that is no stop, or no new start block gives BLOCKED 'runner exit 3, state.json had no reason: <stage>', never a bare 'step blocked'", [x7, x7b, x7c].every((r) => lineOk(r, "BLOCKED", /^runner exit 3, state\.json had no reason: psi$/)) && !/step blocked/.test(JSON.stringify([x7, x7b, x7c])), JSON.stringify([x7.line, x7b.line, x7c.line]));
    const x8 = await rb3({ status: "needs-input", stage: "psi", message: "see https://x/?key=" + SECRET + " " + "ab ".repeat(300) }), logText8 = fs.readFileSync(gate.gatherFiles(wb.root, wb.client).log, "utf8"), prefix8 = "needs input: psi: ";
    check("5a8: a secret inside start.message never reaches the tile, the status or the log, and the message is cut at 400 characters", x8.line?.state === "BLOCKED" && !JSON.stringify(x8).includes(SECRET) && !logText8.includes(SECRET) && !JSON.stringify(gate.readStatus(wb.root, wb.client)).includes(SECRET) && x8.line.reason.startsWith(prefix8) && x8.line.reason.length === prefix8.length + 400, JSON.stringify([x8.line?.reason?.length, x8.line?.reason?.slice(0, 120)]));
    const h8 = ['{"password":"' + SECRET + '"}', '{"apiKey": "' + SECRET + '"}', "Authorization: Bearer " + SECRET, "Bearer " + SECRET, "token: " + SECRET, "key=" + SECRET].map((m) => gate.hide(m));
    check("5a8b: hide() also hides a JSON-quoted key value and a Bearer token, not only key=value", h8.every((m) => !m.includes(SECRET)) && gate.hide("the sources need one more day") === "the sources need one more day", JSON.stringify(h8));
    const old10 = new Date(Date.now() - 864e5).toISOString(), stale10 = await rb3({ status: "waiting-for-agent", stage: "checker", message: "checker, approve-seeds, capture-social", updatedAt: old10 }), fresh10 = await rb3({ status: "waiting-for-agent", stage: "checker", message: "checker" });
    check("5a10: exit 3 with a start block older than the spawn gives 'runner exit 3, state.json had no reason' plus the stage, never the old status; a fresh block still gives its named reason", lineOk(stale10, "BLOCKED", /^runner exit 3, state\.json had no reason: psi$/) && !/checker|waiting for an agent/.test(JSON.stringify(stale10)) && lineOk(fresh10, "BLOCKED", /^waiting for an agent step: checker$/), JSON.stringify([stale10.line, fresh10.line]));
    const wt = world(tmp, "wt"); process.env.FAKE_CFG = wt.cfg;
    const stT = JSON.parse(fs.readFileSync(path.join(wt.pewp, "state.json"), "utf8")); stT.start = { mode: "migrate", targets: ["https://www.fixture-one.example/deep", "https://other.example/"] }; W(path.join(wt.pewp, "state.json"), stT);
    await gate.runGate({ client: wt.client, family: "speed", step: "psi", skillDir: wt.root, clientsDir: wt.clients, startScript: wt.fake, portOf: async () => 1 });
    const sentT = wt.calls()[0] ?? [], wno = world(tmp, "wno"); process.env.FAKE_CFG = wno.cfg; fs.rmSync(path.join(wno.pewp, "state.json"));
    const rno = await gate.runGate({ client: wno.client, family: "speed", step: "psi", skillDir: wno.root, clientsDir: wno.clients, startScript: wno.fake, portOf: async () => 1 });
    check("5a9: the spawn carries the run's own mode and first target (a www target stays www), never https://<host>/; no state.json gives BLOCKED 'run the audit first'", sentT[0] === "migrate" && sentT[1] === "https://www.fixture-one.example/deep" && rno.line?.state === "BLOCKED" && rno.line?.reason === "run the audit first" && wno.calls().length === 0, JSON.stringify([sentT, rno.line]));
    process.env.FAKE_CFG = wb.cfg;
    wb.set({ exit: 0, writes: [{ file: "psi/2026-12-02.json", json: { pages: [], blocked: "robot check" } }] }); const b3 = await runb();
    check("5c: a NEW blocked row in the family's files ends BLOCKED (the collector never exits blocked)", b3.line?.state === "BLOCKED" && b3.line?.reason === gate.REASONS.blockedRows, JSON.stringify(b3.line));
    const wa = world(tmp, "wa"); process.env.FAKE_CFG = wa.cfg; let asked = 0;
    const ra = await gate.runGate({ client: wa.client, family: "ai", step: "ai-ask", skillDir: wa.root, clientsDir: wa.clients, startScript: wa.fake, portOf: async () => { asked++; return null; } });
    check("5d: ai-ask with no open work browser ends BLOCKED 'work browser not open | unblocks: node direct-browser.mjs open' and starts nothing", ra.line?.state === "BLOCKED" && /^work browser not open \| unblocks: node direct-browser\.mjs open$/.test(ra.line?.reason ?? "") && wa.calls().length === 0 && asked === 1, JSON.stringify([ra, wa.calls().length]));
    const rb = await gate.runGate({ client: wa.client, family: "ai", step: "ai-ask", skillDir: wa.root, clientsDir: wa.clients, startScript: wa.fake, portOf: async () => 51234 });
    check("5e: with the browser open, ai-ask runs, and the gate passes no --port", rb.code === 0 && wa.calls().length === 1 && !wa.calls()[0].includes("--port"), JSON.stringify([rb, wa.calls()]));
    check("5f: the port check is the contract's ai step only: speed never asks for a port", asked === 1, String(asked));
    const wn = world(tmp, "wn"); process.env.FAKE_CFG = wn.cfg; fs.rmSync(path.join(wn.pewp, "seo-run.json"));
    const rn = await gate.runGate({ client: wn.client, family: "speed", step: "psi", skillDir: wn.root, clientsDir: wn.clients, startScript: wn.fake, portOf: async () => 1 });
    check("5g: a client with no run gives BLOCKED 'run the audit first' and starts nothing", rn.line?.state === "BLOCKED" && rn.line?.reason === "run the audit first" && wn.calls().length === 0, JSON.stringify([rn, wn.calls().length]));

    // ---- 6 the cap
    const wc = world(tmp, "wc"); process.env.FAKE_CFG = wc.cfg; const gf = gate.gatherFiles(wc.root, wc.client);
    fs.mkdirSync(path.dirname(gf.log), { recursive: true }); fs.writeFileSync(gf.log, Array.from({ length: 29 }, (_, i) => JSON.stringify({ family: "speed", step: "psi", exit: 1, have: 0, floor: 2, state: "GAP", n: i })).join("\n") + "\n");
    const rc = (o) => gate.runGate({ client: wc.client, family: "speed", step: "psi", skillDir: wc.root, clientsDir: wc.clients, startScript: wc.fake, portOf: async () => 1, ...o });
    wc.set({ exit: 1 }); const c30 = await rc(), c31 = await rc();
    check("6a: the 30th call runs, the 31st ends BLOCKED 'cap' with no spawn", c30.line?.state !== "BLOCKED" && c31.line?.state === "BLOCKED" && c31.line?.reason === gate.REASONS.cap && wc.calls().length === 1 && gate.MAX_CALLS === 30, JSON.stringify([c30.line, c31.line, wc.calls().length]));

    // ---- 7 no raw step output: not in the gate's own stdout, not in the state, the log or the status
    const drv = path.join(tmp, "drv.mjs"), ws = world(tmp, "ws"); process.env.FAKE_CFG = ws.cfg; ws.set({ writes: [{ file: "psi/2026-12-01.json", json: PSI }] });
    fs.writeFileSync(drv, 'import { runGate } from ' + JSON.stringify(pathToFileURL(path.join(dir, "gather-gate.mjs")).href) + ';\nconst r = await runGate({ client: "fixture-one", family: "speed", step: "psi", skillDir: ' + JSON.stringify(ws.root) + ', clientsDir: ' + JSON.stringify(ws.clients) + ', startScript: ' + JSON.stringify(ws.fake) + ', portOf: async () => 1 });\nconsole.log(JSON.stringify(r.line));\n');
    const d7 = spawnSync(process.execPath, [drv], { encoding: "utf8", timeout: 60000, env: { ...process.env, FAKE_CFG: ws.cfg } });
    const files7 = fs.existsSync(path.join(ws.root, "site-checks", "_gather")) ? fs.readdirSync(path.join(ws.root, "site-checks", "_gather")).map((f) => fs.readFileSync(path.join(ws.root, "site-checks", "_gather", f), "utf8")).join("\n") : "";
    check("7a: the gate's stdout is its one JSON line and holds no step output", d7.status === 0 && d7.stdout.trim().split("\n").length === 1 && !d7.stdout.includes(SECRET) && !d7.stderr.includes(SECRET) && /"family":"speed"/.test(d7.stdout), JSON.stringify([d7.status, d7.stdout.slice(0, 300), d7.stderr.slice(0, 200)]));
    check("7b: the log and state files hold no step output, and the line has only the fixed fields", files7.length > 0 && !files7.includes(SECRET) && Object.keys(JSON.parse(files7.trim().split("\n")[0])).every((k) => ["family", "step", "exit", "have", "floor", "state", "reason"].includes(k)), files7.slice(0, 300));

    // ---- 3 the hook: fail-closed (probe 2026-12-03: git status and cat ran despite the allow-list, so every Bash call is judged first)
    const hk = path.join(tmp, "hk", "scripts"); fs.cpSync(dir, hk, { recursive: true }); fs.copyFileSync(path.join(here, "..", "pipeline.json"), path.join(tmp, "hk", "pipeline.json"));
    const hkGate = path.join(hk, "gather-gate.mjs").replace(/\\/g, "/"), hkCmd = agent.agentArgv({ gatePath: hkGate }), hkSettings = JSON.parse(hkCmd[hkCmd.indexOf("--settings") + 1]).hooks.PreToolUse[0].hooks[0].command;
    const runHook = (stdin, command = hkSettings) => spawnSync(command, { input: stdin, encoding: "utf8", shell: true, timeout: 30000 });
    const verdict = (r) => (r.status === 0 && /"permissionDecision":\s*"allow"/.test(r.stdout) ? "allow" : r.status === 2 ? "deny" : "odd:" + r.status + ":" + r.stdout.slice(0, 80) + r.stderr.slice(0, 80));
    const hook = (command, tool_name = "Bash") => verdict(runHook(JSON.stringify({ tool_name, tool_input: { command } })));
    const good = 'node "' + hkGate + '" vtv speed psi';
    check("3f: the hook lets exactly one gate call through: three plain slugs, a live family, a step of its closure", hook(good) === "allow" && hook('node "' + hkGate + '" vtv bing demand-bing') === "allow", JSON.stringify([hook(good)]));
    const tokens = [[";", good + " ; calc"], ["&&", good + " && git status"], ["||", good + " || git status"], ["|", good + " | cat"], ["backtick", good + " `whoami`"], ["$(", good + " $(whoami)"], [">", good + " > x"], ["<", good + " < x"], ["newline", good + "\ngit status"], ["&", good + " & calc"], ["extra argv", good + " extra"], ["fewer argv", 'node "' + hkGate + '" vtv speed'], ["other path", "node " + hkGate + "x vtv speed psi"], ["no quotes", "node " + hkGate + " vtv speed psi"], ["git", "git status"], ["cat", "cat .secrets/api-keys.env"], ["node -e", "node -e 1"], ["upper slug", 'node "' + hkGate + '" VTV speed psi'], ["dotdot", 'node "' + hkGate + '" ../x speed psi'], ["empty", ""]];
    const tv = tokens.map(([n, c]) => [n, hook(c)]);
    check("3g: every forbidden token and shape is denied, one by one (; && || | backtick $( > < newline & extra argv, git, cat of a secrets file, node -e)", tv.every(([, v]) => v === "deny"), JSON.stringify(tv.filter(([, v]) => v !== "deny")));
    check("3h: a family that is not live, an unknown family and a step outside the closure are denied by the hook before the gate sees them", ["serp", "nonsense"].every((f) => hook('node "' + hkGate + '" vtv ' + f + " psi") === "deny") && hook('node "' + hkGate + '" vtv speed ai-ask') === "deny" && hook('node "' + hkGate + '" vtv speed nope') === "deny", "");
    const fc = [["bad JSON", "{not json"], ["empty stdin", ""], ["null", "null"], ["a number", "5"], ["an array", "[]"], ["no tool_name", JSON.stringify({ tool_input: { command: good } })], ["no tool_input", JSON.stringify({ tool_name: "Bash" })], ["null tool_input", JSON.stringify({ tool_name: "Bash", tool_input: null })], ["no command", JSON.stringify({ tool_name: "Bash", tool_input: {} })], ["command not a string", JSON.stringify({ tool_name: "Bash", tool_input: { command: 5 } })], ["lower-case tool", JSON.stringify({ tool_name: "bash", tool_input: { command: good } })], ["Read", JSON.stringify({ tool_name: "Read", tool_input: { command: good } })], ["an MCP tool", JSON.stringify({ tool_name: "mcp__x__y", tool_input: { command: good } })], ["an unknown tool", JSON.stringify({ tool_name: "Zzz", tool_input: { command: good } })]].map(([n, s]) => [n, verdict(runHook(s))]);
    check("3i: fail-closed: bad JSON, empty input, a missing or mistyped field and every tool but Bash give DENY (exit 2)", fc.every(([, v]) => v === "deny"), JSON.stringify(fc.filter(([, v]) => v !== "deny")));
    const gone = hkSettings.replace(hkGate, path.join(tmp, "no-such-hook.mjs").replace(/\\/g, "/")), vg = verdict(runHook(JSON.stringify({ tool_name: "Bash", tool_input: { command: good } }), gone));
    check("3j: the hook command itself is fail-closed: a hook file that is missing (the process exits 1) still gives DENY, as the command ends in || exit 2", vg === "deny" && /\|\| exit 2$/.test(hkSettings), vg + " | " + hkSettings);
    check("3k: the hook never throws on odd input in process either (pretoolDecision returns a decision)", [null, undefined, 5, "x", [], {}, { tool_name: "Bash" }, { tool_name: "Bash", tool_input: { command: {} } }].every((i) => { try { return gate.pretoolDecision(i).allow === false; } catch { return false; } }) && gate.pretoolDecision({ tool_name: "Bash", tool_input: { command: good } }, 5).allow === false && gate.pretoolDecision({ tool_name: "Bash", tool_input: { command: good } }, hkGate, { skillDir: path.join(tmp, "hk") }).allow === true, "");

    // ---- 3l the dependency pre-check (the head's ruling 1): state.json + pipeline.json, read as structure, before any spawn
    const dep = (o, optw, f = "bing", st = "demand-bing") => { const wd = world(tmp, "wd" + Math.random().toString(36).slice(2, 7), undefined, optw); process.env.FAKE_CFG = wd.cfg; return gate.runGate({ client: wd.client, family: f, step: st, skillDir: wd.root, clientsDir: wd.clients, startScript: wd.fake, portOf: async () => 1, ...o }).then((r) => ({ r, wd })); };
    const d1 = await dep({}, { undone: ["approve-seeds"] });
    check("3l: a missing dependency inside the closure, needsPerson false, gives NEEDS plus that step id and starts nothing", d1.r.code === 0 && d1.r.line?.state === "NEEDS" && d1.r.line?.step === "approve-seeds" && d1.r.line?.family === "bing" && d1.wd.calls().length === 0, JSON.stringify([d1.r, d1.wd.calls().length]));
    const d1b = await dep({}, { undone: ["approve-seeds", "seeds"] });
    check("3m: with two links missing, NEEDS names the deepest one first (the one whose own dependencies are done)", d1b.r.line?.state === "NEEDS" && d1b.r.line?.step === "seeds", JSON.stringify(d1b.r));
    const d2 = await dep({}, { undone: ["approve-seeds"], pipeline: (p) => { p.steps.find((s) => s.id === "approve-seeds").needsPerson = true; } });
    check("3n: a missing dependency with needsPerson true ends BLOCKED 'needs a person: <step>', nothing is spawned", d2.r.line?.state === "BLOCKED" && d2.r.line?.reason === "needs a person: approve-seeds" && d2.wd.calls().length === 0, JSON.stringify(d2.r));
    const d3 = await dep({}, { undone: ["psi-ghost"], pipeline: (p) => { p.steps.find((s) => s.id === "psi").dependsOn.push("psi-ghost"); } }, "speed", "psi");
    check("3o: a missing dependency outside the family's closure ends BLOCKED 'run the audit first', nothing is spawned", d3.r.line?.state === "BLOCKED" && d3.r.line?.reason === "run the audit first" && d3.wd.calls().length === 0, JSON.stringify(d3.r));
    const d4 = await dep({}, {});
    check("3p: with every dependency done the step runs (one spawn): the pre-check does not stop a ready step", d4.wd.calls().length === 1 && d4.r.line?.state !== "NEEDS", JSON.stringify([d4.r, d4.wd.calls().length]));
    // BOARD-HOME seam 2: a run that lives only in the client home (<ws>/clients/<c>/site-checks/<host>/.pewp) is found by the gate
    const wh2 = world(tmp, "whome"), homePewp = path.join(tmp, "whome", "clients", "fixture-one", "site-checks", "fixture-one.example", ".pewp");
    fs.mkdirSync(path.dirname(homePewp), { recursive: true }); fs.renameSync(wh2.pewp, homePewp); fs.writeFileSync(wh2.cfg, JSON.stringify({ exit: 0, writes: [], pewp: homePewp, log: wh2.log }));
    const wsWas = process.env.PEWP_WORKSPACE_DIR; process.env.PEWP_WORKSPACE_DIR = path.join(tmp, "whome"); process.env.FAKE_CFG = wh2.cfg;
    let rh; try { rh = await gate.runGate({ client: wh2.client, family: "speed", step: "psi", skillDir: wh2.root, clientsDir: wh2.clients, startScript: wh2.fake, portOf: async () => 1 }); } finally { if (wsWas === undefined) delete process.env.PEWP_WORKSPACE_DIR; else process.env.PEWP_WORKSPACE_DIR = wsWas; }
    check("3p2: a run only in the client home is found (no 'no audited site') and the step spawns once", rh.error !== "no audited site for this client" && rh.code === 0 && wh2.calls().length === 1, JSON.stringify([rh, wh2.calls().length]));
    // BOARD-HOME fix: a host named only by board.json (no run folder anywhere) is not an audited site: refused, nothing spawned
    const wbd = world(tmp, "wboard"); fs.rmSync(path.join(wbd.root, "site-checks"), { recursive: true, force: true }); W(path.join(wbd.clients, "fixture-one", "board.json"), { host: "fixture-one.example", rows: {} }); process.env.FAKE_CFG = wbd.cfg;
    const rbd = await gate.runGate({ client: wbd.client, family: "speed", step: "psi", skillDir: wbd.root, clientsDir: wbd.clients, startScript: wbd.fake, portOf: async () => 1 });
    check("3p3: a host listed only in board.json (no run folder) is refused 'no audited site for this client' (code 2) and nothing spawns", rbd?.code === 2 && rbd?.error === "no audited site for this client" && wbd.calls().length === 0, JSON.stringify([rbd, wbd.calls().length]));
    const d5 = await dep({}, { undone: ["approve-seeds"] }); const nd = gate.readStatus(d5.wd.root, d5.wd.client);
    check("3q: a NEEDS line is one of the log lines and holds only the fixed fields", nd.log.length === 1 && nd.log[0].state === "NEEDS" && Object.keys(nd.log[0]).every((k) => ["family", "step", "exit", "have", "floor", "state", "reason"].includes(k)), JSON.stringify(nd.log));
    const wnone = world(tmp, "wnone"); fs.rmSync(path.join(wnone.pewp, "seo-run.json")); fs.rmSync(path.join(wnone.pewp, "state.json")); process.env.FAKE_CFG = wnone.cfg;
    const dn = await gate.runGate({ client: wnone.client, family: "speed", step: "psi", skillDir: wnone.root, clientsDir: wnone.clients, startScript: wnone.fake, portOf: async () => 1 });
    check("3r: no run at all (no seo-run.json, no state.json) stays 'run the audit first'", dn.line?.reason === "run the audit first" && wnone.calls().length === 0, JSON.stringify(dn));
    // ---- 8 the agent: its command line, its prompt, its state
    const gatePath = path.join(dir, "gather-gate.mjs").replace(/\\/g, "/"), argv = agent.agentArgv({ gatePath, maxTurns: 40 }), has = (f) => argv.includes(f), after = (f) => argv[argv.indexOf(f) + 1];
    check("8a: the argv holds the explicit isolation flags: model, dontAsk, Bash only, the gate pattern alone, strict empty MCP, setting sources, turns, no session file", after("--model") === "sonnet" && after("--permission-mode") === "dontAsk" && after("--tools") === "Bash" && after("--allowedTools") === 'Bash(node "' + gatePath + '":*)' && has("--no-chrome") && has("--disable-slash-commands") && after("--max-budget-usd") === "1" && JSON.parse(after("--settings")).hooks.PreToolUse[0].hooks[0].command === 'node "' + gatePath + '" --pretool || exit 2' && JSON.parse(after("--settings")).hooks.PreToolUse[0].matcher === "Bash" && has("--strict-mcp-config") && after("--mcp-config") === '{"mcpServers":{}}' && has("--setting-sources") && has("--max-turns") && has("--no-session-persistence") && has("-p"), JSON.stringify(argv));
    check("8b: never bypass, never skip-permissions, never --bare, never an api-key or a port flag", !argv.some((a) => /bypass|skip-permissions|^--bare$|api-key|--port|9333/i.test(a)) && argv.filter((a) => a === "--allowedTools").length === 1, JSON.stringify(argv));
    const row = JSON.parse(fs.readFileSync(path.join(ws.root, "client-board-contract.json"), "utf8")).rows.find((r) => r.id === "speed");
    const prompt = agent.buildPrompt({ row: { ...row, score: { lowest: { label: "PageSpeed pages", have: 0, floor: 2 } } }, client: "fixture-one", family: "speed", gatePath });
    check("8c: the prompt holds the family, the floor, the current count, the fixedBy ids and the guard rules, and no key, creds path or secret folder", /speed/.test(prompt) && prompt.includes(row.floor) && /psi/.test(prompt) && /crux/.test(prompt) && /\b2\b/.test(prompt) && /never/i.test(prompt) && !/\.secrets|creds and accounts|api-keys|\.env\b|PSI_API_KEY=/.test(prompt), prompt.slice(0, 400));
    // a fake claude: reads its stdin, then plays a script (calls the gate in process), then a result event
    const wg = world(tmp, "wg"); process.env.FAKE_CFG = wg.cfg; wg.set({ writes: [{ file: "psi/2026-12-01.json", json: PSI }] });
    const launches = []; process.env.ANTHROPIC_API_KEY = "TESTKEYVALUE-not-real";
    const fakeClaude = (script) => (cmd, args, opts) => {
      const child = new EventEmitter(), stdout = new PassThrough(), stdin = new PassThrough(); let got = ""; stdin.on("data", (d) => (got += d)); child.stdin = stdin; child.stdout = stdout; child.stderr = new PassThrough(); child.kill = () => { child.killed = true; stdout.end(); child.emit("close", null); };
      launches.push({ cmd, args, opts, stdin: () => got });
      stdin.on("end", async () => { stdout.write(JSON.stringify({ type: "system", subtype: "init", permissionMode: "dontAsk", apiKeySource: "none", tools: ["Bash"], mcp_servers: [] }) + "\n"); stdout.write(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "key=" + SECRET }] } }) + "\n"); await script(); stdout.write(JSON.stringify({ type: "result", num_turns: 3, total_cost_usd: 0.0123 }) + "\n"); if (!child.killed) { stdout.end(); child.emit("close", 0); } });
      return child;
    };
    const gateCall = (step, o = {}) => gate.runGate({ client: wg.client, family: "speed", step, skillDir: wg.root, clientsDir: wg.clients, startScript: wg.fake, portOf: async () => 1, ...o });
    const g1 = await agent.runGather({ host: wg.host, client: wg.client, family: "speed", skillDir: wg.root, clientsDir: wg.clients, spawnFn: fakeClaude(async () => { await gateCall("psi"); }), gatePath });
    const L = launches[0];
    check("8d: claude is started by an argv array, no shell, the prompt written to STDIN and absent from the argv", L && L.cmd && Array.isArray(L.args) && L.opts.shell !== true && /speed/.test(L.stdin()) && !L.args.some((a) => /Gather the speed|floor/i.test(a)) && L.args.includes("-p"), JSON.stringify([L && L.args, L && L.opts && L.opts.shell]));
    check("8e: its working folder is a scratch folder outside the repo, and ANTHROPIC_API_KEY is not passed (the CLI login is used)", L && L.opts.cwd && !path.resolve(L.opts.cwd).toLowerCase().startsWith(path.resolve(here, "..", "..", "..").toLowerCase()) && !path.resolve(L.opts.cwd).toLowerCase().startsWith(path.resolve(dir).toLowerCase()) && path.resolve(L.opts.cwd).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase()) && !("ANTHROPIC_API_KEY" in (L.opts.env ?? {})), JSON.stringify([L && L.opts.cwd]));
    const st = gate.readStatus(wg.root, wg.client);
    check("8f: the gather ends from the gate's last state and records it in the state file", ["at floor", "blocked"].includes(st.status) && g1.status === st.status && st.family === "speed" && Array.isArray(st.log) && st.log.length >= 1 && st.turns === 3 && st.costUsd === 0.0123, JSON.stringify([g1, st]));
    check("8g: the status and the state file hold only fixed fields and never the agent's own words or a step's output", !JSON.stringify(st).includes(SECRET) && !fs.readFileSync(gate.gatherFiles(wg.root, wg.client).state, "utf8").includes(SECRET) && st.log.every((x) => Object.keys(x).every((k) => ["family", "step", "exit", "have", "floor", "state", "reason"].includes(k))), JSON.stringify(st).slice(0, 400));
    delete process.env.ANTHROPIC_API_KEY;
    const wh = world(tmp, "wh"); process.env.FAKE_CFG = wh.cfg; wh.set({ exit: 3 }); let killedAfterBlock = false;
    const gh = await agent.runGather({ host: wh.host, client: wh.client, family: "speed", skillDir: wh.root, clientsDir: wh.clients, gatePath, spawnFn: (cmd, args, opts) => { const c = fakeClaude(async () => { await gate.runGate({ client: wh.client, family: "speed", step: "psi", skillDir: wh.root, clientsDir: wh.clients, startScript: wh.fake, portOf: async () => 1 }); await new Promise((r) => setTimeout(r, 400)); })(cmd, args, opts); const k = c.kill; c.kill = () => { killedAfterBlock = true; k(); }; return c; } });
    check("8h: a BLOCKED gate line ends the gather BLOCKED and the launcher stops the agent", gh.status === "blocked" && killedAfterBlock && gate.readStatus(wh.root, wh.client).status === "blocked", JSON.stringify([gh, killedAfterBlock]));
    const wi = world(tmp, "wi");
    const gi = await agent.runGather({ host: wi.host, client: wi.client, family: "speed", skillDir: wi.root, clientsDir: wi.clients, gatePath, spawnFn: fakeClaude(async () => {}) });
    check("8i: an agent that ends without any gate line ends BLOCKED, never at floor", gi.status === "blocked" && gate.readStatus(wi.root, wi.client).status === "blocked", JSON.stringify(gi));

    // ---- 9 the server
    const wsrv = world(tmp, "wsrv", (c) => { c.rows.find((r) => r.id === "serp").gather.reason = "Google waits for S5G, test text"; });
    const launched = []; let release; const hold = new Promise((r) => (release = r));
    const mod = await imp(dir, "board-server.mjs");
    const s = await mod.startBoardServer({ skillDir: wsrv.root, clientsDir: wsrv.clients, port: 0, launch: (a) => { launched.push(a); return hold; } }); closers.push(s);
    const hostH = "127.0.0.1:" + s.port, origin = "http://" + hostH;
    const t0 = treeHash(wsrv.root);
    const page = await req(s.port, { p: "/client/" + wsrv.host });
    const token = /data-token="([A-Za-z0-9_-]{16,})"/.exec(page.body)?.[1];
    check("9a: the token is random, served inside the GET page and nowhere else", page.status === 200 && !!token && (await req(s.port, { p: "/gather/status?client=" + wsrv.host })).body.indexOf(token) < 0 && (await req(s.port, { p: "/client/" + wsrv.host })).body.includes(token), "token " + (token ? "found" : "missing") + " | first GET status " + page.status + " error " + page.error);
    const s2 = await mod.startBoardServer({ skillDir: wsrv.root, clientsDir: wsrv.clients, port: 0, launch: () => Promise.resolve() }); closers.push(s2);
    const token2 = /data-token="([A-Za-z0-9_-]{16,})"/.exec((await req(s2.port, { p: "/client/" + wsrv.host })).body)?.[1];
    check("9a2: the token differs at every server start", !!token2 && token2 !== token, String(token2));
    const post = (o = {}) => req(s.port, { method: "POST", p: "/gather", headers: { "content-type": "application/json", origin, ...(o.headers ?? {}) }, body: JSON.stringify({ token, client: wsrv.host, family: "speed", ...(o.body ?? {}) }) });
    const beforeTree = treeHash(wsrv.root);
    const bad9 = { host: await post({ headers: { host: "evil.example:" + s.port } }), origin: await post({ headers: { origin: "http://evil.example" } }), noOrigin: await req(s.port, { method: "POST", p: "/gather", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, client: wsrv.host, family: "speed" }) }), token: await post({ body: { token: "x".repeat(24) } }), noToken: await post({ body: { token: undefined } }) };
    check("9b: the first GET is 200, and a foreign Host, a foreign or missing Origin and a wrong or missing token each get 403 and start nothing", page.status === 200 && Object.values(bad9).every((r) => r.status === 403) && launched.length === 0, "first GET " + page.status + " " + JSON.stringify(Object.entries(bad9).map(([k, v]) => [k, v.status])));
    const ok9 = await post(), again = await post();
    check("9c: a good press starts one gather with the client's host, folder and family", ok9.status === 202 && launched.length === 1 && launched[0].family === "speed" && launched[0].host === wsrv.host && launched[0].client === wsrv.client, JSON.stringify([ok9.status, ok9.body, launched.length]));
    check("9d: a second press for the same client while one runs gets 409", again.status === 409 && launched.length === 1, JSON.stringify([again.status, launched.length]));
    release(); await new Promise((r) => setTimeout(r, 100));
    const dis = await post({ body: { family: "serp" } }), unk = await post({ body: { family: "nonsense" } }), noc = await post({ body: { client: "nope.example" } });
    check("9e: a disabled family, an unknown family and an unknown client start nothing", [dis.status, unk.status, noc.status].every((x) => x >= 400 && x < 500) && launched.length === 1, JSON.stringify([dis.status, unk.status, noc.status, launched.length]));
    check("9f: other routes keep 405 on a POST and a PUT to /gather is 405", (await req(s.port, { method: "POST", p: "/" })).status === 405 && (await req(s.port, { method: "PUT", p: "/gather" })).status === 405, "");
    const g0 = treeHash(wsrv.root); await req(s.port, { p: "/" }); await req(s.port, { p: "/client/" + wsrv.host }); await req(s.port, { p: "/gather/status?client=" + wsrv.host });
    check("9g: every GET (page and status) writes nothing, and no press has been accepted by then either (the fake launch writes nothing)", treeHash(wsrv.root) === g0 && g0 === t0, "");
    const stj = JSON.parse((await req(s.port, { p: "/gather/status?client=" + wsrv.host })).body);
    check("9h: GET /gather/status answers JSON with a status and a log", typeof stj.status === "string" && Array.isArray(stj.log), JSON.stringify(stj));
    const pg = (await req(s.port, { p: "/client/" + wsrv.host })).body, tile = (id) => new RegExp('<article class="tile" data-family="' + id + '"[\\s\\S]*?</article>').exec(pg)?.[0] ?? "";
    check("9i: a disabled tile shows Gather disabled with the contract's own reason; a live tile is not aria-disabled", /aria-disabled="true"/.test(tile("serp")) && tile("serp").includes("Gather disabled: Google waits for S5G, test text") && (!tile("speed") || !/aria-disabled/.test(tile("speed"))), tile("serp").slice(-300) + " | " + tile("speed").slice(-300));
    check("9j: the page carries the four live states' places: data-gstate on a live tile, the token on the body, and no raw step output", /data-gstate="idle"/.test(tile("speed")) && !pg.includes(SECRET), tile("speed").slice(-300));
  } catch (e) { check("0: the scenarios run to the end", false, e.stack); }
  finally { for (const c of closers) try { c.server.close(); } catch {} rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("the slug pattern lets anything in", "gather-gate.mjs", "/^[a-z0-9-]+$/.test(client)", "/^.+$/.test(client)", /^3b2:/),
  one("a family outside the contract is not refused", "gather-gate.mjs", 'if (!row) return { error: "not a family of the contract" };', 'if (false) return { error: "not a family of the contract" };', /^0:/),
  one("a disabled family is run", "gather-gate.mjs", "if (row.gather?.live !== true) return { error:", "if (false) return { error:", /^3b:/, /^3c:/),
  one("a step outside the closure is run", "gather-gate.mjs", "if (!closureOf(pipeline, row.fixedBy).has(step)) return { error:", "if (false) return { error:", /^3b:/, /^3c:/),
  one("the step runs through a shell", "gather-gate.mjs", 'shell: false, stdio: ["ignore", "ignore", "ignore"]', 'shell: true, stdio: ["ignore", "ignore", "ignore"]', /^3e:/, /^4a:/),
  one("the step's output is inherited (reaches the agent)", "gather-gate.mjs", '"ignore", "ignore", "ignore"', '"ignore", "inherit", "inherit"', /^4a:/, /^7a:/),
  one("the gate reads only the repo site-checks list, not the client home", "gather-gate.mjs", "const hosts = clientHostsOf(skillDir, clientsDir).filter(", "const hosts = (fs.existsSync(path.join(skillDir, \"site-checks\", \"fixture-one.example\", \".pewp\")) ? [\"fixture-one.example\"] : []).filter(", /^3p2:/),
  one("the gate accepts a host with no run folder", "gather-gate.mjs", "const host = hosts.find((h) => readClient({ skillDir, clientsDir, host: h, contract }).folder === client);", "const host = clientHostsOf(skillDir, clientsDir).find((h) => readClient({ skillDir, clientsDir, host: h, contract }).folder === client);", /^3p3:/),
  one("the count is not read again after the step", "gather-gate.mjs", "const now = count();", "const now = was;", /^4c:/),
  one("the runner's reason is not read: exit 3 gives the bare text", "gather-gate.mjs", "x = exit3Reason(Date.parse(st?.updatedAt) >= spawnedAt ? st : null, step, pipeline, row);", "x = { state: \"BLOCKED\", reason: \"step blocked (exit 3)\" };", /^5a1:/, /^5a2:/, /^5a3:/, /^5a4:/, /^5a5:/, /^5a6:/, /^5a7:/),
  one("a stale start block is trusted", "gather-gate.mjs", "Date.parse(st?.updatedAt) >= spawnedAt ? st : null", "st", /^5a10:/),
  one("the runner's message is not filtered", "gather-gate.mjs", "msg = hide(start?.message)", "msg = String(start?.message ?? \"\")", /^5a8:/),
  one("a Bearer token in the runner's message is not hidden", "gather-gate.mjs", '.replace(/\\b(?:bearer|basic)\\s+\\S+/gi, "[hidden]")', "", /^5a8b:/),
  one("a JSON-quoted key value in the runner's message is not hidden", "gather-gate.mjs", '["\']?\\s*[=:]\\s*["\']?[^\\s"\',;}]+["\']?/gi', '\\s*[=:]\\s*\\S+/gi', /^5a8b:/),
  one("the runner's message is not cut at 400", "gather-gate.mjs", ".slice(0, CAP_MSG);\nexport function exit3Reason", ";\nexport function exit3Reason", /^5a8:/),
  one("an unblock text is invented", "gather-gate.mjs", "(u ? \" | unblocks: \" + u[1] : \"\")", "\" | unblocks: invented\"", /^5a3:/),
  one("the host target comes back", "gather-gate.mjs", "String(own.mode), String(own.targets[0]),", "\"audit-live\", \"https://\" + host + \"/\",", /^5a9:/),
  one("new blocked rows are not read", "gather-gate.mjs", "if (blockedCount(pewp, specs) > blockedBefore) return", "if (false) return", /^5c:/),
  one("ai-ask runs with no browser port check", "gather-gate.mjs", 'if (family === "ai" && step === "ai-ask" && !(await portOf()))', "if (false)", /^5d:/),
  one("a client with no run is started", "gather-gate.mjs", 'if (!readJson(path.join(pewp, "seo-run.json"))) return emit(', "if (false) return emit(", /^5g:/),
  one("the cap is not checked", "gather-gate.mjs", "if (logLines(files.log).length >= MAX_CALLS) return", "if (false) return", /^6a:/),
  one("the cap is 3000", "gather-gate.mjs", "MAX_CALLS = 30;", "MAX_CALLS = 3000;", /^6a:/),
  one("the agent's model is not sonnet", "gather-agent.mjs", '"--model", "sonnet"', '"--model", "opus"', /^8a:/),
  one("the agent runs in bypass mode", "gather-agent.mjs", '"--permission-mode", "dontAsk"', '"--permission-mode", "bypassPermissions"', /^8a:/, /^8b:/),
  one("the agent has more tools than Bash", "gather-agent.mjs", '"--tools", "Bash",', '"--tools", "Bash,Read",', /^8a:/),
  one("the allow-list is all of Bash", "gather-agent.mjs", "'Bash(node \"' + gatePath + '\":*)'", '"Bash"', /^8a:/),
  one("the hook lets a chained line through", "gather-gate.mjs", "([a-z0-9-]+)$'));", "([a-z0-9-]+)'));", /^3g:/),
  one("the hook allows on a parse error", "gather-gate.mjs", "const d = pretoolDecision(i);", "const d = i === null ? { allow: true } : pretoolDecision(i);", /^3i:/),
  one("the hook allows a tool that is not Bash", "gather-gate.mjs", 'input.tool_name !== "Bash") return deny(', 'input.tool_name === "Zzz") return deny(', /^3i:/),
  one("the hook allows a call with no command string", "gather-gate.mjs", 'if (typeof cmd !== "string") return deny("only the gather gate may run");', 'if (typeof cmd !== "string") return { allow: true };', /^3i:/),
  one("the hook allows when it throws", "gather-gate.mjs", 'catch { return deny("the hook could not judge the call"); }', 'catch { return { allow: true }; }', /^3k:/),
  one("the hook does not judge the family or the step", "gather-gate.mjs", "return shape.error ? deny(shape.error) : { allow: true };", "return { allow: true };", /^3h:/),
  one("a crash of the hook process is not a deny", "gather-agent.mjs", "--pretool || exit 2'", "--pretool'", /^3j:/),
  one("a deny exits 0", "gather-gate.mjs", "console.error(d.reason); process.exit(2);", "console.error(d.reason); process.exit(0);", /^3g:/, /^3i:/),
  one("a missing dependency is run anyway", "gather-gate.mjs", 'if (pend?.need) return emit(was, null, "NEEDS", REASONS.needsStep, pend.need);', "", /^3l:/, /^3m:/),
  one("a dependency that needs a person is signed for", "gather-gate.mjs", 'if (pend?.person) return emit(', 'if (false) return emit(', /^3n:/),
  one("a dependency outside the closure is not stopped", "gather-gate.mjs", "if (pend?.outside) return emit(", "if (false) return emit(", /^3o:/),
  one("NEEDS names the nearest missing step, not the deepest", "gather-gate.mjs", "const deeper = visit(d); if (deeper) return deeper;", "", /^3m:/),
  one("a done step is read as missing", "gather-gate.mjs", "done = (id) => Boolean(state?.stages?.[id]?.doneAt)", "done = (id) => false", /^3p:/),
  one("the Bash hook is not set", "gather-agent.mjs", "command: 'node \"' + gatePath + '\" --pretool || exit 2'", 'command: "true"', /^8a:/),
  one("Chrome is left on", "gather-agent.mjs", '"--no-chrome", ', "", /^8a:/),
  one("MCP servers are not strict", "gather-agent.mjs", '"--strict-mcp-config", ', "", /^8a:/),
  one("the settings sources are not named", "gather-agent.mjs", '"--setting-sources", "", ', "", /^8a:/),
  one("the turns are not capped", "gather-agent.mjs", '"--max-turns", String(maxTurns), ', "", /^8a:/),
  one("the session is saved", "gather-agent.mjs", '"--no-session-persistence", ', "", /^8a:/),
  one("--bare is passed", "gather-agent.mjs", '"-p", "--model"', '"-p", "--bare", "--model"', /^8b:/),
  one("skip-permissions is passed", "gather-agent.mjs", '"--no-session-persistence", ', '"--no-session-persistence", "--dangerously-skip-permissions", ', /^8b:/),
  one("the prompt is not on stdin", "gather-agent.mjs", "child.stdin.end(buildPrompt({ row, client, family, gatePath }));", 'child.stdin.end("");', /^8d:/),
  one("the agent starts through a shell", "gather-agent.mjs", 'shell: false, windowsHide: true, stdio: ["pipe", "pipe", "ignore"]', 'shell: true, windowsHide: true, stdio: ["pipe", "pipe", "ignore"]', /^8d:/),
  one("the agent works inside the repo", "gather-agent.mjs", "cwd: scratch,", "cwd: here,", /^8e:/),
  one("the api key is passed on", "gather-agent.mjs", "delete env.ANTHROPIC_API_KEY; ", "", /^8e:/),
  one("raw agent output goes into the state file", "gather-agent.mjs", 'const keep = (ev) => { if (ev?.type === "result") {', 'const keep = (ev) => { st.raw = (st.raw ?? "") + JSON.stringify(ev); if (ev?.type === "result") {', /^8g:/),
  one("the agent is not stopped at BLOCKED", "gather-agent.mjs", "if (!stopped && terminal())", "if (false)", /^8h:/),
  one("an agent with no gate line ends at floor", "gather-agent.mjs", ': { status: "blocked", reason: REASONS.noResult }', ': { status: "at floor", reason: null }', /^8i:/),
  one("the prompt leaves out the floor", "gather-agent.mjs", '"The floor: " + row.floor,', "", /^8c:/),
  one("the prompt names the secrets folder", "gather-agent.mjs", '"Rules: never retry a step.', '"Rules: read .secrets/api-keys.env. Never retry a step.', /^8c:/),
  one("the Origin is not checked", "board-server.mjs", 'if (req.headers.origin !== "http://" + req.headers.host)', "if (false)", /^9b:/),
  one("the token is not checked", "board-server.mjs", "!same(b.token, token)", "false", /^9b:/),
  one("a second press is accepted", "board-server.mjs", "if (running.has(b.client)) return j(409,", "if (false) return j(409,", /^9d:/),
  one("a disabled family is launched by the server", "board-server.mjs", "if (row.gather?.live !== true) return j(403,", "if (false) return j(403,", /^9e:/),
  one("the token is the same at every start", "board-server.mjs", 'crypto.randomBytes(18).toString("base64url")', '"fixedtokenfixedtokenfixed"', /^9a2:/),
  { name: "a GET of the status writes", patches: [{ file: "board-server.mjs", from: 'import crypto from "node:crypto";', to: 'import crypto from "node:crypto";\nimport fsMod from "node:fs";' }, { file: "board-server.mjs", from: 'if (u.pathname === "/gather/status") {', to: 'if (u.pathname === "/gather/status") { fsMod.writeFileSync(skillDir + "/touched.txt", "x"); ' }], expect: [/^9g:/] },
  one("a disabled family gets a working Gather button", "board-app.mjs", "if (g.live !== true) return btn(", "if (false) return btn(", /^9i:/),
  one("the page carries no token", "board-app.mjs", "+ esc(token) + ", '+ "" + ', /^9a:/),
  one("a disabled tile hides the contract's reason", "board-app.mjs", "'<p class=\"greason\">Gather disabled: ' + esc(g.reason)", "'<p class=\"greason\">Gather disabled: ' + \"x\"", /^9i:/),
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-gather.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "GATHER", scenarios, MUTANTS, scriptsDir, argv: A }));
}
