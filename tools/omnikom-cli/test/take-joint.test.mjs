// TAKE-JOINT: omnikom seo take runs the REAL seo child (no ctx.run) in a scratch repo root and a scratch data folder, to step 1 of the run.
// The sql is a stand-in (the head accepted it for this file; the database half is take-db.mjs's): it records run_take, run_beat, run_end and answers the step-row read.
// No network, no database, no client name: TEST rows only (slugs test-take-*, site https://two-state-realty.test/).
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync, rmSync, rmdirSync, cpSync, symlinkSync } from 'node:fs';
import * as fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { collectorFixture } from './collector-fixture.mjs';

const PEWP = 'programmatic-enterprise-web-performance';
const SITE = 'https://two-state-realty.test/', HOST = 'two-state-realty.test';
const norm = p => String(p).replace(/\\/g, '/');

export async function takeJointTests({ check, cli, CLI_ROOT, REPO_ROOT, RULE_ENGINE_FILES }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-takejoint-'));
  const repo = join(root, 'repo'), skill = join(repo, 'skills', PEWP), skillsDir = join(root, 'skills-home'), sc = join(skill, 'site-checks');
  const added = [];   // the files copied into the scratch root, for build.md
  const cp = (from, to) => { cpSync(join(REPO_ROOT, from), join(repo, to), { recursive: true }); added.push(to); };
  const link = join(skillsDir, PEWP);
  try {
    // ---- the scratch repo root: the rule engine, the lead endpoint, proc-guard, engine-parts, a one-step manifest whose step is a fake script
    mkdirSync(join(skill, 'scripts'), { recursive: true });
    for (const f of RULE_ENGINE_FILES) cp('skills/' + PEWP + '/scripts/' + f, 'skills/' + PEWP + '/scripts/' + f);
    cp('factory/worker/lead-endpoint.mjs', 'factory/worker/lead-endpoint.mjs');
    cp('tools/proc-guard', 'tools/proc-guard');
    cp('skills/' + PEWP + '/schemas/engine-parts.json', 'skills/' + PEWP + '/schemas/engine-parts.json');
    const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo', 'skill', 'scripts');
    for (const f of ['ok.mjs', 'fx.mjs']) cpSync(join(FIX, f), join(skill, 'scripts', f));
    const base = JSON.parse(readFileSync(join(CLI_ROOT, 'test', 'fixtures', 'seo', 'skill', 'pipeline.json'), 'utf8'));
    const step = { ...base.steps[0], id: 's1', args: ['--id', 's1', '--out', '{pewp}/s1.json'], outputs: ['{pewp}/s1.json'], evidence: ['{pewp}/s1.json'] };
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify({ version: 1, name: 't', what: 't', steps: [step] }, null, 1));
    writeFileSync(join(repo, '.gitignore'), 'site-checks/\n');
    // the skill check of the child: a git repo whose backup-gh/master is its head, and a junction of the skills folder to the skill
    const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...a], { cwd: repo, encoding: 'utf8', timeout: 60000 });
    git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'scratch'); git('update-ref', 'refs/remotes/backup-gh/master', 'HEAD');
    mkdirSync(skillsDir, { recursive: true });
    symlinkSync(skill, link, 'junction');

    const ENV = { STAGING_DB_URL: 'postgres://u@127.0.0.1:1/postgres', OMNIKOM_TAKE_BEAT_MS: '5000', OMNIKOM_REPO_ROOT: repo, OMNIKOM_SKILLS_DIR: skillsDir, OMNIKOM_MACHINE_FILE: join(root, 'no-machine.json'), OMNIFRAME_COLLECTOR_HOME: join(root, 'collector') };
    const cfix = collectorFixture(join(root, 'collector'));
    let n = 0;
    const answers = site => [{ question: 'position.site', item: '', value: site, source: 'told' }];
    const mkRun = (slug, { site = 'none', kind = 'full', parts = [] } = {}) => ({ id: '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'), workspace_id: '22222222-2222-4222-8222-222222222222', slug, kind, position: { answers: answers(site), parts } });
    // the sql stand-in: records every script; run_take answers the run, the step read answers the rows, the approvals read answers none
    const take = async (run, steps = [], env = ENV) => {
      const sql = [];
      const spawn = cfix.wrap((cmd, args, o) => {
        const input = String((o && o.input) || ''); sql.push(input);
        if (/service\.run_take\(/.test(input)) return { status: 0, stdout: JSON.stringify([{ v: run }]) + '\n', stderr: '' };
        if (/from public\.audit_run_steps/.test(input)) return { status: 0, stdout: JSON.stringify(steps) + '\n', stderr: '' };
        if (/business_answers/.test(input)) return { status: 0, stdout: '[]\n', stderr: '' };
        return { status: 0, stdout: '', stderr: '' };
      });
      const r = await cli(['seo', 'take', '--json', '--once', '--target', 'staging', '--worker', 'w1'], env, { spawn, seo: { skillDir: skill } });
      const end = /service\.run_end\([^,]*, 'w1', '(\w+)', (null|'((?:[^']|'')*)')\)/.exec(sql.join('\n'));
      const t = r.json && r.json.data && r.json.data.took && r.json.data.took[0];
      return { r, sql, state: t ? t.state : null, reason: t ? t.error : null, ended: end ? end[1] : null, stored: end ? (end[3] === undefined ? null : end[3].replace(/''/g, "'")) : null };
    };
    // UNIFY G3: the seo CHILD is a real process with its own psql (the stand-in above answers only the taker). A resume child reads the approvals and claims the run
    // (RESUME-TAKE 4d78ff78, RESUME-TAKE-2 d20685b1) before step 1, so a resume case gives it this local wire stand-in: the step read answers fakeDb.steps, the approvals
    // read answers none, run_claim answers 'held' (the taker's child); every other call is refused, so the run writer still keeps its calls in db-outbox.jsonl as before.
    const fakeDb = { steps: [], seen: [] };
    const pgMsg = (t, body) => { const b = Buffer.concat([Buffer.alloc(4), body]); b.writeInt32BE(b.length, 0); return Buffer.concat([Buffer.from(t), b]); };
    const cstr = s => Buffer.from(s + '\0');
    const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; }, i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
    const ready = pgMsg('Z', Buffer.from('I'));
    const answer = q => {
      fakeDb.seen.push(q);
      const v = /service\.run_claim\(/.test(q) ? JSON.stringify([{ v: 'held' }]) : /from public\.audit_run_steps/.test(q) ? JSON.stringify(fakeDb.steps) : /business_answers/.test(q) ? '[]' : null;
      if (v === null) return Buffer.concat([pgMsg('E', Buffer.concat([cstr('SERROR'), cstr('VERROR'), cstr('C08006'), cstr('Mtake-joint stand-in: no database here'), Buffer.from('\0')])), ready]);
      const val = Buffer.from(v);
      return Buffer.concat([pgMsg('T', Buffer.concat([i16(1), cstr('v'), i32(0), i16(0), i32(25), i16(-1), i32(-1), i16(0)])), pgMsg('D', Buffer.concat([i16(1), i32(val.length), val])), pgMsg('C', cstr('SELECT 1')), ready]);
    };
    const pg = createServer(sock => {
      let buf = Buffer.alloc(0), started = false;
      sock.on('error', () => {});
      sock.on('data', d => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
          if (!started) {
            if (buf.length < 8) return;
            const len = buf.readInt32BE(0), code = buf.readInt32BE(4);
            if (buf.length < len) return;
            buf = buf.subarray(len);
            if (code === 80877103 || code === 80877104) { sock.write('N'); continue; }   // SSL / GSS request: no
            started = true;
            sock.write(Buffer.concat([pgMsg('R', i32(0)), pgMsg('S', Buffer.concat([cstr('server_version'), cstr('16.0')])), pgMsg('S', Buffer.concat([cstr('client_encoding'), cstr('UTF8')])), pgMsg('K', Buffer.concat([i32(1), i32(1)])), ready]));
            continue;
          }
          if (buf.length < 5) return;
          const t = String.fromCharCode(buf[0]), len = buf.readInt32BE(1);
          if (buf.length < len + 1) return;
          const body = buf.subarray(5, len + 1); buf = buf.subarray(len + 1);
          if (t === 'X') { sock.end(); return; }
          if (t === 'Q') sock.write(answer(body.subarray(0, body.length - 1).toString('utf8')));
        }
      });
    });
    await new Promise(res => pg.listen(0, '127.0.0.1', res));
    const PG_ENV = { ...ENV, STAGING_DB_URL: 'postgres://u@127.0.0.1:' + pg.address().port + '/postgres?sslmode=disable' };
    const dirOf = name => join(sc, name), pewpOf = name => join(sc, name, '.pewp');
    // every file under a folder, with its hash: the names and the bytes
    const snap = dir => { const out = []; const walk = d => { for (const e of readdirSync(d).sort()) { const p = join(d, e); statSync(p).isDirectory() ? (out.push(norm(p).slice(norm(dir).length) + '/'), walk(p)) : out.push(norm(p).slice(norm(dir).length) + ' ' + createHash('sha256').update(readFileSync(p)).digest('hex')); } }; if (existsSync(dir)) walk(dir); return out.join('\n'); };
    const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
    // step 1 reached: the run log of the expected folder holds the POSITION line and the step s1
    const reached = name => { const j = readJson(join(pewpOf(name), 'seo-run.json')); return Boolean(j) && JSON.stringify(j).includes('POSITION:') && Array.isArray(j.steps) && j.steps.some(s => s.id === 's1'); };
    const keyJson = name => readJson(join(pewpOf(name), 'run-key.json'));
    const seed = (name, files) => { for (const [rel, body] of Object.entries(files)) { const f = join(pewpOf(name), rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); } };
    const dbg = x => (x.r.all || '').slice(0, 260) + ' | ' + String(x.reason).slice(0, 200);
    const OUT = /DB OUTBOX: \d+ calls not sent \(db-outbox\.jsonl\)/;   // the run writer's own line (lib-run-writer.mjs:200): what the stored reason must be when the child reached step 1
    const wrote = x => x.ended === 'failed' && OUT.test(x.stored || '');
    const fold = name => 'folder ' + (existsSync(dirOf(name)) ? 'exists' : 'absent') + ', run-key.json ' + (keyJson(name) ? 'present' : 'absent') + ', seo-run.json ' + (existsSync(join(pewpOf(name), 'seo-run.json')) ? 'present' : 'absent (the engine refuses a folder with no run-key.json of its key)');
    const stor = x => 'stored reason: ' + JSON.stringify(String(x.stored).slice(0, 240));
    const said = (name, ok, d = '') => check('take-joint: ' + name, ok === true, d);

    // (a) a client with no site: step 1 of the real run, run-key.json for profile:<slug>, written BEFORE position.json (a write spy on fs.writeFileSync)
    {
      const order = [], require = createRequire(import.meta.url), realFs = require('node:fs'), orig = realFs.writeFileSync;
      realFs.writeFileSync = (p, ...rest) => { if (norm(p).startsWith(norm(sc))) order.push(norm(p).split('/').pop()); return orig.call(realFs, p, ...rest); };
      syncBuiltinESMExports();
      let x;
      try { x = await take(mkRun('test-take-a')); } finally { realFs.writeFileSync = orig; syncBuiltinESMExports(); }
      const k = keyJson('test-take-a');
      said('(a) no site: reaches step 1 of the real run, the folder holds run-key.json for profile:test-take-a', wrote(x) && reached('test-take-a') && k && k.key === 'profile:test-take-a' && k.client === 'test-take-a', fold('test-take-a') + ' | ' + stor(x));
      said('(a) run-key.json is written before position.json and switches.json (a write spy, not a time stamp)', order.includes('run-key.json') && order.indexOf('run-key.json') < order.indexOf('position.json') && order.indexOf('position.json') < order.indexOf('switches.json'), order.join(','));
    }
    // (b) a client with a site: step 1 in the host folder, which holds no run-key.json
    { const x = await take(mkRun('test-take-b', { site: SITE }));
      said('(b) a site: reaches step 1 in the host folder, which holds no run-key.json', wrote(x) && reached(HOST) && !existsSync(join(pewpOf(HOST), 'run-key.json')) && !existsSync(dirOf('test-take-b')), 'host folder: ' + fold(HOST) + ' | profile folder ' + (existsSync(dirOf('test-take-b')) ? 'EXISTS' : 'absent') + ' | ' + stor(x)); }
    // (c) the profile folder holds another key's run-key.json, and a second variant holds none: blocked, bytes equal, the reason says what unblocks it
    for (const [tag, files] of [['c1', { 'run-key.json': { key: 'profile:someone-else', client: 'someone-else' } }], ['c2', { 'position.json': { position: null, answers: [] } }]]) {
      const slug = 'test-take-' + tag; seed(slug, files); const before = snap(dirOf(slug));
      const x = await take(mkRun(slug));
      said('(c) a profile folder that is not this run\'s (' + (tag === 'c1' ? 'another key\'s run-key.json' : 'no run-key.json') + '): blocked, nothing written, the reason says what unblocks it',
        x.state === 'blocked' && x.ended === 'blocked' && snap(dirOf(slug)) === before && /already exists and is not the run of profile:test-take-/.test(x.stored || '') && /choose another slug/.test(x.stored || '') && /run-key\.json back/.test(x.stored || ''), 'folder ' + norm(dirOf(slug)).split('/').slice(-2).join('/') + ': ' + (snap(dirOf(slug)) === before ? 'bytes equal' : 'bytes changed (take wrote into it)') + ' | ' + stor(x));
    }
    // (d) a refused child: the stored reason holds its ERROR line, with no drive letter, no /Users and no data root
    { const x = await take(mkRun('test-take-d', { parts: [{ part: 'no-such-part', mode: 'off_manager', reason: null }] }));
      const s = String(x.stored);
      said('(d) a refused child: the stored reason holds its ERROR line, paths cut', x.ended === 'failed' && /ERROR /.test(s) && /refused/.test(s) && !/[A-Za-z]:[\\/]/.test(s) && !/\/Users/i.test(norm(s)) && !norm(s).includes(norm(skill)), s.slice(0, 280)); }
    // (e) a second take after a failed first one: the folder holds take's own run-key.json and no seo-run.json: step 1
    { const bad = await take(mkRun('test-take-e', { parts: [{ part: 'no-such-part', mode: 'off_manager', reason: null }] }));
      const own = keyJson('test-take-e'), noLog = !existsSync(join(pewpOf('test-take-e'), 'seo-run.json'));
      const x = await take(mkRun('test-take-e'));
      said('(e) a second take after a failed first one (its own run-key.json, no seo-run.json) reaches step 1', bad.ended === 'failed' && own && own.key === 'profile:test-take-e' && noLog && wrote(x) && reached('test-take-e'), fold('test-take-e') + ' | first ' + stor(bad) + ' | second ' + stor(x)); }
    // (f) a full take where the log holds RUN steps: blocked; a kind 'missing' take there is not blocked by this wall
    { const first = await take(mkRun('test-take-f'));
      const before = snap(dirOf('test-take-f'));
      const x = await take(mkRun('test-take-f'));
      said('(f) a full take on a kept run: blocked, nothing written, the reason has the count and kind \'missing\'', wrote(first) && reached('test-take-f') && x.ended === 'blocked' && snap(dirOf('test-take-f')) === before && /holds a run with 1 kept steps/.test(x.stored || '') && /kind 'missing'/.test(x.stored || ''), 'folder test-take-f: ' + (snap(dirOf('test-take-f')) === before ? 'bytes equal' : 'bytes changed (take wrote into it)') + ', child ' + (x.ended === 'blocked' ? 'did not run' : 'ran (take ended it ' + x.ended + ')') + ' | first take: ' + stor(first) + ' | second ' + stor(x));
      const m = await take(mkRun('test-take-f', { kind: 'missing' }));
      said('(f) a kind \'missing\' take on the same kept run is not blocked by that wall', wrote(m) && reached('test-take-f'), stor(m)); }
    // (g) a resumed run of a site client: the host folder's db-outbox.jsonl holds the run id: the child is seo resume <site>
    { const run = mkRun('test-take-g', { site: 'https://client-g.test/' });
      const first = await take(run);
      seed('client-g.test', { 'db-outbox.jsonl': JSON.stringify({ run: run.id, fn: 'run_step' }) + '\n' });
      fakeDb.steps = [{ step: 's1', state: 'done', detail: null }]; fakeDb.seen.length = 0;
      const x = await take(run, fakeDb.steps, PG_ENV);
      said('(g) a resumed run of a site client resumes in the host folder (not RESUME-NO-FOLDER)', wrote(first) && !/RESUME-NO-FOLDER/.test(String(x.stored)) && wrote(x) && reached('client-g.test'), 'first ' + stor(first) + ' | resume ' + stor(x) + ' | child db: ' + fakeDb.seen.map(q => (/run_claim|audit_run_steps|business_answers/.exec(q) || ['other'])[0]).join(',')); }
    // (h) a site folder whose log belongs to another client: blocked, bytes equal
    { const host = 'client-h.test';
      seed(host, { 'seo-run.json': { version: 1, client: 'someone-else', steps: [] } }); const before = snap(dirOf(host));
      const x = await take(mkRun('test-take-h', { site: 'https://client-h.test/' }));
      said('(h) a site folder whose log belongs to another client: blocked, nothing written', x.ended === 'blocked' && snap(dirOf(host)) === before && /belongs to client 'someone-else', not 'test-take-h'/.test(x.stored || '') && /a person decides which client owns it/.test(x.stored || ''), 'folder ' + host + ': ' + (snap(dirOf(host)) === before ? 'bytes equal' : 'bytes changed (take wrote into it)') + ', child ' + (x.ended === 'blocked' ? 'did not run' : 'ran (take ended it ' + x.ended + ')') + ' | ' + stor(x)); }
    globalThis.__takeJointAdded = added;
    pg.close();
  } finally {
    if (process.env.TJ_KEEP) { console.log('KEPT ' + root); return; }   // a switch for a person, off by default: the kept root keeps its skills junction
    try { rmdirSync(link); } catch { /* none */ }
    rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}
