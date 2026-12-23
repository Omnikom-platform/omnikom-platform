// The run screen's words and rules (BETA 6c, DP-1.7-14 to DP-1.7-17), as plain functions of the rows the database answers. Eight step states, eight run states
// (migrations 56 and 58). Skipped and blocked are pills with their own line: a skipped step is not missing, a blocked one is not failed.
import { t } from '../../plan';
import { STAFF } from './staff-words';

export type RunState = 'queued' | 'running' | 'waiting_person' | 'waiting_claude' | 'done' | 'failed' | 'blocked' | 'cancelled';
export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'waiting_person' | 'waiting_claude' | 'failed' | 'blocked';
export interface RunRow { id: string; state: RunState; waiting_for: string | null; error: string | null; created_at: string; started_at: string | null; finished_at: string | null }
export interface StepRow { step: string; station: string; part: string | null; state: StepState; skip_reason: string | null; detail: string | null }
/** exactly one of body / storage_path is set (the table's own check); step null = a document of the whole run */
export interface DocRow { id: string; kind: string; name: string; step: string | null; body: unknown; storage_path: string | null; sha256: string | null; /** when the row was written; the results read it for their date */ created_at?: string | null }

/** the states in which a run is still going: the page re-reads, the Run button waits */
export const ACTIVE: readonly RunState[] = ['queued', 'running', 'waiting_person', 'waiting_claude'];
export const isActive = (s: RunState | null | undefined): boolean => s != null && ACTIVE.includes(s);

/** The document kinds the run writes that this screen names (AUDIT's JOB-7DOCS and APPROVAL-DOCS): ONE place, so a changed string is one line. 'evidence' stays an ordinary document. */
export const DOC_KINDS = { pdf: 'client-copy-pdf', plan: 'page-plan', approvalPrefix: 'approval-' } as const;
/** the pipeline step that waits for each approval (take.mjs APPROVAL_STEP) -> the approval kind, and the file each signs (take.mjs APPROVAL_FILE) */
export const APPROVAL_STEP: Record<string, string> = { 'approve-business': 'business', 'approve-seeds': 'seeds', 'approve-competitors': 'competitors', 'approve-cost': 'research-cost', 'approve-targets': 'targets', 'approve-plan': 'plan' };
export const APPROVAL_FILE: Record<string, string> = { business: 'business.json', seeds: 'research/seeds.json', competitors: 'research/competitors-proposed.json', 'research-cost': 'research/research-cost.json', targets: 'targets.json', plan: 'plan/digest.json' };

export const WORDS = {
  approve: t('DP-1.7-14', 'Approve'),
  noFingerprint: t('DP-1.7-14', 'Not checked yet, so it cannot be approved. Press Resume to check it again.'),
  noApproveFile: t('DP-1.7-14', 'The file to approve is not here yet'),
  openFirst: t('DP-1.7-14', 'Open the file first'),
  notApproved: t('DP-1.7-14', 'The approval did not go through. Try again.'),
  auditPdf: t('DP-1.7-17', 'Report PDF'),
  pagePlan: t('DP-1.7-17', 'Page plan'),
  heading: t('DP-1.7-14', 'Run'),
  back: t('DP-1.7-14', 'Back to the clients'),
  run: t('DP-1.7-14', 'Run'),
  resume: t('DP-1.7-14', 'Resume'),
  /** a person wait with no question to answer and no file to approve (HEAD 2026-12-13 06:00) */
  nothingToAnswer: t('DP-1.7-14', 'Nothing to answer here. Press Resume to go on.'),
  noRun: t('DP-1.7-14', 'No run for this client yet.'),
  waitingClaude: t('DP-1.7-14', 'Waiting for Claude. Nothing to do here.'),
  stepsHeading: t('DP-1.7-16', 'Steps'),
  docsHeading: t('DP-1.7-17', 'Documents'),
  runDocs: t('DP-1.7-17', 'Whole run'),
  getFile: t('DP-1.7-17', 'Get the file'),
  noDocs: t('DP-1.7-17', 'No documents yet.'),
  noSteps: t('DP-1.7-16', 'No steps yet.'),
  notQueued: t('DP-1.7-14', 'The run did not start. Try again.'),
  notResumed: t('DP-1.7-14', 'The run did not resume. Try again.'),
  noLink: t('DP-1.7-17', 'The file link could not be made. Try again.'),
  stopped: t('DP-1.7-14', 'The run stopped'),
  stoppedAt: t('DP-1.7-14', 'The run stopped at'),
  showData: t('DP-1.7-17', 'Show data'),
};

/** ONE label map for every step id and document kind the screen shows; an id not in it shows as words (dashes to spaces, a capital first letter) */
const LABEL: Record<string, string> = {
  psi: t('DP-1.7-16', 'Speed test'), crux: t('DP-1.7-16', 'Speed for real visitors'), doctor: t('DP-1.7-16', 'Connected sources'),
  'page-plan': t('DP-1.7-17', 'Page plan'),
  'approve-business': t('DP-1.7-16', 'Business file approval'), 'approve-seeds': t('DP-1.7-16', 'Search words approval'),
  'approve-competitors': t('DP-1.7-16', 'Competitors approval'), 'approve-cost': t('DP-1.7-16', 'Research cost approval'), 'approve-targets': t('DP-1.7-16', 'Target pages approval'),
  'client-copy-pdf': t('DP-1.7-17', 'Report PDF'),
  vantage: t('DP-1.7-16', 'Where we look from'),
  snapshot: t('DP-1.7-16', 'Copy of the site'),
  'google-crawl': t('DP-1.7-16', 'How Google reads the site'),
  checker: t('DP-1.7-16', 'Check of the site pages'),
  intake: t('DP-1.7-16', 'Business details'),
  classify: t('DP-1.7-16', 'Type of business'),
  'city-centres': t('DP-1.7-16', 'Town locations'),
  'business-read': t('DP-1.7-16', 'Reading what the business does'),
  'phrase-worth': t('DP-1.7-16', 'Which searches matter'),
  seeds: t('DP-1.7-16', 'Starting search words'),
  phrases: t('DP-1.7-16', 'Search phrases'),
  'demand-bing': t('DP-1.7-16', 'What people search on Bing'),
  'search-console': t('DP-1.7-16', 'Search Console numbers'),
  'research-plan': t('DP-1.7-16', 'Plan of the research'),
  'capture-collect': t('DP-1.7-16', 'Reading the search pages'),
  'collect-demand': t('DP-1.7-16', 'Sorting what people search'),
  'collect-serp': t('DP-1.7-16', 'Sorting the search results'),
  'collect-trends': t('DP-1.7-16', 'Sorting the changes over the year'),
  'collect-social': t('DP-1.7-16', 'Sorting the social profiles'),
  'collect-ads': t('DP-1.7-16', 'Sorting the ads'),
  'collect-index': t('DP-1.7-16', 'Sorting the pages of the site'),
  'index-import': t('DP-1.7-16', 'Pages the search engines hold'),
  'autocomplete-import': t('DP-1.7-16', 'Search suggestions'),
  'phrases-check': t('DP-1.7-16', 'Check of the search phrases'),
  'trends-import': t('DP-1.7-16', 'Search changes over the year'),
  'ai-prompt': t('DP-1.7-16', 'Questions for AI assistants'),
  'ai-lock': t('DP-1.7-16', 'Fixing the question list'),
  'ai-ask': t('DP-1.7-16', 'Asking the AI assistants'),
  'ai-count': t('DP-1.7-16', 'Counting the AI answers'),
  'ai-import': t('DP-1.7-16', 'What AI assistants answer'),
  research: t('DP-1.7-16', 'Research on the search results'),
  'targets-validate': t('DP-1.7-16', 'Check of the target pages'),
  'local-grid-plan': t('DP-1.7-16', 'Map points to look at'),
  'capture-maps': t('DP-1.7-16', 'Reading the map results'),
  'collect-maps': t('DP-1.7-16', 'Sorting the map results'),
  'confirm-profile': t('DP-1.7-16', 'Profile confirmation'),
  competitors: t('DP-1.7-16', 'Reading the competitor sites'),
  'web-read': t('DP-1.7-16', 'Searches on the web'),
  'web-rivals': t('DP-1.7-16', 'Competitors found by name'),
  rivals: t('DP-1.7-16', 'Finding competitors'),
  'rivals-check': t('DP-1.7-16', 'Check of the competitors'),
  authority: t('DP-1.7-16', 'Sites that link here'),
  'authority-anchors': t('DP-1.7-16', 'Words of the links'),
  'authority-classify': t('DP-1.7-16', 'Places to earn links'),
  'authority-vet': t('DP-1.7-16', 'Check of the linking sites'),
  'local-grid-import': t('DP-1.7-16', 'Positions on the map'),
  'local-rank-import': t('DP-1.7-16', 'Positions in local lists'),
  'capture-directories': t('DP-1.7-16', 'Directory listings'),
  'collect-reviews': t('DP-1.7-16', 'Sorting the reviews'),
  local: t('DP-1.7-16', 'Local presence'),
  'reputation-import': t('DP-1.7-16', 'Reviews'),
  'social-import': t('DP-1.7-16', 'Social media profiles'),
  'ads-import': t('DP-1.7-16', 'Ads that are running'),
  forums: t('DP-1.7-16', 'Questions people ask in forums'),
  'client-profile': t('DP-1.7-16', 'Summary of the facts'),
  'analysis-judge': t('DP-1.7-16', 'Check of the findings'),
  'report-live': t('DP-1.7-16', 'Plain report'),
  verify: t('DP-1.7-16', 'Checking the figures'),
  'verify-ai': t('DP-1.7-16', 'Second check of the claims'),
  'audit-writer': t('DP-1.7-16', 'Report writing'),
  'client-copy': t('DP-1.7-16', 'Report layout'),
  'approve-plan': t('DP-1.7-16', 'Page plan approval'),
  'approval-business': t('DP-1.7-17', 'Business file'), 'approval-seeds': t('DP-1.7-17', 'Seeds file'),
  'approval-competitors': t('DP-1.7-17', 'Competitors file'), 'approval-research-cost': t('DP-1.7-17', 'Research cost file'), 'approval-targets': t('DP-1.7-17', 'Targets file'), 'approval-plan': t('DP-1.7-18', 'Page plan file'),
  findings: t('DP-1.7-17', 'Findings'), evidence: t('DP-1.7-17', 'Evidence'),
};
export const stepLabel = (id: string): string => LABEL[id] ?? (id.replace(/[-_]+/g, ' ').trim().replace(/^./, c => c.toUpperCase()) || id);
/** what a stranger reads instead of the engine's own words: one sentence for each cause we know */
export const PLAIN = {
  leftOut: t('DP-1.7-16', 'Left out by our own rule.'), refused: t('DP-1.7-16', 'The site refused us.'), nothing: t('DP-1.7-16', 'Nothing was found.'),
  noRival: t('DP-1.7-16', 'No competitor with a web address is listed yet.'), waits: t('DP-1.7-16', 'Waits for'),
  ours: t('DP-1.7-16', 'This part went wrong on our side.'), unfinished: t('DP-1.7-16', 'This part did not finish.'), held: t('DP-1.7-16', 'Kept from an earlier run.'),
  details: t('DP-1.7-16', 'Details for our team'), show: t('DP-1.7-16', 'Show the'), steps: t('DP-1.7-16', 'steps'),
};
export function plainReason(raw: string): string {
  const s = raw.trim();
  if (/not in the beta|not read by a program|not run by a program|answered No|engine-parts|^left out(?! ?:)|^(beta|source-ruled)$/i.test(s)) return PLAIN.leftOut;
  const w = /waits for ([a-z0-9][a-z0-9-]*)/i.exec(s);
  if (w) return PLAIN.waits + ' ' + stepLabel(w[1]!) + '.';
  if (/no rival|approved competitor list/i.test(s)) return PLAIN.noRival;
  if (/captcha|robot|unusual traffic|sign[- ]?in|log[- ]?in|consent wall|\b(403|429)\b|rate[- ]?limit|forbidden|access denied|refused us|walled|no US exit/i.test(s)) return PLAIN.refused;
  if (/nothing (was )?found|holds nothing|no results|none found/i.test(s)) return PLAIN.nothing;
  if (/Error\b|\bE[A-Z]{4,}\b/.test(s) || /\bexit \d+|exception|failed|timed? ?out/i.test(s)) return PLAIN.ours;
  return PLAIN.unfinished;
}
/** the folders of a laptop are cut from a raw text; the file's own name stays */
export const cutPaths = (s: string): string => s.replace(/(?:(?<![A-Za-z])[A-Za-z]:[\\/]|site-checks[\\/]|skills[\\/])(?:[^\\/:*?"<>|,;()\n]{1,80}[\\/])*/g, '');
/** the reasons the worker writes, as a person's words (ONE map); any other reason shows as written */
const REASON: [RegExp, string][] = [[/^no heartbeat/i, t('DP-1.7-14', 'The run stopped answering')]];
/** one row per reason prefix the worker writes (the prefix only; the why after it is not matched) */
const HEADLINE: [RegExp, string][] = [
  [/^no heartbeat/, t('DP-1.7-14', 'The run stopped answering')],
  [/^RESUME-NO-FOLDER:/, t('DP-1.7-14', 'The run cannot go on: its working files are not on this laptop')],
  [/^UNKNOWN-KIND:/, t('DP-1.7-14', 'This kind of run cannot be started here')],
  [/^seo run exit \d+: DB (OUTBOX|UPLOADS): /, t('DP-1.7-14', 'The run did its work, but part of its results did not reach the board. It is not complete here.')],
  [/^seo run exit \d+: END DOCUMENTS: \d+ of \d+ not made/, t('DP-1.7-14', 'The run ended without all of its end documents (the client PDF or the page plan). It is not complete here.')],
  [/^seo run exit \d+/, t('DP-1.7-14', 'The run stopped with an error')],
  [/^seo run did not finish/, t('DP-1.7-14', 'The run did not finish')],
];
const NO_WORDS = t('DP-1.7-14', 'The run stopped, and the reason has no plain words yet');
/** the files the run names, as a person's words (ONE map); a file not in it shows as the words of its own name, never as a path */
const FILE: Record<string, string> = {
  'business.json': t('DP-1.7-17', 'business details'), 'sitemap.json': t('DP-1.7-17', 'page list'), 'summary.md': t('DP-1.7-17', 'page plan summary'),
  'findings.json': t('DP-1.7-17', 'findings'), 'seeds.json': t('DP-1.7-17', 'search seeds'), 'competitors-proposed.json': t('DP-1.7-17', 'proposed competitors'), 'research-cost.json': t('DP-1.7-17', 'research cost'), 'targets.json': t('DP-1.7-17', 'targets'),
};
const FILE_TOKEN = /[\w-]+(?:\/[\w.-]+)*\.(?:json|md|pdf|html|txt)\b/g;
const isFile = (n: string): boolean => /\.(json|md|pdf|html|txt)$/i.test(n.trim());
export const fileWords = (n: string): string => { const b = n.split('/').pop() ?? n; return FILE[b] ?? b.replace(/\.[a-z]+$/i, '').replace(/[-_]+/g, ' '); };
/** a text with every path or file name in it put into words */
export const plainFiles = (s: string): string => s.replace(FILE_TOKEN, fileWords);
/** a stop reason as a plain headline; a reason with no row keeps its raw line (files in words, never markup) for a second, muted line */
export function runReason(raw: string): { headline: string; raw: string | null } {
  const s = raw.trim();
  const a = /^APPROVAL-NOT-SENT: the ([\w-]+) file/.exec(s);
  if (a) { const f = APPROVAL_FILE[a[1]!]; return { headline: t('DP-1.7-14', 'The') + ' ' + (f ? fileWords(f) : a[1]!.replace(/[-_]+/g, ' ')) + ' ' + t('DP-1.7-14', 'could not be sent to be checked again'), raw: null }; }
  const h = HEADLINE.find(([re]) => re.test(s));
  return h ? { headline: h[1], raw: null } : { headline: NO_WORDS, raw: plainFiles(raw) };
}
export const reasonText = (r: string): string => plainFiles(REASON.find(([re]) => re.test(r.trim()))?.[1] ?? r);

/** a failed run after a step ran: where it stopped. Null when it did not fail or no step ran (then the start error speaks). */
export function failedLine(run: RunRow | null, steps: StepRow[]): string | null {
  if (run?.state !== 'failed' || !steps.some(s => s.state !== 'pending' && s.state !== 'skipped')) return null;
  const f = steps.find(s => s.state === 'failed');
  return f ? WORDS.stoppedAt + ' ' + stepLabel(f.step) : WORDS.stopped;
}

const RUN_WORD: Record<RunState, string> = {
  queued: t('DP-1.7-14', 'Queued'), running: t('DP-1.7-14', 'Running'), waiting_person: t('DP-1.7-14', 'Waiting for a person'), waiting_claude: t('DP-1.7-14', 'Waiting for Claude'),
  done: t('DP-1.7-14', 'Done'), failed: t('DP-1.7-14', 'Failed'), blocked: t('DP-1.7-14', 'Blocked'), cancelled: t('DP-1.7-14', 'Cancelled'),
};
const STEP_WORD: Record<StepState, string> = {
  pending: t('DP-1.7-16', 'Not started'), running: t('DP-1.7-16', 'Running'), done: t('DP-1.7-16', 'Done'), skipped: t('DP-1.7-16', 'Skipped'),
  waiting_person: t('DP-1.7-16', 'Waiting for a person'), waiting_claude: t('DP-1.7-16', 'Waiting for Claude'), failed: t('DP-1.7-16', 'Failed'), blocked: t('DP-1.7-16', 'Blocked'),
};
/** the laptop's answer when nothing is missing: a done run whose every step was skipped with the reason 'held'; N = those steps. A step that ran, or another reason, is not this. */
export function nothingToRun(run: RunRow | null, steps: StepRow[]): number | null {
  if (run?.state !== 'done' || steps.length === 0) return null;
  return steps.every(s => s.state === 'skipped' && s.skip_reason === 'held') ? steps.length : null;
}
export const nothingLine = (n: number): string => t('DP-1.7-14', 'nothing to run') + ': ' + n + ' ' + t('DP-1.7-14', 'held');
export const runWord = (s: RunState): string => RUN_WORD[s] ?? s;

export interface StepView { step: string; kind: 'pill' | 'plain'; label: string; note: string | null }
/** a skipped or blocked step is a pill with its line (skip_reason / detail); every other state is plain words */
export function stepView(s: StepRow): StepView {
  const label = STEP_WORD[s.state] ?? s.state;
  const why = s.detail || s.skip_reason;
  if (s.state === 'skipped') return { step: s.step, kind: 'pill', label, note: s.skip_reason === 'held' ? PLAIN.held : why ? plainReason(why) : null };
  if (s.state === 'blocked') return { step: s.step, kind: 'pill', label, note: s.detail ? plainReason(s.detail) : null };
  return { step: s.step, kind: 'plain', label, note: s.state === 'failed' && s.detail ? REASON.find(([re]) => re.test(s.detail!.trim()))?.[1] ?? plainReason(s.detail) : null };
}

export interface Counts { done: number; skipped: number; blocked: number; failed: number; missing: number }
/** missing = a step still to do (not started, running or waiting): never a skipped, blocked, failed or done one */
export function countSteps(steps: StepRow[]): Counts {
  const c: Counts = { done: 0, skipped: 0, blocked: 0, failed: 0, missing: 0 };
  for (const s of steps) {
    if (s.state === 'done') c.done++; else if (s.state === 'skipped') c.skipped++; else if (s.state === 'blocked') c.blocked++; else if (s.state === 'failed') c.failed++; else c.missing++;
  }
  return c;
}
export const countsLine = (c: Counts): string => [c.done + ' ' + t('DP-1.7-16', 'done'), c.skipped + ' ' + t('DP-1.7-16', 'skipped'), c.blocked + ' ' + t('DP-1.7-16', 'blocked'), c.failed + ' ' + t('DP-1.7-16', 'failed'), c.missing + ' ' + t('DP-1.7-16', 'to do')].join(', ');

export interface RunControls { runDisabled: boolean; runReason: string | null; resume: boolean; waitingClaude: boolean }
/** Run: enabled when no run is active, else disabled with the reason. Resume: only on a run that waits for a person. Waiting for Claude: words, no button. */
export function controls(run: RunRow | null): RunControls {
  const active = isActive(run?.state);
  return {
    runDisabled: active,
    runReason: active && run?.state !== 'waiting_person' ? t('DP-1.7-14', 'A run is already going') : null,
    resume: run?.state === 'waiting_person',
    waitingClaude: run?.state === 'waiting_claude',
  };
}

export interface DocGroup { step: string | null; docs: DocRow[] }
/** documents by the step that made them; run-level ones (step null) first */
export function groupDocs(docs: DocRow[]): DocGroup[] {
  const by = new Map<string | null, DocRow[]>();
  for (const d of docs) by.set(d.step, [...(by.get(d.step) ?? []), d]);
  const keys = [...by.keys()].sort((a, b) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)));
  return keys.map(step => ({ step, docs: by.get(step)! }));
}
/** a body document as text: a string as it is, anything else as indented JSON */
export const bodyText = (b: unknown): string => typeof b === 'string' ? b : JSON.stringify(b, null, 2);
/** a body as lines of words: the pages of a plan, one per line; other documents as key: value lines. Raw data stays behind "Show data". */
export function bodyLines(b: unknown): string[] {
  if (b == null || typeof b !== 'object') return [];
  const o = b as Record<string, unknown>;
  const name = (p: unknown): string => typeof p === 'string' ? stepLabel(p) : p && typeof p === 'object' ? stepLabel(String((p as Record<string, unknown>).title ?? (p as Record<string, unknown>).name ?? (p as Record<string, unknown>).slug ?? (p as Record<string, unknown>).path ?? '')) : String(p);
  if (Array.isArray(o.pages)) return o.pages.map(name);
  return Object.entries(o).flatMap(([k, v]) => v != null && typeof v !== 'object' ? [stepLabel(k) + ': ' + String(v)] : Array.isArray(v) && v.every(x => typeof x !== 'object') ? [stepLabel(k) + ': ' + v.join(', ')] : []);
}
export function docName(d: DocRow): string {
  if (d.kind.startsWith(DOC_KINDS.approvalPrefix) || !d.name) return stepLabel(d.kind);
  if (!isFile(d.name) && !d.name.includes('/')) return stepLabel(d.kind) + ': ' + d.name;
  const from = d.step ?? (d.name.includes('/') ? d.name.split('/')[0]! : null);
  if (d.kind === 'evidence') return from ? t('DP-1.7-17', 'Evidence from') + ' ' + stepLabel(from) : stepLabel(d.kind);
  const w = fileWords(d.name);
  return w.replace(/^./, c => c.toUpperCase());
}

/** what a waiting run needs: the waiting step's own detail as written, else the run's waiting_for */
export function needOf(run: RunRow | null, steps: StepRow[], open?: number): string | null {
  if (run?.state !== 'waiting_person') return null;
  const n = steps.find(s => s.state === 'waiting_person' && s.detail)?.detail ?? run.waiting_for ?? null;
  if (n == null) return null;
  const need = parseNeed(n);
  if (!need) return plainFiles(n);
  // a NEEDS-INPUT line is never shown as written: the staff words say it, with the count of places still open (else the places the line names)
  if (need.tool !== 'confirm-profile') return STAFF.waitingGeneral;
  const count = open ?? need.places.length;
  return count === 1 ? STAFF.waitingOne : count > 1 ? STAFF.waitingMany.replace('{count}', String(count)) : STAFF.waitingGeneral;
}
export interface Need { tool: string | null; places: string[] }
/** the fields of a "NEEDS-INPUT <tool>: place <id> (...)" line (lib-run-writer.mjs, confirm-profile.mjs); null when the text is not a NEEDS-INPUT line */
export function parseNeed(line: string): Need | null {
  if (!/^NEEDS-INPUT\b/.test(line)) return null;
  const tool = /^NEEDS-INPUT\s+([a-z][a-z0-9-]*):/.exec(line)?.[1] ?? null;
  const places = [...line.matchAll(/\bplace\s+([a-z0-9][a-z0-9-]*)/g)].map(m => m[1]!);
  return { tool, places: [...new Set(places)] };
}

export interface Approval { kind: string; doc: DocRow | null }
/** an approve-<kind> wait: the kind and its document (the row of kind approval-<kind>; the one named by its file when there are several) */
export function approvalFor(run: RunRow | null, steps: StepRow[], docs: DocRow[]): Approval | null {
  if (run?.state !== 'waiting_person') return null;
  const w = steps.find(s => s.state === 'waiting_person' && APPROVAL_STEP[s.step]);
  if (!w) return null;
  const kind = APPROVAL_STEP[w.step]!;
  const rows = docs.filter(d => d.kind === DOC_KINDS.approvalPrefix + kind);
  return { kind, doc: rows.find(d => d.name === APPROVAL_FILE[kind]) ?? rows[0] ?? null };
}
/** the plan approval's files: the page-plan documents named by digest.json's file list, in the digest's order (PLAN-FOLDER-DIGEST) */
export function planLinks(a: Approval, docs: DocRow[]): DocRow[] {
  const files = a.kind === 'plan' ? (a.doc?.body as { files?: { path?: unknown }[] } | null | undefined)?.files : undefined;
  if (!Array.isArray(files)) return [];
  const out: DocRow[] = [];
  for (const f of files) {
    const d = typeof f?.path === 'string' ? docs.find(x => x.kind === DOC_KINDS.plan && x.name === 'plan/' + f.path) : undefined;
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}
/** a body row is read on screen as it is shown; an upload row is read when its link was made. The key holds the sha, so a changed file must be opened again. */
export const openKey = (d: DocRow): string => d.id + ':' + (d.sha256 ?? '');
export interface ApproveGate { enabled: boolean; reason: string | null }
export function approveGate(a: Approval, opened: ReadonlySet<string>): ApproveGate {
  if (!a.doc) return { enabled: false, reason: WORDS.noApproveFile };
  if (!a.doc.sha256) return { enabled: false, reason: WORDS.noFingerprint };
  if (a.doc.storage_path && !opened.has(openKey(a.doc))) return { enabled: false, reason: WORDS.openFirst };
  return { enabled: true, reason: null };
}
