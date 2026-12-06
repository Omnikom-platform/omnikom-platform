// Tests for lib/heavy-remote.mjs and the verb "omnikom heavy-remote": the words reach the machine file's heavyRemoteScript unchanged and its exit code comes back unchanged.
// The machine file is a temp file given through OMNIKOM_MACHINE_FILE (never the real one); the script is a fake that prints its argv as JSON.
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..');

export async function heavyRemoteTests({ check, CLI_ROOT = CLI } = {}) {
  const { heavyRemote } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'heavy-remote.mjs')).href);
  const { USAGE } = await import(pathToFileURL(join(CLI_ROOT, 'omnikom.mjs')).href);
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-heavyremote-'));
  const fake = join(CLI_ROOT, 'test', 'fixtures', 'heavy-remote', 'fake-heavy-remote.mjs');
  const withKey = join(dir, 'machine.json'), noKey = join(dir, 'machine-empty.json');
  writeFileSync(withKey, JSON.stringify({ heavyRemoteScript: fake }));
  writeFileSync(noKey, JSON.stringify({ other: fake }));
  const envOf = f => ({ ...process.env, OMNIKOM_MACHINE_FILE: f });
  try {
    for (const code of [0, 3, 75, 76, 124, 9]) {
      const r = await heavyRemote([String(code), 'x'], { env: envOf(withKey) });
      check('heavy-remote: the script exit ' + code + ' comes back as it is', r.exit === code, JSON.stringify(r));
    }
    const words = ['0', '--', 'a b', '--no-mutants', '--wait-min', '5'];
    const w = await heavyRemote(words, { env: envOf(withKey) });
    check('heavy-remote: the words pass verbatim (a --, a word with a space, --no-mutants)', w.stdout.trim() === JSON.stringify(words), JSON.stringify(w));
    const e = await heavyRemote(['3'], { env: envOf(withKey) });
    check('heavy-remote: stdout and stderr of the script pass through', e.stdout.includes('["3"]') && e.stderr.includes('fake stderr line'), JSON.stringify(e));
    const b = await heavyRemote(['0'], { env: envOf(noKey) });
    check('heavy-remote: a machine file without heavyRemoteScript is BLOCKED naming the key', b.exit === 3 && /BLOCKED/.test(b.stderr) && b.stderr.includes('heavyRemoteScript'), JSON.stringify(b));
    const h = await heavyRemote(['hang'], { env: envOf(withKey), ceilingMs: 700 });
    check('heavy-remote: a script that hangs is stopped at the ceiling, exit 124', h.exit === 124 && /stopped after/.test(h.stderr), JSON.stringify(h));
    const line = USAGE.find(l => l.startsWith('heavy-remote')) || '';
    check('heavy-remote: the usage line says "department heads only"', line.includes('department heads only'), line);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  let bad = 0, n = 0;
  await heavyRemoteTests({ check: (name, ok, detail) => { n++; if (!ok) { bad++; console.log('FAIL ' + name + ' :: ' + detail); } } });
  console.log('heavy-remote: ' + n + ' checks, ' + bad + ' failed');
  process.exitCode = bad ? 1 : 0;
}
