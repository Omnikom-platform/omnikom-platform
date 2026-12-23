// lib/seo-month.mjs: the monthly run of a live client (job MONTHLY-RUN, "omnikom improve <host>"; owner M411 to M414: PROFILE before the site, IMPROVE after
// go-live). MONTHLY is the only list of manifest steps that run again each month. No program reads Google's or Bing's results pages (HEAD 2026-12-22): a step
// that would open one is never on it, and what a person looks up is listed as waiting. Every step of the manifest has its place in one of the two lists.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { repoPath, importRepo } from './repo.mjs';

export const MONTHLY = ['doctor', 'snapshot', 'checker', 'psi', 'crux', 'search-console', 'demand-bing'];
export const NOT_MONTHLY = {
  'settled with the client: who it is, its questions, its rivals, its plan': ['intake', 'classify', 'approve-business', 'city-centres', 'business-read', 'phrase-worth', 'seeds', 'phrases', 'approve-seeds', 'research-plan', 'approve-cost', 'phrases-check', 'ai-prompt', 'ai-lock', 'research', 'targets-validate', 'approve-targets', 'local-grid-plan', 'confirm-profile', 'competitors', 'web-read', 'web-rivals', 'rivals', 'rivals-check', 'approve-competitors', 'audit-writer', 'page-plan', 'approve-plan'],
  'opens a browser on an outside page, or a person looks it up': ['vantage', 'google-crawl', 'capture-collect', 'collect-demand', 'collect-serp', 'collect-trends', 'collect-social', 'collect-ads', 'collect-index', 'ai-ask', 'capture-maps', 'collect-maps', 'capture-directories', 'collect-reviews', 'forums'],
  'made from what a full run gathered; the monthly run has its own measure and iterate': ['index-import', 'autocomplete-import', 'trends-import', 'ai-count', 'ai-import', 'authority', 'authority-anchors', 'authority-classify', 'authority-vet', 'local-grid-import', 'local-rank-import', 'local', 'reputation-import', 'social-import', 'ads-import', 'client-profile', 'analysis-judge', 'report-live', 'actions', 'verify', 'verify-ai', 'client-copy', 'client-copy-pdf'],
};
const ENGINES = ['chatgpt', 'gemini'];   // ai-oneshot.mjs's two assistants (Perplexity is never asked, M332)
const MEASURE_CAP = 100;                  // measure.mjs's own caps: 80 API calls and 20 URL inspections

const json = f => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const dirsOf = (dir, test) => { try { return readdirSync(dir).filter(test).sort(); } catch { return []; } };
const DATED = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
export const measureRuns = (pewp, file = 'gsc.json') => dirsOf(join(pewp, 'measure'), d => DATED(d) && existsSync(join(pewp, 'measure', d, file)));
// the current AI sitting's folder: the newest dated one, else the flat one (the rule of SEO's lib-sitting.mjs)
const sittingOf = pewp => { const base = join(pewp, 'captures', 'ai-oneshot'), days = dirsOf(base, DATED); return days.length ? join(base, days.at(-1)) : base; };
export const repliesIn = pewp => dirsOf(sittingOf(pewp), f => /-[12]\.json$/.test(f)).length;

const argOf = (step, name, dflt) => { const a = step.args || [], i = a.indexOf(name); return i < 0 ? dflt : a[i + 1]; };
// what each monthly step asks, at most; null = not known before the run
function requestsOf(step, pages) {
  switch (step.id) {
    case 'doctor': return { count: 1, what: 'the list of free link data releases' };
    case 'snapshot': return { count: pages, what: "pages of the client's own site" + (pages === null ? '' : ', as many as the last snapshot held') };
    case 'checker': return { count: 0, what: 'reads the saved snapshot' };
    case 'psi': return { count: String(argOf(step, '--strategy', 'mobile,desktop')).split(',').length * Number(argOf(step, '--runs', 1)), what: 'PageSpeed Insights' };
    case 'crux': return { count: 4, what: 'Chrome field speed data' };
    case 'search-console': return { count: 1, what: 'Search Console queries, more only when the answer is paged' };
    case 'demand-bing': return { count: Number(argOf(step, '--max-calls', 60)), what: "Bing's own API, at most" };
    default: return { count: null, what: step.what || step.id };
  }
}
const lastPages = root => { const l = json(join(root, 'snapshots', 'latest.json')), s = l && l.dir ? json(join(l.dir, 'site.json')) : null; return s && Array.isArray(s.pages) ? s.pages.length : null; };
// the searches on file from last month: the same ones are looked up again
const searchesOf = pewp => [...new Set(dirsOf(join(pewp, 'captures', 'serp'), f => f.toLowerCase().endsWith('.json')).flatMap(f => [json(join(pewp, 'captures', 'serp', f))].flat().map(c => c && c.query).filter(Boolean)))].sort();

// the plan, from files only: nothing is asked and nothing is written
export function planMonth({ manifest, pewp, root, log }) {
  const pages = lastPages(root), last = new Map((log.steps || []).map(e => [e.id, e]));
  const steps = MONTHLY.map(id => manifest.steps.find(s => s.id === id)).filter(Boolean).map(s => {
    const e = last.get(s.id), ms = e && e.state === 'RUN' ? Date.parse(e.endedAt) - Date.parse(e.startedAt) : NaN;
    return { id: s.id, ...requestsOf(s, pages), minutes: ms >= 0 ? Math.max(1, Math.ceil(ms / 60000)) : s.timeoutMinutes, timed: ms >= 0 };
  });
  return {
    steps, requests: steps.reduce((n, s) => n + (s.count || 0), 0) + MEASURE_CAP, notCounted: steps.filter(s => s.count === null).map(s => s.id),
    minutes: steps.reduce((n, s) => n + s.minutes, 0), searches: searchesOf(pewp), aiLocked: existsSync(join(sittingOf(pewp), 'prompt-lock.json')),
  };
}

export function planLines(plan, url) {
  return [
    `PLAN improve ${url}: nothing has been asked and nothing written yet.`,
    ...plan.steps.map(s => `  ${s.id}: ${s.count === null ? 'requests not known' : `${s.count} request(s)`} (${s.what}); ${s.timed ? `${s.minutes} min last time` : `at most ${s.minutes} min`}`),
    `  measure, then iterate: at most ${MEASURE_CAP} API calls (Search Console, URL Inspection, Bing's API, Chrome field data); not timed`,
    `Total: at most ${plan.requests} requests${plan.notCounted.length ? `, not counting ${plan.notCounted.join(', ')}` : ''}; the steps take at most about ${plan.minutes} minutes, plus the measure.`,
    'Waits for a person (the program asks no assistant and opens no results page):',
    plan.aiLocked ? `  AI: the two locked questions to ${ENGINES.join(' and ')}, the same words as last time (a new dated sitting is opened)` : '  AI: the questions were never locked, so there is nothing to ask again',
    `  Searches: ${plan.searches.length ? `the same ${plan.searches.length} as last month: ${plan.searches.join('; ')}` : 'none on file from last month'}`,
  ];
}

// what a monthly run made, in {pewp}/month.json (path in the run folder -> file time): lib-pipeline inputNewer does not call a step stale for such a file.
// The file is written before anything starts (it also tells a later resume to ask no AI assistant) and again when the run has ended. The next whole full run
// (seo run) removes it. What a person approves meanwhile (approved/) is never the monthly run's own.
const filesOf = root => Object.fromEntries(readdirSync(root, { recursive: true }).map(x => [String(x).replace(/\\/g, '/'), statSync(join(root, String(x)))]).filter(([k, s]) => s.isFile() && !/(^|\/)(month\.json|seo-run|approved\/)/.test(k)).map(([k, s]) => [k, s.mtimeMs]));
export function startMonth(pewp) {
  const file = join(pewp, 'month.json'), kept = json(file)?.made || {}, before = filesOf(dirname(pewp));
  writeFileSync(file, JSON.stringify({ made: kept }));
  return () => writeFileSync(file, JSON.stringify({ made: { ...kept, ...Object.fromEntries(Object.entries(filesOf(dirname(pewp))).filter(([k, t]) => before[k] !== t)) } }));
}

// the snapshot of a monthly run opens no browser: no lab pass, no Edge
export const monthlyManifest = manifest => ({ ...manifest, steps: manifest.steps.map(s => (s.id === 'snapshot' ? { ...s, args: [...(s.args || []), '--', '--never-browser'] } : s)) });

// ---- the last three lines, in plain words
const STEP_WORDS = { snapshot: "the client's own site", checker: 'the site checks', psi: 'page speed', crux: "real visitors' speed", 'search-console': 'Google Search Console', 'demand-bing': "Bing's search numbers" };
const PART_WORDS = { gsc: 'Google Search Console', index: 'what Google has indexed', bing: 'Bing', crux: "real visitors' speed", rankings: 'rank places', ai: 'AI answers', authority: 'links from other sites', conversions: 'enquiries', promptMap: 'the buyer questions' };
export function plainEnd({ ran, parts, sitting, searches, measured, iterated }) {
  const got = [...new Set([...ran.filter(r => r.state === 'RUN').map(r => STEP_WORDS[r.id]), ...Object.entries(parts).filter(([, p]) => p.status === 'ok').map(([k]) => PART_WORDS[k])].filter(Boolean))];
  const part = Object.entries(parts).filter(([k, p]) => p.status === 'partial' && PART_WORDS[k] && !got.includes(PART_WORDS[k])).map(([k]) => PART_WORDS[k]);
  const lost = [...new Set([...ran.filter(r => r.state !== 'RUN').map(r => STEP_WORDS[r.id]), ...Object.entries(parts).filter(([, p]) => !['ok', 'partial', 'waiting'].includes(p.status)).map(([k]) => PART_WORDS[k])].filter(w => w && !got.includes(w) && !part.includes(w)))];
  const person = [sitting && 'ask ChatGPT and Gemini the two locked questions and save the replies', searches && `look up the ${searches} searches of last month`].filter(Boolean);
  const first = !measured ? 'mend what stopped the measure, then run improve again'
    : person.length ? person[0]
      : iterated ? 'read what the comparison with last month orders' : 'nothing now; run it again next month';
  return [
    `Measured: ${[...got, ...part.map(w => `${w} (in part)`)].join(', ') || 'nothing'}${lost.length ? `. Not read this month: ${lost.join(', ')}` : ''}`,
    `Waits for a person: ${person.join('; ') || 'nothing'}`,
    `Do first: ${first}`,
  ];
}
export const partsOf = pewp => { const day = measureRuns(pewp, 'summary.json').at(-1); return (day && json(join(pewp, 'measure', day, 'summary.json'))?.parts) || {}; };

// one script of the skill, with the env file's keys when there is one; a red exit is returned, never thrown
export async function runTool(ctx, skillDir, script, args, envFile, minutes = 60) {
  const file = join(skillDir, 'scripts', script);
  if (!existsSync(file)) return { exit: 3, out: `BLOCKED: ${script} is not in the skill` };
  const guard = await importRepo('tools/proc-guard/index.mjs');
  const argv = [...(envFile ? [repoPath('tools', 'with-env.mjs'), envFile, '--', process.execPath] : []), file, ...args];
  const r = await guard.runLimited(process.execPath, argv, { cwd: skillDir, env: envFile ? { ...ctx.env, WITH_ENV_TIMEOUT_MIN: '0' } : ctx.env, timeout: minutes * 60000 });
  const lost = r.timedOut || typeof r.status !== 'number';
  return { exit: lost ? 1 : r.status, out: `${r.stdout || ''}${r.stderr || ''}${r.timedOut ? `stopped after ${minutes} minutes` : ''}`.trim() };
}
const lastLine = t => String(t).split(/\r?\n/).filter(Boolean).at(-1) || '';

// what a person still has to hand over
export function waiting(pewp, plan) {
  const dir = sittingOf(pewp), has = f => existsSync(join(dir, f)), out = [];
  if (!has('prompt-lock.json')) out.push('AI: the questions were never locked (ai-oneshot.mjs build, then lock)');
  else for (const e of ENGINES) {
    const miss = has(`${e}-blocked.json`) ? [] : [1, 2].filter(n => !has(`${e}-${n}.json`));
    if (miss.length) out.push(`AI: ${e} message ${miss.join(' and ')} not saved yet (ai-oneshot.mjs clip, box, save; the texts are research/ai-oneshot-1.txt and -2.txt)`);
  }
  if (plan.searches.length) out.push(`Searches: ${plan.searches.length} to be looked up by a person; the one form that takes them in is not built yet (COLLECTOR HAND-WORK)`);
  return out;
}

// measure once, then iterate when two measure runs exist
export async function measureAndIterate(ctx, { skillDir, url, data, pewp, envFile }) {
  const m = await runTool(ctx, skillDir, 'measure.mjs', [url, '--cwd', data], envFile);
  const out = { measure: { exit: m.exit, line: lastLine(m.out) }, iterate: null, open: [], note: null };
  if (m.exit !== 0) return out;
  if (measureRuns(pewp, 'rankings.json').length >= 2) { const i = await runTool(ctx, skillDir, 'iterate.mjs', [url, '--cwd', data], envFile); out.iterate = { exit: i.exit, line: lastLine(i.out) }; }
  const day = measureRuns(pewp, 'summary.json').at(-1), at = f => (day ? json(join(pewp, 'measure', day, f)) : null);
  out.open = Object.entries(at('summary.json')?.parts || {}).filter(([, p]) => p.status !== 'ok').map(([k, p]) => `measure ${k}: ${p.status}${p.reason ? ` (${p.reason})` : ''}`);
  out.note = at('diff.json')?.questions?.note || null;
  return out;
}

// the end of a client's first full run measures once: the baseline the monthly run is compared with
export async function baselineMeasure(ctx, { skillDir, url, data, pewp, envFile }) {
  if (!/^https?:/i.test(url) || !existsSync(join(skillDir, 'scripts', 'measure.mjs')) || measureRuns(pewp).length) return null;
  const m = await runTool(ctx, skillDir, 'measure.mjs', [url, '--cwd', data], envFile);
  return { exit: m.exit, line: lastLine(m.out) };
}
