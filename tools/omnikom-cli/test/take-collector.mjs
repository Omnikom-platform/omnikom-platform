// Test helper (TRAIN-7): a ready collector for the tests that run `omnikom seo take` (COLLECTOR-DEPS: take checks the locked collector packages before any run is claimed).
// readyCollector(root, name): a temp collector folder (made-up TEST versions): package.json, package-lock.json and node_modules/NAME/package.json at the locked versions. Set it as OMNIFRAME_COLLECTOR_HOME.
// collectorSpawn(inner): a spawn that answers git hash-object and git rev-parse HEAD:./package-lock.json alike (the lock is the committed one) and refuses npm; every other command goes to inner.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLLECTOR_DEPS = { patchright: '9.1.0', 'got-scraping': '9.2.0', 'ghost-cursor': '9.3.0', 'header-generator': '9.4.0' };
const BLOB = 'a'.repeat(40);

export function readyCollector(root, name = 'collector-ready') {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'test-collector', dependencies: COLLECTOR_DEPS }));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Object.entries(COLLECTOR_DEPS).map(([k, v]) => ['node_modules/' + k, { version: v }])) }));
  for (const [k, v] of Object.entries(COLLECTOR_DEPS)) { mkdirSync(join(dir, 'node_modules', k), { recursive: true }); writeFileSync(join(dir, 'node_modules', k, 'package.json'), JSON.stringify({ name: k, version: v })); }
  return dir;
}

export function collectorSpawn(inner) {
  return (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'hash-object') return { status: 0, stdout: BLOB + '\n', stderr: '' };
    if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === 'HEAD:./package-lock.json') return { status: 0, stdout: BLOB + '\n', stderr: '' };
    if (cmd === 'npm') throw new Error('a test must never run npm: ' + JSON.stringify(args));
    return inner(cmd, args, o);
  };
}
