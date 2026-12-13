// POST /api/lead: a Cloudflare Pages Function, the lead intake of every generated site.
// The form posts JSON: {form, page, channel, name, email, phone, answers: {field: text}, consentText, company_site, idempotencyKey}.
// company_site is the honeypot the templates carry (hp is accepted too); it is never forwarded.
// Env (Pages variables, never in the page):
//   LEAD_MODE         "live" sends; anything else (or nothing) is a draft: the lead is checked and NOTHING is sent
//   LEAD_FORWARD_URL  where a live lead is forwarded (one JSON POST; the reply must be {"ok": true})
//   LEAD_TOKEN        the shared token, added to the forwarded body so the receiver can tell it came from here
//   LEAD_TIMEOUT_MS   optional, default 8000
// The body is JSON, or a form post without script (application/x-www-form-urlencoded or multipart/form-data, read with formData()):
// a form post answers 303 to /thank-you/ (a fixed path) when the built site has that page (env.ASSETS) and the lead was taken or was the
// honeypot; else a small plain page with the same words. A draft always gets the plain page: it says plainly that nothing was sent.
// Answers: draft {"draft":true,"sent":false}; live and accepted {"sent":true}; a filled honeypot (company_site or hp) 200 {"sent":false}
// with nothing sent; bad input 400; too large 413; any other type 415 (JSON, urlencoded and multipart are read); other methods 405; live but not wired 503; forward failed 502.
const MAX_BYTES = 16 * 1024;
const MAX_TEXT = 2000;
const H = { 'content-type': 'application/json', 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' };
const reply = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...H, ...extra } });
// the only fields forwarded: anything else a visitor adds is dropped here
const FIELDS = ['form', 'page', 'channel', 'name', 'email', 'phone', 'answers', 'consentText', 'idempotencyKey'];
const TEXTS = ['page', 'channel', 'name', 'email', 'phone', 'consentText', 'idempotencyKey'];

export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return reply({ error: 'POST only' }, 405, { allow: 'POST' });
}

function invalid(lead) {
  if (typeof lead.form !== 'string' || !lead.form.trim() || lead.form.length > 64) return 'form';
  for (const k of TEXTS) if (lead[k] !== undefined && (typeof lead[k] !== 'string' || lead[k].length > MAX_TEXT)) return k;
  const email = (lead.email || '').trim(), phone = (lead.phone || '').trim();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return 'email';
  if (phone && phone.replace(/\D/g, '').length < 7) return 'phone';
  if (!email && !phone) return 'contact';
  if (lead.answers !== undefined) {
    const a = lead.answers;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return 'answers';
    const keys = Object.keys(a);
    if (keys.length > 30) return 'answers';
    for (const k of keys) if (k.length > 64 || !['string', 'number', 'boolean'].includes(typeof a[k]) || String(a[k]).length > MAX_TEXT) return 'answers';
  }
  return '';
}

// A form post without script (urlencoded or multipart) is read like the JSON body: the envelope fields stay at the top, every
// other field the visitor filled becomes an answer. The page script (assets/site.js) sends the same split as JSON.
const ENVELOPE = ['form', 'page', 'channel', 'name', 'email', 'phone', 'consentText', 'idempotencyKey', 'company_site', 'hp'];
function leadOfForm(data) {
  const lead = { answers: {} };
  for (const [k, v] of data.entries()) {
    if (typeof v !== 'string') continue;   // an uploaded file is never read
    if (ENVELOPE.includes(k)) lead[k] = v; else lead.answers[k] = v;
  }
  return lead;
}
const DRAFT_TEXT = 'This draft does not send. Your message was not passed on to anyone.';
const OK_TEXT = 'Thank you. We have your message and will answer soon.';
const ERR_TEXT = 'Something went wrong and your message was not sent. Please call or email us instead.';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const page = (status, ok, text) => new Response(
  '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
  '<title>' + (ok ? 'Thank you' : 'Not sent') + '</title></head><body><main><h1>' + (ok ? 'Thank you' : 'Not sent') + '</h1><p>' + esc(text) + '</p><p><a href="/">Back to the site</a></p></main></body></html>\n',
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': H['x-robots-tag'], 'cache-control': H['cache-control'] } });
// the thank-you page of the built site, when it has one (the Pages static-asset binding answers for it)
async function thanks({ request, env }) {
  try {
    if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== 'function') return false;
    const res = await env.ASSETS.fetch(new Request(new URL('/thank-you/', request.url), { method: 'GET' }));
    return res.status === 200;
  } catch { return false; }
}

export async function onRequestPost(context) {
  const { request } = context;
  const env = context.env || {};
  const type = request.headers.get('content-type') || '';
  const kind = /^application\/(json|[a-z.+-]*\+json)\b/i.test(type) ? 'json' : /^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i.test(type) ? 'form' : '';
  // one answer for both bodies: JSON gets its JSON; a form post gets a 303 to the thank-you page (success only) or a small plain page
  const answer = async (status, json, text, ok = false) => {
    if (kind === 'json' || !kind) return reply(json, status);
    if (ok && await thanks({ request, env })) return new Response(null, { status: 303, headers: { location: '/thank-you/', 'cache-control': H['cache-control'], 'x-robots-tag': H['x-robots-tag'] } });
    return page(status, ok, text);
  };
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BYTES) return answer(413, { error: 'too large' }, 'Your message is too large to send.');
  if (!kind) return reply({ error: 'JSON only' }, 415);
  let lead;
  if (kind === 'json') {
    let text;
    try { text = await request.text(); } catch { return reply({ error: 'unreadable' }, 400); }
    if (new TextEncoder().encode(text).length > MAX_BYTES) return reply({ error: 'too large' }, 413);
    try { lead = JSON.parse(text); } catch { return reply({ error: 'not JSON' }, 400); }
    if (!lead || typeof lead !== 'object' || Array.isArray(lead)) return reply({ error: 'not a lead' }, 400);
  } else {
    let buf;
    try { buf = await request.arrayBuffer(); } catch { return answer(400, { error: 'unreadable' }, ERR_TEXT); }
    if (buf.byteLength > MAX_BYTES) return answer(413, { error: 'too large' }, 'Your message is too large to send.');
    try { lead = leadOfForm(await new Response(buf, { headers: { 'content-type': type } }).formData()); } catch { return answer(400, { error: 'not a form' }, ERR_TEXT); }
  }

  // the honeypot: a person never sees this field; a robot fills it. It gets a plain 200 and nothing is sent.
  if (lead.company_site || lead.hp) return answer(200, { sent: false }, OK_TEXT, true);

  const bad = invalid(lead);
  if (bad) return answer(400, { error: 'invalid', field: bad }, 'Please check your details and try again (' + bad + ').');

  if (env.LEAD_MODE !== 'live') return answer(200, { draft: true, sent: false }, DRAFT_TEXT);   // never the thank-you page: a draft sends nothing
  if (!env.LEAD_FORWARD_URL || !env.LEAD_TOKEN) return answer(503, { sent: false }, ERR_TEXT);

  const payload = {};
  for (const k of FIELDS) if (lead[k] !== undefined) payload[k] = lead[k];
  payload.site = new URL(request.url).hostname; payload.receivedAt = new Date().toISOString(); payload.token = env.LEAD_TOKEN;   // set last: a visitor cannot override these

  const ms = Number(env.LEAD_TIMEOUT_MS) > 0 ? Number(env.LEAD_TIMEOUT_MS) : 8000;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const up = await fetch(env.LEAD_FORWARD_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow', signal: ctl.signal });
    if (!up.ok) return answer(502, { sent: false }, ERR_TEXT);
    let out;
    try { out = JSON.parse(await up.text()); } catch { return answer(502, { sent: false }, ERR_TEXT); }
    return out && out.ok === true ? answer(200, { sent: true }, OK_TEXT, true) : answer(502, { sent: false }, ERR_TEXT);
  } catch {
    return answer(502, { sent: false }, ERR_TEXT);
  } finally {
    clearTimeout(timer);
  }
}
