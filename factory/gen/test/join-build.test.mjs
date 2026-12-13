// JOIN-FIX: the five slices work together. The REAL core and the REAL templates build the example client end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, copyFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { familiesOf } from '../check/read-built.mjs';
import { expandRoutes } from '../core/lib/routes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const MEDIA = join(HERE, 'fixtures', 'media-marlow');
const FONTS = join(HERE, 'fixtures', 'fonts-marlow');   // a live build needs a font file for every face the tokens name (G-FONT)
const PLAN_VALIDATE = join(GEN, 'plan', 'validate.mjs');
// until the plan validator is merged, the one file of the plan-shape worktree is copied to a temp dir (brief JOIN-FIX step 1)
const OTHER_VALIDATOR = 'E:/Omnikom Platform/departments/factory/builders/plan-shape/factory/gen/plan/validate.mjs';
const have = existsSync(PLAN_VALIDATE);
const which = have ? 'plan/validate.mjs of this tree' : 'copied plan-shape validate.mjs';

const tmp = (n) => mkdtempSync(join(tmpdir(), 'join-' + n + '-'));
const work = tmp('main');
let validator = PLAN_VALIDATE;
if (!have) { validator = join(work, 'validate.mjs'); copyFileSync(OTHER_VALIDATOR, validator); }
const node = (args, cwd) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000, cwd });
const plan = JSON.parse(readFileSync(PLAN, 'utf8'));

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base)); else out.push(p.slice(base.length + 1).split('\\').join('/'));
  }
  return out.sort();
}
const hashTree = (dir) => { const h = createHash('sha256'); for (const f of listFiles(dir)) { h.update(f + '\0'); h.update(readFileSync(join(dir, f))); } return h.digest('hex'); };

const GENDIR = join(work, 'gen');
const made = node([join(GEN, 'make-generator.mjs'), '--plan', PLAN, '--out', GENDIR, '--media', MEDIA, '--fonts', FONTS, '--validator', validator]);
const OUT = join(work, 'out');
let draft;
const htmlPages = (dir) => listFiles(dir).filter((f) => f.endsWith('.html') && !f.startsWith('_')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]);

test('make-generator writes the generator for the example client with its media (' + which + ')', () => {
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.ok(existsSync(join(GENDIR, 'client', 'media', 'hero.jpg')));
});

test('draft build of the example client exits 0 with the real core', () => {
  draft = node([join(GENDIR, 'build.mjs'), '--out', OUT]);
  assert.equal(draft.status, 0, draft.stdout + draft.stderr);
  assert.match(draft.stdout, /^BUILT: \d+ routes \(draft\)/);
});

test('every page of the draft has one h1 and is noindex; headers and robots.txt say so', () => {
  const pages = htmlPages(OUT);
  assert.equal(pages.length, expandRoutes(plan).length, 'one html file per route of the plan');
  for (const [f, html] of pages) {
    assert.equal((html.match(/<h1[\s>]/gi) || []).length, 1, f + ' needs exactly one h1');
    assert.match(html, /<meta[^>]+name="robots"[^>]+noindex/i, f + ' is noindex in a draft');
  }
  assert.match(readFileSync(join(OUT, '_headers'), 'utf8'), /X-Robots-Tag: noindex/);
  assert.match(readFileSync(join(OUT, 'robots.txt'), 'utf8'), /Disallow: \//);
});

test('the powered link is the last element of every footer; every form posts to /api/lead', () => {
  let forms = 0;
  for (const [f, html] of htmlPages(OUT)) {
    const foot = /<footer\b[^>]*>([\s\S]*)<\/footer>/i.exec(html);
    assert.ok(foot, f + ' has a footer');
    let inner = foot[1].trim();
    for (let prev = ''; prev !== inner;) { prev = inner; inner = inner.replace(/<\/(p|div|small|span|li|ul)>\s*$/i, '').trim(); }
    const last = inner.slice(inner.toLowerCase().lastIndexOf('<a '));
    assert.match(last, /^<a\b[^>]*href="https:\/\/omnikom\.io\/"[^>]*target="_blank"[^>]*>[\s\S]*<img\b[^>]*>\s*<\/a>$/i, f + ': the footer ends with the powered link, found: ' + last.slice(0, 160));
    for (const tag of html.match(/<form\b[^>]*>/gi) || []) {
      forms++;
      assert.match(tag, /action="\/api\/lead"/); assert.match(tag, /method="post"/i);
    }
  }
  assert.ok(forms > 0, 'the example client has forms');
});

test('the lead function ships with the generator (core/functions/api/lead.js) or the out folder', () => {
  const places = [join(OUT, 'functions', 'api', 'lead.js'), join(GENDIR, 'core', 'functions', 'api', 'lead.js')];
  assert.ok(places.some((p) => existsSync(p)), 'none of: ' + places.join(', '));
});

test('read-built reads the draft; rebuild-check against a truth made from the plan routes says REBUILD MATCH', () => {
  const truthFile = join(work, 'truth.json');
  const r1 = node([join(GEN, 'check', 'read-built.mjs'), '--site', OUT, '--out', join(work, 'read.json')]);
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  const routes = expandRoutes(plan).map((e) => e.route).sort();
  const c = plan.client.contact, d = c.phone.value.replace(/\D/g, '').slice(-10);
  const contactLinks = [{ label: '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6), href: 'tel:+1' + d }, { label: c.email.value, href: 'mailto:' + c.email.value },
    ...plan.client.social.map((s) => ({ label: s.label, href: s.href.value }))];
  const flat = (items) => items.map((i) => ({ label: i.label, href: i.href, children: flat(i.children || []) }));
  const truth = {
    routes, families: familiesOf(routes),
    menus: { header: flat(plan.menus.header.items), footer: plan.menus.footer.columns.flatMap((c) => c.items).concat(plan.menus.footer.legal, contactLinks).map((i) => ({ label: i.label, href: i.href, children: [] })) },
    tokens: { colors: [], fonts: [] }, pageCount: routes.length,
  };
  writeFileSync(truthFile, JSON.stringify(truth));
  const r2 = node([join(GEN, 'check', 'rebuild-check.mjs'), '--truth', truthFile, '--built', OUT, '--ignore-collections']);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /REBUILD MATCH (\d+) of \1 routes/);
});

test('live build with a site url exits 0, is not noindex and has canonicals', () => {
  const liveGen = join(work, 'gen-live');
  cpSync(GENDIR, liveGen, { recursive: true });
  const sj = JSON.parse(readFileSync(join(liveGen, 'client', 'site.json'), 'utf8'));
  sj.site = { ...(sj.site || {}), url: 'https://marlow-finch.example' };
  // a live build stops on a legal line still MISSING: the client answers it (client/ is the client's to edit)
  for (const l of sj.client.legal.lines) if (l.missing) { delete l.missing; delete l.question; l.text = { value: 'Licensed in the example state.', source: 'fixture test' }; }
  writeFileSync(join(liveGen, 'client', 'site.json'), JSON.stringify(sj, null, 2));
  // the words are the client's job: a family page with no words file is a gap and stops --live, so each gets a words file
  for (const e of expandRoutes(plan)) {
    const name = (e.route === '/' ? 'index' : e.route.replace(/^\/+|\/+$/g, '').split('/').join('__')) + '.md';
    const f = join(liveGen, 'client', 'words', name);
    if (!existsSync(f)) writeFileSync(f, '---\ntitle: ' + (e.page.title || 'Page').split('{area}').join(e.area ? e.area.name : '').split('{region}').join(e.area ? e.area.region : '') + '\ndescription: A page of the example site.\nh1: ' + (e.page.h1 || 'Page').split('{area}').join(e.area ? e.area.name : '') + '\n---\nWords for this page.\n');
  }
  const liveOut = join(work, 'out-live');
  const r = node([join(liveGen, 'build.mjs'), '--out', liveOut, '--live']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [, home] = htmlPages(liveOut).find(([f]) => f === 'index.html');
  assert.doesNotMatch(home, /noindex/i);
  assert.match(home, /<link rel="canonical" href="https:\/\/marlow-finch\.example\/"/);
  assert.doesNotMatch(readFileSync(join(liveOut, '_headers'), 'utf8'), /noindex/);
  assert.match(readFileSync(join(liveOut, 'robots.txt'), 'utf8'), /Allow: \//);
});

test('a stopped build prints line 1 as SEAMS says, then every problem one per line, and leaves nothing', () => {
  const bad = join(work, 'gen-bad');
  cpSync(GENDIR, bad, { recursive: true });
  writeFileSync(join(bad, 'client', 'style.css'), '.a { transition: width 1s ease; }\n.b { transition: height 1s ease; }\n.c { width: 400px; }\n');
  const badOut = join(work, 'out-bad');
  const r = node([join(bad, 'build.mjs'), '--out', badOut]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stderr.split('\n').filter(Boolean);
  assert.match(lines[0], /^BUILD STOPPED: G-[A-Z]+ \S.*$/);
  assert.doesNotMatch(lines[0], /more:/, 'line 1 is the first problem only');
  const rest = lines.slice(1);
  assert.equal(rest.length, 3, 'one line per problem: ' + r.stderr);
  for (const l of rest) assert.match(l, /^ {2}G-[A-Z]+ \S/);
  assert.equal(lines[0], 'BUILD STOPPED: ' + rest[0].trim(), 'line 1 is exactly the first problem');
  assert.deepEqual(rest.map((l) => l.trim().split(' ')[0]).sort(), ['G-MOTION', 'G-MOTION', 'G-PHONE']);
  assert.ok(!existsSync(badOut), 'nothing is left in out');
});

test('update-core leaves client/ byte-equal and the build stays green', () => {
  const before = hashTree(join(GENDIR, 'client'));
  const r = node([join(GEN, 'update-core.mjs'), '--gen', GENDIR]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(hashTree(join(GENDIR, 'client')), before, 'client/ changed');
  const out2 = join(work, 'out2');
  const b = node([join(GENDIR, 'build.mjs'), '--out', out2]);
  assert.equal(b.status, 0, b.stdout + b.stderr);
});
