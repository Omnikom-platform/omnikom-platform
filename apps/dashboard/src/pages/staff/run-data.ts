// The run screen's reads (BETA 6c): audit_runs, audit_run_steps and audit_documents by supabase.from. The wall is the database's (RLS: staff + aal2 + an open
// window, migration 43:27); a login that is not let in gets no rows. The page re-reads every 5 s while the run is going, stops when it ends and does not read while hidden.
import { useEffect, useState } from 'react';
import { supabase } from '../../supabase';
import { isActive, type DocRow, type RunRow, type StepRow } from './run-view';
import type { AnswerRow } from './profile-confirm';

export const POLL_MS = 5000;
export interface RunData { run: RunRow | null; steps: StepRow[]; docs: DocRow[]; /** the places and the profile answers (business_answers); absent = none */ answers?: AnswerRow[] }
type Reader = { from: (t: string) => any };   // eslint-disable-line @typescript-eslint/no-explicit-any

const RUN_COLS = 'id,state,waiting_for,error,created_at,started_at,finished_at';
const STEP_COLS = 'step,station,part,state,skip_reason,detail';
const DOC_COLS = 'id,kind,name,step,body,storage_path,sha256';
const ANSWER_COLS = 'id,question,item,value,confirmed_at';

/** the newest run of a client with its steps and documents; the reads are the caller's own, so RLS decides what comes back */
export async function readRun(ws: string, db: Reader = supabase): Promise<RunData> {
  const runs = await db.from('audit_runs').select(RUN_COLS).eq('workspace_id', ws).order('created_at', { ascending: false }).limit(1);
  if (runs.error) throw runs.error;
  const run = (runs.data?.[0] ?? null) as RunRow | null;
  if (!run) return { run: null, steps: [], docs: [] };
  const [steps, docs, answers] = await Promise.all([
    db.from('audit_run_steps').select(STEP_COLS).eq('run_id', run.id).order('started_at', { ascending: true, nullsFirst: false }).order('step'),
    db.from('audit_documents').select(DOC_COLS).eq('run_id', run.id).order('created_at', { ascending: true }),
    db.from('business_answers').select(ANSWER_COLS).eq('workspace_id', ws).in('question', ['position.place', 'confirm.profile']),
  ]);
  if (steps.error) throw steps.error;
  if (docs.error) throw docs.error;
  if (answers.error) throw answers.error;
  return { run, steps: (steps.data ?? []) as StepRow[], docs: (docs.data ?? []) as DocRow[], answers: (answers.data ?? []) as AnswerRow[] };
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
