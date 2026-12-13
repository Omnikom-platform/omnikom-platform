import { useState, type FormEvent } from 'react';
import { t } from '../../../plan';
import { type Answer, type Api } from '../AddClient.model';
import { EMPTY_INTAKE, GOALS, KIND_OPTIONS, LAUNCH, saveIntake, type IntakeForm } from '../intake.model';
import css from '../AddClient.module.css';
import { useStep } from './useStep';

/** Step 6: the 8 intake questions. Kind, goals, launch state and Search Console are fixed choices; competitors and brand limits are one per line, or none. */
export function StepIntake({ api, ws, onSaved }: { api: Api; ws: string; onSaved: (a: Answer[]) => void }) {
  const [f, setF] = useState<IntakeForm>(EMPTY_INTAKE);
  const set = (p: Partial<IntakeForm>) => setF(old => ({ ...old, ...p }));
  const { busy, error, run } = useStep();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => onSaved(await saveIntake(api, ws, f))); };
  return (
    <form className={css.form} onSubmit={submit} data-plan="DP-1.7-13">
      <label className={css.field} data-plan="DP-1.7-13">What kind of business is it?
        <select name="kind" value={f.kind} onChange={e => set({ kind: e.target.value })}>
          <option value="">{t('DP-1.7-13', 'Pick one')}</option>
          {KIND_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className={css.field} data-plan="DP-1.7-13">What does it sell, in one line?<input name="offer" value={f.offer} onChange={e => set({ offer: e.target.value })} autoComplete="off" /></label>
      <label className={css.field} data-plan="DP-1.7-13">Who is it for?<input name="audience" value={f.audience} onChange={e => set({ audience: e.target.value })} autoComplete="off" /></label>
      <fieldset className={css.choices}>
        <legend data-plan="DP-1.7-13">What should the website produce?</legend>
        {GOALS.map(g => (
          <label key={g.value} className={css.choice}><input type="checkbox" name="goals" value={g.value} checked={f.goals.includes(g.value)} onChange={e => set({ goals: e.target.checked ? [...f.goals, g.value] : f.goals.filter(x => x !== g.value) })} />{g.label}</label>
        ))}
      </fieldset>
      <label className={css.field} data-plan="DP-1.7-13">Competitors already known, one name or site per line
        <textarea name="competitors" rows={3} value={f.competitors} disabled={f.noCompetitors} onChange={e => set({ competitors: e.target.value })} />
      </label>
      <label className={css.choice} data-plan="DP-1.7-13"><input type="checkbox" name="noCompetitors" checked={f.noCompetitors} onChange={e => set({ noCompetitors: e.target.checked })} />None known</label>
      <label className={css.field} data-plan="DP-1.7-13">What the content must or must not say, one per line
        <textarea name="constraints" rows={3} value={f.constraints} disabled={f.noConstraints} onChange={e => set({ constraints: e.target.value })} />
      </label>
      <label className={css.choice} data-plan="DP-1.7-13"><input type="checkbox" name="noConstraints" checked={f.noConstraints} onChange={e => set({ noConstraints: e.target.checked })} />None</label>
      <fieldset className={css.choices}>
        <legend data-plan="DP-1.7-13">Do we have Google Search Console access for this site?</legend>
        {(['yes', 'no'] as const).map(v => (
          <label key={v} className={css.choice}><input type="radio" name="searchConsole" checked={f.searchConsole === v} onChange={() => set({ searchConsole: v })} />{v === 'yes' ? t('DP-1.7-13', 'Yes') : t('DP-1.7-13', 'No')}</label>
        ))}
      </fieldset>
      <fieldset className={css.choices}>
        <legend data-plan="DP-1.7-13">Is the site live, a preview copy, or only planned?</legend>
        {LAUNCH.map(o => (
          <label key={o.value} className={css.choice}><input type="radio" name="launchState" checked={f.launchState === o.value} onChange={() => set({ launchState: o.value })} />{o.label}</label>
        ))}
      </fieldset>
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      <div className={css.actions}><button type="submit" className={css.go} disabled={busy} data-plan="DP-1.7-13">Save and continue</button></div>
    </form>
  );
}
