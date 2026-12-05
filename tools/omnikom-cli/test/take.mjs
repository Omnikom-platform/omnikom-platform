// Tests for `omnikom seo take` (commands/take.mjs): a fake psql (deps.spawn answers by the function name in the script), a fake seo run (deps.run), a temp skill folder. No database, no network, no real run.
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function takeTests({ check, cli }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-take-'));
  const ID = '11111111-1111-4111-8111-111111111111';
  const POS = { answers: [{ question: 'test.name', item: '', value: 'TEST take', source: 'told' }], parts: [{ part: 'serp', mode: 'on', reason: null }] };
  const RUN = { id: ID, workspace_id: '22222222-2222-4222-8222-222222222222', slug: 'test-take', position: POS };
  const env = { STAGING_DB_URL: 'postgres://u:secret@db.staging.test:5432/postgres', OMNIKOM_TAKE_BEAT_MS: '30' };
  const world = (queue, { failTake = false, failEnd = false, endAnswer = null } = {}) => {
    const sql = [];
    const spawn = (cmd, args, o) => {
      const input = String((o && o.input) || '');
      sql.push(input);
      if (/service\.run_take\(/.test(input)) {
        if (failTake) return { status: 1, stdout: '', stderr: 'psql: error: connection to server failed: boom', error: undefined };
        return { status: 0, stdout: JSON.stringify([{ v: queue.length ? queue.shift() : null }]) + '\n', stderr: '' };
      }
      if (failEnd && /service\.run_end\(/.test(input)) return { status: 1, stdout: '', stderr: 'psql: error: could not end the run', error: undefined };
      if (endAnswer && /service\.run_end\(/.test(input)) return { status: 0, stdout: JSON.stringify([{ v: endAnswer }]) + '\n', stderr: '' };
      return { status: 0, stdout: '', stderr: '' };
    };
    return { sql, spawn };
  };
  const runner = (code, err = '', ms = 0) => { const calls = []; const run = async (cmd, args, o) => { calls.push({ cmd, args, o }); if (ms) await new Promise(r => setTimeout(r, ms)); return { status: code, stdout: '', stderr: err }; }; return { calls, run }; };
  let n = 0;
  const go = (argv, w, rn, extra = {}) => { const skillDir = join(root, 's' + (++n)); return cli(['seo', 'take', '--json', ...argv], env, { spawn: w.spawn, run: rn.run, seo: { skillDir }, ...extra }).then(r => ({ ...r, skillDir })); };
  const said = (name, ok, d = '') => check('seo take: ' + name, ok === true, d);

  // the wall: staging only (the beta uses the staging owner URL); any other target, or none, is refused before a database is asked
  for (const t of [['--target', 'local'], ['--target', 'production'], []]) {
    const w = world([RUN]), rn = runner(0), r = await go(['--once', ...t], w, rn);
    said('target ' + (t[1] || '(none)') + ' is refused (BLOCKED, exit 3), no database call, no run', r.exit === 3 && r.json && r.json.code === 'BLOCKED' && w.sql.length === 0 && rn.calls.length === 0, r.all.slice(0, 200));
  }
  // one run: taken, its position written, seo run started for its slug, ended done
  { const w = world([RUN]), rn = runner(0), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    const file = join(r.skillDir, 'site-checks', 'test-take', '.pewp', 'position.json');
    said('a queued run is taken, its position written, seo run started, ended done', r.exit === 0 && r.json.data.took.length === 1 && r.json.data.took[0].state === 'done'
      && /service\.run_take\('w1'\)/.test(w.sql[0]) && w.sql.filter(s => /service\.run_end\(/.test(s)).length === 1 && /service\.run_end\('11111111-1111-4111-8111-111111111111'::uuid, 'w1', 'done', null\)/.test(w.sql.join('\n'))
      && existsSync(file) && JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) === JSON.stringify(POS)
      && rn.calls.length === 1 && rn.calls[0].args.slice(1).join(' ') === 'seo run profile:test-take --client test-take', r.all.slice(0, 300)); }
  // a child that fails: the run ends failed with the exit and the last line; the command exits 1
  { const w = world([RUN]), rn = runner(1, 'noise\nstep serp FAILED'), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a failed seo run ends the run failed with its error line (exit 1)', r.exit === 1 && r.json.code === 'TAKE-FAILED' && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'failed', 'seo run exit 1: step serp FAILED'\)/.test(w.sql.join('\n')), r.all.slice(0, 300)); }
  // a runner that throws, an error line longer than 300 characters, and a run_end that the database refuses
  { const w = world([RUN]), rn = { calls: [], run: async () => { throw new Error('spawn blew up'); } }, r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a seo run that throws ends the run failed with the message (exit 1)', r.exit === 1 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'failed', 'seo run did not finish: spawn blew up'\)/.test(w.sql.join('\n')), r.all.slice(0, 300)); }
  { const w = world([RUN]), rn = runner(1, 'x'.repeat(400)), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn), m = /'failed', '([^']*)'\)/.exec(w.sql.join('\n'));
    said('the error line of a failed run is cut at 300 characters', r.exit === 1 && m && m[1].length === 300, m ? String(m[1].length) : r.all.slice(0, 200)); }
  { const w = world([RUN], { failEnd: true }), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, runner(0));
    said('a run_end the database refuses is BLOCKED (exit 3), not a quiet success', r.exit === 3 && r.json && r.json.code === 'BLOCKED', r.all.slice(0, 200)); }
  // a run that waits for a person: the database answers waiting_person to the end, and that is the state reported (never done)
  { const w = world([RUN], { endAnswer: 'waiting_person' }), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, runner(0));
    said('a run that waits for a person is reported waiting_person, not done (exit 0)', r.exit === 0 && r.json.data.took.length === 1 && r.json.data.took[0].state === 'waiting_person' && /waiting_person/.test(r.json.data.text) && !/: done/.test(r.json.data.text), r.all.slice(0, 300)); }
  // the child gets the run id and the worker (job 5a-2): the writer is on only when OMNIKOM_RUN_ID is set
  { const w = world([RUN]), rn = runner(0), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn), ce = (rn.calls[0] && rn.calls[0].o && rn.calls[0].o.env) || {};
    said('the child gets OMNIKOM_RUN_ID and OMNIKOM_RUN_WORKER', r.exit === 0 && ce.OMNIKOM_RUN_ID === ID && ce.OMNIKOM_RUN_WORKER === 'w1', JSON.stringify([ce.OMNIKOM_RUN_ID, ce.OMNIKOM_RUN_WORKER])); }
  // nothing queued: no start, no end, exit 0
  { const w = world([]), rn = runner(0), r = await go(['--once', '--target', 'staging'], w, rn);
    said('nothing queued: nothing runs and nothing is ended (exit 0)', r.exit === 0 && rn.calls.length === 0 && w.sql.length === 1 && r.json.data.took.length === 0, r.all.slice(0, 200)); }
  // the heartbeat while the child runs
  { const w = world([RUN]), rn = runner(0, '', 200), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a heartbeat is sent while seo run runs', r.exit === 0 && w.sql.filter(s => /service\.run_beat\('11111111[^']*'::uuid, 'w1'\)/.test(s)).length >= 2, w.sql.length + ' calls'); }
  // a database that cannot be reached is BLOCKED; a bad worker name or flag is usage; the secret is never printed
  { const w = world([RUN], { failTake: true }), r = await go(['--once', '--target', 'staging'], w, runner(0));
    said('a take that fails is BLOCKED (exit 3) and prints no password', r.exit === 3 && !/secret/.test(r.all), r.all.slice(0, 200)); }
  { const r1 = await go(['--once', '--target', 'staging', '--worker', 'bad worker'], world([]), runner(0)), r2 = await go(['--once', '--target', 'staging', '--nope', 'x'], world([]), runner(0));
    said('a bad --worker or an unknown flag is usage (exit 2)', r1.exit === 2 && r2.exit === 2, r1.all.slice(0, 100) + r2.all.slice(0, 100)); }
  rmSync(root, { recursive: true, force: true });
}
