// Job OWN-LOOK R4: the kit wears an own look. pack.json "look": {"own": {...}} or --look <file.json> (the file wins over the pack).
// Builds the plain pack (client-free) into SIGNAL_WORK (default: a folder in the system temp folder). Needs ffmpeg on PATH or SIGNAL_FFMPEG, like plain-pack.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { lookSpec } from '../../kits/signal/lib/look.mjs';
import * as L from '../lib/look.mjs';

const KIT = path.join(L.LOOKS, '..', 'kits', 'signal');
const PLAIN = path.join(KIT, 'packs', 'plain');
const WORK = path.join(process.env.SIGNAL_WORK || os.tmpdir(), 'own-look-kit-test');
const ENV = { ...process.env }; delete ENV.SIGNAL_CONTRACTS_DIR;
const OWN = { name: 'plain-red', palette: { brand: '#9c1c2b', second: '#c8643c', ground: 'paper' }, type: 'belleza-lato', shape: 'straight-edge', depth: 'long-shade', density: 'comfortable' };
const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', env: ENV, maxBuffer: 1 << 26, timeout: 600000 });
fs.mkdirSync(WORK, { recursive: true });
const fresh = () => fs.mkdtempSync(path.join(WORK, 'run-'));   // a new folder per build: nothing is deleted
const lookFile = (name, obj) => { const f = path.join(WORK, name + '.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
const build = (name, extra) => { const out = path.join(fresh(), name); const r = run([path.join(KIT, 'build.mjs'), '--pack', PLAIN, '--out', out, '--meta', path.join(path.dirname(out), 'meta'), '--launch-date', '2026-12-13', ...extra]); return { out, r, text: r.stdout + r.stderr }; };

test('lookSpec: look.own from the pack; the --look file wins over the pack; --look and --recipe together are refused', () => {
  assert.deepEqual(lookSpec({ own: OWN }, null), { own: OWN });
  const other = { ...OWN, name: 'other' };
  assert.deepEqual(lookSpec({ own: OWN }, null, { own: other }), { own: other });
  assert.deepEqual(lookSpec({ recipe: 'forest-lime' }, null, other), { own: other }, 'a file holding the own object itself');
  assert.deepEqual(lookSpec(undefined, null, { own: OWN }), { own: OWN });
  assert.throws(() => lookSpec({ own: OWN }, 'forest-lime', { own: OWN }), /--recipe or --look/);
  assert.throws(() => lookSpec({ own: OWN, recipe: 'a' }, null), /own or recipe/);
  assert.throws(() => lookSpec({ own: { ...OWN, name: undefined } }, null), /look.own: name/);
  assert.throws(() => lookSpec({ own: { ...OWN, palette: null } }, null), /look.own: palette/);
  assert.throws(() => lookSpec({ own: { ...OWN, type: '' } }, null), /look.own: type/);
});

let first;
test('a build with an own look names it beside data-v and wears the brand colour', () => {
  const b = first = build('own-pack', ['--look', lookFile('own-red', { own: OWN })]);
  assert.equal(b.r.status, 0, b.text.slice(-1500));
  const home = fs.readFileSync(path.join(b.out, 'index.html'), 'utf8');
  assert.match(home, /<html[^>]* data-v="4" data-look="plain-red"/);
  assert.match(home, /--ds-bg-accent:#9c1c2b/i, 'the brand colour is the accent fill');
  assert.match(home, /--acc:var\(--ds-bg-accent\)/);
  assert.ok(fs.existsSync(path.join(b.out, 'assets/fonts/LICENSES.md')) && /Belleza/.test(fs.readFileSync(path.join(b.out, 'assets/fonts/LICENSES.md'), 'utf8')), 'the look\'s fonts ship with their licence');
  assert.match(b.text, /own look plain-red: .*moved/);
});

test('the same look from pack.json look.own and from --look builds the same bytes', () => {
  const packCopy = path.join(fresh(), 'pack-with-own'); fs.cpSync(PLAIN, packCopy, { recursive: true });
  const pj = JSON.parse(fs.readFileSync(path.join(packCopy, 'pack.json'), 'utf8')); pj.look = { own: OWN }; fs.writeFileSync(path.join(packCopy, 'pack.json'), JSON.stringify(pj, null, 2));
  const out = path.join(fresh(), 'own-in-pack');
  const r = run([path.join(KIT, 'build.mjs'), '--pack', packCopy, '--out', out, '--meta', path.join(path.dirname(out), 'meta'), '--launch-date', '2026-12-13']);
  assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-1500));
  const a = fs.readFileSync(path.join(out, 'index.html'), 'utf8'), b = fs.readFileSync(path.join(first.out, 'index.html'), 'utf8');
  assert.equal(a, b);
});

test('a look that fails stops the build with one LOOK line and writes no site', () => {
  const b = build('own-bad', ['--look', lookFile('own-bad', { own: { ...OWN, name: 'bad-look', type: 'no-such-type' } })]);
  assert.equal(b.r.status, 1);
  assert.match(b.text, /BUILD STOPPED: LOOK .*no facet type\/no-such-type/);
  const c = build('own-badcolour', ['--look', lookFile('own-badcolour', { own: { ...OWN, palette: { brand: 'red', ground: 'paper' } } })]);
  assert.equal(c.r.status, 1); assert.match(c.text, /BUILD STOPPED: LOOK .*brand must be #rrggbb/);
  const d = build('own-unreadable', ['--look', path.join(WORK, 'no-such-file.json')]);
  assert.equal(d.r.status, 1); assert.match(d.text, /BUILD STOPPED: LOOK /);
});
