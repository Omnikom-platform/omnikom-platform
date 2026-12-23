// a stand-in for ~/.claude/scripts/heavy.mjs (which is not on a CI machine): node fake-heavy.mjs [--wait-min <n>] --label <text> -- <command...>
// It takes NO lock: if two heavy steps never overlap in the record, the runner did that, not this file.
// It says what the real one says on stderr: "heavy: waiting for ..." while another job holds the lock, "heavy: gave up after N min: ... Nothing was run." and exit 75 when the
// wait ran out, and "heavy: running <label> (lock ...)" when the command starts. Two switches stand for the lock holder (VE-2):
//   SEO_FIXTURE_LOCK_HOLD_MS=<ms>   another job holds the lock for this long from the start of this file
//   SEO_FIXTURE_HEAVY_SILENT=1      the lock never opens and nothing is printed (a heavy.mjs that is stuck); the file ends itself after 60 s
import { appendFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const label = argv[argv.indexOf('--label') + 1];
const waitMin = argv.includes('--wait-min') ? Number(argv[argv.indexOf('--wait-min') + 1]) : 30;
const hold = Number(process.env.SEO_FIXTURE_LOCK_HOLD_MS || 0);
if (process.env.SEO_FIXTURE_HEAVY_RAM === '1') { process.stderr.write(`heavy: refused: 1.0 GB of RAM free, under 4 GB, after waiting ${waitMin} min. Nothing was run.\n`); process.exit(75); }   //   SEO_FIXTURE_HEAVY_RAM=1  the RAM wait ran out (heavy.mjs exit 75, "refused:")
const mute = process.env.SEO_FIXTURE_HEAVY_MUTE === '1';   //   SEO_FIXTURE_HEAVY_MUTE=1  holds the lock and runs the command but never prints "running" (the wording changed)
//   SEO_FIXTURE_HEAVY_NOREAD=<n>  the first n starts end as the real one does when it cannot read its own creation time (exit 75, nothing ran); SEO_FIXTURE_HEAVY_OTHER75=1 another exit 75 text
const tries = `${process.env.SEO_FIXTURE_RECORD}.noread`;
if (process.env.SEO_FIXTURE_HEAVY_NOREAD) { appendFileSync(tries, 'x'); if (readFileSync(tries, 'utf8').length <= Number(process.env.SEO_FIXTURE_HEAVY_NOREAD)) { process.stderr.write("heavy: cannot read this process's creation time (pwsh), so the lock could not be checked; refusing to run\n"); process.exit(75); } }
if (process.env.SEO_FIXTURE_HEAVY_OTHER75 === '1') { appendFileSync(tries, 'x'); process.stderr.write('heavy: something else is wrong\n'); process.exit(75); }
if (process.env.SEO_FIXTURE_HEAVY_SILENT === '1') { await new Promise(r => setTimeout(r, 60000)); process.exit(1); }
if (hold > 0) {
  process.stderr.write('heavy: waiting for stub holder by PID 4242 since 00:00\n');
  const waitMs = waitMin * 60000;
  await new Promise(r => setTimeout(r, Math.min(hold, waitMs)));
  if (hold > waitMs) { process.stderr.write(`heavy: gave up after ${waitMin} min: stub holder (PID 4242) still holds the stub lock. Nothing was run.\n`); process.exit(75); }
}
if (!mute) process.stderr.write(`heavy: running ${label} (lock stub)\n`);
const t0 = Date.now();
if (process.env.SEO_FIXTURE_RECORD) appendFileSync(process.env.SEO_FIXTURE_RECORD, JSON.stringify({ id: 'heavy', event: 'start', label, waitMin, t: t0 }) + '\n');
const r = spawnSync(argv[sep + 1], argv.slice(sep + 2), { stdio: 'inherit', timeout: 120000 });
if (process.env.SEO_FIXTURE_RECORD) appendFileSync(process.env.SEO_FIXTURE_RECORD, JSON.stringify({ id: 'heavy', event: 'end', label, t: Date.now() }) + '\n');
process.exit(r.status ?? 1);
