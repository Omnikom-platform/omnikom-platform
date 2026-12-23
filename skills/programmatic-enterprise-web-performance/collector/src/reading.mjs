// What a captured row reads, and the one way a capture file is written: a try that read nothing never replaces an earlier
// reading (the reading keeps its own date, the try is recorded beside it), and a row not read says `blocked`, which is
// what the gather gate counts. Node built-ins only: the adapter imports this without the collector's dependencies.
import fs from 'node:fs';
import path from 'node:path';

// why a row is not a reading; null = it is one
export function unread(row) {
  if (!row) return 'unreadable file';
  if (row.blocked) return String(row.blocked);
  if (row.status === 'BLOCKED') return String(row.reason || 'blocked');
  if (row.robotCheck === true) return 'robot check';
  if (row.listed === false) return row.read === true ? null : 'no rating read (not listed, or walled)';   // read: true = the page was read
  for (const [k, why] of [['suggestions', 'no suggestions returned'], ['organic', 'an empty results page'], ['regions', 'no region rows'], ['pack', 'no place read in the results list']]) if (Array.isArray(row[k]) && !row[k].length) return why;
  return null;
}

// `listed: false` is also a true "not listed", so it is not stamped blocked on its own file
const said = (row) => { const why = unread(row); return why && !row.blocked && row.listed !== false ? { ...row, blocked: why } : row; };
const keep = (old, row, un = unread) => {
  if (!old || unread(old) || !un(row)) return said(row);
  return { ...old, blockedTries: [...(old.blockedTries || []), { blocked: un(row), triedAt: Date.now(), capturedAt: row.capturedAt, title: row.title, extractError: row.extractError, robotCheck: row.robotCheck }] };
};
const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 1)); };
const was = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

// `un` (optional): a caller's own test of a try that read nothing, for a row `unread` takes as a reading (the profile's state "none")
export const writeReading = (file, row, un) => put(file, keep(was(file), row, un));
// a list with one row per directory (citations.json): the same rule per directory, and a row of a directory not asked stays
export function writeReadings(file, rows) {
  const old = [was(file)].flat().filter(Boolean);
  put(file, [...rows.map((r) => keep(old.find((o) => o.directory === r.directory), r)), ...old.filter((o) => !rows.some((r) => r.directory === o.directory))]);
}
