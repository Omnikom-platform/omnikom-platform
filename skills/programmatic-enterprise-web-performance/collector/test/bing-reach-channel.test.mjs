// COLLECT-FIT: a reach read (Bing, Maps, directories) runs in the installed Edge, because the bundled Chromium aborts chrome://newtab/
// (every Bing read ended ERROR: page.goto: net::ERR_ABORTED at chrome://newtab/). And the bing-serp record keeps the read's error text.
// Run: node --import <netguard-import.mjs> --test test/bing-reach-channel.test.mjs   (fakes only)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readChannel } from '../src/read.mjs';
import { browserJob } from '../src/sources.mjs';
const noJitter = async () => {};   // browserJob's real 6-14 s desync wait is injected away (seams.jitter)

test('C1 a reach or typed read uses the msedge channel; a plain page read does not', () => {
  assert.equal(readChannel({ reach: { engine: 'bing', query: 'x' } }), 'chrome');
  assert.equal(readChannel({ typed: { query: 'x' } }), 'chrome');
  assert.equal(readChannel({}), undefined);
});

test('C2 readPage passes that channel to launch, and launch hands it to the browser', () => {
  const read = fs.readFileSync(new URL('../src/read.mjs', import.meta.url), 'utf8');
  const eng = fs.readFileSync(new URL('../src/engine.mjs', import.meta.url), 'utf8');
  assert.match(read, /launch\(\{ profileId, egress, headless, device, channel: readChannel\(\{ typed, reach \}\) \}\)/);
  assert.match(eng, /device = 'desktop', channel = undefined \} = \{\}\) \{/);
  assert.match(eng, /^\s+channel,/m);
});

test('C3 a bing-serp record carries the read error text', async () => {
  const fake = async () => ({ result: 'ERROR', error: 'page.goto: net::ERR_ABORTED at chrome://newtab/', names: [] });
  const rec = await browserJob({ type: 'bing-serp', s: { query: 'q', city: 'c', state: 'CA' }, city: 'c', egress: 'us' }, true, { readPage: fake, jitter: noJitter });
  assert.equal(rec.result, 'ERROR');
  assert.match(rec.error, /ERR_ABORTED/);
});
