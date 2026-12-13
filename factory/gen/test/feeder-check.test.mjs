// feeder-check.mjs: the owner's test 1. The plan's expanded routes against the truth read from a really built site.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, SINGLE_PAGE_THRESHOLD } from '../check/feeder-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'check', 'feeder-check.mjs');
const SEED = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

const POSTS = ['tide-tables', 'first-offer', 'staging-notes', 'closing-day'];
const TRUTH = {
  routes: ['/', '/about/', '/buy/', '/buy/alder-bay/', '/buy/port-wren/', '/buy/quince-hollow/', '/sell/', '/home-value/', '/areas/',
    '/areas/alder-bay/', '/areas/port-wren/', '/blog/', ...POSTS.map((p) => '/blog/' + p + '/'), '/contact/', '/privacy/', '/terms/', '/404.html'],
  families: [
    { pattern: '/buy/{x}/', count: 3, members: ['alder-bay', 'port-wren', 'quince-hollow'] },
    { pattern: '/areas/{x}/', count: 2, members: ['alder-bay', 'port-wren'] },
    { pattern: '/blog/{x}/', count: 4, members: POSTS },
  ],
  menus: {
    header: [
      { label: 'Buy', href: '/buy/', children: [{ label: 'Alder Bay', href: '/buy/alder-bay/' }, { label: 'Port Wren', href: '/buy/port-wren/' }, { label: 'Quince Hollow', href: '/buy/quince-hollow/' }] },
      { label: 'Sell', href: '/sell/', children: [] },
      { label: 'Towns', href: '/areas/', children: [{ label: 'Alder Bay', href: '/areas/alder-bay/' }, { label: 'Port Wren', href: '/areas/port-wren/' }] },
      { label: 'Notes', href: '/blog/', children: [] },
      { label: 'About', href: '/about/', children: [] },
    ],
    footer: [],
  },
  tokens: { colors: ['#f6f3ee', '#1c2a33', '#0f6b6e', '#ffffff', '#5b6770'], fonts: ['Fraunces, serif', 'Inter, sans-serif'] },
  pageCount: 21,
};
const run = (plan, truth, level) => check(plan, truth, level);

test('a match: every family, every page, the menu and the tokens; the posts count as one collection line', () => {
  const r = run(SEED, TRUTH, 'full');
  assert.equal(r.exit, 0, r.text);
  assert.match(r.text, /FEEDER MATCH: families 3 of 3, pages 11 of 11, menu 8 of 8/);
  assert.match(r.text, /collection/i);
  assert.ok(!r.text.includes('tide-tables'), 'collection members are not listed one by one');
  assert.match(r.text, /tokens: colours 5 of 5, faces 2 of 2/);
});

test('a family the plan lacks: listed as missing, exit 1', () => {
  const truth = clone(TRUTH);
  truth.families.push({ pattern: '/guides/{x}/', count: 3, members: ['rates', 'taxes', 'fees'] });
  for (const m of ['rates', 'taxes', 'fees']) truth.routes.push('/guides/' + m + '/');
  const r = run(SEED, truth, 'full');
  assert.equal(r.exit, 1);
  assert.match(r.text, /MISSING.*\/guides\/\{x\}\//);
  assert.match(r.text, /families 3 of 4/);
});

test('a family with the right pattern but a member short is not a match; the member is named', () => {
  const plan = clone(SEED);
  plan.families.find((f) => f.id === 'buy-area').areas = ['alder-bay', 'port-wren'];
  const r = run(plan, TRUTH, 'full');
  assert.equal(r.exit, 1);
  assert.match(r.text, /quince-hollow/);
  assert.match(r.text, /families 2 of 3/);
});

test('a renamed menu label shows as missing and extra and lowers the menu count', () => {
  const plan = clone(SEED);
  plan.menus.header.items[2].label = 'Neighbourhoods';
  const r = run(plan, TRUTH, 'full');
  assert.match(r.text, /menu 7 of 8/);
  assert.match(r.text, /MISSING.*Towns/);
  assert.match(r.text, /EXTRA.*Neighbourhoods/);
});

test('single pages: 90 percent passes, less fails; the threshold is a named constant', () => {
  assert.equal(SINGLE_PAGE_THRESHOLD, 0.9);
  const one = clone(SEED); one.pages = one.pages.filter((p) => p.route !== '/terms/');
  const r1 = run(one, TRUTH, 'pages');
  assert.match(r1.text, /pages 10 of 11/);
  assert.equal(r1.exit, 0, '10 of 11 is 90.9 percent');
  const two = clone(one); two.pages = two.pages.filter((p) => p.route !== '/privacy/');
  const r2 = run(two, TRUTH, 'pages');
  assert.match(r2.text, /pages 9 of 11/);
  assert.equal(r2.exit, 1, '9 of 11 is 81.8 percent');
});

test('a route that differs by a trailing slash only is the same route; an extra page is listed', () => {
  const plan = clone(SEED);
  plan.pages.find((p) => p.route === '/about/').route = '/about';
  plan.pages.push({ ...clone(plan.pages[1]), route: '/extra-page/', type: 'about' });
  const r = run(plan, TRUTH, 'pages');
  assert.match(r.text, /pages 11 of 11/);
  assert.match(r.text, /EXTRA.*\/extra-page\//);
  assert.equal(r.exit, 0);
});

test('level pages does not read tokens; level full lists the tokens that differ and does not change the exit', () => {
  const truth = clone(TRUTH);
  truth.tokens = { colors: ['#123456', '#0f6b6e'], fonts: ['Georgia, serif'] };
  const pages = run(SEED, truth, 'pages');
  assert.ok(!/tokens/.test(pages.text));
  const full = run(SEED, truth, 'full');
  assert.match(full.text, /tokens: colours 1 of 2, faces 0 of 1/);
  assert.match(full.text, /MISSING.*#123456/);
  assert.match(full.text, /MISSING.*Georgia/);
  assert.equal(full.exit, 0);
});

test('mutant: a family that ignores its members would pass a short family (the member test measures something)', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  const target = 'const same = sameSet(p.members, t.members || []);';
  assert.ok(src.includes(target), 'the patch target exists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-check-mut-'));
  const mutant = path.join(dir, 'feeder-check.mjs');
  fs.writeFileSync(mutant, src.split(target).join('const same = true;'));
  const plan = clone(SEED);
  plan.families.find((f) => f.id === 'buy-area').areas = ['alder-bay'];
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  fs.writeFileSync(path.join(dir, 'truth.json'), JSON.stringify(TRUTH));
  const r = spawnSync(process.execPath, [mutant, '--plan', path.join(dir, 'plan.json'), '--truth', path.join(dir, 'truth.json')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, 'the mutant lets a short family pass: ' + r.stdout);
});

test('the command: prints the table, exits 0 on a match, 1 on a miss, 2 on usage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-check-'));
  const w = (n, o) => { fs.writeFileSync(path.join(dir, n), JSON.stringify(o)); return path.join(dir, n); };
  const plan = w('plan.json', SEED);
  const truth = w('truth.json', TRUTH);
  const go = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8', timeout: 30000 });
  const ok = go('--plan', plan, '--truth', truth);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /FEEDER MATCH: families 3 of 3, pages 11 of 11, menu 8 of 8/);
  const bad = clone(TRUTH); bad.families.push({ pattern: '/guides/{x}/', count: 1, members: ['a'] }); bad.routes.push('/guides/a/');
  assert.equal(go('--plan', plan, '--truth', w('bad.json', bad)).status, 1);
  assert.equal(go('--plan', plan).status, 2);
  assert.equal(go('--plan', plan, '--truth', truth, '--level', 'nope').status, 2);
  assert.equal(go('--plan', path.join(dir, 'none.json'), '--truth', truth).status, 2);
});
