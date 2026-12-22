// LEAD-VALUE (migration 74): a lead keeps the visit's first page and one word for its source; staff mark it won or lost with an amount;
// an export gives leads and won money per first page, with no personal detail.
import { handle as capture } from '../capture-lead/index.ts';
import { handle as leadUpdate } from '../lead-update/index.ts';
import { handle as leadExport } from '../lead-export/index.ts';
import { sign } from '../_shared/signature.ts';
import { siteKeys } from '../_shared/site-keys.ts';
import { assert, call, crmForms, eq, freshT, SITE_A, SUB, t, teamRows, WS_A, withSql, type Who } from './util.ts';

const KEY = 'test-site-signing-key-not-a-secret', REF = 'site-test-demo-a-key-1';
async function seedKey() {
  siteKeys.clear();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(KEY))), b => b.toString(16).padStart(2, '0')).join('');
  await withSql(async sql => {
    const [v] = await sql`select to_regclass('vault.decrypted_secrets') as t`;
    if (!v.t) { await sql.unsafe('create schema if not exists vault'); await sql.unsafe('create table vault.decrypted_secrets (name text primary key, decrypted_secret text)'); }
    await sql`insert into vault.decrypted_secrets (name, decrypted_secret) values (${REF}, ${KEY}) on conflict (name) do nothing`;
    if (!(await sql`select 1 from public.api_keys where vault_ref = ${REF}`).length) await sql`insert into public.api_keys (site_id, workspace_id, kind, label, key_hash, vault_ref) values (${SITE_A}::uuid, ${WS_A}::uuid, 'site-signing', 'test lead key', ${hash}, ${REF})`;
  });
}
async function post(extra: Record<string, unknown>, name: string): Promise<{ first_page: string | null; source: string | null; id: string }> {
  await seedKey(); await crmForms();
  const text = JSON.stringify({ form: 'contact', page: '/contact', consentText: 'I agree to be contacted', name, ...extra });
  const path = `/capture-lead?site=${SITE_A}`;
  const res = await capture(new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-site-signature': await sign(KEY, 'POST', path, text, freshT()) }, body: text }));
  eq(res.status, 202, 'the lead is taken: ' + await res.text());
  return await withSql(async sql => (await sql`select id, first_page, source from public.leads where name = ${name}`)[0]);
}

t('capture-lead: the first page and each source word of the closed list are kept', async () => {
  for (const s of ['google', 'bing', 'ai-assistant', 'map', 'ad', 'other-site', 'direct-or-unknown']) {
    const l = await post({ firstPage: '/sell/home-value', source: s }, 'Visit ' + s);
    eq(l.source, s, 'source'); eq(l.first_page, '/sell/home-value', 'first page');
  }
});

t('capture-lead: a forged source, a query with an address in it, an encoded address, a full address or a wrong type is dropped; the lead stays', async () => {
  const bad: [string, unknown, unknown][] = [['forged', 'facebook<script>', 'facebook<script>'], ['query', '/a?email=jo@example.com', 'https://google.com/?q=x'], ['at', '/u/jo@example.com', 'GOOGLE'],
    ['encoded', '/u/jo%40example.com', 'google '], ['host', 'https://other.test/a', 7], ['two slashes', '//other.test/a', ['google']], ['encoded twice', '/u/jo%2540example.com', 'Bing'], ['fragment', '/sell#jo', 'visitor refused'], ['long', '/' + 'a'.repeat(300), { g: 1 }], ['type', 5, null]];
  for (const [why, firstPage, source] of bad) {
    const l = await post({ firstPage, source }, 'Bad visit ' + why);
    eq(l.first_page, null, why + ': first page'); eq(l.source, null, why + ': source');
  }
});

t('capture-lead: a refusal is kept as its own word with no page, and a refusal on a second try takes away what the first try kept', async () => {
  const l = await post({ firstPage: '/sell', source: 'visitor-refused' }, 'Refused visit');
  eq(l.source, 'visitor-refused', 'source'); eq(l.first_page, null, 'no page after a refusal, whatever was sent');
  const idempotencyKey = crypto.randomUUID();
  const one = await post({ firstPage: '/sell', source: 'google', idempotencyKey }, 'Refused later');
  eq(one.first_page, '/sell', 'the first try');
  const two = await post({ source: 'visitor-refused', idempotencyKey }, 'Refused later');
  eq(two.id, one.id, 'the same lead'); eq(two.first_page, null, 'taken away'); eq(two.source, 'visitor-refused', 'and says so');
  const three = await post({ firstPage: '/sell', source: 'google', idempotencyKey }, 'Refused later');
  eq(three.first_page, null, 'a refusal stays'); eq(three.source, 'visitor-refused', 'a refusal stays');
  let err = ''; try { await withSql(async sql => await sql`update public.leads set first_page = '/x' where id = ${l.id}::uuid`); } catch (e) { err = String(e); }
  assert(err.includes('check constraint'), 'the table refuses a page on a refused visit: ' + err);
});

t('capture-lead: the second call fails, is missing or hangs: the lead and its alert are there and the visitor gets the answer in time', async () => {
  const def = await withSql(async sql => (await sql`select pg_get_functiondef('service.lead_visit(uuid,text,text)'::regprocedure) as d`)[0].d as string);
  const body = (b: string) => withSql(sql => sql.unsafe(`create or replace function service.lead_visit(p_lead uuid, p_first_page text, p_source text) returns void language plpgsql security definer set search_path = '' as $x$ begin ${b} end $x$`));
  await withSql(sql => sql`update public.sites set lead_alert_to = array['alerts@client.example'] where id = ${SITE_A}::uuid`);
  try {
    for (const [why, b] of [['fails', `raise exception 'no';`], ['hangs', 'perform pg_catalog.pg_sleep(20);']]) {
      await body(b);
      const t0 = Date.now(), l = await post({ firstPage: '/sell', source: 'google' }, 'Visit ' + why);
      assert(Date.now() - t0 < 12000, why + ': answered before the form gives up (15 s): ' + (Date.now() - t0));
      eq(l.first_page, null, why);
      eq((await withSql(async sql => await sql`select 1 from public.mail_outbox where lead_id = ${l.id}::uuid`)).length, 1, why + ': the alert is queued');
    }
  } finally { await withSql(sql => sql.unsafe(def)); }
});

t('capture-lead: an old site sends no visit: the lead is stored as before, unknown', async () => {
  const l = await post({}, 'Old site lead');
  eq(l.first_page, null, 'first page'); eq(l.source, null, 'source');
});

let phones = 0;
async function mkLead(name: string, o: { page?: string | null; source?: string; owner?: string | null; status?: string; email?: string; outcome?: string; amount?: number; message?: string } = {}): Promise<string> {
  return await withSql(async sql => (await sql`insert into public.leads (workspace_id, site_id, form, page_path, name, email, phone, answers, consent_text, owner_team_row, first_page, source, status, outcome, won_amount)
    values (${WS_A}::uuid, ${SITE_A}::uuid, 'contact', '/contact', ${name}, ${o.email ?? null}, ${'555-01' + String(10000 + ++phones)}, ${{ message: o.message ?? 'Secret words ' + name }}, 'I agree to be contacted', ${o.owner ?? null}::uuid, ${o.page ?? null}, ${o.source ?? null},
      ${o.status ?? 'not-contacted'}, ${o.outcome ?? null}, ${o.amount ?? null}) returning id`)[0].id);
}
const row = (id: string) => withSql(async sql => (await sql`select outcome, won_amount::float8 as amount, outcome_at from public.leads where id = ${id}::uuid`)[0]);
/** staff act on a client only inside an open staff window (migration 43) */
const openWindow = () => withSql(sql => sql`insert into public.staff_access (user_id, reason, until) values (${SUB.staff}::uuid, 'lead value test', now() + interval '1 hour')`);
const mark = (who: Who | null, body: Record<string, unknown>) => call(leadUpdate, 'lead-update', body, who);

t('lead-update outcome: staff marks won with an amount; the timeline shows it without the amount', async () => {
  const id = await mkLead('Outcome won', { page: '/sell' });
  await openWindow();
  const r = await mark('staff', { lead: id, outcome: 'won', won_amount: 12500.5 });
  eq(r.status, 204, 'status: ' + r.text);
  const l = await row(id);
  eq(l.outcome, 'won', 'outcome'); eq(l.amount, 12500.5, 'amount'); assert(l.outcome_at, 'outcome_at');
  await mark('staff', { lead: id, outcome: 'won', won_amount: 12500.5 });   // the same again: no second line
  const ev = await withSql(async sql => await sql`select detail from public.lead_events where lead_id = ${id}::uuid and kind = 'outcome'`);
  eq(ev.length, 1, 'one timeline line'); eq(ev[0].detail.to, 'won', 'to');
  assert(!JSON.stringify(ev[0].detail).includes('12500'), 'the client reads the timeline: no amount there');
});

t('lead-update outcome: lost takes no amount; clearing works; a negative amount or an unknown word is refused', async () => {
  const id = await mkLead('Outcome lost');
  for (const body of [{ outcome: 'lost', won_amount: 5 }, { outcome: 'won', won_amount: -1 }, { outcome: 'maybe' }, { won_amount: 5 }, { outcome: 'won', won_amount: '5' }, { outcome: 'won', won_amount: 1e13 }]) {
    const r = await mark('staff', { lead: id, ...body });
    eq(r.status, 400, JSON.stringify(body) + ': ' + r.text);
  }
  eq((await row(id)).outcome, null, 'nothing was written');
  eq((await mark('staff', { lead: id, outcome: 'lost' })).status, 204, 'lost');
  eq((await row(id)).outcome, 'lost', 'stored');
  eq((await mark('staff', { lead: id, outcome: null })).status, 204, 'cleared');
  const l = await row(id);
  eq(l.outcome, null, 'cleared'); eq(l.outcome_at, null, 'no date');
});

t('walls: only staff marks an outcome; another client cannot read or write it; the table refuses a direct write and a lost lead with money', async () => {
  const team = await teamRows();
  const id = await mkLead('Outcome wall', { owner: team.one, outcome: 'won', amount: 900 });
  eq((await mark('owner-a', { lead: id, outcome: 'lost' })).status, 403, "the client's owner");
  eq((await mark('member-a1', { lead: id, outcome: 'lost' })).status, 403, 'the member whose lead it is');
  eq((await mark('member-a2', { lead: id, outcome: 'lost' })).status, 404, 'another member');
  eq((await mark('owner-b', { lead: id, outcome: 'lost' })).status, 404, 'another client');
  eq((await mark('nobody', { lead: id, outcome: 'lost' })).status, 404, 'a login with no client');
  eq((await row(id)).outcome, 'won', 'unchanged');
  const as = async (who: string, q: string) => await withSql(async sql => await sql.begin(async (tx: typeof sql) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: who, aal: 'aal1' })}, true), set_config('request.jwt.claim.sub', ${who}, true)`;
    await tx.unsafe('set local role authenticated');
    return await tx.unsafe(q);
  }));
  eq((await as('00000000-0000-0000-0000-00000000000b', `select outcome, won_amount from public.leads where id = '${id}'`)).length, 0, 'another client reads nothing');
  for (const q of [`update public.leads set won_amount = 1 where id = '${id}'`, `update public.leads set outcome = 'lost' where id = '${id}'`]) {
    let err = ''; try { await as('00000000-0000-0000-0000-00000000000a', q); } catch (e) { err = String(e); }
    assert(err.includes('permission denied'), 'the owner cannot write the column: ' + err);
  }
  for (const q of [`update public.leads set outcome = 'lost' where id = '${id}'`, `update public.leads set outcome = null where id = '${id}'`, `update public.leads set won_amount = -1 where id = '${id}'`, `update public.leads set source = 'facebook' where id = '${id}'`]) {
    let err = ''; try { await withSql(async sql => await sql.unsafe(q)); } catch (e) { err = String(e); }
    assert(err.includes('check constraint'), q + ': ' + err);
  }
});

const conversions = (who: Who, body: Record<string, unknown> = {}) => call(leadExport, 'lead-export', { site: SITE_A, conversions: true, ...body }, who);

t('lead-export conversions: leads, won and won money per first page; the two kinds of unknown are rows of their own; spam, duplicates and TEST leads are out; no personal detail', async () => {
  await withSql(async sql => { await sql`delete from public.leads where site_id = ${SITE_A}::uuid`; });
  await mkLead('Ann Private', { page: '/sell', email: 'ann@private.example', outcome: 'won', amount: 1000 });
  await mkLead('Bob Private', { page: '/sell', email: 'bob@private.example', outcome: 'lost' });
  await mkLead('Cy Private', { page: '/buy', email: 'cy@private.example', outcome: 'won', amount: 250.25 });
  await mkLead('Di Private', { email: 'di@private.example' });
  await mkLead('Ed Private', { source: 'visitor-refused', outcome: 'won', amount: 40 });
  await mkLead('Spam Person', { page: '/sell', status: 'spam', outcome: 'won', amount: 7 });
  await mkLead('Ann Again', { page: '/sell', email: 'ann@private.example', outcome: 'won', amount: 7 });
  await mkLead('TEST Person', { page: '/sell', outcome: 'won', amount: 7 });
  await mkLead('Marked Person', { page: '/sell', message: 'TEST Omnikom check - please ignore', outcome: 'won', amount: 7 });
  const r = await conversions('staff');
  eq(r.status, 200, 'status: ' + r.text);
  const doc = JSON.parse(r.text);
  const shown = (x: Record<string, unknown>) => ({ page: x.page, goal: x.goal, conversions: x.conversions, won: x.won, wonAmount: x.wonAmount });
  eq(JSON.stringify(doc.rows.map(shown)), JSON.stringify([
    { page: '/sell', goal: 'leads', conversions: 2, won: 1, wonAmount: 1000 },
    { page: '/buy', goal: 'leads', conversions: 1, won: 1, wonAmount: 250.25 },
    { page: 'source unknown (visitor refused)', goal: 'leads', conversions: 1, won: 1, wonAmount: 40 },
    { page: 'unknown (chat, wizard, old)', goal: 'leads', conversions: 1, won: 0, wonAmount: 0 },
  ]), 'the rows');
  assert(/exact for the page, an estimate for the phrase/i.test(doc.note) && /second time counts by .*second visit/.test(doc.note) && /refused/.test(doc.note), 'its own note says the limits: ' + doc.note);
  const personal = await withSql(async sql => await sql`select id, name, email, phone, answers ->> 'message' as message, consent_text, to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24') as at from public.leads where site_id = ${SITE_A}::uuid`);
  for (const p of personal) for (const [k, v] of Object.entries(p)) assert(v === null || !r.text.includes(String(v)), 'the export holds no ' + k + ': ' + v);
  eq(JSON.parse((await conversions('staff', { from: '2020-01-01', to: '2020-12-31' })).text).rows.length, 0, 'a period with no lead');
});

t('walls: the conversions export is for staff only, and the client\'s own CSV export holds no amount', async () => {
  await mkLead('Money Person', { page: '/sell', outcome: 'won', amount: 98765 });
  eq((await conversions('owner-a')).status, 403, "the client's owner");
  eq((await conversions('member-a1')).status, 403, 'a member');
  eq((await conversions('owner-b')).status, 404, 'another client');
  eq((await conversions('staff', { from: 'x' })).status, 400, 'a bad date');
  for (const body of [{ workspace: WS_A }, { site: SITE_A }]) {
    const r = await call(leadExport, 'lead-export', body, 'owner-a');
    eq(r.status, 200, 'the CSV: ' + r.text);
    assert(r.text.includes('Money Person') && !r.text.includes('98765'), 'no amount in the client file');
  }
});
