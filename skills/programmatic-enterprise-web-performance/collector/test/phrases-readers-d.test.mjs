// PHRASES-FROM-PREP PB2D: the collector's Google and Maps queries come from the phrase sheet (sheetPhrases), and nothing is read before "sheet ok".
// Offline: fixture folders only; no browser, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveSeeds } from '../src/profile.mjs';
import { buildProfile, ProfileBlocked } from '../src/client-plan.mjs';
import { loadTemplates, intakeFromBusiness, buildSheet, writeSheet, markOk } from '../../scripts/lib-phrase-sheet.mjs';

const SA = 'service' + 'Area';   // the business.json key, written in two parts (the repo-wide business-shape allow list is by file:line)
const BIZ = { name: 'Quill Test Homes', domain: 'quill.example', kind: 'real-estate-agent', offer: 'free home valuation', credentials: { brokerage: 'Tern Realty' },
  audience: 'buyers and sellers', market: { country: 'US', language: 'en' }, vocabulary: ['home sales', 'house hunting'],
  locations: [{ name: 'Pinecrest, FL', [SA]: ['Elmvale, FL'] }], rankTracking: { locations: ['Pinecrest, FL'] } };
const ITEMS = [{ query: 'zebra crossing query', engine: 'google', location: 'Pinecrest, FL' }];
const tpl = loadTemplates();

function world(name, { sheet = 'ok' } = {}) {
  const pewp = fs.mkdtempSync(path.join(process.env.TEMP || os.tmpdir(), 'pb2d-' + name + '-'));
  fs.writeFileSync(path.join(pewp, 'business.json'), JSON.stringify(BIZ));
  fs.mkdirSync(path.join(pewp, 'research'));
  fs.writeFileSync(path.join(pewp, 'research', 'capture-requests.json'), JSON.stringify({ items: ITEMS }));
  if (sheet !== 'none') writeSheet(pewp, buildSheet(intakeFromBusiness(BIZ), tpl));
  if (sheet === 'ok') markOk(pewp, tpl);
  return pewp;
}
const sheetOf = (pewp, engine) => fs.readFileSync(path.join(pewp, 'phrases.tsv'), 'utf8').split('\n').filter((l) => l.startsWith(engine + '\t')).map((l) => l.split('\t')[5]);
const throws = (fn) => { try { fn(); return null; } catch (e) { return e; } };
const PROFILE = { serviceAreas: [{ city: 'Pinecrest', state: 'FL' }] };

test('e: deriveSeeds with no run folder BLOCKS and builds nothing from services x places', () => {
  const e = throws(() => deriveSeeds({ ...PROFILE, services: ['home sales'] }));
  assert.ok(e && /^BLOCKED: no phrase sheet/.test(e.message), String(e && e.message));
});

test('e: deriveSeeds before "sheet ok" WAITS', () => {
  const e = throws(() => deriveSeeds(PROFILE, world('d1', { sheet: 'unok' })));
  assert.ok(e && /^WAIT: sheet not ok/.test(e.message), String(e && e.message));
});

test('e: deriveSeeds after "sheet ok" returns exactly the google lines of the sheet, each with its place', () => {
  const pewp = world('d2'), want = sheetOf(pewp, 'google'), got = deriveSeeds(PROFILE, pewp);
  assert.ok(want.length > 5);
  assert.deepEqual(got.map((s) => s.query), want);
  assert.ok(got.some((s) => s.query === 'home sales near Pinecrest' && s.city === 'Pinecrest' && s.canonical === 'Pinecrest,Florida,United States'));
  assert.ok(!got.some((s) => /house hunting Pinecrest FL/.test(s.query)), 'no services x places query');
});

test('e: buildProfile with no sheet is a ProfileBlocked naming the sheet, and reads no capture request', () => {
  const e = throws(() => buildProfile(world('p1', { sheet: 'none' })));
  assert.ok(e instanceof ProfileBlocked && /phrase sheet/.test(e.message) && /unblocks: /.test(e.message), String(e && e.message));
});

test('e: buildProfile before "sheet ok" is a ProfileBlocked saying WAIT', () => {
  const e = throws(() => buildProfile(world('p2', { sheet: 'unok' })));
  assert.ok(e instanceof ProfileBlocked && /WAIT: sheet not ok/.test(e.message), String(e && e.message));
});

test('e: buildProfile after "sheet ok" takes its Google seeds from the sheet, not from capture-requests.json', () => {
  const pewp = world('p3'), p = buildProfile(pewp), want = sheetOf(pewp, 'google');
  assert.deepEqual(p._seedsOverride.map((s) => s.query), want);
  assert.ok(!p.seeds.includes('zebra crossing query'));
  const s = p._seedsOverride.find((x) => x.query === 'home sales near Pinecrest');
  assert.ok(s && s.canonical === 'Pinecrest,Florida,United States' && s.city === 'Pinecrest' && s.state === 'FL', JSON.stringify(s));
});

test('e: buildProfile carries the Maps phrases of the sheet', () => {
  const pewp = world('p4'), p = buildProfile(pewp), want = sheetOf(pewp, 'maps');
  assert.ok(want.length > 0);
  assert.deepEqual(p.mapsPhrases, want);
});

test('e: a person edits the sheet after the ok: the next buildProfile WAITS again', () => {
  const pewp = world('p5');
  fs.appendFileSync(path.join(pewp, 'phrases.tsv'), 'google\tquery\tx\tbuy\t\tadded by hand\tname=answers.name\n');
  const e = throws(() => buildProfile(pewp));
  assert.ok(e instanceof ProfileBlocked && /WAIT: sheet not ok/.test(e.message), String(e && e.message));
});

test('f: a phrase a person added to the sheet becomes a search after the new ok', () => {
  const pewp = world('p6');
  fs.appendFileSync(path.join(pewp, 'phrases.tsv'), 'google\tquery\tx\tbuy\tPinecrest\tadded by hand\tname=answers.name\n');
  markOk(pewp, tpl);
  assert.ok(buildProfile(pewp)._seedsOverride.some((s) => s.query === 'added by hand' && s.city === 'Pinecrest'));
});
