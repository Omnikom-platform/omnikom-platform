// The first view of "Add a client" (DP-1.7-13): name and web address, one button. The press is start-audit.ts; then the client's run screen.
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { t } from '../../plan';
import type { Api } from './AddClient.model';
import { newStart, startAudit, thereAlready, type StartForm } from './start-audit';
import { stepError } from './steps/useStep';
import css from './AddClient.module.css';

export interface StartViewProps { form: StartForm; busy: boolean; made: boolean; error: string | null; there: string | null; onField: (f: keyof StartForm, v: string) => void; onStart: () => void; onMore: () => void }

/** The drawing: a plain function of its props. Once the client exists its name and type are fixed. */
export function StartView({ form, busy, made, error, there, onField, onStart, onMore }: StartViewProps) {
  const set = (f: keyof StartForm) => (e: { target: { value: string } }) => onField(f, e.target.value);
  return (
    <form className={css.form} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); onStart(); }} data-plan="DP-1.7-13">
      <label className={css.field} data-plan="DP-1.7-13">Name of the business<input name="name" value={form.name} onChange={set('name')} autoComplete="off" readOnly={made} /></label>
      <label className={css.field} data-plan="DP-1.7-13">Web address<input name="web" value={form.web} onChange={set('web')} autoComplete="off" inputMode="url" /></label>
      <label className={css.field} data-plan="DP-1.7-13">Type of business (optional)<input name="trade" value={form.trade} onChange={set('trade')} autoComplete="off" readOnly={made} /></label>
      <label className={css.field} data-plan="DP-1.7-13">Towns it serves, one per line as City, ST (optional)<textarea name="towns" value={form.towns} onChange={set('towns')} autoComplete="off" rows={3} /></label>
      <label className={css.field} data-plan="DP-1.7-13">Phone (optional)<input name="phone" value={form.phone} onChange={set('phone')} autoComplete="off" inputMode="tel" /></label>
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      {there && <p className={css.error} data-there="" data-plan="DP-1.7-13">{there}</p>}
      {busy && <p role="status" className={css.steps} data-plan="DP-1.7-13">Starting the audit</p>}
      <div className={css.actions}>
        <button type="submit" className={css.go} disabled={busy} data-plan="DP-1.7-13">Start the audit</button>
        <button type="button" className={css.skip} disabled={busy || made} onClick={onMore} data-plan="DP-1.7-13">Add more details</button>
      </div>
    </form>
  );
}

export function StartAudit({ api, onMore }: { api: Api; onMore: () => void }) {
  const [form, setForm] = useState<StartForm>({ name: '', web: '', trade: '', towns: '', phone: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [there, setThere] = useState<string | null>(null);
  const st = useRef(newStart());
  const navigate = useNavigate();
  const start = async () => {
    setBusy(true); setError(null); setThere(null);
    try { await navigate({ to: '/staff/run/$ws', params: { ws: await startAudit(api, form, st.current) } }); }
    catch (e) { setError(stepError(e)); setThere(thereAlready(st.current)); }
    finally { setBusy(false); }
  };
  return <StartView form={form} busy={busy} made={st.current.id !== undefined} error={error} there={there}
    onField={(f, v) => setForm(o => ({ ...o, [f]: v }))} onStart={() => void start()} onMore={onMore} />;
}
