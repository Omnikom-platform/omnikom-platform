// Gates for "what the runner does while a step that reads the sheet is running" (test/seo-sheet-age.mjs). No clock, no count of time: every wait is for a FILE or for what the SHEET says.
//   --id <id> --out <file>
//   --await-file <f>                              waits until <f> exists, then ends (a step that ends only after the reader has started)
//   --mark <f> --sheet <sheet.json> --station <id> --run <n>   writes <f> at its start, then waits until the sheet shows >= n RUN steps in that station
// Bounded: after 60 s without what it waits for it exits 1 and says so (a runner that never made the sheet again), so no step can hang the test.
import { existsSync, readFileSync } from 'node:fs';
import { arg, begin, end, sleep, write } from './fx.mjs';

const id = begin();
const until = async (ok, what) => { for (const t0 = Date.now(); !ok(); await sleep(40)) if (Date.now() - t0 > 60000) { console.error(id + ': ' + what() + ' did not happen in 60 s'); process.exit(1); } };
if (arg('mark')) write(arg('mark'), id);
if (arg('await-file')) await until(() => existsSync(arg('await-file')), () => 'the file ' + arg('await-file') + ' appearing');
if (arg('sheet')) {
  let last = 0;
  const runs = () => { try { const st = JSON.parse(readFileSync(arg('sheet'), 'utf8')).stations.find(x => x.id === arg('station')); return st ? st.counts.RUN || 0 : 0; } catch { return 0; } };
  await until(() => (last = runs()) >= Number(arg('run')), () => 'the sheet showing ' + arg('run') + ' RUN steps in station ' + arg('station') + ' (it shows ' + last + ')');
}
write(arg('out'), JSON.stringify({ id }));
console.log(id + ' done');
end(id);
