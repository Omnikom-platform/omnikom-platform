// kit <verb> [flags]   verbs of slice 1: pack, apply-pack.   Exit: 0 ok | 1 check failed | 2 usage | 3 BLOCKED | 4 refused
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exitOf, Usage } from './lib/kit-errors.mjs';

const VERBS = {
  'pack': async (argv, env) => (await import('./pack.mjs')).runPack(argv, env),
  'apply-pack': async (argv, env) => (await import('./apply-pack.mjs')).runApplyPack(argv, env),
};

export async function main(argv, env = process.env) {
  const [verb, ...rest] = argv;
  try {
    if (!verb || !Object.hasOwn(VERBS, verb)) throw new Usage('kit <' + Object.keys(VERBS).join('|') + '> [flags]' + (verb ? '; unknown verb ' + verb : ''));
    return await VERBS[verb](rest, env);
  } catch (e) {
    const { code, line } = exitOf(e, verb || '');
    process.stderr.write(line + '\n');
    return code;
  }
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(await main(process.argv.slice(2)));
