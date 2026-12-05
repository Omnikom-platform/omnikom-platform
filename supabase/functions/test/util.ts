// Helpers for the Deno tests of the dashboard Edge Functions (slice 4.2). The environment (database, fake JWKS / Storage / GitHub, the
// private half of this run's ES256 key) is set by supabase/functions/test/run.mjs through harness.mjs; nothing here is a real secret.
import postgres from 'npm:postgres@3.4.5';

export const WS_A = 'aaaaaaaa-0000-0000-0000-000000000000';
export const WS_B = 'bbbbbbbb-0000-0000-0000-000000000000';
export const SITE_A = 'aaaaaaaa-0000-0000-0000-00000000517e';
export const SITE_B = 'bbbbbbbb-0000-0000-0000-00000000517e';
// the seeded logins (tools/omnikom-cli/lib/identity.mjs PERSONS)
export const SUB = {
  'owner-a': '00000000-0000-0000-0000-00000000000a', 'owner-b': '00000000-0000-0000-0000-00000000000b',
  'member-a1': '00000000-0000-0000-0000-0000000000a1', 'member-a2': '00000000-0000-0000-0000-0000000000a2',
  staff: '00000000-0000-0000-0000-00000000005f', nobody: '00000000-0000-0000-0000-0000000000f0',
} as const;
export type Who = keyof typeof SUB;

export const env = (k: string): string => { const v = Deno.env.get(k); if (!v) throw new Error(`${k} is not set: run these tests through supabase/functions/test/run.mjs`); return v; };

/** A signed time no earlier call of this test file used (SEC-REPLAY, migration 53): two calls of one request in one second are one signature. Never behind now. */
let lastT = 0;
export const freshT = (): number => (lastT = Math.max(lastT + 1, Math.floor(Date.now() / 1000)));

/** a test whose timers and sockets are the functions' own (AbortSignal.timeout, the Postgres client) */
export const t = (name: string, fn: () => void | Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

// ---------- tokens ----------
const b64u = (b: Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b;
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
let privKey: CryptoKey | null = null;
async function key(): Promise<CryptoKey> {
  if (!privKey) {
    const { kid: _k, alg: _a, ...jwk } = JSON.parse(env('TEST_JWK_PRIVATE'));
    privKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  return privKey;
}
export type MintOpts = { aal?: string; exp?: number; aud?: string | string[]; sub?: string; key?: CryptoKey; kid?: string; alg?: string; email?: string; session_id?: string };
/** 58c: the session a minted login holds (private.is_staff reads the JWT's session_id; the id is derived from the sub, a staff row's session is made for it) */
export const sessionOf = (sub: string): string => '58c00000' + sub.slice(8);
export async function mint(who: Who | null, o: MintOpts = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: o.alg ?? 'ES256', typ: 'JWT', kid: o.kid ?? 'test-key-1' };
  const payload = { sub: o.sub ?? (who ? SUB[who] : SUB.nobody), aal: o.aal ?? (who === 'staff' ? 'aal2' : 'aal1'), role: 'authenticated', session_id: o.session_id ?? sessionOf(o.sub ?? (who ? SUB[who] : SUB.nobody)), aud: o.aud ?? 'authenticated', exp: o.exp ?? now + 3600, iat: now, email: o.email ?? `${who ?? 'x'}@test` };
  const signing = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, o.key ?? await key(), new TextEncoder().encode(signing)));
  return `${signing}.${b64u(sig)}`;
}

// ---------- calling a function ----------
export type Handle = (req: Request) => Promise<Response>;
export type Answer = { status: number; json: Record<string, unknown> | null; text: string };
export async function call(handle: Handle, name: string, body: unknown, who: Who | null | { token: string | null } = null, init: { method?: string; raw?: string } = {}): Promise<Answer> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = who !== null && typeof who === 'object' ? who.token : (who ? await mint(who) : null);
  if (token) headers.authorization = `Bearer ${token}`;
  const method = init.method ?? 'POST';
  const res = await handle(new Request(`http://localhost/${name}`, { method, headers, body: method === 'GET' ? undefined : (init.raw ?? JSON.stringify(body)) }));
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try { json = JSON.parse(text); } catch { /* 204 or not JSON */ }
  return { status: res.status, json, text };
}

// ---------- the database, as the superuser (to seed and to look; the functions themselves step down to omnikom_fn) ----------
// deno-lint-ignore no-explicit-any
export type Sql = any;
export async function withSql<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = postgres(env('TEST_DB_URL'), { max: 1, prepare: false });
  try { return await fn(sql); } finally { await sql.end({ timeout: 2 }); }
}
/** the team row ids of workspace A (Agent One is member-a1's, Agent Two is member-a2's) */
export async function teamRows(): Promise<{ one: string; two: string }> {
  return await withSql(async sql => {
    const r = await sql`select c.id, v.data ->> 'name' as name from public.content_rows c join public.content_versions v on v.row_id = c.id and v.n = 1
      where c.workspace_id = ${WS_A} and c.collection = 'team'`;
    return { one: r.find((x: { name: string }) => x.name === 'Agent One').id, two: r.find((x: { name: string }) => x.name === 'Agent Two').id };
  });
}
export async function securityEvents(where: { actor?: string; code?: string; kind?: string } = {}): Promise<number> {
  return await withSql(async sql => {
    // events, not rows: a bucket of one source and minute holds one security_events row and counts every event in n (migration 20)
    const [r] = await sql`select coalesce(sum(n), 0)::int as n from public.security_event_counts
      where (${where.actor ?? null}::uuid is null or actor = ${where.actor ?? null}::uuid) and (${where.code ?? null}::text is null or code = ${where.code ?? null}::text) and (${where.kind ?? null}::text is null or kind = ${where.kind ?? null}::text)`;
    return r.n;
  });
}

// the claim row of ONE header's signature (the key is sha256 of the v1 value): a net count of rows cannot tell an insert from the purge that runs before it
export const claimOf = async (header: string) => { const v1 = /,v1=([0-9a-f]{64})$/.exec(header)![1]; const hash = await sha256(v1); return await withSql(async sql => (await sql`select count(*)::int as n from private.signature_seen where hash = ${hash}`)[0].n as number); };
export async function sha256(s: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join(''); }
// ---------- the fake outside services ----------
export const fake = {
  async recorded(): Promise<{ github: { path: string; token: string; authorized: boolean; accept: string; body: { ref?: string; inputs?: Record<string, unknown>; event_type?: string; client_payload?: Record<string, unknown> } | null }[]; storage: { path: string; authorized: boolean }[]; removed: { prefixes: string[] | null; authorized: boolean }[] }> {
    return await (await fetch(`${env('TEST_FAKE_BASE')}/__recorded`)).json();
  },
  async reset() { await (await fetch(`${env('TEST_FAKE_BASE')}/__reset`, { method: 'POST' })).text(); },
  async githubStatus(code: number) { await (await fetch(`${env('TEST_FAKE_BASE')}/__github-status?code=${code}`, { method: 'POST' })).text(); },
  async removeStatus(code: number, delay = 0) { await (await fetch(env('TEST_FAKE_BASE') + '/__remove-status?code=' + code + '&delay=' + delay, { method: 'POST' })).text(); },
};

/** What the fake CRM webhook and the fake Auth admin API recorded (slice 5.2). */
export type AuthMail = { kind: 'invite' | 'otp'; authorized: boolean; email: string | null; data: Record<string, unknown> | null; create_user: boolean | null };
export type Hook = { path: string; signature: string | null; contentType: string | null; body: string };
export const hooks = {
  async recorded(): Promise<{ hooks: Hook[]; redirected: number; authLinks: { authorized: boolean; type: string | null; email: string | null; data?: Record<string, unknown> | null }[]; authMails: AuthMail[];
    authReads: { id: string; authorized: boolean }[]; authUpdates: { id: string; authorized: boolean; user_metadata: Record<string, unknown> | null }[] }> {
    return await (await fetch(`${env('TEST_FAKE_BASE')}/__recorded`)).json();
  },
  /** the webhook answers this status; mode 'redirect' answers 302 to a second address whose hits are counted; delay in ms */
  async answer(status: number, o: { mode?: 'redirect'; delay?: number } = {}) {
    await (await fetch(`${env('TEST_FAKE_BASE')}/__hook?status=${status}&mode=${o.mode ?? ''}&delay=${o.delay ?? 0}`, { method: 'POST' })).text();
  },
  /** Auth's mail calls (invite, otp) answer this status from now on (200 = sent) */
  async mailStatus(status: number) { await (await fetch(`${env('TEST_FAKE_BASE')}/__auth-mail?status=${status}`, { method: 'POST' })).text(); },
  /** Auth's admin invite will create this login (id and email, in this run's database, as GoTrue would) and answer its id, or fail with this status */
  async authUser(email: string, id: string, status = 200) {
    await (await fetch(`${env('TEST_FAKE_BASE')}/__auth-user?email=${encodeURIComponent(email)}&id=${id}&status=${status}&db=${encodeURIComponent(env('TEST_DB_URL'))}`, { method: 'POST' })).text();
  },
  /** Auth's record of a login that exists (S1-E): confirmed or not; its read and its user-data write answer these statuses (200 = fine) */
  async login(id: string, o: { confirmed?: boolean; read?: number; update?: number } = {}) {
    await (await fetch(`${env('TEST_FAKE_BASE')}/__auth-login?id=${id}&confirmed=${o.confirmed === false ? 0 : 1}&read=${o.read ?? 200}&update=${o.update ?? 200}`, { method: 'POST' })).text();
  },
};
/** A fetch that sends a call meant for https://<any host>/<path> to the fake webhook instead (the function's own code, with its own headers and options, runs unchanged). */
export const toFakeHook: typeof fetch = (input, init) => {
  const u = new URL(String(input));
  return fetch(`${env('TEST_FAKE_BASE')}/hook${u.pathname}${u.search}`, init);
};
/** the newest version number of a row (what an editor that has just loaded it would send as `base`) */
export async function newest(row: string): Promise<number> {
  return await withSql(async sql => (await sql`select max(n)::int as n from public.content_versions where row_id = ${row}::uuid`)[0].n);
}
export function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error('ASSERT: ' + msg); }
export function eq<T>(got: T, want: T, msg: string) { if (got !== want) throw new Error(`ASSERT: ${msg}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }

// ---------- the lead form (work order 01) ----------
// The CLI's seed contract has no forms; migration 14 keeps only the answers a form declares, so the tests that send answers give workspaces A and B
// a contact form first (idempotent). leadColumns is the ordered list contracts/validate.mjs writes into a resolved contract.
export const CRM_FORMS = { contact: { fields: { name: { type: 'text' }, email: { type: 'email' }, phone: { type: 'phone' },
  budget: { type: 'enum', options: ['high', 'low'] }, rooms: { type: 'number', min: 0, max: 20 }, wants: { type: 'choice', options: ['Pool', 'Garden'], multi: true },
  note: { type: 'text', column: false } }, leadTypeFrom: { field: 'budget', map: { high: 'buy', low: 'listing-question' } } } };
// Work order 20: the business's own lead type and status lists (the contract's crm block). The CLI's seed contract has none, so the tests that need a status other
// than the platform floor (not-contacted, spam) put these in with the forms. The contact form's `budget` answer picks the lead type: high is buy, low is listing-question.
export const CRM_LISTS = {
  lead_types: [{ key: 'enquiry', label: 'Enquiry' }, { key: 'buy', label: 'Buy a home' }, { key: 'sell', label: 'Sell a home' }, { key: 'listing-question', label: 'Question about a listing' }],
  statuses: [
    { key: 'not-contacted', label: 'Not contacted yet', stage: 'new', needsDate: false, needsWho: false, needsText: false },
    { key: 'contacted', label: 'Contacted', stage: 'working', needsDate: false, needsWho: true, needsText: false },
    { key: 'qualified', label: 'Qualified', stage: 'working', needsDate: false, needsWho: false, needsText: false },
    { key: 'call-back', label: 'Call back', stage: 'working', needsDate: true, needsWho: false, needsText: false },
    { key: 'interested', label: 'Interested in something specific', stage: 'working', needsDate: false, needsWho: false, needsText: true },
    { key: 'closed', label: 'Closed', stage: 'outcome', needsDate: false, needsWho: false, needsText: false },
  ],
};
export async function crmForms() {
  const lc = [{ key: 'budget' }, { key: 'rooms' }, { key: 'wants' }, { key: 'note' }];
  await withSql(sql => sql`update public.site_contracts set resolved = resolved || jsonb_build_object('forms', ${CRM_FORMS}::jsonb, 'leadColumns', ${lc}::jsonb, 'crm', ${CRM_LISTS}::jsonb)
    where workspace_id in (${WS_A}::uuid, ${WS_B}::uuid) and active`);
}

// ---------- photos ----------
export async function photoContract() {
  await withSql(sql => sql`update public.site_contracts set resolved = jsonb_set(resolved, '{collections,listings,fields,photo}', '{"type":"image","media":{"minWidth":1200,"rightsConfirm":true}}'::jsonb) where workspace_id = ${WS_A} and active`);
}
export async function mkMedia(ws: string, o: { width?: number | null; processed?: boolean; exif?: boolean; rights?: boolean } = {}): Promise<string> {
  return await withSql(async sql => {
    const [m] = await sql`insert into public.media (workspace_id, path, width, processed, exif_stripped, rights_confirmed, uploaded_by)
      values (${ws}::uuid, ${ws}::text || '/' || gen_random_uuid()::text || '.jpg', ${o.width ?? null}, ${o.processed ?? false}, ${o.exif ?? false}, ${o.rights ?? false}, ${SUB['owner-a']}::uuid) returning id`;
    return m.id;
  });
}

