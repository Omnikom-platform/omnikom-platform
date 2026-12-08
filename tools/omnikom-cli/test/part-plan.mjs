// The part-plan glue (tools/part-plan/plan.mjs) proven inside the CLI suite: its own test file is run here, so a break is a FAIL line of this suite.
// It is imported by path, not at the top of run.mjs: a copy of the CLI (test/mutate.mjs) has no sibling tools/part-plan unless makeCopy carried it,
// and a missing file would then stop the whole suite at load instead of failing one check.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoOf } from './mutate-run.mjs';

export async function partPlanTests({ check, CLI_ROOT }) {
  let err = null;
  try { await import(pathToFileURL(join(repoOf(CLI_ROOT), 'tools', 'part-plan', 'test', 'plan.test.mjs')).href); } catch (e) { err = String(e && e.message || e); }
  check('part-plan: the glue equals lib-position plan() on every case, the half-filled position and the apply list [part-plan]', !err, err);
}
