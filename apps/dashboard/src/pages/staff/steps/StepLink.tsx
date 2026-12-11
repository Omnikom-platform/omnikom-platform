import { useState, type FormEvent } from 'react';
import { saveLink, type Answer, type Api } from '../AddClient.model';
import css from '../AddClient.module.css';
import { useStep } from './useStep';

/** Steps 2 and 3: the same pick twice, "has one" with its link or "has none" (the website, then the Google business profile). */
export function StepLink({ api, ws, question, step, has, none, linkLabel, urlLabel = 'Link', onSaved }: {
  api: Api; ws: string; question: 'position.site' | 'position.profile'; step: string; has: string; none: string; linkLabel: string; urlLabel?: string; onSaved: (a: Answer) => void;
}) {
  const [pick, setPick] = useState<'has' | 'none'>('has');
  const [url, setUrl] = useState('');
  const { busy, error, run } = useStep();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => onSaved(await saveLink(api, ws, question, step, pick, url))); };
  return (
    <form className={css.form} onSubmit={submit} data-plan="DP-1.7-13">
      <fieldset className={css.choices}>
        <legend data-plan="DP-1.7-13">{linkLabel}</legend>
        <label className={css.choice} data-plan="DP-1.7-13"><input type="radio" name={step} checked={pick === 'has'} onChange={() => setPick('has')} />{has}</label>
        <label className={css.choice} data-plan="DP-1.7-13"><input type="radio" name={step} checked={pick === 'none'} onChange={() => setPick('none')} />{none}</label>
      </fieldset>
      {pick === 'has' && <label className={css.field} data-plan="DP-1.7-13">{urlLabel}<input name="url" inputMode="url" value={url} onChange={e => setUrl(e.target.value)} autoComplete="off" /></label>}
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      <div className={css.actions}><button type="submit" className={css.go} disabled={busy} data-plan="DP-1.7-13">Save and continue</button></div>
    </form>
  );
}
