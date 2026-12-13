import { useState, type FormEvent } from 'react';
import { describe, savePlace, type Answer, type Api, type Place } from '../AddClient.model';
import css from '../AddClient.module.css';
import { useStep } from './useStep';

const EMPTY: Place = { kind: 'served', city: '', state: '', address: '', profile: '' };

/** Step 5: each place the business has or serves is one answer, saved when added. A place with a problem is refused on the screen. */
export function StepPlaces({ api, ws, places, onSaved, onNext }: { api: Api; ws: string; places: Answer[]; onSaved: (a: Answer) => void; onNext: () => void }) {
  const [p, setP] = useState<Place>(EMPTY);
  const { busy, error, run } = useStep();
  const set = (k: keyof Place, v: string) => setP(old => ({ ...old, [k]: v }) as Place);
  const none = places.length === 0;   // the review needs a place: ADD_QUESTIONS and firstOpenStep hold position.place as required
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => { onSaved(await savePlace(api, ws, p)); setP(EMPTY); }); };
  return (
    <div className={css.form}>
      {places.length > 0 && <ul className={css.placed}>{places.map(a => <li key={a.id}>{describe(a).text}</li>)}</ul>}
      <form className={css.form} onSubmit={submit} data-plan="DP-1.7-13">
        <fieldset className={css.choices}>
          <legend data-plan="DP-1.7-13">Kind of place</legend>
          <label className={css.choice} data-plan="DP-1.7-13"><input type="radio" name="kind" checked={p.kind === 'served'} onChange={() => set('kind', 'served')} />A city it serves</label>
          <label className={css.choice} data-plan="DP-1.7-13"><input type="radio" name="kind" checked={p.kind === 'branch'} onChange={() => set('kind', 'branch')} />A branch with an address</label>
        </fieldset>
        <label className={css.field} data-plan="DP-1.7-13">City<input name="city" value={p.city} onChange={e => set('city', e.target.value)} autoComplete="off" /></label>
        <label className={css.field} data-plan="DP-1.7-13">State, two capital letters<input name="state" value={p.state} maxLength={2} onChange={e => set('state', e.target.value.toUpperCase())} autoComplete="off" /></label>
        {p.kind === 'branch' && <label className={css.field} data-plan="DP-1.7-13">Address<input name="address" value={p.address} onChange={e => set('address', e.target.value)} autoComplete="off" /></label>}
        <label className={css.field} data-plan="DP-1.7-13">Google business profile link (blank if unknown)<input name="profile" inputMode="url" value={p.profile} onChange={e => set('profile', e.target.value)} autoComplete="off" /></label>
        {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
        <div className={css.actions}>
          <button type="submit" className={css.skip} disabled={busy} data-plan="DP-1.7-13">Add this place</button>
          <button type="button" className={css.go} onClick={onNext} disabled={none} aria-describedby={none ? 'places-need' : undefined} data-plan="DP-1.7-13">Continue to the review</button>
        </div>
        {none && <p id="places-need" className={css.steps} data-plan="DP-1.7-13">Add at least one place before the review.</p>}
      </form>
    </div>
  );
}
