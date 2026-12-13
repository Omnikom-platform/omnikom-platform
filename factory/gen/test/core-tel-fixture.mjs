// CORE-TEL fixture builder (not a test file): the look fixture "Marlow Finch Homes" with its client phone (555) 010-0142 written as plain
// text in the about page's lede, a paragraph, a list item, a quote, a heading and the closing cta, plus a number that is not hers and one
// already linked. Built into a generator and a site. Node built-ins only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEN = join(HERE, '..');
export const PHONE = '(555) 010-0142';
export const OTHER = '(555) 010-9999';

export const ABOUT_WORDS = [
  '---',
  'title: About Marlow, call (555) 010-0142',
  'description: Call (555) 010-0142 to talk to Marlow.',
  'h1: About Marlow',
  '---',
  '',
  'Hero lede: Call (555) 010-0142 and ask.',
  '',
  '## Reach Marlow at (555) 010-0142',
  '',
  'Call (555) 010-0142 any day, or the office at (555) 010-9999. You can also [ring here](tel:+15550100142) or tap [(555) 010-0142](tel:+15550100142).',
  '',
  '- Lists: (555) 010-0142 is the line',
  '- Other: (555) 010-9999 is not hers',
  '',
  '> Say "(555) 010-0142" when you call.',
  '',
].join('\n');

export function buildTel(workDir) {
  const work = workDir || mkdtempSync(join(tmpdir(), 'core-tel-'));
  const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'look-marlow', 'plan.json'), 'utf8'));
  const about = plan.pages.find((p) => p.route === '/about/');
  const cta = about.sections.find((s) => s.kind === 'cta');
  cta.text = 'Call ' + PHONE + ' or write.';
  const planFile = join(work, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
  const words = join(work, 'words');
  cpSync(join(HERE, 'fixtures', 'look-marlow', 'words'), words, { recursive: true });
  writeFileSync(join(words, 'about.md'), ABOUT_WORDS);
  const media = join(work, 'media');
  mkdirSync(media, { recursive: true });
  cpSync(join(HERE, 'fixtures', 'media-marlow'), media, { recursive: true });
  const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const gen = join(work, 'gen'), out = join(work, 'out');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', planFile, '--words', words, '--media', media, '--out', gen]);
  if (made.status !== 0) throw new Error('make-generator: ' + made.stdout + made.stderr);
  const built = node([join(gen, 'build.mjs'), '--out', out]);
  if (built.status !== 0) throw new Error('build: ' + built.stdout + built.stderr);
  return { work, gen, out };
}
