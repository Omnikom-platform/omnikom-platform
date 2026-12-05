// Tests for `omnikom ci-watch` (commands/ci-watch.mjs): a fake gh (test/fake-gh.mjs), a fake clock, temp state folders. No network, no real task, no real wait.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir, hostname } from 'node:os';
import { join } from 'node:path';
import { makeFakeGh } from './fake-gh.mjs';

export async function ciWatchTests({ check, cli }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-ciwatch-'));
  let clock = 1800000000, n = 0;
  const iso = s => new Date(s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const alive = p => p === process.pid;
  const ROUTES = '# routes\ncheck/platform/*\tPLATFORM_hive\ncheck/seo/*\tAUDIT_hive\nhead\tHEAD_hive\n';
  const fresh = (state, routes = ROUTES) => { const d = join(root, 'd' + (++n)); mkdirSync(d); if (routes !== null) writeFileSync(join(d, 'ci-routes.tsv'), routes); if (state) writeFileSync(join(d, 'ci-state.json'), JSON.stringify(state)); return d; };
  const row = (id, o = {}) => ({ id, name: 'ci', head_branch: 'check/platform/x', head_sha: 'abcdef0123456789', status: 'completed', conclusion: 'success', run_attempt: 1, created_at: iso(clock - 3600), updated_at: iso(clock - 60), ...o });
  const world = rows => ({ apiRuns: rows, attemptJobs: Object.fromEntries(rows.map(r => [r.id + ':' + r.run_attempt, [{ name: 'unit', conclusion: 'success' }, { name: 'e2e', conclusion: r.conclusion === 'success' ? 'success' : 'failure' }]])) });
  const run = (d, argv, gs, extra = {}) => { const gh = extra.gh || makeFakeGh(() => gs); return cli(['ci-watch', ...argv, '--state-dir', d], {}, { gh, now: () => clock, sleep: async ms => { clock += ms / 1000; }, alive, ...extra }).then(r => ({ ...r, gh })); };
  const poll = (d, gs, extra) => run(d, ['poll', '--once'], gs, extra);
  const rd = f => existsSync(f) ? readFileSync(f, 'utf8') : null;
  const headOf = d => ((rd(join(d, 'ci-routes.tsv')) || '').split('\n').map(l => l.split('\t')).find(c => c[0] === 'head') || [])[1];   // the head's name is a row of the test's own routes file
  const events = d => (rd(join(d, 'ci-events.jsonl')) || '').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const st = d => JSON.parse(rd(join(d, 'ci-state.json')) || '{}');
  const said = (name, ok, d = '') => check('ci-watch: ' + name, ok === true, d);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // T-gap: 3 h without a poll, 145 runs on 2 pages, 30 completed in the gap (5 of them created 26 h ago, so a window taken from now misses them)
  { const rows = [], old = [];
    for (let i = 0; i < 85; i++) rows.push(row(200 + i, { status: 'queued', conclusion: null }));
    for (let i = 0; i < 30; i++) rows.push(row(100 + i, { updated_at: iso(clock - 9000 + ((i * 7) % 30) * 60), created_at: iso(clock - (i % 6 === 0 ? 26 * 3600 : 5 * 3600)) }));
    for (let i = 1; i <= 20; i++) { rows.push(row(i, { created_at: iso(clock - 10 * 3600), updated_at: iso(clock - 4 * 3600) })); old.push(i + ':1'); }
    for (let i = 0; i < 10; i++) rows.push(row(300 + i, { name: 'deploy' }));
    const d = fresh({ lastPollAt: clock - 3 * 3600, seen: old });
    const r = await poll(d, world(rows)), ev = events(d), want = rows.filter(x => x.id >= 100 && x.id < 130).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).map(x => x.id);
    said('T-gap: 30 completed runs of the gap give exactly 30 lines, oldest completion first (2 pages, window from the last poll)', same(ev.map(e => e.run), want), ev.length + ' lines ' + r.all.slice(0, 120));
    await poll(d, world(rows));
    said('T-gap: a second poll announces nothing and moves lastPollAt', events(d).length === 30 && st(d).lastPollAt === clock, events(d).length);
  }
  // T-seed: the first start stores what is completed and announces none
  { const d = fresh(null), rows = [row(1), row(2)];
    await poll(d, world(rows));
    const a = events(d).length, seen = (st(d).seen || []).length;
    await poll(d, world([...rows, row(3)]));
    said('T-seed: first start announces none and stores both keys; the next new run gives 1 line', a === 0 && seen === 2 && events(d).length === 1, [a, seen, events(d).length]);
  }
  // T-asleep: a poller that slept 2 days looks 3 days back
  { const d = fresh({ lastPollAt: clock - 2 * 86400, seen: [] }), r = await poll(d, world([]));
    said('T-asleep: lastPollAt 2 days old gives a window that starts 3 days back', (r.gh.calls[0] || []).some(a => String(a).includes('created=%3E%3D' + iso(clock - 3 * 86400))), JSON.stringify(r.gh.calls[0]));
  }
  // T-rerun: a re-run is a new key; an attempt in progress gives nothing
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }), cnt = [];
    await poll(d, world([row(5, { conclusion: 'failure' })])); cnt.push(events(d).length);
    await poll(d, world([row(5, { run_attempt: 2, status: 'in_progress', conclusion: null })])); cnt.push(events(d).length);
    await poll(d, world([row(5, { run_attempt: 2 })])); cnt.push(events(d).length);
    await poll(d, world([row(5, { run_attempt: 2 })])); cnt.push(events(d).length);
    const ev = events(d);
    said('T-rerun: attempt 1 red gives 1 line, attempt 2 in progress 0, attempt 2 green 1, then 0', same(cnt, [1, 1, 2, 2]) && (ev[0] || {}).kind === 'RED' && (ev[1] || {}).kind === 'GREEN' && (ev[1] || {}).attempt === 2, JSON.stringify(cnt));
    said('T-line: the line names kind, branch, run, attempt, sha 8, green count, failed jobs and the session', (ev[0] || {}).line === 'CI RED check/platform/x run 5 attempt 1 sha abcdef01 1/2 green, failed: e2e to=PLATFORM_hive', (ev[0] || {}).line);
  }
  // T-route / T-unmapped / T-workflow
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }, 'check/platform/*\tPLATFORM_hive\ncheck/*\tOTHER\nhead\tHEAD_route_test\n');
    await poll(d, world([row(1, { head_branch: 'check/platform/advisor-x' }), row(2, { head_branch: 'check/misc/y' }), row(3, { head_branch: 'land/train-1' })]));
    const by = Object.fromEntries(events(d).map(e => [e.run, e]));
    said('T-route: the first matching glob wins (check/platform/advisor-x goes to PLATFORM_hive, check/misc/y to the later row)', (by[1] || {}).to === 'PLATFORM_hive' && (by[2] || {}).to === 'OTHER', JSON.stringify(by));
    said('T-unmapped: a branch with no row goes to the head and says UNMAPPED, never dropped', (by[3] || {}).to === headOf(d) && headOf(d) === 'HEAD_route_test' && (by[3] || {}).line.endsWith(' UNMAPPED'), (by[3] || {}).line);
  }
  // T-no-head: no session name in the code; without a head row, install and poll refuse and send nothing
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }, 'check/platform/*\tPLATFORM_hive\n'), calls = [], spawn = (cmd, args) => { calls.push({ cmd, args }); return { status: 0, stdout: '', stderr: '' }; };
    const p = await poll(d, world([row(1, { head_branch: 'check/misc/y' })])), i = await run(d, ['install'], {}, { spawn });
    said('T-no-head: no head row: refused, nothing sent', p.exit === 3 && i.exit === 3 && /\bhead\b/.test(p.all) && /\bhead\b/.test(i.all) && events(d).length === 0 && p.gh.calls.length === 0 && calls.length === 0, JSON.stringify([p.exit, i.exit, p.all.slice(0, 120), events(d).length, p.gh.calls.length, calls.length]));
  }
  { const d = fresh({ lastPollAt: clock - 600, seen: [] });
    await poll(d, world([row(1, { name: 'deploy' }), row(2, { head_branch: 'master' }), row(3, { head_branch: 'feature/x' }), row(4, { status: 'in_progress', conclusion: null }), row(5, { conclusion: 'cancelled' })]));
    said('T-workflow: only completed ci runs of check/ and land/ count (a cancelled one is CANCELLED)', same(events(d).map(e => e.kind), ['CANCELLED']), JSON.stringify(events(d).map(e => e.run)));
  }
  // T-full: a completed 'full' run on master (or a fullproof branch) is read; a 'ci' run on master and a 'full' run on a feature branch are not
  { const d = fresh({ lastPollAt: clock - 600, seen: [] });
    await poll(d, world([row(1, { name: 'full', head_branch: 'master', conclusion: 'failure' })]));
    const a = events(d), e = a[0] || {};
    said('T-full: a red full run on master gives 1 event to the head, with full and master in its line and its failed job', a.length === 1 && e.kind === 'RED' && e.to === headOf(d) && /\bfull\b/.test(e.line) && /\bmaster\b/.test(e.line) && /failed: e2e/.test(e.line) && e.workflow === 'full', JSON.stringify(a));
    const g = fresh({ lastPollAt: clock - 600, seen: [] });
    await poll(g, world([row(2, { name: 'full', head_branch: 'master' })]));
    said('T-full: a green full run on master gives a GREEN event', same(events(g).map(x => x.kind), ['GREEN']), JSON.stringify(events(g)));
    const c = fresh({ lastPollAt: clock - 600, seen: [] });
    await poll(c, world([row(3, { head_branch: 'master', conclusion: 'failure' })]));
    said('T-full: a ci run on master still gives no event', events(c).length === 0, JSON.stringify(events(c)));
    const f = fresh({ lastPollAt: clock - 600, seen: [] });
    await poll(f, world([row(4, { name: 'full', head_branch: 'feature/x', conclusion: 'failure' }), row(5, { name: 'full', head_branch: 'check/tools/x-fullproof', conclusion: 'failure' })]));
    said('T-full: a full run on feature/x gives no event; one on check/tools/x-fullproof is read and routed like a check branch', same(events(f).map(x => x.run), [5]), JSON.stringify(events(f).map(x => x.branch)));
  }
  // T-net: a gh failure is a log line, never an event, never RED, and does not move lastPollAt
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }), t0 = st(d).lastPollAt;
    await poll(d, { fail: 'Post https://api.github.com: dial tcp: no such host Authorization: Bearer ghp_abcdefghijklmnop1234567890\nsecond line' });
    const log = rd(join(d, 'ci-watch.log')) || '';
    said('T-net: gh fails: one redacted log line, no event, lastPollAt unchanged', events(d).length === 0 && st(d).lastPollAt === t0 && /network/.test(log) && /no such host/.test(log) && !/abcdefghijklmnop/.test(log) && !/second line/.test(log) && !/RED/.test(log), log);
  }

  // next: every unread line at once, a cursor per name, written only after printing
  const put = (d, to, line) => appendFileSync(join(d, 'ci-events.jsonl'), JSON.stringify({ to, line }) + '\n');
  const nx = async (d, argv, killAfter = 2) => {
    const outs = []; let sleeps = 0; const name = argv[0] === '--all' ? 'ALL' : argv[1];
    const r = await cli(['ci-watch', 'next', ...argv, '--state-dir', d], {}, { now: () => clock, alive, out: async t => { outs.push({ t, cursor: rd(join(d, 'cursor-' + name + '.json')) }); }, sleep: async ms => { clock += ms / 1000; if (++sleeps >= killAfter) throw new Error('killed'); } });
    return { outs, r, blocked: outs.length === 0 && /killed/.test(r.all) && sleeps >= killAfter };
  };
  const live = () => ({ lastPollAt: clock, seen: [] });
  { const d = fresh(live());
    put(d, 'A', 'A1'); put(d, 'B', 'B1'); put(d, 'A', 'A2');
    const a = await nx(d, ['--to', 'A']), b = await nx(d, ['--to', 'B']), all = await nx(d, ['--all']);
    said('T-next: a name gets its own unread lines at once, another name its own, --all every line', a.outs.length === 1 && a.outs[0].t === 'A1\nA2\n' && b.outs[0].t === 'B1\n' && all.outs[0].t === 'A1\nB1\nA2\n', JSON.stringify([a.outs, b.outs, all.outs]));
    const q = await nx(fresh(null), ['--to', 'C', '--max-hours', '1'], 100000);
    said('T-next: with nothing unread it waits to --max-hours and ends with QUIET', q.r.exit === 0 && /CI-WATCH QUIET 1 h/.test(q.r.stdout), q.r.all);
  }
  // T-cursor: 2 lines with no waiter; one next returns both; the next blocks; a killed waiter loses nothing and doubles nothing
  { const d = fresh(live());
    put(d, 'X', 'L1'); put(d, 'X', 'L2');
    const a = await nx(d, ['--to', 'X']);
    said('T-cursor: 2 lines written with no waiter: next returns both at once, the cursor is not yet written while printing and is 2 after', a.outs.length === 1 && a.outs[0].t === 'L1\nL2\n' && a.outs[0].cursor === null && JSON.parse(rd(join(d, 'cursor-X.json')) || '{}').n === 2, JSON.stringify(a.outs));
    const b = await nx(d, ['--to', 'X']);
    put(d, 'X', 'L3');
    const c = await nx(d, ['--to', 'X']), e = await nx(d, ['--to', 'X']);
    said('T-cursor: a second next blocks; after a kill mid-wait and 1 new line the next run returns it once, and then blocks', b.blocked && c.outs.length === 1 && c.outs[0].t === 'L3\n' && e.blocked, JSON.stringify([b.blocked, c.outs, e.blocked]));
    const all = await nx(d, ['--all']);
    said('T-cursor: --all has its own cursor (it still gets all 3 lines after --to X read them)', all.outs.length === 1 && all.outs[0].t === 'L1\nL2\nL3\n', JSON.stringify(all.outs));
  }
  // T-stale: STALE once, BACK once, on the fake clock
  { const d = fresh({ lastPollAt: clock - 11 * 60, seen: [] });
    writeFileSync(join(d, 'ci-watch.log'), iso(clock - 700) + ' gh failed: boom\n');
    const a = await nx(d, ['--to', 'X']), b = await nx(d, ['--to', 'X']);
    writeFileSync(join(d, 'ci-state.json'), JSON.stringify(live()));
    const c = await nx(d, ['--to', 'X']), e = await nx(d, ['--to', 'X']);
    said('T-stale: STALE (with the last error) once, then silence, then BACK once', a.outs.length === 1 && /^CI-WATCH STALE: no good poll since \S+ \(11 min\); last error: .*boom\n$/.test(a.outs[0].t) && b.blocked && c.outs.length === 1 && c.outs[0].t === 'CI-WATCH BACK\n' && e.blocked, JSON.stringify([a.outs, b.blocked, c.outs, e.blocked]));
  }

  // one poller only: the lock is taken before gh is read and held through the append and the state write
  const slow = (gs, gate) => { const inner = makeFakeGh(() => gs); return async args => { const r = inner(args); if (/attempts/.test(args[1] || '')) await gate; return r; }; };
  const lockOf = (d, o) => writeFileSync(join(d, 'ci-watch.lock'), JSON.stringify({ pid: 999999999, host: hostname(), startedAt: iso(clock - 900), beatAt: iso(clock - 900), ...o }));
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }), gs = world([row(7)]);
    let open; const gate = new Promise(r => { open = r; });
    const A = poll(d, gs, { gh: slow(gs, gate) });
    await new Promise(r => setTimeout(r, 80));
    const B = await poll(d, gs, { gh: slow(gs, Promise.resolve()) });
    open(); const a = await A;
    said('T-single: poll B starting while poll A sits in its jobs call exits 3 BLOCKED; exactly 1 line; the lock is gone after A', events(d).length === 1 && B.exit === 3 && /^BLOCKED: ci-watch poll already runs \(pid \d+ since /.test(B.stdout) && /BLOCKED: ci-watch poll already runs/.test(rd(join(d, 'ci-watch.log'))) && a.exit === 0 && !existsSync(join(d, 'ci-watch.lock')), JSON.stringify([events(d).length, B.exit, B.stdout, a.exit]));
  }
  for (const [what, o] of [['a dead pid', {}], ['a beat 10 min old on a live pid', { pid: process.pid, beatAt: iso(clock - 600) }]]) {
    const d = fresh({ lastPollAt: clock - 600, seen: [] }); lockOf(d, o);
    const r = await poll(d, world([row(8)]));
    said('T-lock-stale: ' + what + ' is taken over (renamed aside), 1 line', r.exit === 0 && events(d).length === 1 && existsSync(join(d, 'ci-watch.lock.stale-' + (o.pid || 999999999))), r.stdout);
  }
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }), gs = world([row(9)]); lockOf(d, {});
    let open; const gate = new Promise(r => { open = r; });
    const both = Promise.all([poll(d, gs, { gh: slow(gs, gate) }), poll(d, gs, { gh: slow(gs, gate) })]);
    await new Promise(r => setTimeout(r, 100)); open();
    const exits = (await both).map(r => r.exit).sort();
    said('T-lock-race: two takers of one stale lock: exactly one wins (exit 0, 3), 1 line', same(exits, [0, 3]) && events(d).length === 1, JSON.stringify([exits, events(d).length]));
  }

  // reviewer additions (PACE-WATCH review)
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }); writeFileSync(join(d, 'ci-watch.lock'), '');
    const r = await poll(d, world([row(20)]));
    said('T-lock-empty: a lock file seen between its create and its write (empty, just made) is held, not stale: exit 3, no line, the file stays', r.exit === 3 && events(d).length === 0 && existsSync(join(d, 'ci-watch.lock')), JSON.stringify([r.exit, events(d).length, r.stdout]));
  }
  for (const [what, o] of [['a dead pid with a fresh beat', { beatAt: iso(clock) }], ['a live pid on another host with a fresh beat', { pid: process.pid, host: 'some-other-host', beatAt: iso(clock) }]]) {
    const d = fresh({ lastPollAt: clock - 600, seen: [] }); lockOf(d, o);
    const r = await poll(d, world([row(21)]));
    said('T-lock-stale: ' + what + ' is taken over, 1 line', r.exit === 0 && events(d).length === 1, r.stdout);
  }
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }); lockOf(d, {});
    let swapped = false;
    const swap = p => { if (p === 999999999 && !swapped) { swapped = true; writeFileSync(join(d, 'ci-watch.lock'), JSON.stringify({ pid: process.pid, host: hostname(), startedAt: iso(clock), beatAt: iso(clock) })); } return p === process.pid; };
    const r = await poll(d, world([row(22)]), { alive: swap });
    const kept = JSON.parse(rd(join(d, 'ci-watch.lock')) || '{}');
    said('T-lock-guard: a taker that judged a lock stale but finds a live taker already replaced it puts it back and exits 3 (no line)', r.exit === 3 && events(d).length === 0 && kept.pid === process.pid, JSON.stringify([r.exit, events(d).length, kept]));
  }
  { const d = fresh({ lastPollAt: clock - 600, seen: [] }), jobs = ['a', 'b', 'c', 'd', 'e'].map(name => ({ name, conclusion: 'failure' }));
    await poll(d, { apiRuns: [row(11, { conclusion: 'failure' })], attemptJobs: { '11:1': jobs } });
    said('T-line: more than 3 failed jobs name the first 3 and "+N more"', (events(d)[0] || {}).line === 'CI RED check/platform/x run 11 attempt 1 sha abcdef01 0/5 green, failed: a, b, c +2 more to=PLATFORM_hive', (events(d)[0] || {}).line);
  }
  { const rows = [row(31, { updated_at: iso(clock - 120) }), row(32, { updated_at: iso(clock - 60) })], gs = world(rows), inner = makeFakeGh(() => gs);
    const d = fresh({ lastPollAt: clock - 600, seen: [] }), t0 = st(d).lastPollAt;
    await poll(d, gs, { gh: async a => (/runs\/32\/attempts/.test(a[1] || '') ? { ok: false, out: '', err: 'dial tcp: i/o timeout' } : inner(a)) });
    const mid = [events(d).length, st(d).lastPollAt === t0];
    await poll(d, gs);
    said('T-net: a failure after the first run was announced keeps lastPollAt; the retry announces only the rest (no double, none lost)', same(mid, [1, true]) && same(events(d).map(e => e.run), [31, 32]), JSON.stringify([mid, events(d).map(e => e.run)]));
  }
  { const d = fresh({ lastPollAt: clock - 11 * 60, seen: [] });
    put(d, 'X', 'L1');
    const a = await nx(d, ['--to', 'X']);
    writeFileSync(join(d, 'ci-state.json'), JSON.stringify(live()));
    const c = await nx(d, ['--to', 'X']);
    said('T-next: a STALE line does not consume the unread lines: after BACK they arrive', a.outs.length === 1 && /^CI-WATCH STALE/.test(a.outs[0].t) && c.outs.length === 1 && c.outs[0].t === 'CI-WATCH BACK\nL1\n', JSON.stringify([a.outs, c.outs]));
  }
  // T-install: Register-ScheduledTask for this user at logon, never schtasks /create, never without routes
  { const calls = [], spawn = (cmd, args) => { calls.push({ cmd, args }); return { status: 0, stdout: 'Ready\n', stderr: '' }; }, text = () => Buffer.from(calls.length ? calls.at(-1).args.at(-1) : '', 'base64').toString('utf16le');
    const none = fresh(null, null), d = fresh(null);
    const refused = await run(none, ['install'], {}, { spawn });
    const r = await run(d, ['install'], {}, { spawn }), ps = text();
    said('T-install: refuses without ci-routes.tsv (exit 3, nothing spawned)', refused.exit === 3 && calls.length === 1, refused.all);
    said('T-install: the powershell text registers an AtLogOn task with RestartCount, the state dir, a hidden conhost, and never schtasks /create', r.exit === 0 && (calls.at(-1) || {}).cmd === 'powershell' && /-AtLogOn/.test(ps) && /-RestartCount 3/.test(ps) && ps.includes(d) && /conhost\.exe/.test(ps) && /--headless/.test(ps) && /-TaskName 'CI watch'/.test(ps) && !/schtasks/i.test(ps + calls.map(c => c.cmd).join()), ps);
    await run(d, ['stop'], {}, { spawn });
    const stp = text(), s = await run(d, ['status'], {}, { spawn });
    said('T-install: stop names the task (Stop-ScheduledTask, no pid filter); status prints the task state and the last good poll', /Stop-ScheduledTask/.test(stp) && /CI watch/.test(stp) && !/ProcessId|taskkill/i.test(stp) && /task: Ready/.test(s.stdout) && /last good poll/.test(s.stdout), stp + s.stdout);
  }
  rmSync(root, { recursive: true, force: true });
}
