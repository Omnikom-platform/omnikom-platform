// T-G1: the host-isolation guard of run.mjs (windows-only: it reads the real paths of this machine).
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { hostSnap } from './lib.mjs';

// The real USERPROFILE, read here from this process and never from run.mjs: ctx.real is the guard's own answer, and a
// guard that read a fixture HOME would refuse that same fixture value and stay green.
const REAL_HOME = process.env.USERPROFILE || homedir();

const nested = (ctx, extra, env = process.env) => spawnSync(process.execPath, [ctx.runner, ...extra], { encoding: 'utf8', env, timeout: 600000 });

export const tests = [
  { id: 'T-G1', needs: ['git', 'gitleaks'], async run(ctx) {
    // a) an override equal to the real USERPROFILE stops the run before any test
    const bad = nested(ctx, ['--override', 'USERPROFILE=' + REAL_HOME, '--only', 'T-P1'], { ...process.env });
    const text = (bad.stdout || '') + (bad.stderr || '');
    ctx.ok(bad.status === 1, 'guard run exit ' + bad.status + ' (want 1): ' + text.slice(0, 200));
    ctx.ok(/real path USERPROFILE/.test(text), 'no "real path USERPROFILE" line: ' + text.slice(0, 200));
    ctx.ok(!/ok\s+T-P1|FAIL T-P1/.test(text), 'a test ran before the guard');
    // b) a suite run leaves the real paths as they were
    const realEnv = { ...process.env };
    const before = hostSnap(realEnv);
    const good = nested(ctx, ['--only', 'T-P3,T-P4'], realEnv);
    ctx.ok(good.status === 0, 'nested suite exit ' + good.status + ': ' + ((good.stdout || '') + (good.stderr || '')).slice(-300));
    ctx.eq(hostSnap(realEnv), before, 'host snapshot of the real paths changed');
  } },
];
