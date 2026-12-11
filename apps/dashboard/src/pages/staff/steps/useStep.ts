import { useState } from 'react';
import { CallFailed, UNREACHABLE } from '../../../lib/problems';
import { FormProblem } from '../AddClient.model';

/** The words under a failed step: the form's own refusal, or the function's own sentence when its reply carries one (a 400 "That slug is taken.", a 500 "Something went wrong on our side."); the unreachable line for no answer or any other failure. */
export function stepError(e: unknown): string {
  if (e instanceof FormProblem) return e.message;
  if (e instanceof CallFailed && e.problem.plain) return e.problem.message;
  return UNREACHABLE;
}

/** The one wrapper of every step's save: busy while it runs, the words of stepError when it fails. */
export function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(stepError(e)); } finally { setBusy(false); }
  }
  return { busy, error, run };
}
