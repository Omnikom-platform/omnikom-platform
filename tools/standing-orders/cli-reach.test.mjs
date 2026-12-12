// CLI-REACH tests (B18). Run: node tools/standing-orders/cli-reach.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReach } from './cli-reach.mjs';

function tmpRepo(files) {
  const root = mkdtempSync(join(tmpdir(), 'cli-reach-'));
  const all = { 'tools/omnikom-cli/omnikom.mjs': "import './commands/a.mjs';\n", 'tools/omnikom-cli/commands/a.mjs': 'export const a = 1;\n', ...files };
  for (const [p, t] of Object.entries(all)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t); }
  return root;
}
const PRIVATE = 'console.log(process.argv[2]);\n';

test('r1 a new tool with a main and no verb fails naming it', () => {
  const root = tmpRepo({ 'tools/private/x.mjs': PRIVATE });
  try {
    const p = checkReach(root, '');
    assert.equal(p.length, 1);
    assert.match(p[0], /tools\/private\/x\.mjs/);
    assert.match(p[0], /B18/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r1b a tool reached by an import, by a registry row, or with no main passes', () => {
  const root = tmpRepo({
    'tools/omnikom-cli/commands/a.mjs': "import '../../wired/w.mjs';\n",
    'tools/wired/w.mjs': "import './deep.mjs'; console.log(process.argv);\n",
    'tools/wired/deep.mjs': PRIVATE,
    'tools/omnikom-cli/registry.json': '{"commands":{"x":{"script":"tools/rowed/r.mjs"}}}',
    'tools/rowed/r.mjs': PRIVATE,
    'tools/libonly/l.mjs': 'export const l = 1;\n',
  });
  try { assert.deepEqual(checkReach(root, ''), []); } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r2 the same tool listed with a reason passes', () => {
  const root = tmpRepo({ 'tools/private/x.mjs': PRIVATE });
  try { assert.deepEqual(checkReach(root, '# c\ntools/private/x.mjs | before 2026-12-12\n'), []); } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r3 a listed line with no reason fails', () => {
  const root = tmpRepo({ 'tools/private/x.mjs': PRIVATE });
  try {
    for (const text of ['tools/private/x.mjs\n', 'tools/private/x.mjs |  \n']) {
      const p = checkReach(root, text);
      assert.ok(p.some((l) => /no reason/.test(l) && /tools\/private\/x\.mjs/.test(l)), text);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r5 a stale allowlist line fails: the tool is gone, now reached, or has no main', () => {
  const root = tmpRepo({
    'tools/omnikom-cli/commands/a.mjs': "import '../../wired/w.mjs';\n",
    'tools/wired/w.mjs': PRIVATE,
    'tools/libonly/l.mjs': 'export const l = 1;\n',
  });
  try {
    for (const p of ['tools/gone/g.mjs', 'tools/wired/w.mjs', 'tools/libonly/l.mjs']) {
      const out = checkReach(root, p + ' | before 2026-12-12\n');
      assert.ok(out.some((l) => /stale/.test(l) && l.includes(p)), p + ': ' + JSON.stringify(out));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r6 a test list or a comment is not a verb: a tool named only there fails', () => {
  const root = tmpRepo({
    'tools/omnikom-cli/lib/select.mjs': "S('x tests', 'tools/test/test-x.mjs');\nS('y tests', 'tools/y/y.test.mjs');\n",
    'tools/test/test-x.mjs': "// Tests for tools/viatest/x.mjs\nimport '../viatest/x2.mjs';\n",
    'tools/y/y.test.mjs': "import './y.mjs';\n",
    'tools/viatest/x.mjs': PRIVATE,
    'tools/viatest/x2.mjs': PRIVATE,
    'tools/y/y.mjs': PRIVATE,
    'tools/omnikom-cli/commands/a.mjs': "// unlike tools/viacomment/c.mjs, this verb does its own work\n /* tools/viacomment/d.mjs */\nexport const a = 1;\n",
    'tools/viacomment/c.mjs': PRIVATE,
    'tools/viacomment/d.mjs': PRIVATE,
  });
  try {
    const out = checkReach(root, '');
    for (const p of ['tools/viatest/x.mjs', 'tools/viatest/x2.mjs', 'tools/y/y.mjs', 'tools/viacomment/c.mjs', 'tools/viacomment/d.mjs']) assert.ok(out.some((l) => l.startsWith(p + ':')), p + ' missing in ' + JSON.stringify(out));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('r4 the real tree passes', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const allow = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'cli-reach-allow.txt'), 'utf8');
  assert.deepEqual(checkReach(root, allow), []);
});

test('r7 each allowlist line names the owner its charter gives (docs/departments/<slug>.md "## Owns")', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const D = join(root, 'docs', 'departments');
  const owns = [];
  for (const f of readdirSync(D).filter((f) => f.endsWith('.md') && !/^(README|TEMPLATE)/.test(f))) {
    const m = readFileSync(join(D, f), 'utf8').replace(/\r/g, '').match(/\n## Owns\n([\s\S]*?)\n## /);
    for (const l of m ? m[1].split('\n') : []) { const p = l.match(/^- `([^`]+)`/); if (p) owns.push([p[1], f.slice(0, -3)]); }
  }
  const bad = [];
  for (const line of readFileSync(join(root, 'tools', 'standing-orders', 'cli-reach-allow.txt'), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const p = line.split('|')[0].trim();
    const hit = owns.filter(([o]) => (o.endsWith('/') ? p.startsWith(o) : p === o)).sort((a, b) => b[0].length - a[0].length)[0];
    const want = 'owner ' + (hit ? hit[1] : 'none');
    if (!new RegExp(want.replace(/[-]/g, '\\-') + '(\\b|$)').test(line)) bad.push(p + ': want "' + want + '"');
  }
  assert.deepEqual(bad, []);
});
