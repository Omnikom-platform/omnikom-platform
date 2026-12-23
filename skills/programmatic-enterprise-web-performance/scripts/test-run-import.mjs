// Tests for run-import.mjs (job 10): one import brings the step states and files of an old run folder into the tables, through the writer's mapper and the sink seam.
// The fake sink is the writer's own (test-run-writer.mjs, imported, never copied): run_mine refusals thrown, run_import rules 58:232-235, S-ALREADY, run_end returns the state. Invented business: Fernbrook Test Kennels.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";
import { fakeSink as writerFake, WS_KNOWN, nameProblems, SEAM_FNS } from "./test-run-writer.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WS = WS_KNOWN;
const KEYVAL = "sbp_FAKEKEYVALUE0123456789";
const START = "2026-12-01T00:00:00.000Z", ENDED = "2026-12-01T01:01:00.000Z", FRESH = "2026-12-31T01:01:00.000Z";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jsonOfSize = (n) => { const head = '{"pad":"'; return head + "x".repeat(n - head.length - 2) + '"}'; };

async function scenarios(dir) {
  const results = [], tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-import-"));
  const ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  const safe = async (name, fn) => { try { await fn(); } catch (e) { ck(name, false, "crashed: " + e.message); } };
  const lines = [];   // every output line of every case, for case j
  let I;
  try { I = await import(pathToFileURL(path.join(dir, "run-import.mjs")).href); } catch (e) { return [{ name: "run-import.mjs loads", ok: false, detail: e.message }]; }
  const pipeline = { steps: [1, 2, 3, 4, 5].map((i) => ({ id: "s" + i, module: "m", station: "st", part: null, maxAgeDays: i === 2 ? null : 30 })) };
  const put = (p, rel, text) => { const f = path.join(p, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  // a run folder: s1 RUN (one small file), s2 PARTIAL, s3 RUN (one large file), s4 BLOCKED, s5 SKIPPED
  const folder = (n, over = {}) => {
    const p = path.join(tmp, n, ".pewp"); fs.mkdirSync(p, { recursive: true });
    const e = (id, state, more = {}) => ({ id, module: "m", state, startedAt: START, endedAt: ENDED, ...more });
    const steps = over.steps || [
      e("s1", "RUN", { evidence: [put(p, "cap/a.json", '{"t":"41 Quillon Lane"}')] }), e("s2", "PARTIAL", { line: "PARTIAL: 3 of 4", evidence: [put(p, "cap/b.json", '{"t":2}')] }),
      e("s3", "RUN", { evidence: [put(p, "cap/c.json", jsonOfSize(250000))] }), e("s4", "BLOCKED", { reason: "BLOCKED: no key | unblocks: a key" }), e("s5", "SKIPPED", { rule: "off-manager", line: "SKIPPED: not for this client" }),
    ];
    put(p, "seo-run.json", JSON.stringify({ client: "Fernbrook Test Kennels", runStartedAt: START, updatedAt: ENDED, steps }));
    put(p, "position.json", JSON.stringify({ site: "fernbrook-kennels.example", step: "s5" }));
    return p;
  };
  const go = async (p, flags = [], opt = {}, ws = WS) => {
    const clock = { t: Date.parse(START) }, sink = opt.sink || writerFake({}, { ...opt, clock }), out = [];
    const code = await I.runImport({ argv: [p, "--workspace", ws, ...flags], sink, pipeline: opt.pipeline || pipeline, clock: { now: () => clock.t }, env: { SUPABASE_SERVICE_ROLE_KEY: KEYVAL }, host: "testhost", out: (l) => out.push(l), err: (l) => out.push(l) });
    lines.push(...out);
    return { code, sink, out: out.join("\n"), clock };
  };
  const steps = (s) => s.ok.filter((c) => c.fn === "run_step");

  await safe("import a: crash", async () => {
    const r = await go(folder("a")), imp = r.sink.ok.find((c) => c.fn === "run_import"), st = steps(r.sink), s1 = st[0] || { args: {} }, s2 = st[1] || { args: {} };
    ck("import a: one run_import with the workspace, the log's start, the position, the worker and again false", r.sink.ok.filter((c) => c.fn === "run_import").length === 1 && imp.args.p_workspace === WS && imp.args.p_started === START && imp.args.p_worker === "import:testhost" && imp.args.p_again === false && imp.args.p_position && imp.args.p_position.step === "s5", JSON.stringify(imp));
    ck("import a: one run_step per entry in order with its mapped state", JSON.stringify(st.map((c) => c.args.p_step + ":" + c.args.p_state)) === JSON.stringify(["s1:done", "s2:done", "s3:done", "s4:blocked", "s5:skipped"]), JSON.stringify(st.map((c) => c.args.p_step + ":" + c.args.p_state)));
    ck("import a: a step carries its documents named step/path, fresh_until = evidence time + maxAgeDays, null with no limit", s1.args.p_documents && s1.args.p_documents.length === 1 && s1.args.p_documents[0].name === "s1/cap/a.json" && s1.args.p_documents[0].kind === "evidence" && s1.args.p_fresh_until === FRESH && s2.args.p_fresh_until === null, JSON.stringify([s1.args, s2.args.p_fresh_until]));
    const rd = r.sink.ok.filter((c) => c.fn === "run_document").map((c) => c.args.p_name), last = r.sink.ok[r.sink.ok.length - 1];
    ck("import a: the run-level files go by run_document named run/<file>, then one run_end last with blocked and its error", JSON.stringify(rd) === JSON.stringify(["run/seo-run.json", "run/position.json"]) && last.fn === "run_end" && last.args.p_state === "blocked" && /\S/.test(last.args.p_error || "") && r.sink.ok.filter((c) => c.fn === "run_end").length === 1 && r.code === 0, JSON.stringify([rd, last, r.code]));
    ck("import a: no run_wait is sent for an imported entry", !r.sink.attempts.some((c) => c.fn === "run_wait"), JSON.stringify(r.sink.attempts));
    const ok = folder("a2", { steps: [{ id: "s1", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: [] }, { id: "s2", module: "m", state: "SKIPPED", rule: "x", line: "SKIPPED: x" }] });
    const r2 = await go(ok), l2 = r2.sink.ok[r2.sink.ok.length - 1];
    ck("import a: a run whose entries all settled ends done", l2.fn === "run_end" && l2.args.p_state === "done" && r2.code === 0, JSON.stringify(l2));
    const adopted = folder("a3", { steps: [{ id: "s1", module: "m", state: "RUN", adopted: true, startedAt: START, endedAt: ENDED, evidence: [] }] });
    const a3 = steps((await go(adopted)).sink)[0] || { args: {} };
    const sk4 = folder("a4", { steps: [{ id: "s1", module: "m", state: "SKIPPED", exit: 4, line: "SKIPPED: no US exit", startedAt: START, endedAt: ENDED }] });
    let a4 = { args: {} }; try { a4 = steps((await go(sk4)).sink)[0] || a4; } catch (e) { a4 = { args: { crashed: e.message } }; }
    ck("import a: an old log with a script SKIPPED (exit 4, no rule) imports with skip_reason script", a4.args.p_state === "skipped" && a4.args.p_skip_reason === "script", JSON.stringify(a4.args));
    ck("import a: a held (adopted) entry goes as skipped held with no documents", a3.args.p_state === "skipped" && a3.args.p_detail === "held" && Array.isArray(a3.args.p_documents) && a3.args.p_documents.length === 0, JSON.stringify(a3.args));
  });

  await safe("import a5: crash", async () => {
    const p = path.join(tmp, "a5", ".pewp"), up = put(path.join(tmp, "a5"), "work/table.md", "# invented");   // one folder above the run folder, as verify writes it
    const r = await go(folder("a5", { steps: [{ id: "s1", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: [up] }] }));
    const d = (((steps(r.sink)[0] || { args: {} }).args.p_documents) || [])[0] || {};
    ck("import a: a file one folder up is named with no .. part (the store refuses one)", r.code === 0 && d.name === "s1/work/table.md" && r.sink.uploads.length === 1 && r.sink.uploads[0].rel === "s1/work/table.md", JSON.stringify([r.code, d.name, r.sink.uploads]));
  });

  await safe("import b: crash", async () => {
    const r = await go(folder("b"), ["--dry"]);
    ck("import b: --dry calls nothing and prints the rows", r.sink.attempts.length === 0 && r.sink.uploads.length === 0 && r.code === 0 && /s1: done/.test(r.out) && /s4: blocked/.test(r.out), JSON.stringify([r.sink.attempts, r.sink.uploads.length, r.code, r.out.slice(0, 200)]));
  });

  await safe("import c: crash", async () => {
    const p = path.join(tmp, "c", ".pewp"); fs.mkdirSync(p, { recursive: true });
    const r = await go(p);
    ck("import c: no seo-run.json gives exit 2 naming it and calls nothing", r.code === 2 && /seo-run\.json/.test(r.out) && r.sink.attempts.length === 0, JSON.stringify([r.code, r.out]));
  });

  await safe("import d: crash", async () => {
    const p = folder("d"), clock = { t: Date.parse(START) }, sink = writerFake({}, { clock });
    const r1 = await go(p, [], { sink }), n1 = sink.ok.length;
    const r2 = await go(p, [], { sink });
    ck("import d: a second import of the same run start is refused with S-ALREADY, exit 1, nothing sent to a run", r1.code === 0 && r2.code === 1 && /S-ALREADY/.test(r2.out) && sink.ok.length === n1, JSON.stringify([r1.code, r2.code, r2.out, sink.ok.length, n1]));
    const r3 = await go(p, ["--again"], { sink }), imp = sink.ok.filter((c) => c.fn === "run_import");
    const to = (id) => sink.ok.filter((c) => c.fn === "run_step" && c.args.p_run === id).map((c) => c.args.p_step);
    ck("import d: --again passes p_again true, gets a new run id and every entry goes once to it, none to the old", r3.code === 0 && imp.length === 2 && imp[1].args.p_again === true && JSON.stringify(to("run-2")) === JSON.stringify(["s1", "s2", "s3", "s4", "s5"]) && to("run-1").length === 5, JSON.stringify([r3.code, imp.map((c) => c.args.p_again), to("run-1"), to("run-2")]));
  });

  await safe("import e: crash", async () => {
    const r = await go(folder("e"), [], { failStep: "s3" }), st = steps(r.sink), end = r.sink.ok[r.sink.ok.length - 1];
    ck("import e: rows 1 and 2 with their documents, none for 3 or after, run_end failed, exit 1", JSON.stringify(st.map((c) => c.args.p_step)) === JSON.stringify(["s1", "s2"]) && st.every((c) => c.args.p_documents.length === 1) && end.fn === "run_end" && end.args.p_state === "failed" && /\S/.test(end.args.p_error || "") && r.code === 1, JSON.stringify([st.map((c) => c.args.p_step), end, r.code]));
    ck("import e: it names the files left in storage under the run path and deletes nothing", r.out.includes("left in storage: 1 files under " + WS + "/run-1") && r.sink.uploads.length === 1, r.out + JSON.stringify(r.sink.uploads));
    const r2 = await go(folder("e2"), [], { failEnd: true });
    ck("import e: a run_end that fails prints the open run id and that run_take fails it after 15 minutes without a beat, exit 1", r2.code === 1 && /run-1/.test(r2.out) && /run_take fails it after 15 minutes without a beat/.test(r2.out), r2.out);
  });

  await safe("import f: crash", async () => {
    const e = [{ id: "s1", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: [] }, { id: "zz", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: [] }];
    const r = await go(folder("f", { steps: e }));
    ck("import f: an unknown step is named, never sent to run_step and counted in the end line", /not imported: zz \(not in pipeline\.json\)/.test(r.out) && JSON.stringify(steps(r.sink).map((c) => c.args.p_step)) === JSON.stringify(["s1"]) && /not imported 1/.test(r.out), r.out + JSON.stringify(steps(r.sink).map((c) => c.args.p_step)));
  });

  await safe("import g: crash", async () => {
    const r = await go(folder("g")), d = ((steps(r.sink)[2] || { args: {} }).args.p_documents || [])[0] || {};
    ck("import g: a 250000-byte JSON file is uploaded once by its name only (the sink adds the workspace and run) and sent as storage_path + sha256 with no body", r.sink.uploads.length === 1 && r.sink.uploads[0].rel === "s3/cap/c.json" && d.storage_path === "ws/run-1/" + "s3/cap/c.json" && d.sha256 === sha(Buffer.from(jsonOfSize(250000))) && d.body === undefined, JSON.stringify([r.sink.uploads, d]));
  });

  await safe("import h: crash", async () => {
    const p = path.join(tmp, "h", ".pewp"), ev = [];
    for (let i = 0; i < 205; i++) ev.push(put(p, "cap/f" + String(i).padStart(3, "0") + ".json", '{"i":' + i + "}"));
    const r = await go(folder("h", { steps: [{ id: "s1", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: ev, evidenceCount: 205 }] })), a = (steps(r.sink)[0] || { args: {} }).args;
    ck("import h: 205 files send 200 in one call and the detail says evidence: 200 of 205", a.p_documents && a.p_documents.length === 200 && /evidence: 200 of 205/.test(a.p_detail || ""), JSON.stringify([a.p_documents && a.p_documents.length, a.p_detail]));
  });

  await safe("import i: crash", async () => {
    const gaps = (s, from) => { const b = s.beats.slice(); const g = []; for (let i = 1; i < b.length; i++) g.push(b[i] - b[i - 1]); return Math.max(...g); };
    const plain = [1, 2, 3, 4].map((i) => ({ id: "s" + (i > 3 ? 3 : i), module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: [] })).slice(0, 3);
    const r1 = await go(folder("i1", { steps: plain }), [], { cost: { run_step: 180000 } });
    ck("import i: no gap over 5 minutes between beats across entries (fake clock)", r1.sink.ok.filter((c) => c.fn === "run_beat").length >= 3 && gaps(r1.sink) <= 300000, JSON.stringify(r1.sink.beats));
    const p = path.join(tmp, "i2", ".pewp"), big = [0, 1, 2, 3].map((i) => put(p, "cap/big" + i + ".json", jsonOfSize(250000 + i)));
    const r2 = await go(folder("i2", { steps: [{ id: "s1", module: "m", state: "RUN", startedAt: START, endedAt: ENDED, evidence: big }] }), [], { upCost: 180000 });
    ck("import i: no gap over 5 minutes inside one entry's uploads (fake clock)", r2.sink.uploads.length === 4 && gaps(r2.sink) <= 300000, JSON.stringify(r2.sink.beats));
  });

  await safe("import k: crash", async () => {
    const bad = await go(folder("k1"), [], {}, "ws-1");
    ck("import k: a --workspace that is not a uuid exits 2 naming the flag and calls nothing", bad.code === 2 && /--workspace/.test(bad.out) && bad.sink.attempts.length === 0, JSON.stringify([bad.code, bad.out, bad.sink.attempts]));
    const unk = await go(folder("k2"), [], {}, "99999999-2222-4333-8444-555555555555");
    ck("import k: a uuid the database does not know is refused with S-NOT-FOUND, exit 1, no run_step", unk.code === 1 && /S-NOT-FOUND/.test(unk.out) && !steps(unk.sink).length, JSON.stringify([unk.code, unk.out]));
    const r = await go(folder("k3")), imp = r.sink.ok.find((c) => c.fn === "run_import"), later = r.sink.ok.filter((c) => c.fn !== "run_import");
    ck("import k: every call after run_import carries the import's worker and the run's id (the fake refuses any other with the run_mine text)", later.length > 8 && later.every((c) => c.args.p_worker === imp.args.p_worker && c.args.p_run === "run-1") && !r.sink.refused.length && r.code === 0, JSON.stringify([later.length, r.sink.refused]));
    const w = writerFake({}, {}); const id = await w.call("run_import", { p_workspace: WS, p_position: {}, p_started: START, p_worker: "w1" });
    await w.call("run_end", { p_run: id, p_worker: "w1", p_state: "done" });
    const e1 = await w.call("run_step", { p_run: id, p_worker: "w1", p_step: "s1", p_state: "done" }).catch((e) => e.message), e2 = await w.call("run_beat", { p_run: "run-9", p_worker: "w1" }).catch((e) => e.message);
    ck("import k: the shared fake refuses a call on an ended run, or an unknown run, with the thrown run_mine text", e1 === "S-RUN-STATE: this run is not running under this worker" && e2 === e1, JSON.stringify([e1, e2]));
  });

  // job 10b: run-import.mjs through the REAL makeRunSink (spawn and fetch injected; no network, no database)
  await safe("import m: crash", async () => {
    const { makeRunSink } = await import(pathToFileURL(path.resolve(HERE, "../../../tools/omnikom-cli/lib/run-sink.mjs")).href);
    const RUN = "33333333-3333-4333-8333-333333333333", sqls = [], urls = [], built = [];
    const spawn = (c, a, o) => { const q = String((o && o.input) || ""); sqls.push(q); return { status: 0, stdout: JSON.stringify([{ v: /select service\.run_import\(/.test(q) ? RUN : null }]) + "\n", stderr: "" }; };
    const fetchF = async (url) => { urls.push(url); return { ok: true, status: 200, text: async () => "{}" }; };
    const env = { STAGING_DB_URL: "postgres://u:pw@db.staging.test:5432/postgres", STAGING_SUPABASE_REF: "abcdref", STAGING_SUPABASE_SECRET_KEY: KEYVAL };
    const out = [], clock = { t: Date.parse(START) };
    const code = await I.runImport({ argv: [folder("m"), "--workspace", WS], makeSink: (o) => { built.push(o); return makeRunSink({ ...o, spawn, fetch: fetchF }); }, pipeline, clock: { now: () => clock.t }, env, host: "testhost", out: (l) => out.push(l), err: (l) => out.push(l) });
    const want = WS + "/" + RUN + "/s3/cap/c.json";
    ck("import m: through the real sink the SQL has run_import first and every later call carries the returned run id", /select service\.run_import\(/.test(sqls[0] || "") && sqls.length > 8 && sqls.slice(1).every((q) => q.includes("p_run => '" + RUN + "'::uuid")) && code === 0 && out.join("\n").includes("import: run " + RUN), JSON.stringify([code, sqls.length, sqls.slice(0, 2).map((q) => q.slice(0, 90)), out.slice(0, 4)]));
    ck("import m: the storage URL holds <ws>/<run>/<name> exactly once", urls.length === 1 && urls[0] === "https://abcdref.supabase.co/storage/v1/object/audit/" + want && urls[0].split(WS).length === 2 && urls[0].split(RUN).length === 2, JSON.stringify(urls));
    ck("import m: the sink is built with the environment, the workspace and the worker, and no run id", built.length === 1 && built[0].workspaceId === WS && built[0].worker === "import:testhost" && built[0].env === env && built[0].runId === undefined, JSON.stringify(Object.keys(built[0] || {})));
    ck("import m: every p_ name sent is a parameter of its function in migration 58, and all six functions are in the file", nameProblems(sqls).length === 0 && SEAM_FNS.every((f) => sqls.some((q) => q.includes("service." + f + "(")) || f === "run_wait" ), JSON.stringify(nameProblems(sqls)));
    ck("import m: the default entry names a file that is in the tree (the real sink)", typeof I.REAL_SINK === "string" && fs.existsSync(path.resolve(HERE, I.REAL_SINK)) && /run-sink\.mjs$/.test(I.REAL_SINK), String(I.REAL_SINK));
    const open = await I.runImport({ argv: [folder("m2"), "--workspace", WS], makeSink: (o) => { const s = makeRunSink({ ...o, spawn: (c, a, x) => ({ status: 0, stdout: '[{"v":null}]\n', stderr: "" }), fetch: fetchF }); return s; }, pipeline, clock: { now: () => clock.t }, env, host: "testhost", out: () => {}, err: () => {} });
    ck("import m: a run_import that answers no id is refused, never a run of null", open === 1, String(open));
  });

  await safe("import f: crash", async () => {
    const r = await go(folder("f")), fam = r.sink.ok.filter((c) => c.fn === "run_families"), seq = r.sink.ok.map((c) => c.fn);
    const fi = seq.indexOf("run_families"), lastDoc = seq.lastIndexOf("run_document");
    ck("import f: ONE run_families after the run_document calls and before run_end, with the import's run id", fam.length === 1 && fi > lastDoc && seq[seq.length - 1] === "run_end" && seq[seq.length - 2] === "run_families" && fam[0].args.p_run === "run-1" && (fam[0].args.p_rows || []).length === 14, JSON.stringify([seq.slice(-4), fam.length]));
    const q = await go(folder("f2"), [], { famErr: "I-ANSWER families: A family is sent twice." }), qs = q.sink.ok.map((c) => c.fn);
    ck("import f2: a refused run_families is one line, run_end still sent last, exit code unchanged", q.out.split("\n").filter((l) => /DB FAMILIES/.test(l)).join("|") === "DB FAMILIES: not written (I-ANSWER)" && qs[qs.length - 1] === "run_end" && q.code === r.code && q.sink.attempts.filter((c) => c.fn === "run_families").length === 1, JSON.stringify([q.code, r.code, q.out.slice(-300)]));
  });

  await safe("import j: crash", async () => {
    const all = lines.join("\n");
    ck("import j: the key value and the business name, domain and address are in no output line", lines.length > 20 && !all.includes(KEYVAL) && !/fernbrook|quillon/i.test(all), all.slice(0, 300));
  });
  return results;
}

const MUTANTS = [
  { name: "import: run_families not sent", patches: [{ file: "run-import.mjs", from: 'sink.call("run_families"', to: 'sink.noop("run_families"' }], expect: [/^import f: ONE/] },
  { name: "import: run_families sent after run_end", patches: [{ file: "run-import.mjs", from: '  try { const f = familiesOf(pewp); await sink.call("run_families", { p_run: runId, p_worker: worker, p_rows: f.rows, p_client: f.client }); } catch (e) { say("DB FAMILIES: not written (" + codeOf(e) + ")"); }\n', to: "" }], expect: [/^import f: ONE/] },
  { name: "import: a refused run_families fails the import", patches: [{ file: "run-import.mjs", from: 'say("DB FAMILIES: not written (" +', to: 'failedAt = "families"; say("DB FAMILIES: not written (" +' }], expect: [/^import f2/] },
  { name: "import: the upload path carries the prefix twice", patches: [{ file: "run-import.mjs", from: "await sink.upload(name, bytes);", to: "await sink.upload(ws + \"/\" + run + \"/\" + name, bytes);" }], expect: [/^import g/, /^import m: the storage URL/] },
  { name: "import: the entry cannot build the real sink", patches: [{ file: "run-import.mjs", from: "lib/run-sink.mjs\";", to: "lib/run-sink-gone.mjs\";" }], expect: [/^import m: the default entry/] },
  { name: "import: the run id is never bound", patches: [{ file: "run-import.mjs", from: "if (typeof sink.setRun === \"function\") sink.setRun(runId);", to: "" }], expect: [/^import m: through the real sink/] },
  { name: "import: a non-uuid workspace sent", patches: [{ file: "run-import.mjs", from: "if (!/^[0-9a-f]{8}", to: "if (false && !/^[0-9a-f]{8}" }], expect: [/^import k: a --workspace/] },
  { name: "import: an entry skipped", patches: [{ file: "run-import.mjs", from: "for (const p of plan) {\n      const { step, entry, row } = p,", to: "for (const p of plan) {\n      if (p.step.id === \"s2\") continue;\n      const { step, entry, row } = p," }], expect: [/^import a: one run_step per entry/] },
  { name: "import: end state always done", patches: [{ file: "run-import.mjs", from: "const state = failedAt || n(\"failed\") ? \"failed\" : open ? \"blocked\" : \"done\";", to: "const state = \"done\";" }], expect: [/^import a: the run-level/, /^import e: rows 1 and 2/] },
  { name: "import: --dry calls the sink", patches: [{ file: "run-import.mjs", from: "if (dry) {", to: "if (dry) { await sink.call(\"run_beat\", {});" }], expect: [/^import b/] },
  { name: "import: --again not passed as p_again", patches: [{ file: "run-import.mjs", from: "p_again: again }", to: "p_again: false }" }], expect: [/^import d: --again/] },
  { name: "import: a sink failure leaves the run open", patches: [{ file: "run-import.mjs", from: "try { ended = await sink.call(\"run_end\"", to: "try { if (failedAt) throw new Error(\"x\"); ended = await sink.call(\"run_end\"" }], expect: [/^import e: rows 1 and 2/] },
  { name: "import: an unknown step sent to run_step", patches: [{ file: "run-import.mjs", from: "if (!step) { unknown.push(entry.id);", to: "if (!step) { plan.push({ step: { id: entry.id }, entry, row: toRows({}, entry) }); unknown.push(entry.id);" }], expect: [/^import f/] },
  { name: "import: a step's documents sent by run_document", patches: [{ file: "run-import.mjs", from: "for (const x of f.use) documents.push(await docOf(runId, x.name, x.abs));", to: "for (const x of f.use) { const d = await docOf(runId, x.name, x.abs); await sink.call(\"run_document\", { p_run: runId, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: null, p_sha256: null }); }" }], expect: [/^import a: a step carries/, /^import e: rows 1 and 2/] },
  { name: "import: a body over 200000 bytes sent inline", patches: [{ file: "run-import.mjs", from: "if (bytes.length <= LIMITS.body) {", to: "if (bytes.length <= 300000) {" }], expect: [/^import g/] },
  { name: "import: more than 200 documents in one call", patches: [{ file: "run-import.mjs", from: "if (use.length > LIMITS.docs) {", to: "if (use.length > 100000) {" }], expect: [/^import h/] },
  { name: "import: a document name without its step", patches: [{ file: "run-import.mjs", from: "const name = id + \"/\" + docName(pewp, abs);", to: "const name = docName(pewp, abs);" }], expect: [/^import a: a step carries/] },
  { name: "import: no run_beat between entries", patches: [{ file: "run-import.mjs", from: "      await beat(runId);\n", to: "" }], expect: [/^import i: no gap over 5 minutes between beats/] },
  { name: "import: no run_beat inside one entry's uploads", patches: [{ file: "run-import.mjs", from: "if (clock.now() - lastBeat >= BEAT_AFTER_MS) await beat(run);", to: "" }], expect: [/^import i: no gap over 5 minutes inside/] },
  { name: "import: the exit-4 fallback dropped", patches: [{ file: "lib-run-writer.mjs", from: ' || (!entry.rule && !entry.skippedBy && entry.exit === 4 ? "script" : null)', to: "" }], expect: [/^import a: an old log with a script SKIPPED/] },
];
process.exitCode = await main({ label: "RUN IMPORT", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
