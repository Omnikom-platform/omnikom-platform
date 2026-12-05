import { Link } from '@tanstack/react-router';
import { reviewRows, type Answer } from '../AddClient.model';
import css from '../AddClient.module.css';
import staff from '../Staff.module.css';
import { AnswerList } from './AnswerList';

/** Step 6: every answer given, and the way to the parts and to the run of this client. */
export function StepReview({ ws, name, industry, answers }: { ws: string; name: string; industry: string; answers: Answer[] }) {
  return (
    <div className={css.form}>
      <AnswerList rows={reviewRows(name, industry, answers)} />
      <div className={css.actions}>
        <Link to="/staff/parts/$ws" params={{ ws }} className={staff.action} data-plan="DP-1.7-13">See the parts</Link>
        <Link to="/staff/run" className={css.skip} data-plan="DP-1.7-13">Go to the run</Link>
      </div>
    </div>
  );
}
