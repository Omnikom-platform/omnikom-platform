// feeder-bind: orders in the digest bind the planner (F-ORDER); a given fact is never marked missing (F-GIVEN).
// The model is a stand-in behind the seam; no real call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gather } from '../feeder/gather.mjs';
import * as F from '../feeder/feed.mjs';
import { validatePlan } from '../plan/validate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(HERE, 'fixtures', 'feeder-bind');
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const CLIENT = path.join(HERE, 'fixtures', 'run-marlow', 'client');
const SEED = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8'));
SEED.client.legal.lines.forEach((l) => { if (l.text) l.verbatim = true; }); // F-SPELL: the seed's legal line quotes an official record ("licence"); a line that quotes says so
SEED.pages.forEach((p) => { p.sections = p.sections.filter((s) => s.kind !== 'stats' || (s.items || []).length >= 3); }); // F-HOME: a stats section needs 3 or more items; the seed has one figure, which the planner now puts in the hero
const BASE = gather({ run: RUN, client: CLIENT });
const ORDERS = JSON.parse(fs.readFileSync(path.join(FX, 'orders.json'), 'utf8'));
const GIVEN = JSON.parse(fs.readFileSync(path.join(FX, 'given.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const withOrders = () => ({ ...clone(BASE), orders: clone(ORDERS) });
const withGiven = () => { const d = clone(BASE); d.client.phone = clone(GIVEN.client.phone); d.legal.push(...clone(GIVEN.legal)); return d; };
const KEPT = [{ id: 'O1', kept: 'none planned: a per-area family for the side audience' }, { id: 'O2', kept: 'page / (home): the hero leads with selling' }];
const GOODGIVEN = () => { const p = clone(SEED); p.client.legal.lines = p.client.legal.lines.map((l) => (l.id === 'broker' ? { id: 'broker', verbatim: true, text: { value: GIVEN.legal[0].text, source: GIVEN.legal[0].source } } : l)); return p; };
const planWith = (orders) => { const p = clone(SEED); p.provenance = { inputs: [], model: 'x', writtenAt: 'x', orders }; return p; };

function stub(answers) {
  const calls = [];
  const seam = async (req) => { calls.push(req); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === 'function' ? a(req, calls.length) : a; };
  return { seam, calls };
}
async function run(digest, answers, { validate = () => [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-bind-'));
  const dg = path.join(dir, 'digest.json'); const out = path.join(dir, 'plan.json');
  fs.writeFileSync(dg, JSON.stringify(digest, null, 2));
  const st = stub(answers); const errs = [];
  const code = await F.main(['--digest', dg, '--out', out], { seam: st.seam, validate, schemaPath: path.join(dir, 'none.json'), err: (m) => errs.push(m), out: () => {} });
  return { code, calls: st.calls, errs: errs.join('\n'), plan: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null, log: fs.existsSync(out + '.log') ? fs.readFileSync(out + '.log', 'utf8') : '' };
}
const ans = (p) => JSON.stringify(p);

test('the seed plan passes the real validator, and a plan with provenance.orders passes it too (rows live in the provenance)', async () => {
  assert.deepEqual(await validatePlan(clone(SEED)), []);
  const p = planWith(KEPT); p.provenance.inputs = [];
  assert.deepEqual(await validatePlan(p), []);
});

test('1 orders in the digest: the prompt has them under a heading that says they bind above the playbook, each with its id', async () => {
  const r = await run(withOrders(), [ans(planWith(KEPT))]);
  assert.equal(r.code, 0, r.errs);
  const pr = r.calls[0].prompt;
  assert.match(pr, /THE ORDERS[^\n]*bind[^\n]*above every rule of the playbook/i);
  const at = pr.indexOf('THE ORDERS');
  const block = pr.slice(at, pr.indexOf('THE DIGEST'));
  assert.ok(at >= 0 && block.includes('O1') && block.includes(ORDERS[0].text) && block.includes('O2') && block.includes(ORDERS[1].text), block);
});

test('1b no orders (no key, or an empty list): no heading and the same prompt byte for byte', async () => {
  const noKey = clone(BASE); delete noKey.orders;
  const a = await run(noKey, [ans(clone(SEED))]);
  const b = await run({ ...clone(BASE), orders: [] }, [ans(clone(SEED))]);
  const c = await run(clone(BASE), [ans(clone(SEED))]);
  assert.ok(!a.calls[0].prompt.includes('THE ORDERS') && !b.calls[0].prompt.includes('THE ORDERS'));
  assert.equal(a.calls[0].prompt, b.calls[0].prompt, 'no key and [] give the same prompt');
  assert.equal(a.calls[0].prompt, c.calls[0].prompt, 'the digest gather writes gives the same prompt');
  assert.ok(!b.calls[0].prompt.includes('"orders"'), 'the digest part never prints the orders key');
  const w = await run(withOrders(), [ans(planWith(KEPT))]);
  const dg = w.calls[0].prompt.slice(w.calls[0].prompt.indexOf('THE DIGEST'));
  assert.ok(!dg.includes('"orders"'), 'with orders the digest part still has no orders key');
  assert.equal(a.code, 0); assert.equal(b.code, 0);
  assert.deepEqual(Object.keys(a.plan.provenance).sort(), ['inputs', 'model', 'writtenAt'], 'no orders: no orders rows in the plan');
});

test('2 F-ORDER: every order id needs one row with a non-empty kept; a miss goes into the one retry', async () => {
  const cases = [
    ['no rows', undefined],
    ['one id missing', [KEPT[0]]],
    ['empty kept', [KEPT[0], { id: 'O2', kept: '  ' }]],
    ['kept not text', [KEPT[0], { id: 'O2', kept: 7 }]],
    ['not a list', 'O1 O2'],
  ];
  for (const [label, rows] of cases) {
    const bad = planWith(rows); if (rows === undefined) delete bad.provenance.orders;
    const r = await run(withOrders(), [ans(bad), ans(planWith(KEPT))]);
    assert.equal(r.code, 0, label + ': ' + r.errs);
    assert.equal(r.calls.length, 2, label);
    assert.match(r.calls[1].prompt, /F-ORDER/, label);
    assert.match(r.log, /F-ORDER/, label);
  }
  const twice = await run(withOrders(), [ans(planWith([KEPT[0]]))]);
  assert.equal(twice.code, 1);
  assert.equal(twice.calls.length, 2);
  assert.match(twice.errs, /F-ORDER[^\n]*O2/);
  assert.equal(twice.plan, null);
});

test('2b with the rows kept: the plan is written with the rows in provenance.orders, and the real validator takes it', async () => {
  const r = await run(withOrders(), [ans(planWith(KEPT))], { validate: validatePlan });
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
  assert.deepEqual(r.plan.provenance.orders, KEPT);
  assert.equal(r.plan.provenance.model, 'opus');
  assert.deepEqual(await validatePlan(r.plan), []);
});

test('3 F-GIVEN: a given contact fact may not be left out or marked missing', async () => {
  const gone = clone(SEED); delete gone.client.contact.phone;
  const miss = clone(SEED); miss.client.contact.phone = { missing: true, question: 'What is the phone?' };
  for (const [label, p] of [['left out', gone], ['marked missing', miss]]) {
    const found = F.givenProblems(p, withGiven());
    assert.ok(found.some((x) => x.code === 'F-GIVEN' && /phone/.test(x.msg)), label + JSON.stringify(found));
    const r = await run(withGiven(), [ans(p), ans(GOODGIVEN())]);
    assert.equal(r.code, 0, label + r.errs);
    assert.equal(r.calls.length, 2, label);
    assert.match(r.calls[1].prompt, /F-GIVEN/, label);
  }
  assert.deepEqual(F.givenProblems(GOODGIVEN(), withGiven()), []);
  const notGiven = clone(BASE); notGiven.client.phone.how = 'the site, not confirmed by the owner';
  assert.deepEqual(F.givenProblems(gone, notGiven), [], 'a fact that is not given by hand may be absent');
});

test('3b F-GIVEN: a given legal row may not be marked missing by the plan', async () => {
  const d = withGiven();
  assert.ok(SEED.client.legal.lines.some((l) => l.id === 'broker' && l.missing), 'the seed marks the broker missing');
  const found = F.givenProblems(clone(SEED), d);
  assert.ok(found.some((x) => x.code === 'F-GIVEN' && /broker/.test(x.msg)), JSON.stringify(found));
  const fixed = clone(SEED);
  fixed.client.legal.lines = fixed.client.legal.lines.map((l) => (l.id === 'broker' ? { id: 'broker', verbatim: true, text: { value: GIVEN.legal[0].text, source: GIVEN.legal[0].source } } : l));
  assert.deepEqual(F.givenProblems(fixed, d), []);
  const r = await run(d, [ans(clone(SEED)), ans(fixed)]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-GIVEN[^\n]*broker/);
});

test('F-GIVEN and F-ORDER need nothing from a digest with no given facts and no orders (old behaviour)', () => {
  assert.deepEqual(F.givenProblems(clone(SEED), clone(BASE)), []);
  assert.deepEqual(F.orderProblems(clone(SEED), clone(BASE)), []);
});

test('4 the playbook binds orders, uses given facts, limits a side audience and fixes the prose and faq rule', () => {
  const pb = fs.readFileSync(path.join(HERE, '..', 'feeder', 'playbook.md'), 'utf8');
  for (const re of [/orders bind above every other rule/i, /provenance\.orders/, /\{"id": "O1", "kept"/,
    /given[^\n]*(never|not)[^\n]*missing|never[^\n]*mark[^\n]*given[^\n]*missing/i,
    /side audience[^\n]*at most the pages the orders allow/i, /never a per-area family|never gets a per-area family/i,
    /exactly one prose section/i, /faq section with[^\n]*items[^\n]*empty[^\n]*question/i]) assert.match(pb, re);
});

async function mutant(head, body) {
  const src = fs.readFileSync(path.join(HERE, '..', 'feeder', 'feed.mjs'), 'utf8');
  assert.ok(src.includes(head), 'the patch target exists: ' + head);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-bind-mut-'));
  fs.writeFileSync(path.join(dir, 'feed.mjs'), src.split(head).join(head + body));
  return import(new URL('file:///' + path.join(dir, 'feed.mjs').split('\\').join('/')).href);
}
const FEEDARGS = (digest, plan) => ({ digest, seam: async () => JSON.stringify(plan), validate: () => [], playbook: 'pb', exampleText: '{}' });

test('mutant: F-ORDER gate broken, a plan with no rows passes (the F-ORDER test measures something)', async () => {
  const bad = planWith(undefined); delete bad.provenance.orders;
  const real = await F.feed(FEEDARGS(withOrders(), bad));
  assert.equal(real.ok, false);
  const m = await mutant('export function orderProblems(plan, digest) {', ' return [];');
  const r = await m.feed(FEEDARGS(withOrders(), bad));
  assert.equal(r.ok, true);
});

test('mutant: F-GIVEN gate broken, a given phone left out passes (the F-GIVEN test measures something)', async () => {
  const bad = clone(SEED); delete bad.client.contact.phone;
  const real = await F.feed(FEEDARGS(withGiven(), bad));
  assert.equal(real.ok, false);
  const m = await mutant('export function givenProblems(plan, digest) {', ' return [];');
  const r = await m.feed(FEEDARGS(withGiven(), bad));
  assert.equal(r.ok, true);
});

test('mutant: the orders block dropped from the prompt (the prompt test measures something)', async () => {
  const seen = [];
  const args = { ...FEEDARGS(withOrders(), planWith(KEPT)), seam: async (q) => { seen.push(q.prompt); return JSON.stringify(planWith(KEPT)); } };
  await F.feed(args);
  assert.match(seen[0], /THE ORDERS/);
  const src = fs.readFileSync(path.join(HERE, '..', 'feeder', 'feed.mjs'), 'utf8');
  const target = "orders.length ? 'THE ORDERS";
  assert.ok(src.includes(target), 'the patch target exists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-bind-mut-'));
  fs.writeFileSync(path.join(dir, 'feed.mjs'), src.split(target).join("false ? 'THE ORDERS"));
  const m = await import(new URL('file:///' + path.join(dir, 'feed.mjs').split('\\').join('/')).href);
  const seen2 = [];
  await m.feed({ ...FEEDARGS(withOrders(), planWith(KEPT)), seam: async (q) => { seen2.push(q.prompt); return JSON.stringify(planWith(KEPT)); } });
  assert.doesNotMatch(seen2[0], /THE ORDERS \(/, 'with the block dropped the heading is gone');
});

// Reviewer additions: given keys the plan has no field for, filler kept texts, the retry, the old prompt.
const KEYS = JSON.parse(fs.readFileSync(path.join(FX, 'given-keys.json'), 'utf8'));
const withKeys = (keys) => { const d = clone(BASE); for (const k of keys) d.client[k] = clone(KEYS.client[k]); return d; };

test('5 F-GIVEN: a given key the plan has no field for is never a problem; unused, it is named once in the log', async () => {
  const keys = ['phone', 'address', 'officePhone', 'instagram', 'experience', 'role'];
  assert.deepEqual(F.givenProblems(clone(SEED), withKeys(keys)), [], 'same phone in another format, the address as one line, and keys with no field');
  const r = await run(withKeys(keys), [ans(clone(SEED))]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
  assert.ok(r.plan, 'the plan is written');
  for (const k of ['officePhone', 'experience']) assert.equal(r.log.split('given, not used: ' + k + '\n').length, 2, k + ' named once: ' + r.log);
  for (const k of ['instagram', 'role', 'phone', 'address']) assert.ok(!r.log.includes('given, not used: ' + k + '\n'), k + ' is used in the plan: ' + r.log);
  const none = await run(clone(BASE), [ans(clone(SEED))]);
  assert.ok(!none.log.includes('given, not used'), 'no given facts: no such line');
});

test('5b F-GIVEN: a problem only when the plan marks the key missing, or the schema field is left out or holds another value', () => {
  const other = clone(SEED); other.client.contact.phone.value = '+1-555-010-0999';
  assert.ok(F.givenProblems(other, withKeys(['phone'])).some((x) => x.code === 'F-GIVEN' && /phone/.test(x.path)), 'another value in the field');
  const otherAddr = clone(SEED); otherAddr.client.contact.address.value.street = '9 Gull Lane';
  assert.ok(F.givenProblems(otherAddr, withKeys(['address'])).some((x) => x.code === 'F-GIVEN' && /address/.test(x.path)), 'another address');
  const marked = clone(SEED); marked.client.officePhone = { missing: true, question: 'What is the office phone?' };
  assert.ok(F.givenProblems(marked, withKeys(['officePhone'])).some((x) => x.code === 'F-GIVEN' && /officePhone/.test(x.msg)), 'a key with no field marked missing');
  const markedLine = clone(SEED); markedLine.client.legal.lines.push({ id: 'experience', missing: true, question: 'How long?' });
  assert.ok(F.givenProblems(markedLine, withKeys(['experience'])).some((x) => x.code === 'F-GIVEN' && /experience/.test(x.msg)), 'marked missing as a line');
});

test('6 F-ORDER: a kept text of filler words is refused; kept must name a plan part', () => {
  for (const kept of ['ok', 'done', 'kept', 'Done.', 'ok, kept', 'none planned', 'yes it is kept']) {
    const found = F.orderProblems(planWith([KEPT[0], { id: 'O2', kept }]), withOrders());
    assert.ok(found.some((x) => x.code === 'F-ORDER' && /O2/.test(x.msg)), JSON.stringify(kept) + ' must be refused');
  }
  for (const kept of ['/sell/ leads the header', 'family buy-area', 'the hero of /', 'menus.header', 'legal line broker', 'none planned: a per-area family for the side audience', 'faq section on /buy/']) {
    assert.deepEqual(F.orderProblems(planWith([KEPT[0], { id: 'O2', kept }]), withOrders()), [], JSON.stringify(kept) + ' names a plan part');
  }
});

test('7 the retry: one failing answer then a good one writes the plan; two failing answers write none and exit 1 with the problem lines', async () => {
  const good = await run(withOrders(), [ans(planWith([KEPT[0], { id: 'O2', kept: 'ok' }])), ans(planWith(KEPT))]);
  assert.equal(good.code, 0, good.errs);
  assert.equal(good.calls.length, 2);
  assert.ok(good.plan, 'plan written after the retry');
  assert.deepEqual(good.plan.provenance.orders, KEPT);
  const bad = await run(withOrders(), [ans(planWith([KEPT[0], { id: 'O2', kept: 'ok' }])), ans(planWith([KEPT[0], { id: 'O2', kept: 'done' }]))]);
  assert.equal(bad.code, 1);
  assert.equal(bad.calls.length, 2);
  assert.equal(bad.plan, null, 'no plan written');
  assert.match(bad.errs, /- F-ORDER provenance\.orders: order O2/);
});

test('8 no orders and no given facts: the prompt is the old prompt byte for byte, and the plan is the old plan', async () => {
  const seen = [];
  const digest = clone(BASE); delete digest.orders; delete digest.media; // the old digest had neither key (gather now always writes media: [])
  const r = await F.feed({ digest: { ...clone(BASE), orders: [] }, seam: async (q) => { seen.push(q.prompt); return JSON.stringify(SEED); }, validate: () => [], playbook: 'pb', schemaText: 'S', exampleText: 'E', now: () => new Date('2026-12-13T00:00:00Z') });
  const old = ['THE SCHEMA (JSON Schema of site-plan/1):\nS', 'ONE WORKED EXAMPLE (an invented business; copy the shape, never the words):\nE', 'THE DIGEST (the data you plan from):\n' + JSON.stringify(digest, null, 2), 'Write the plan now. Output ONLY the JSON.'].join('\n\n');
  assert.equal(seen[0], old);
  const want = clone(SEED); want.provenance = { inputs: (digest.inputs || []).map((i) => i.path), model: 'opus', writtenAt: '2026-12-13T00:00:00.000Z' };
  assert.equal(JSON.stringify(r.plan), JSON.stringify(want));
});

test('mutant: the digest part prints the orders key again (test 1b measures something)', async () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'feeder', 'feed.mjs'), 'utf8');
  const target = 'JSON.stringify(digestShown(digest), null, 2)';
  assert.ok(src.includes(target), 'the patch target exists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-bind-mut-'));
  fs.writeFileSync(path.join(dir, 'feed.mjs'), src.split(target).join('JSON.stringify(digest, null, 2)'));
  const m = await import(new URL('file:///' + path.join(dir, 'feed.mjs').split('\\').join('/')).href);
  const prompts = [];
  for (const d of [(() => { const x = clone(BASE); delete x.orders; return x; })(), { ...clone(BASE), orders: [] }]) await m.feed({ ...FEEDARGS(d, clone(SEED)), seam: async (q) => { prompts.push(q.prompt); return JSON.stringify(SEED); } });
  assert.notEqual(prompts[0], prompts[1], 'with the whole digest printed, [] and no key differ');
});
