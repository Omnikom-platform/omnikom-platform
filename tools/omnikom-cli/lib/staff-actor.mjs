// The staff login a seeding writes as (sites/test-demo-a/stage.mjs, `omnikom seed workspace`). One staff login: that one. More than one: only the one
// named by --actor (a seeded name such as staff, the login's address, or its id); never picked here. No message repeats what was given: it may be an address.
import { Usage, Blocked } from './errors.mjs';
import { isUuid } from './args.mjs';
import { lit, uuidLit } from './sql.mjs';
import { PERSONS } from './identity.mjs';

// -> { ok: true, actor: <user id> }, or the failed database answer as it came
export function staffActor(sql, wanted) {
  if (wanted === undefined) {
    const r = sql.rows('select user_id from public.staff');
    if (!r.ok) return r;
    if (r.rows.length !== 1) throw new Blocked(`seeding needs one staff actor: ${r.rows.length} staff logins exist`, 'name it with --actor <staff | its address | its id>');
    return { ok: true, actor: r.rows[0].user_id };
  }
  const named = typeof wanted === 'string' && Object.hasOwn(PERSONS, wanted) ? PERSONS[wanted].sub : isUuid(wanted) ? wanted : null;
  if (!named && !(typeof wanted === 'string' && wanted.includes('@'))) throw new Usage('--actor takes a seeded name (staff), an address or an id');
  const r = sql.rows(`select s.user_id from public.staff s join auth.users u on u.id = s.user_id where ${named ? `u.id = ${uuidLit(named)}` : `lower(u.email) = lower(${lit(wanted)})`}`);
  if (!r.ok) return r;
  if (r.rows.length !== 1) throw new Blocked('--actor names no staff login on this database', 'check the name, address or id');
  return { ok: true, actor: r.rows[0].user_id };
}
