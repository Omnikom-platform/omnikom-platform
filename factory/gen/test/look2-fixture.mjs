// CORE-LOOK-2 fixture builder (not a test file): the look fixture "Marlow Finch Homes" with one person who has a picture, a one-item,
// a two-item and a three-item stats section, and a page where the hero is followed straight by the cta. Used by core-look-2.test.mjs
// and by the capture script. Node built-ins only.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEN = join(HERE, '..');
const SRC = 'fixture: invented run data, 2026-12-13';
const stat = (n) => ({ value: String(10 + n), label: 'invented figure ' + (n + 1), source: SRC });

export function buildLook2(workDir) {
  const work = workDir || mkdtempSync(join(tmpdir(), 'core-look2-'));
  const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'look-marlow', 'plan.json'), 'utf8'));
  const page = (route) => plan.pages.find((p) => p.route === route);
  // one person with a wide picture (a landscape file: the box must crop it to a square, from the top)
  const about = page('/about/').sections.find((s) => s.kind === 'team');
  about.items = [{ name: 'Ada Quill', role: 'Buyer agent', licence: 'OR 000000002', image: { src: '/media/team-ada.jpg', alt: 'Ada Quill at her desk' } }];
  // the hero is followed straight by the cta
  page('/guides/short-note/').sections = [page('/guides/short-note/').sections[0], { kind: 'cta', heading: 'Ask a question', text: 'A call costs nothing.', cta: { label: 'Contact', href: '/contact/' } }];
  // two stats items on /sell/, three on /areas/
  page('/sell/').sections.splice(1, 0, { kind: 'stats', heading: 'Two figures', items: [stat(0), stat(1)] });
  page('/areas/').sections.splice(1, 0, { kind: 'stats', heading: 'Three figures', items: [stat(0), stat(1), stat(2)] });
  page('/sell/').sections.splice(2, 0, { kind: 'team', heading: 'The team', items: ['Ada Quill', 'Bram Oake', 'Cleo Penn'].map((n, i) => ({ name: n, role: 'Agent', licence: 'OR 00000010' + i })) });
  const planFile = join(work, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
  const media = join(work, 'media');
  cpSync(join(HERE, 'fixtures', 'media-marlow'), media, { recursive: true });
  copyFileSync(join(HERE, 'fixtures', 'pics-media', 'areas', 'alder-bay.jpg'), join(media, 'team-ada.jpg'));
  const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const gen = join(work, 'gen'), out = join(work, 'out');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', planFile, '--words', join(HERE, 'fixtures', 'look-marlow', 'words'), '--media', media, '--out', gen]);
  if (made.status !== 0) throw new Error('make-generator: ' + made.stdout + made.stderr);
  const built = node([join(gen, 'build.mjs'), '--out', out]);
  if (built.status !== 0) throw new Error('build: ' + built.stdout + built.stderr);
  return { work, gen, out };
}
