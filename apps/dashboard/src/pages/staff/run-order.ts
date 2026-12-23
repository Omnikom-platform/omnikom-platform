// The Run page's order (RUNORDER): the run's step rows grouped by station in the pipeline's order, what a pending step waits for, what a person must do.
// All pure functions of the rows and of the pipeline they are given (the build's virtual:run-order: scripts/run-order.mjs); no hand-kept list of steps.
import { t } from '../../plan';
import { APPROVAL_FILE, APPROVAL_STEP, WORDS, fileWords, stepLabel, type StepRow } from './run-view';
import { PROFILE_STEP } from './profile-confirm';

export interface RunOrder { stations: { id: string; what: string }[]; steps: { id: string; station: string; what: string; dependsOn: string[] }[]; profileStep: string }
export interface StationBlock { station: string; what: string | null; rows: StepRow[] }

/** the run's rows, one block per station in the pipeline's station order, steps in the pipeline's step order; a step the pipeline does not know goes at the end of its own row.station,
 *  a station it does not know after the known ones; a station with no row has no block */
export function groupByStation(rows: StepRow[], pipeline: RunOrder): StationBlock[] {
  const stepAt = new Map(pipeline.steps.map((s, i) => [s.id, i] as const));
  const known = pipeline.stations.map(s => s.id);
  // the row's own station is the step's module (lib-run-writer.mjs: p_station = module): the pipeline's station comes from the step id, the row's only for a step the pipeline does not know
  const stationOf = (r: StepRow): string => pipeline.steps.find(s => s.id === r.step)?.station ?? r.station;
  const extra = [...new Set(rows.map(stationOf))].filter(s => !known.includes(s));
  return [...known, ...extra].flatMap(station => {
    const mine = rows.filter(r => stationOf(r) === station);
    if (mine.length === 0) return [];
    const rank = (r: StepRow): number => stepAt.get(r.step) ?? Infinity;
    // a stable sort keeps unknown steps (rank Infinity) in the order the rows came
    return [{ station, what: pipeline.stations.find(s => s.id === station)?.what ?? null, rows: mine.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(x => x.r) }];
  });
}

/** the step a pending step waits for: its first dependency, in run order, whose row is not done and not skipped; null when none, or the step is not pending or blocked */
export function waitsFor(row: StepRow, rows: StepRow[], pipeline: RunOrder): string | null {
  if (row.state !== 'pending' && row.state !== 'blocked') return null;
  const dep = pipeline.steps.find(s => s.id === row.step)?.dependsOn ?? [];
  const rank = (id: string): number => { const s = pipeline.steps.find(x => x.id === id); return s ? pipeline.stations.findIndex(x => x.id === s.station) * 1000 + pipeline.steps.indexOf(s) : Infinity; };
  const open = dep.filter(id => rows.some(r => r.step === id && r.state !== 'done' && r.state !== 'skipped'));
  return open.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
export const waitsLine = (id: string): string => t('DP-1.7-16', 'Waits for') + ' ' + stepLabel(id);

/** what the step reads or makes, in the pipeline's own words; null for a step the pipeline does not know */
export const whatOf = (row: StepRow, pipeline: RunOrder): string | null => {
  // a part of the line that speaks the engine's state words is for the engine, not for a person: it is left out
  const what = pipeline.steps.find(s => s.id === row.step)?.what;
  return what ? what.split('; ').filter(p => !/\b(BLOCKED|FAILED|SKIPPED|PARTIAL)\b/.test(p)).join('; ') || null : null;
};

/** what a person must do at a step that waits for one, and which button does it; null for any other row */
export function personLine(row: StepRow): string | null {
  if (row.state !== 'waiting_person') return null;
  const kind = APPROVAL_STEP[row.step];
  if (kind) {
    const file = APPROVAL_FILE[kind];
    return (file ? t('DP-1.7-16', 'Open the') + ' ' + fileWords(file) + ', ' + t('DP-1.7-16', 'then press') : t('DP-1.7-16', 'Press')) + ' ' + WORDS.approve;
  }
  if (row.step === PROFILE_STEP) return t('DP-1.7-16', 'Answer the profile question of each place, then press') + ' ' + WORDS.resume;
  // any other step that waits for a person: only Resume lets the run go on
  return t('DP-1.7-16', 'Press') + ' ' + WORDS.resume;
}

/** the engine's own words for a blocked row repeat the wait line when that shows: hidden then, any other detail stays */
export const noteShown = (note: string | null, wait: string | null): string | null => (wait && note && /^BLOCKED: waits for/.test(note) ? null : note);
