// gather.mjs takes orders (--orders FILE.md) and given facts (--facts FILE.json), and reads a snapshot folder with a run number (FEEDER-GATHER).
// Fixtures: invented. A fixture folder of an invented client is in fixtures/gather-orders; snapshot folders are built in a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATHER = path.join(HERE, '..', 'feeder', 'gather.mjs');
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const FX = path.join(HERE, 'fixtures', 'gather-orders');
const ORDERS = path.join(FX, 'orders.md');
const FACTS = path.join(FX, 'facts.json');

function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-ord-' + tag + '-')); }

function gather(args, script = GATHER) {
  const dir = tmp('out');
  const out = path.join(dir, 'digest.json');
  const r = spawnSync(process.execPath, [script, ...args, '--out', out], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, text, digest: text ? JSON.parse(text) : null };
}
const plain = (extra = []) => gather(['--run', RUN, '--no-snapshot', ...extra]);

// a run folder with a snapshots folder beside it; each snapshot is {name, marker, pages}
function runWithSnapshots(snaps) {
  const parent = tmp('snaps');
  const run = path.join(parent, 'pewp');
  fs.mkdirSync(run);
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Thin Co' }));
  for (const s of snaps) {
    const dir = path.join(parent, 'snapshots', s.name);
    fs.mkdirSync(s.pages === 'missing' ? dir : path.join(dir, 'pages'), { recursive: true });
    if (s.pages !== false && s.pages !== 'missing') {
      fs.mkdirSync(path.join(dir, 'pages', 'home'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'pages', 'home', 'head.html'), '<title>' + s.marker + '</title>');
      fs.writeFileSync(path.join(dir, 'pages', 'home', 'body.html'), '<h1>' + s.marker + '</h1>');
    }
  }
  return { parent, run };
}
const snapName = (d) => d.snapshot && path.basename(d.snapshot.path);

function mutate(src, from, to, tag) {
  assert.ok(src.includes(from), 'the patch target exists: ' + from);
  const f = path.join(tmp('mut-' + tag), 'gather.mjs');
  fs.writeFileSync(f, src.split(from).join(to));
  return f;
}
const SRC = () => fs.readFileSync(GATHER, 'utf8');

test('orders: every line that starts with "- " is an order with an id, its text and FILE#Lline; no file means []', () => {
  const r = plain(['--orders', ORDERS]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.digest.orders, [
    { id: 'O1', text: 'Tessera side audience: one page at most, no page family', source: 'orders.md#L3' },
    { id: 'O2', text: 'Keep the phone number in the header on every page', source: 'orders.md#L6' },
    { id: 'O3', text: 'Never show prices or fee tables', source: 'orders.md#L8' },
  ]);
  assert.deepEqual(plain().digest.orders, [], 'no file given: an empty list');
});

test('orders: a file named but not readable stops with exit 1 and one line', () => {
  const r = gather(['--run', RUN, '--no-snapshot', '--orders', path.join(FX, 'nope.md')]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
  assert.match(r.stderr, /nope\.md/);
  assert.equal(r.text, '', 'no digest is written');
});

test('facts: legal.ID adds a legal row; any other key becomes a given client fact; a given fact wins and names the old value in ignored', () => {
  const base = plain().digest;
  assert.equal(base.client.phone.value, '+1-555-010-0142', 'the run folder gives its own phone');
  assert.ok(!('brokerage' in base.client));
  const r = plain(['--facts', FACTS]);
  assert.equal(r.status, 0, r.stderr);
  const d = r.digest;
  const lic = d.legal.find((l) => l.id === 'licence' && l.source === 'prep-sheet.md#L12');
  assert.ok(lic, JSON.stringify(d.legal));
  assert.equal(lic.text, 'Licence 0000000 (invented)');
  assert.ok(d.legal.some((l) => l.id === 'broker' && l.text.startsWith('Marlow Finch Realty Group')));
  assert.deepEqual(d.client.brokerage, { value: 'Marlow Finch Realty Group', source: 'prep-sheet.md#L9', how: 'given' });
  assert.deepEqual(d.client.phone, { value: '+1-555-010-0199', source: 'prep-sheet.md#L4', how: 'given' }, 'the given fact wins');
  const ig = d.ignored.filter((x) => /replaced by a given fact/.test(x) && x.startsWith('client.phone '));
  assert.equal(ig.length, 1, JSON.stringify(d.ignored));
  assert.ok(ig[0].includes('+1-555-010-0142'), ig[0]);
  assert.ok(!d.ignored.some((x) => /brokerage/.test(x)), 'no old value to name for a new key');
});

test('facts: a given legal.ID replaces the run folder\'s legal row of that id (one row; the old one named in ignored)', () => {
  const base = plain().digest;
  const old = base.legal.filter((l) => l.id.replace(/^legal\./, '') === 'licence');
  assert.equal(old.length, 1, 'the run folder gives its own licence row: ' + JSON.stringify(base.legal));
  const d = plain(['--facts', FACTS]).digest;
  const rows = d.legal.filter((l) => l.id.replace(/^legal\./, '') === 'licence');
  assert.equal(rows.length, 1, 'one licence row: ' + JSON.stringify(d.legal));
  assert.deepEqual(rows[0], { id: 'licence', text: 'Licence 0000000 (invented)', value: 'Licence 0000000 (invented)', source: 'prep-sheet.md#L12', how: 'given' });
  const ig = d.ignored.filter((x) => /replaced by a given fact/.test(x) && x.startsWith('legal.licence '));
  assert.equal(ig.length, 1, JSON.stringify(d.ignored));
  assert.ok(ig[0].includes(old[0].value) && ig[0].includes(old[0].source), ig[0]);
});

test('facts: a given fact over a list the run folder gave names the old values, never "undefined"', () => {
  const f = path.join(tmp('socials'), 'facts.json');
  fs.writeFileSync(f, JSON.stringify([{ key: 'socials', value: ['https://example.invalid/marlow'], source: 'prep-sheet.md#L20' }]));
  const base = plain().digest;
  assert.ok(Array.isArray(base.client.socials) && base.client.socials.length > 0, 'the run folder gives a list of socials');
  const d = plain(['--facts', f]).digest;
  const ig = d.ignored.filter((x) => x.startsWith('client.socials '));
  assert.equal(ig.length, 1, JSON.stringify(d.ignored));
  assert.ok(!/undefined/.test(ig[0]), ig[0]);
  assert.ok(ig[0].includes(JSON.stringify(base.client.socials[0].value ?? base.client.socials[0])), ig[0]);
});

test('facts: a row with no source, a file that is not JSON and one that is not a list stop with exit 1 and one line', () => {
  const cases = [['facts-no-source.json', /row 2.*phone.*source/i], ['facts-bad.txt', /not JSON/i], ['facts-object.json', /not a list/i], ['nope.json', /nope\.json/]];
  for (const [f, re] of cases) {
    const r = gather(['--run', RUN, '--no-snapshot', '--facts', path.join(FX, f)]);
    assert.equal(r.status, 1, f + ': ' + r.stderr);
    assert.equal(r.stderr.trim().split('\n').length, 1, f + ': ' + r.stderr);
    assert.match(r.stderr, re, f);
    assert.equal(r.text, '', f + ': no digest is written');
  }
});

test('cap: orders and given facts are never cut, however small the cap', () => {
  const dir = tmp('manyorders');
  const lines = [];
  for (let i = 1; i <= 40; i++) lines.push('- Order number ' + i + ' says one thing about the pages, in plain words, for the size test.');
  const big = path.join(dir, 'big-orders.md');
  fs.writeFileSync(big, lines.join('\n') + '\n');
  const r = plain(['--orders', big, '--facts', FACTS, '--cap', '500']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.digest.orders.length, 40);
  assert.equal(r.digest.client.phone.how, 'given');
  assert.ok(r.digest.legal.some((l) => l.id === 'licence'));
  assert.ok(Object.keys(r.digest.cut).length > 1, 'the cap did cut other things: ' + JSON.stringify(r.digest.cut));
  assert.ok(!('orders' in r.digest.cut));
});

test('snapshot names: YYYY-MM-DD-N is a snapshot; newest first by date, then N as a number (no N = 1)', () => {
  const { run } = runWithSnapshots([
    { name: '2026-03-01', marker: 'S-A' }, { name: '2026-03-01-2', marker: 'S-B' }, { name: '2026-03-01-10', marker: 'S-C' }, { name: '2026-02-28-5', marker: 'S-D' }]);
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(snapName(r.digest), '2026-03-01-10');
  assert.ok(r.text.includes('S-C') && !r.text.includes('S-B'));
  const two = runWithSnapshots([{ name: '2026-03-01', marker: 'S-A' }, { name: '2026-03-01-2', marker: 'S-B' }, { name: '2026-02-28-9', marker: 'S-D' }]);
  assert.equal(snapName(gather(['--run', two.run]).digest), '2026-03-01-2', 'a second snapshot of a day beats the first of that day');
  const ex = gather(['--run', two.run, '--snapshot', path.join(two.parent, 'snapshots', '2026-03-01-2')]);
  assert.equal(snapName(ex.digest), '2026-03-01-2');
  assert.ok(ex.text.includes('S-B'));
  const one = gather(['--run', two.run, '--snapshot', path.join(two.parent, 'snapshots', '2026-03-01')]);
  assert.equal(snapName(one.digest), '2026-03-01');
});

test('snapshot names: a candidate with no pages is skipped, named in unreadable, and the next one is read', () => {
  const { run, parent } = runWithSnapshots([{ name: '2026-03-02', marker: 'S-E', pages: 'missing' }, { name: '2026-03-01', marker: 'S-A' }]); // the first has no pages folder at all
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(snapName(r.digest), '2026-03-01');
  assert.deepEqual(r.digest.unreadable.filter((u) => /snapshots/.test(u.path)), [{ path: 'snapshots/2026-03-02', error: 'snapshot holds no pages' }]);
  const empty = runWithSnapshots([{ name: '2026-03-02-2', marker: 'S-F', pages: false }, { name: '2026-03-02', marker: 'S-E' }]);
  const r2 = gather(['--run', empty.run]);
  assert.equal(snapName(r2.digest), '2026-03-02', 'an empty pages folder is skipped too');
  assert.ok(r2.digest.unreadable.some((u) => u.path === 'snapshots/2026-03-02-2' && u.error === 'snapshot holds no pages'));
  const only = runWithSnapshots([{ name: '2026-03-02', marker: 'S-E', pages: false }]);
  const r3 = gather(['--run', only.run]);
  assert.equal(r3.status, 0, r3.stderr);
  assert.equal(r3.digest.snapshot, null);
  assert.ok(r3.digest.absent.includes('snapshots'));
});

test('snapshot names: set-aside-2026-01-01-2 is never opened, named or found', () => {
  const { run, parent } = runWithSnapshots([{ name: 'set-aside-2026-01-01-2', marker: 'S-SET' }, { name: '2025-12-30', marker: 'S-OK' }]);
  const auto = gather(['--run', run]);
  assert.ok(!auto.text.includes('S-SET'));
  assert.equal(snapName(auto.digest), '2025-12-30');
  const named = gather(['--run', run, '--snapshot', path.join(parent, 'snapshots', 'set-aside-2026-01-01-2')]);
  assert.ok(!named.text.includes('S-SET'));
  assert.ok(named.digest.excluded.some((e) => e.path === 'snapshots/set-aside-2026-01-01-2' && e.match === 'set-aside'), JSON.stringify(named.digest.excluded));
});

test('the usage line and the header comment name --orders and --facts', () => {
  const r = spawnSync(process.execPath, [GATHER], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--orders FILE/);
  assert.match(r.stderr, /--facts FILE/);
  const head = SRC().split('\n').slice(0, 12).join('\n');
  assert.match(head, /--orders/);
  assert.match(head, /--facts/);
});

test('mutants: each gate, broken, turns its test red', () => {
  const src = SRC();
  const cases = [
    ['cap cuts orders', "trim('existingPages', d.existingPages);", "trim('existingPages', d.existingPages); trim('orders', d.orders);",
      (f) => { const big = path.join(tmp('mo'), 'o.md'); fs.writeFileSync(big, Array.from({ length: 40 }, (_, i) => '- Order ' + i + ' with some words to fill the size of the file.').join('\n')); return plain(['--orders', big, '--cap', '500']).digest.orders.length === 40 && gather(['--run', RUN, '--no-snapshot', '--orders', big, '--cap', '500'], f).digest.orders.length < 40; }],
    ['old date filter', '/^\\d{4}-\\d\\d-\\d\\d(?:-\\d+)?$/', '/^\\d{4}-\\d\\d-\\d\\d$/',
      (f) => { const s = runWithSnapshots([{ name: '2026-03-01', marker: 'M-A' }, { name: '2026-03-01-2', marker: 'M-B' }]); return snapName(gather(['--run', s.run], f).digest) === '2026-03-01'; }],
    ['N sorted as text', 'y.n - x.n', 'String(y.n).localeCompare(String(x.n))',
      (f) => { const s = runWithSnapshots([{ name: '2026-03-01-2', marker: 'M-A' }, { name: '2026-03-01-10', marker: 'M-B' }]); return snapName(gather(['--run', s.run], f).digest) === '2026-03-01-2'; }],
    ['given fact does not win', 'd.client[f.key] = {', 'if (!d.client[f.key]) d.client[f.key] = {',
      (f) => gather(['--run', RUN, '--no-snapshot', '--facts', FACTS], f).digest.client.phone.value === '+1-555-010-0142'],
    ['no-source row accepted', "const noSource = typeof row.source !== 'string' || row.source.trim() === '';", 'const noSource = false;',
      (f) => !/row 2.*source/.test(gather(['--run', RUN, '--no-snapshot', '--facts', path.join(FX, 'facts-no-source.json')], f).stderr)],
    ['empty snapshot read', 'if (!hasPages(dir))', 'if (false)',
      (f) => { const s = runWithSnapshots([{ name: '2026-03-02', marker: 'M-E', pages: false }, { name: '2026-03-01', marker: 'M-A' }]); return snapName(gather(['--run', s.run], f).digest) === '2026-03-02'; }],
  ];
  for (const [tag, from, to, broken] of cases) {
    const f = mutate(src, from, to, tag.replace(/\W+/g, '-'));
    assert.ok(broken(f), 'mutant "' + tag + '" is caught');
  }
});
