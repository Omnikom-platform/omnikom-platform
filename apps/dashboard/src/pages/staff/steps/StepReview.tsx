import { Link } from '@tanstack/react-router';
import { confirmAnswer, FormProblem, reviewRows, type Answer, type Api } from '../AddClient.model';
import css from '../AddClient.module.css';
import staff from '../Staff.module.css';
import { t } from '../../../plan';
import { AnswerList } from './AnswerList';
import { useStep } from './useStep';

/** Step 6: every answer given, and the way to the parts and to the run of this client. */
export function StepReview({ api, ws, name, industry, answers, onAnswer }: { api: Api; ws: string; name: string; industry: string; answers: Answer[]; onAnswer: (a: Answer) => void }) {
  const { busy, error, run } = useStep();
  const confirm = (a: Answer) => void run(async () => {
    const r = await confirmAnswer(api, ws, a);
    if (!r.confirmed) throw new FormProblem(t('DP-1.7-13', 'Not confirmed yet. Try again.'));
    onAnswer(r);
  });
  return (
    <div className={css.form}>
      <AnswerList rows={reviewRows(name, industry, answers)} onConfirm={confirm} busy={busy} />
      {error && <p role="alert" className={css.error} data-plan="DP-1.7-13">{error}</p>}
      <div className={css.actions}>
        <Link to="/staff/parts/$ws" params={{ ws }} className={staff.action} data-plan="DP-1.7-13">See the parts</Link>
        <Link to="/staff/run" className={css.skip} data-plan="DP-1.7-13">Go to the run</Link>
      </div>
    </div>
  );
}
