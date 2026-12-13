// POST /api/lead: a Cloudflare Pages Function, the lead intake of every generated site.
// The form posts JSON: {form, page, channel, name, email, phone, answers: {field: text}, consentText, company_site, idempotencyKey}.
// company_site is the honeypot the templates carry (hp is accepted too); it is never forwarded.
// Env (Pages variables, never in the page):
//   LEAD_MODE         "live" sends; anything else (or nothing) is a draft: the lead is checked and NOTHING is sent
//   LEAD_FORWARD_URL  where a live lead is forwarded (one JSON POST; the reply must be {"ok": true})
//   LEAD_TOKEN        the shared token, added to the forwarded body so the receiver can tell it came from here
//   LEAD_TIMEOUT_MS   optional, default 8000
// Answers: draft {"draft":true,"sent":false}; live and accepted {"sent":true}; a filled honeypot (company_site or hp) 200 {"sent":false}
// with nothing sent; bad input 400; too large 413; not JSON 415; other methods 405; live but not wired 503; forward failed 502.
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

export async function onRequestPost({ request, env }) {
  env = env || {};
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BYTES) return reply({ error: 'too large' }, 413);
  if (!/^application\/(json|[a-z.+-]*\+json)\b/i.test(request.headers.get('content-type') || '')) return reply({ error: 'JSON only' }, 415);
  let text;
  try { text = await request.text(); } catch { return reply({ error: 'unreadable' }, 400); }
  if (new TextEncoder().encode(text).length > MAX_BYTES) return reply({ error: 'too large' }, 413);
  let lead;
  try { lead = JSON.parse(text); } catch { return reply({ error: 'not JSON' }, 400); }
  if (!lead || typeof lead !== 'object' || Array.isArray(lead)) return reply({ error: 'not a lead' }, 400);

  // the honeypot: a person never sees this field; a robot fills it. It gets a plain 200 and nothing is sent.
  if (lead.company_site || lead.hp) return reply({ sent: false });

  const bad = invalid(lead);
  if (bad) return reply({ error: 'invalid', field: bad }, 400);

  if (env.LEAD_MODE !== 'live') return reply({ draft: true, sent: false });
  if (!env.LEAD_FORWARD_URL || !env.LEAD_TOKEN) return reply({ sent: false }, 503);

  const payload = {};
  for (const k of FIELDS) if (lead[k] !== undefined) payload[k] = lead[k];
  payload.site = new URL(request.url).hostname; payload.receivedAt = new Date().toISOString(); payload.token = env.LEAD_TOKEN;   // set last: a visitor cannot override these

  const ms = Number(env.LEAD_TIMEOUT_MS) > 0 ? Number(env.LEAD_TIMEOUT_MS) : 8000;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const up = await fetch(env.LEAD_FORWARD_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow', signal: ctl.signal });
    if (!up.ok) return reply({ sent: false }, 502);
    let out;
    try { out = JSON.parse(await up.text()); } catch { return reply({ sent: false }, 502); }
    return out && out.ok === true ? reply({ sent: true }) : reply({ sent: false }, 502);
  } catch {
    return reply({ sent: false }, 502);
  } finally {
    clearTimeout(timer);
  }
}
