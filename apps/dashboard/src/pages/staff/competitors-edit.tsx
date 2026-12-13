import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../plan';
import { staffBeta } from '../../api';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { FormProblem, setAnswer, type Answer, type Api } from './AddClient.model';
import { readAnswers } from './add-client-answers';
import { competitorList } from './intake.model';
import css from './AddClient.module.css';

export const COMPETITOR_WORDS = {
  heading: t('DP-1.7-25', 'Competitors'),
  label: t('DP-1.7-25', 'Competitors already known, one name or site per line'),
  none: t('DP-1.7-25', 'None known'),
  save: t('DP-1.7-25', 'Save'),
  saved: t('DP-1.7-25', 'Saved'),
};

/** The competitors answer a client holds, as the box shows it: one entry per line; a saved empty list is "None known". */
export function competitorsFrom(answers: Answer[]): { text: string; none: boolean } {
  const v = (Array.isArray(answers) ? answers : []).find(a => a.question === 'competitors' && a.item === '')?.value;
  if (!Array.isArray(v)) return { text: '', none: false };
  return { text: v.filter((x): x is string => typeof x === 'string').join('\n'), none: v.length === 0 };
}

/** The save: one set_answer, only when the box is good (the same rules as the add form, intake.model competitorList). */
export async function saveCompetitors(api: Api, ws: string, form: { text: string; none: boolean }): Promise<Answer> {
  const list = competitorList({ competitors: form.text, noCompetitors: form.none });
  return setAnswer(api, ws, 'competitors', list, 'intake');
}

type ViewProps = { text: string; none: boolean; note: string | null; busy: boolean; onText: (v: string) => void; onNone: (v: boolean) => void; onSave: () => void };
export function CompetitorsEditorView(p: ViewProps) {
  return (
    <section className={css.form} aria-label={COMPETITOR_WORDS.heading} data-plan="DP-1.7-25">
      <h2 data-plan="DP-1.7-25">{COMPETITOR_WORDS.heading}</h2>
      <label className={css.field} data-plan="DP-1.7-25">{COMPETITOR_WORDS.label}
        <textarea name="competitors" rows={3} value={p.text} disabled={p.none} onChange={e => p.onText(e.target.value)} />
      </label>
      <label className={css.choice} data-plan="DP-1.7-25"><input type="checkbox" name="noCompetitors" checked={p.none} onChange={e => p.onNone(e.target.checked)} />{COMPETITOR_WORDS.none}</label>
      <div className={css.actions}><button type="button" className={css.go} disabled={p.busy} data-plan="DP-1.7-25" onClick={p.onSave}>{COMPETITOR_WORDS.save}</button></div>
      {p.note ? <p role="status" data-plan="DP-1.7-25">{p.note}</p> : null}
    </section>
  );
}

/** On the client page: reads the client's answers, shows the competitors, and saves the edit through set_answer (no re-add). */
export function CompetitorsEditor({ ws }: { ws: string }) {
  const qc = useQueryClient();
  const read = useQuery({ queryKey: ['add-client-answers', ws], retry: false, gcTime: 0, queryFn: () => readAnswers(ws) });
  const [edit, setEdit] = useState<{ text: string; none: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (read.error) return <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p>;
  if (read.isLoading) return <Skeleton rows={1} />;   // an empty box while the answers are read would be untrue, and None known then would overwrite them
  const now = edit ?? competitorsFrom(read.data as Answer[]);
  const save = () => {
    if (busy) return;
    setBusy(true);
    void saveCompetitors(staffBeta, ws, now).then(() => { setNote(COMPETITOR_WORDS.saved); void qc.invalidateQueries({ queryKey: ['add-client-answers', ws] }); }, (e: unknown) => setNote(e instanceof FormProblem ? e.message : UNREACHABLE)).finally(() => setBusy(false));
  };
  return <CompetitorsEditorView text={now.text} none={now.none} note={note} busy={busy} onText={v => { setEdit({ text: v, none: false }); setNote(null); }} onNone={v => { setEdit({ text: now.text, none: v }); setNote(null); }} onSave={save} />;
}
