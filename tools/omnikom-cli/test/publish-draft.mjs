// omnikom publish refuses a site whose contract came from a plan signed by rule as a draft (contracts/from-plan.mjs marks it). No database: the sql seam is a fake.
import assert from 'node:assert/strict';
import { publish } from '../commands/publish.mjs';
const U = '11111111-1111-4111-8111-111111111111';
const go = (draft) => {
  const asked = [];
  const ctx = { flags: { as: 'owner-a', site: 'made-up', rows: U }, site: () => ({ id: U }), sql: () => ({ rows: (q) => { asked.push(q); return /start_publish/.test(q) ? { ok: true, rows: [{ job: 'j1' }] } : { ok: true, rows: draft ? [{ draft }] : [] }; } }) };
  return { r: publish(ctx), started: asked.some((q) => /start_publish/.test(q)) };
};
const bad = go('plan'), good = go(null);
assert.equal(bad.started, false, 'a draft plan started a publish job');
assert.equal(bad.r.ok, false);
assert.match(JSON.stringify(bad.r), /signed by rule as a draft; a person signs first/);
assert.equal(good.started, true, 'a plan a person signed is published as before');
console.log('PUBLISH DRAFT PASS: 2 of 2');
