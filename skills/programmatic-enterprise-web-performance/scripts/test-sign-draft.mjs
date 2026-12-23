// CHAIN-3 point 3: targets and the page plan are signed BY RULE as a DRAFT (scripts/sign-off-rule.json "draft"): what does not pass leaves by name; approve.mjs still checks.
// Invented business, fixture targets (invented numbers), no network, no browser, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, '..', 'fixtures', 'pewp');
const { writePlanDigest } = await import(pathToFileURL(path.join(here, 'lib-plan-digest.mjs')).href);
const W = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d, null, 1)); };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (script, args) => { const r = spawnSync(process.execPath, [path.join(here, script), ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true }); const out = (r.stdout || '') + (r.stderr || ''); return { code: r.status, out, last: out.trim().split(/\r?\n/).pop() }; };
function folder() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-draft-')), pewp = path.join(cwd, 'site-checks', 'acme', '.pewp');
  W(path.join(pewp, 'business.json'), J(path.join(FIX, 'business.json')));
  W(path.join(pewp, 'targets.json'), J(path.join(FIX, 'targets.json')));
  return { cwd, pewp, approved: path.join(pewp, 'approved') };
}
const sign = (f, kind) => run('sign-by-rule.mjs', ['profile:acme', kind, '--cwd', f.cwd]);
const lock = (f) => J(path.join(f.approved, 'lock.json'));
const yes = (c, sells = 'yes', over = {}) => ({ phrase: c.primaryQuery, sells: { value: sells }, evidence: ['suggestion'], showings: 0, ...over });
const targetsOf = (f) => J(path.join(f.pewp, 'targets.json')).clusters;
const put = (f, clusters, phrases) => { W(path.join(f.pewp, 'targets.json'), { ...J(path.join(FIX, 'targets.json')), clusters }); W(path.join(f.pewp, 'research', 'phrase-worth.json'), { phrases }); };

test('T1: a target with a source and a yes, or a maybe with a number, is signed as a draft; the rest is listed not signed', () => {
  const f = folder(), [a, b, c, d] = targetsOf(f);
  const none = { ...d, seed: true, volume: { ...d.volume, value: null, source: 'NOT MEASURED: none', estimate: false } };
  put(f, [a, b, c, none], [yes(a), yes(b, 'maybe'), yes(c, 'no'), yes(none, 'maybe')]);
  const r = sign(f, 'targets');
  assert.equal(r.code, 0, r.out);
  assert.match(r.last, /^SIGNED BY RULE: targets .*DRAFT by rule of 2026-12-23: 2 signed, 2 not signed/, r.out);
  assert.deepEqual(J(path.join(f.approved, 'targets.json')).clusters.map((x) => x.id), [a.id, b.id]);
  const t = lock(f).targets;
  assert.equal(t.draft, 'by rule 2026-12-23');
  assert.deepEqual(t.looked.notSigned.map((x) => x.name), [c.primaryQuery, none.primaryQuery]);
  assert.match(t.looked.notSigned[1].why, /maybe and there is no number/);
  assert.match(sign(f, 'targets').last, /^ALREADY SIGNED BY RULE: targets .*draft/);
});

test('T1b: a search proposed from the client\'s own page is a source for a draft when the worth check says yes, 25 at most; any other proposal of the model is none', async () => {
  const { judgeTargets } = await import(pathToFileURL(path.join(here, 'sign-by-rule.mjs')).href);
  const f = folder(), c = (primaryQuery) => ({ primaryQuery, seed: true, volume: { value: null } }), no = c('own search nobody buys'), own = Array.from({ length: 27 }, (_, i) => c('own search ' + i)), other = c('other search');
  W(path.join(f.pewp, 'research', 'seeds.json'), { queries: [{ query: other.primaryQuery, source: 'claude', from: 'proposed by the model' }, ...[no, ...own].map((x) => ({ query: x.primaryQuery, source: 'claude', from: 'proposed from the client\'s own page https://acme.test/' }))] });
  const { signed, notSigned } = judgeTargets(f.pewp, { clusters: [no, other, ...own] }, { phrases: [no, other, ...own].map((x) => yes(x, x === no ? 'no' : 'yes', { evidence: [] })) });
  assert.deepEqual(signed.map((x) => x.primaryQuery), own.slice(0, 24).map((x) => x.primaryQuery));
  assert.deepEqual(notSigned.map((x) => [x.name, x.why]), [[no.primaryQuery, 'the worth check says no'], ['other search', 'no source for it'], ...own.slice(24).map((x) => [x.primaryQuery, 'no source for it'])]);
});

test('T2: no worth file: nothing is signed, never a guess', () => {
  const f = folder(), r = sign(f, 'targets');
  assert.equal(r.code, 3, r.out);
  assert.match(r.last, /^BLOCKED: no research\/phrase-worth\.json/);
  assert.ok(!fs.existsSync(path.join(f.approved, 'targets.json')));
});

const facts = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ text: 'Fact ' + i + '.', own: true, source: { what: 'the owner form', file: 'intake.json', date: null }, ...over }));
// rows: [address, facts (a number or a list), { kind, search, town, location, cluster }]
function plan(f, rows) {
  const dir = path.join(f.pewp, 'plan'), slug = (p) => (p === '/' ? 'home' : p.replace(/\//g, ''));
  const pages = rows.map(([p, , o = {}]) => ({ path: p, slug: slug(p), cluster: o.cluster ?? null, role: p === '/' ? 'home' : o.cluster ? 'spoke' : 'support', kind: o.kind || 'service', parent: p === '/' ? null : '/', children: [], primaryQuery: o.search ?? null, location: o.location ?? null, brief: 'plan/briefs/' + slug(p) + '.md' }));
  for (const pg of pages) W(path.join(f.pewp, pg.brief), '# ' + pg.path);
  W(path.join(dir, 'sitemap.json'), { version: 1, pages, links: pages.slice(1).map((p) => ({ from: '/', to: p.path, anchor: p.slug })), leftOut: [], merged: [] });
  W(path.join(dir, 'site.json'), { version: 1, business: { towns: [{ id: 't1', name: 'Roseville' }], services: [] }, pages: rows.map(([p, n, o = {}], i) => ({ id: 'p' + i, address: p, role: p === '/' ? 'home' : 'support', kind: o.kind || 'service', search: { phrase: o.search ?? '' }, town: o.town ?? null, service: null, links: [], facts: Array.isArray(n) ? n : facts(n) })) });
  writePlanDigest(dir);
}
function withTargets() {
  const f = folder(), [a, b] = targetsOf(f);
  put(f, [a, b], [yes(a), yes(b)]);
  const r = sign(f, 'targets');
  assert.equal(r.code, 0, r.out);
  return { ...f, a, b };
}

test('T3: thin pages, a town not served, a second page with one main search and a fact with no source leave the plan by name; the rest is a signed draft', () => {
  const f = withTargets();
  plan(f, [
    ['/', 3, { search: 'roof repair' }],
    ['/one/', 3, { search: f.a.primaryQuery, cluster: f.a.id }],
    ['/two/', 2, { search: f.b.primaryQuery, cluster: f.b.id }],
    ['/about/', 2, { kind: 'about' }],
    ['/far/', 3, { search: 'roofer farville', location: 'Farville, TX' }],
    ['/other-town/', 3, { search: 'roofer elsewhere', town: 't9' }],
    ['/twin/', 3, { search: 'roof repair' }],
    ['/unsourced/', [...facts(2), ...facts(1, { source: null })], { search: 'gutter repair' }],
  ]);
  const r = sign(f, 'plan');
  assert.equal(r.code, 0, r.out);
  assert.match(r.last, /DRAFT by rule of 2026-12-23: 3 signed, 5 not signed/, r.out);
  const sm = J(path.join(f.approved, 'plan', 'sitemap.json'));
  assert.deepEqual(sm.pages.map((p) => p.path), ['/', '/one/', '/about/']);
  assert.deepEqual(sm.links.map((l) => l.to), ['/one/', '/about/']);
  assert.deepEqual(sm.leftOut.map((x) => x.id), [f.b.id]);
  assert.deepEqual(J(path.join(f.approved, 'plan', 'site.json')).pages.map((p) => p.address), ['/', '/one/', '/about/']);
  assert.ok(!fs.existsSync(path.join(f.approved, 'plan', 'briefs', 'two.md')));
  const why = Object.fromEntries(lock(f).plan.looked.notSigned.map((x) => [x.name, x.why]));
  assert.match(why['/two/'], /2 facts of its own/);
  assert.match(why['/far/'], /town the business does not serve/);
  assert.match(why['/other-town/'], /town the business does not serve/);
  assert.match(why['/twin/'], /main search is the one of \//);
  assert.match(why['/unsourced/'], /2 facts/);
  assert.equal(lock(f).plan.draft, 'by rule 2026-12-23');
  assert.equal(run('approve.mjs', ['profile:acme', '--check', '--cwd', f.cwd]).code, 0);
  // a person signs the same plan: the draft mark goes
  const p = run('approve.mjs', ['profile:acme', 'plan', '--by', 'A Person', '--cwd', f.cwd]);
  assert.equal(p.code, 0, p.out);
  assert.equal(lock(f).plan.draft, undefined);
  assert.equal(lock(f).plan.approvedBy, 'A Person');
});

test('T4: 61 pages that pass: 60 are signed', () => {
  const f = withTargets();
  plan(f, [['/', 3, { search: 'roof repair' }], ['/one/', 3, { search: f.a.primaryQuery, cluster: f.a.id }], ['/two/', 3, { search: f.b.primaryQuery, cluster: f.b.id }],
    ...Array.from({ length: 58 }, (_, i) => ['/p' + i + '/', 3, { search: 'search ' + i }])]);
  const r = sign(f, 'plan');
  assert.equal(r.code, 0, r.out);
  assert.match(r.last, /60 signed, 1 not signed/, r.out);
  assert.equal(J(path.join(f.approved, 'plan', 'sitemap.json')).pages.length, 60);
  assert.match(lock(f).plan.looked.notSigned[0].why, /limit of 60 pages/);
});

test('T5: the manifest signs targets and plan by the rule, no person waited for', () => {
  const steps = J(path.join(here, '..', 'pipeline.json')).steps;
  for (const [id, kind] of [['approve-targets', 'targets'], ['approve-plan', 'plan']]) {
    const s = steps.find((x) => x.id === id);
    assert.deepEqual([s.script, s.args, s.needsPerson], ['scripts/sign-by-rule.mjs', ['{key}', kind, '--cwd', '{data}'], false], id);
  }
});
