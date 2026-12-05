import { useState } from 'react';
import { UNREACHABLE } from '../../../lib/problems';
import { FormProblem } from '../AddClient.model';

/** The one wrapper of every step's save: busy while it runs, the refusal's own words when the form refused, the unreachable line for anything else. */
export function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof FormProblem ? e.message : UNREACHABLE); } finally { setBusy(false); }
  }
  return { busy, error, run };
}
