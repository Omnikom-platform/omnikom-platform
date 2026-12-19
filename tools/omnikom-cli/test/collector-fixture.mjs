// COLLECTOR-DEPS for tests that run "omnikom seo take" with a fake spawn: a made-up collector folder (TEST versions, every locked package present)
// and a spawn wrapper that answers the lock check (git hash-object = git rev-parse HEAD:./package-lock.json). npm is never run: every package is already there.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DEPS = { patchright: '9.1.0', 'got-scraping': '9.2.0', 'ghost-cursor': '9.3.0', 'header-generator': '9.4.0' };
const BLOB = 'a'.repeat(40);

export function collectorFixture(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'test-collector', dependencies: DEPS }));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Object.entries(DEPS).map(([k, v]) => ['node_modules/' + k, { version: v }])) }));
  for (const [k, v] of Object.entries(DEPS)) { mkdirSync(join(dir, 'node_modules', k), { recursive: true }); writeFileSync(join(dir, 'node_modules', k, 'package.json'), JSON.stringify({ name: k, version: v })); }
  const wrap = inner => (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'hash-object') return { status: 0, stdout: BLOB + '\n', stderr: '' };
    if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === 'HEAD:./package-lock.json') return { status: 0, stdout: BLOB + '\n', stderr: '' };
    return inner(cmd, args, o);
  };
  return { home: dir, wrap };
}
