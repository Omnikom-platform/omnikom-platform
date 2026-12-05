import { isFound, type Answer } from '../AddClient.model';
import css from '../AddClient.module.css';

/** Step 6's list: one pair of label and text for each row, in order. A found answer not yet confirmed has the button Confirm. */
export function AnswerList({ rows, onConfirm, busy = false }: { rows: { label: string; text: string; answer?: Answer }[]; onConfirm?: (a: Answer) => void; busy?: boolean }) {
  return (
    <dl className={css.answers}>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt>{r.label}</dt>
          <dd>
            {r.text}
            {onConfirm && r.answer && isFound(r.answer) && !r.answer.confirmed && (
              <div className={css.actions}><button type="button" className={css.go} disabled={busy} onClick={() => onConfirm(r.answer as Answer)} data-plan="DP-1.7-13">Confirm</button></div>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
