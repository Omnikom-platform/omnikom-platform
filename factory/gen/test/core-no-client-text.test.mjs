// CORE-MACHINE: no real client's word anywhere in factory/gen or schemas/site-plan.json (R13). The word list is built from
// fragments, so this file does not match itself. Run: node --test factory/gen/test/core-no-client-text.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..', '..');
const FRAGMENTS = [['Fran', 'cine'], ['Masu', 'di'], ['Valley To ', 'Valley'], ['valleyto', 'valley'], ['V', 'TV'], ['ELE', 'V8'], ['elev', '8ca'], ['Sevi', 'lla'], ['Milg', 'ate'], ['caramil', 'gate'], ['Inte', 'ro']];
const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
export const WORDS = FRAGMENTS.map((f) => f.join(''));
const RE = new RegExp(WORDS.map((w) => '\\b' + escapeRe(w) + '\\b').join('|'), 'i');
const TEXT = /\.(mjs|js|json|md|html|css|txt|tsv|yml|yaml)$/i;

export function scan(dir, base = dir, hits = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') scan(p, base, hits); continue; }
    if (!TEXT.test(e.name)) continue;
    const m = RE.exec(fs.readFileSync(p, 'utf8'));
    if (m) hits.push(path.relative(base, p).split(path.sep).join('/') + ': ' + m[0]);
  }
  return hits;
}

test('the word list is the eleven words of the brief', () => {
  assert.equal(WORDS.length, 11);
  assert.ok(RE.test('the ' + WORDS[10] + ' office'));
  assert.ok(RE.test(WORDS[3].toUpperCase()));
  assert.ok(!RE.test(WORDS[10].toLowerCase() + 'able'), 'a word inside a longer word is not a hit');
});

test('factory/gen holds no client word', () => {
  assert.deepEqual(scan(path.join(REPO, 'factory', 'gen'), REPO), []);
});

test('schemas/site-plan.json holds no client word (when it exists in this worktree)', () => {
  const f = path.join(REPO, 'schemas', 'site-plan.json');
  if (!fs.existsSync(f)) return;   // PLAN-SHAPE writes it in its own worktree; the joined train runs this test on it
  assert.ok(!RE.test(fs.readFileSync(f, 'utf8')));
});

test('planting one word in a copy of the tree is found (the check can fail)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-nct-'));
  fs.mkdirSync(path.join(tmp, 'core'));
  fs.writeFileSync(path.join(tmp, 'core', 'a.mjs'), '// clean\n');
  assert.deepEqual(scan(tmp), []);
  fs.writeFileSync(path.join(tmp, 'core', 'b.html'), '<p>Call ' + WORDS[3].toUpperCase() + ' today</p>');
  assert.deepEqual(scan(tmp), ['core/b.html: ' + WORDS[3].toUpperCase()]);
});
