// staging probe anon-exec | staging probe function SCHEMA.NAME   (DOORS part D) the two read-only probes of the staging database, in the CLI.
// Only five fixed SQL texts are ever sent (two for anon-exec, three for function, the name put into them only after the strict pattern); every psql call carries
// PGOPTIONS default_transaction_read_only=on; the URL is read by variable name, goes to psql by PG* variables (never argv) and is never printed (it is cut out of every output line, also psql's own).
// No target. Exit 0 ok, 1 psql failed, 2 usage, 3 BLOCKED (no URL variable). Test seam: ctx.spawn.
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { pgEnv } from '../lib/sql.mjs';

export const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,62}\.[A-Za-z_][A-Za-z0-9_]{0,62}$/;
export const READ_ONLY = '-c default_transaction_read_only=on';
export const ANON_SQL = `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')  owner=' || pg_get_userbyid(p.proowner) || coalesce('  ext=' || e.extname, '')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
left join pg_depend d on d.objid = p.oid and d.deptype = 'e' left join pg_extension e on e.oid = d.refobjid
where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1`;
export const ANON_ACL_SQL = "select defaclrole::regrole || ' ' || coalesce(defaclnamespace::regnamespace::text, '(all)') || ' ' || defaclobjtype::text || ' ' || defaclacl::text from pg_default_acl";
export const FN_SQL = {
  acl: n => `select coalesce(p.proacl::text, '(default)') from pg_proc p where p.oid = '${n}'::regproc`,
  triggers: n => `select string_agg(evtname || ' on ' || evtevent || ' enabled=' || evtenabled::text, ', ') from pg_event_trigger where evtfoid = '${n}'::regproc`,
  definition: n => `select pg_get_functiondef('${n}'::regproc)`,
};

const urlOf = env => env.STAGING_DB_URL_DIRECT || env.STAGING_DB_URL;

export async function stagingGroup(ctx) {
  const [, sub, what, name, ...extra] = ctx.positionals;
  for (const k of Object.keys(ctx.flags)) if (k !== 'json') throw new Usage('staging probe takes no --' + k);
  const USAGE = 'staging probe anon-exec | staging probe function SCHEMA.NAME';
  if (sub !== 'probe') throw new Usage(USAGE);
  if (what === 'anon-exec') { if (name !== undefined) throw new Usage(USAGE); }
  else if (what === 'function') { if (extra.length || !NAME_PATTERN.test(name || '')) throw new Usage('the function name must be SCHEMA.NAME, letters, digits and _ only; ' + USAGE); }
  else throw new Usage(USAGE);
  const url = urlOf(ctx.env);
  if (!url) throw new Blocked('STAGING_DB_URL_DIRECT is not set (read by name)', 'run it through node tools/with-env.mjs "<env file>" -- ...');
  // psql's own errors name the host alone, and a pooler user holds the project ref: cut the whole URL, then the host, the user, the password and each long label of the host
  const cut = [url];
  try { const u = new URL(url); const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
    const user = dec(u.username);   // a plain role name (postgres) is a word the probes show; a pooler user (role.ref) is cut, with its ref
    cut.push(u.hostname, dec(u.password), ...u.hostname.split('.'), ...(user.includes('.') ? [user, ...user.split('.').slice(1)] : []));
  } catch { /* an URL that does not parse is cut whole only */ }
  const cuts = [...new Set(cut)].filter(s => s.length >= 8 && s !== 'supabase').sort((a, b) => b.length - a.length);
  const scrub = t => cuts.reduce((s, c) => s.split(c).join('<db>'), String(t || '')).split(url).join('<db url>');
  const env = { ...ctx.env, ...pgEnv(url), PGOPTIONS: READ_ONLY };   // the URL goes by PG* variables, never argv (CLI-HARDEN H3)
  const q = (sql, stop) => {
    const argv = ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql];   // every argument in one const array the psql argv gate reads
    if (!stop) argv.splice(argv.indexOf('-v'), 2);   // no ON_ERROR_STOP when the caller does not stop on an error
    const r = ctx.spawn('psql', argv, { encoding: 'utf8', timeout: 60000, windowsHide: true, env });
    if (r.error) return { ok: false, text: 'could not run psql: ' + scrub(r.error.code || r.error.message).slice(0, 200) };
    return r.status === 0 ? { ok: true, text: scrub(r.stdout).trim() } : { ok: false, text: scrub(r.stderr || r.stdout).trim().slice(0, 300) };
  };
  const lines = [];
  if (what === 'anon-exec') {
    const a = q(ANON_SQL, true);
    if (!a.ok) return { ...result(false, 'FAILED', { lines: ['FAILED ' + a.text] }), exit: 1 };
    lines.push(...(a.text ? a.text.split(/\r?\n/).filter(Boolean) : ['(none)']));
    const d = q(ANON_ACL_SQL, false);
    lines.push('default ACLs:', d.ok ? d.text : 'ERR ' + d.text);
    return { ...result(d.ok, d.ok ? 'ok' : 'FAILED', { lines }), exit: d.ok ? 0 : 1 };
  }
  const parts = [['acl: ', FN_SQL.acl(name), false], ['event triggers using it: ', FN_SQL.triggers(name), true], ['definition:\n', FN_SQL.definition(name), false]];
  let ok = true;
  for (const [label, sql, none] of parts) {
    const r = q(sql, false); if (!r.ok) ok = false;
    const text = r.ok ? r.text : 'ERR ' + r.text;
    lines.push(label + (none && !text ? '(none)' : label === 'definition:\n' ? text.slice(0, 1500) : text));
  }
  return { ...result(ok, ok ? 'ok' : 'FAILED', { lines }), exit: ok ? 0 : 1 };
}

export const stagingText = o => o.data ? o.data.lines.join('\n') + '\n' : 'ERROR ' + (o.error || o.code) + '\n' + (o.unblock ? '  to unblock: ' + o.unblock + '\n' : '');
