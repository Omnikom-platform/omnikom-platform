// The mutant targets, counted without a mutation run: targetProblems(root, rows) names every row whose target text is not found exactly once.
// rows are the mutate.mjs table: [name, file (relative to root), exactText, replacement, sections, needs?]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function targetProblems(root, rows) {
  const out = [];
  for (const [name, file, target] of rows) {
    const f = join(root, file);
    const n = existsSync(f) ? readFileSync(f, 'utf8').split(target).length - 1 : 0;
    if (n !== 1) out.push(`${name}: target found ${n} times in ${file}`);
  }
  return out;
}
