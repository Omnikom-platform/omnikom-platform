import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../supabase';
import { UNREACHABLE } from '../../lib/problems';
import { t } from '../../plan';
import { Skeleton } from '../../Skeleton';
import { SignOutButton } from '../SignOutButton';
import { enrolAfter, pairingAfter, startEnrol, submitCode, type EnrolState, type Mfa } from './staff-mfa';
import css from './StaffShell.module.css';

const WRONG_CODE = t('DP-1.7-09', 'That code is not right. Try again.');

/** After the code is accepted (DP-1.7-09): the pairing code the person reads to the head of operations, who writes the person's factor with it. It never goes into a sign-in field. */
export function PairView({ code, onContinue }: { code: string; onContinue: () => void }) {
  return (
    <main className={css.page}>
      <div className={css.card} data-card="">
        <h1 data-plan="DP-1.7-09">Authenticator app set up</h1>
        <p data-plan="DP-1.7-09">{t('DP-1.7-09', 'Your pairing code: ') + code + '. ' + t('DP-1.7-09', 'Read it to the head of operations.')}</p>
        <button type="button" className={css.go} data-plan="DP-1.7-09" onClick={onContinue}>Continue</button>
      </div>
    </main>
  );
}

/** The first-time enrol (DP-1.7-09): the QR is drawn once, from the state, and is gone when the code is accepted. The secret is never written anywhere else. */
export function EnrolView({ qr, code, onCode, onSubmit, wrong, busy }: { qr: string; code: string; onCode: (v: string) => void; onSubmit: () => void; wrong: boolean; busy: boolean }) {
  return (
    <main className={css.page}>
      <div className={css.card} data-card="">
        <h1 data-plan="DP-1.7-09">Set up your authenticator app</h1>
        <p data-plan="DP-1.7-09">Scan this code with your authenticator app, then type the code it shows.</p>
        <img className={css.qr} src={qr} alt="QR code for your authenticator app" data-plan="DP-1.7-09" />
        <form data-plan="DP-1.7-09" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
          <label data-plan="DP-1.7-09">
            Code
            <input name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => onCode(e.target.value)} />
          </label>
          {wrong && <p role="alert" data-plan="DP-1.7-09">{WRONG_CODE}</p>}
          <button type="submit" className={css.go} data-plan="DP-1.7-09" disabled={busy || code.trim().length === 0}>Finish setup</button>
        </form>
        <SignOutButton />
      </div>
    </main>
  );
}

/** Enrol: asks the auth service for one factor (never when the login already has a verified one), shows its QR, takes the code. */
export function Enrol({ onPaired }: { onPaired: (code: string) => void }) {
  const [state, setState] = useState<EnrolState | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    startEnrol(supabase.auth.mfa as unknown as Mfa).then(e => { if (live) setState({ factorId: e.factorId, qr: e.qr, wrong: false }); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  async function submit() {
    if (!state) return;
    setBusy(true);
    try {
      const r = await submitCode(supabase.auth.mfa as unknown as Mfa, state.factorId, code.trim());
      setState(enrolAfter(state, r)); setCode('');
      const pair = await pairingAfter(state.factorId, r);
      if (pair) onPaired(pair);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  if (failed) return <main className={css.page}><p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p><SignOutButton /></main>;
  if (!state?.qr) return <main className={css.page}><Skeleton /></main>;
  return <EnrolView qr={state.qr} code={code} onCode={setCode} onSubmit={() => void submit()} wrong={state.wrong} busy={busy} />;
}
