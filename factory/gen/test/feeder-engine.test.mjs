// gather.mjs reads the run folder of today's audit engine: phrases, position, business keys, definition, competitors (FEEDER-STYLE point 5).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATHER = path.join(HERE, '..', 'feeder', 'gather.mjs');
const RUN = path.join(HERE, 'fixtures', 'run-tessera', 'pewp');
const DRAFT = path.join(HERE, 'fixtures', 'run-tessera-draft', 'pewp');

function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-eng-' + tag + '-')); }
function gather(args, script = GATHER) {
  const out = path.join(tmp('out'), 'digest.json');
  const r = spawnSync(process.execPath, [script, ...args, '--no-snapshot', '--out', out], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  return { status: r.status, stderr: r.stderr, text, digest: text ? JSON.parse(text) : null };
}
const D = gather(['--run', RUN]).digest;

test('phrases.json: every line is a phrase; one text from several engines is ONE phrase with the engines listed; no volume is invented', () => {
  const p = D.phrases.find((x) => x.text === 'teeth cleaning near brindle cove');
  assert.deepEqual([p.volume, p.audience, p.place, p.kind, p.engines], [null, 'Adults who want clear teeth', 'Brindle Cove, WA', 'service', ['google']]);
  assert.equal(p.source, 'phrases.json#lines[3]');
  const peds = D.phrases.find((x) => x.text === 'pediatric dentist quillon heights');
  assert.equal(peds.source, 'phrases.json#lines[4]');
  const same = D.phrases.filter((x) => x.text === 'dentist in quillon heights');
  assert.equal(same.length, 1, 'one phrase, not three');
  assert.deepEqual(same[0].engines, ['google', 'bing', 'chatgpt']);
  assert.equal(same[0].audience, 'Families with young children');
  assert.equal(same[0].volume, 90, 'the demand cluster of targets.json gives the number; phrases.json never does');
  assert.ok(!D.phrases.some((x) => x.text === 'dentist'), 'a dropped phrase is not a phrase');
  assert.equal(D.phrases.length, 4);
  const vols = D.phrases.map((x) => x.volume);
  assert.deepEqual(vols, [90, 30, null, null], 'a phrase with no volume sorts after those with one');
});

test('targets.json clusters keep intent, winningPageType and targetPage on the phrase', () => {
  const p = D.phrases.find((x) => x.text === 'clear aligners cost');
  assert.deepEqual([p.intent, p.winningPageType, p.targetPage], ['price', 'guide', '/aligners/cost/']);
  const q = D.phrases.find((x) => x.text === 'dentist in quillon heights');
  assert.deepEqual([q.intent, q.winningPageType, q.targetPage], ['local', 'service-area', '/dentist/quillon-heights/']);
});

test('the cap keeps at least one phrase of each audience and place pair before it cuts', () => {
  const run = tmp('cap');
  const lines = [];
  for (const [aud, place] of [['aaa', 'Place A'], ['mmm', 'Place M'], ['zzz', 'Place Z']]) for (let i = 0; i < 100; i++) lines.push({ engine: 'google', kind: 'service', phrase: aud + ' phrase number ' + String(i).padStart(3, '0'), audience: aud, place });
  fs.writeFileSync(path.join(run, 'phrases.json'), JSON.stringify({ lines }));
  const r = gather(['--run', run, '--cap', '30000']); // 120 phrases always stay, so the cap is above their size
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Buffer.byteLength(r.text) <= 30000, 'size ' + Buffer.byteLength(r.text));
  assert.ok(r.digest.cut.phrases > 100, JSON.stringify(r.digest.cut));
  for (const aud of ['aaa', 'mmm', 'zzz']) assert.ok(r.digest.phrases.some((p) => p.audience === aud), aud + ' keeps a phrase');
  assert.ok(r.digest.phrases.filter((p) => p.audience === 'zzz').length >= 1);
});

test('position.json: name, type and reach become facts; places and cities add areas; each answer is a fact with its own source in how and confirmed when it has confirmed_at', () => {
  assert.equal(D.client.name.source, 'business.json#name', 'the first reading of a fact stands');
  const only = tmp('pos');
  fs.copyFileSync(path.join(RUN, 'position.json'), path.join(only, 'position.json'));
  const P = gather(['--run', only]).digest;
  assert.deepEqual(P.client.name, { value: 'Tessera Dental', source: 'position.json#name' });
  assert.deepEqual(P.client.positionType, { value: 'practice', source: 'position.json#position.type' });
  assert.deepEqual(P.client.reach, { value: 'city', source: 'position.json#position.reach' });
  assert.deepEqual(P.client.existingSite, { value: 'https://tessera-dental.example/', source: 'position.json#position.site' });
  assert.deepEqual(D.client.states.value, ['WA']);
  assert.deepEqual(D.client.licenceStates.value, ['WA']);
  assert.deepEqual(D.client.yearsOpen, { value: 'since 2011', source: 'position.json#answers[0]', how: 'owner call, 2026-12-01', confirmed: true });
  assert.deepEqual(D.client.parking, { value: 'free lot at the back', source: 'position.json#answers[1]', how: 'intake form' });
  assert.ok(D.areas.some((a) => a.name === 'Harrow Point' && a.region === 'WA' && a.source === 'position.json#position.places[1]'), JSON.stringify(D.areas));
  assert.ok(D.areas.some((a) => a.slug === 'brindle-cove'));
  assert.equal(D.areas.filter((a) => a.slug === 'quillon-heights').length, 1, 'one area per place');
});

test('business.json keys of today: audiences, contact, locations names, prep, position', () => {
  // prep.audiences has rows: digest.audiences comes from them only (the flat list is a sentence split on commas)
  assert.deepEqual(D.audiences.map((a) => [a.value, a.source]), [['Parents of young children', 'business.json#prep.audiences[0]']]);
  assert.deepEqual([D.audiences[0].detail.buy, D.audiences[0].detail.sell], ['a gentle first visit', 'a calm recall plan'], 'the row keeps its other fields');
  assert.deepEqual(D.client.contactName, { value: 'Dr. Ines Calloway', source: 'business.json#contact.name', how: 'intake form, field owner' });
  assert.deepEqual(D.client.phone, { value: '+1-555-010-0177', source: 'business.json#contact.phone', how: 'intake form, field phone' });
  assert.ok(D.areas.some((a) => a.name === 'Quillon Heights' && a.region === 'WA' && a.source === 'business.json#locations[0].name'), JSON.stringify(D.areas));
  assert.deepEqual(D.services.map((s) => [s.name, s.source]), [['Teeth cleaning', 'business.json#prep.services[0]'], ['Clear aligners', 'business.json#prep.services[1]']]);
  assert.deepEqual(D.client.company, { value: 'Tessera Dental Group', source: 'business.json#prep.company' });
  assert.deepEqual(D.client.vocabulary.value, ['dentist', 'teeth cleaning']);
  assert.equal(D.client.notOffer.value, 'not an orthodontic hospital');
  assert.deepEqual(D.client.positionType, { value: 'single-location practice', source: 'business.json#position.type' });
  assert.deepEqual(D.client.reach, { value: 'local', source: 'business.json#position.reach' });
});

test('business.draft.json is read only when business.json is absent, and every value from it says draft: true', () => {
  assert.ok(!gather(['--run', RUN]).text.includes('DRAFT-ONLY-MARKER-14'), 'with business.json present the draft is not read');
  const r = gather(['--run', DRAFT]);
  assert.equal(r.status, 0, r.stderr);
  const d = r.digest;
  assert.ok(d.absent.includes('business.json'), 'business.json is still said to be absent');
  assert.ok(d.inputs.some((i) => i.path === 'business.draft.json'));
  assert.deepEqual([d.client.name.draft, d.client.name.source, d.client.phone.draft], [true, 'business.draft.json#name', true]);
  assert.deepEqual(d.services.map((s) => [s.name, s.draft, s.source]), [['Teeth cleaning', true, 'business.draft.json#services[0]']]);
  assert.ok(d.areas.length >= 2 && d.areas.every((a) => a.draft === true && /^business\.draft\.json#/.test(a.source)), JSON.stringify(d.areas));
  assert.deepEqual(d.audiences.map((a) => [a.value, a.draft]), [['Families', true]]);
  assert.ok(d.rivals.every((x) => x.draft === true));
});

test('business-definition.md: the bullet lines become notes with their line number', () => {
  const n = D.notes.filter((x) => /^business-definition\.md#L/.test(x.source));
  assert.deepEqual(n.map((x) => [x.source, x.text]), [
    ['business-definition.md#L3', 'Family practice with one clinic and four chairs.'],
    ['business-definition.md#L4', 'Does not offer sedation.'],
    ['business-definition.md#L6', 'Open on Saturdays by appointment.'],
  ]);
  assert.ok(D.inputs.some((i) => i.path === 'business-definition.md'));
});

test('competitors-checked and competitors-proposed: rivals with kind, closeness and state; marketplaces apart', () => {
  const by = (dom) => D.rivals.find((x) => x.domain === dom);
  const b = by('brambledental.example');
  assert.deepEqual([b.name, b.kind, b.closeness, b.platform, b.state, b.stateReason, b.evidenceUrl, b.note], ['Bramble Dental', 'local-practice', 'direct', 'wordpress', 'checked', 'opened and read', 'https://brambledental.example/about', 'same town']);
  assert.equal(b.source, 'research/competitors-checked.json#rows[0]');
  assert.equal(D.rivals.filter((x) => x.domain === 'brambledental.example').length, 1, 'one rival, two files');
  assert.deepEqual([by('fensmiles.example').kind, by('fensmiles.example').closeness], ['chain', 'adjacent']);
  const o = by('oakrow.example');
  assert.deepEqual([o.state, o.stateReason, o.source], ['proposed', 'not yet opened', 'research/competitors-proposed.json#rows[1]']);
  assert.deepEqual(D.marketplaces.map((m) => [m.value, m.source]), [['tooth-finder.example', 'research/competitors-proposed.json#marketplaces[0]'], ['smiledirectory.example', 'research/competitors-proposed.json#marketplaces[1]']]);
  assert.equal(D.marketplaces[1].name, 'Smile Directory');
  assert.ok(!D.rivals.some((x) => /tooth-finder|smiledirectory/.test(x.domain)), 'a marketplace is not a rival');
  assert.ok(!D.ignored.some((f) => /competitors-(checked|proposed)/.test(f)), 'both files are read, not ignored');
});

test('each new file is optional: an absent or broken one is skipped, never a throw; every new value has a source', () => {
  const run = tmp('thin');
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Thin Co', audiences: [], contact: { name: { value: '' } }, prep: {} }));
  fs.writeFileSync(path.join(run, 'phrases.json'), '{not json');
  fs.writeFileSync(path.join(run, 'position.json'), JSON.stringify({ position: null, answers: 'none' }));
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([r.digest.audiences, r.digest.marketplaces, r.digest.phrases], [[], [], []]);
  assert.ok(r.digest.unreadable.some((u) => u.path === 'phrases.json'));
  for (const k of ['phrases', 'rivals', 'areas', 'services', 'audiences', 'marketplaces', 'notes']) for (const x of D[k]) assert.match(String(x.source || ''), /^[\w./-]+(#.+)?$/, k + ': ' + JSON.stringify(x));
});

test('flat audiences are used only when prep.audiences has no rows; an area name in them is dropped and named in ignored', () => {
  const run = tmp('aud');
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Flat Co', audiences: ['First buyers', 'Quillon Heights', 'quillon heights, wa', 'a mentor'], locations: [{ name: 'Quillon Heights, WA' }], prep: { audiences: [] } }));
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.digest.audiences.map((a) => [a.value, a.source]), [['First buyers', 'business.json#audiences[0]'], ['a mentor', 'business.json#audiences[3]']]);
  for (const i of [1, 2]) assert.ok(r.digest.ignored.some((x) => String(x).startsWith('business.json#audiences[' + i + ']') && /area name/.test(x)), JSON.stringify(r.digest.ignored));
});

test('the playbook tells the planner how to use the snapshot, the template marks and the audiences', () => {
  const pb = fs.readFileSync(path.join(HERE, '..', 'feeder', 'playbook.md'), 'utf8');
  for (const re of [/PALETTE from brand\.colours/, /4\.5:1/, /FACES from brand\.fonts/, /open licence/, /brokerage template: FILE/, /client's own: FILE/,
    /style\.direction\.signature/, /digest\.menu/, /digest\.snapshot/, /route names[^\n]*still serves the offer/, /names the phrase it targets and the audience it serves/, /"marketplaces"/, /"draft": true/, /default: the nearest open face|nearest open face/,
    /digest\.services is empty/, /derived/, /never leave the site without service pages/, /\/\{service\}\/\{area\}\//, /every area in digest\.areas/i, /area from the client's own list/, /\/privacy\/ and \/terms\//]) assert.match(pb, re);
});

test('mutants: each rule above goes red when its line is broken (the tests measure something)', () => {
  const src = fs.readFileSync(GATHER, 'utf8');
  const dir = tmp('mut');
  const mutate = (name, from, to) => {
    assert.ok(src.includes(from), 'the patch target exists: ' + name);
    const f = path.join(dir, name + '.mjs');
    fs.writeFileSync(f, src.split(from).join(to));
    return f;
  };
  // 1. the draft is read only when business.json is absent
  const m1 = mutate('draft', "if (bres.absent) {", "if (true) {");
  assert.ok(gather(['--run', RUN], m1).text.includes('DRAFT-ONLY-MARKER-14'), 'broken: the draft is read beside business.json');
  // 2. one text from several engines is one phrase
  const m2 = mutate('dedupe', "const have = phraseIdx.get(k);", "const have = undefined;");
  assert.equal(gather(['--run', RUN], m2).digest.phrases.filter((x) => x.text === 'dentist in quillon heights').length, 4, 'broken: the same text four times (target cluster and three engines)');
  // 3. confirmed only with confirmed_at
  const m3 = mutate('confirmed', "if (x.confirmed_at) extra.confirmed = true;", "extra.confirmed = true;");
  assert.equal(gather(['--run', RUN], m3).digest.client.parking.confirmed, true, 'broken: an unconfirmed answer reads as confirmed');
  // 4. the cap keeps one phrase per audience and place pair
  const m4 = mutate('pairs', "const cutable = d.phrases.filter((p) => !kept.has(p));", "const cutable = d.phrases;");
  const run = tmp('cap4');
  const lines = [];
  for (const [aud, place] of [['aaa', 'Place A'], ['mmm', 'Place M'], ['zzz', 'Place Z']]) for (let i = 0; i < 100; i++) lines.push({ engine: 'google', kind: 'service', phrase: aud + ' phrase number ' + String(i).padStart(3, '0'), audience: aud, place });
  fs.writeFileSync(path.join(run, 'phrases.json'), JSON.stringify({ lines }));
  const broken = gather(['--run', run, '--cap', '30000'], m4).digest;
  assert.ok(!broken.phrases.some((p) => p.audience === 'zzz'), 'broken: a whole audience is cut');
});
