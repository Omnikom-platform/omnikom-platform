// Which wall mutants a changed migration reaches, and a pool that runs at most N async jobs at once (CI-DIET-4 B3).
// A mutant is [name, find, replace] or [name, [[find, replace], ...]]; it is reached when ANY of its find texts occurs in a changed file.
export function wallsForChanged(mutants, changed, read) {
  const texts = changed.map(f => read(f) || '');
  const finds = m => (Array.isArray(m[1]) ? m[1].map(p => p[0]) : [m[1]]);
  return mutants.filter(m => finds(m).some(x => typeof x === 'string' && x && texts.some(t => t.includes(x))));
}

// fn(item, index) for every item, at most `jobs` at once; the results come back in input order.
export async function pool(items, jobs, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs | 0 || 1, items.length)) }, worker));
  return out;
}
