// B-WIRE guard test: the capture-collect adapter fails CLOSED — a missing collector home or missing pewpDir
// exits non-zero (pipeline marks the step BLOCKED), never 0 (silently green). Live-run proof is separate (needs the US tunnel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const adapter = path.join(path.dirname(fileURLToPath(import.meta.url)), 'capture-collect.mjs');
const node = process.execPath;

test('missing pewpDir arg → exit 2 (usage), not 0', () => {
  const r = spawnSync(node, [adapter], { encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, 2);
});
test('collector home missing → exit 3 BLOCKED, not 0 (never silently green)', () => {
  const r = spawnSync(node, [adapter, 'C:/nope/pewp'], { encoding: 'utf8', timeout: 15000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: 'C:/definitely/not/here' } });
  assert.equal(r.status, 3);
  assert.match(r.stderr || r.stdout || '', /collector entry not found/i);
});
