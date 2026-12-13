// feed.mjs: the digest in, a site plan out, one model call behind an injected seam (never the real one here).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gather } from '../feeder/gather.mjs';
import { main, extractJson, inventedFacts } from '../feeder/feed.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const CLIENT = path.join(HERE, 'fixtures', 'run-marlow', 'client');
const SEED = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8'));
SEED.client.legal.lines.forEach((l) => { if (l.text) l.verbatim = true; }); // F-SPELL: the seed's legal line quotes an official record ("licence"); a line that quotes says so
SEED.pages.forEach((p) => { p.sections = p.sections.filter((s) => s.kind !== 'stats' || (s.items || []).length >= 3); }); // F-HOME: a stats section needs 3 or more items; the seed has one figure, which the planner now puts in the hero
const DIGEST = gather({ run: RUN, client: CLIENT });

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-feed-'));
  const digest = path.join(dir, 'digest.json');
  fs.writeFileSync(digest, JSON.stringify(DIGEST, null, 2));
  return { dir, digest, out: path.join(dir, 'plan.json') };
}
const clone = (o) => JSON.parse(JSON.stringify(o));
function stub(answers) {
  const calls = [];
  const seam = async (req) => { calls.push(req); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === 'function' ? a(req, calls.length) : a; };
  return { seam, calls };
}
async function run(answers, { validate = () => [], extra = [], deps = {} } = {}) {
  const vdeps = validate === 'lazy' ? {} : { validate };
  const s = setup();
  const st = stub(answers);
  const errs = [];
  const code = await main(['--digest', s.digest, '--out', s.out, ...extra], { seam: st.seam, ...vdeps, validatorPath: path.join(s.dir, 'none.mjs'), schemaPath: path.join(s.dir, 'none.json'), err: (m) => errs.push(m), out: () => {}, ...deps });
  return { code, calls: st.calls, errs: errs.join('\n'), plan: fs.existsSync(s.out) ? JSON.parse(fs.readFileSync(s.out, 'utf8')) : null, log: fs.existsSync(s.out + '.log') ? fs.readFileSync(s.out + '.log', 'utf8') : '', s };
}
const good = () => JSON.stringify(SEED);

test('a good answer: one call, plan.json written, log written, provenance set by the program', async () => {
  const r = await run([good()]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
  assert.equal(r.plan.client.slug, 'marlow-finch');
  assert.deepEqual(r.plan.provenance.inputs, DIGEST.inputs.map((i) => i.path));
  assert.equal(r.plan.provenance.model, 'opus');
  assert.match(r.plan.provenance.writtenAt, /^\d{4}-\d\d-\d\dT/);
  assert.match(r.log, /calls: 1/);
  assert.match(r.log, /model: opus/);
  assert.match(r.log, /prompt chars: \d+/);
});

test('the prompt holds the playbook, the example and the digest; the model option passes through', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'schema.json'), '{"title":"SCHEMA-MARKER"}');
  const st = stub([good()]);
  const code = await main(['--digest', s.digest, '--out', s.out, '--model', 'sonnet'], { seam: st.seam, validate: () => [], schemaPath: path.join(s.dir, 'schema.json'), err: () => {}, out: () => {} });
  assert.equal(code, 0);
  const req = st.calls[0];
  assert.equal(req.model, 'sonnet');
  assert.match(req.system, /site-plan\/1/);
  assert.match(req.system, /RHYTHM/);
  assert.ok(req.prompt.includes('SCHEMA-MARKER'), 'the schema text is in the prompt when the file exists');
  assert.ok(req.prompt.includes('"slug": "marlow-finch"'), 'the example plan is in the prompt');
  assert.ok(req.prompt.includes('Marlow Finch Homes') && req.prompt.includes('business.json#phone'), 'the digest is in the prompt');
  const none = await run([good()]);
  assert.ok(!none.calls[0].prompt.includes('SCHEMA-MARKER'));
  assert.equal(none.calls[0].model, 'opus');
});

test('a fenced answer is read', async () => {
  const r = await run(['Here is the plan.\n```json\n' + JSON.stringify(SEED, null, 2) + '\n```\nDone.']);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
  assert.equal(r.plan.schema, 'site-plan/1');
  assert.deepEqual(extractJson('x {"a":1} y'), { value: { a: 1 } });
  assert.equal(extractJson('no json here').problem.code, 'F-JSON');
});

test('a bad answer then a good one: two calls, the second lists the problems', async () => {
  const bad = clone(SEED); bad.client.slug = 'bad';
  const validate = (p) => (p.client.slug === 'bad' ? [{ code: 'P-ROUTE', path: 'menus.header.items[0].href', msg: 'no page /zz/' }] : []);
  const r = await run([JSON.stringify(bad), good()], { validate });
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /P-ROUTE/);
  assert.match(r.calls[1].prompt, /menus\.header\.items\[0\]\.href/);
  assert.equal(r.plan.client.slug, 'marlow-finch');
  assert.match(r.log, /calls: 2/);
  assert.match(r.log, /P-ROUTE/);
});

test('a bad answer twice: exit 1, two calls, never a third, no plan.json', async () => {
  const bad = clone(SEED); bad.client.slug = 'bad';
  const validate = (p) => (p.client.slug === 'bad' ? [{ code: 'P-FORM', path: 'pages[0].form', msg: 'no form nope' }] : []);
  const r = await run([JSON.stringify(bad)], { validate });
  assert.equal(r.code, 1);
  assert.equal(r.calls.length, 2, 'exactly two calls');
  assert.match(r.errs, /P-FORM/);
  assert.equal(r.plan, null);
  assert.match(r.log, /calls: 2/);
});

test('an answer with no JSON is a problem and gets the one retry', async () => {
  const r = await run(['I cannot write a plan.', good()]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-JSON/);
});

test('F-INVENTED: a phone, a licence, an email or an address not in the digest is refused', async () => {
  for (const [label, edit, path_] of [
    ['phone', (p) => { p.client.contact.phone.value = '+1-555-099-9999'; }, 'client.contact.phone.value'],
    ['email', (p) => { p.client.contact.email.value = 'who@nowhere.example'; }, 'client.contact.email.value'],
    ['address', (p) => { p.client.contact.address.value.street = '99 Made Up Road'; }, 'client.contact.address.value.street'],
    ['licence', (p) => { p.client.legal.lines[0].text.value = 'Marlow Finch, OR licence 999999999'; }, 'client.legal.lines[0].text.value'],
  ]) {
    const p = clone(SEED); edit(p);
    const found = inventedFacts(p, DIGEST);
    assert.ok(found.some((x) => x.code === 'F-INVENTED' && x.path === path_), label + ': ' + JSON.stringify(found));
    const r = await run([JSON.stringify(p)]);
    assert.equal(r.code, 1, label);
    assert.equal(r.calls.length, 2, label);
    assert.match(r.errs, /F-INVENTED/);
    assert.equal(r.plan, null);
  }
  const ok = await run([JSON.stringify((() => { const p = clone(SEED); p.client.contact.phone.value = '(555) 010-0142'; return p; })())]);
  assert.equal(ok.code, 0, 'the same number in another format is not an invention: ' + ok.errs);
  const fix = clone(SEED); fix.client.contact.phone.value = '+1-555-099-9999';
  const second = await run([JSON.stringify(fix), good()]);
  assert.equal(second.code, 0);
  assert.match(second.calls[1].prompt, /F-INVENTED/);
});

test('a missing legal line (missing:true with its question) is not an invention', () => {
  assert.deepEqual(inventedFacts(clone(SEED), DIGEST), []);
});

test('mutant: with the invented-fact gate broken an invented phone passes (the F-INVENTED test measures something)', async () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'feeder', 'feed.mjs'), 'utf8');
  const head = 'export function inventedFacts(plan, digest) {';
  assert.ok(src.includes(head), 'the patch target exists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-mut-'));
  fs.writeFileSync(path.join(dir, 'feed.mjs'), src.split(head).join(head + ' return [];'));
  const mod = await import(new URL('file:///' + path.join(dir, 'feed.mjs').split('\\').join('/')).href);
  const p = clone(SEED); p.client.contact.phone.value = '+1-555-099-9999';
  assert.deepEqual(mod.inventedFacts(p, DIGEST), []);
});

test('usage: no --digest or no --out exits 2; a missing digest exits 2', async () => {
  const errs = [];
  const deps = { seam: async () => '', validate: () => [], err: (m) => errs.push(m), out: () => {} };
  assert.equal(await main([], deps), 2);
  assert.equal(await main(['--digest', 'x.json'], deps), 2);
  assert.equal(await main(['--digest', path.join(os.tmpdir(), 'no-such-digest.json'), '--out', path.join(os.tmpdir(), 'p.json')], deps), 2);
});

test('the validator is read lazily; when ../plan/validate.mjs is absent the log says so and the run goes on', async () => {
  const r = await run([good()], { validate: 'lazy' });
  assert.equal(r.code, 0, r.errs);
  assert.match(r.log, /validator: (absent|\S*validate\.mjs)/);
});

test('F-INVENTED: a plain-string phone or legal text (not the fact shape) is checked, never a crash', async () => {
  const p = clone(SEED);
  p.client.contact.phone = '+1-555-099-9999';
  p.client.legal.lines[0].text = 'Marlow Finch, OR licence 999999999';
  const found = inventedFacts(p, DIGEST);
  assert.ok(found.some((x) => x.code === 'F-INVENTED' && x.path === 'client.contact.phone'), JSON.stringify(found));
  assert.ok(found.some((x) => x.code === 'F-INVENTED' && x.path === 'client.legal.lines[0].text'), JSON.stringify(found));
  const r = await run([JSON.stringify(p)]);
  assert.equal(r.code, 1);
  assert.equal(r.calls.length, 2, 'the refusal gets the one retry');
  assert.match(r.errs, /F-INVENTED/);
  assert.doesNotMatch(r.errs, /model call failed/);
});

test('F-INVENTED: a person licence not in the digest is refused (the model may not invent a licence)', () => {
  const p = clone(SEED);
  p.client.people[0].licence.value = 'OR 999999999';
  const found = inventedFacts(p, DIGEST);
  assert.ok(found.some((x) => x.code === 'F-INVENTED' && x.path === 'client.people[0].licence.value'), JSON.stringify(found));
});

test('the playbook carries every rule of the brief (point 4) and the owner words: theme, rhythm, type of service', () => {
  const pb = fs.readFileSync(path.join(HERE, '..', 'feeder', 'playbook.md'), 'utf8');
  for (const re of [/RHYTHM/, /STYLE/, /next step/i, /theme from the business's own colours, faces, photos and tone/i,
    /kind of business|client\.kind/i, /No phrase, no page/, /except contact, legal and notfound/i, /client's own route names/i,
    /family .*only where the phrases show demand for each area/i, /menu from the pages|header menu and the footer from the pages/i,
    /forms from the goal/i, /"default": true, "why"/, /Never leave a value blank/, /"missing": true, "question"/,
    /Never write a review/, /No source, no claim/, /Never write a licence number/, /Never invent a number/i,
    /Output ONLY the JSON of one plan, shape "site-plan\/1"/, /Simplified Technical English/]) assert.match(pb, re);
});
