// Seeded faults for the stage-2 guards (collector/src/stage-guard.mjs, browser-channel.mjs): each row breaks one guard in a
// COPY of the collector, runs test/stage-guard.test.mjs there and must see it red (a hang cut by the timeout counts as red).
// Offline: fakes only, no browser, no network. The omnikom-cli mutate.mjs copies only tools/omnikom-cli, so these rows live here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const COL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'collector');
const ROWS = [
  ['the stage deadline is not raced (stage 2 hangs again)', 'src/stage-guard.mjs', "const won = await Promise.race([work, after(stageMs, 'deadline')]);", 'const won = await work;'],
  ['the browser order is Edge first', 'src/browser-channel.mjs', "if (CHROME_PATHS.some((p) => exists(p))) return 'chrome';", "if (false) return 'chrome';"],
  ['the no-browser guard is off (stage 2 starts with no browser)', 'src/stage-guard.mjs', 'if (!pickChannel(exists)) {', 'if (false) {'],
  ['a cross-cutting job has no deadline', 'src/stage-guard.mjs', 'setTimeout(() => res({ deadline: true }), jobMs)', 'setTimeout(() => res({ deadline: true }), 1e9)'],
];
for (const [name, file, find, repl] of ROWS) {
  test('seeded fault is caught: ' + name, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-guard-mut-'));
    try {
      fs.cpSync(path.join(COL, 'src'), path.join(dir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'test'));
      fs.copyFileSync(path.join(COL, 'test', 'stage-guard.test.mjs'), path.join(dir, 'test', 'stage-guard.test.mjs'));
      const p = path.join(dir, file), text = fs.readFileSync(p, 'utf8');
      assert.equal(text.split(find).length - 1, 1, 'target text occurs exactly once in ' + file);
      fs.writeFileSync(p, text.split(find).join(repl));
      const r = spawnSync(process.execPath, ['--test', 'test/stage-guard.test.mjs'], { cwd: dir, encoding: 'utf8', timeout: 20000 });
      // a copy that cannot load (a module not found, a syntax error) crashed: counted as survived, never as caught
      assert.doesNotMatch((r.stdout || '') + (r.stderr || ''), /ERR_MODULE_NOT_FOUND|Cannot find (module|package)|SyntaxError/, 'the copy crashed (survived, not caught): ' + name);
      assert.notEqual(r.status, 0, 'the test stayed green with this fault: ' + name);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}
