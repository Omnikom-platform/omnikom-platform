// Tests for the run order of lib/seo-run.mjs (BROWSE-LIKE-A-PERSON AREA1-RUNORDER): R1 a step that prints more than the buffer is stopped and reported as FAILED "could not run", on every platform
// (on Windows the killed child exits with code 1, and the runner read that as a plain exit 1 and lost the reason). Watched-fail mutants (run through heavy.mjs by the builder, 2026-12-13): the status left as the exit code, and a kill at every chunk after the limit.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function seoRunOrderTests({ check, lib }) {
  const run_ = await lib('seo-run.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-runorder-'));
  try {
    const big = join(dir, 'big.mjs');
    writeFileSync(big, "const chunk = 'x'.repeat(4096); for (let i = 0; i < 50; i++) process.stdout.write(chunk); setTimeout(() => process.exit(7), 400);\n");
    const kills = [];
    const guard = { isAlive: () => false, listProcs: () => [], killTree: () => {} };
    const kill = pid => { kills.push(pid); };   // the kill does nothing: the step ends itself with exit code 7 (as a killed child on Windows ends with a code, not null), so only the runner's own rule can make the status null
    const r = await run_.runStep(guard, [process.execPath, big], { cwd: dir, env: process.env, timeout: 30000, graceMs: 200, kill, maxBuffer: 20000 });
    check('seo run order: a step that prints more than the buffer ends with status null and the reason (the runner then says "could not run", never a bare exit code) [seo-run-order]', r.status === null && r.error && /more than 64 MB/.test(r.error.message) && !r.timedOut, JSON.stringify({ status: r.status, error: r.error && r.error.message, timedOut: r.timedOut }));
    check('seo run order: the step is killed once, not at every chunk after the limit [seo-run-order]', kills.length === 1, 'kills: ' + kills.length);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
