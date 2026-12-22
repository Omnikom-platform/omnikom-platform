// One command: a signed page plan + facts with sources + a design sheet -> a built seller page. Invented business and towns only.
//   node factory/test/plan-to-site.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strangers } from '../../contracts/client-record.mjs';
import { validateItem } from '../../contracts/validate.mjs';
import { leadFromForm } from '../worker/lead-endpoint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CMD = join(HERE, '..', 'plan-to-site.mjs');
const FIX = join(HERE, 'fixtures', 'plan-to-site');
const made = [];
process.on('exit', () => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

// a copy of the inputs, one thing changed, then the command
function run({ client, facts, sheet, sitemap, spec, noSheet, page = '/home-value-alpha/' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'p2s-')); made.push(dir);
  cpSync(FIX, dir, { recursive: true });
  const edit = (name, fn) => { if (!fn) return; const f = join(dir, name), o = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify(fn(o) ?? o)); };
  edit('client.json', client); edit('facts.json', facts); edit('sheet.json', sheet); edit(join('plan', 'sitemap.json'), sitemap);
  const args = [CMD, '--plan', join(dir, 'plan'), '--facts', join(dir, 'facts.json'), '--out', join(dir, 'out'), '--page', page];
  if (!noSheet) args.push('--sheet', join(dir, 'sheet.json'));
  if (spec) { writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec)); args.push('--page-type', join(dir, 'spec.json')); }
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });
  const f = (p) => join(dir, 'out', p), read = (p) => (existsSync(f(p)) ? readFileSync(f(p), 'utf8') : null);
  return { code: r.status, out: r.stdout + r.stderr, page: read(join('site', 'home-value-alpha', 'index.html')), stopped: read('stopped.txt'), exp: read(join('work', 'export.json')), at: (path) => read(join('site', ...path.split('/').filter(Boolean), 'index.html')) };
}
const without = (key) => (o) => { o.facts = o.facts.filter((x) => x.key !== key); };
const body = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');

test('a plan, facts and a sheet become a built seller page', () => {
  const r = run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.page, /<h1>Home Value in Alpha, ST<\/h1>/);
  for (const id of ['hero', 'prices', 'days', 'selling', 'proof', 'questions', 'contact']) assert.ok(r.page.includes(`data-section="${id}"`), `section ${id} missing`);
  assert.match(r.page, /\$512,300/);
  assert.match(r.page, /href="https:\/\/data\.example\.org\/alpha"/);
  assert.match(r.page, /<form method="post" action="\/api\/lead"/);
  assert.match(r.page, /DEMO-0001/);
  assert.match(r.page, /Powered by <a href="https:\/\/omnikom\.io"/);
  assert.equal(r.stopped, '');
});

test('the consent box is optional and not ticked: an unticked form still sends and says "No consent to call or text"', () => {
  const r = run();
  assert.equal(r.code, 0, r.out);
  const form = r.page.match(/<form[\s\S]*?<\/form>/)[0], box = form.match(/<input type="checkbox" name="consent"[^>]*>/)[0];
  assert.ok(!/required|checked/.test(box), box);
  assert.match(form, /Text me \(optional\)/);
  assert.ok(!/by sending this form/i.test(form), 'the wording takes the send itself as consent');
  const post = Object.fromEntries([...form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  const lead = (extra) => leadFromForm(new URLSearchParams({ ...post, name: 'Lead A', email: 'a@example.test', ...extra }).toString());
  assert.equal(lead({}).consentText, 'No consent to call or text');
  assert.match(lead({ consent: 'yes' }).consentText, /^I agree that Demo Homes may text/);
  assert.equal(lead({}).answers, undefined);
  const exp = JSON.parse(r.exp), row = exp.rows.find((x) => x.collection === 'notices');
  assert.deepEqual(validateItem(exp.contract, 'notices', row.data, { mode: 'publish' }), []);
});

test('without the design sheet the command stops and names it', () => {
  const r = run({ noSheet: true });
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /--sheet/);
  assert.equal(r.page, null);
});

test('a fact without a source is refused by name', () => {
  const r = run({ facts: (o) => { delete o.facts.find((x) => x.key === 'medianDaysOnMarket').source; } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /medianDaysOnMarket.*no source/);
  assert.equal(r.page, null);
});

test('a missing fact stops its section, is listed, and is never invented', () => {
  const r = run({ facts: without('medianDaysOnMarket') });
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.page.includes('data-section="days"'), 'the days section is still there');
  assert.ok(!/days on (the )?market|\b37\b/i.test(body(r.page)), 'a days-on-market text or number is still there');
  assert.equal(r.stopped, '/home-value-alpha/, days, medianDaysOnMarket\n');
  assert.match(r.out, /\/home-value-alpha\/, days, medianDaysOnMarket/);
});

test('one colour and one headline changed in the inputs change in the page', () => {
  const r = run({
    sheet: (o) => { o.tokens.color.accent = 'oklch(0.4 0.12 30)'; },
    sitemap: (o) => { o.pages[1].h1 = 'What a home in Alpha sells for'; },
  });
  assert.equal(r.code, 0, r.out);
  assert.match(r.page, /<h1>What a home in Alpha sells for<\/h1>/);
  assert.ok(r.page.includes('--color-accent: oklch(0.4 0.12 30)'));
  assert.ok(!r.page.includes('oklch(0.42 0.11 250)'));
});

test('more than half of the sections stopped: the page is refused', () => {
  const r = run({ facts: (o) => { o.facts = []; } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /REFUSED \/home-value-alpha\/: 4 of 7 sections/);
  assert.equal(r.page, null);
  assert.match(r.stopped, /\/home-value-alpha\/, proof, agentSince/);
});

test('a hero that has to stop refuses the page', () => {
  const spec = JSON.parse(readFileSync(join(HERE, '..', '..', 'contracts', 'page-types', 'seller-town.json'), 'utf8'));
  spec.sections[0].words.lead = 'Homes here are {townMotto}';
  const r = run({ spec });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /REFUSED \/home-value-alpha\/: the hero/);
  assert.equal(r.page, null);
});

// a fact row that belongs to someone else, printed by a section: what a sold listing's row can hold
const SPEC = () => JSON.parse(readFileSync(join(HERE, '..', '..', 'contracts', 'page-types', 'seller-town.json'), 'utf8'));
const listing = (value) => ({
  facts: (o) => { o.facts.push({ key: 'listingRow', town: 'Alpha, ST', value, source: 'Demo Listings', url: 'https://data.example.org/listing-14', date: '2026-01-02' }); },
  spec: (() => { const s = SPEC(); s.sections.find((x) => x.id === 'days').words.text = 'A home sold here: {listingRow}'; return s; })(),
});
for (const [what, value, named] of [
  ['phone', 'School District (555) 010-0142', '(555) 010-0142'],
  ['phone without its area code', 'School District 010-0142', '010-0142'],
  ['email', 'School District office@district.example', 'office@district.example'],
  ['licence', 'Listed by DRE #00998877', '00998877'],
  ['address', 'School District, 24 Other Avenue', '24 Other Avenue'],
]) test(`a listing row's ${what} on the page is not the client's: the page is refused`, () => {
  const r = run(listing(value));
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(named) && /is not in the client record/.test(r.out), r.out);
  assert.equal(r.page, null);
});

test('a second phone in a row no section prints: the page builds and every phone on it is the client\'s', () => {
  const r = run({ facts: listing('School District (555) 010-0142').facts });
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.page.includes('010-0142'));
  assert.ok(r.page.includes('(555) 010-0199'));
});

test('client facts come from the client record only', () => {
  const none = run({ facts: (o) => { delete o.client; } });
  assert.match(none.out, /names no client record/);
  const row = run({ facts: (o) => { o.facts.push({ key: 'agentName', value: 'Someone Else', source: 'Demo Listings', date: '2026-01-02' }); } });
  assert.match(row.out, /"agentName": comes from the client record/);
  const block = run({ facts: (o) => { o.business = { phone: '(555) 010-0142' }; } });
  assert.match(block.out, /"business" block is not read/);
  const from = run({ client: (o) => { delete o.phone.from; } });
  assert.match(from.out, /the client record's phone does not say which field/);
  for (const r of [none, row, block, from]) { assert.equal(r.code, 1, r.out); assert.equal(r.page, null); }
  const agent = run({ client: (o) => { o.agent.value = 'Sam Sample'; } });
  assert.match(agent.page, /Sam Sample of Demo Homes/);
});

test('the page reader knows the client\'s own facts in every form and no figure is taken for one', () => {
  const mine = { phone: '(555) 010-0199', email: 'hello@demo-homes.example', address: { street: '1 W Sample Street' }, licences: [{ number: 'DEMO-0001' }, { number: '01234567' }] };
  for (const ok of ['Call (555) 010-0199', '(555)010-0199', '<a href="tel:+15550100199">555.010.0199</a>', '+1 555 010 0199', '"telephone":"+1-555-010-0199"', 'Hello@Demo-Homes.example', 'Licence: Pat, ST DRE 01234567', 'Licence: Demo State Register DEMO-0001',
    'DRE #01234567', '1 W Sample Street', '$512,300 and 148 sold, 2026-01-02 to 2026-03-31', '<li>148</li><li>300</li><li>2026</li>', 'Licence held since 2009', '<a href="https://data.example.org/5550100142">data</a>', '"longitude":-121.4252', '00000-1234'])
    assert.deepEqual(strangers(ok, mine), [], ok);
  for (const bad of ['(555)&nbsp;010-0142', '<b>(555)</b> 010-0142', '<a href="tel:5550100142">Call</a>', '555 010 0142', '+44 20 7946 0958', '<input value="x@other.example">', 'NMLS 7654321', '9 Other Road'])
    assert.equal(strangers(bad, mine).length > 0, true, bad);
});

test('a sell page of the plan\'s shape is built too', () => {
  const path = '/sell-my-house-alpha/';
  const r = run({ page: path, sitemap: (o) => { Object.assign(o.pages[1], { path, cluster: 'c-sell-my-house-alpha', title: 'Sell My House in Alpha, ST | Demo Homes', h1: 'Sell My House in Alpha, ST' }); } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.at(path), /<h1>Sell My House in Alpha, ST<\/h1>/);
});

test('the colour role is "accent": a sheet that names its colour instead is refused', () => {
  const r = run({ sheet: (o) => { o.tokens.color.lime = o.tokens.color.accent; delete o.tokens.color.accent; } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /tokens\.color\.accent/);
});

test('a sheet whose steps cannot hold a control or a column is refused, not built narrow', () => {
  const r = run({ sheet: (o) => { o.tokens.space = [2, 4, 6, 8, 10, 12, 16, 24, 26, 32]; } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /tokens\.space/);
});

test('a plan page without an h1, and a page that is not in the plan, are refused', () => {
  const a = run({ sitemap: (o) => { delete o.pages[1].h1; } });
  assert.equal(a.code, 1, a.out);
  assert.match(a.out, /home-value-alpha.*no h1/);
  const b = run({ page: '/nowhere/' });
  assert.equal(b.code, 1, b.out);
  assert.match(b.out, /\/nowhere\/ is not a page of the plan/);
});

test('a sheet without its accent colour, or with unreadable text on it, is refused', () => {
  const a = run({ sheet: (o) => { delete o.tokens.color.accent; } });
  assert.equal(a.code, 1, a.out);
  assert.match(a.out, /tokens\.color\.accent/);
  const b = run({ sheet: (o) => { o.tokens.color.accent = 'oklch(0.6 0.02 80)'; o.tokens.color.ink = 'oklch(0.5 0.02 260)'; o.tokens.color.card = 'oklch(0.7 0 0)'; } });
  assert.equal(b.code, 1, b.out);
  assert.match(b.out, /4\.5/);
});
