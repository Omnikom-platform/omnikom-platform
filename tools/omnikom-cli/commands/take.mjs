// seo take [--once] --target staging [--worker <name>] [--json]   the laptop takes queued audit runs (job 5b of the internal client dashboard)
// Beta only: take connects with the staging owner URL (STAGING_DB_URL by name); the production port replaces it with a signed machine call. Any other --target is refused (BLOCKED, exit 3).
// One round: service.run_take(worker) (migration 58) answers the oldest queued run (its id, workspace, slug and frozen position) or null. A run is worked in this order:
// its position goes to {pewp}/position.json, `seo run <key> --client <slug>` runs as a child (the key is the run's site url when its position names one, else profile:<slug>), service.run_beat(run, worker) is called every minute while it runs, then
// service.run_end(run, worker, done | failed, error). Exit 0 of the child is done; any other exit is failed with its last stderr line. The steps, documents and waits of the run are
// written by AUDIT's writer (service.run_step, run_document, run_wait), never here. --once takes at most one run and returns; without it the loop polls every 30 seconds until it is stopped.
// UNPROVEN until AUDIT's writer lands: the shape of position.json that the engine reads.
// A resumed run (job 7c): a taken run that already has step rows runs `seo resume`, not `seo run`, and only when its run folder is on this laptop (that folder holds db-outbox.jsonl with a call of this run);
// otherwise take starts no child and ends the run blocked with RESUME-NO-FOLDER. Beta limit: a resume runs only on the laptop that took the run.
// Before the child of a resume, each confirmed 'confirm.profile' answer of the run's position is signed by confirm-profile.mjs (signProfiles); a refusal ends the run blocked with its line.
// Before the child, each CONFIRMED approval answer (business_answers 'approval.<kind>' of this run's workspace) is signed into the run folder by the skill's approve.mjs with --by <the confirming staff member>,
// only when the file's sha256 is the one the person read; an approval step that waits for a person and is not signed makes the run wait again (service.run_wait), with the reason, and no child starts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Usage, Blocked } from '../lib/errors.mjs';
import { PipelineError } from '../lib/seo-manifest.mjs';
import { resolveTarget } from '../lib/target.mjs';
import { makeSql, lit, uuidLit } from '../lib/sql.mjs';
import { importRepo } from '../lib/repo.mjs';
import { makeRunSink } from '../lib/run-sink.mjs';
import { redact } from '../lib/redact.mjs';
import { defaultEnvIfThere } from '../lib/default-env.mjs';
import { result } from '../lib/ctx.mjs';
import { ensureCollector } from '../lib/collector-deps.mjs';

const OMNIKOM = fileURLToPath(new URL('../omnikom.mjs', import.meta.url));
export const BEAT_MS = 60000, IDLE_MS = 30000, SEO_MINUTES = 360;
const WORKER = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$/;

// pewpOf(slug, key): the run folder's .pewp of the key (seo.mjs hands it over: the skill folder is its to know)
export async function takeVerb(ctx, pewpOf) {
  const f = ctx.flags;
  if (ctx.positionals.length > 2) throw new Usage(`seo take: unexpected argument '${ctx.positionals[2]}'`);
  for (const k of Object.keys(f)) if (!['once', 'target', 'worker', 'json'].includes(k)) throw new Usage(`seo take takes no --${k}`);
  if (f.target !== 'staging') throw new Blocked('take connects with the staging owner URL (beta only): it runs for --target staging and for no other target', 'run it with --target staging');
  const worker = f.worker === undefined ? `take-${hostname()}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80) : f.worker;
  if (typeof worker !== 'string' || !WORKER.test(worker)) throw new Usage('--worker is 1 to 80 letters, digits and . _ : @ -');
  const sql = makeSql({ url: resolveTarget('staging', ctx.env).dbUrl, spawn: ctx.spawn, env: ctx.env });
  ensureCollector(ctx);   // COLLECTOR-DEPS: the locked packages are installed before any run is claimed
  const rounds = f.once ? 1 : Infinity;
  const took = [];
  for (let i = 0; i < rounds; i++) {
    const r = sql.scalar(`service.run_take(${lit(worker)})`);
    if (!r.ok) throw new Blocked(`could not take a run: ${r.message}`, 'check STAGING_DB_URL and that migration 58 is applied on staging');
    if (r.value) { const t = await work(ctx, sql, worker, r.value, pewpOf); if (!t.notes && r.value.notes) t.notes = r.value.notes; took.push(t); }
    else if (!f.once) await ctx.sleep(IDLE_MS);
  }
  const text = took.length ? took.map(t => `run ${t.run} (${t.slug}${t.kind ? `, ${t.kind}` : ''}): ${t.state}${t.error ? ` (${t.error})` : ''}${(t.notes || []).map(x => `\n  ${x}`).join('')}`).join('\n') : 'no run is queued';
  return result(!took.some(t => t.state === 'failed'), took.some(t => t.state === 'failed') ? 'TAKE-FAILED' : 'ok', { text, worker, took });
}

// job 7c: the approval kinds a person signs, the file each signs (approve.mjs FILE_KINDS) and the pipeline step that waits for each
// the maps live once, in the skill's lib-approval-files.mjs (the run writer reads them too, to send the file a person approves)
const { APPROVAL_FILE, APPROVAL_STEP } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-approval-files.mjs');
const { SHEET_WAIT_START } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-phrase-sheet.mjs');
// the run key: the site url as stored when the position names an http(s) site, else profile:<slug>
export const keyOf = (position, slug) => (position && typeof position.site === 'string' && /^https?:\/\//i.test(position.site) ? position.site : `profile:${slug}`);
const lastLine = s => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).pop() || '';

// the run folder of THIS run is on this laptop: <pewp>/db-outbox.jsonl holds a call line with run = this id
function ownsFolder(pewp, id) {
  const file = join(pewp, 'db-outbox.jsonl');
  if (!existsSync(file)) return false;
  return readFileSync(file, 'utf8').split(/\r?\n/).some(l => { try { return JSON.parse(l).run === id; } catch { return false; } });
}

// the ONE query of the confirmed approval answers (take signs them, seo resume by command reads them): by the run's workspace id, or by the run id (joined to the run's workspace)
export const approvalAnswersSql = ({ workspace, run }) => `select a.question, a.value, a.confirmed_by, to_jsonb(s)->>'name' as name from public.business_answers a left join public.staff s on s.user_id = a.confirmed_by ${run ? `join public.audit_runs r on r.workspace_id = a.workspace_id where r.id = ${uuidLit(run)}` : `where a.workspace_id = ${uuidLit(workspace)}`} and a.item = '' and a.question like 'approval.%' and a.confirmed_at is not null order by a.question`;
// the ONE file check: the approved file exists and its raw bytes have the sha256 the person read
export const approvalFileOk = (file, want) => !!want && existsSync(file) && createHash('sha256').update(readFileSync(file)).digest('hex') === want;
// the kinds a resume by command may count as signed: approved in the database AND the file in the run folder is the one approved (read only, nothing is written); changed = approved but the file differs or is gone
export function approvedKinds(answers, pewp) {
  const signed = new Set(), changed = new Set();
  for (const a of answers) {
    if (!a.value || typeof a.value !== 'object' || a.value.approved !== true) continue;
    const kind = String(a.question).slice('approval.'.length);
    if (APPROVAL_FILE[kind] && !approvalFileOk(join(pewp, ...APPROVAL_FILE[kind].split('/')), a.value.sha256)) { changed.add(kind); continue; }
    signed.add(kind);
  }
  return { signed, changed };
}

// sign every confirmed approval of this run's workspace; answers { notes, signed: Set of kinds, reasons: { kind: why } } or throws Blocked
function signApprovals(ctx, sql, run, pewp, key) {
  const skill = ctx.seo && ctx.seo.skillDir ? resolve(ctx.seo.skillDir) : join(ctx.repo, 'skills', 'programmatic-enterprise-web-performance');
  const q = sql.rows(approvalAnswersSql({ workspace: run.workspace_id }));
  if (!q.ok) throw new Blocked(`could not read the approvals of run ${run.id}: ${q.message}`, 'check STAGING_DB_URL and that migrations 56 and 57 are applied on staging');
  const out = { notes: [], signed: new Set(), reasons: {} };
  for (const a of q.rows) {
    const kind = String(a.question).slice('approval.'.length);
    if (!APPROVAL_FILE[kind]) continue;
    const file = join(pewp, ...APPROVAL_FILE[kind].split('/'));
    const want = a.value && typeof a.value === 'object' ? a.value.sha256 : null;
    if (a.value && a.value.approved !== true) {
      out.reasons[kind] = 'the person did not approve it';
      out.notes.push(`NOT SIGNED: ${kind}: the person did not approve it`);
      continue;
    }
    if (!approvalFileOk(file, want)) {
      out.reasons[kind] = 'the file changed since it was read';
      out.notes.push(`NOT SIGNED: ${kind}: the file changed since it was read`);
      continue;
    }
    const by = a.name && !String(a.name).includes('@') ? String(a.name) : `staff:${a.confirmed_by}`;
    const r = ctx.spawn(process.execPath, [join(skill, 'scripts', 'approve.mjs'), key, kind, '--cwd', skill, '--by', by], { encoding: 'utf8', cwd: skill, env: ctx.env, timeout: 120000 });
    if (r.status === 0) { out.signed.add(kind); out.notes.push(`signed: ${kind} by ${by}`); continue; }
    const why = redact(lastLine(r.stdout) || lastLine(r.stderr) || 'approve.mjs did not finish', ctx.env).slice(0, 200);
    out.reasons[kind] = why;
    out.notes.push(`NOT SIGNED: ${kind}: ${why}`);
  }
  return out;
}

// PROFILE-CONFIRM-SCREEN slice B: each CONFIRMED 'confirm.profile' answer of the run's frozen position (item = place id, value { answer, link? }, confirmed_by_name) is signed into the run folder by
// the skill's confirm-profile.mjs before the child starts. Answers the line that ends the run blocked (a refusal, or no confirming name: never "--by unknown"), or null.
function signProfiles(ctx, answers, pewp) {
  const skill = ctx.seo && ctx.seo.skillDir ? resolve(ctx.seo.skillDir) : join(ctx.repo, 'skills', 'programmatic-enterprise-web-performance');
  for (const a of answers) {
    if (!a || a.question !== 'confirm.profile' || !a.confirmed_at) continue;
    const v = a.value && typeof a.value === 'object' ? a.value : {}, place = String(a.item || '');
    const by = typeof a.confirmed_by_name === 'string' ? a.confirmed_by_name.trim() : '';
    if (!by || by.includes('@')) return `PROFILE-NOT-SIGNED: place ${place.slice(0, 40)} has a confirmed answer but no staff name to sign it with; confirm it again from the board`;
    if (typeof v.answer !== 'string' || !v.answer.trim()) return `PROFILE-NOT-SIGNED: place ${place.slice(0, 40)} has a confirmed answer but no answer text; confirm it again from the board`;
    const args = [join(skill, 'scripts', 'confirm-profile.mjs'), pewp, '--place', place, '--answer', v.answer.trim()];
    if (typeof v.link === 'string' && v.link.trim()) args.push('--link', v.link.trim());
    args.push('--by', by);
    const r = ctx.spawn(process.execPath, args, { encoding: 'utf8', cwd: skill, env: ctx.env, timeout: 120000 });
    if (r.status !== 0) return `PROFILE-NOT-SIGNED: place ${place.slice(0, 40)}: ${lastLine(r.stdout) || lastLine(r.stderr) || 'confirm-profile.mjs did not finish'}`;
  }
  return null;
}

// the ONE rule of an open approval (take and seo resume by command): an approve-* step still pending, or waiting for a person (run_wait, migration 58, until a claim or a resume), with its detail whose kind is not in `signed`
export const approvalKind = step => APPROVAL_STEP[step];
export const openApprovals = (steps, signed) => steps.filter(x => (x.state === 'pending' || x.state === 'waiting_person') && APPROVAL_STEP[x.step] && String(x.detail || '').trim() && !signed.has(APPROVAL_STEP[x.step]));

// a taken run that already has step rows is a resume: the folder gate, the signatures, the wait. Answers null (go on and resume) or the result of the run.
async function resumeGate(ctx, sql, worker, run, pewp, steps, key) {
  if (!ownsFolder(pewp, run.id)) {
    const line = redact(`RESUME-NO-FOLDER: run ${run.id} was taken on another laptop or its folder is gone (looked under ${key}), or the site changed since the first take; queue a new run`, ctx.env).substring(0, 300);
    const b = sql.exec(`select service.run_end(${uuidLit(run.id)}, ${lit(worker)}, 'blocked', ${lit(line)});`);
    if (!b.ok) throw new Blocked(`could not end run ${run.id}: ${b.message}`, 'the run was failed as stale or is held by another worker');
    return { run: run.id, slug: run.slug, state: 'blocked', error: line };
  }
  // PHRASESHEET: the run waits on the phrase sheet (the seeds step); the press on Resume is the person's "sheet ok": mark it (the sheet's hash) before the child runs seeds again; a sheet changed later is not ok (markOk hashes it now)
  if (steps.some(x => x.step === 'seeds' && x.state === 'pending' && String(x.detail || '').startsWith(SHEET_WAIT_START))) {
    try { (await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-phrase-sheet.mjs')).markOk(pewp); }
    catch (e) { return endBlocked(ctx, sql, worker, run, undefined, `PHRASE-SHEET-NOT-OK: the phrase sheet could not be marked ok: ${noPaths(String((e && e.message) || e), pewp)}`); }
  }
  const s = signApprovals(ctx, sql, run, pewp, key);
  const open = openApprovals(steps, s.signed);
  if (open.length) {
    const kind = APPROVAL_STEP[open[0].step];
    const need = `approval of ${kind}: ${s.reasons[kind] || 'no confirmed approval yet'}`.substring(0, 300);
    // the file may have changed since the writer sent it: send the writer's approval document again (same run, kind, name: the row is replaced), before the wait; a file over the body limit goes up by the same upload the writer uses (storage_path + the new sha256, no body)
    const sink = makeRunSink({ env: ctx.env, spawn: ctx.spawn, fetch: ctx.fetch, runId: run.id, worker, workspaceId: run.workspace_id });
    // approval-not-sent: a file that cannot be sent again ends the run blocked with the reason, never a wait on a stale or missing document
    let d = null, why = null;
    try { d = await (await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run-writer.mjs')).approvalDocOf(pewp, open[0].step, sink.upload); if (!d) why = 'the file is not in the run folder'; } catch (e) { why = String((e && e.message) || e); }
    if (d) { const sent = sql.exec(`select service.run_document(${uuidLit(run.id)}, ${lit(worker)}, ${lit(d.kind)}, ${lit(d.name)}, ${d.body === undefined ? 'null' : lit(JSON.stringify(d.body)) + '::jsonb'}, ${d.storage_path ? lit(d.storage_path) : 'null'}, ${lit(d.sha256)});`); if (!sent.ok) why = String(sent.message || 'the database refused it'); }
    if (why !== null) {
      const line = redact(`APPROVAL-NOT-SENT: the ${kind} file could not be sent to be checked again: ${noPaths(why, pewp)}`, ctx.env).substring(0, 300);
      const b = sql.exec(`select service.run_end(${uuidLit(run.id)}, ${lit(worker)}, 'blocked', ${lit(line)});`);
      if (!b.ok) throw new Blocked(`could not end run ${run.id}: ${b.message}`, 'the run was failed as stale or is held by another worker');
      return { run: run.id, slug: run.slug, state: 'blocked', error: line };
    }
    const w = sql.exec(`select service.run_wait(${uuidLit(run.id)}, ${lit(worker)}, ${lit(open[0].step)}, ${lit(need)});`);
    if (!w.ok) throw new Blocked(`could not make run ${run.id} wait: ${w.message}`, 'the run is held by another worker or has no such step');
    return { run: run.id, slug: run.slug, state: 'waiting_person', error: null, notes: s.notes };
  }
  run.notes = s.notes;
  return null;
}

const endBlocked = (ctx, sql, worker, run, kind, text) => {
  const line = redact(text, ctx.env).substring(0, 300);
  const b = sql.exec(`select service.run_end(${uuidLit(run.id)}, ${lit(worker)}, 'blocked', ${lit(line)});`);
  if (!b.ok) throw new Blocked(`could not end run ${run.id}: ${b.message}`, 'the run was failed as stale or is held by another worker');
  return { run: run.id, slug: run.slug, kind, state: 'blocked', error: line };
};
// the reason a refused child leaves: its first "ERROR " line (stderr, then stdout), else its last line (stderr, then stdout)
const sayOf = r => {
  const lines = x => String(x || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const err = lines(r.stderr), out = lines(r.stdout), isErr = l => l.startsWith('ERROR ');
  return err.find(isErr) || out.find(isErr) || err.pop() || out.pop() || '';
};

// TAKE-WRITES-INTAKE: the intake answers of a run, from its frozen snapshot only. A confirmed answer (confirmed_at text, and confirmed_by_name or, when the name is null, confirmed_by text) is written as
// { value, answeredBy: { by: "staff:NAME" (or "staff:UUID" with no name), delegatedBy: "owner", at: CONFIRMED_AT } }; an unconfirmed one is not written; market.country and market.language fall back to US and en stamped "default".
// Keys are the profile-inputs.json names (the same as the question names); name comes from run.name and carries the stamp of the latest confirmation (none confirmed = no name).
const INTAKE_KEYS = ['kind', 'offer', 'audience', 'goals', 'competitors', 'brand.constraints', 'existing.searchConsole', 'launchState', 'existing.businessProfile'];
// A place answer is { kind: branch|served, city, state, address? }; intake wants [{ name, address, serviceArea }]. A branch is a location "CITY, ST"; the served places go on the first location (no branch: the first served place is the location).
export function locationsOf(values) {
  const ok = (Array.isArray(values) ? values : []).filter(v => v && typeof v === 'object' && typeof v.city === 'string' && v.city.trim() && typeof v.state === 'string' && v.state.trim());
  const name = v => v.city.trim() + ', ' + v.state.trim(), served = ok.filter(v => v.kind === 'served').map(name);
  const locs = ok.filter(v => v.kind === 'branch').map(v => ({ name: name(v), address: v.address ?? null, serviceArea: [] }));
  if (!locs.length && served.length) locs.push({ name: served[0], address: null, serviceArea: [] });
  if (locs.length) locs[0].serviceArea = served;
  return locs;
}
export function intakeAnswersOf(answers, name) {
  const txt = v => typeof v === 'string' && v.trim() !== '';
  const stamp = a => ({ by: 'staff:' + (txt(a.confirmed_by_name) ? a.confirmed_by_name : a.confirmed_by), delegatedBy: 'owner', at: a.confirmed_at });
  const list = (Array.isArray(answers) ? answers : []).filter(a => a && typeof a === 'object' && txt(a.question) && txt(a.confirmed_at) && (txt(a.confirmed_by_name) || txt(a.confirmed_by)));
  const one = q => list.filter(a => a.question === q).pop();
  const out = {}, put = (key, a, value) => { out[key] = { value, answeredBy: stamp(a) }; };
  const site = one('position.site');
  if (site) { put('domain', site, site.value === 'none' ? 'not decided yet' : site.value); put('existing.site', site, site.value === 'none' ? null : site.value); }
  const places = list.filter(a => a.question === 'position.place');
  const locs = locationsOf(places.map(a => a.value));
  if (locs.length) put('locations', places[places.length - 1], locs);
  const profile = one('position.profile');
  if (profile) put('existing.businessProfile', profile, profile.value === 'none' ? null : profile.value);
  for (const [q, key] of [['position.country', 'market.country'], ['position.language', 'market.language']]) {
    const a = one(q);
    if (a) put(key, a, a.value); else out[key] = { value: key === 'market.country' ? 'US' : 'en', answeredBy: 'default' };
  }
  for (const key of INTAKE_KEYS) { const a = one(key); if (a && !out[key]) put(key, a, a.value); }
  // HEAD, 2026-12-23 4:02 AM: the typed trade and phone (intake picks the trade file from the words of 'kind'; a given kind stands)
  for (const [q, key] of [['position.type', 'kind'], ['business.phone', 'phone']]) { const a = one(q); if (a && !out[key]) put(key, a, a.value); }
  const last = list.reduce((m, a) => (!m || a.confirmed_at > m.confirmed_at ? a : m), null);
  if (txt(name) && last) put('name', last, name);
  return out;
}
const writeIntake = (pewp, answers, name) => {
  const file = join(pewp, 'intake-answers.json');
  let kept = {};
  try { const old = JSON.parse(readFileSync(file, 'utf8')); if (old && typeof old === 'object' && !Array.isArray(old)) kept = old; } catch { /* absent or unreadable: start fresh */ }
  writeFileSync(file, JSON.stringify({ ...kept, ...intakeAnswersOf(answers, name) }, null, 1) + '\n');
};

async function work(ctx, sql, worker, run, pewpOf) {
  const snap = run.position || {}, answers = Array.isArray(snap.answers) ? snap.answers : [];
  const position = answers.some(a => a && typeof a.question === 'string' && a.question.startsWith('position.')) ? (await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs')).positionOf(answers) : null;
  const key = keyOf(position, run.slug);
  let pewp;
  try { pewp = pewpOf(run.slug, key); } catch (e) { if (e instanceof Blocked || e instanceof PipelineError) return endBlocked(ctx, sql, worker, run, undefined, e.message); throw e; }
  const st = sql.rows(`select step, state, detail from public.audit_run_steps where run_id = ${uuidLit(run.id)}`);
  if (!st.ok) throw new Blocked(`could not read the steps of run ${run.id}: ${st.message}`, 'check STAGING_DB_URL and that migration 56 is applied on staging');
  const resumed = st.rows.length > 0;
  if (resumed) { const held = await resumeGate(ctx, sql, worker, run, pewp, st.rows, key); if (held) return held; }
  const kind = run.kind === undefined || run.kind === null ? 'full' : String(run.kind);   // job 7g: no kind key = full (an old run_take)
  if (!resumed && kind !== 'full' && kind !== 'missing') return endBlocked(ctx, sql, worker, run, kind, `UNKNOWN-KIND: run ${run.id} has kind '${kind.slice(0, 40)}': take starts only full or missing runs`);
  // GATHER-AGAIN part 2: run.family = one family of the board; the step map is gather-gate's familySteps (a test hands a fake in ctx.seo.familySteps); a family is a kind missing run
  let fam = null;
  if (run.family !== undefined && run.family !== null) {
    const fname = String(run.family);
    if (!resumed && kind !== 'missing') return endBlocked(ctx, sql, worker, run, kind, `UNKNOWN-KIND: run ${run.id} has family '${fname.slice(0, 40)}' on kind '${kind.slice(0, 40)}': a family runs only as kind missing`);
    try { fam = await ((ctx.seo && ctx.seo.familySteps) || (await importRepo('skills/programmatic-enterprise-web-performance/scripts/gather-gate.mjs')).familySteps)(fname); } catch (e) { return endBlocked(ctx, sql, worker, run, kind, `UNKNOWN-FAMILY: ${String((e && e.message) || e).slice(0, 200)}`); }
    if (fam.blocked !== undefined) return endBlocked(ctx, sql, worker, run, kind, String(fam.blocked || `family ${fname.slice(0, 40)} is not gathered yet`));
  }
  let fresh = false;
  if (!resumed) {
    // the walls: each ends the run blocked and writes nothing
    const own = (() => { try { return JSON.parse(readFileSync(join(pewp, 'run-key.json'), 'utf8')).key === key; } catch { return false; } })();
    if (key.startsWith('profile:') && existsSync(dirname(pewp)) && !own) return endBlocked(ctx, sql, worker, run, kind, `${noPaths(dirname(pewp), ctx.repo)} already exists and is not the run of ${key} (it has no run-key.json for it): choose another slug, or put the folder's run-key.json back`);
    const { run: log, error } = (await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run.mjs')).readRun(join(pewp, 'seo-run.json'));
    if (error) return endBlocked(ctx, sql, worker, run, kind, noPaths(error, pewp));
    if (log && log.client !== run.slug) return endBlocked(ctx, sql, worker, run, kind, `the run log of ${key} belongs to client '${log.client}', not '${run.slug}': a person decides which client owns it`);
    const kept = log ? log.steps.filter(x => x.state === 'RUN').length : 0;
    if (kind === 'full' && kept > 0) return endBlocked(ctx, sql, worker, run, kind, `${key} holds a run with ${kept} kept steps; queue kind 'missing' to fill what is missing`);
    fresh = kind === 'full';
  }
  mkdirSync(pewp, { recursive: true });
  if (key.startsWith('profile:')) writeFileSync(join(pewp, 'run-key.json'), JSON.stringify({ key, client: run.slug }, null, 1) + '\n');   // same bytes as seo-run.mjs; a site key has none
  const switches = (Array.isArray(snap.parts) ? snap.parts : []).filter(p => p && typeof p.part === 'string' && (p.mode === 'off_manager' || (p.mode === 'on' && p.reason))).map(p => ({ part: p.part, mode: p.mode === 'off_manager' ? 'off' : 'on', reason: p.reason })).sort((a, b) => (a.part < b.part ? -1 : 1));
  const nm = sql.rows(`select name from public.workspaces where id = ${uuidLit(run.workspace_id)}`);   // the client row's name: intake takes it as the owner's answer (no row, no name key)
  const wsName = nm.ok && nm.rows[0] && typeof nm.rows[0].name === 'string' && nm.rows[0].name.trim() ? nm.rows[0].name.trim() : null;
  writeFileSync(join(pewp, 'position.json'), JSON.stringify({ ...(wsName ? { name: wsName } : {}), position, answers }, null, 1) + '\n');
  writeIntake(pewp, answers, run.name);
  writeFileSync(join(pewp, 'switches.json'), JSON.stringify(switches, null, 1) + '\n');
  if (resumed) { const bad = signProfiles(ctx, answers, pewp); if (bad) return endBlocked(ctx, sql, worker, run, undefined, noPaths(bad, pewp)); }   // after position.json: confirm-profile writes the place's profile into it
  const beat = () => sql.exec(`select service.run_beat(${uuidLit(run.id)}, ${lit(worker)});`);
  const timer = setInterval(beat, Number(ctx.env.OMNIKOM_TAKE_BEAT_MS) || BEAT_MS);
  timer.unref();
  let code = null, said = '';
  const envFile = defaultEnvIfThere(ctx);   // KEYS-A: the child gets the same key file as seo run (the file name only)
  try {
    const runner = ctx.run || (await importRepo('tools/proc-guard/index.mjs')).runLimited;
    const r = await runner(process.execPath, [OMNIKOM, 'seo', resumed ? 'resume' : 'run', key, '--client', run.slug, ...(fam ? ['--only', fam.steps.join(','), ...(!resumed && fam.own.length ? ['--again', fam.own.join(',')] : [])] : []), ...(fresh ? ['--fresh'] : []), ...(envFile ? ['--env-file', envFile] : [])], { cwd: ctx.repo, env: { ...ctx.env, OMNIKOM_RUN_ID: run.id, OMNIKOM_RUN_WORKER: worker }, timeout: SEO_MINUTES * 60000 });
    code = typeof r.status === 'number' ? r.status : null;
    said = sayOf(r);
  } catch (e) {
    said = String((e && e.message) || e);
  } finally { clearInterval(timer); }
  const state = code === 0 ? 'done' : 'failed';
  const error = state === 'done' ? null : redact(noPaths(`seo run ${code === null ? 'did not finish' : `exit ${code}`}${said ? `: ${said}` : ''}`, pewp), ctx.env).slice(0, 300);
  const end = () => sql.scalar(`service.run_end(${uuidLit(run.id)}, ${lit(worker)}, ${lit(state)}, ${lit(error)})`);
  let e = end();
  for (const ms of [10000, 20000, 40000, 60000]) { if (e.ok || e.code !== 'CONNECT') break; await (ctx.sleep || (t => new Promise(r => setTimeout(r, t))))(ms); e = end(); }   // HEAD, 2026-12-23: a broken line at the end of a run; the database takes the same end again once
  if (!e.ok) throw new Blocked(`could not end run ${run.id}: ${e.message}`, 'the run was failed as stale or is held by another worker');
  const ended = e.value || state;   // the state the database says the run is in: a run that waits for a person is not done
  return { run: run.id, slug: run.slug, kind: resumed ? undefined : kind, state: ended, error: ended === state ? error : null };
}

// approval-not-sent: a reason stored for a person never holds a laptop path: the run folder's prefix goes (the pewp-relative path stays), any other absolute path becomes <path>
function noPaths(s, root) {
  let t = String(s), r = String(root || '');
  if (r) for (const p of [r.replace(/\//g, '\\'), r.replace(/\\/g, '/')]) t = t.split(p + '\\').join('').split(p + '/').join('');
  t = t.replace(/(['"])(?:[A-Za-z]:[\\/]|\/)[^'"]*\1/g, (m, q) => q + '<path>' + q);   // a quoted path goes whole, spaces and all (Node's file errors quote the path); an unquoted path with spaces cannot be cut safely
  return t.replace(/[A-Za-z]:[\\/][^\s'"()]*/g, '<path>').replace(/(^|[\s'"(])\/[^\s'"()]*/g, (m, a) => a + '<path>');
}
