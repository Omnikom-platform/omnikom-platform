// Tests for tools/omnikom-cli/take-site.mjs: a stand-in for SITES' command, a made-up database sink, no network, no browser, no keys.
//   node --test tools/omnikom-cli/test/take-site.test.mjs      (TAKE_SITE_TEST_DIR: where the work folders go; default the system's temp folder)
// Nothing is ever deleted here: each test writes into a new folder of its own and leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { firstPages, photosOf, picturesOf, previewOf, settle, siteStep, withSite } from '../take-site.mjs';
import { isOwnHost, OWN_HOSTS } from '../lib/own-hosts.mjs';
import { zipFolder } from '../lib/zip-folder.mjs';
import { runLimited } from '../../proc-guard/index.mjs';
import { takeVerb } from '../commands/take.mjs';
import { makeRunSink } from '../lib/run-sink.mjs';
import { collectorSpawn, readyCollector } from './take-collector.mjs';

const newFolder = () => mkdtempSync(join(process.env.TAKE_SITE_TEST_DIR || tmpdir(), 'take-site-'));
const STOPPED = `import { mkdirSync, writeFileSync } from 'node:fs'; const out = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(out, { recursive: true }); writeFileSync(out + '/result.json', JSON.stringify({ ok: false, pages: 0, why: 'no page at all in the plan', note: [] })); process.exitCode = 1;`;

const UPLOADED = { status: 0, stdout: 'deployed x to https://ab12.omnikom-app-staging.pages.dev (branch b)', stderr: '' };
const answer = (status, robots) => async () => ({ status, headers: { get: () => robots }, text: async () => '<html></html>' });
// SITES' command stood in for by one line of code; the upload to Pages is only recorded
function world(t, { script, key = 'https://stranger.example.com', slug = 'stranger', fetchImpl = answer(200, 'noindex'), refuse, pictures, limit } = {}) {
  const root = newFolder();
  const command = join(root, 'from-run.mjs'), calls = [], ups = [], pages = [], waits = []; let childEnv = null;
  writeFileSync(command, script ?? `import { mkdirSync, writeFileSync } from 'node:fs'; const out = process.argv[process.argv.indexOf('--out') + 1];
    for (const d of ['', '/about', '/deep/er']) { mkdirSync(out + '/site' + d, { recursive: true }); writeFileSync(out + '/site' + d + '/index.html', '<h1>x</h1>'); } writeFileSync(out + '/site/404.html', 'no');
    writeFileSync(out + '/result.json', JSON.stringify({ ok: true, pages: 3, note: ['one', 'left out: C:/Users/x/plan.json'] }));`);
  const exec = async (cmd, args, o) => { if (args[0].endsWith('pages-project.mjs')) { pages.push(args); return UPLOADED; } childEnv = o.env; if (limit) return limit(o); return runLimited(cmd, args, { ...o, env: { ...process.env, ...o.env } }); };
  const sink = { call: async (fn, a) => { if (refuse && refuse(fn, a, calls)) throw Object.assign(new Error('connection lost'), { kind: 'stop' }); calls.push({ fn, ...a }); }, upload: async (rel, bytes) => { ups.push({ rel, bytes }); return { storage_path: 'w/r/' + rel, sha256: 'a'.repeat(64) }; } };
  const go = () => siteStep({ lane: root, command, outDir: join(root, 'out', 'one'), key, slug, pewp: root, sink, run: 'r', worker: 'w', exec, env: { STAGING_DB_URL: 'secret', PLAIN: 'yes' }, fetchImpl, pause: async ms => { waits.push(ms); },
    pictures: pictures || (async (lane, dir) => firstPages(dir).map(p => ({ ...p, bytes: Buffer.from('png') }))) });
  return { go, calls, ups, pages, waits, env: () => childEnv, docs: () => calls.filter(c => c.fn === 'run_document'), steps: () => calls.filter(c => c.fn === 'run_step').map(c => c.p_state) };
}
const preview = w => w.docs().find(d => d.p_kind === 'site-preview').p_body;

test('THE WALL: the site of a stranger is never uploaded to a public address; it comes back as private documents', async t => {
  const w = world(t); await w.go();
  assert.equal(w.pages.length, 0, 'something of a stranger was uploaded to Pages');
  assert.equal(preview(w).url, null); assert.equal(preview(w).pages, 3);
  assert.deepEqual(w.docs().map(d => [d.p_kind, d.p_name]), [['site-picture', '/'], ['site-picture', '/about/'], ['site-picture', '/deep/er/'], ['site-zip', 'site.zip'], ['site-preview', 'site-preview']]);
  assert.deepEqual(w.steps(), ['running', 'done']);
});

test('THE WALL: only the exact host of the list is ours', async () => {
  assert.deepEqual(OWN_HOSTS, ['omnikom.io']);
  for (const a of ['https://omnikom.io', 'https://www.omnikom.io/x', 'http://OMNIKOM.io']) assert.equal(isOwnHost(a), true, a);
  const exec = async () => assert.fail('an upload was started');
  for (const key of ['https://omnikom.io.example.com', 'https://notomnikom.io', 'https://shop.omnikom.io', 'https://example.com/omnikom.io', 'https://omnikom.io@example.com', 'profile:omnikom', 'ftp://omnikom.io', '', undefined]) assert.deepEqual(await previewOf({ key, slug: 'x', siteDir: '/s/site', lane: '/l', exec, env: {} }), { url: null, note: '' }, String(key));
});

test('our own site gets an address on its own branch, only when it answers and is not listed', async t => {
  const own = { key: 'https://omnikom.io', slug: 'omnikom' };
  const w = world(t, own); await w.go();
  assert.equal(preview(w).url, 'https://ab12.omnikom-app-staging.pages.dev'); assert.equal(w.pages[0][w.pages[0].indexOf('--branch') + 1], 'site-omnikom');
  const listed = world(t, { ...own, fetchImpl: answer(200, null) }); await listed.go(); assert.equal(preview(listed).url, null); assert.match(preview(listed).note, /search engines could list it/);
  const dead = world(t, { ...own, fetchImpl: answer(500, 'noindex') }); await dead.go(); assert.equal(preview(dead).url, null); assert.match(preview(dead).note, /did not answer/);
});

test('the note is one text with no path of this laptop; the command gets no key', async t => {
  const w = world(t); await w.go();
  assert.equal(preview(w).note, 'one\nleft out: <path>'); assert.equal(w.env().STAGING_DB_URL, undefined); assert.equal(w.env().PLAIN, 'yes');
});

test('a site that stopped says why and nothing of it is stored', async t => {
  const w = world(t, { script: STOPPED });
  const r = await w.go(); assert.equal(r.made, false); assert.deepEqual(w.steps(), ['running', 'blocked']);
  assert.deepEqual(preview(w), { url: null, pages: 0, note: 'The site was not made: no page at all in the plan.', photos_unconfirmed: null }); assert.equal(w.ups.length, 0);
});

test('a lost line is tried again; pictures that fail leave the zip and are named', async t => {
  let n = 0; const w = world(t, { refuse: fn => fn === 'run_document' && n++ < 4, pictures: async () => { throw new Error('no browser'); } });
  await w.go(); assert.deepEqual(w.waits, [10000, 20000, 40000, 60000]); assert.ok(w.docs().some(d => d.p_kind === 'site-zip')); assert.match(preview(w).note, /Not every picture/);
});

test('the site follows only a child that ended well on a run still held; a broken site step never changes the end of the run', async () => {
  const made = [], args = (...a) => ['omnikom.mjs', 'seo', ...a, 'https://a.example.com', '--client', 'a'];
  const go = (status, a, held = true, site = async o => { made.push(o.slug); }) => withSite({ engine: async () => ({ status }), held: async () => held, site })('node', a, { env: {} });
  assert.equal((await go(1, args('run'))).status, 1); await go(0, args('run'), false); await go(0, [...args('run'), '--only', 'psi']); await go(0, args('status')); assert.deepEqual(made, []);
  await go(0, args('run')); await go(0, args('resume')); assert.deepEqual(made, ['a', 'a']);
  assert.equal((await go(0, args('run'), true, async () => { throw new Error('broken'); })).status, 0);
});

test('how many photos wait for a yes is passed on: a whole number, else null', async t => {
  const site = build => `import { mkdirSync, writeFileSync } from 'node:fs'; const out = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(out + '/site/_factory', { recursive: true }); writeFileSync(out + '/site/index.html', 'x');
    ${build === null ? '' : `writeFileSync(out + '/site/_factory/build.json', ${JSON.stringify(build)});`}
    writeFileSync(out + '/result.json', JSON.stringify({ ok: true, pages: 1, note: [] }));`;
  // SITES' build.json: the routes, menus, tokens and page types of the built site, and photos_unconfirmed at the top level (made-up values)
  const built = extra => JSON.stringify({ routes: ['/', '/about/', '/404.html'], menus: { header: { kind: 'mega', items: [{ label: 'About', href: '/about/', children: [] }] } }, tokens: { colors: ['#000000'], fonts: ['Inter'] }, pageTypes: { '/': 'home', '/about/': 'about' }, ...extra });
  for (const [build, want] of [[built({ photos_unconfirmed: 0 }), 0], [built({ photos_unconfirmed: 3 }), 3], [built({ photos_unconfirmed: '0' }), null], [built({ photos_unconfirmed: 1.5 }), null], [built({ photos_unconfirmed: -1 }), null], [built({}), null], ['not json', null], [null, null]]) {
    const w = world(t, { script: site(build) }); await w.go(); assert.equal(preview(w).photos_unconfirmed, want, String(build));
  }
  assert.equal(photosOf(newFolder()), null);
});

test('a page is pictured with its motion reduced, and only after it is settled, at most 10 s a page', async () => {
  const lane = newFolder(), scripts = join(lane, 'skills', 'programmatic-enterprise-web-performance', 'scripts'), site = join(lane, 'site'), seen = globalThis.takeSiteSeen = [];
  mkdirSync(scripts, { recursive: true }); mkdirSync(site); writeFileSync(join(site, 'index.html'), 'x');
  writeFileSync(join(scripts, 'lib-shots.mjs'), `const seen = globalThis.takeSiteSeen;
    export const serve = async () => ({ server: { close() {} }, port: 1 });
    export const launch = async () => ({ close: async () => {}, newPage: async o => { seen.push(['page', o.reducedMotion, o.viewport.width]); return { goto: async () => seen.push(['goto']), evaluate: async (f, a) => seen.push(['evaluate', f.name, a]), screenshot: async () => { seen.push(['shot']); return Buffer.from('p'); }, close: async () => {} }; } });`);
  assert.equal((await picturesOf(lane, site)).length, 1);
  assert.deepEqual(seen, [['page', 'reduce', 1440], ['goto'], ['evaluate', 'settle', 10000], ['shot']]);
});

// the page's own window and document stood in for: a tall page with a lazy picture far down
async function inPage(images, ms) {
  const scrolled = [], was = { window: globalThis.window, document: globalThis.document };
  globalThis.document = { images, documentElement: { scrollHeight: 2500 } };
  globalThis.window = { innerHeight: 900, scrollTo: o => scrolled.push(o.top) };
  try { const from = Date.now(); await settle(ms); return { scrolled, took: Date.now() - from }; } finally { Object.assign(globalThis, was); }
}
const picture = how => { const on = {}; let decoded = false; const i = { complete: how === 'there', loading: 'lazy', addEventListener: (k, f) => { on[k] = f; if (how === k) setTimeout(() => { i.complete = true; f(); }, 20); }, decode: async () => { decoded = true; if (how === 'error') throw new Error('broken'); }, decoded: () => decoded }; return i; };

test('before the picture: every lazy picture is woken, the page is scrolled once to its end and back, and each picture is loaded or failed', async () => {
  const images = [picture('there'), picture('load'), picture('error')];
  const { scrolled, took } = await inPage(images, 5000);
  assert.deepEqual(scrolled, [0, 900, 1800, 2500, 0]);
  assert.deepEqual(images.map(i => [i.loading, i.complete, i.decoded()]), [['eager', true, true], ['eager', true, true], ['eager', true, true]]);
  assert.ok(took < 4000, 'waited ' + took + ' ms although every picture was settled');
});

test('a picture that never answers holds the page no longer than the limit', async () => {
  const { took } = await inPage([picture('never')], 400);
  assert.ok(took >= 350 && took < 3000, 'took ' + took);
});

test('the zip holds every file whole', t => {
  const d = newFolder(); mkdirSync(join(d, 'a')); writeFileSync(join(d, 'a', 'é.txt'), 'hello '.repeat(50)); writeFileSync(join(d, 'b.bin'), Buffer.from([0, 255, 1]));
  const z = zipFolder(d), end = z.length - 22; let at = z.readUInt32LE(end + 16); const got = {};
  assert.equal(z.readUInt32LE(end), 0x06054b50);
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) { const nl = z.readUInt16LE(at + 28), o = z.readUInt32LE(at + 42), name = z.toString('utf8', at + 46, at + 46 + nl), from = o + 30 + z.readUInt16LE(o + 26); assert.equal(z.readUInt32LE(at), 0x02014b50); got[name] = inflateRawSync(z.subarray(from, from + z.readUInt32LE(at + 20))); at += 46 + nl; }
  assert.deepEqual(Object.keys(got), ['a/é.txt', 'b.bin']); assert.equal(got['a/é.txt'].toString(), readFileSync(join(d, 'a', 'é.txt'), 'utf8')); assert.deepEqual([...got['b.bin']], [0, 255, 1]);
});

test('the command of the site has 60 minutes; at the limit the note says so', async t => {
  let ms = 0; const w = world(t, { limit: async o => { ms = o.timeout; return { status: null, timedOut: true, stdout: '', stderr: '' }; } });
  await w.go(); assert.equal(ms, 3600000); assert.match(preview(w).note, /not ready after 60 minutes/); assert.deepEqual(w.steps(), ['running', 'blocked']);
});

test('through the real take: a source ruled not gathered (exit 0), then a site that stops: the heartbeat goes on while the site is made, and the run ends done after the note', async t => {
  const root = newFolder(), RUN = '11111111-1111-4111-8111-111111111111', seen = [];
  const w = world(t, { script: 'await new Promise(r => setTimeout(r, 1500));' + STOPPED });
  const queue = [{ id: RUN, workspace_id: '22222222-2222-4222-8222-222222222222', slug: 'test-take', position: { answers: [], parts: [] } }];
  const spawn = collectorSpawn((cmd, args, o) => {
    const q = String((o && o.input) || ''), fn = (/service\.(run_\w+)\(/.exec(q) || [])[1]; if (fn) seen.push(fn === 'run_end' ? q.trim() : fn);
    return { status: 0, stdout: fn === 'run_take' ? JSON.stringify([{ v: queue.shift() || null }]) + '\n' : '', stderr: '' };
  });
  const run = withSite({ engine: async () => ({ status: 0, stdout: 'done, 1 of 6 axes not gathered', stderr: '' }), held: async () => true, site: async () => { seen.push('site starts'); await w.go(); seen.push('site ends'); } });
  const ctx = { positionals: ['take'], flags: { once: true, target: 'staging', worker: 'w1' }, repo: root, spawn, run, sleep: async () => {}, env: { STAGING_DB_URL: 'postgres://u:p@db.staging.test:5432/postgres', OMNIKOM_TAKE_BEAT_MS: '50', OMNIFRAME_COLLECTOR_HOME: readyCollector(root) } };
  await takeVerb(ctx, () => join(root, 'run', '.pewp'));
  const a = seen.indexOf('site starts'), b = seen.indexOf('site ends'), ends = seen.filter(x => /run_end/.test(x));
  assert.ok(a >= 0 && b > a, 'no site was made'); assert.ok(seen.slice(a, b).filter(x => x === 'run_beat').length >= 3, 'no heartbeat while the site was made');
  assert.equal(ends.length, 1); assert.match(ends[0], /'w1', 'done', null/); assert.ok(seen.indexOf(ends[0]) > b); assert.match(preview(w).note, /^The site was not made: no page at all/);
});

test('an upload (the PDF, a picture, the zip) waits and is tried again when the line breaks; a refusal is not', async () => {
  const make = answers => { const waits = []; let n = 0; const s = makeRunSink({ env: { STAGING_DB_URL: 'postgres://u:p@db.staging.test:5432/postgres', STAGING_SUPABASE_REF: 'abcdref', STAGING_SUPABASE_SECRET_KEY: 'made-up' }, runId: '11111111-1111-4111-8111-111111111111', workspaceId: '22222222-2222-4222-8222-222222222222',
    pause: async ms => { waits.push(ms); }, fetch: async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a === 0) throw new Error('fetch failed'); return { ok: a === 200, status: a }; } }); return { s, waits, n: () => n }; };
  const b = Buffer.from('x'), back = make([0, 503, 0, 0, 200]); assert.equal((await back.s.upload('client-copy-pdf/audit.pdf', b)).ok, true); assert.deepEqual(back.waits, [10000, 20000, 40000, 60000]);
  const dead = make([0]); await assert.rejects(dead.s.upload('site/home.png', b), /fetch failed/); assert.equal(dead.n(), 5);
  const big = make([413]); await assert.rejects(big.s.upload('site/site.zip', b), /HTTP 413/); assert.deepEqual([big.n(), big.waits], [1, []]);
});
