// WRITER: write.mjs with a stand-in for the model (no real model call). Invented clients only: Marlow Finch Homes, Tessera Dental.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, keysRead } from '../writer/write.mjs';
import { checkPage } from '../writer/checks.mjs';
import { parseWords, wordsName } from '../core/lib/words.mjs';
import { expandRoutes, fillArea } from '../core/lib/routes.mjs';
import { fakeModel, pageFor, filler } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const WRITE = join(GEN, 'writer', 'write.mjs');
const PLAN = { marlow: join(GEN, 'plan', 'fixtures', 'marlow-finch.json'), tessera: join(GEN, 'plan', 'fixtures', 'tessera-dental.json') };
const DIGEST = { marlow: join(FIX, 'writer-marlow', 'digest.json'), tessera: join(FIX, 'writer-tessera', 'digest.json') };
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'writer-' + n + '-'));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const planOf = (k) => readJson(PLAN[k]);

async function run(client, { fake = fakeModel(), extra = [], places = true, planFile = PLAN[client], dir = tmp(client) } = {}) {
  const log = [], errs = [];
  const args = ['--plan', planFile, '--digest', DIGEST[client], '--out', dir, ...(places && client === 'marlow' ? ['--places', PLACES] : []), ...extra];
  const code = await main(args, { seam: fake.seam, out: (m) => log.push(m), err: (m) => errs.push(m) });
  const rep = existsSync(join(dir, '_writer.json')) ? readJson(join(dir, '_writer.json')) : null;
  return { code, dir, fake, log, errs, rep };
}
const names = (dir) => readdirSync(dir).filter((f) => f.endsWith('.md')).sort();

const RULES = ["Write short active sentences in plain words. One fact in each sentence.","Write to the page's audience and open with what the visitor came for.","Say what the client does and the steps of the work.","Every claim comes from the facts list. Say nothing about results, prices or the market without a fact.","Make no promise.","Say the page's topic in your own words. The exact phrase stands once at most (not at all when the h1 or title already has it), in a plain statement in the first 100 words, never in a heading, a question or the call to act.","Member pages of one family differ in substance: each uses its own place facts and its own phrases.","With no place facts a page stays short and says only what the client does there.","Question and answer pairs come from the question-kind phrases.","ORDERS in the prompt bind above every other rule.","Describe a place by things only: housing types, streets, parks, transit, distances. Never write who lives in a place or who it is for.","Never use these words: nestled, vibrant, boasts, bustling, dream home, unparalleled, world-class, look no further, in today's market, top dollar, guarantee, hassle-free, lorem, TBC, TODO, as an AI.","Use only h2 to h4, paragraphs, lists, bold, italic and links. No h1, no HTML, no image, no table. Link only to a route in the pages list of THE FACTS.","Copy title, description and h1 exactly as given. The one other front matter key is hero_lede, one short line.","Body length: service, service-area, area, about and guide pages 280 to 700 words; home 120 to 400; contact and tool 60 to 250; an area page with no place facts 180 to 400.","Write a phone number, an email or an address only as the facts hold it.","Answer with only the JSON object that the prompt asks for."];
test('the playbook holds every rule line', () => {
  const pb = readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8');
  for (const line of RULES) assert.ok(pb.includes(line), 'missing from playbook.md: ' + line);
});

test('usage: exit 2 for a missing argument, a missing file, a plan with no pages and a route the plan does not have', async () => {
  const q = [];
  const o = { seam: async () => { throw new Error('no model call'); }, out: () => {}, err: (m) => q.push(m) };
  assert.equal(await main([], o), 2);
  assert.equal(await main(['--plan', PLAN.marlow, '--digest', DIGEST.marlow], o), 2);
  assert.equal(await main(['--plan', PLAN.marlow, '--digest', join(tmpdir(), 'nope.json'), '--out', tmp('u')], o), 2);
  assert.equal(await main(['--plan', PLAN.marlow, '--digest', DIGEST.marlow, '--out', tmp('u'), '--only', '/nowhere/'], o), 2);
  assert.equal(await main(['--plan', PLAN.marlow, '--digest', DIGEST.marlow, '--out', tmp('u'), '--wrong'], o), 2);
  const bad = join(tmp('u'), 'p.json'); writeFileSync(bad, '{"schema":"x"}');
  assert.equal(await main(['--plan', bad, '--digest', DIGEST.marlow, '--out', tmp('u')], o), 2);
  assert.ok(q.length >= 6);
  const r = spawnSync(process.execPath, [WRITE], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /usage: node write\.mjs/);
});

let base;
const marlow = async () => (base ||= await run('marlow'));

test('Marlow: every page and every family member is written, the skipped types are named, one call per family and per 4 singles', async () => {
  const r = await marlow();
  assert.equal(r.code, 0, r.log.join('\n') + r.errs.join('\n'));
  const want = ['about', 'areas', 'areas__alder-bay', 'areas__port-wren', 'blog', 'buy', 'buy__alder-bay', 'buy__port-wren', 'buy__quince-hollow', 'contact', 'home-value', 'index', 'sell'].map((n) => n + '.md');
  assert.deepEqual(names(r.dir), want);
  assert.deepEqual(r.rep.skipped.map((s) => s.route).sort(), ['/404.html', '/privacy/', '/terms/']);
  for (const s of r.rep.skipped) assert.ok(s.reason.length > 10);
  assert.ok(r.log.some((l) => l.startsWith('skipped /privacy/ (legal)')), 'the skip is named in the log');
  assert.equal(r.rep.calls, 4, 'buy-area 1, area 1, singles 8 pages in 2 calls');
  assert.equal(r.fake.calls.length, 4);
  assert.equal(r.rep.model, 'opus');
  assert.deepEqual(r.fake.calls.map((c) => c.model), ['opus', 'opus', 'opus', 'opus']);
  const fam = r.fake.calls.filter((c) => c.routes.length > 1 && c.routes[0].startsWith('/buy/'))[0];
  assert.deepEqual(fam.routes, ['/buy/alder-bay/', '/buy/port-wren/', '/buy/quince-hollow/'], 'a family goes in one call');
  assert.equal(r.rep.pages.length, 13);
  for (const p of r.rep.pages) { assert.deepEqual(p.problems, []); assert.equal(p.file, wordsName(p.route) + '.md'); assert.ok(p.words > 0); }
});

test('Marlow: each file reads back through the core words parser and passes every check', async () => {
  const r = await marlow();
  const plan = planOf('marlow');
  const routes = expandRoutes(plan).map((e) => e.route);
  for (const e of expandRoutes(plan)) {
    const f = join(r.dir, wordsName(e.route) + '.md');
    if (!existsSync(f)) continue;
    const w = parseWords(readFileSync(f, 'utf8'), { route: e.route, name: f, area: e.area });
    const pg = fillArea(e.page, e.area);
    assert.equal(w.fm.title, pg.title); assert.equal(w.fm.description, pg.description); assert.equal(w.fm.h1, pg.h1);
    assert.deepEqual(Object.keys(w.fm).filter((k) => !['title', 'description', 'h1', 'hero_lede'].includes(k)), []);
    assert.ok(w.lede, 'hero_lede is read as the lede of ' + e.route);
    assert.ok(/<h2/.test(w.html));
  }
  assert.equal(readFileSync(join(r.dir, 'index.md'), 'utf8').includes('\r'), false, 'LF only');
});

test('Marlow: the prompt holds the playbook, the facts, the orders, the right phrases and the place facts', async () => {
  const r = await marlow();
  const buy = r.fake.calls.find((c) => c.routes[0] === '/buy/alder-bay/');
  assert.ok(buy.system.includes('Make no promise.'), 'the playbook is the system text');
  assert.ok(buy.prompt.includes('Never use the word "cheap" on any page.'), 'digest.orders');
  assert.ok(buy.prompt.includes('ORDERS (these bind above every other rule)'));
  assert.ok(buy.prompt.includes('+1-555-010-0142'), 'client contact');
  assert.ok(buy.prompt.includes('12 years selling homes on the bay'), 'a claim');
  assert.ok(buy.prompt.includes('The ferry dock is a ten minute walk from Tern Street.'), 'a place fact of Alder Bay');
  assert.ok(buy.prompt.includes('Port Wren has a long boardwalk'), 'every member of the family is in the call');
  assert.ok(!buy.prompt.includes('Source') && !buy.prompt.includes('fixture: invented run data'), 'no source text goes in as a fact');
  assert.ok(buy.prompt.includes('how long does it take to buy a house'), 'a question-kind phrase of the buyers');
  assert.ok(!buy.prompt.includes('what does a listing agent do'), 'the owners\' question is not in the buyers\' call');
  assert.ok(!buy.prompt.includes('sell my house alder bay'), 'a phrase of another audience stays out');
  const areaCall = r.fake.calls.find((c) => c.routes[0] === '/areas/alder-bay/');
  assert.ok(areaCall.prompt.includes('living in port wren'), 'an area phrase');
  assert.ok(!areaCall.prompt.includes('Quince Hollow has'), 'only the members in the call');
});

test('Marlow: thin pages are the area pages with no place facts, and they are short', async () => {
  const r = await marlow();
  const row = (route) => r.rep.pages.find((p) => p.route === route);
  assert.equal(row('/buy/quince-hollow/').thin, true);
  assert.equal(row('/buy/alder-bay/').thin, false);
  assert.equal(row('/areas/port-wren/').thin, false);
  assert.equal(row('/about/').thin, false);
  assert.ok(row('/buy/quince-hollow/').words <= 400 && row('/buy/quince-hollow/').words >= 180);
  assert.ok(row('/buy/alder-bay/').words >= 280);
  assert.equal(row('/').rendered, false, 'home has no prose section: its body is not shown');
  assert.equal(row('/about/').rendered, true);
});

test('a file that exists with a body is kept; --force writes it again; an empty file is written', async () => {
  const dir = tmp('keep');
  writeFileSync(join(dir, 'about.md'), '---\ntitle: kept\ndescription: kept\nh1: kept\n---\n\nThe owner wrote this. Keep it.\n');
  writeFileSync(join(dir, 'sell.md'), '---\ntitle: x\ndescription: x\nh1: x\n---\n\n');
  const a = await run('marlow', { dir });
  assert.equal(a.code, 0);
  assert.match(readFileSync(join(dir, 'about.md'), 'utf8'), /The owner wrote this/);
  assert.match(readFileSync(join(dir, 'sell.md'), 'utf8'), /^---\ntitle: Selling a home/, 'a file with no body is not kept');
  assert.ok(a.fake.calls.every((c) => !c.routes.includes('/about/')), 'a kept page is not asked for');
  assert.equal(a.rep.pages.find((p) => p.route === '/about/').kept, true);
  assert.equal(a.rep.calls, 4);
  const b = await run('marlow', { dir, extra: ['--force'] });
  assert.doesNotMatch(readFileSync(join(dir, 'about.md'), 'utf8'), /The owner wrote this/);
  assert.ok(b.fake.calls.some((c) => c.routes.includes('/about/')));
});

test('--only writes the named routes; --model reaches the model', async () => {
  const r = await run('marlow', { extra: ['--only', '/buy/port-wren/,/sell/', '--model', 'sonnet'] });
  assert.equal(r.code, 0);
  assert.deepEqual(names(r.dir), ['buy__port-wren.md', 'sell.md']);
  assert.deepEqual(r.fake.calls.map((c) => c.model), ['sonnet', 'sonnet']);
  assert.equal(r.rep.model, 'sonnet');
});

test('a failing page gets one retry with its problem lines; the retry is one more call', async () => {
  const fake = fakeModel({ tweak: (route, n, page) => { if (route === '/buy/port-wren/' && n === 1) page.body = 'Too short.'; return page; } });
  const r = await run('marlow', { fake });
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.rep.calls, 5);
  const retry = r.fake.calls.find((c) => c.prompt.includes('THESE PAGES HAVE PROBLEMS'));
  assert.ok(retry, 'a retry prompt');
  assert.deepEqual(retry.routes, ['/buy/port-wren/'], 'only the failing page is asked again');
  assert.match(retry.prompt, /- \/buy\/port-wren\/ W-LENGTH:/);
  assert.match(retry.prompt, /YOUR PREVIOUS ANSWER/);
  assert.ok(existsSync(join(r.dir, 'buy__port-wren.md')));
  assert.equal(r.rep.pages.find((p) => p.route === '/buy/port-wren/').words >= 280, true);
});

test('a page that still fails after its retry is not written, the others are, and the exit is 1', async () => {
  const fake = fakeModel({ tweak: (route, n, page) => { if (route === '/sell/') page.body = 'Nestled in a vibrant place. ' + page.body; return page; } });
  const r = await run('marlow', { fake });
  assert.equal(r.code, 1);
  assert.ok(!existsSync(join(r.dir, 'sell.md')));
  assert.ok(existsSync(join(r.dir, 'about.md')) && existsSync(join(r.dir, 'buy__alder-bay.md')));
  const row = r.rep.pages.find((p) => p.route === '/sell/');
  assert.equal(row.written, false);
  assert.ok(row.problems.some((p) => p.startsWith('W-BANNED')), row.problems.join('|'));
  assert.equal(r.rep.calls, 5, 'two calls for the group of /sell/, never a third');
  assert.ok(r.errs.some((m) => m.includes('/sell/')));
});

test('an answer that is not JSON counts as a failure of every page in the call and is retried once', async () => {
  const r = await run('marlow', { fake: fakeModel({ rawFirst: 'Sorry, I cannot do that.' }) });
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.rep.calls, 5);
  assert.match(r.fake.calls[1].prompt, /W-ANSWER/);
  const bad = await run('marlow', { fake: { seam: async () => 'no json at all', calls: [] } });
  assert.equal(bad.code, 1);
  assert.equal(bad.rep.calls, 8, 'four groups, two calls each, never a third');
  assert.deepEqual(names(bad.dir), []);
});

test('a model call that throws is a failed page, not a crash', async () => {
  const bad = await run('marlow', { fake: { seam: async () => { throw new Error('askModel: timed out'); }, calls: [] } });
  assert.equal(bad.code, 1);
  assert.ok(bad.rep.pages.every((p) => p.written === false && /timed out/.test(p.problems[0])));
});

test('W-SAME across a family: a member that copies another is sent back, with the other page shown to the model', async () => {
  const fake = fakeModel({ tweak: (route, n, page, ctx) => {
    if (route === '/buy/port-wren/' && n === 1) {
      const first = pageFor(ctx.specs.find((s) => s.route === '/buy/alder-bay/'));
      const own = page.body.includes('\n## Questions') ? page.body.slice(page.body.indexOf('\n## Questions')) : ''; // the page's own block: the copy is the prose
      page.body = 'Homes for sale in Port Wren. Port Wren is on the bay.\n\n' + first.body.split('\n## Questions')[0] + '\n' + own; // WRITER-5: the phrase is not in the last paragraph
    }
    return page;
  } });
  const r = await run('marlow', { fake });
  assert.equal(r.code, 0, r.errs.join('\n'));
  const retry = r.fake.calls.find((c) => c.prompt.includes('THESE PAGES HAVE PROBLEMS'));
  assert.ok(retry && /- \/buy\/port-wren\/ W-SAME/.test(retry.prompt), retry && retry.prompt.slice(-600));
  assert.ok(retry.prompt.includes('OTHER PAGES OF THIS FAMILY, ALREADY WRITTEN'));
});

test('Tessera (no place facts, other page types): thin family pages, 5 calls, home and utility pages', async () => {
  const r = await run('tessera');
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.rep.calls, 5, 'two families and 11 singles in calls of 4');
  assert.deepEqual(r.rep.skipped.map((s) => s.route).sort(), ['/404.html', '/privacy/', '/terms/']);
  const fam = r.rep.pages.filter((p) => /^\/(dentist-in|dental-implants)-/.test(p.route));
  assert.equal(fam.length, 5);
  assert.ok(fam.every((p) => p.thin && p.words >= 180 && p.words <= 400));
  assert.ok(existsSync(join(r.dir, 'dentist-in-lower-eddy.md')));
  assert.ok(existsSync(join(r.dir, 'book.md')));
});

test('a family of 11 members goes in 2 calls: chunks of 8', async () => {
  const plan = planOf('marlow');
  const extra = ['north-hook', 'south-hook', 'east-hook', 'west-hook', 'mid-hook', 'far-hook', 'near-hook', 'long-hook'];
  for (const s of extra) plan.areas.push({ slug: s, name: s.split('-').map((x) => x[0].toUpperCase() + x.slice(1)).join(' '), region: 'OR', source: 'fixture: invented' });
  const d = tmp('plan'); const pf = join(d, 'plan.json'); writeFileSync(pf, JSON.stringify(plan));
  const r = await run('marlow', { planFile: pf, extra: ['--only', plan.areas.map((a) => '/buy/' + a.slug + '/').join(',')] });
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.deepEqual(r.fake.calls.map((c) => c.routes.length), [8, 3]);
});

// the legal pages are not the writer's: two invented legal words files stand in for what the site-legal step writes
function buildWith(wordsDir, tag) {
  const dir = tmp(tag), gen = join(dir, 'gen');
  const mk = spawnSync(process.execPath, [join(GEN, 'make-generator.mjs'), '--plan', PLAN.marlow, '--words', wordsDir, '--media', join(FIX, 'media-marlow'), '--out', gen], { encoding: 'utf8', timeout: 60000 });
  assert.equal(mk.status, 0, mk.stdout + mk.stderr);
  const b = spawnSync(process.execPath, [join(gen, 'build.mjs'), '--out', join(dir, 'out')], { encoding: 'utf8', timeout: 60000 });
  b.outDir = join(dir, 'out'); b.genWords = join(gen, 'client', 'words');
  return b;
}
test('make-generator takes the words folder: the draft build of the example client has 0 gaps', async () => {
  const r = await marlow();
  const words = tmp('words');
  cpSync(r.dir, words, { recursive: true });
  cpSync(join(FIX, 'writer-marlow', 'legal'), words, { recursive: true });
  const b = buildWith(words, 'gen');
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.stdout, /BUILT: 16 routes \(draft\), 0 gaps/);
  assert.ok(existsSync(join(b.genWords, '_writer.json')), 'the writer report rides along in client/words');
  const outFiles = readdirSync(b.outDir, { recursive: true }).map(String);
  assert.ok(outFiles.length > 10 && !outFiles.some((f) => f.includes('_writer')), 'the build reads only .md words files: _writer.json never reaches the site');
});

test('the same build with one family page missing shows 1 gap (the words are what closes the gaps)', async () => {
  const r = await marlow();
  const words = tmp('words');
  cpSync(r.dir, words, { recursive: true, filter: (src) => !src.endsWith('buy__port-wren.md') });
  cpSync(join(FIX, 'writer-marlow', 'legal'), words, { recursive: true });
  const b = buildWith(words, 'gen2');
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.stdout, /, 1 gaps/);
});

// reviewer 2026-12-13: a page whose body is not shown is named; the core's default sections decide when the plan gives none
test('a page with no sections takes the core default list: home has no prose (body not shown), about has', async () => {
  const plan = planOf('marlow');
  for (const p of plan.pages) if (p.route === '/' || p.route === '/about/') delete p.sections;
  const d = tmp('nosec'); const pf = join(d, 'plan.json'); writeFileSync(pf, JSON.stringify(plan));
  const r = await run('marlow', { planFile: pf, extra: ['--only', '/,/about/'] });
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.rep.pages.find((p) => p.route === '/').rendered, false);
  assert.equal(r.rep.pages.find((p) => p.route === '/about/').rendered, true);
});
test('every page whose body is not shown is named in the log and in _writer.json; none is skipped while its hero reads hero_lede', async () => {
  const r = await marlow();
  const hidden = r.rep.pages.filter((p) => p.rendered === false).map((p) => p.route);
  assert.deepEqual(hidden, ['/', '/buy/', '/home-value/', '/areas/', '/blog/', '/contact/']);
  assert.deepEqual(r.rep.notRendered, hidden);
  const line = r.log.find((l) => l.startsWith('body not shown'));
  assert.ok(line, r.log.join('\n'));
  for (const h of hidden) assert.ok(line.split(' ').includes(h), h + ' is named in: ' + line);
  assert.equal(r.rep.skipped.filter((s) => s.type !== 'legal' && s.type !== 'notfound').length, 0, 'the core adds a hero to every page, so hero_lede is read on each');
  for (const h of hidden) assert.ok(existsSync(join(r.dir, wordsName(h) + '.md')), h + ' is written for its hero_lede');
});
test('keysRead: the words keys each page reads (the core adds a hero to every page; prose reads the body)', async () => {
  const plan = planOf('marlow');
  for (const e of expandRoutes(plan)) {
    const k = keysRead(e);
    assert.ok(k.includes('title') && k.includes('description') && k.includes('h1') && k.includes('hero_lede'), e.route + ': ' + k);
    assert.equal(k.includes('body'), (e.page.sections || []).some((s) => s.kind === 'prose'), e.route);
  }
});
