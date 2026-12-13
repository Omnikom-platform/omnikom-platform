// CORE-SPELL: the core's own fixed words follow the client's country (a US client gets US spelling; any other plan is byte-equal to before).
// Invented client "Marlow Finch Homes" (look3 fixture). Node built-ins only. Run: node --test factory/gen/test/core-spell.test.mjs
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildLook3 } from './look3-fixture.mjs';
import { countryOf, localize } from '../core/lib/spell.mjs';
import { creditsHtml } from '../core/lib/media.mjs';

const read = (p) => readFileSync(p, 'utf8');
const files = (d, base = d, out = []) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) files(p, base, out); else out.push(relative(base, p).split('\\').join('/')); } return out.sort(); };
// the British forms of the brief's list, as whole words with their endings
const BAD = /\b(licences?|licenced|neighbourhoods?|colours?|centres?|favourites?|organis(e|es|ed|ing)|realis(e|es|ed|ing)|enquir(y|ies)|whilst)\b/gi;
const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');

// rebuild the fixture's generator after changing its plan (edit gets the plan object and changes it)
function rebuild(b, edit, name) {
  const f = join(b.gen, 'client', 'site.json'), plan = JSON.parse(read(f));
  edit(plan);
  writeFileSync(f, JSON.stringify(plan, null, 2));
  const out = join(b.work, name);
  const r = spawnSync(process.execPath, [join(b.gen, 'build.mjs'), '--out', out], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, 'build: ' + r.stdout + r.stderr);
  return out;
}
let US, GB, OTHER;
before(() => {
  const fresh = (edit, name) => { const b = buildLook3(); return rebuild(b, edit, name); };
  // the client's own legal line is the client's own words: the same US spelling in all three builds
  const own = (p) => { for (const l of p.client.legal.lines) if (l.text) l.text.value = l.text.value.split('licence').join('license'); };
  US = fresh((p) => { own(p); p.client.country = 'US'; }, 'out-us');
  GB = fresh((p) => { own(p); p.client.country = 'GB'; }, 'out-gb');
  OTHER = fresh((p) => { own(p); delete p.client.country; p.client.legal.privacy = 'standard'; p.client.legal.terms = 'standard'; }, 'out-unknown');
});
const credits = (out) => read(join(out, 'photo-credits', 'index.html'));

test('countryOf: client.country, else privacy or terms ending in "-us", else unknown', () => {
  assert.equal(countryOf({ client: { country: 'US' } }), 'US');
  assert.equal(countryOf({ client: { country: 'usa' } }), 'US');
  assert.equal(countryOf({ client: { country: { value: 'United States', source: 'x' } } }), 'US');
  assert.equal(countryOf({ client: { country: 'gb' } }), 'GB');
  assert.equal(countryOf({ client: { country: 'GB', legal: { privacy: 'standard-us' } } }), 'GB', 'the given country wins');
  assert.equal(countryOf({ client: { legal: { privacy: 'Standard-US' } } }), 'US');
  assert.equal(countryOf({ client: { legal: { terms: 'standard-us' } } }), 'US');
  assert.equal(countryOf({ client: { legal: { privacy: 'standard', terms: 'standard-uk' } } }), undefined);
  assert.equal(countryOf({ client: {} }), undefined);
  assert.equal(countryOf({}), undefined);
  assert.equal(countryOf(null), undefined);
});

test('localize: US plan gets US spelling with the case kept; any other plan gets the text unchanged', () => {
  const us = { client: { country: 'US' } }, gb = { client: { country: 'GB' } };
  assert.equal(localize(us, 'Licence: the licence it is used under'), 'License: the license it is used under');
  assert.equal(localize(us, 'Neighbourhoods, colour, centre, favourite, organise, realised, enquiry, whilst'), 'Neighborhoods, color, center, favorite, organize, realized, inquiry, while');
  assert.equal(localize(gb, 'Licence: the licence it is used under'), 'Licence: the licence it is used under');
  assert.equal(localize({}, 'Licence'), 'Licence');
});

test('creditsHtml: the row label is a parameter; with none it is the old "Licence"', () => {
  const r = { rel: 'a.jpg', title: 'T', author: 'A', licence: 'CC0 1.0', licenceUrl: 'https://example.com/l' };
  assert.match(creditsHtml([r]), /\. Licence: <a href/);
  assert.match(creditsHtml([r], 'License'), /\. License: <a href/);
});

test('US plan: the credits page says "license" in its description and in each row label', () => {
  const h = credits(US);
  assert.match(h, /the license it is used under/);
  assert.match(h, /License: /);
  assert.doesNotMatch(h, /icence/);
});

test('a plan that is not US (GB or unknown): the credits page and the whole build are the same as before', () => {
  for (const out of [GB, OTHER]) {
    const h = credits(out);
    assert.match(h, /the licence it is used under/);
    assert.match(h, /Licence: /);
    assert.equal(credits(US).split('the license it is used under').join('the licence it is used under').split('. License: ').join('. Licence: '), h, 'US page differs from the other only by those two words');
  }
  assert.equal(credits(GB), credits(OTHER));
});

test('US build: no built .html carries a British form of the list outside the client\'s own words', () => {
  const hits = [];
  for (const f of files(US).filter((x) => x.endsWith('.html'))) {
    const m = visible(read(join(US, f))).match(BAD);
    if (m) hits.push(f + ': ' + [...new Set(m)].join(', '));
  }
  assert.deepEqual(hits, []);
  assert.ok(files(US).filter((x) => x.endsWith('.html')).length > 10, 'the build has pages');
});
