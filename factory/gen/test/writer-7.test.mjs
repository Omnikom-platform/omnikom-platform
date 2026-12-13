// WRITER-7: link text that is a page's title or heading (W-LINKTEXT), "the" in front of a role the facts give without it (W-ROLE), the prompt and the playbook.
// Invented clients only: Marlow Finch Homes, Tessera Dental.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../writer/write.mjs';
import { checkLinkText, checkRole, checkPage } from '../writer/checks.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const DIGEST = join(FIX, 'writer-marlow', 'digest.json');
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'writer7-' + n + '-'));
const codes = (ps) => ps.map((p) => p.code);

// W-LINKTEXT ---------------------------------------------------------------------------------------------------------
const PAGES = [
  { route: '/', type: 'home', title: 'Marlow Finch Homes | Real estate on the bay', h1: 'A home on the bay' },
  { route: '/buy/alder-bay/', type: 'service-area', title: 'Buy a home in Alder Bay, CA | Marlow Finch Homes', h1: 'Alder Bay, CA: location, trains and roads' },
  { route: '/sell/', type: 'service', title: 'Sell your home', h1: 'Selling a home' },
];
const lt = (body) => checkLinkText({ body, pages: PAGES });
const ADVICE = 'name the page in a few plain words inside the sentence (for example: the Alder Bay buying page, her guide to selling first)';
test('W-LINKTEXT: link text equal to the target page title or h1 is refused, with the advice line', () => {
  const r = lt('Intro words.\n\n[Buy a home in Alder Bay, CA | Marlow Finch Homes](/buy/alder-bay/) has the detail.\n');
  assert.deepEqual(codes(r), ['W-LINKTEXT']);
  assert.ok(r[0].msg.includes('/buy/alder-bay/') && r[0].msg.includes('Buy a home in Alder Bay, CA | Marlow Finch Homes'), r[0].msg);
  assert.ok(r[0].msg.includes(ADVICE), r[0].msg);
  assert.deepEqual(codes(lt('See [Alder Bay, CA: location, trains and roads](/buy/alder-bay/) for more.')), ['W-LINKTEXT'], 'the h1');
  assert.deepEqual(codes(lt('See [Sell your home](/sell/).')), ['W-LINKTEXT'], 'the title');
  assert.deepEqual(codes(lt('See [Selling a home](/sell/#top).')), ['W-LINKTEXT'], 'the h1, link with an anchor');
});
test('W-LINKTEXT: the part of the title before " | ", any case, extra spaces; one problem naming every hit', () => {
  assert.deepEqual(codes(lt('Read [Buy a home in Alder Bay, CA](/buy/alder-bay/) now.')), ['W-LINKTEXT'], 'before the bar');
  assert.deepEqual(codes(lt('Read [ buy  a HOME in alder bay, ca ](/buy/alder-bay/) now.')), ['W-LINKTEXT'], 'case and spaces');
  const r = lt('One [Sell your home](/sell/) and two [A home on the bay](/).');
  assert.equal(r.length, 1);
  assert.ok(r[0].msg.includes('/sell/') && r[0].msg.includes('/'), r[0].msg);
  assert.ok(r[0].msg.includes('Sell your home') && r[0].msg.includes('A home on the bay'), r[0].msg);
});
test('W-LINKTEXT: other words, part of the title, outside links, unknown routes, images and no page list pass', () => {
  assert.deepEqual(lt('Read the [Alder Bay buying page](/buy/alder-bay/) and [her guide to selling first](/sell/).'), []);
  assert.deepEqual(lt('Read [Buy a home](/buy/alder-bay/) now.'), [], 'only part of the title');
  assert.deepEqual(lt('Read [Sell your home today](/sell/) now.'), [], 'more words than the title');
  assert.deepEqual(lt('Read [Sell your home](https://example.org/sell/) now.'), [], 'an outside address');
  assert.deepEqual(lt('Read [Sell your home](/no-such-page/) now.'), [], 'a route not in the list');
  assert.deepEqual(lt('Read ![Sell your home](/sell/) now.'), [], 'an image is not a link');
  assert.deepEqual(lt('Read [](/sell/) now.'), [], 'empty text');
  assert.deepEqual(checkLinkText({ body: '[Sell your home](/sell/)' }), [], 'no pages known: silent');
  assert.deepEqual(checkLinkText({ body: '[Sell your home](/sell/)', pages: [{ route: '/sell/', type: 'service' }] }), [], 'a page with no title or h1');
  assert.deepEqual(checkLinkText({ body: '[](/sell/)', pages: [{ route: '/sell/', type: 'service', title: '', h1: '' }] }), [], 'empty title and empty text');
});

// W-ROLE -------------------------------------------------------------------------------------------------------------
const ROLE = 'Broker, vice president and sales manager of the Alder Bay office';
const MSG = "write the role as the facts give it; 'the' in front claims the only one";
test('W-ROLE: "the" directly before the role is refused; a role alone, with "a", or after the name passes', () => {
  const r = checkRole({ body: 'Marlow is the broker, vice president and sales manager of the Alder Bay office.', roles: [ROLE] });
  assert.deepEqual(codes(r), ['W-ROLE']);
  assert.ok(r[0].msg.includes(MSG), r[0].msg);
  assert.deepEqual(codes(checkRole({ body: 'Marlow is THE  Broker,\nvice president and sales manager of the Alder Bay office.', roles: [ROLE] })), ['W-ROLE'], 'case and spaces');
  assert.deepEqual(codes(checkRole({ body: 'Marlow is the **Broker, vice president and sales manager of the Alder Bay office**.', roles: [ROLE] })), ['W-ROLE'], 'bold marks');
  assert.deepEqual(checkRole({ body: 'Marlow Finch, Broker, vice president and sales manager of the Alder Bay office, writes.', roles: [ROLE] }), []);
  assert.deepEqual(checkRole({ body: 'Marlow is a broker, vice president and sales manager of the Alder Bay office.', roles: [ROLE] }), []);
  assert.deepEqual(checkRole({ body: 'Meet the broker who answers the phone.', roles: [ROLE] }), [], 'part of the role is not the role');
  assert.deepEqual(checkRole({ body: 'Marlow is the broker, vice president and sales manager of the Alder Bay office.', roles: [] }), [], 'no role fact: nothing');
  assert.deepEqual(checkRole({ body: 'Marlow is the broker, vice president and sales manager of the Alder Bay office.' }), [], 'no roles key: nothing');
  assert.deepEqual(codes(checkRole({ body: 'She is the Principal agent here.', roles: ['', 'Principal agent'] })), ['W-ROLE'], 'an empty role is skipped, a second role is read');
});

// checkPage runs both ------------------------------------------------------------------------------------------------
const entry = { type: 'service', route: '/sell/', area: null };
const page = (body, extra) => checkPage({ entry, fm: {}, body, expected: { title: 't', description: 'd', h1: 'h' }, hasForm: true, routes: ['/buy/alder-bay/'], factText: '', ...extra });
test('checkPage runs W-LINKTEXT (ctx.pages) and W-ROLE (ctx.roles)', () => {
  assert.ok(codes(page('Read [Buy a home in Alder Bay, CA](/buy/alder-bay/) now.', { pages: PAGES })).includes('W-LINKTEXT'));
  assert.ok(codes(page('Marlow is the broker, vice president and sales manager of the Alder Bay office.', { roles: [ROLE] })).includes('W-ROLE'));
  assert.ok(!codes(page('Plain words only.', { pages: PAGES, roles: [ROLE] })).some((c) => c === 'W-ROLE' || c === 'W-LINKTEXT'));
});

// the prompt and the playbook ----------------------------------------------------------------------------------------
const RULE_LINK = "A link's text is a few plain words that name the page inside the sentence. Never use a page's title or heading as the link text or as the subject of a sentence.";
const RULE_ROLE = "Never put 'the' in front of a role the facts give without it.";
test('the prompt carries one rule line for the link text and one for the role', async () => {
  const fake = fakeModel();
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', tmp('prompt')], { seam: fake.seam, out: () => {}, err: () => {} });
  assert.equal(code, 0);
  const p = fake.calls[0].prompt;
  assert.ok(p.includes(RULE_LINK), 'link rule missing from the prompt');
  assert.ok(p.includes(RULE_ROLE), 'role rule missing from the prompt');
});
test('the playbook holds both rules and lists W-LINKTEXT and W-ROLE', () => {
  const pb = readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8');
  for (const line of [RULE_LINK, RULE_ROLE, '- W-LINKTEXT:', '- W-ROLE:']) assert.ok(pb.includes(line), 'missing from playbook.md: ' + line);
});

// the run, with the stand-in model -----------------------------------------------------------------------------------
test('run: a link whose text is the page title is sent back once with the W-LINKTEXT line, then written clean', async () => {
  const dir = tmp('run');
  const fake = fakeModel({
    tweak: (route, n, pg) => {
      if (route !== '/sell/' || n > 1) return pg;
      const i = pg.body.indexOf('## Questions');
      const add = '\n\nSee [Buying a home](/buy/) for more.';
      return { ...pg, body: i < 0 ? pg.body + add : pg.body.slice(0, i) + add.trim() + '\n\n' + pg.body.slice(i) };
    },
  });
  const out = join(dir, 'words'), errs = [];
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', out], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  assert.equal(code, 0, errs.join('\n'));
  const calls = fake.calls.filter((c) => c.routes.includes('/sell/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/sell\/ W-LINKTEXT: .*Buying a home.*name the page in a few plain words/);
  assert.ok(!readFileSync(join(out, 'sell.md'), 'utf8').includes('[Buying a home]'));
});
test('run: "the" before the role of the facts is sent back once with the W-ROLE line, then written clean', async () => {
  const dir = tmp('role');
  const fake = fakeModel({
    tweak: (route, n, pg) => {
      if (route !== '/about/' || n > 1) return pg;
      const i = pg.body.indexOf('## Questions');
      const add = 'Marlow Finch is the Principal agent of the office.';
      return { ...pg, body: i < 0 ? pg.body + '\n\n' + add : pg.body.slice(0, i) + add + '\n\n' + pg.body.slice(i) };
    },
  });
  const out = join(dir, 'words'), errs = [];
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', out], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  assert.equal(code, 0, errs.join('\n'));
  const calls = fake.calls.filter((c) => c.routes.includes('/about/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/about\/ W-ROLE: "the principal agent": write the role as the facts give it/);
  assert.ok(!readFileSync(join(out, 'about.md'), 'utf8').includes('the Principal agent'));
});

// W-ROLE from a given facts row {"key":"role","value":...}: gather.mjs turns it into digest.client.role = {value, source, how}.
// A plain digest.facts list with key "role" is read too. The plan's people may give no role at all.
const ROLE_ROW = 'Broker, vice president and sales manager of the Alder Bay office';
for (const [name, extra] of [
  ['digest.client.role (a given facts row after gather)', { client: { role: { value: ROLE_ROW, source: 'given: intake call', how: 'given' } } }],
  ['a plain digest.facts row with key "role"', { facts: [{ key: 'role', value: ROLE_ROW, source: 'given: intake call' }] }],
]) {
  test('run: a facts entry with key "role" makes W-ROLE fire: ' + name, async () => {
    const dir = tmp('rolerow');
    const digestFile = join(dir, 'digest.json');
    writeFileSync(digestFile, JSON.stringify({ ...JSON.parse(readFileSync(DIGEST, 'utf8')), ...extra }));
    const plan = JSON.parse(readFileSync(PLAN, 'utf8'));
    for (const p of (plan.client && plan.client.people) || []) delete p.role;
    const planFile = join(dir, 'plan.json');
    writeFileSync(planFile, JSON.stringify(plan));
    const fake = fakeModel({
      tweak: (route, n, pg) => {
        if (route !== '/about/' || n > 1) return pg;
        const i = pg.body.indexOf('## Questions');
        const add = 'Marlow Finch is the broker, vice president and sales manager of the Alder Bay office.';
        return { ...pg, body: i < 0 ? pg.body + '\n\n' + add : pg.body.slice(0, i) + add + '\n\n' + pg.body.slice(i) };
      },
    });
    const out = join(dir, 'words'), errs = [];
    const code = await main(['--plan', planFile, '--digest', digestFile, '--places', PLACES, '--out', out], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
    assert.equal(code, 0, errs.join('\n'));
    const calls = fake.calls.filter((c) => c.routes.includes('/about/'));
    assert.equal(calls.length, 2);
    assert.match(calls[1].prompt, /\/about\/ W-ROLE: "the broker, vice president and sales manager of the alder bay office": write the role as the facts give it/);
  });
}
