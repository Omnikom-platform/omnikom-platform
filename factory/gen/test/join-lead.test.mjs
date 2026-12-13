// JOIN-FIX: the lead function also takes a form post without script (urlencoded and multipart), and the page script sends
// the extra fields under "answers" (the function forwards nothing else). Run: node --test factory/gen/test/join-lead.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.LEAD_FUNCTION || path.resolve(here, '..', 'core', 'functions', 'api', 'lead.js');
const { onRequestPost, onRequest } = await import(pathToFileURL(FILE).href + '?t=' + Date.now());

const LIVE = { LEAD_MODE: 'live', LEAD_FORWARD_URL: 'https://forward.example/exec', LEAD_TOKEN: 'tok-123' };
let calls = [];
const realFetch = globalThis.fetch;
const fake = () => { calls = []; globalThis.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(new Response('{"ok":true}', { status: 200 })); }; };
test.afterEach(() => { globalThis.fetch = realFetch; });
// the Pages static-asset binding: answers 200 for the routes it holds
const assets = (...routes) => ({ ASSETS: { fetch: async (r) => new Response('x', { status: routes.includes(new URL(r.url || r).pathname) ? 200 : 404 }) } });

const MARKER = 'TEST Omnikom check - please ignore';   // M344: every test lead carries this text
const FIELDS = { form: 'contact', page: '/contact/', channel: 'organic-city', name: 'Jo Test', email: 'jo@example.com', phone: '555 010 0199', message: MARKER, company_site: '' };
const urlenc = (o) => new URLSearchParams(o).toString();
const multi = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };
const send = (body, headers, env) => onRequestPost({ request: new Request('https://site.example/api/lead', { method: 'POST', headers, body }), env });
const asUrl = (o = FIELDS, env = {}) => send(urlenc(o), { 'content-type': 'application/x-www-form-urlencoded' }, env);
const asMulti = (o = FIELDS, env = {}) => send(multi(o), {}, env);   // fetch sets the multipart boundary

for (const [name, post] of [['urlencoded', asUrl], ['multipart', asMulti]]) {
  test(name + ' draft: nothing is sent; with no thank-you page a small plain page says what the JSON answer says', async () => {
    fake();
    const res = await post(FIELDS, {});
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
    const html = await res.text();
    assert.match(html, /This draft does not send\. Your message was not passed on to anyone\./);
    assert.match(html, /<h1>/);
    assert.equal(calls.length, 0, 'fetch is never called in a draft');
  });
  test(name + ' draft: never a 303, even when the built site has a thank-you page (SEAMS 5: the page says plainly that a draft does not send)', async () => {
    fake();
    const res = await post(FIELDS, assets('/thank-you/'));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('location'), null);
    assert.match(await res.text(), /This draft does not send\. Your message was not passed on to anyone\./);
    assert.equal(calls.length, 0);
  });
  test(name + ' draft: the site holds assets but no thank-you page: the plain page, not a 303', async () => {
    const res = await post(FIELDS, assets('/contact/'));
    assert.equal(res.status, 200);
  });
  test(name + ' live: forwards the lead once with the extra fields under answers, then 303; a visitor field cannot override token or site', async () => {
    fake();
    const res = await post({ ...FIELDS, token: 'evil', site: 'evil.example', receivedAt: 'x' }, { ...LIVE, ...assets('/thank-you/') });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/thank-you/', 'the 303 goes only to the fixed path');
    assert.equal(calls.length, 1);
    const sent = JSON.parse(calls[0].opts.body);
    assert.equal(sent.token, 'tok-123');
    assert.equal(sent.site, 'site.example');
    assert.equal(sent.name, 'Jo Test');
    assert.equal(sent.form, 'contact');
    assert.deepEqual(sent.answers, { message: MARKER, token: 'evil', site: 'evil.example', receivedAt: 'x' });
    assert.ok(!('company_site' in sent));
  });
  test(name + ' live without a thank-you page: 200 plain page "Thank you"', async () => {
    fake();
    const res = await post(FIELDS, LIVE);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Thank you\. We have your message/);
    assert.equal(calls.length, 1);
  });
  test(name + ' the honeypot: nothing is sent and it looks like a success', async () => {
    fake();
    const res = await post({ ...FIELDS, company_site: 'http://spam.example', next: 'https://evil.example/' }, { ...LIVE, ...assets('/thank-you/') });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/thank-you/', 'never a Location taken from the request');
    assert.equal(calls.length, 0);
  });
  test(name + ' invalid lead: 400 plain page naming nothing the visitor typed; no contact: 400', async () => {
    fake();
    const bad = await post({ ...FIELDS, email: 'not-an-email<script>x</script>' }, LIVE);
    assert.equal(bad.status, 400);
    assert.match(bad.headers.get('content-type'), /^text\/html/);
    const html = await bad.text();
    assert.ok(!html.includes('not-an-email') && !html.includes('<script'), 'nothing the visitor typed is echoed: ' + html);
    const none = await post({ ...FIELDS, email: '', phone: '' }, LIVE);
    assert.equal(none.status, 400);
    const noform = await post({ ...FIELDS, form: '' }, LIVE);
    assert.equal(noform.status, 400);
    assert.equal(calls.length, 0);
  });
  test(name + ' live but not wired: 503; the forward failing: 502 (plain pages, never a 303)', async () => {
    fake();
    assert.equal((await post(FIELDS, { LEAD_MODE: 'live', ...assets('/thank-you/') })).status, 503);
    globalThis.fetch = () => Promise.reject(new Error('down'));
    assert.equal((await post(FIELDS, { ...LIVE, ...assets('/thank-you/') })).status, 502);
  });
}

test('JSON stays as it is', async () => {
  fake();
  const res = await send(JSON.stringify({ form: 'contact', email: 'jo@example.com' }), { 'content-type': 'application/json' }, {});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { draft: true, sent: false });
});
test('415 only for other types: text/plain, xml and no type', async () => {
  for (const h of [{ 'content-type': 'text/plain' }, { 'content-type': 'application/xml' }, {}]) {
    const res = await send('form=contact&email=jo@example.com', h, {});
    assert.equal(res.status, 415, JSON.stringify(h));
  }
});
test('a form post over 16 KB is 413 (declared or not)', async () => {
  const big = urlenc({ ...FIELDS, message: 'x'.repeat(20000) });
  assert.equal((await send(big, { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(big.length) }, {})).status, 413);
  assert.equal((await send(big, { 'content-type': 'application/x-www-form-urlencoded' }, {})).status, 413);
  assert.equal((await asMulti({ ...FIELDS, message: 'x'.repeat(20000) })).status, 413);
});
test('multipart: an uploaded file is never read or forwarded', async () => {
  fake();
  const f = multi(FIELDS); f.append('resume', new Blob(['secret bytes'], { type: 'text/plain' }), 'cv.txt');
  const res = await send(f, {}, { ...LIVE });
  assert.equal(res.status, 200);
  const sent = JSON.parse(calls[0].opts.body);
  assert.deepEqual(sent.answers, { message: MARKER });
  assert.ok(!JSON.stringify(sent).includes('secret') && !JSON.stringify(sent).includes('cv.txt'));
});
test('a broken multipart body is 400, not a crash', async () => {
  const res = await send('not multipart at all', { 'content-type': 'multipart/form-data; boundary=zzz' }, {});
  assert.equal(res.status, 400);
});
test('GET is still 405', async () => {
  assert.equal((await onRequest({ request: new Request('https://site.example/api/lead'), env: {} })).status, 405);
});

// ---- site.js: the page script sends the fields the function reads ----
test('site.js posts the envelope fields at the top and every other field under answers', async () => {
  const js = readFileSync(path.resolve(here, '..', 'core', 'assets', 'site.js'), 'utf8');
  const sent = [];
  let submit;
  const form = {
    getAttribute: () => '/api/lead', addEventListener: (ev, fn) => { if (ev === 'submit') submit = fn; }, checkValidity: () => true,
    querySelector: () => null, reset() {}, currentTarget: null,
  };
  class FD { constructor() {} forEach(fn) { for (const [k, v] of Object.entries(FIELDS)) fn(v, k); fn('tel-extra', 'budget'); fn('I agree', 'consentText'); fn('k-1', 'idempotencyKey'); } }
  const ctx = {
    window: {}, document: { querySelectorAll: (s) => (s === 'form.lead-form' ? [form] : []) }, FormData: FD, JSON, Intl, Array, Number, Math, isFinite,
    fetch: (url, o) => { sent.push(JSON.parse(o.body)); return Promise.resolve({ status: 200, json: () => Promise.resolve({ draft: true }) }); },
  };
  ctx.window.fetch = ctx.fetch; ctx.window.FormData = FD; ctx.window.JSON = JSON;
  vm.runInNewContext(js, ctx);
  form.currentTarget = form;
  submit({ currentTarget: form, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].name, 'Jo Test');
  assert.equal(sent[0].form, 'contact');
  assert.equal(sent[0].company_site, '');
  assert.deepEqual(sent[0].answers, { message: MARKER, budget: 'tel-extra' });
  assert.equal(sent[0].consentText, 'I agree'); assert.equal(sent[0].idempotencyKey, 'k-1');   // every field of the function's fixed list goes flat
  assert.ok(!('message' in sent[0]) && !('budget' in sent[0]));
});
