// KEYS-A: omnikom seo take hands the repo key file to the child it starts, as omnikom seo run does (the same default-env function).
// Fakes only: the runner, the sql spawn. The fake psi step reads the NAME PSI_API_KEY from the file it is handed and says only yes or no. No key value is printed. No network.
// Run: through run.mjs (group takeKeysTests)
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { takeVerb } from '../commands/take.mjs';
import { collectorFixture } from './collector-fixture.mjs';
import { readyCollector, collectorSpawn } from './take-collector.mjs';

// the fake psi step: the file named by --env-file holds the name PSI_API_KEY with a value, or not
const psiSays = argv => { const i = argv.indexOf('--env-file'); if (i < 0) return 'PSI_API_KEY set: no'; try { return /^PSI_API_KEY=.+$/m.test(readFileSync(argv[i + 1], 'utf8')) ? 'PSI_API_KEY set: yes' : 'PSI_API_KEY set: no'; } catch { return 'PSI_API_KEY set: no'; } };

async function takeWith(repo, defaultEnvFile, flags = {}, collector) {   // collector: a ready collector folder (take checks the locked packages first: COLLECTOR-DEPS, train-7)
  const run = { id: '00000000-0000-4000-8000-000000000001', workspace_id: '22222222-2222-4222-8222-222222222222', slug: 'test-keys-a', kind: 'full', position: { answers: [], parts: [] } };
  const cf = collectorFixture(join(repo, 'collector'));
  const spawn = cf.wrap((cmd, args, o) => {
    const input = String((o && o.input) || '');
    if (/service\.run_take\(/.test(input)) return { status: 0, stdout: JSON.stringify([{ v: run }]) + '\n', stderr: '' };
    if (/from public\.audit_run_steps/.test(input)) return { status: 0, stdout: '[]\n', stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  });
  let said = 'the runner was not called';
  const runner = async (cmd, argv) => { said = psiSays(argv); return { status: 0, stdout: said, stderr: '' }; };
  const ctx = { flags: { once: true, target: 'staging', worker: 'w1', ...flags }, positionals: ['seo', 'take'], env: { STAGING_DB_URL: 'postgres://u@127.0.0.1:1/postgres', OMNIKOM_TAKE_BEAT_MS: '5000', OMNIFRAME_COLLECTOR_HOME: cf.home }, spawn, repo, run: runner, sleep: async () => {}, seo: { defaultEnvFile } };
  await takeVerb(ctx, (slug, key) => join(repo, 'pewp', slug));
  return said;
}

export async function takeKeysTests({ check }) {
const root = mkdtempSync(join(tmpdir(), 'omnikom-take-keys-'));
try {
  const repo = join(root, 'repo'); mkdirSync(repo, { recursive: true });
  const ready = readyCollector(root);
  const keyFile = join(root, 'keys', 'api-keys.env'); mkdirSync(join(root, 'keys'));
  writeFileSync(keyFile, 'PSI_API_KEY=fake\n');
  check('take-keys: a taken run gets the repo key file: the psi step says yes', (await takeWith(repo, keyFile, {}, ready)) === 'PSI_API_KEY set: yes');
  check('take-keys: no key file there: no --env-file, the step says no', (await takeWith(repo, join(root, 'keys', 'none.env'), {}, ready)) === 'PSI_API_KEY set: no');
} finally { rmSync(root, { recursive: true, force: true }); }
}

