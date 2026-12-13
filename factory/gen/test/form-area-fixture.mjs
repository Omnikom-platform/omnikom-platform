// CORE-FORM-AREA fixture builder (not a test file): the look fixture "Marlow Finch Homes" with a select field "city" (its options
// are the client's places) and a decoy select "timing" on the contact form, built into a generator and a site. Node built-ins only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEN = join(HERE, '..');

export function buildFormArea(workDir) {
  const work = workDir || mkdtempSync(join(tmpdir(), 'core-form-area-'));
  const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'look-marlow', 'plan.json'), 'utf8'));
  const contact = plan.forms.find((f) => f.id === 'contact');
  const at = contact.fields.findIndex((f) => f.name === 'message');
  contact.fields.splice(at, 0,
    { name: 'city', type: 'select', label: 'Which city?', required: false, options: plan.areas.map((a) => a.name) },
    { name: 'timing', type: 'select', label: 'When do you plan to buy?', required: false, options: ['In 3 months', 'In 6 months', 'Not sure yet'] });
  const planFile = join(work, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
  const media = join(work, 'media');
  cpSync(join(HERE, 'fixtures', 'media-marlow'), media, { recursive: true });
  const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const gen = join(work, 'gen'), out = join(work, 'out');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', planFile, '--words', join(HERE, 'fixtures', 'look-marlow', 'words'), '--media', media, '--out', gen]);
  if (made.status !== 0) throw new Error('make-generator: ' + made.stdout + made.stderr);
  const built = node([join(gen, 'build.mjs'), '--out', out]);
  if (built.status !== 0) throw new Error('build: ' + built.stdout + built.stderr);
  return { work, gen, out };
}
