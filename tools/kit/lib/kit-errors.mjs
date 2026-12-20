// The two exits the shared errors of tools/omnikom-cli/lib/errors.mjs lack: 1 (a check failed) and 4 (refused: a local file differs).
//   0 ok | 1 check failed | 2 usage | 3 BLOCKED (the line names the unblock) | 4 refused (nothing written)
import { Usage, Blocked } from '../../omnikom-cli/lib/errors.mjs';
export { Usage, Blocked };
export class Failed extends Error { constructor(message) { super(message); this.name = 'Failed'; } }
export class Refused extends Error { constructor(message) { super(message); this.name = 'Refused'; } }

// -> { code, line } for an error thrown by a verb
export function exitOf(e, verb) {
  if (e instanceof Usage) return { code: 2, line: 'usage: kit ' + verb + ': ' + e.message };
  if (e instanceof Blocked) return { code: 3, line: 'BLOCKED ' + e.message + (e.unblock ? '; unblocks: ' + e.unblock : '') };
  if (e instanceof Failed) return { code: 1, line: 'FAIL ' + verb + ': ' + e.message };
  if (e instanceof Refused) return { code: 4, line: 'REFUSED ' + verb + ': ' + e.message };
  return { code: 1, line: 'FAIL ' + verb + ': ' + (e && e.message || e) };
}

// the flags of one verb: values = flags that take a value, switches = flags that do not
export function parseFlags(argv, values, switches) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Usage('unexpected argument ' + a);
    const name = a.slice(2);
    if (values.includes(name)) { if (i + 1 >= argv.length) throw new Usage('--' + name + ' needs a value'); out[name] = argv[++i]; }
    else if (switches.includes(name)) out[name] = true;
    else throw new Usage('unknown flag ' + a);
  }
  return out;
}
