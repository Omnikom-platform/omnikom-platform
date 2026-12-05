import { useState, type FormEvent } from 'react';
import { t } from '../../../plan';
import { REACH, saveReach, type Answer, type Api } from '../AddClient.model';
import css from '../AddClient.module.css';
import { useStep } from './useStep';

/** Step 4: where it sells. One pick from the list, or a custom value typed. */
export function StepReach({ api, ws, onSaved }: { api: Api; ws: string; onSaved: (a: Answer) => void }) {
  const [reach, setReach] = useState('local');
  const [custom, setCustom] = useState('');
  const { busy, error, run } = useStep();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => onSaved(await saveReach(api, ws, reach, custom))); };
  return (
    <form className={css.form} onSubmit={submit} data-plan="DP-1.7-13">
      <fieldset className={css.choices}>
        <legend data-plan="DP-1.7-13">How far does it sell?</legend>
        {[...REACH, { value: 'custom', label: t('DP-1.7-13', 'Something else') }].map(r => (
          <label key={r.value} className={css.choice}><input type="radio" name="reach" checked={reach === r.value} onChange={() => setReach(r.value)} />{r.label}</label>
        ))}
      </fieldset>
      {reach === 'custom' && <label className={css.field} data-plan="DP-1.7-13">In your words<input name="custom" value={custom} onChange={e => setCustom(e.target.value)} autoComplete="off" /></label>}
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      <div className={css.actions}><button type="submit" className={css.go} disabled={busy} data-plan="DP-1.7-13">Save and continue</button></div>
    </form>
  );
}
