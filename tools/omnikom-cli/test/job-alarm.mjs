// job-alarm.mjs: the alarm of the runs that are not the full sweep (restore-drill.yml, keepalive.yml): full-alert.mjs --workflow, one open issue
// per job (fake GitHub only), and the check that each of the two workflows still has its alert job. Called by select.mjs (T7c).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

export const ALARMED = ['restore-drill.yml', 'keepalive.yml'];
const jobsOf = yml => String(yml).replace(/\r/g, '').split(/^jobs:$/m)[1]?.split(/^(?=  [a-z0-9_-]+:$)/m).filter(t => /^  [a-z0-9_-]+:$/m.test(t)).map(t => ({ key: t.trim().split(':')[0], text: t })) ?? [];

// -> what is missing for a red run of this workflow to reach us
export function alarmProblems(name, yml) {
  const jobs = jobsOf(yml), alert = jobs.find(j => j.key === 'alert');
  if (!alert) return [`${name} has no alert job`];
  const bad = [];
  const needs = /^    needs: \[([^\]]*)\]/m.exec(alert.text)?.[1].split(',').map(s => s.trim()) ?? [];
  for (const j of jobs) if (j !== alert && !needs.includes(j.key)) bad.push(`${name}: the alert job does not wait for ${j.key}`);
  // a hand-started run on a check/ branch is a trial: it opens no real issue and sends no mail (schedules run on master only)
  if (!/^    if: always\(\) && !startsWith\(github\.ref_name, 'check\/'\)$/m.test(alert.text)) bad.push(`${name}: the alert job does not run after every result outside check/ branches`);
  const call = 'run: node tools/omnikom-cli/lib/full-alert.mjs --workflow ' + name + ' ';
  const step = green => alert.text.split(/^      - /m).find(s => s.includes(call) && s.includes(' --green ') === green) ?? '';
  if (!/^        if: contains\(needs\.\*\.result, 'failure'\) \|\| contains\(needs\.\*\.result, 'cancelled'\)$/m.test(step(false))) bad.push(name + ': no alarm on failure and on cancelled');
  if (!step(true).includes("        if: github.ref_name == 'master' && " + needs.map(k => 'needs.' + k + ".result == 'success'").join(' && ') + '\n')) bad.push(name + ': a green run on master does not close the issue');
  if (!/^      issues: write$/m.test(alert.text)) bad.push(`${name}: the alert job may not write issues`);
  return bad;
}

// Git's own bash (a bare "bash" from node on Windows is WSL)
function bashPath() {
  if (process.platform !== 'win32') return 'bash';
  const r = spawnSync('git', ['--exec-path'], { encoding: 'utf8', timeout: 30000 });
  return join(dirname(dirname(dirname(r.stdout.trim()))), 'bin', 'bash.exe');
}

export async function jobAlarmTests({ check, A, repo }) {
  const run = async (workflow, { conclusion, open = [] }) => {
    const calls = [], mails = [];
    const gh = async args => {
      calls.push(args);
      const ok = out => ({ ok: true, out: JSON.stringify(out), err: '' });
      if (args[0] === 'run' && args[1] === 'view') return ok({ jobs: [{ name: 'drill', conclusion, url: 'https://x/job/1', databaseId: 1 }, { name: 'restore-drill: alert', conclusion: '', url: 'u', databaseId: 2 }] });
      if (args[0] === 'run') return ok([]);
      if (args[0] === 'issue' && args[1] === 'list') return ok(open);
      return ok({});
    };
    const exit = await A.main(['--workflow', workflow, '--repo', 'o/r', '--run', '5', '--sha', 'a'.repeat(40)], { gh, log: () => {}, namesCheck: async () => ({ ok: false }),
      env: { RESEND_API_KEY: 'k', LEAD_ALERT_FROM: 'f@example.invalid', ALERTS_TO: 'a@example.invalid' }, fetchImpl: async (u, o) => { mails.push(JSON.parse(o.body)); return { ok: true, status: 200 }; } });
    const of = verb => calls.filter(a => a[0] === 'issue' && a[1] === verb);
    return { exit, calls, mails, create: of('create'), comment: of('comment'), list: of('list') };
  };
  const after = (a, flag) => a.flatMap((x, i) => (a[i - 1] === flag ? [x] : []));
  const first = await run('restore-drill.yml', { conclusion: 'failure' });
  check('T7c alarm: a red restore drill opens one issue, labelled for this job and its department, and mails under its own name',
    first.exit === 0 && first.create.length === 1 && first.comment.length === 0 && after(first.create[0], '--label').join() === 'job-red:restore-drill,dept:platform-build'
    && /^restore-drill\.yml red/.test(after(first.create[0], '--title')[0]) && /^\[restore-drill\.yml red\]/.test(first.mails[0]?.subject ?? '') && !/full/i.test(first.mails[0].subject + first.mails[0].text + first.create[0].join(' '))
    && first.calls.some(a => a.join(' ').includes('run list') && a.join(' ').includes('--workflow restore-drill.yml')), JSON.stringify({ exit: first.exit, create: first.create, mails: first.mails }));
  const second = await run('restore-drill.yml', { conclusion: 'cancelled', open: [{ number: 7 }] });
  check('T7c alarm: a second red run adds to the open issue of that job, it opens none',
    second.create.length === 0 && second.comment.length === 1 && second.comment[0][2] === '7' && after(second.list[0], '--label').sort().join() === 'dept:platform-build,job-red:restore-drill', JSON.stringify(second.comment.concat(second.create)));
  const green = await run('restore-drill.yml', { conclusion: 'success' });
  check('T7c alarm: a green run opens no issue and adds to none', green.create.length === 0 && green.comment.length === 0, JSON.stringify(green.create.concat(green.comment)));

  // a green run on master closes the open issue of that job, with a comment; no issue and no mail of its own
  const greenRun = async (args, { open = [{ number: 7 }], fail = '' } = {}) => {
    const calls = [], mails = [];
    const gh = async a => { calls.push(a); return a[1] === fail ? { ok: false, out: '', err: 'HTTP 502' } : { ok: true, out: a[1] === 'list' ? JSON.stringify(open) : '', err: '' }; };
    const exit = await A.main([...args, '--green', '--repo', 'o/r', '--run', '6', '--sha', 'b'.repeat(40)], { gh, log: () => {}, env: { RESEND_API_KEY: 'k', LEAD_ALERT_FROM: 'f@example.invalid', ALERTS_TO: 'a@example.invalid' }, fetchImpl: async () => { mails.push(1); return { ok: true, status: 200 }; } });
    return { exit, mails: mails.length, list: calls.filter(a => a[1] === 'list'), close: calls.filter(a => a[1] === 'close'), other: calls.filter(a => !['list', 'close'].includes(a[1])) };
  };
  const drill = ['--workflow', 'restore-drill.yml'], shut = await greenRun(drill), none = await greenRun(drill, { open: [] });
  check('T7c alarm: a green run closes the open issue of its own job with a comment, and is silent when there is none',
    shut.exit === 0 && shut.mails === 0 && shut.other.length === 0 && shut.close.length === 1 && shut.close[0][2] === '7' && /green again: https:\/\/github\.com\/o\/r\/actions\/runs\/6/.test(after(shut.close[0], '--comment')[0] ?? '')
    && after(shut.list[0], '--label').join() === 'job-red:restore-drill' && after(shut.list[0], '--state').join() === 'open' && none.exit === 0 && none.close.length === 0 && none.other.length === 0, JSON.stringify({ shut, none }));
  const noList = await greenRun(drill, { fail: 'list' }), noClose = await greenRun(drill, { fail: 'close' }), nightly = await greenRun([]);
  check('T7c alarm: an issue that could not be read or closed is exit 1; the nightly issue is never closed this way', noList.exit === 1 && noClose.exit === 1 && nightly.exit === 2 && nightly.close.length === 0, JSON.stringify({ noList, noClose, nightly }));

  const texts = ALARMED.map(n => [n, readFileSync(join(repo, '.github', 'workflows', n), 'utf8').replace(/\r/g, '')]);
  const real = texts.flatMap(([n, t]) => alarmProblems(n, t));
  const without = texts.map(([n, t]) => alarmProblems(n, t.split(/^  alert:$/m)[0]));
  check('T7c alarm: restore-drill.yml and keepalive.yml each call the alarm on a red run; taking the alert job out is caught', real.length === 0 && without.every(p => p.length > 0), JSON.stringify({ real, without }));

  const keep = texts[1][1], block = /- name: Staging status[\s\S]*?\n        run: \|\n((?:          .*\n|\n)+)/.exec(keep)?.[1]?.replace(/^ {10}/gm, '');
  const step = (out, code) => spawnSync(bashPath(), ['-e', '-c', `node() { echo '${out}'; return ${code}; }\n${block ?? 'exit 99'}`], { encoding: 'utf8', timeout: 60000 });
  const red = step('{"ok":false,"code":"CONNECT"}', 1), fine = step('{"ok":true,"code":"ok"}', 0);
  const errs = r => String(r.stdout).split('\n').filter(l => l.startsWith('::error::'));
  check('T7c keepalive: a red status says what it found in one line and stays red; a green one says none',
    red.status === 1 && errs(red).length === 1 && /keepalive red: status exit 1: CONNECT/.test(errs(red)[0]) && fine.status === 0 && errs(fine).length === 0, JSON.stringify({ block: !!block, red: [red.status, red.stdout, red.stderr], fine: [fine.status, fine.stdout] }));
}
