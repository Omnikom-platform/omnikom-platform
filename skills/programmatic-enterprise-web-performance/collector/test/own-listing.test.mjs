// own-listing.test.mjs -- OWN-RANK: a listing is the client only when its NAME and a SECOND FACT of the client's record agree (phone, address,
// website or place id); one side alone is "not sure"; the town of a row comes from the search itself. Fakes only, invented names.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/own-listing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import * as stream from '../src/stream-collect.mjs';
import { googleLocalUrl } from '../src/google-local.mjs';
import { def } from '../../scripts/import-local-rank.mjs';
import { writeLocalCaptures } from '../src/collect-to-captures.mjs';

const { collectLocal, collectLocalBing } = stream;
// nameKey is the old first-word key: nothing may read it
const CLIENT = { nameKey: 'Pine', names: ['Pine Street Plumbing'], phone: '+1 512 555 0101', addresses: ['100 Pine Street, Austin, TX 78701'], domain: 'pine.example', placeId: 'place-pine' };
const LK = [{ query: 'plumber Austin TX', location: 'Austin, TX', lat: 30.2672, lng: -97.7431 }];
const OTHER = { rank: 1, name: 'Pine Valley Roofing', rating: 3.1, reviews: 4, phone: '+1 512 555 0999', website: 'https://pinevalley.example/', address: '9 Oak St, Austin, TX 78702', placeId: 'place-other' };
const google = async (rows, client = CLIENT) => (await collectLocal(LK, client, { gapMs: 0, googleFn: async () => rows.map((r, i) => ({ ...r, rank: i + 1 })) }))[0];
const bing = async (businesses, client = CLIENT) => (await collectLocalBing(LK, client, { gapMs: 0, bingFn: async () => ({ businesses }) }))[0];

test('O1 another firm with the same first word is not the client (Google and Bing)', async () => {
  for (const read of [google, bing]) {
    const alone = await read([OTHER]);
    assert.equal(alone.myRank, null); assert.equal(alone.own, null); assert.equal(alone.notSure, undefined);
    const second = await read([OTHER, { name: 'Pine Street Plumbing', phone: CLIENT.phone, address: CLIENT.addresses[0] }]);
    assert.equal(second.myRank, 2, JSON.stringify(second));
  }
});

test('O2 the name and one second fact: each of phone, address, website, place id is the client and the row says which', async () => {
  const facts = { phone: { phone: '(512) 555-0101' }, address: { address: '100 Pine St, Austin, TX 78701' }, website: { website: 'http://www.pine.example/contact' }, 'place id': { placeId: 'place-pine' } };
  for (const [by, fact] of Object.entries(facts)) {
    const row = await google([OTHER, { name: 'Pine Street Plumbing - Tracy office, LLC', ...fact }]);
    assert.equal(row.myRank, 2, by + ' ' + JSON.stringify(row));
    assert.deepEqual(row.own, { name: 'Pine Street Plumbing - Tracy office, LLC', by: ['name', by] });
  }
  const b = await bing([{ name: 'Pine Street Plumbing', address: '100 Pine St, Austin, TX' }]);
  assert.equal(b.myRank, 1); assert.deepEqual(b.own.by, ['name', 'address']);
});

test('O3 one side only is "not sure": the name alone, or a second fact under another name', async () => {
  for (const [listing, by] of [[{ name: 'Pine Street Plumbing', phone: '+1 737 222 3333' }, ['name']], [{ name: 'Oak Pipes', phone: CLIENT.phone }, ['phone']], [{ name: 'Oak Pipes', website: 'https://pine.example/' }, ['website']], [{ name: 'Oak Pipes', phone: CLIENT.phone, website: 'https://pine.example/' }, ['phone', 'website']]]) {
    const row = await google([OTHER, listing]);
    assert.equal(row.myRank, null, JSON.stringify(row)); assert.equal(row.own, null);
    assert.deepEqual(row.notSure, { name: listing.name, by });
  }
  const full = await google([{ name: 'Pine Street Plumbing' }, { name: 'Pine Street Plumbing', phone: CLIENT.phone }]);
  assert.equal(full.myRank, 2, 'a full match below a name-only one is the client'); assert.equal(full.notSure, undefined);
});

test('O4 Bing and a client without an address in the record: "not sure", and the row says why', async () => {
  const row = await bing([{ name: 'Pine Street Plumbing', address: '100 Pine St, Austin' }], { ...CLIENT, addresses: [] });
  assert.equal(row.myRank, null); assert.equal(row.own, null);
  assert.deepEqual(row.notSure.by, ['name']);
  assert.match(row.notSure.why, /no address/);
});

test('O5 near facts do not agree: same last 7 digits in another area code, a host that only holds the domain, another town', async () => {
  for (const fact of [{ phone: '+1 737 555 0101' }, { website: 'https://alpine.example/' }, { address: '100 Pine St, Dallas, TX 75201' }, { address: '100 Pine St, Dallas, TX' }, { address: '101 Pine St, Austin, TX 78701' }]) {
    const row = await google([{ name: 'Pine Street Plumbing', ...fact }]);
    assert.equal(row.myRank, null, JSON.stringify(fact)); assert.deepEqual(row.notSure.by, ['name'], JSON.stringify(fact));
  }
});

test('O6 the town comes from the search itself: without one it is null, and there is no table of towns', async () => {
  const bare = [{ query: 'plumber near me', lat: 30.2672, lng: -97.7431 }];
  const g = await collectLocal(bare, CLIENT, { gapMs: 0, googleFn: async () => [] });
  const b = await collectLocalBing(bare, CLIENT, { gapMs: 0, bingFn: async () => ({ businesses: [] }) });
  const blocked = await collectLocal([{ query: 'plumber near me' }], CLIENT, { gapMs: 0 });
  assert.deepEqual([g[0].city, b[0].city, blocked[0].city], [null, null, null]);
  assert.equal(stream.geoFor, undefined);
  assert.doesNotMatch(fs.readFileSync(new URL('../src/stream-collect.mjs', import.meta.url), 'utf8'), /['"][a-z ]+, [a-z]{2}['"]\s*:/i);
});

test('O7 the client facts: the profile, plus the addresses and declared aliases of the run folder business.json', async () => {
  const { clientFacts, ownListing } = await import('../src/own-listing.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  try {
    const profile = { name: 'Pine Street Plumbing', domain: 'pine.example', business: { name: 'Pine Street Plumbing', phone: '512 555 0101' } };
    assert.deepEqual(clientFacts(profile, dir).addresses, []);   // no business.json: no address is made up
    fs.writeFileSync(path.join(dir, 'business.json'), JSON.stringify({ aliases: ['PSP Rooter'], locations: [{ name: 'Austin, TX', address: '100 Pine St, Austin, TX' }, { name: 'Elsewhere', address: null }] }));
    const c = clientFacts(profile, dir);
    assert.deepEqual(c, { names: ['Pine Street Plumbing', 'PSP Rooter'], phone: '512 555 0101', addresses: ['100 Pine St, Austin, TX'], domain: 'pine.example', placeId: null, cid: null });
    assert.deepEqual(ownListing([{ name: 'PSP Rooter', phone: '+1 (512) 555-0101' }], c).own, { name: 'PSP Rooter', by: ['name', 'phone'] });
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

// ---- review 1
const agrees = async (mine, theirs) => (await google([{ name: 'Pine Street Plumbing', address: theirs }], { ...CLIENT, addresses: [mine] })).myRank === 1;

test('O8 the same street in another state or another town does not agree, with a full state name, a country, or a zip on one side only', async () => {
  for (const [mine, theirs] of [
    ['100 Main St, Springfield, IL', '100 Main St, Springfield, MO'],
    ['100 Main St, Springfield, IL 62701', '100 Main St, Springfield, MO'],
    ['100 Main St, Springfield, IL', '100 Main St, Springfield, MO 65801'],
    ['100 Main St, Springfield, IL 62701', '100 Main St, Springfield'],
    ['100 Main St, Springfield', '100 Main St, Springfield'],
    ['100 Main St, Dallas, Texas', '100 Main St, Austin, Texas'],
    ['100 Main St, Dallas, Texas, United States', '100 Main St, Austin, Texas, United States'],
    ['100 Main St, Austin, TX 78701', '100 Main St, Dallas, TX 78701'],
    ['100 Main St, Austin, TX 78701', '100 Main St, Austin, OK 78701'],
    ['100 Main St, Austin, TX 78701', '100 Main St, Austin, TX 78702'],
    ['Main St, Austin, TX 78701', 'Main St, Austin, TX 78701'],
    ['100 Main St Dallas TX 78701', '100 Main St, Austin, TX 78701'],
  ]) assert.equal(await agrees(mine, theirs), false, mine + ' | ' + theirs);
  for (const [mine, theirs] of [
    ['100 Main St, Austin, Texas', '100 Main St, Austin, TX'],
    ['100 Main St, Austin, TX, USA', '100 Main St, Austin, TX 78701, United States'],
    ['100 Main St, Austin, TX 78701', '100 Main St, Austin, TX'],
    ['100 Main St, Suite 4, Austin, Texas 78701', '100 Main St, Austin, TX 78701'],
    ['100 Main St, Austin TX 78701', '100 Main St, Austin, TX 78701'],
    ['100 Main St Ste 4, Austin, TX 78701', '100 Main St, Austin, TX 78701'],
    ['100 Main St Austin, TX 78701', '100 Main St, Austin, TX 78701'],
    ['100 Main St, Austin TX 78701, USA', '100 Main St, Austin, TX 78701'],
  ]) assert.equal(await agrees(mine, theirs), true, mine + ' | ' + theirs);
});

test('O9 an answer with no listing is "not read", never "not found" (Bing NO_OVERLAY and EMPTY, Google [])', async () => {
  const rows = [['bing', await bing([])], ['google', await google([])]];
  for (const status of ['NO_OVERLAY', 'EMPTY']) rows.push(['bing', (await collectLocalBing(LK, CLIENT, { gapMs: 0, bingFn: async () => ({ status, businesses: [] }) }))[0]]);
  for (const [engine, row] of rows) {
    assert.equal(row.myRank, null); assert.match(row.err || '', /^not read: /);
    const out = def.check({ ...row, engine }).row;
    assert.equal(out.status, 'not read', JSON.stringify(row)); assert.equal(out.position, null);
    assert.match(out.reason, /no listings/);
  }
  // a read that failed with its own reason stays "blocked"
  const walled = (await collectLocal(LK, CLIENT, { gapMs: 0, googleFn: async () => { throw new Error('google-local: walled'); } }))[0];
  assert.equal(def.check({ ...walled, engine: 'google' }).row.status, 'blocked');
});

test('O10 the place id comes from existing.businessProfile of the record, as intake writes it (a link or an id)', async () => {
  const { clientFacts, ownListing } = await import('../src/own-listing.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  const facts = (businessProfile) => { fs.writeFileSync(path.join(dir, 'business.json'), JSON.stringify({ existing: { businessProfile } })); return clientFacts({ name: 'Pine Street Plumbing', business: { name: 'Pine Street Plumbing' } }, dir); };
  const by = (ref, listing) => ownListing([{ name: 'Pine Street Plumbing', ...listing }], facts(ref)).own?.by || null;
  try {
    const want = ['name', 'place id'];
    assert.deepEqual(by('ChIJpine-street_1', { placeId: 'ChIJpine-street_1' }), want);
    assert.deepEqual(by('https://www.google.com/maps/search/?api=1&query=x&query_place_id=ChIJpine-street_1', { placeId: 'ChIJpine-street_1' }), want);
    assert.deepEqual(by('https://maps.google.com/?cid=1311768467463790320', { cid: '0x89c25a0000000001:0x123456789abcdef0' }), want);
    assert.deepEqual(by('0x89c25a0000000001:0x123456789abcdef0', { cid: '0x89c25a0000000001:0x123456789abcdef0' }), want);
    for (const [ref, listing] of [['ChIJpine-street_1', { placeId: 'ChIJother' }], ['https://maps.google.com/?cid=1311768467463790320', { cid: '0x1:0x2' }], ['https://evil.example/?cid=1311768467463790320&p=ChIJpine-street_1', { placeId: 'ChIJpine-street_1', cid: '0x89c25a0000000001:0x123456789abcdef0' }], [null, {}]]) assert.equal(by(ref, listing), null, String(ref));
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('O13 both addresses known and their states differ: "not sure", whatever else agrees', async () => {
  const name = 'Pine Street Plumbing', away = '100 Pine St, Portland, OR 97201';
  for (const [by, fact] of [['phone', { phone: CLIENT.phone }], ['website', { website: 'https://pine.example/' }], ['place id', { placeId: 'place-pine' }]]) {
    const row = await google([{ name, address: away, ...fact }]);
    assert.equal(row.myRank, null, by + ' ' + JSON.stringify(row)); assert.equal(row.own, null);
    assert.deepEqual(row.notSure, { name, by: ['name', by], why: 'the listing is in another state' });
    assert.match(def.check({ ...row, engine: 'google' }).row.reason, /the listing is in another state/);
  }
  const same = { name, phone: CLIENT.phone };
  // one side without an address: nothing contradicts, the phone still agrees
  assert.equal((await google([same])).myRank, 1);
  assert.equal((await google([{ ...same, address: away }], { ...CLIENT, addresses: [] })).myRank, 1);
  // a street that ends in NE or CT is no state, and D.C. is DC
  for (const [mine, theirs] of [['100 Main St NE', '100 Main St NE, Atlanta, GA 30303'], ['100 OAK CT', '100 Oak Ct, Austin, TX 78701'], ['100 K St, Washington, DC 20001', '100 K St, Washington, D.C. 20001']])
    assert.equal((await google([{ ...same, address: theirs }], { ...CLIENT, addresses: [mine] })).myRank, 1, mine + ' | ' + theirs);
  // a client with an address in that state too is not contradicted, and a listing further down in the client's state is still found
  assert.equal((await google([{ ...same, address: away }], { ...CLIENT, addresses: [...CLIENT.addresses, '5 Oak Ave, Portland, Oregon'] })).myRank, 1);
  assert.equal((await google([{ ...same, address: away }, { ...same, address: CLIENT.addresses[0] }])).myRank, 2);
});

test('O14 two points of one search are two reads: every row holds its point and the fields the report asks, one file per engine, search and point', async () => {
  const two = [LK[0], { ...LK[0], lat: 30.4, lng: -97.7 }], mine = { name: 'Pine Street Plumbing', phone: CLIENT.phone, address: CLIENT.addresses[0] };
  const data = {
    local: await collectLocal(two, CLIENT, { gapMs: 0, googleFn: async () => [{ ...mine, rank: 1 }] }),
    bingLocal: await collectLocalBing(two, CLIENT, { gapMs: 0, bingFn: async () => ({ businesses: [mine] }) }),
  };
  const [blocked] = await collectLocal([{ query: 'plumber near me' }], CLIENT, { gapMs: 0 });
  assert.deepEqual([blocked.lat, blocked.lng], [null, null]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-')), rank = path.join(dir, 'captures', 'local', 'rank');
  try {
    const snapshot = { at: new Date().toISOString(), data };
    writeLocalCaptures(snapshot, dir); writeLocalCaptures(snapshot, dir);   // the same point read again replaces its own file
    const files = fs.readdirSync(rank).sort();
    assert.equal(files.length, 4, files.join(' '));
    const rows = files.map((f) => JSON.parse(fs.readFileSync(path.join(rank, f), 'utf8')));
    assert.deepEqual(rows.map((r) => [r.engine, r.lat, r.lng]), [['bing', 30.2672, -97.7431], ['bing', 30.4, -97.7], ['google', 30.2672, -97.7431], ['google', 30.4, -97.7]]);
    for (const r of rows) {
      for (const k of ['lat', 'lng', 'city', 'capturedAt', 'query', 'engine', 'myRank', 'err', 'own']) assert.ok(k in r, r.engine + ' row has ' + k);
      assert.equal(r.city, 'Austin, TX'); assert.deepEqual(Object.keys(r.own), ['name', 'by']);
      const out = def.check(r).row;
      assert.deepEqual([out.lat, out.lng, out.position], [r.lat, r.lng, 1], JSON.stringify(out));
    }
    // two phrases with the same first 64 characters, or that differ in signs only, are two files at the same point
    const long = 'how much does it cost to replace a broken water heater in an old house ', dir2 = path.join(dir, 'names'), rank2 = path.join(dir2, 'captures', 'local', 'rank');
    const phrases = [long + 'today', long + 'with gas', 'c++ repair', 'c repair', 'a-b', 'a b', 'ñ', 'é'];
    writeLocalCaptures({ at: snapshot.at, data: { local: phrases.map((query) => ({ ...data.local[0], query })) } }, dir2);
    writeLocalCaptures({ at: snapshot.at, data: { local: [30.26720001, 30.26720002].map((lat) => ({ ...data.local[0], lat })) } }, path.join(dir, 'near'));
    assert.equal(fs.readdirSync(path.join(dir, 'near', 'captures', 'local', 'rank')).length, 2, 'points that differ in far decimals are two files');
    assert.deepEqual(fs.readdirSync(rank2).map((f) => JSON.parse(fs.readFileSync(path.join(rank2, f), 'utf8')).query).sort(), [...phrases].sort());
    // a blocked row without a point keeps the name without one
    writeLocalCaptures({ at: snapshot.at, data: { local: [blocked] } }, dir);
    assert.ok(fs.existsSync(path.join(rank, 'google-plumber-near-me.json')));
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

// The towns are held as hashes so that this file names none of them.
const sha = (s) => createHash('sha256').update(s).digest('hex');
const TOWNS = ["1cacf50ae21285c5820b7ae42f5257f5ea64835f294bcfa8a8f101ec88f11deb","56880ebcf1c20298775e8527751a5359c8960d8b76cf0d010d56f74fdb642aff","8ee3459def4996c3ab2abf99391a94545948eda932737e50ab777b7ef160c9bf"];

test('O11 no real client town in the source files of the collector', async () => {
  const src = new URL('../src/', import.meta.url);
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.mjs') && !n.endsWith('.test.mjs'))) {
    const w = fs.readFileSync(new URL(f, src), 'utf8').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    const hit = w.flatMap((x, i) => [x, x + ' ' + w[i + 1]]).filter((x) => TOWNS.includes(sha(x)));
    assert.equal(hit.length, 0, f + ': ' + hit.length + ' town name(s)');
  }
});

test('O12 the Google local request is the same as before the town names left the template', () => {
  assert.equal(sha(googleLocalUrl('plumber Austin', 30.2672, -97.7431)), '28d45897b912961d68e86e78e9cb2d15a0b44cc8d8e1abc263aab40e6f8a6893');
  assert.equal(sha(googleLocalUrl('roof repair', 47.5, -122.25, { n: 5, alt: 1000 })), 'e99bd9b543bd1e13f7912f1b5506bdadb992a4b208eb4fcd6f42f7c08d67709d');
});
