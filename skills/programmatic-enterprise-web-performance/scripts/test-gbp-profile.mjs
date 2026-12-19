// GBP-PROFILE (rule (g) of the PROFILE-INPUTS talk): the client's own Business Profile. Offline: made-up businesses, saved fixture
// pages, an injected page reader; no network, no browser, no node_modules. A field not shown or not read is null, never 0, "" or "present".
// Watched-fail: case 1 was seen red on the base writer (hours "present", photosCount 0); --mutants patches a copy of the sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, '..');
const ROOT = process.env.GBP_PROFILE_ROOT || SKILL;   // how the mutant runner points the same cases at a patched copy
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gbp-profile-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });
let seq = 0;
const tmp = () => { const d = path.join(TMP, 'p' + (seq++)); fs.mkdirSync(d, { recursive: true }); return d; };
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const src = (f) => import(pathToFileURL(path.join(ROOT, 'collector', 'src', f)).href);
const script = (f) => import(pathToFileURL(path.join(ROOT, 'scripts', f)).href);
const PROFILE = 'captures/local/profile.json';
const AT = '2026-12-03T10:00:00.000Z';


function cases() {
test('1 an-unread-field-is-null: the writer never puts 0, "" or "present" where nothing was read', async () => {
  const { writeMapsCaptures } = await src('collect-to-captures.mjs');
  const pewp = tmp();
  writeMapsCaptures({ at: AT, data: { mapsProfile: { name: 'Fixture Plumbing', at: AT } } }, pewp);
  const p = json(path.join(pewp, PROFILE));
  for (const k of ['primaryCategory', 'secondaryCategories', 'services', 'address', 'phone', 'website', 'hours', 'description', 'photosCount', 'postsLast90d']) assert.equal(p[k], null, k);
  assert.deepEqual(p.reviews, { count: null, rating: null, lastReviewDate: null, ownerReplyRate: null });
  const { importProfile, auditProfile } = await script('local-profile.mjs');
  const au = auditProfile(importProfile(p), [], { now: new Date(AT) });
  assert.deepEqual(au.findings.map((f) => f.id), [], 'nothing is concluded from unread fields');
});

const FX = path.join(SKILL, 'collector', 'test', 'fixtures');
const fx = (f) => fs.readFileSync(path.join(FX, f), 'utf8');
const BIZ = { name: 'Fixture Plumbing', domain: 'fixtureplumbing.test', locations: [{ name: 'Alder Bay, WA', address: null, serviceArea: ['Alder Bay'] }], existing: {} };
const A = '1001', B = '2002';
const hrefOf = (cid) => '1s0x54900000000000' + (cid === A ? 'a1:0x00000000000003e9' : 'b2:0x00000000000007d2');
// the results list a search of Maps gives when the run holds a given profile id: the one card, by the page's own link
const SYN = '<div role="feed"><a class="hfpxzc" aria-label="Fixture Plumbing" href="https://listing.test/maps/place/x/data=!' + hrefOf(A) + '"></a><span>You\'ve reached the end of the list.</span></div>';
// the injected reader: answers by address from the saved pages and records every ask; nothing reaches a network
function world(biz, pages, over = {}) {
  const pewp = tmp(), asked = [], saved = [];
  put(path.join(pewp, 'business.json'), JSON.stringify({ ...BIZ, ...biz }));
  const read = async (url, o) => {
    asked.push({ url, kind: o.kind, reach: o.reach });
    if (o.kind === 'search' && !pages.search && biz.existing && biz.existing.businessProfile) return { status: 200, url: 'https://listing.test/maps/search/x', html: SYN, tabs: {} };
    const key = o.kind === 'search' ? 'search' : url.includes(hrefOf(B)) ? 'b' : 'a';
    const page = pages[key] ?? pages.any;
    if (!page) throw new Error('no page for ' + key);
    return typeof page === 'string' ? { status: 200, url, html: fx(page) } : { status: page.status ?? 200, url, html: page.file ? fx(page.file) : '', tabs: page.reviews ? { reviews: fx(page.reviews) } : {} };
  };
  const order = [];
  const go = async () => (await src('business-profile.mjs')).captureOwnProfile(pewp, { read: async (u, o) => { order.push('read'); return read(u, o); }, pace: async () => { order.push('pace'); }, saveImage: async (url, file) => { saved.push(url); put(file, 'img'); return true; }, ...over });
  const write = async (r) => { (await src('collect-to-captures.mjs')).writeMapsCaptures({ at: AT, data: { mapsProfile: r } }, pewp); return json(path.join(pewp, PROFILE)); };
  return { pewp, asked, order, saved, go, write };
}
const A_PAGE = { file: 'gbp-place-a.html', reviews: 'gbp-place-a-reviews.html' };
const LINK = { existing: { businessProfile: 'https://www.google.com/maps/place/x/data=!' + hrefOf(A) } };

test('2 the-saved-place-page: every shown field is read, photos carry rights unconfirmed, review text and owner answers apart', async () => {
  const w = world(LINK, { a: A_PAGE }), r = await w.go(), p = await w.write(r);
  assert.equal(p.state, 'read');
  assert.deepEqual([p.name, p.primaryCategory, p.address, p.phone, p.website, p.id], ['Fixture Plumbing LLC', 'Plumber', '14 Cedar Row, Alder Bay, WA 98999', '(206) 555-0142', 'https://www.fixtureplumbing.test/', A]);
  assert.deepEqual(p.hours, [{ day: 'Monday', hours: '8 AM to 5 PM' }, { day: 'Sunday', hours: 'Closed' }]);
  assert.deepEqual(p.categories, ['Plumber']);
  assert.deepEqual([p.reviews.rating, p.reviews.count, p.reviews.ownerReplyRate], [4.7, 3, 2 / 3]);
  assert.deepEqual(p.photos.map((x) => [x.url.split('=')[0].split('/').pop(), x.rights]), [['AF1QipFixtureHero', 'unconfirmed'], ['FixtureVan', 'unconfirmed']]);
  assert.ok(p.photos.every((x) => fs.existsSync(path.join(w.pewp, x.file))), 'the images are in the run folder');
  assert.equal(p.photosCount, null, 'two pictures on the page are no count of the photos');
  assert.deepEqual(p.reviewItems.map((x) => [x.id, x.stars, x.text, x.ownerAnswer && x.ownerAnswer.text]), [['r1', 5, 'Fixed our sink & left it clean.', 'Thank you, glad it holds.'], ['r2', 4, 'Good, a bit late.', null], ['r3', 5, null, 'Thanks!']]);
  assert.deepEqual(p.posts, [{ text: 'Frozen pipe checks this week.', when: 'Dec 1, 2026' }]);
  assert.ok(!JSON.stringify(p).includes('Made Up Person'), 'no reviewer name is kept');
  assert.deepEqual(p.notRead.map((x) => x.field), ['photosCount']);
  assert.ok(fs.readdirSync(path.join(w.pewp, 'captures', 'local', 'profile-pages')).length >= 2, 'the pages stay in the run folder');
  const { importProfile } = await script('local-profile.mjs');
  const i = importProfile(p);
  assert.deepEqual([i.ok, i.hours, i.reviews.count], [true, true, 3]);
});

test('3 limited-view: what is not shown is null and written NOT READ with the price of the next route', async () => {
  const w = world(LINK, { a: 'gbp-place-limited.html' }), p = await w.write(await w.go());
  assert.equal(p.state, 'read');
  assert.deepEqual([p.phone, p.website, p.hours, p.photos, p.photosCount, p.reviews.count, p.reviews.rating, p.reviewItems, p.posts, p.primaryCategory], Array(10).fill(null));
  for (const f of ['reviewText', 'ownerAnswers', 'posts']) {
    const row = p.notRead.find((x) => x.field === f);
    assert.ok(row && row.status === 'NOT READ' && /limited view/.test(row.why) && row.nextRoute && /US\$0/.test(row.price), f);
  }
});

test('4 a-given-link-or-id-is-found-in-a-typed-Maps-search-never-loaded-as-a-link; anything else is never fetched', async () => {
  for (const ref of [LINK.existing.businessProfile, '12345678901234', 'ChIJfixtureFixture']) {
    const w = world({ existing: { businessProfile: ref } }, { any: A_PAGE }), r = await w.go();
    assert.equal(r.state, 'read', ref);
    assert.deepEqual(w.asked.map((x) => x.kind), ['search', 'place'], ref);
    assert.deepEqual(w.asked[0].reach, { engine: 'maps', query: 'Fixture Plumbing Alder Bay, WA' }, ref);
    assert.ok(w.asked.every((x) => !x.url || !/google\.com\/maps/.test(x.url)), 'no built maps link: ' + ref);
  }
  const bad = world({ existing: { businessProfile: 'https://evil.test/maps/place/x' } }, { any: A_PAGE }), r = await bad.go();
  assert.deepEqual([r.state, bad.asked.length], ['blocked', 0]);
  const walled = world(LINK, { a: { file: 'gbp-sorry.html', status: 429 } });
  assert.equal((await walled.go()).state, 'blocked');
});

test('5 one-candidate-is-read, a name alone is none, and none is said only after every search was read', async () => {
  const one = world({ phone: '+1 206 555 0142', locations: [{ name: 'Port Nowhere, OR' }] }, { search: 'gbp-search-two.html', a: A_PAGE, b: 'gbp-place-b.html' });
  const r = await one.go();
  assert.deepEqual([r.state, r.id, r.matchedBy.join()], ['read', A, 'phone,website']);
  assert.equal(one.asked[0].kind, 'search');
  assert.equal(one.asked[0].reach.query, 'Fixture Plumbing Port Nowhere, OR');
  const nameOnly = world({ domain: 'other.test', locations: [{ name: 'Port Nowhere, OR' }] }, { search: 'gbp-search-two.html', a: A_PAGE, b: 'gbp-place-b.html' });
  const n = await nameOnly.go();
  assert.deepEqual([n.state, n.value, n.candidates.length, n.nameOnly.length], ['none', undefined, 0, 2]);
  for (const page of ['gbp-search-rivals.html', 'gbp-search-none.html']) assert.equal((await world({}, { search: page }).go()).state, 'none', page);
  const lic = world({ domain: 'other.test', credentials: { licenseNumber: 'FIXTUPL812QK' }, locations: [{ name: 'Port Nowhere, OR' }] }, { search: 'gbp-search-two.html', a: A_PAGE, b: 'gbp-place-b.html' });
  assert.deepEqual((await lic.go()).matchedBy, ['licence number']);
  const nb = await nameOnly.write(n);
  assert.deepEqual([nb.state, nb.value, nb.name], ['none', null, null]);
});

test('6 a-blocked-or-unread-search-is-never-none', async () => {
  const cases = {
    thrown: {}, walled: { search: { file: 'gbp-sorry.html', status: 429 } }, empty: { search: { status: 200 } },
    unfinished: { search: { file: 'unfinished.html' } },
    listing: { search: 'gbp-search-two.html' },
  };
  for (const [name, pages] of Object.entries(cases)) {
    if (name === 'unfinished') { const w = world({}, {}, { read: async () => ({ status: 200, html: fx('gbp-search-rivals.html').replace(/You've reached the end of the list\./, '') }) }); assert.equal((await w.go()).state, 'blocked', name); continue; }
    const r = await world({}, pages).go();
    assert.equal(r.state, 'blocked', name + ': ' + r.reason);
    assert.ok(r.reason, name);
  }
  const unplaced = world({ locations: [{ name: 'Everywhere' }] }, { search: 'gbp-search-none.html' }), u = await unplaced.go();
  assert.deepEqual([u.state, unplaced.asked.length], ['blocked', 0]);
  // markup the parser does not know is unread, never none: a results list with no readable row, a listing with nothing to check
  const odd = world({}, {}, { read: async () => ({ status: 200, html: '<div role="feed"><div class="new-row">x</div><span>You\'ve reached the end of the list.</span></div>' }) });
  assert.equal((await odd.go()).state, 'blocked', 'no readable row');
  const bare = world({}, {}, { read: async (u, o) => ({ status: 200, url: u, html: o.kind === 'search' ? fx('gbp-search-two.html') : '<h1 class="DUwDvf">Fixture Plumbing</h1>' }) });
  assert.equal((await bare.go()).state, 'blocked', 'nothing to check on the listing');
  const half = world({}, { search: 'gbp-search-two.html', a: A_PAGE });   // one candidate, the other listing unread: it may be a second one
  assert.deepEqual([(await half.go()).state], ['blocked']);
});

test('7 two-candidates-are-ambiguous: value null, all listed, never the first; profile.pick selects one', async () => {
  const pages = { search: 'gbp-search-two.html', a: A_PAGE, b: 'gbp-place-b.html' };
  const w = world({}, pages), r = await w.go(), p = await w.write(r);
  assert.deepEqual([r.state, p.value, p.name, p.phone, p.reviews.count], ['ambiguous', null, null, null, null]);
  assert.deepEqual(p.candidates.map((c) => [c.id, c.name, c.address, c.phone]), [[A, 'Fixture Plumbing LLC', '14 Cedar Row, Alder Bay, WA 98999', '(206) 555-0142'], [B, 'Fixture Plumbing', '9 Quay Street, Alder Bay, WA 98999', '(206) 555-0177']]);
  const picked = await world({ profile: { pick: B } }, pages).go();
  assert.deepEqual([picked.state, picked.id, picked.address, picked.matchedBy[0]], ['read', B, '9 Quay Street, Alder Bay, WA 98999', 'profile.pick']);
  const wrong = await world({ profile: { pick: '777' } }, pages).go();
  assert.deepEqual([wrong.state, /777 is none of the candidates/.test(wrong.reason)], ['ambiguous', true]);
});

test('8 the-importer-concludes-nothing-from-a-profile-that-was-not-read', async () => {
  const { importProfile } = await script('local-profile.mjs');
  for (const state of ['none', 'ambiguous', 'blocked']) {
    const w = world({}, {}), p = await w.write({ state, at: AT, candidates: [], reason: 'because ' + state });
    const i = importProfile(p);
    assert.equal(i.ok, false, state);
    assert.match(i.blocked.reason, new RegExp(state));
  }
});

test('9 a-good-reading-is-never-lost: a blocked try keeps it; a person\'s own file is never replaced', async () => {
  const w = world(LINK, { a: A_PAGE }); await w.write(await w.go());
  const kept = await w.write({ state: 'blocked', at: AT, reason: 'walled' });
  assert.deepEqual([kept.state, kept.phone, kept.blockedTries.length], ['read', '(206) 555-0142', 1]);
  const own = world(LINK, { a: A_PAGE }), mine = { exportedAt: '2026-12-01', location: { title: 'Fixture Plumbing' } };
  put(path.join(own.pewp, PROFILE), JSON.stringify(mine));
  assert.deepEqual(await own.write(await own.go()), mine);
  assert.equal(json(path.join(own.pewp, 'captures', 'local', 'profile.collected.json')).state, 'read');
});

test('10 paced-and-stopped: a pace before every page; after a 429 wall nothing more is asked', async () => {
  const w = world({}, { search: 'gbp-search-two.html', a: A_PAGE, b: 'gbp-place-b.html' }); await w.go();
  assert.deepEqual(w.order, ['pace', 'read', 'pace', 'read', 'pace', 'read']);
  const s = world({ locations: [{ name: 'Alder Bay, WA' }, { name: 'Port Nowhere, OR' }] }, { search: { file: 'gbp-sorry.html', status: 429 } }), r = await s.go();
  assert.deepEqual([r.state, s.asked.length, r.searches.length], ['blocked', 1, 2]);
});

test('11 the-maps-step-writes-the-profile, with no grid plan too', async () => {
  const t = tmp(), dir = path.join(t, 'collector', 'src');
  for (const f of ['collect-maps.mjs', 'collect-to-captures.mjs', 'reading.mjs', 'business-profile.mjs', 'mapsList.mjs', 'profile.mjs', 'rival-reads.mjs']) put(path.join(dir, f), fs.readFileSync(path.join(ROOT, 'collector', 'src', f), 'utf8'));
  fs.cpSync(path.join(ROOT, 'scripts'), path.join(t, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(t, 'schemas'), { recursive: true }); fs.copyFileSync(path.join(SKILL, 'schemas', 'engine-parts.json'), path.join(t, 'schemas', 'engine-parts.json'));   // lib-position.mjs imports ../schemas/engine-parts.json: the copy carries it
  put(path.join(dir, 'net.mjs'), "export const ensureExits = async (e) => ({ live: e, dead: [] }); export const ensureBridge = async () => {}; export const stopBridge = () => {};");
  put(path.join(dir, 'sources-extra.mjs'), "export const mapsGrid = async () => ({ maps: [], note: 'no requests.json' });");
  put(path.join(dir, 'profile-reader.mjs'), "import fs from 'node:fs'; export const readMaps = async (url, o = {}) => ({ status: 200, url: url || 'https://listing.test/maps/search/x', html: o.kind === 'search' ? process.env.GBP_FEED : fs.readFileSync(process.env.GBP_PAGE, 'utf8') }); export const saveImage = async () => false;");
  const pewp = path.join(t, 'pewp');
  put(path.join(pewp, 'business.json'), JSON.stringify({ ...BIZ, ...LINK }));
  const real = path.join(t, 'fast.mjs');
  put(real, "const s = globalThis.setTimeout; globalThis.setTimeout = (fn) => s(fn, 0);");
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(real).href, path.join(dir, 'collect-maps.mjs'), pewp], { encoding: 'utf8', timeout: 30000, env: { ...process.env, GBP_PAGE: path.join(FX, 'gbp-place-a.html'), GBP_FEED: SYN } });
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.equal(json(path.join(pewp, PROFILE)).phone, '(206) 555-0142');
});
test('12 a-read-profile-is-never-replaced-by-a-try-that-read-nothing: blocked, ambiguous and none are kept beside it; a later read replaces', async () => {
  const { importProfile } = await script('local-profile.mjs');
  const w = world(LINK, { a: A_PAGE }); await w.write(await w.go());
  for (const state of ['blocked', 'ambiguous', 'none']) {
    const kept = await w.write({ state, at: AT, candidates: [], reason: 'try ' + state });
    assert.deepEqual([state, kept.state, kept.phone], [state, 'read', '(206) 555-0142']);
    assert.equal(kept.blockedTries.at(-1).blocked.includes(state === 'none' ? 'none' : 'try ' + state), true, state + ': the try is recorded beside the reading');
  }
  const kept = json(path.join(w.pewp, PROFILE));
  assert.equal(kept.blockedTries.length, 3);
  const i = importProfile(kept);
  assert.deepEqual([i.ok, i.phone], [true, '(206) 555-0142'], 'the kept reading is not reported BLOCKED because later tries failed');
  const again = await w.write(await w.go());
  assert.deepEqual([again.state, again.blockedTries], ['read', undefined], 'a later read replaces an earlier read');
});
}

// ---------- watched-fail mutants (--mutants, CI): each patches a copy and must turn the named case red ----------
const BP = 'collector/src/business-profile.mjs', CTC = 'collector/src/collect-to-captures.mjs';
const MUTANTS = [
  [1, 'hours default to present', CTC, "hours: n(mp.hours)", "hours: mp.hours || 'present'"],
  [1, 'an unread photo count is 0', CTC, "photosCount: n(mp.photosCount)", "photosCount: mp.photosCount ?? 0"],
  [2, 'photo rights dropped', BP, "rights: 'unconfirmed', file: null", "file: null"],
  [2, 'every Google picture is a listing photo', BP, "(p|gps-cs[\\w-]*)\\//", "(p|a-|gps-cs[\\w-]*)\\//"],
  [3, 'no price on the next route', BP, "status: 'NOT READ', why, ...EXPORT", "status: 'NOT READ', why"],
  [4, 'a given link still searches', BP, "const ref = biz.existing?.businessProfile;", "const ref = null;"],
  [5, 'the name alone is a candidate', BP, "if (!why.length) { nameOnly.push(row); continue; }", ""],
  [6, 'a blocked search counts as none', BP, "if (unread.length) return out('blocked'", "if (unread.length && found.length) return out('blocked'"],
  [6, 'an unfinished list counts as read', BP, "r.list && !r.list.complete ?", "r.list && false ?"],
  [6, 'an unknown row markup reads as an empty list', BP, "return cards.length ? {", "return true ? {"],
  [6, 'a listing with nothing to check is not a match', BP, "if (!why.length && !r.place.address", "if (false && !r.place.address"],
  [7, 'two matches are not ambiguous', BP, "if (found.length >= 2) return", "if (found.length >= 3) return"],
  [8, 'the importer reads any state', 'scripts/local-profile.mjs', 'if (j.state && j.state !== "read")', 'if (false)'],
  [9, "a person's file is replaced", CTC, "profile = theirs ?", "profile = false ?"],
  [10, 'no stop after the wall', BP, "wall = 'the page was walled", "const walled = 'the page was walled"],
  [10, 'no pace', BP, "      await pace();\n", ""],
  [12, 'a try that read nothing (none) replaces a read profile', CTC, "wj(profile, prof, (r) => unread(r) || (r.state", "wj(profile, prof, (r) => unread(r) || (false && r.state"],
  [11, 'the maps step captures no profile', 'collector/src/collect-maps.mjs', "mapsProfile: await captureOwnProfile(pewpDir)", "mapsProfile: null"],
];
function runMutants() {
  const at = process.argv.indexOf('--mutant'), list = at > 0 ? MUTANTS.filter((m) => m[1].includes(process.argv[at + 1])) : MUTANTS;
  let caught = 0;
  for (const [n, name, file, from, to] of list) {
    const root = path.join(TMP, 'm' + (seq++));
    for (const f of fs.readdirSync(path.join(SKILL, 'collector', 'src'))) if (f.endsWith('.mjs')) put(path.join(root, 'collector', 'src', f), fs.readFileSync(path.join(SKILL, 'collector', 'src', f), 'utf8'));
    fs.cpSync(path.join(SKILL, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(root, 'schemas'), { recursive: true }); fs.copyFileSync(path.join(SKILL, 'schemas', 'engine-parts.json'), path.join(root, 'schemas', 'engine-parts.json'));   // lib-position.mjs imports ../schemas/engine-parts.json: the copy carries it
    const code = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    if (code.split(from).length !== 2) { console.log('FAIL mutant "' + name + '": the patch target is not there exactly once in ' + file); continue; }
    fs.writeFileSync(path.join(root, file), code.replace(from, () => to));
    const env = { ...process.env, GBP_PROFILE_ROOT: root }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test-reporter=tap', '--test-name-pattern=^' + n + ' ', fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 120000 });
    const red = r.status !== 0 && new RegExp('^not ok \\d+ - ' + n + ' ', 'm').test(r.stdout || '');
    if (red) caught++;
    console.log((red ? 'PASS' : 'FAIL') + ' mutant "' + name + '" turns case ' + n + (red ? ' red' : ' : NOT RED'));
  }
  console.log('mutants: ' + caught + '/' + list.length + ' red for the named case');
  process.exitCode = list.length && caught === list.length ? 0 : 1;
}

// dispatch last: the mutant list above must exist before runMutants reads it
if (process.argv.includes('--mutants')) runMutants(); else cases();
