// Test helper of psql-env.mjs: makes one script of tools/client-infra issue its first psql calls (run under psql-hook.mjs; nothing connects).
//   node --import ./psql-hook.mjs psql-drive.mjs <live|onboard|offboard|proof-offboard|proof-staging>
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const CI = join(dirname(fileURLToPath(import.meta.url)), '..');
const what = process.argv[2];
const log = () => {};
const UUID = '00000000-0000-0000-0000-0000000000aa';
if (what === 'live') {
  const { db } = (await import(pathToFileURL(join(CI, 'live.mjs')).href)).liveDeps({ log, allowed: [] });
  await db.getSite('TESTTARGET'); await db.domainHolder('TESTHOST.invalid', UUID);
} else if (what === 'onboard') {
  const { db } = (await import(pathToFileURL(join(CI, 'onboard-live.mjs')).href)).onboardDeps({ log, repo: CI, inboxes: [] });
  await db.getWorkspace('TESTSLUG');
} else if (what === 'offboard') {
  const { db } = (await import(pathToFileURL(join(CI, 'offboard-live.mjs')).href)).offboardDeps({ log });
  await db.workspace('TESTSLUG');
} else {
  process.argv[2] = '--seed';
  process.argv.length = 3;
  try { await import(pathToFileURL(join(CI, what + '.mjs')).href); } catch { /* the script may stop after its first psql call */ }
}
