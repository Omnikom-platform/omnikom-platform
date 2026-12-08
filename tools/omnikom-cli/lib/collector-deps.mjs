// The collector dependency check (COLLECTOR-DEPS): the collector folder must hold each locked package at its locked version before a run is claimed.
// ensureCollector(ctx): checks the lock is the committed one, runs "npm ci --ignore-scripts --no-audit --no-fund" once when a package is missing, checks again, else throws Blocked.
// setupGroup: "omnikom setup collector" is the same check, with no take.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Usage, Blocked } from './errors.mjs';
import { result } from './ctx.mjs';

export const NPM_TIMEOUT_MS = 600000;   // a stop at the limit leaves a package missing, so the second check blocks
export const NPM_CI = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];

export function collectorHome(ctx) {
  const skill = ctx.seo && ctx.seo.skillDir ? resolve(ctx.seo.skillDir) : join(ctx.repo, 'skills', 'programmatic-enterprise-web-performance');
  return resolve(ctx.env.OMNIFRAME_COLLECTOR_HOME || join(skill, 'collector'));
}
const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
const out = r => String((r && r.stdout) || '').trim();

// the first locked package that is not installed at its locked version, as "NAME missing or not VERSION"; null when all are
function firstMissing(home) {
  const lock = readJson(join(home, 'package-lock.json')).packages || {};
  for (const name of Object.keys(readJson(join(home, 'package.json')).dependencies || {})) {
    const want = (lock['node_modules/' + name] || {}).version;
    let have = null;
    try { have = readJson(join(home, 'node_modules', name, 'package.json')).version; } catch { have = null; }
    if (have !== want) return name + ' missing or not ' + want;
  }
  return null;
}

// the lock on disk is the committed one: git hash-object of the file equals the blob at HEAD (the index would pass a staged edit)
function lockIsCommitted(ctx, home) {
  const h = ctx.spawn('git', ['hash-object', 'package-lock.json'], { cwd: home, encoding: 'utf8' });
  const s = ctx.spawn('git', ['rev-parse', 'HEAD:./package-lock.json'], { cwd: home, encoding: 'utf8' });
  const blob = (/^[0-9a-f]{40}$/.exec(out(s)) || [])[0];
  return h.status === 0 && s.status === 0 && Boolean(blob) && out(h) === blob;
}

export function ensureCollector(ctx) {
  const home = collectorHome(ctx);
  if (!existsSync(join(home, 'package-lock.json')) || !existsSync(join(home, 'package.json'))) throw new Blocked('collector folder not found at ' + home + ': set OMNIFRAME_COLLECTOR_HOME to a collector folder');
  if (!lockIsCommitted(ctx, home)) throw new Blocked('collector lock at ' + home + ' differs from the committed lock: no install from an edited lock');
  let missing = firstMissing(home), installed = false;
  if (missing) {
    ctx.spawn('npm', NPM_CI, { cwd: home, encoding: 'utf8', shell: process.platform === 'win32', stdio: 'pipe', timeout: NPM_TIMEOUT_MS });
    installed = true;
    missing = firstMissing(home);
  }
  if (missing) throw new Blocked('collector dependencies not installed at ' + home + ' (' + missing + '): run npm ci in ' + home);
  return { home, installed };
}

export async function setupGroup(ctx) {
  if (ctx.positionals[1] !== 'collector' || ctx.positionals.length > 2) throw new Usage('setup takes: collector');
  for (const k of Object.keys(ctx.flags)) if (k !== 'json') throw new Usage('setup collector takes no --' + k);
  const r = ensureCollector(ctx);
  return result(true, 'ok', { text: 'OK: collector dependencies at ' + r.home + (r.installed ? ' (installed with npm ci)' : ''), home: r.home, installed: r.installed });
}
