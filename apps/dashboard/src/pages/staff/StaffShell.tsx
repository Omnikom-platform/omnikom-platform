import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Outlet } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../auth';
import { useStaffAal, useStaffWindow, useVerifiedFactor } from '../../data';
import { staffBeta } from '../../api';
import { supabase } from '../../supabase';
import { plainOr, UNREACHABLE } from '../../lib/problems';
import { t } from '../../plan';
import { Skeleton } from '../../Skeleton';
import { NotFound } from '../NotFound';
import { SignOutButton } from '../SignOutButton';
import { Enrol, PairView } from './Enrol';
import { stage, type Stage } from './staff-gate';
import { submitCode, verifiedFactorId, type Mfa } from './staff-mfa';
import css from './StaffShell.module.css';

const WRONG_CODE = t('DP-1.7-08', 'That code is not right. Try again.');
const NOT_OPENED = t('DP-1.7-10', 'The window did not open. Try again.');
const WINDOW_MINUTES = 60;   // the function's own default; DP-1.7-10 says it

const mfa = () => supabase.auth.mfa as unknown as Mfa;

/** The code prompt (DP-1.7-08): a staff login with a verified authenticator factor, still at the first factor. */
export function CodePromptView({ code, onCode, onSubmit, wrong, busy }: { code: string; onCode: (v: string) => void; onSubmit: () => void; wrong: boolean; busy: boolean }) {
  return (
    <main className={css.page}>
      <div className={css.card} data-card="">
        <h1 data-plan="DP-1.7-08">Staff code</h1>
        <form data-plan="DP-1.7-08" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
          <label data-plan="DP-1.7-08">
            Code from your authenticator app
            <input name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => onCode(e.target.value)} />
          </label>
          {wrong && <p role="alert" data-plan="DP-1.7-08">{WRONG_CODE}</p>}
          <button type="submit" className={css.go} data-plan="DP-1.7-08" disabled={busy || code.trim().length === 0}>Check the code</button>
        </form>
        <SignOutButton />
      </div>
    </main>
  );
}

function CodePrompt({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit() {
    setBusy(true); setFailed(false);
    try {
      const id = await verifiedFactorId(mfa());
      if (!id) { setFailed(true); return; }
      const r = await submitCode(mfa(), id, code.trim());
      if (r === 'ok') onDone(); else { setWrong(true); setCode(''); }
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  if (failed) return <main className={css.page}><p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p><SignOutButton /></main>;
  return <CodePromptView code={code} onCode={setCode} onSubmit={() => void submit()} wrong={wrong} busy={busy} />;
}

/** "Open a window" (DP-1.7-10): staff at the second factor see client data only inside a window, which has a reason. A short reason is the database's own 400 words. */
export function OpenWindowView({ reason, onReason, onSubmit, note, busy }: { reason: string; onReason: (v: string) => void; onSubmit: () => void; note: string | null; busy: boolean }) {
  return (
    <main className={css.page}>
      <div className={css.card} data-card="">
        <h1 data-plan="DP-1.7-10">Open a window</h1>
        <p data-plan="DP-1.7-10">Staff see client data only inside a window. It stays open for 60 minutes.</p>
        <form data-plan="DP-1.7-10" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
          <label data-plan="DP-1.7-10">
            Reason
            <input name="reason" value={reason} onChange={e => onReason(e.target.value)} />
          </label>
          {note && <p role="alert" data-plan="DP-1.7-10">{note}</p>}
          <button type="submit" className={css.go} data-plan="DP-1.7-10" disabled={busy}>Open a window</button>
        </form>
        <SignOutButton />
      </div>
    </main>
  );
}

function OpenWindow({ onOpened }: { onOpened: (until: string) => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true); setNote(null);
    try {
      const out = await staffBeta('staff_open', { reason: reason.trim(), minutes: WINDOW_MINUTES });
      onOpened(String(out?.until ?? ''));
    } catch (e) { setNote(plainOr(e, NOT_OPENED)); } finally { setBusy(false); }
  }
  return <OpenWindowView reason={reason} onReason={setReason} onSubmit={() => void open()} note={note} busy={busy} />;
}

/** The screen for a stage: the tool's own children only at 'tool'. Plain, so a test reads which screen a login gets. */
export function StaffScreen({ at, onDone, onPaired, onOpened, children }: { at: Stage; onDone: () => void; onPaired: (code: string) => void; onOpened: (until: string) => void; children: ReactNode }) {
  if (at === 'not-found') return <main data-plan="DP-1.7-07"><NotFound /></main>;
  if (at === 'enrol') return <Enrol onPaired={onPaired} />;
  if (at === 'code') return <CodePrompt onDone={onDone} />;
  if (at === 'window') return <OpenWindow onOpened={onOpened} />;
  return <>{children}</>;
}

const clock = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };

/** The staff tool's shell (/staff): the gate, then the tool. The wall is in the database; a non-staff login only ever sees "Not found". */
export function StaffShell() {
  const { session } = useSession();
  const qc = useQueryClient();
  const userId = session?.user.id;
  const aal = useStaffAal(userId);
  const isStaff = aal.data?.isStaff === true;
  const second = aal.data?.level === 'aal2';
  const verified = useVerifiedFactor(userId, isStaff && !second);
  const win = useStaffWindow(isStaff && second);
  const [until, setUntil] = useState('');
  const [pair, setPair] = useState<string | null>(null);   // held here: accepting the code makes the login aal2, the gate re-reads and would drop the enrol screen with the code
  useEffect(() => { document.title = t('DP-1.7-10', 'Open a window'); }, []);

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['staff-aal'] }); void qc.invalidateQueries({ queryKey: ['staff-verified'] }); void qc.invalidateQueries({ queryKey: ['staff-window'] }); };
  if (pair) return <PairView code={pair} onContinue={() => { setPair(null); refresh(); }} />;
  if (aal.error || verified.error || win.error) return <main className={css.page}><p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p><SignOutButton /></main>;
  if (aal.isLoading || (isStaff && !second && verified.isLoading) || (isStaff && second && win.isLoading)) return <main className={css.page}><Skeleton /></main>;

  const at = stage({ isStaff, level: aal.data?.level ?? null, hasVerified: verified.data === true, windowOpen: win.data?.open === true });
  return (
    <StaffScreen at={at} onDone={refresh} onPaired={setPair} onOpened={u => { setUntil(u); refresh(); }}>
      {until && clock(until) && <p className={css.until} data-plan="DP-1.7-11">Window open until {clock(until)}</p>}
      <Outlet />
    </StaffScreen>
  );
}
