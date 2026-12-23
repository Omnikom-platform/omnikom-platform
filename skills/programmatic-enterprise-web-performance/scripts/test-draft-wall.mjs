// CHAIN-8 point 1: a draft signature (approve.mjs lock[kind].draft, written by sign-by-rule.mjs) opens no live door. The run, a preview and a PDF for us go on.
// Invented business (fixtures/pewp), no network, no browser, no model. Doors: gate.mjs --strict (search-gate, the overhaul gate, the launch ledger) and analysis-copy.mjs --final.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, '..', 'fixtures');
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, 'build-fixtures.mjs')).href);
const run = (script, args) => { const r = spawnSync(process.execPath, [path.join(here, script), ...args], { encoding: 'utf8', timeout: 180000, windowsHide: true }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const A = await import(pathToFileURL(path.join(here, 'approve.mjs')).href);

// a signed copy of the fixture plan folder; draftKinds = the kinds whose lock entry is marked as a draft, as sign-by-rule.mjs writes it
function signed(draftKinds) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'draft wall ')), pewp = path.join(root, 'site-checks', 'acme', '.pewp');
  fs.cpSync(path.join(FIX, 'pewp'), pewp, { recursive: true });
  fs.rmSync(path.join(pewp, 'approved'), { recursive: true, force: true });
  const planned = run('plan-site.mjs', [pewp, ...PLAN_FLAGS]);
  assert.equal(planned.code, 0, planned.out);
  for (const kind of ['targets', 'plan']) { const r = run('approve.mjs', ['--pewp', pewp, kind, '--by', 'Test Person']); assert.equal(r.code, 0, r.out); }
  const lf = path.join(pewp, 'approved', 'lock.json'), lock = J(lf);
  for (const k of draftKinds) lock[k].draft = 'by rule 2026-12-23';
  fs.writeFileSync(lf, JSON.stringify(lock, null, 1) + '\n');
  return { root, pewp };
}
const WALL = /signed by rule as a draft; a person signs first: node scripts\/approve\.mjs --pewp "[^"]+" targets --by "<owner>"/;
const gate = (f, ...more) => run('gate.mjs', [f.pewp, path.join(FIX, 'site-clean'), '--out', path.join(f.root, 'out'), '--only', 'GT-001', ...more]);

test('W5: the moment between approve.mjs signing and sign-by-rule.mjs writing .draft (a crash there): the signer\'s own words already make it a draft', () => {
  assert.equal(A.signedByPerson({ plan: { approvedBy: 'head of operations, draft by rule of 2026-12-23' } }, 'plan'), false);
});

test('W1: signedByPerson is true only for an entry without .draft', () => {
  assert.equal(A.signedByPerson({ targets: { approvedBy: 'A Person' } }, 'targets'), true);
  assert.equal(A.signedByPerson({ targets: { draft: 'by rule 2026-12-23' } }, 'targets'), false);
  assert.equal(A.signedByPerson({ targets: {} }, 'plan'), false);
  assert.equal(A.signedByPerson(null, 'plan'), false);
});

test('W2: the live gate (--strict) refuses a draft plan and names who signs; the same folder signed by a person passes', () => {
  const d = signed(['targets', 'plan']), r = gate(d, '--strict');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, WALL);
  assert.match(r.out, /approve\.mjs --pewp "[^"]+" plan --by/);
  const p = gate(signed([]), '--strict');
  assert.doesNotMatch(p.out, /signed by rule as a draft/);
  assert.equal(p.code, 0, p.out);
});

test('W3: without --strict (a preview, a run) a draft goes on, and says it is one', () => {
  const r = gate(signed(['targets', 'plan']));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /signed by rule as a draft/);
});

test('W4: the final client copy (the one that is sent) refuses a draft signature before anything is written', () => {
  const d = signed(['plan']), out = path.join(d.root, 'report');
  const r = run('analysis-copy.mjs', ['profile:acme', '--pewp', d.pewp, '--out', out, '--final']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /STOP: signed by rule as a draft; a person signs first: node scripts\/approve\.mjs --pewp "[^"]+" plan --by "<owner>"/);
  assert.ok(!fs.existsSync(out), 'nothing written');
});
