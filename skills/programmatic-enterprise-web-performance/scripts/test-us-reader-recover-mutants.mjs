// test-us-reader-recover-mutants.mjs -- WALL-CAPTURE mutants: each patched copy of the reader must turn its own case red in test-us-reader-recover.mjs.
// Copies sit beside the reader (its relative imports keep working) and are deleted after each run.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const READER = path.join(HERE, '..', 'collector', 'src', 'us-browser-reader.mjs');
const TEST = path.join(HERE, 'test-us-reader-recover.mjs');
const MUTANTS = [
  ['m1', "fs.writeFileSync(base + '.png', Buffer.from(shot.data, 'base64'));", "0;"],
  ['m2', "if (inRepo(dumpDir)) return 'refused-in-repo';", "if (false) return 'refused-in-repo';"],
  ['m3', "if (CAPTURED.has(key)) return 'skipped-cap';", "if (false) return 'skipped-cap';"],
  ['m5', "|| underRoot(realOf(REPO_ROOT), realOf(dir));", ";"],
  ['m6', "await humanClick(pointerIo(conn), { to: { x, y } });", "await conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await conn.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });"],   // CAPTCHA-1: a teleport click (no move before the press)
  ['m7', "let parsed = parse(await load());", "await io.sleep(); let parsed = parse(await load());"],   // CAPTCHA-1 (HEAD 12-13): a read with no wall waits
  ['m4', "const shot = await conn.send('Page.captureScreenshot', { format: 'png' });", "await conn.send('Page.reload', {}); const shot = await conn.send('Page.captureScreenshot', { format: 'png' });"],
];
const src = fs.readFileSync(READER, 'utf8');
let bad = 0;
for (const [id, from, to] of MUTANTS) {
  const n = src.split(from).length - 1;
  if (n !== 1) { console.log(id + ' FROM-TEXT OCCURS ' + n + ' TIMES'); bad++; continue; }
  const copy = READER.replace(/\.mjs$/, '.' + id + '.mjs');
  fs.writeFileSync(copy, src.replace(from, () => to));
  try {
    const r = spawnSync(process.execPath, [TEST], { env: { ...process.env, MUTANT: id }, encoding: 'utf8', timeout: 120000 });
    const red = r.status !== 0 && new RegExp('(✖|not ok \\d+ -) ' + id + ':').test(r.stdout || '');
    console.log(id + (red ? ' CAUGHT' : ' SURVIVED') + ' exit=' + r.status);
    if (!red) bad++;
  } finally { fs.rmSync(copy, { force: true }); }
}
process.exit(bad ? 1 : 0);
