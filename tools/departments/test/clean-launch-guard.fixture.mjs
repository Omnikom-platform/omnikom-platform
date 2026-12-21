// A stand-in for ~/.claude/hooks/clean-launch-guard.mjs, which is not in the repository, so a machine without it (CI on ubuntu-latest, WSL)
// would skip every start-builder check that reaches the launcher check (builder-lib fails closed without a guard). The test points
// OMNIKOM_GUARD_PATH here when the real guard is absent (or OMNIKOM_TEST_GUARD=fixture), so those checks run everywhere.
// It holds only the rules start-builder depends on: the launcher must clear four markers, start claude, and carry no prompt;
// the verdict on `Start-Process "<launcher>"` is those problems of the launcher text, or a refusal when the launcher does not exist.
const CLAUDE = /\bclaude(\.exe)?\b/i;
const MARKERS = ['CLAUDE_CODE_CHILD_SESSION', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_MESSAGING_TOKEN'];

export function launcherProblems(text) {
  const t = String(text);
  const problems = [];
  for (const n of MARKERS) if (!new RegExp(`^set\\s+"?${n}="?\\s*$`, 'im').test(t)) problems.push(`does not clear ${n}`);
  const line = t.split(/\r?\n/).find((l) => CLAUDE.test(l) && !/^\s*(rem|::|#|set\b|title\b)/i.test(l));
  if (!line) problems.push('starts no claude');
  else {
    if (/\s-p\b|--print\b/.test(line)) problems.push('starts a headless run, not a session');
    const rest = line.replace(/^.*?claude(\.exe)?"?/i, '').replace(/--?[a-z-]+(\s+(?!-)[^\s"]+)?/gi, '');
    if (/"[^"]{3,}"|'[^']{3,}'/.test(rest)) problems.push('passes a prompt on the command line (send the task as a message once the session is up)');
  }
  return problems;
}

export function verdict(command, readFile) {
  const m = /^Start-Process\s+"([^"]+\.(?:cmd|bat))"\s*$/i.exec(String(command));
  if (!m) return null;
  const text = readFile(m[1]);
  if (text === null || text === undefined) return `the launcher ${m[1]} does not exist`;
  const p = launcherProblems(text);
  return p.length ? `the launcher ${m[1]} ${p.join('; ')}` : null;
}
