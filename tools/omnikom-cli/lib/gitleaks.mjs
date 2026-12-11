// The one place gitleaks is found and run for a check that must not trust PATH (train, probe).
// The binary is the pinned one: .tools/bin of this repository (or of the repository a worktree belongs to), present by lib/tools.mjs installState,
// and its own "version" line must equal the version tools.json pins. OMNIKOM_TOOLS_DIR is refused. A missing, stale or wrong binary, or one that does not run, refuses.
// ctx.spawn / ctx.manifest / ctx.platform are the injected seams of every command; ctx.gitleaks is the test seam of a whole scan (a fake that answers for the binary).
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { loadManifest, installState, platformKey, toolsDir } from './tools.mjs';

const first = s => String(s || '').split('\n')[0].slice(0, 200);
const FIX = 'omnikom tools ensure --only gitleaks';

// -> { ok: true, bin, version } | { ok: false, reason }.  from = a folder of the repository (its .git may be a worktree's: the common dir is read)
export function pinnedGitleaks(ctx, from) {
  if (ctx.env && ctx.env.OMNIKOM_TOOLS_DIR) return { ok: false, reason: 'OMNIKOM_TOOLS_DIR is set: gitleaks is taken only from .tools/bin of the repository' };
  let manifest;
  try { manifest = loadManifest(ctx); } catch (e) { return { ok: false, reason: 'gitleaks is not usable: ' + first(e.message) }; }
  const entry = manifest.tools && manifest.tools.gitleaks, plat = ctx.platform || platformKey();
  if (!entry || !entry.bin || !entry.bin[plat] || !entry.platforms || !entry.platforms[plat]) return { ok: false, reason: 'tools.json has no gitleaks for this platform; run ' + FIX };
  const dirs = [toolsDir(ctx)];
  // ctx.commonDir(from) is the seam for the git common dir (push reads it through its own ctx.spawn); without it the real git is asked
  let common = '';
  if (typeof ctx.commonDir === 'function') common = String(ctx.commonDir(from) || '').trim();
  else {
    const c = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: from, encoding: 'utf8', timeout: 30000, windowsHide: true });
    if (c.status === 0) common = String(c.stdout).trim();
  }
  if (common) dirs.push(join(dirname(common), '.tools'));
  let bin = null, why = '';
  for (const d of dirs) {
    const st = installState(d, 'gitleaks', entry, plat);
    if (st.state === 'present') { bin = st.binPath; break; }
    if (!why || st.state === 'stale') why = st.state === 'stale' ? st.why : 'not installed';
  }
  if (!bin) return { ok: false, reason: 'gitleaks from .tools/bin is not usable: ' + why + '; run ' + FIX };
  const ver = spawnOf(ctx)(bin, ['version'], { cwd: from, encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (ver.error || ver.status !== 0) return { ok: false, reason: 'gitleaks does not run: ' + (first(ver.error ? ver.error.message : ver.stderr) || 'exit ' + ver.status) };
  if (first(String(ver.stdout || '').trim()).replace(/^v/, '') !== entry.version) return { ok: false, reason: 'gitleaks says ' + first(ver.stdout) + ', tools.json pins ' + entry.version };
  return { ok: true, bin, version: entry.version };
}
const spawnOf = ctx => ctx.spawn || spawnSync;

// -> a function args => { ok, status, out } that runs the pinned binary in cwd; when it cannot, every call answers { ok: false, status: 1, out: reason }
export function gitleaksRunner(ctx, from, cwd = from) {
  const p = pinnedGitleaks(ctx, from);
  if (!p.ok) return Object.assign(() => ({ ok: false, status: 1, out: 'gitleaks refused: ' + p.reason }), { pinned: p });
  return Object.assign(args => {
    const r = spawnOf(ctx)(p.bin, args, { cwd, encoding: 'utf8', timeout: 900000, windowsHide: true, maxBuffer: 1 << 26 });
    const status = r.error || r.status === null || r.status === undefined ? 1 : r.status;
    return { ok: status === 0, status, out: String(r.stdout || '') + String(r.stderr || '') };
  }, { pinned: p });
}

// detect over base..sha of the repository in source; -> { ok, line }; ok false = refuse (a secret, an error, or no usable binary)
export function detectRange(ctx, from, source, range) {
  const args = ['detect', '--source', '.', '--no-banner', '--redact', '--log-opts=' + range];
  const run = ctx.gitleaks || gitleaksRunner(ctx, from, source);
  const r = run(args);
  const text = first(String(r.out || '').trim().split('\n').filter(Boolean).pop());
  return r.ok ? { ok: true, line: 'gitleaks detect: exit 0 over ' + range } : { ok: false, line: 'REFUSED train: gitleaks detect exit ' + r.status + ' over ' + range + (text ? ': ' + text : '') };
}
