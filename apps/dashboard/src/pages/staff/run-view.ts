// The run screen's words and rules (BETA 6c, DP-1.7-14 to DP-1.7-17), as plain functions of the rows the database answers. Eight step states, eight run states
// (migrations 56 and 58). Skipped and blocked are pills with their own line: a skipped step is not missing, a blocked one is not failed.
import { t } from '../../plan';

export type RunState = 'queued' | 'running' | 'waiting_person' | 'waiting_claude' | 'done' | 'failed' | 'blocked' | 'cancelled';
export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'waiting_person' | 'waiting_claude' | 'failed' | 'blocked';
export interface RunRow { id: string; state: RunState; waiting_for: string | null; error: string | null; created_at: string; started_at: string | null; finished_at: string | null }
export interface StepRow { step: string; station: string; part: string | null; state: StepState; skip_reason: string | null; detail: string | null }
/** exactly one of body / storage_path is set (the table's own check); step null = a document of the whole run */
export interface DocRow { id: string; kind: string; name: string; step: string | null; body: unknown; storage_path: string | null }

/** the states in which a run is still going: the page re-reads, the Run button waits */
export const ACTIVE: readonly RunState[] = ['queued', 'running', 'waiting_person', 'waiting_claude'];
export const isActive = (s: RunState | null | undefined): boolean => s != null && ACTIVE.includes(s);

export const WORDS = {
  heading: t('DP-1.7-14', 'Run'),
  back: t('DP-1.7-14', 'Back to the clients'),
  run: t('DP-1.7-14', 'Run'),
  resume: t('DP-1.7-14', 'Resume'),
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
};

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
  if (s.state === 'skipped') return { step: s.step, kind: 'pill', label, note: s.skip_reason };
  if (s.state === 'blocked') return { step: s.step, kind: 'pill', label, note: s.detail };
  return { step: s.step, kind: 'plain', label, note: s.state === 'failed' ? s.detail : null };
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
    runReason: active && run ? t('DP-1.7-14', 'A run is already going: ') + runWord(run.state).toLowerCase() : null,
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
export const docName = (d: DocRow): string => d.name ? `${d.kind}: ${d.name}` : d.kind;
