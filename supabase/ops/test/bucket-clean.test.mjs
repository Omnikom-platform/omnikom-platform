// Tests for supabase/ops/bucket-clean.mjs with a fake sql and a fake fetch: no database, no network, no account.
// The fakes prove the RULES (refusals, batches, the TEST-client wall, what is sent); they do not prove the Storage API call itself:
// that stays UNPROVEN until JOB-7 step X1 runs it (--dry, then real) on the TEST workspace.
//   node supabase/ops/test/bucket-clean.test.mjs              the suite
//   node supabase/ops/test/bucket-clean.test.mjs --mutants    the suite, then every seeded fault (one rule broken in a copy): each must go red for the named check
// Exit 0 = every check passed (and, with --mutants, every fault was caught).
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REAL = resolve(HERE, '..', 'bucket-clean.mjs');
const IMPORTS = [   // the imports of the script, rewritten to file URLs in a mutant copy that lives in the temp folder
  ["'./promote-check.mjs'", pathToFileURL(resolve(HERE, '..', 'promote-check.mjs')).href],
  ["'../tests/e2e-cleanup.mjs'", pathToFileURL(resolve(HERE, '..', '..', 'tests', 'e2e-cleanup.mjs')).href],
];
let script = REAL;
const work = mkdtempSync(join(tmpdir(), 'omnikom-bucketclean-test-'));

const WS = '11111111-2222-3333-4444-555555555555';
const REF = 'abcdefgh';
const KEY = 'SEED-service-key-0042';
const DBURL = 'postgres://postgres.' + REF + ':SEED-pw-77@db.example.test:5432/postgres';
const ENV = { STAGING_SUPABASE_REF: REF, STAGING_DB_URL: DBURL, STAGING_SUPABASE_SECRET_KEY: KEY };
const names = n => Array.from({ length: n }, (_, i) => WS + '/run-1/file-' + String(i).padStart(3, '0') + '.json');

// the fake world: storage.objects rows (bucket, name), workspaces (id, name); a fake sql and a fake fetch over it
function world({ rows, wsName = 'TEST Bucket Client', stuck = false, strays = [], failDelete = false }) {
  const w = { rows: rows.map(name => ({ bucket: 'audit', name })), calls: [], sqls: [] };
  for (const s of strays) w.rows.push({ bucket: 'audit', name: s });   // names the listing returns although they are not under <uuid>/
  w.exec = (url, sql) => {
    w.sqls.push(String(sql));
    if (/from public\.workspaces/.test(sql)) return JSON.stringify(sql.includes(WS) ? [wsName] : []);
    if (/from storage\.objects/.test(sql)) {
      const b = /bucket_id = '([^']*)'/.exec(sql);
      const stray = new Set(strays);
      return JSON.stringify(w.rows.filter(r => b && r.bucket === b[1] && (r.name.startsWith(WS + '/') || stray.has(r.name))).map(r => r.name));
    }
    throw new Error('unexpected sql');
  };
  w.fetch = async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    w.calls.push({ url: String(url), method: init && init.method, headers: init && init.headers, prefixes: body && body.prefixes });
    if (failDelete) return { ok: false, status: 500, text: async () => 'boom' };
    if (!stuck) { const gone = new Set(body.prefixes); w.rows = w.rows.filter(r => !(r.bucket === 'audit' && gone.has(r.name))); }
    return { ok: true, status: 200, text: async () => '[]' };
  };
  return w;
}

async function go(argv, w, env = ENV) {
  const mod = await import(pathToFileURL(script).href + '?x=' + Math.random());
  const out = [], err = [];
  let code;
  try { code = await mod.main(argv, env, m => out.push(String(m)), m => err.push(String(m)), { exec: w.exec, fetch: w.fetch }); }
  catch (e) { code = 'threw: ' + String((e && e.message) || e).slice(0, 200); }
  return { code, out: out.join('\n'), err: err.join('\n'), all: out.join('\n') + '\n' + err.join('\n') };
}
const show = r => 'code ' + r.code + ' | ' + r.all.replace(/\n/g, ' / ').slice(0, 300);
const ARGS = ['--target', 'staging', '--workspace', WS];
const untouched = w => w.sqls.length === 0 && w.calls.length === 0;

async function suite() {
  const results = [];
  const t = (name, ok, detail) => results.push({ name, ok: !!ok, detail: ok ? '' : String(detail || '') });

  // 1 target other than staging
  let w = world({ rows: names(3) });
  let r = await go(['--target', 'production', '--workspace', WS], w, { ...ENV, PROD_DB_URL: DBURL.replace(REF, 'prodref') });
  let r2 = await go(['--workspace', WS], world({ rows: [] }));
  t('1 a target other than staging is exit 2 before any read or write', r.code === 2 && untouched(w) && r2.code === 2, show(r) + ' || ' + show(r2));
  w = world({ rows: names(3) });
  r = await go(ARGS, w, { ...ENV, PROD_DB_URL: DBURL });
  t('1b a staging database url equal to a PROD_ url is exit 2 before any read or write', r.code === 2 && untouched(w), show(r));

  // 2 workspace that is not exactly one uuid
  const bad = ['', WS + '/', WS + '%', '*', '%', WS + '/x', 'abc', WS + '*', "' or 1=1 --", WS.toUpperCase().slice(0, 35)];
  let allOk = true, why = '';
  for (const b of bad) {
    const ww = world({ rows: names(3) });
    const x = await go(['--target', 'staging', '--workspace', b], ww);
    if (x.code !== 2 || !untouched(ww)) { allOk = false; why += '[' + b + '] ' + show(x) + '\n'; }
  }
  const two = world({ rows: [] });
  const x2 = await go([...ARGS, '--workspace', WS.replace('5555', '6666')], two);   // a second --workspace is not one uuid
  t('2 a workspace that is not exactly one uuid is exit 2 before any read or write', allOk && x2.code === 2 && untouched(two), why + show(x2));

  // 3 bucket is the constant audit: every sql reads audit, every delete goes to /object/audit
  w = world({ rows: names(2) });
  w.rows.push({ bucket: 'media', name: WS + '/media-file.jpg' });
  r = await go(ARGS, w);
  const listSql = w.sqls.filter(s => /storage\.objects/.test(s));
  t('3 only the audit bucket is read and removed from', r.code === 0 && listSql.length === 2 && listSql.every(s => s.includes("bucket_id = 'audit'"))
    && w.calls.length === 1 && w.calls[0].url === 'https://' + REF + '.supabase.co/storage/v1/object/audit'
    && w.rows.some(x => x.bucket === 'media'), show(r) + ' ' + JSON.stringify(w.calls.map(c => c.url)));
  const flag = await go([...ARGS, '--bucket', 'media'], world({ rows: names(1) }));
  t('3b a --bucket flag does not exist: it is exit 2', flag.code === 2, show(flag));

  // 4 a listed name outside <uuid>/ is never sent
  const stray = ['other-ws/run-1/x.json', WS.slice(0, 35) + '9/y.json', WS + 'x/z.json'];
  w = world({ rows: names(4), strays: stray });
  r = await go(ARGS, w);
  const sent = w.calls.flatMap(c => c.prefixes || []);
  t('4 a name that does not start with <uuid>/ is never sent to the delete', r.code === 0 && sent.length === 4 && sent.every(n => n.startsWith(WS + '/')) && !stray.some(n => sent.includes(n)), show(r) + ' sent ' + sent.length);

  // 5 dry
  w = world({ rows: names(7) });
  r = await go([...ARGS, '--dry'], w);
  t('5 --dry lists, prints the count, and sends no delete', r.code === 0 && r.out.includes('objects under ' + WS + '/: 7') && w.calls.length === 0 && w.rows.length === 7, show(r) + ' calls ' + w.calls.length);

  // 6 real run in batches
  w = world({ rows: names(250) });
  r = await go(ARGS, w);
  const sizes = w.calls.map(c => (c.prefixes || []).length);
  const sentAll = w.calls.flatMap(c => c.prefixes || []);
  t('6 250 names are deleted in 3 calls of 100, 100, 50, exactly the listed names, and it prints left: 0',
    r.code === 0 && sizes.join(',') === '100,100,50' && new Set(sentAll).size === 250 && names(250).every(n => sentAll.includes(n))
    && w.calls.every(c => c.method === 'DELETE') && r.out.includes('objects under ' + WS + '/: 250') && r.out.includes('left: 0'), show(r) + ' sizes ' + sizes.join(','));
  const c0 = w.calls[0] || { headers: {} };
  t('6b the delete carries the key by name in headers only; nothing printed holds the key, the url or the password',
    JSON.stringify(c0.headers).includes(KEY) && ![KEY, DBURL, 'SEED-pw-77', 'db.example.test'].some(s => r.all.includes(s)), show(r));

  // 7 left-over
  w = world({ rows: names(5), stuck: true });
  r = await go(ARGS, w);
  t('7 a left-over after the delete is exit 1 and prints the count left', r.code === 1 && r.out.includes('left: 5'), show(r));
  w = world({ rows: names(5), failDelete: true });
  r = await go(ARGS, w);
  t('7b a delete the API refuses is exit 1', r.code === 1 && !r.all.includes(KEY), show(r));

  // 8 the TEST client wall
  for (const [label, nm] of [['a real client name', 'Mary Smith Realty'], ['a lower-case test', 'test Bucket'], ['TEST without the space', 'TESTING Realty'], ['an empty name', '']]) {
    w = world({ rows: names(3), wsName: nm });
    r = await go(ARGS, w);
    const rd = await go([...ARGS, '--dry'], world({ rows: names(3), wsName: nm }));
    t('8 ' + label + ' is exit 2, nothing listed, nothing removed (real run and --dry)',
      r.code === 2 && w.calls.length === 0 && !w.sqls.some(s => /storage\.objects/.test(s)) && w.rows.length === 3 && rd.code === 2 && !/objects under/.test(r.all + rd.all), show(r) + ' || ' + show(rd));
  }
  w = world({ rows: [], wsName: 'TEST x' });
  r = await go(['--target', 'staging', '--workspace', '99999999-9999-9999-9999-999999999999'], w);
  t('8b a workspace that does not exist is exit 2, nothing listed', r.code === 2 && w.calls.length === 0 && !w.sqls.some(s => /storage\.objects/.test(s)), show(r));

  // 9 nothing to remove
  w = world({ rows: [] });
  r = await go(ARGS, w);
  t('9 nothing under the prefix is exit 0 with left: 0 and no delete', r.code === 0 && r.out.includes('objects under ' + WS + '/: 0') && r.out.includes('left: 0') && w.calls.length === 0, show(r));

  // 10 unset names are BLOCKED
  r = await go(ARGS, world({ rows: [] }), { STAGING_SUPABASE_REF: REF, STAGING_DB_URL: DBURL });
  t('10 an unset STAGING_SUPABASE_SECRET_KEY is exit 3 (BLOCKED), nothing sent', r.code === 3, show(r));
  return results;
}

const MUTANTS = [
  ['bucket-clean runs on a target other than staging', [["target !== 'staging'", 'false']], /^1 /],
  ['bucket-clean takes a prefix that is not one uuid', [["if (!UUID.test(ws || ''))", 'if (false)']], /^2 /],
  ['bucket-clean removes from another bucket', [["const BUCKET = 'audit';", "const BUCKET = 'media';"]], /^3 /],
  ['bucket-clean sends a name outside <uuid>/', [['.filter(n => n.startsWith(ws + ' + "'/'" + '))', '']], /^4 /],
  ['bucket-clean removes on --dry', [['if (dry)', 'if (false)']], /^5 /],
  ["bucket-clean removes a real client's files", [["if (!wsName.startsWith('TEST '))", 'if (false)']], /^8 /],
  ['bucket-clean sends batches of 1000', [['const BATCH = 100;', 'const BATCH = 1000;']], /^6 /],
  ['bucket-clean calls a left-over green', [['return left === 0 ? 0 : 1;', 'return 0;']], /^7 /],
];

let exit = 0;
try {
  const base = await suite();
  for (const r of base) console.log((r.ok ? 'ok  ' : 'FAIL') + ' ' + r.name + (r.ok ? '' : '\n     ' + r.detail.replace(/\n/g, '\n     ')));
  const failed = base.filter(r => !r.ok).length;
  console.log(failed ? '\nBUCKET-CLEAN TESTS FAILED: ' + failed + ' of ' + base.length : '\nBUCKET-CLEAN TESTS OK: ' + base.length + ' checks');
  if (failed) exit = 1;

  if (process.argv.includes('--mutants') && !exit) {
    const source = readFileSync(REAL, 'utf8');
    let caught = 0, n = 0;
    for (const [name, pairs, expectRed] of MUTANTS) {
      let text = source, applied = true;
      for (const [from, to] of pairs) {
        if (text.split(from).length !== 2) { console.log('MISSED  ' + name + ': the patch did not apply (target text found ' + (text.split(from).length - 1) + ' times, not once: ' + from.slice(0, 50) + ')'); applied = false; break; }
        text = text.split(from).join(to);
      }
      if (applied) for (const [quoted, url] of IMPORTS) {
        if (!text.includes(quoted)) { console.log('MISSED  ' + name + ': the import ' + quoted + ' was not found to rewrite'); applied = false; break; }
        text = text.split(quoted).join("'" + url + "'");
      }
      if (!applied) { exit = 1; continue; }
      const copy = join(work, 'mutant-' + (n++) + '.mjs');
      writeFileSync(copy, text);
      script = copy;
      let res;
      try { res = await suite(); } finally { script = REAL; }
      const red = res.filter(r => !r.ok);
      const nums = red.map(r => r.name.split(' ')[0]);
      if (red.some(r => expectRed.test(r.name))) { caught++; console.log('caught  ' + name + '  [first FAIL: check ' + nums[0] + '; all red: ' + nums.join(',') + ']'); }
      else { exit = 1; console.log('MISSED  ' + name + '  (' + (red.length ? 'red, but not the expected check: ' + red[0].name : 'still green') + ')'); }
    }
    console.log(exit ? '\nMUTANTS: not all caught (' + caught + ' of ' + MUTANTS.length + ')' : '\nMUTANTS OK: ' + caught + ' of ' + MUTANTS.length + ' caught, each red for the named reason');
  }
} catch (e) {
  console.error('test run crashed: ' + ((e && e.stack) || e));
  exit = 2;
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(exit);
