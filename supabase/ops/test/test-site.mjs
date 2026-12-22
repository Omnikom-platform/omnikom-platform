// test-site.mjs: the staff actor of a seeding (tools/omnikom-cli/lib/staff-actor.mjs through sites/test-demo-a/stage.mjs) and the weekly check of the
// published test site (sites/test-demo-a/drift.mjs, a step of keepalive.yml), on a tiny local database. Called by 6b-drill.test.mjs.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startCluster } from './6b-cluster.mjs';

const WS = 'aaaaaaaa-0000-0000-0000-000000000000', TEST_STAFF = '00000000-0000-0000-0000-00000000005f', OTHER = '11111111-1111-4111-8111-111111111111', PLAIN = '22222222-2222-4222-8222-222222222222';
const q = v => "'" + String(v).replace(/'/g, "''") + "'";

export function testSiteTests({ check, repo }) {
  const cluster = startCluster({ label: '6b-test-site' });
  const node = (db, file, args) => { const r = spawnSync(process.execPath, [join(repo, 'sites', 'test-demo-a', file), ...args], { cwd: repo, encoding: 'utf8', timeout: 2 * 60 * 1000, env: { ...process.env, STAGING_DB_URL: cluster.url(db) } }); return { exit: r.status, all: r.stdout + r.stderr }; };
  try {
    // ---- the staff actor: one login = that one; more = only the one named; an address never comes back in the output
    cluster.createDb('actor');
    const made = cluster.sql('actor', 'create schema auth; create table auth.users (id uuid primary key, email text); create table public.staff (user_id uuid primary key, created_at timestamptz default now()); create table public.workspaces (id uuid primary key, slug text);'
      + 'insert into auth.users values (' + q(TEST_STAFF) + ", 'staff@omnikom'), (" + q(OTHER) + ", 'second.person@example.test'), (" + q(PLAIN) + ", 'plain@example.test'); insert into public.staff (user_id) values (" + q(TEST_STAFF) + ');');
    const stage = (...a) => node('actor', 'stage.mjs', ['--dry-run', ...a]);
    const past = r => r.exit === 1 && /workspace A is not on this database/.test(r.all);   // the next check of stage.mjs: the actor was accepted
    const one = stage();
    cluster.sql('actor', 'insert into public.staff (user_id) values (' + q(OTHER) + ');');
    const two = stage(), name = stage('--actor', 'staff'), mail = stage('--actor', 'Second.Person@example.test'), id = stage('--actor', OTHER);
    const plain = stage('--actor', 'plain@example.test'), gone = stage('--actor', 'nobody.here@example.test'), junk = stage('--actor', 'secret-word'), empty = stage('--actor');
    check('actor: one staff login is taken as it was; a second one stops the run and names --actor', made.ok && past(one) && two.exit === 1 && /2 staff logins exist/.test(two.all) && /--actor/.test(two.all), JSON.stringify({ made, one, two }));
    check('actor: with two, the seeded name, an address (any case) or an id picks the login', [name, mail, id].every(past), JSON.stringify({ name, mail, id }));
    check('actor: a login that is not staff, an unknown one, a word and an empty flag are refused', [plain, gone, junk, empty].every(r => r.exit !== 0 && !past(r)) && /names no staff login/.test(plain.all) && /names no staff login/.test(gone.all) && junk.exit === 2 && empty.exit === 2, JSON.stringify({ plain, gone, junk, empty }));
    check('actor: no output holds an address or the word given', [one, two, name, mail, id, plain, gone, junk, empty].every(r => !/example\.test|staff@omnikom|secret-word/i.test(r.all)), '');

    // ---- the published test site against the repository's files
    const site = f => JSON.parse(readFileSync(join(repo, 'sites', 'test-demo-a', f), 'utf8'));
    const wanted = site('rows.json'), contract = site('contract.json');
    const uid = n => '33333333-3333-4333-8333-' + String(n).padStart(12, '0'), idOf = new Map(wanted.map((w, i) => [w.id, uid(i + 1)])), LOGO = uid(900), TWO = uid(901), JOB = uid(902);
    const refs = v => typeof v === 'string' && v.startsWith('ref:') ? (v === 'ref:media-logo' ? LOGO : idOf.get(v.slice(4))) : Array.isArray(v) ? v.map(refs) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, refs(x)])) : v;
    let n = 0;
    // change(rows, state): one made-up difference; the rest is what a run of our own end-to-end test leaves behind
    const run = change => {
      const rows = wanted.map(w => ({ id: idOf.get(w.id), key: w.id, collection: w.collection, data: refs(structuredClone(w.data)) }));
      rows.find(r => r.key === 'page-contact').data.sections.contact.heading = '5.4 flows mfx2k1 live';
      rows.push({ id: TWO, key: 'two', collection: 'team', data: { name: 'Agent Two', slug: 'agent-two', role: 'Agent' } });
      const st = { contract: structuredClone(contract), jobs: true };
      if (change) change(rows, st);
      const db = 'site' + ++n;
      cluster.createDb(db);
      const s = cluster.sql(db, 'create table public.workspaces (id uuid primary key, slug text); create table public.content_rows (id uuid primary key, workspace_id uuid, collection text, deleted_at timestamptz); create table public.content_versions (row_id uuid, n int, data jsonb);'
        + 'create table public.members (workspace_id uuid, user_id uuid, team_row_id uuid); create table public.media (id uuid primary key, workspace_id uuid); create table public.site_contracts (workspace_id uuid, version int, active boolean, contract jsonb);'
        + 'create table public.publish_jobs (id uuid primary key, workspace_id uuid, state text, snapshot jsonb, created_at timestamptz);'
        + 'insert into public.workspaces values (' + q(WS) + ", 'test-demo-a'); insert into public.media values (" + q(LOGO) + ',' + q(WS) + ');'
        + 'insert into public.members values (' + q(WS) + ", '00000000-0000-0000-0000-0000000000a2', " + q(TWO) + ');'
        + 'insert into public.site_contracts values (' + q(WS) + ', 1, true, ' + q(JSON.stringify(st.contract)) + ');'
        + rows.map(r => 'insert into public.content_rows values (' + q(r.id) + ',' + q(WS) + ',' + q(r.collection) + ', null); insert into public.content_versions values (' + q(r.id) + ', 1, ' + q(JSON.stringify(r.data)) + '), (' + q(r.id) + ", 2, '{\"draft\":\"not published\"}');").join('\n')
        + (st.jobs ? 'insert into public.publish_jobs values (' + q(JOB) + ',' + q(WS) + ", 'done', " + q(JSON.stringify(Object.fromEntries(rows.map(r => [r.id, 1])))) + ", now() - interval '1 day'), (" + q(uid(903)) + ',' + q(WS) + ", 'failed', '{}', now());" : ''));
      const count = () => cluster.sql(db, 'select count(*) from public.content_versions').out;
      const before = count(), r = node(db, 'drift.mjs', []);
      return { ...r, setup: s.ok ? '' : s.err, same: before === count(), errs: r.all.split('\n').filter(l => l.startsWith('::error::')) };
    };
    const byKey = (rows, k) => rows.find(r => r.key === k);
    const fine = run(), noTwo = run(rows => { rows.splice(rows.findIndex(r => r.key === 'two'), 1); });
    check('drift: the repository content, with the heading and the team row our own tests leave, is green and says what it left out', !fine.setup && fine.exit === 0 && fine.errs.length === 0 && /ignored: .*sections\.contact\.heading/.test(fine.all) && /ignored: .*Agent Two/.test(fine.all) && noTwo.exit === 0, JSON.stringify({ fine, noTwo }));
    const red = {
      'areas:alpha: intro': run(rows => { byKey(rows, 'area-alpha').data.intro = 'PRIVATE old text'; }),
      'pages:/contact/: sections.contact.heading': run(rows => { byKey(rows, 'page-contact').data.sections.contact.heading = 'PRIVATE heading by hand'; }),
      'pages:/contact/: title': run(rows => { byKey(rows, 'page-contact').data.title = 'PRIVATE title'; }),
      'team:agent-two: role': run(rows => { byKey(rows, 'two').data.role = 'PRIVATE role'; }),
      'listings:12-alpha-lane: agent': run(rows => { byKey(rows, 'listing-alpha').data.agent = TWO; }),
      'settings: logo.asset': run(rows => { byKey(rows, 'settings').data.logo.asset = uid(999); }),
      'notices:form-consent: not published': run(rows => { rows.splice(rows.findIndex(r => r.key === 'notice-form-consent'), 1); }),
      ['team ' + uid(950) + ': not in rows.json']: run(rows => { rows.push({ id: uid(950), key: 'x', collection: 'team', data: { name: 'PRIVATE person', slug: 'private-person', role: 'Agent' } }); }),
      'contract.json: site.PLANTED': run((rows, st) => { st.contract.site = { ...st.contract.site, PLANTED: 'PRIVATE' }; }),
      'no published test site': run((rows, st) => { st.jobs = false; }),
    };
    for (const [want, r] of Object.entries(red)) check('drift: red, one error line: ' + want, !r.setup && r.exit === 1 && r.errs.length === 1 && r.errs[0].includes(want), JSON.stringify(r));
    check('drift: no value of a row is printed, and nothing is written', Object.values(red).every(r => r.errs.length === 1 && !/PRIVATE|private-person/.test(r.all) && r.same), '');
    const down = spawnSync(process.execPath, [join(repo, 'sites', 'test-demo-a', 'drift.mjs')], { encoding: 'utf8', timeout: 2 * 60 * 1000, env: { ...process.env, STAGING_DB_URL: 'postgresql://who:PRIVATE@127.0.0.1:1/none' } });
    check('drift: a database that does not answer is red with its code, not green', down.status === 1 && /::error::.*CONNECT/.test(down.stdout) && !/PRIVATE/.test(down.stdout + down.stderr), down.stdout + down.stderr);
    // the ignored headings are the ones the end-to-end test types: a new text there must be added to drift.mjs
    const spec = readFileSync(join(repo, 'apps', 'dashboard', 'tests', 'site.spec.ts'), 'utf8');
    check('drift: the two ignored headings are those of site.spec.ts', spec.includes('`5.4 flows ${RUN} live`') && spec.includes('`b11 ${RUN} newer`'), '');
    const keep = readFileSync(join(repo, '.github', 'workflows', 'keepalive.yml'), 'utf8').replace(/\r/g, '');
    check('drift: keepalive.yml runs it with the staging database', /\n        env:\n          STAGING_DB_URL: \$\{\{ secrets\.STAGING_DB_URL \}\}\n        run: node sites\/test-demo-a\/drift\.mjs\n/.test(keep), '');
  } finally { cluster.stop(); }
}
