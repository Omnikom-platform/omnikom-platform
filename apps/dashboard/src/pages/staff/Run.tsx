// The run screen (BETA 6c, DP-1.7-14 to DP-1.7-17): one button queues the run; the run ends with the audit PDF and the page plan. RunView is a plain function of its props;
// Run (the page) reads by run-data.ts and sends the three presses to the staff-beta door: queue_run, run_resume, doc_link (a link is made on the press only, never on a re-read).
import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { staffBeta } from '../../api';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { useRun, type RunData } from './run-data';
import { runCalls } from './run-calls';
import { WORDS, bodyText, controls, countSteps, countsLine, nothingLine, nothingToRun, docName, groupDocs, runWord, stepView, type DocRow } from './run-view';
import css from './Run.module.css';
import staff from './Staff.module.css';

export interface RunViewProps {
  data: RunData;
  note: string | null;
  busy: boolean;
  onRun: () => void;
  onResume: () => void;
  onFile: (documentId: string) => void;
}

/** one document (a function, not a component, so a test reads its tree): a body is text, a path is the press that asks for a link */
function doc(d: DocRow, onFile: (id: string) => void) {
  return (
    <li key={d.id} className={css.doc} data-doc={d.id} data-form={d.storage_path ? 'file' : 'body'}>
      <span className={css.name}>{docName(d)}</span>
      {d.storage_path ? (
        <button type="button" className={css.file} data-plan="DP-1.7-17" onClick={() => onFile(d.id)}>{WORDS.getFile}</button>
      ) : (
        <pre className={css.body} data-plan="DP-1.7-17">{bodyText(d.body)}</pre>
      )}
    </li>
  );
}

/** The drawing: the newest run of the client, its steps and its documents. */
export function RunView({ data, note, busy, onRun, onResume, onFile }: RunViewProps) {
  const { run, steps, docs } = data;
  const c = controls(run);
  const counts = countSteps(steps);
  return (
    <section className={css.run}>
      <div className={css.bar}>
        <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={c.runDisabled || busy} onClick={onRun}>{WORDS.run}</button>
        {c.runReason ? <p className={css.muted} data-plan="DP-1.7-14">{c.runReason}</p> : null}
      </div>
      {note ? <p role="alert" data-plan="DP-1.7-14">{note}</p> : null}
      {!run ? <p data-plan="DP-1.7-14">{WORDS.noRun}</p> : (
        <>
          <p className={css.state} data-state={run.state} data-plan="DP-1.7-14">{runWord(run.state)}</p>
          {nothingToRun(run, steps) !== null ? <p className={css.muted} data-nothing="" data-plan="DP-1.7-14">{nothingLine(nothingToRun(run, steps)!)}</p> : null}
          {run.error ? <p className={css.muted} data-plan="DP-1.7-14">{run.error}</p> : null}
          {c.resume ? (
            <div className={css.wait} data-wait="person">
              {run.waiting_for ? <p data-plan="DP-1.7-14">{run.waiting_for}</p> : null}
              <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={busy} onClick={onResume}>{WORDS.resume}</button>
            </div>
          ) : null}
          {c.waitingClaude ? <p className={css.muted} data-wait="claude" data-plan="DP-1.7-14">{WORDS.waitingClaude}</p> : null}
          <h2 data-plan="DP-1.7-16">{WORDS.stepsHeading}</h2>
          {steps.length === 0 ? <p data-plan="DP-1.7-16">{WORDS.noSteps}</p> : (
            <>
              <p className={css.muted} data-counts="" data-plan="DP-1.7-16">{countsLine(counts)}</p>
              <ul className={css.list}>
                {steps.map(s => {
                  const v = stepView(s);
                  return (
                    <li key={s.step} className={css.line} data-step={s.step} data-state={s.state}>
                      <span className={css.name}>{s.step}</span>
                      {v.kind === 'pill'
                        ? <span className={css.pill} data-pill="" data-plan="DP-1.7-16">{v.label}{v.note ? <span className={css.muted}>{v.note}</span> : null}</span>
                        : <span data-plan="DP-1.7-16">{v.label}{v.note ? <span className={css.muted}> {v.note}</span> : null}</span>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <h2 data-plan="DP-1.7-17">{WORDS.docsHeading}</h2>
          {docs.length === 0 ? <p data-plan="DP-1.7-17">{WORDS.noDocs}</p> : groupDocs(docs).map(g => (
            <div key={g.step ?? '(run)'} className={css.group} data-group={g.step ?? ''}>
              <h3 data-plan="DP-1.7-17">{g.step ?? WORDS.runDocs}</h3>
              <ul className={css.list}>{g.docs.map(d => doc(d, onFile))}</ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** The page (/staff/run/$ws): reads the client's newest run and keeps it fresh while it goes. */
export function Run() {
  const { ws } = useParams({ strict: false }) as { ws: string };
  const { data, error, reload } = useRun(ws);
  const calls = runCalls(ws, staffBeta);
  const [busy, setBusy] = useState(false), [note, setNote] = useState<string | null>(null);
  const press = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true); setNote(null);
    try { await fn(); reload(); } catch { setNote(fail); } finally { setBusy(false); }
  };
  const header = (
    <header className={staff.head}>
      <h1 data-plan="DP-1.7-14">{WORDS.heading}</h1>
      <Link to="/staff" className={staff.link} data-plan="DP-1.7-14">{WORDS.back}</Link>
    </header>
  );
  if (error && !data) return <section className={staff.page}>{header}<p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p></section>;
  if (!data) return <section className={staff.page}>{header}<Skeleton /></section>;
  return (
    <section className={staff.page}>
      {header}
      {error ? <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p> : null}
      <RunView
        data={data} note={note} busy={busy}
        onRun={() => void press(() => calls.queue(), WORDS.notQueued)}
        onResume={() => void press(() => calls.resume(data.run?.id ?? ''), WORDS.notResumed)}
        onFile={id => void press(async () => {
          window.open(await calls.fileLink(id), '_blank', 'noopener');
        }, WORDS.noLink)}
      />
    </section>
  );
}
