// CORE-LOOK-3 fixture builder (not a test file): the invented "Marlow Finch Homes" with four linked cards on the home page, four areas
// with pictures, a badge equal to a legal line (and one that is not), and one picture of the client's own ("own": true in credits.json).
// Used by core-look-3.test.mjs and by the capture script. Node built-ins only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEN = join(HERE, '..');
const SRC = 'fixture: invented run data, 2026-12-13';
const CC0 = { author: 'Omnikom test fixture', licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' };

// opts: allOwn (every credits row is "own"), noOwnRow (the own picture has no row), ownMissingFile (an own row names a file that is not there),
// ownNoAlt (the own picture has no alt in the plan or its row)
export function buildLook3(opts = {}, workDir) {
  const work = workDir || mkdtempSync(join(tmpdir(), 'core-look3-'));
  const plan = JSON.parse(readFileSync(join(HERE, 'fixtures', 'look-marlow', 'plan.json'), 'utf8'));
  const page = (route) => plan.pages.find((p) => p.route === route);
  // rule 1: a badge equal to a legal line (other case, a trailing space) and a badge that is not
  plan.client.legal.lines.push({ id: 'fair-housing', text: { value: 'Equal housing opportunity ', source: SRC } });
  plan.client.legal.badges = ['equal-housing', 'mls-member'];
  // rule 3: four linked cards on the home page, titles of different length
  const home = page('/');
  home.sections.splice(2, 0, { kind: 'cards', heading: 'Guides for buyers and sellers', items: [
    { title: 'Moving costs', text: 'What a move costs, line by line.', href: '/guides/moving-costs/' },
    { title: 'Before you list your house, a short list of the jobs worth doing', text: 'Paint, light, clutter.', href: '/sell/' },
    { title: 'Buying on the bay', text: 'A call, a list, tours, an offer.', href: '/buy/' },
    { title: 'About the agent', text: 'Twelve years on the bay.', href: '/about/' },
  ] });
  // rule 4: four areas, each with a picture
  plan.areas.push({ slug: 'fern-ridge', name: 'Fern Ridge', region: 'OR', source: SRC });
  // rule 2: the client's own portrait is the hero picture of the about page
  page('/about/').sections[0].image = { src: '/media/own-portrait.jpg', alt: opts.ownNoAlt ? '' : 'Marlow Finch at the office door' };
  const planFile = join(work, 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan, null, 2));

  const media = join(work, 'media');
  cpSync(join(HERE, 'fixtures', 'media-marlow'), media, { recursive: true });
  mkdirSync(join(media, 'areas'), { recursive: true });
  const pics = join(HERE, 'fixtures', 'pics-media', 'areas');
  copyFileSync(join(pics, 'alder-bay.jpg'), join(media, 'areas', 'alder-bay.jpg'));
  copyFileSync(join(pics, 'port-wren.png'), join(media, 'areas', 'port-wren.png'));
  copyFileSync(join(pics, 'alder-bay.jpg'), join(media, 'areas', 'quince-hollow.jpg'));
  copyFileSync(join(pics, 'alder-bay.jpg'), join(media, 'areas', 'fern-ridge.jpg'));
  copyFileSync(join(pics, 'alder-bay.jpg'), join(media, 'own-portrait.jpg'));
  const row = (file, title, alt, own) => ({ file, title, alt, ...CC0, sourcePage: 'https://example.com/test-pictures/' + file.replace(/\W+/g, '-'), ...(own ? { own: true } : {}) });
  const all = !!opts.allOwn;
  const rows = [
    row('hero.jpg', 'Houses above the bay (test picture)', 'Houses above the bay at Alder Bay', all),
    row('areas/alder-bay.jpg', 'Alder Bay (test picture)', 'Alder Bay harbour at first light', all),
    row('areas/port-wren.png', 'Port Wren (test picture)', 'Port Wren sea wall in the rain', all),
    row('areas/quince-hollow.jpg', 'Quince Hollow (test picture)', 'Quince Hollow lane in autumn', all),
    row('areas/fern-ridge.jpg', 'Fern Ridge (test picture)', 'Fern Ridge from the ridge road', all),
  ];
  if (!opts.noOwnRow) rows.push(row('own-portrait.jpg', 'Own portrait (test picture)', opts.ownNoAlt ? '' : 'Marlow Finch at the office door', true));
  if (opts.ownMissingFile) rows.push({ file: 'not-there.jpg', alt: 'x', own: true });
  writeFileSync(join(media, 'credits.json'), JSON.stringify(rows, null, 2));

  const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const gen = join(work, 'gen'), out = join(work, 'out');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', planFile, '--words', join(HERE, 'fixtures', 'look-marlow', 'words'), '--media', media, '--out', gen]);
  if (made.status !== 0) throw new Error('make-generator: ' + made.stdout + made.stderr);
  const built = node([join(gen, 'build.mjs'), '--out', out]);
  if (built.status !== 0) { const e = new Error('build: ' + built.stdout + built.stderr); e.stopped = built.stdout + built.stderr; throw e; }
  return { work, gen, out };
}
