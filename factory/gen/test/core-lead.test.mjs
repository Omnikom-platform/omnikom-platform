// CORE-MACHINE: core/functions/api/lead.js with a fake fetch. Run: node --test factory/gen/test/core-lead.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.LEAD_FUNCTION || path.resolve(here, '..', 'core', 'functions', 'api', 'lead.js');
const mod = await import(pathToFileURL(FILE).href + '?t=' + Date.now());
const { onRequestPost, onRequest } = mod;

const LIVE = { LEAD_MODE: 'live', LEAD_FORWARD_URL: 'https://forward.example/exec', LEAD_TOKEN: 'tok-123' };
const LEAD = { form: 'contact', page: '/contact/', channel: 'organic-city', name: 'Jo Test', email: 'jo@example.com', phone: '555 010 0199', answers: { message: 'hello' }, consentText: 'I agree.', hp: '' };
let calls = [];
const realFetch = globalThis.fetch;
function fake(mode = 'ok') {
  calls = [];
  globalThis.fetch = (url, opts) => {
    calls.push({ url, opts });
    if (mode === 'throw') return Promise.reject(new Error('down'));
    if (mode === '500') return Promise.resolve(new Response('{"ok":true}', { status: 500 }));
    if (mode === 'html') return Promise.resolve(new Response('<html></html>', { status: 200 }));
    if (mode === 'refused') return Promise.resolve(new Response('{"ok":false,"error":"internal"}', { status: 200 }));
    return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
  };
}
test.afterEach(() => { globalThis.fetch = realFetch; });
const req = (body, headers = { 'content-type': 'application/json' }, method = 'POST') => new Request('https://site.example/api/lead', { method, headers, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
async function post(body, env, headers) { const res = await onRequestPost({ request: req(body, headers), env }); return { status: res.status, json: await res.json().catch(() => null), res }; }

test('draft (LEAD_MODE not live): a valid lead is validated, NOTHING is sent, 200 {"draft":true,"sent":false}', async () => {
  for (const env of [{}, { LEAD_MODE: 'draft' }, { ...LIVE, LEAD_MODE: 'LIVE ' }, undefined]) {
    fake();
    const r = await post(LEAD, env);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { draft: true, sent: false });
    assert.equal(calls.length, 0, 'fetch is never called');
  }
});

test('live: the lead is forwarded once to LEAD_FORWARD_URL with the token; 200 {"sent":true}', async () => {
  fake();
  const r = await post({ ...LEAD, site: 'evil', receivedAt: 'x', token: 'guess', ssn: '1' }, LIVE);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { sent: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, LIVE.LEAD_FORWARD_URL);
  assert.equal(calls[0].opts.method, 'POST');
  assert.ok(calls[0].opts.signal, 'a timeout signal');
  const sent = JSON.parse(calls[0].opts.body);
  assert.equal(sent.token, 'tok-123');
  assert.equal(sent.site, 'site.example');
  assert.match(sent.receivedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(sent.email, 'jo@example.com');
  assert.deepEqual(sent.answers, { message: 'hello' });
  assert.ok(!('ssn' in sent), 'unknown fields are dropped');
});

test('live but not wired (no forward url or no token): 503 {"sent":false}, nothing sent', async () => {
  for (const env of [{ LEAD_MODE: 'live' }, { LEAD_MODE: 'live', LEAD_FORWARD_URL: 'https://f.example/' }, { LEAD_MODE: 'live', LEAD_TOKEN: 't' }]) {
    fake();
    const r = await post(LEAD, env);
    assert.equal(r.status, 503); assert.deepEqual(r.json, { sent: false });
    assert.equal(calls.length, 0);
  }
});

test('live: a forward that fails (500, network error, not JSON, ok:false) is 502 {"sent":false}', async () => {
  for (const mode of ['500', 'throw', 'html', 'refused']) {
    fake(mode);
    const r = await post(LEAD, LIVE);
    assert.equal(r.status, 502, mode); assert.deepEqual(r.json, { sent: false }, mode);
    assert.equal(calls.length, 1);
  }
});

test('bad input is 400 and sends nothing: no form, no way to reply, bad email, short phone, long text, too many answers, not an object', async () => {
  const bad = [
    { ...LEAD, form: '' }, { ...LEAD, form: undefined }, { ...LEAD, email: '', phone: '' }, { ...LEAD, email: 'nope', phone: '' },
    { ...LEAD, email: '', phone: '123' }, { ...LEAD, name: 'x'.repeat(2001) }, { ...LEAD, answers: Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['k' + i, 'v'])) },
    { ...LEAD, answers: { a: { nested: 1 } } }, { ...LEAD, answers: 'text' }, [1, 2], 'text', null,
  ];
  for (const b of bad) {
    fake();
    const r = await post(typeof b === 'string' ? JSON.stringify(b) : b, LIVE);
    assert.equal(r.status, 400, JSON.stringify(b).slice(0, 60));
    assert.equal(calls.length, 0);
  }
  fake();
  assert.equal((await post('{not json', LIVE)).status, 400);
  assert.equal(calls.length, 0);
});

test('limits: over 16 KB is 413, a body that is not JSON content is 415, other methods 405', async () => {
  fake();
  assert.equal((await post({ ...LEAD, name: 'x'.repeat(20000) }, LIVE)).status, 413);
  assert.equal((await post(LEAD, LIVE, { 'content-type': 'text/plain' })).status, 415);
  const get = await onRequest({ request: req('', {}, 'GET'), env: LIVE });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  assert.equal(calls.length, 0);
});

test('a filled honeypot (hp) is 200 and NOTHING is sent, live or draft', async () => {
  for (const env of [LIVE, {}]) {
    fake();
    const r = await post({ ...LEAD, hp: 'http://spam.example' }, env);
    assert.equal(r.status, 200);
    assert.equal(r.json.sent, false);
    assert.equal(calls.length, 0);
  }
  fake();
  assert.equal((await post({ hp: 'x' }, LIVE)).status, 200, 'a bot with otherwise bad data still gets 200');
  assert.equal(calls.length, 0);
});

test('reviewer: the templates honeypot field "company_site" filled is 200 and NOTHING is sent, live or draft; "hp" still works', async () => {
  for (const env of [LIVE, {}]) {
    fake();
    const r = await post({ ...LEAD, company_site: 'http://spam.example' }, env);
    assert.equal(r.status, 200);
    assert.equal(r.json.sent, false);
    assert.equal(r.json.draft, undefined, 'a robot is not told it reached a draft');
    assert.equal(calls.length, 0, 'fetch is never called');
  }
  fake();
  assert.deepEqual((await post({ ...LEAD, company_site: '' }, LIVE)).json, { sent: true }, 'an empty company_site is a person');
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].opts.body).company_site, undefined, 'the honeypot is never forwarded');
});

test('every answer carries no-store and noindex headers', async () => {
  fake();
  const r = await post(LEAD, {});
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.match(r.res.headers.get('x-robots-tag'), /noindex/);
  assert.match(r.res.headers.get('content-type'), /json/);
});
