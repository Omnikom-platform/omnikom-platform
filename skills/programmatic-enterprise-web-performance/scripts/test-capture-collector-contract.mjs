// B-GOV/B-CLEAN: capture is the antidetect collector, not a person in the owner's browser at 45 s pace.
// Every pipeline step driven by scripts/capture-collect.mjs must run HEADLESS, need no person, and carry NO
// human-pacing string (the collector self-paces with antidetect timing + swap-on-catch from the US exit at the
// client location). Pure read of pipeline.json: no network, no US tunnel. Mutant: put a "45 s apart" pace back
// on a collector step -> the pace===null assertion goes red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pj = JSON.parse(fs.readFileSync(path.join(here, '..', 'pipeline.json'), 'utf8'));
const COLLECTOR = 'scripts/capture-collect.mjs';
const steps = pj.steps.filter((s) => s.script === COLLECTOR);
const HUMAN = /\b45 s\b|owner'?s (edge|browser)|one page at least|stop at the first robot check|45 s apart/i;

test('B-GOV: collector steps exist (not a vacuous pass)', () => {
  assert.ok(steps.length >= 3, 'expected >=3 capture-collect steps, got ' + steps.length + ': ' + steps.map((s) => s.id).join(','));
});

for (const s of steps) {
  test('B-GOV: collector step ' + s.id + ' is headless, person-free, no human-pacing', () => {
    assert.equal(s.needsBrowser, 'headless', s.id + '.needsBrowser must be headless (the collector, not the owner browser)');
    assert.equal(s.needsPerson, false, s.id + '.needsPerson must be false');
    assert.equal(s.needsAi, false, s.id + '.needsAi must be false');
    assert.equal(s.pace, null, s.id + '.pace must be null (the collector self-paces), got ' + JSON.stringify(s.pace));
    assert.ok(!HUMAN.test(JSON.stringify(s.pace)), s.id + '.pace carries a human-pacing remnant');
  });
}
