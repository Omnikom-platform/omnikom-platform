// exit 0 unless the sheet is stale when this step looks: the check client-profile.mjs:62-63 makes (sheet mtime < run.updatedAt => blocked), made late, as that script makes it after its node start.
// --id <id> --out <file> --sheet <sheet.json> --log <seo-run.json> [--ms <wait before the check>] [--rows-run <station id>: that station of the sheet must show a RUN step]
// [--seen-file <f>: write there how many distinct log states have been seen] [--count-in <dir> --count <n>: look again and again until <n> files are in <dir> (the other steps' outputs); a sheet older than the log that is STILL older 150 ms later (the log unchanged) is stale, not a gap between two writes]
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { arg, begin, end, sleep, write } from './fx.mjs';

// the same skew as client-profile.mjs (SHEET_SKEW_MS): a sheet written after the log can carry a file time 1 ms before it on Linux (coarse file clock); test/seo-sheet-age.mjs pins both numbers
const SHEET_SKEW_MS = 50;
const id = begin();
const fail = m => { console.error(`${id}: ${m}`); process.exit(1); };
await sleep(Number(arg('ms', 0)));
const look = () => { if (!existsSync(arg('sheet'))) return { gone: true }; try { return { sheetMs: statSync(arg('sheet')).mtimeMs, updatedAt: JSON.parse(readFileSync(arg('log'), 'utf8')).updatedAt }; } catch { return null; } };
const stale = l => l && !l.gone && l.sheetMs + SHEET_SKEW_MS < Date.parse(l.updatedAt);
const older = l => `the sheet is older than the run log (${new Date(l.sheetMs).toISOString()} against ${l.updatedAt})`;
const seen = new Set();
if (arg('count-in')) {
  // file times only (a read of the log here can make the runner's own rename of the log fail on Windows: client-profile reads it once, this polls)
  const times = () => { try { return { sheetMs: statSync(arg('sheet')).mtimeMs, logMs: statSync(arg('log')).mtimeMs }; } catch { return null; } };
  for (const t0 = Date.now(); Date.now() - t0 < 120000 && (existsSync(arg('count-in')) ? readdirSync(arg('count-in')).length : 0) < Number(arg('count')); await sleep(60)) {
    const l = times();
    if (!l) continue;
    seen.add(l.logMs);
    if (arg('seen-file')) write(arg('seen-file'), String(seen.size));   // the sign that this step has looked once: test/seo-sheet-age.mjs (fresh, polling mode) waits for this file, then writes the output file this loop waits for
    if (l.sheetMs + SHEET_SKEW_MS < l.logMs) { await sleep(200); const m = times(); if (m && m.logMs === l.logMs && m.sheetMs + SHEET_SKEW_MS < m.logMs) fail('the sheet is older than the run log (' + new Date(m.sheetMs).toISOString() + ' against ' + new Date(m.logMs).toISOString() + ')'); }
  }
  await sleep(600);   // the last settle saves the log after the last output file is there
}
const l = look();
if (!l || l.gone) fail('no sheet at ' + arg('sheet'));
if (stale(l)) fail(older(l));
if (arg('rows-run')) {
  const st = JSON.parse(readFileSync(arg('sheet'), 'utf8')).stations.find(x => x.id === arg('rows-run'));
  if (!st || !(st.counts.RUN >= 1)) fail("the sheet's rows do not show the step that ended meanwhile: station " + arg('rows-run') + ' ' + JSON.stringify(st && st.counts));
}
write(arg('out'), JSON.stringify({ id, seen: seen.size }));
console.log(`${id} done`);
end(id);
