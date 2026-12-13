// feeder-home: the planner makes a full home page and places the pictures by the plan (F-MEDIA, F-HOME).
// The model is a stand-in behind the seam; no real call. Invented client: Marlow Finch Homes.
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
const FX = path.join(HERE, 'fixtures', 'feeder-home');
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const CLIENT = path.join(HERE, 'fixtures', 'run-marlow', 'client');
const SEED = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8'));
SEED.client.legal.lines.forEach((l) => { if (l.text) l.verbatim = true; }); // F-SPELL: the seed's legal line quotes an official record ("licence"); a line that quotes says so
const BASE = gather({ run: RUN, client: CLIENT });
const MEDIA = JSON.parse(fs.readFileSync(path.join(FX, 'media.json'), 'utf8'));
const HERO = MEDIA[0], PORTRAIT = MEDIA[1];
const PLAYBOOK = fs.readFileSync(path.join(HERE, '..', 'feeder', 'playbook.md'), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const withMedia = (m = MEDIA) => ({ ...clone(BASE), media: clone(m) });
const pic = (row) => ({ src: row.src, alt: row.alt });
const home = (p) => p.pages.find((x) => x.type === 'home');
const about = (p) => p.pages.find((x) => x.type === 'about');
const stat = (n) => ({ kind: 'stats', items: Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: 'figure ' + (i + 1), source: 'fixture' })) });

// a good plan: no thin stats section, the hero picture on the home hero, the portrait on the person and the about hero
function goodPlan() {
  const p = clone(SEED);
  home(p).sections = home(p).sections.filter((s) => s.kind !== 'stats');
  home(p).sections.find((s) => s.kind === 'hero').image = pic(HERO);
  p.client.people[0].image = pic(PORTRAIT);
  about(p).sections.find((s) => s.kind === 'hero').image = pic(PORTRAIT);
  about(p).sections = about(p).sections.filter((s) => s.kind !== 'team');
  return p;
}

function stub(answers) {
  const calls = [];
  const seam = async (req) => { calls.push(req); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === 'function' ? a(req, calls.length) : a; };
  return { seam, calls };
}
async function run(digest, answers, { validate = () => [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-home-'));
  const dg = path.join(dir, 'digest.json'); const out = path.join(dir, 'plan.json');
  fs.writeFileSync(dg, JSON.stringify(digest, null, 2));
  const st = stub(answers); const errs = [];
  const code = await F.main(['--digest', dg, '--out', out], { seam: st.seam, validate, schemaPath: path.join(dir, 'none.json'), err: (m) => errs.push(m), out: () => {} });
  return { code, calls: st.calls, errs: errs.join('\n'), plan: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null, log: fs.existsSync(out + '.log') ? fs.readFileSync(out + '.log', 'utf8') : '' };
}
const ans = (p) => JSON.stringify(p);

test('0 the good plan passes the real validator: an image on a hero and on a person is not refused', async () => {
  assert.deepEqual(await validatePlan(goodPlan()), []);
});

test('1 the playbook has the section THE HOME PAGE AND THE PICTURES with the rules, in order', () => {
  const at = PLAYBOOK.indexOf('THE HOME PAGE AND THE PICTURES');
  assert.ok(at >= 0, 'section heading missing');
  const sec = PLAYBOOK.slice(at);
  const order = ['hero', 'services', 'the person', 'areas', 'guides', 'cta'].map((w) => sec.toLowerCase().indexOf(w));
  assert.ok(order.every((n) => n >= 0) && order.every((n, i) => i === 0 || n > order[i - 1]), 'home sections in order: ' + order);
  for (const need of [/stats/i, /3 or more|three or more/i, /digest\.media/, /"hero"/, /"portrait"/, /client\.people\[0\]\.image/, /one-person/i, /never invent|never invented/i, /cards/, /F-MEDIA/, /F-HOME/])
    assert.match(sec, need);
});

test('2 the media list shows under its own heading, only when it is not empty; the digest part never prints the media key', async () => {
  const r = await run(withMedia(), [ans(goodPlan())]);
  assert.equal(r.code, 0, r.errs);
  const pr = r.calls[0].prompt;
  const at = pr.indexOf('THE MEDIA');
  assert.ok(at >= 0, 'no THE MEDIA heading');
  const block = pr.slice(at, pr.indexOf('THE DIGEST'));
  for (const m of MEDIA) assert.ok(block.includes(m.src) && block.includes(m.alt) && block.includes(m.role), 'row missing: ' + m.src);
  assert.ok(!pr.slice(pr.indexOf('THE DIGEST')).includes('"media"'), 'the digest part holds no media key');
});

test('2b no media (no key, [] or the digest gather writes): no heading, the same prompt byte for byte, no media rule on the plan', async () => {
  const noKey = clone(BASE); delete noKey.media;
  const a = await run(noKey, [ans(clone(SEED))]);
  const b = await run({ ...clone(BASE), media: [] }, [ans(clone(SEED))]);
  const c = await run(clone(BASE), [ans(clone(SEED))]);
  assert.ok(!a.calls[0].prompt.includes('THE MEDIA') && !b.calls[0].prompt.includes('THE MEDIA'));
  assert.ok(a.calls[0].prompt === b.calls[0].prompt, 'no key and [] give the same prompt');
  assert.ok(a.calls[0].prompt === c.calls[0].prompt, 'the digest gather writes gives the same prompt');
  assert.ok(!b.calls[0].prompt.includes('"media"'));
});

test('3 F-MEDIA: a picture that is not in digest.media goes back once, with the rule named', async () => {
  const bad = goodPlan(); home(bad).sections[0].image = { src: '/media/invented.jpg', alt: 'A picture nobody gave' };
  const r = await run(withMedia(), [ans(bad), ans(goodPlan())]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-MEDIA[^\n]*\/media\/invented\.jpg/);
  assert.match(r.log, /F-MEDIA/);
  const twice = await run(withMedia(), [ans(bad)]);
  assert.equal(twice.code, 1); assert.equal(twice.calls.length, 2); assert.equal(twice.plan, null);
  assert.match(twice.errs, /F-MEDIA/);
});

test('3b F-MEDIA walks the whole plan: a card, a team item and a family section picture are checked too', async () => {
  const spots = [
    (p) => { home(p).sections.push({ kind: 'cards', items: [{ title: 't', text: 'x', href: '/', image: { src: '/media/x.jpg', alt: 'x' } }] }); },
    (p) => { about(p).sections.push({ kind: 'team', items: [{ name: 'n', role: 'r', image: { src: '/media/y.jpg', alt: 'y' } }] }); },
    (p) => { p.families[0].sections.find((s) => s.kind === 'hero').image = { src: '/media/z.jpg', alt: 'z' }; },
  ];
  for (const [i, spot] of spots.entries()) {
    const bad = goodPlan(); spot(bad);
    const r = await run(withMedia(), [ans(bad), ans(goodPlan())]);
    assert.equal(r.calls.length, 2, 'spot ' + i);
    assert.match(r.calls[1].prompt, /F-MEDIA/, 'spot ' + i);
  }
});

test('3c F-MEDIA: the alt must be the row\'s alt, copied', async () => {
  const bad = goodPlan(); home(bad).sections[0].image = { src: HERO.src, alt: 'Another sentence about the same picture' };
  const r = await run(withMedia(), [ans(bad), ans(goodPlan())]);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-MEDIA[^\n]*alt/);
});

test('3d F-MEDIA: a hero row and a home hero with no image is a problem; a portrait row and a person with no image is a problem', async () => {
  const noHero = goodPlan(); delete home(noHero).sections[0].image;
  const a = await run(withMedia(), [ans(noHero), ans(goodPlan())]);
  assert.equal(a.calls.length, 2);
  assert.match(a.calls[1].prompt, /F-MEDIA[^\n]*hero/i);
  const noFace = goodPlan(); delete noFace.client.people[0].image;
  const b = await run(withMedia(), [ans(noFace), ans(goodPlan())]);
  assert.equal(b.calls.length, 2);
  assert.match(b.calls[1].prompt, /F-MEDIA[^\n]*client\.people\[0\]/);
  // no such row: no such demand
  const onlyOther = withMedia([MEDIA[3]]);
  const bare = goodPlan(); delete home(bare).sections[0].image; delete bare.client.people[0].image; delete about(bare).sections[0].image;
  const c = await run(onlyOther, [ans(bare)]);
  assert.equal(c.code, 0, c.errs); assert.equal(c.calls.length, 1);
});

test('3e with no digest.media the check needs nothing: a plan with any picture passes at once', async () => {
  const p = goodPlan(); home(p).sections[0].image = { src: '/media/anything.jpg', alt: 'whatever' };
  const r = await run(clone(BASE), [ans(p)]);
  assert.equal(r.code, 0, r.errs); assert.equal(r.calls.length, 1);
  const e = await run({ ...clone(BASE), media: [] }, [ans(p)]);
  assert.equal(e.code, 0, e.errs); assert.equal(e.calls.length, 1);
});

test('4 F-HOME: a stats section with fewer than 3 items, anywhere, goes back once', async () => {
  for (const n of [0, 1, 2]) {
    const bad = goodPlan(); home(bad).sections.splice(1, 0, stat(n));
    const r = await run(clone(BASE), [ans(bad), ans(goodPlan())]);
    assert.equal(r.code, 0, n + ': ' + r.errs);
    assert.equal(r.calls.length, 2, 'items ' + n);
    assert.match(r.calls[1].prompt, /F-HOME[^\n]*hero or the person's line/, 'items ' + n);
  }
  const inFamily = goodPlan(); inFamily.families[0].sections.push(stat(1));
  const f = await run(clone(BASE), [ans(inFamily), ans(goodPlan())]);
  assert.equal(f.calls.length, 2);
  const fine = goodPlan(); home(fine).sections.splice(1, 0, stat(3));
  const ok = await run(clone(BASE), [ans(fine)]);
  assert.equal(ok.code, 0, ok.errs); assert.equal(ok.calls.length, 1);
  const twice = await run(clone(BASE), [ans(inFamily)]);
  assert.equal(twice.code, 1); assert.match(twice.errs, /F-HOME/);
});

// The rows exactly as FEEDER-MEDIA's readMedia (feeder/gather.mjs) writes them for a folder with credits.json:
// sorted by file, alt trimmed, an area picture under areas/<slug>.<ext> with role "area" and area: <slug>.
const GATHERED = [
  { file: 'areas/alder-bay.jpg', src: '/media/areas/alder-bay.jpg', alt: 'The harbour at Alder Bay', role: 'area', area: 'alder-bay' },
  { file: 'desk.jpg', src: '/media/desk.jpg', alt: 'A desk with keys and a map', role: 'other' },
  { file: 'hero.jpg', src: '/media/hero.jpg', alt: 'Houses above the bay at Alder Bay', role: 'hero' },
  { file: 'portrait.jpg', src: '/media/portrait.jpg', alt: 'Marlow Finch at the office door', role: 'portrait' },
];

test('5 a digest.media in the shape gather writes passes F-MEDIA when the plan places its pictures', async () => {
  const d = { ...clone(BASE), media: clone(GATHERED) };
  const p = goodPlan();
  home(p).sections[0].image = pic(GATHERED[2]);
  p.client.people[0].image = pic(GATHERED[3]);
  about(p).sections.find((s) => s.kind === 'hero').image = pic(GATHERED[3]);
  assert.deepEqual(F.mediaProblems(p, d), []);
  const r = await run(d, [ans(p)]);
  assert.equal(r.code, 0, r.errs); assert.equal(r.calls.length, 1);
  assert.match(r.calls[0].prompt, /- area \(alder-bay\): src \/media\/areas\/alder-bay\.jpg/);
});

test('6 F-HOME does not fire on a stats section with 3 items, and fires on 2', () => {
  const p = goodPlan(); home(p).sections.splice(1, 0, stat(3));
  assert.deepEqual(F.homeProblems(p), []);
  const q = goodPlan(); home(q).sections.splice(1, 0, stat(2));
  assert.equal(F.homeProblems(q).length, 1);
  assert.equal(F.homeProblems(q)[0].code, 'F-HOME');
});
