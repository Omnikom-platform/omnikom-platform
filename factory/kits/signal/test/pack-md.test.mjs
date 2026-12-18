// PACK.md must be what tools/make-pack-md.mjs writes now: the written shape cannot drift from pack.schema.json or the row rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (...a) => spawnSync(process.execPath, [path.join(KIT, 'tools/make-pack-md.mjs'), ...a], { encoding: 'utf8', timeout: 60000 });

test('PACK.md is current (make-pack-md --check)', () => {
  const r = run('--check');
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('PACK.md names every key of pack.json and every pack file', () => {
  const md = fs.readFileSync(path.join(KIT, 'PACK.md'), 'utf8');
  const S = JSON.parse(fs.readFileSync(path.join(KIT, 'pack.schema.json'), 'utf8'));
  for (const k of S.required) assert.ok(md.includes('`' + k + '`'), 'PACK.md does not name the key ' + k);
  for (const f of ['rows.json', 'contract.json', 'site-measure.json', 'plan/sitemap.json', 'fragments/areas-map.html', 'assets/apple-touch-icon.png', 'CREDITS.md']) assert.ok(md.includes(f), 'PACK.md does not name the file ' + f);
});

test('PACK.md says UNPROVEN where a key was not determined', () => {
  assert.match(fs.readFileSync(path.join(KIT, 'PACK.md'), 'utf8'), /UNPROVEN/);
});
