import css from '../AddClient.module.css';

/** Step 6's list: one pair of label and text for each row, in order. */
export function AnswerList({ rows }: { rows: { label: string; text: string }[] }) {
  return (
    <dl className={css.answers}>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt>{r.label}</dt>
          <dd>{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}
