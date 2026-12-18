// R2: check-pack says in one line per fault whether a pack can build, and the build stops with the same lines.
// Each case breaks a copy of the plain pack in one way and expects the line that names the file, the key and what is wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAIN = path.join(KIT, 'packs/plain');
const WORK = path.join(process.env.SIGNAL_WORK || path.join(os.tmpdir(), 'signal-check-pack'), 'check-pack-test');
const COPY = path.join(WORK, 'pack');
fs.mkdirSync(WORK, { recursive: true });
fs.cpSync(PLAIN, COPY, { recursive: true, force: true });   // one copy, rewritten file by file (nothing is deleted)
const env = { ...process.env }; delete env.SIGNAL_CONTRACTS_DIR; delete env.SIGNAL_PACK_DIR;
const run = (file, args) => spawnSync(process.execPath, [path.join(KIT, file), ...args], { encoding: 'utf8', env, timeout: 120000 });
const check = () => { const r = run('check-pack.mjs', ['--pack', COPY]); return { code: r.status, lines: r.stdout.split('\n').filter(Boolean), err: r.stderr }; };
const orig = (f) => fs.readFileSync(path.join(PLAIN, f), 'utf8');
const put = (f, t) => fs.writeFileSync(path.join(COPY, f), t);
const edit = (f, fn) => { const o = orig(f); const t = fn(o); assert.notEqual(t, o, 'the patch for ' + f + ' did not apply'); put(f, t); };
const json = (f, fn) => edit(f, (t) => { const o = JSON.parse(t); fn(o); return JSON.stringify(o); });
const restore = (...fs_) => { for (const f of fs_) put(f, orig(f)); };

// each case: what it breaks, the files it touches, the one line it must produce (a pattern), and how many lines at most
const CASES = [
  ['a missing pack.json key', ['pack.json'], () => json('pack.json', (o) => { delete o.origin; }), /^check-pack: pack\.json: origin: is missing/, 1],
  ['a pack.json value of the wrong type', ['pack.json'], () => json('pack.json', (o) => { o.phone.display = 5; }), /^check-pack: pack\.json: phone\.display: must be string, found integer/, 1],
  ['a pack.json that is not JSON', ['pack.json'], () => edit('pack.json', (t) => t.slice(0, -5)), /^check-pack: pack\.json: is not valid JSON/, 1],
  ['a files path that points nowhere', ['pack.json'], () => json('pack.json', (o) => { o.files.rows = 'no-such-rows.json'; }), /^check-pack: no-such-rows\.json: is missing \(files\.rows\)/, 2],
  ['rich text the platform refuses', ['rows.json'], () => edit('rows.json', (t) => t.replace('<p>Three sample cities', '<p><b>Three</b> sample cities')), /^check-pack: rows\.json: faq-1 answer: I-RICHTEXT/, 1],
  ['a row the contract has no page for', ['rows.json'], () => json('rows.json', (o) => { o.splice(o.findIndex((r) => r.id === 'page:/faq'), 1); }), /^check-pack: rows\.json: \/faq: NO-PAGE-ROW contract page has no row/, 1],
  ['no NMLS licence in settings', ['rows.json'], () => json('rows.json', (o) => { const s = o.find((r) => r.id === 'settings'); s.data.licences = s.data.licences.filter((l) => !/^NMLS/.test(l.authority)); }), /^check-pack: rows\.json: settings licences: needs one licence whose authority starts with "NMLS"/, 1],
  ['no street in the settings address', ['rows.json'], () => json('rows.json', (o) => { delete o.find((r) => r.id === 'settings').data.address.street; }), /^check-pack: rows\.json: settings address\.street: is missing or empty/, 2],
  ['a picture width the page cannot take (area hero is a number)', ['rows.json'], () => json('rows.json', (o) => { delete o.find((r) => r.id === 'area-sample-city-1').data.heroImage.height; }), /^check-pack: rows\.json: area-sample-city-1 heroImage\.height: is missing/, 1],
  ['a hero picture file that is not in the pack', ['pack.json'], () => json('pack.json', (o) => { o.heroPhotos.default.file = 'no-such-photo.jpg'; }), /^check-pack: assets\/stock\/no-such-photo\.jpg: is missing \(pack\.json heroPhotos\.default\.file uses it\)/, 1],
  ['a team photo that is not a .jpg', ['rows.json'], () => json('rows.json', (o) => { o.find((r) => r.id === 'team-sample-agent-one').data.photo.asset = '/assets/team/agent-1.png'; }), /^check-pack: rows\.json: team-sample-agent-one photo\.asset: must end in \.jpg/, 2],
  ['a broker licence that settings does not hold', ['pack.json'], () => json('pack.json', (o) => { o.brokerOf['0000001'] = '9999999'; }), /^check-pack: pack\.json: brokerOf\.0000001: broker licence 9999999 is not in settings\.licences/, 2],
  ['a form consent notice without the STOP sentence', ['rows.json'], () => edit('rows.json', (t) => t.replace('reply STOP to opt out.', 'ask us to stop.')), /^check-pack: rows\.json: notice-form-consent text: must hold the sentence/, 1],
  ['a stale site-measure.json (a template changed)', ['site-measure.json'], () => json('site-measure.json', (o) => { o.inputs.markup = 'deadbeef00'; }), /^check-pack: site-measure\.json: inputs\.markup: is stale: it holds deadbeef00, this pack and the kit give d4ddc0ec36/, 1],
];

test('check-pack with no --pack prints the usage and exits 2', () => {
  const r = run('check-pack.mjs', []);
  assert.equal(r.status, 2); assert.match(r.stderr, /usage: node check-pack\.mjs --pack <dir>/);
});

test('check-pack on a folder that is not there says so and exits 1', () => {
  const r = run('check-pack.mjs', ['--pack', path.join(WORK, 'no-such-pack')]);
  assert.equal(r.status, 1); assert.match(r.stdout, /no-such-pack: the pack folder does not exist/);
});

for (const [name, files, brk, want, maxLines] of CASES) {
  test('check-pack names ' + name, () => {
    try {
      brk();
      const r = check();
      assert.equal(r.code, 1, 'exit code; output: ' + r.lines.join(' | ') + r.err);
      assert.ok(r.lines.some((l) => want.test(l)), 'no line matches ' + want + '; got:\n' + r.lines.join('\n'));
      assert.ok(r.lines.length <= maxLines, 'expected at most ' + maxLines + ' line(s), got ' + r.lines.length + ':\n' + r.lines.join('\n'));
      for (const l of r.lines) assert.match(l, /^check-pack: \S/, 'a fault line names a file first: ' + l);
    } finally { restore(...files); }
  });
}

test('the build stops with the same lines, and never reaches a stack trace', () => {
  try {
    json('pack.json', (o) => { delete o.origin; delete o.mega.buy; });
    const r = run('build.mjs', ['--pack', COPY, '--out', path.join(WORK, 'out'), '--meta', path.join(WORK, 'meta')]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /check-pack: pack\.json: origin: is missing/);
    assert.match(r.stderr, /check-pack: pack\.json: mega\.buy: is missing/);
    assert.match(r.stderr, /BUILD STOPPED: the pack does not pass check-pack \(2 faults\)/);
    assert.doesNotMatch(r.stderr, /TypeError|at file:\/\//);
  } finally { restore('pack.json'); }
});

test('a build of a pack that passes the check is not touched by it (no output of the check)', () => {
  const r = run('build.mjs', ['--pack', COPY, '--out', path.join(WORK, 'out'), '--meta', path.join(WORK, 'meta'), '--launch-date', '2026-12-13']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /check-pack:/);
});

test('stamp-measure writes the hashes that the check wants', () => {
  try {
    json('site-measure.json', (o) => { o.inputs = { css: 'x', markup: 'y' }; });
    assert.equal(check().code, 1);
    const r = run('tools/stamp-measure.mjs', ['--pack', COPY]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /inputs \{"css":"x","markup":"y"\} -> \{"css":"bd04f8d163","markup":"d4ddc0ec36"\}/);
    assert.equal(check().code, 0);
  } finally { restore('site-measure.json'); }
});
