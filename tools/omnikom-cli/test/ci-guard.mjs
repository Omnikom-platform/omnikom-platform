// ci-guard.mjs: the three CI runners (ci-heavy, ci-team-kit, ci-functions) refuse to start outside GitHub Actions unless heavy.mjs holds them.
// The refusal cases run a copy of the CLI folder inside a throwaway repo with 0 changed files (OMNIKOM_CI_BASE=HEAD), so a runner that wrongly
// starts says "not needed" and spawns nothing heavy.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ancestorsOf, readProcTable, runnerAllowed } from '../lib/ci-base.mjs';

export async function ciGuardTests({ check, CLI_ROOT }) {
  const tmp = mkdtempSync(join(tmpdir(), 'ci-guard-'));
  try {
    const repo = join(tmp, 'repo');
    mkdirSync(join(repo, 'tools'), { recursive: true });
    cpSync(CLI_ROOT, join(repo, 'tools', 'omnikom-cli'), { recursive: true, filter: s => !/node_modules/.test(s) });
    const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    git('init', '-q'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base');
    const run = (script, args, env) => {
      const e = { ...process.env, OMNIKOM_CI_BASE: 'HEAD', ...env };
      for (const k of ['GITHUB_ACTIONS', 'OMNIKOM_CI_FULL', 'HEAVY_LOCK']) if (!(k in env)) delete e[k];
      return spawnSync(process.execPath, [join(repo, 'tools', 'omnikom-cli', 'test', script), ...args], { cwd: repo, env: e, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    };
    const RUNNERS = [['ci-heavy.mjs', ['--suite']], ['ci-team-kit.mjs', []], ['ci-functions.mjs', ['--shard', '1/4']]];
    const lock = join(tmp, 'heavy.lock');
    const cases = { 'no lock': { why: /cannot be read/ }, 'a bad JSON lock': { text: '{nope', why: /cannot be read/ }, 'a lock that is a folder': { dir: true, why: /cannot be read/ }, 'a dead pid': { text: JSON.stringify({ pid: 2147483000 }), why: /holder is gone/ }, 'a live stranger pid (pid 1)': { text: JSON.stringify({ pid: 1 }), why: /holder is gone|held by another process|root of the process tree/ } };
    for (const [script, args] of RUNNERS) {
      for (const [name, c] of Object.entries(cases)) {
        rmSync(lock, { recursive: true, force: true });
        if (c.dir) mkdirSync(lock); else if (c.text) writeFileSync(lock, c.text);
        const r = run(script, args, { HEAVY_LOCK: lock });
        const err = String(r.stderr || '').split(/\r?\n/).filter(Boolean);
        check(`ci guard: ${script} with ${name} and GITHUB_ACTIONS unset: exit 2, one stderr line, nothing started`,
          r.status === 2 && err.length === 1 && err[0].startsWith(`${script}: refused: a CI runner runs only on GitHub Actions or under heavy.mjs (node ~/.claude/scripts/heavy.mjs -- node tools/omnikom-cli/test/${script}`) && /\) \(.+\)$/.test(err[0]) && c.why.test(err[0]) && !/ci-(heavy|team-kit|functions):/.test(String(r.stdout)),
          JSON.stringify({ status: r.status, err, out: String(r.stdout).slice(0, 120) }));
      }
      const ok = run(script, args, { GITHUB_ACTIONS: 'true' });
      check(`ci guard: ${script} with GITHUB_ACTIONS=true is not refused (0 changed files: not needed, exit 0)`, ok.status === 0 && /not needed/.test(String(ok.stdout)) && !/refused/.test(String(ok.stderr)), JSON.stringify({ status: ok.status, out: String(ok.stdout).slice(0, 120), err: String(ok.stderr).slice(0, 120) }));
    }
    // the allowed cases and the reads, through the function
    const table = new Map([[10, 1], [20, 10], [30, 20], [99, 1]]);
    const fake = (extra = {}) => ({ readFile: () => JSON.stringify({ pid: 10 }), procTable: () => table, pid: 30, ...extra });
    check('ci guard: GITHUB_ACTIONS === "true" allows with no lock read at all', runnerAllowed({ GITHUB_ACTIONS: 'true' }, { readFile: () => { throw new Error('no'); } }).ok === true);
    check('ci guard: GITHUB_ACTIONS "1" or "false" does not allow', !runnerAllowed({ GITHUB_ACTIONS: '1' }, { readFile: () => { throw new Error('no'); } }).ok && !runnerAllowed({ GITHUB_ACTIONS: 'false' }, { readFile: () => { throw new Error('no'); } }).ok);
    // the real shape (heavy.mjs:476 spawns the gate as its child, :605 the gate spawns the command; the lock pid is heavy's own pid): heavy 100 -> gate 110 -> runner 120
    const chain = new Map([[1, 0], [100, 1], [110, 100], [120, 110], [130, 120]]);
    check('ci guard: heavy -> gate -> runner chain: a lock holding heavy\'s pid allows a runner two levels down', runnerAllowed({}, { readFile: () => JSON.stringify({ pid: 100 }), procTable: () => chain, pid: 130 }).ok === true);
    // Linux: pid 1 (init) is an ancestor of every process; a lock naming the root of the tree must never count as "held by an ancestor"
    const rootTable = new Map([[1, 0], [50, 1], [60, 50], [70, 60]]);
    check('ci guard: a lock naming the root of the process tree (pid 1, init) refuses although it is an ancestor', runnerAllowed({}, { readFile: () => JSON.stringify({ pid: 1 }), procTable: () => rootTable, pid: 70 }).ok === false);
    check('ci guard: a lock naming a root with no parent row (a tree top) refuses', runnerAllowed({}, { readFile: () => JSON.stringify({ pid: 50 }), procTable: () => new Map([[50, 0], [60, 50], [70, 60]]), pid: 70 }).ok === false);
    check('ci guard: a lock naming a mid-tree ancestor still allows', runnerAllowed({}, { readFile: () => JSON.stringify({ pid: 60 }), procTable: () => rootTable, pid: 70 }).ok === true);
    check('ci guard: the same chain with a gate whose parent is gone (re-parented) refuses', runnerAllowed({}, { readFile: () => JSON.stringify({ pid: 100 }), procTable: () => new Map([[100, 1], [110, 0], [120, 110], [130, 120]]), pid: 130 }).ok === false);
    check('ci guard: a lock whose pid is a live ancestor allows', runnerAllowed({}, fake()).ok === true);
    check('ci guard: a live pid that is not an ancestor refuses', runnerAllowed({}, fake({ readFile: () => JSON.stringify({ pid: 99 }) })).ok === false);
    check('ci guard: a pid that is gone refuses', runnerAllowed({}, fake({ readFile: () => JSON.stringify({ pid: 11 }) })).ok === false);
    check('ci guard: a lock without a pid refuses', runnerAllowed({}, fake({ readFile: () => '{}' })).ok === false);
    check('ci guard: a process table that throws refuses (fails closed)', runnerAllowed({}, fake({ procTable: () => { throw new Error('boom'); } })).ok === false);
    check('ci guard: ancestorsOf walks the chain and stops on a loop', [...ancestorsOf(30, table)].join() === '20,10,1' && [...ancestorsOf(5, new Map([[5, 6], [6, 5]]))].join() === '6,5');
    let real = null;
    try { real = readProcTable(); } catch (e) { real = String(e.message); }
    check('ci guard: the real process read on this OS finds process.ppid in the chain of process.pid', real instanceof Map && ancestorsOf(process.pid, real).has(process.ppid), typeof real === 'string' ? real : `${real.size} processes`);
    const lk2 = join(tmp, 'real.lock');
    writeFileSync(lk2, JSON.stringify({ pid: process.ppid }));
    check('ci guard: a real lock holding this process\'s parent allows (real process read)', runnerAllowed({ HEAVY_LOCK: lk2 }).ok === true, JSON.stringify(runnerAllowed({ HEAVY_LOCK: lk2 })));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
