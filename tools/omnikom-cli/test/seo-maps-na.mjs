// Tests for MAPS-NA-FAILED: a step that is only the Maps grid, run for a business whose maps part is off, is SKIPPED with the part's reason, never FAILED.
// The step is the REAL capture-maps of pipeline.json (its manifest keys); only its script, its paths and its browser are swapped for the fixture's. A step that exits 0 with no evidence stays FAILED (never RUN).
// Each check has a planted fault in test/mutate.mjs tagged [seo-maps-na].
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function seoMapsNaTests({ check, cli, CLI_ROOT, REPO_ROOT, lib }) {
  const { loadManifest } = await lib('seo-manifest.mjs');
  const SKILL = join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance');
  const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-mapsna-'));
  const URL_ = 'http://127.0.0.1:9/', HOST = '127.0.0.1';
  const real = loadManifest(join(SKILL, 'pipeline.json')).manifest.steps.find(x => x.id === 'capture-maps');
  const parts = JSON.parse(readFileSync(join(SKILL, 'schemas', 'engine-parts.json'), 'utf8'));
  const MAPS = parts.find(p => p.id === 'maps') || {}, BETA_WHY = MAPS.betaWhy, BARRED = (MAPS.betaSteps || {})['capture-maps'];   // HEAD, 23 December 2026: the step itself is barred (betaSteps), its line is HEAD's words
  // the real step with its script, its paths and its browser swapped: nothing here starts a browser or a request
  const { engines, ...rest } = real;
  const step = { ...rest, script: 'scripts/noevidence.mjs', args: ['--id', 'capture-maps'], inputs: [], unlessSkipped: {}, dependsOn: [], needsBrowser: 'none', heavy: false, hits: 'none', timeoutMinutes: 1, station: 'one' };
  const manifest = { version: 1, name: 't', what: 't', stations: [{ id: 'one', what: 'station one' }], steps: [step] };
  const site = () => {
    const dir = mkdtempSync(join(root, 's')), skill = join(dir, 'skill');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify(manifest, null, 1));
    const pewp = join(skill, 'site-checks', HOST, '.pewp');
    mkdirSync(pewp, { recursive: true });
    writeFileSync(join(pewp, 'position.json'), JSON.stringify({ site: URL_, reach: 'local' }));
    return { dir, skill, record: join(dir, 'record.jsonl'), pewp };
  };
  const run = (s, env = {}) => cli(['seo', 'run', URL_, '--client', 'demo', '--json'], { SEO_FIXTURE_RECORD: s.record, ...env }, { seo: { skillDir: s.skill, skillCheck: () => ({ ok: true, problems: [] }) } });
  const row = r => (r.json && r.json.data && r.json.data.steps.find(x => x.id === 'capture-maps')) || { state: 'no row', detail: String(r.all).slice(0, 300) };
  const starts = s => (existsSync(s.record) ? readFileSync(s.record, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []).filter(x => x.id === 'capture-maps' && x.event === 'start').length;
  try {
    check('seo maps-na: the real capture-maps step names the part whose switch skips it [seo-maps-na]', real.skipWhenPartOff === 'maps', JSON.stringify(real.skipWhenPartOff));
    let s = site(), r = await run(s), w = row(r);
    check('seo maps-na: maps part off by the beta: capture-maps is SKIPPED with HEAD\'s words for this step, never started, and the skipped file says so [seo-maps-na]',
      w.state === 'SKIPPED' && starts(s) === 0 && String(BARRED).startsWith('Not read by a program') && String(w.detail).includes(BARRED) && existsSync(join(s.pewp, 'skipped', 'capture-maps.json')) && /"rule": "beta"/.test(readFileSync(join(s.pewp, 'skipped', 'capture-maps.json'), 'utf8')), JSON.stringify(w));
    s = site(); writeFileSync(join(s.pewp, 'switches.json'), JSON.stringify([{ part: 'listing', mode: 'on', reason: 'the listing is read by a person' }])); r = await run(s); w = row(r);
    check('seo maps-na: the listing part turned on by the manager, maps still off: capture-maps is SKIPPED with the maps part\'s reason, never started [seo-maps-na]', w.state === 'SKIPPED' && starts(s) === 0 && String(w.detail).includes(BETA_WHY), JSON.stringify(w));
    s = site(); writeFileSync(join(s.pewp, 'switches.json'), JSON.stringify([{ part: 'maps', mode: 'on', reason: 'serves three towns' }])); r = await run(s); w = row(r);
    check('seo maps-na: maps part turned on by the manager: a capture-maps that exits 0 and writes no evidence is FAILED, never RUN and never SKIPPED [seo-maps-na]', w.state === 'FAILED' && starts(s) === 1, JSON.stringify(w));
  } finally {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* a process of a failed test may still hold a file */ }
  }
}
