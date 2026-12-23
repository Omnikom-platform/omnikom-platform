// The run screen's reads (BETA 6c): audit_runs, audit_run_steps and audit_documents by supabase.from. The wall is the database's (RLS: staff + aal2 + an open
// window, migration 43:27); a login that is not let in gets no rows. The page re-reads every 5 s while the run is going, stops when it ends and does not read while hidden.
import { useEffect, useState } from 'react';
import { supabase } from '../../supabase';
import { isActive, type DocRow, type RunRow, type StepRow } from './run-view';
import { asData, FILES, KINDS } from './run-results';
import type { AnswerRow } from './profile-confirm';
import { AXES, type SignalDoc, type StepFact } from './client-page-view';

export const POLL_MS = 5000;
export interface RunData { run: RunRow | null; steps: StepRow[]; docs: DocRow[]; /** the files of the results, from the run they come from and the runs before it, the oldest first */ held?: DocRow[]; /** the run the results come from, when it is not the newest one: the newest run that ended done */ results?: { run: RunRow; steps: StepRow[] }; /** the places and the profile answers (business_answers); absent = none */ answers?: AnswerRow[] }
type Reader = { from: (t: string) => any };   // eslint-disable-line @typescript-eslint/no-explicit-any
// web-read is no axis step of the engine's contract: it is read to say that the results came from a web search
const AXIS_STEPS = [...new Set([...AXES.flatMap(a => a.steps), 'web-read'])];

const RUN_COLS = 'id,state,waiting_for,error,created_at,started_at,finished_at';
const STEP_COLS = 'step,station,part,state,skip_reason,detail';
const DOC_COLS = 'id,kind,name,step,body,storage_path,sha256,created_at';
const RESULT_NAMES: string[] = Object.values(FILES).flat();
const RESULT_KINDS: string[] = Object.values(KINDS);
const ANSWER_COLS = 'id,question,item,value,confirmed_at';

const stepsOf = (run: string, db: Reader) => db.from('audit_run_steps').select(STEP_COLS).eq('run_id', run).order('started_at', { ascending: true, nullsFirst: false }).order('step');

/** the newest run of a client with its steps and documents; the reads are the caller's own, so RLS decides what comes back.
 *  The results are those of the newest run that ended done, with what the runs before it left: a later run that failed or is going neither hides them nor adds to them. */
export async function readRun(ws: string, db: Reader = supabase): Promise<RunData> {
  const runs = await db.from('audit_runs').select(RUN_COLS).eq('workspace_id', ws).order('created_at', { ascending: false }).limit(20);
  if (runs.error) throw runs.error;
  const all20 = (runs.data ?? []) as RunRow[];
  const run = all20[0] ?? null;
  if (!run) return { run: null, steps: [], docs: [] };
  const good = all20.find(r => r.state === 'done');
  const ids = all20.slice(good ? all20.indexOf(good) : 0).map(r => r.id);
  const [steps, docs, answers, byName, byKind, goodSteps] = await Promise.all([
    stepsOf(run.id, db),
    db.from('audit_documents').select(DOC_COLS).eq('run_id', run.id).order('created_at', { ascending: true }),
    db.from('business_answers').select(ANSWER_COLS).eq('workspace_id', ws).in('question', ['position.place', 'confirm.profile']),
    db.from('audit_documents').select(DOC_COLS).in('run_id', ids).in('name', RESULT_NAMES),
    db.from('audit_documents').select(DOC_COLS).in('run_id', ids).in('kind', RESULT_KINDS),
    good && good !== run ? stepsOf(good.id, db) : null,
  ]);
  if (goodSteps?.error) throw goodSteps.error;
  if (byName.error) throw byName.error;
  if (byKind.error) throw byKind.error;
  const all = [...(byName.data ?? []), ...(byKind.data ?? []), ...(ids.includes(run.id) ? docs.data ?? [] : [])] as DocRow[];
  const held = [...new Map(all.map(d => [d.id, d])).values()].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))).map(asData);
  if (steps.error) throw steps.error;
  if (docs.error) throw docs.error;
  if (answers.error) throw answers.error;
  return { run, steps: (steps.data ?? []) as StepRow[], docs: ((docs.data ?? []) as DocRow[]).map(asData), answers: (answers.data ?? []) as AnswerRow[], held,
    ...(good && good !== run ? { results: { run: good, steps: (goodSteps?.data ?? []) as StepRow[] } } : {}) };
}

/** the client's newest 20 runs, the newest first */
async function runIds(ws: string, db: Reader): Promise<string[]> {
  const runs = await db.from('audit_runs').select('id').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(20);
  if (runs.error) throw runs.error;
  return ((runs.data ?? []) as { id: string }[]).map(r => r.id);
}

/** The steps of every run of a client (the newest 20), the newest run first: what each step last met, whatever a later run did. Only the steps asked for. */
export async function readStepFacts(ws: string, steps: string[] = AXIS_STEPS, db: Reader = supabase): Promise<(StepFact & { run_id: string })[]> {
  const ids = await runIds(ws, db);
  if (!ids.length) return [];
  const got = await db.from('audit_run_steps').select('run_id,step,state,skip_reason,detail,finished_at').in('run_id', ids).in('step', steps);
  if (got.error) throw got.error;
  return ((got.data ?? []) as (StepFact & { run_id: string })[]).slice().sort((a, b) => ids.indexOf(a.run_id) - ids.indexOf(b.run_id));
}

/** The signals documents (the runner's signals.json, kind 'signals') of the same runs; a body without axes is not one. */
export async function readSignalDocs(ws: string, db: Reader = supabase): Promise<SignalDoc[]> {
  const ids = await runIds(ws, db);
  if (!ids.length) return [];
  const got = await db.from('audit_documents').select('body').in('run_id', ids).eq('kind', 'signals');
  if (got.error) throw got.error;
  return ((got.data ?? []) as { body: SignalDoc | null }[]).flatMap(r => Array.isArray(r.body?.axes) ? [r.body] : []);
}

export interface Watch { hidden?: () => boolean; ms?: number }
/** Read now, then again every ms while the run is going. Stops for good when a read shows a run that ended (or none); a tick while the page is hidden reads nothing. Returns the stop. */
export function watchRun(read: () => Promise<RunData>, onData: (d: RunData) => void, onError: (e: unknown) => void, o: Watch = {}): () => void {
  const ms = o.ms ?? POLL_MS, hidden = o.hidden ?? (() => typeof document !== 'undefined' && document.hidden);
  let timer: ReturnType<typeof setTimeout> | null = null, stopped = false;
  const tick = async (): Promise<void> => {
    timer = null;
    if (stopped) return;
    if (hidden()) { timer = setTimeout(() => void tick(), ms); return; }
    let again = true;
    try {
      const d = await read();
      if (stopped) return;
      onData(d);
      again = isActive(d.run?.state);
    } catch (e) { if (stopped) return; onError(e); again = false; }
    if (again && !stopped) timer = setTimeout(() => void tick(), ms);
  };
  void tick();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

/** The page's hook: the data, an error flag, and a reload that reads again (after Run or Resume) and keeps watching. */
export function useRun(ws: string): { data: RunData | null; error: boolean; reload: () => void } {
  const [data, setData] = useState<RunData | null>(null), [error, setError] = useState(false), [n, setN] = useState(0);
  useEffect(() => watchRun(() => readRun(ws), d => { setData(d); setError(false); }, () => setError(true)), [ws, n]);
  return { data, error, reload: () => setN(x => x + 1) };
}
