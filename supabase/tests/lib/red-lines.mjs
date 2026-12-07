// Which lines of a caught database mutant's output name the red check (used by supabase/tests/run-local.mjs; tested by red-lines.test.mjs).
// A red is a message part that starts with "ERROR:", or with "WARNING:  ERROR:" when it is not a PASS verdict or a "0 of n lines red" count.
export function redLines(out, { cap = 12 } = {}) {
  const text = String(out ?? '');
  const timedOut = text.includes('(ETIMEDOUT)');
  const distinct = [];
  for (const line of text.split('\n')) {
    const msg = line.replace(/^psql:.*?:\d+: /, '');
    if (/^(CONTEXT:|LINE \d+:|NOTICE:|DETAIL:|HINT:)/.test(msg)) continue;
    if (!/^(ERROR:|WARNING:  ERROR:)/.test(msg)) continue;
    if (/\bT\d+[a-z]*\s+PASS\s*$/.test(msg)) continue;
    if (/\b0 of \d+ lines red\s*$/.test(msg)) continue;
    if (!distinct.includes(line)) distinct.push(line);
  }
  const lines = distinct.slice(0, cap);
  return { lines, more: distinct.length - lines.length, named: lines.length > 0, timedOut };
}
