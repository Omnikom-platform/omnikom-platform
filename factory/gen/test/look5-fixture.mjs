// CORE-LOOK-5 fixture builder (not a test file): the look fixture "Marlow Finch Homes" where the about page's prose ends a long sentence with a
// phone link, and its cta section shows the phone link too. Used by core-look-5.test.mjs and by the capture script. Node built-ins only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, cpSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEN = join(HERE, '..');
export const PROSE_PHONE = '(555) 010-2410';

export function buildLook5(workDir) {
  const work = workDir || mkdtempSync(join(tmpdir(), 'core-look5-'));
  const words = join(work, 'words');
  cpSync(join(HERE, 'fixtures', 'look-marlow', 'words'), words, { recursive: true });
  const about = join(words, 'about.md');
  writeFileSync(about, readFileSync(about, 'utf8') + '\nTo book a viewing of any of the homes on the bay this week or to ask about a price, please ring our friendly main downtown office on [' + PROSE_PHONE + '](tel:+15550102410).\n');
  const media = join(work, 'media');
  cpSync(join(HERE, 'fixtures', 'media-marlow'), media, { recursive: true });
  const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const gen = join(work, 'gen'), out = join(work, 'out');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', join(HERE, 'fixtures', 'look-marlow', 'plan.json'), '--words', words, '--media', media, '--out', gen]);
  if (made.status !== 0) throw new Error('make-generator: ' + made.stdout + made.stderr);
  const built = node([join(gen, 'build.mjs'), '--out', out]);
  if (built.status !== 0) throw new Error('build: ' + built.stdout + built.stderr);
  return { work, gen, out };
}
