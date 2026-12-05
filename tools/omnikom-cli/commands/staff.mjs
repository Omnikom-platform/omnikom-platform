// staff add <email> --pair <code>: the head writes a staff row's second factor (migration 59: public.staff.factor_id).
// The person signs in, enrols a TOTP factor and reads the pairing code on the screen; the head gives it here. The login is found by email,
// it needs exactly ONE verified totp factor in auth.mfa_factors, and the code must be the first 8 hex of sha256(factor id).
// No staff row: it is made with the factor. A row with no factor: the factor is written, nothing else changes. A row that has a factor:
// refused, nothing written. Every refusal writes nothing.
import { Usage } from '../lib/errors.mjs';
import { need } from '../lib/args.mjs';
import { lit, uuidLit } from '../lib/sql.mjs';
import { result, fromSql } from '../lib/ctx.mjs';
import { pairCode } from '../lib/pair.mjs';

const refuse = (code, error) => result(false, code, { error });

function add(ctx) {
  const email = ctx.positionals[2];
  if (!email || !email.includes('@')) throw new Usage('staff add <email> --pair <code>');
  const code = need(ctx.flags, 'pair');
  const sql = ctx.sql();
  const r = sql.rows(`select u.id as user_id, f.id as factor_id from auth.users u left join auth.mfa_factors f on f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified' where lower(u.email) = lower(${lit(email)})`);
  if (!r.ok) return fromSql(r);
  if (r.rows.length === 0) return refuse('NO-LOGIN', 'no login with this email');
  const factors = r.rows.map(x => x.factor_id).filter(Boolean);
  if (factors.length === 0) return refuse('NO-FACTOR', 'this login has no verified totp factor; it must enrol first');
  if (factors.length > 1) return refuse('MANY-FACTORS', `this login has ${factors.length} verified totp factors; it needs exactly one`);
  if (String(code).toLowerCase() !== pairCode(factors[0])) return refuse('PAIR-MISMATCH', 'the pairing code does not match the login\'s factor');
  const w = sql.exec(`insert into public.staff (user_id, factor_id) values (${uuidLit(r.rows[0].user_id)}, ${uuidLit(factors[0])}) on conflict (user_id) do update set factor_id = excluded.factor_id where public.staff.factor_id is null returning user_id;`);
  if (!w.ok) return fromSql(w);
  if (!w.out) return refuse('ALREADY-PAIRED', 'this staff row already has a factor; nothing was changed');
  return result(true, 'ok', { staff: r.rows[0].user_id, factorId: factors[0] });
}

export function staffGroup(ctx) {
  if (ctx.positionals[1] === 'add') return add(ctx);
  throw new Usage('staff add <email> --pair <code>');
}
