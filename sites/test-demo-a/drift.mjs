// Is the newest PUBLISHED test site on staging still the one of this folder (rows.json, contract.json)? READ ONLY; a step of keepalive.yml, every Monday.
//   STAGING_DB_URL by name (tools/with-env.mjs) -- node sites/test-demo-a/drift.mjs
// The newest done publish job is what the restore drill builds. Exit 0 = the same; 1 = one "::error::" line with row keys and field names, never a value.
// Mend: stage.mjs, then publish.mjs. What it leaves out, and why (nothing else):
//   1. sections.contact.heading of /contact/, only while it reads as our end-to-end test types it (apps/dashboard/tests/site.spec.ts publishes it at each run);
//   2. the team row Agent Two of member-a2: `omnikom seed test` makes it for that login (seed.mjs AGENT_TWO) and the same test publishes it. It may be
//      there or not; when it is there its fields are compared with the seed's;
//   3. the id of the logo: rows.json cannot know it. It must be a media row of this workspace.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSql, uuidLit } from '../../tools/omnikom-cli/lib/sql.mjs';
import { PERSONS } from '../../tools/omnikom-cli/lib/identity.mjs';
import { AGENT_TWO, WS_A } from '../../tools/omnikom-cli/commands/seed.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEST_HEADING = /^(5\.4 flows [a-z0-9]+ live|b11 [a-z0-9]+ newer)$/;
const red = m => { console.log(`::error::${m}`); process.exit(1); };
if (!process.env.STAGING_DB_URL) red('test site check: STAGING_DB_URL is not set (read by name)');
const sql = makeSql({ url: process.env.STAGING_DB_URL, readOnly: true });
const q = query => { const r = sql.rows(query); if (!r.ok) red(`test site check: the database did not answer: ${r.code}`); return r.rows; };
const file = f => JSON.parse(readFileSync(join(HERE, f), 'utf8'));
const ws = uuidLit(WS_A);

// the names of the fields that differ; a name that is not a plain one is masked
const diff = (a, b, at = '') => {
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diff(a[k], b[k], (at ? at + '.' : '') + (/^[\w/-]{1,40}$/.test(k) ? k : '?')));
  return a === b ? [] : [at || 'all'];
};

const [job] = q(`select id from public.publish_jobs where workspace_id = ${ws} and state = 'done' and snapshot is not null order by created_at desc limit 1`);
if (!job) red('test site check: no published test site on this database');
const live = q(`select c.id, c.collection, v.data from public.publish_jobs j join public.content_rows c on c.workspace_id = j.workspace_id and j.snapshot ? c.id::text
  join public.content_versions v on v.row_id = c.id and v.n = (j.snapshot ->> c.id::text)::int where j.id = ${uuidLit(job.id)} order by c.collection, c.id`);
const media = new Set(q(`select id from public.media where workspace_id = ${ws}`).map(m => m.id));
const memberRow = q(`select team_row_id as id from public.members where workspace_id = ${ws} and user_id = ${uuidLit(PERSONS['member-a2'].sub)}`)[0]?.id;
const [active] = q(`select contract from public.site_contracts where workspace_id = ${ws} and active`);

const field = c => (c === 'settings' ? null : c === 'pages' ? 'path' : 'slug');   // what names a row; settings is the one row
const wanted = file('rows.json');
const hit = new Map(wanted.map(w => { const f = field(w.collection); return [w.id, live.find(r => r.collection === w.collection && (f === null || r.data[f] === w.data[f]))]; }));
const logo = hit.get('settings')?.data?.logo?.asset;
const refs = v => typeof v === 'string' && v.startsWith('ref:') ? (v === 'ref:media-logo' ? (media.has(logo) ? logo : v) : hit.get(v.slice(4))?.id ?? v)
  : Array.isArray(v) ? v.map(refs) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, refs(x)])) : v;

const found = [], ignored = [];
for (const w of wanted) {
  const r = hit.get(w.id), f = field(w.collection), key = f === null ? w.collection : `${w.collection}:${w.data[f]}`;
  if (!r) { found.push(`${key}: not published`); continue; }
  let fields = diff(r.data, refs(w.data));
  if (key === 'pages:/contact/' && fields.includes('sections.contact.heading') && TEST_HEADING.test(r.data.sections?.contact?.heading)) {
    fields = fields.filter(x => x !== 'sections.contact.heading');
    ignored.push(`${key} sections.contact.heading (typed by our end-to-end test)`);
  }
  if (fields.length) found.push(`${key}: ${fields.join(' ')}`);
}
const mine = new Set([...hit.values()].filter(Boolean).map(r => r.id));
for (const r of live) {
  if (mine.has(r.id)) continue;
  if (r.collection !== 'team' || r.id !== memberRow) { found.push(`${r.collection} ${r.id}: not in rows.json`); continue; }
  const fields = diff(r.data, AGENT_TWO.data);
  if (fields.length) found.push(`team:${AGENT_TWO.data.slug}: ${fields.join(' ')}`);
  else ignored.push(`team row ${AGENT_TWO.data.name} (the login member-a2 of omnikom seed test)`);
}
const c = active ? diff(active.contract, file('contract.json')) : ['no active contract'];
if (c.length) found.push(`contract.json: ${c.slice(0, 20).join(' ')}${c.length > 20 ? ` and ${c.length - 20} more` : ''}`);
for (const i of ignored) console.log(`ignored: ${i}`);
if (found.length) red(`the published test site differs from sites/test-demo-a (mend: stage.mjs, then publish.mjs): ${found.join('; ')}`);
console.log(`test site: the published rows (${live.length}) and the contract are those of sites/test-demo-a`);
