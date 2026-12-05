import { useRef, useState, type FormEvent } from 'react';
import { t } from '../../../plan';
import { INDUSTRIES } from '../industries';
import { startClient, type Answer, type Api } from '../AddClient.model';
import css from '../AddClient.module.css';
import { useStep } from './useStep';

/** Step 1: name, industry and the optional type. The one step that makes the client; its id goes on to the others. */
export function StepBusiness({ api, onMade }: { api: Api; onMade: (id: string, name: string, industry: string, answers: Answer[]) => void }) {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [type, setType] = useState('');
  const { busy, error, run } = useStep();
  const made = useRef<{ id?: string }>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await startClient(api, name, industry, type, made.current);
      onMade(r.id, name.trim(), industry.trim(), r.answers);
    });
  };
  return (
    <form className={css.form} onSubmit={submit} data-plan="DP-1.7-13">
      <label className={css.field} data-plan="DP-1.7-13">Name of the business<input name="name" value={name} onChange={e => setName(e.target.value)} autoComplete="off" /></label>
      <label className={css.field} data-plan="DP-1.7-13">Industry<select name="industry" value={industry} onChange={e => setIndustry(e.target.value)}><option value="">{t('DP-1.7-13', 'Choose an industry')}</option>{INDUSTRIES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <label className={css.field} data-plan="DP-1.7-13">Type of business (optional)<input name="type" value={type} onChange={e => setType(e.target.value)} autoComplete="off" /></label>
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      <div className={css.actions}><button type="submit" className={css.go} disabled={busy} data-plan="DP-1.7-13">Add client</button></div>
    </form>
  );
}
