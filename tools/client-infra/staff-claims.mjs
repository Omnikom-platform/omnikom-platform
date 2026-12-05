// The claims a staff call in SQL carries (migration 59): the staff login plus the id of its paired live session.
// The id is read through the same query the CLI runs (identity.staffSessionSql), through the caller's own psql (the database URL stays in
// its environment); it goes into the claims only, never into a message, a log line or a file. No session = NoStaffSession, nothing runs.
import { claimsFor, staffSessionSql, NoStaffSession } from '../omnikom-cli/lib/identity.mjs';

// A failed psql call: only the line that starts with ERROR: goes into the message. psql echoes the failing statement after it
// ('LINE 1: ...'), and that echo can hold the claims and the session id.
export function psqlError(status, stderr, scrub) {
  const line = String(stderr || '').split('\n').find((l) => /ERROR:/.test(l)) || '';
  return new Error(scrub('psql exit ' + status + ': ' + line.replace(/^.*?(ERROR:)/, '$1').trim()));
}

export function staffClaims(staff, psql) {
  const sid = psql(staffSessionSql(staff));
  if (!sid) throw new NoStaffSession();
  return JSON.stringify({ ...claimsFor(staff), session_id: sid });
}
