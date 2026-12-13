// WRITER-2 x CORE-SEO: a "## Questions" block the writer's stand-in model wrote goes through the core's REAL reader
// (core/lib/words.mjs parseWords) and a draft build of the example client. Invented client only (Marlow Finch Homes). No real model call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { main } from '../writer/write.mjs';
import { parseWords } from '../core/lib/words.mjs';
import { makeStubGen, tmpDir, seedPlan, SEED, STUB_WORDS, STUB_FACTS } from './stubs/make-stub-gen.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const nodes = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const j = JSON.parse(m[1]); return j['@graph'] || [j]; });
const faqOf = (html) => nodes(html).filter((n) => n['@type'] === 'FAQPage');
const MEMBERS = [['/buy/alder-bay/', 'buy__alder-bay.md'], ['/areas/port-wren/', 'areas__port-wren.md']];

test('a block the writer wrote: the core reader takes it out of the prose, and a draft build shows it on the member page and in its FAQPage', async () => {
  const out = tmpDir('wq-join'), fake = fakeModel(), errs = [];
  const code = await main(['--plan', SEED, '--digest', path.join(FIX, 'writer-marlow', 'digest.json'), '--out', out, '--places', path.join(FIX, 'writer-marlow', 'places.json')], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  assert.equal(code, 0, errs.join('\n'));
  const rep = JSON.parse(fs.readFileSync(path.join(out, '_writer.json'), 'utf8'));
  const words = {}, want = {};
  for (const [route, file] of MEMBERS) {
    const text = fs.readFileSync(path.join(out, file), 'utf8');
    const w = parseWords(text, { route, name: file, facts: STUB_FACTS[route] ? { [route]: STUB_FACTS[route] } : {} });
    const n = rep.pages.find((p) => p.route === route).questions;
    assert.ok(n >= 3, route + ': the writer wrote a block (' + n + ')');
    assert.equal(w.questions.length, n, route + ': the core reads as many questions as _writer.json counts');
    assert.ok(w.questions.every((q) => q.q.endsWith('?') && q.a.split(/\s+/).length >= 8), route);
    assert.ok(!/Questions/.test(w.html) && !w.questions.some((q) => w.html.includes(q.q)), route + ': the block is not in the prose');
    words[file] = text; want[route] = w.questions.map((q) => q.q);
  }
  const gen = makeStubGen(tmpDir('wq-gen'), { plan: { ...seedPlan(), site: { url: 'https://marlow.example' } }, words: { ...STUB_WORDS, ...words } });
  const site = tmpDir('wq-site');
  const { build } = await import(pathToFileURL(path.join(gen, 'core', 'build.mjs')).href + '?t=' + Math.random());
  await build({ root: gen, out: site, live: false });
  for (const [route] of MEMBERS) {
    const html = fs.readFileSync(path.join(site, route, 'index.html'), 'utf8');
    for (const q of want[route]) assert.ok(html.includes(q), route + ': the page shows "' + q + '"');
    const f = faqOf(html);
    assert.equal(f.length, 1, route + ': one FAQPage');
    assert.deepEqual(f[0].mainEntity.map((x) => x.name).slice(-want[route].length), want[route], route + ': the FAQ data holds the questions');
  }
});
