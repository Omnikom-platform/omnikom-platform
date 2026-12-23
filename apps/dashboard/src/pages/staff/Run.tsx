// The run screen (BETA 6c, DP-1.7-14 to DP-1.7-17): one button queues the run; the run ends with the audit PDF and the page plan. RunView is a plain function of its props;
// Run (the page) reads by run-data.ts and sends the three presses to the staff-beta door: queue_run, run_resume, doc_link (a link is made on the press only, never on a re-read).
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { t } from '../../plan';
import { useClientBoard } from '../../data';
import { staffBeta } from '../../api';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { useRun, type RunData } from './run-data';
import { makeApprover, runCalls } from './run-calls';
import { WORDS, plainFiles, planLinks, approvalFor, approveGate, bodyText, controls, cutPaths, PLAIN, needOf, openKey, countSteps, countsLine, bodyLines, failedLine, runReason, stepLabel, nothingLine, nothingToRun, docName, groupDocs, runWord, stepView, type DocRow } from './run-view';
import { ProfileConfirm } from './ProfileConfirm';
import { RunResults } from './RunResults';
import order from 'virtual:run-order';
import { groupByStation, noteShown, waitsFor, waitsLine, whatOf, personLine } from './run-order';
import { PROFILE_STEP, WORDS as PROFILE_WORDS, profilePlaces, profileReady, saveProfileAnswer, type ProfileAnswer } from './profile-confirm';
import css from './Run.module.css';
import staff from './Staff.module.css';

export interface RunViewProps {
  data: RunData;
  note: string | null;
  busy: boolean;
  onRun: () => void;
  onResume: () => void;
  onFile: (documentId: string) => void;
  /** the kinds-and-files this screen has opened (openKey); an upload row counts when its link was made */
  opened?: ReadonlySet<string>;
  onApprove?: (kind: string, sha256: string) => void;
  /** the answer to the profile question of one place (confirm-profile wait) */
  onProfile?: (place: string, answer: ProfileAnswer, link: string) => void;
}

/** one document (a function, not a component, so a test reads its tree): a body is text, a path is the press that asks for a link */
function doc(d: DocRow, onFile: (id: string) => void) {
  return (
    <li key={d.id} className={css.doc} data-doc={d.id} data-form={d.storage_path ? 'file' : 'body'}>
      <span className={css.name}>{docName(d)}</span>
      {d.storage_path ? (
        <button type="button" className={css.file} data-plan="DP-1.7-17" onClick={() => onFile(d.id)}>{WORDS.getFile}</button>
      ) : (
        typeof d.body === 'string' ? <pre className={css.body} data-plan="DP-1.7-17">{cutPaths(d.body)}</pre> : (
          <div className={css.body}>
            {bodyLines(d.body).length ? <ul className={css.lines} data-lines="">{bodyLines(d.body).map((l, i) => <li key={i} data-plan="DP-1.7-17">{cutPaths(l)}</li>)}</ul> : null}
            <details data-plan="DP-1.7-17"><summary data-plan="DP-1.7-17">{WORDS.showData}</summary><pre className={css.raw}>{cutPaths(bodyText(d.body))}</pre></details>
          </div>
        )
      )}
    </li>
  );
}

/** The drawing: the newest run of the client, its steps and its documents. */
export function RunView({ data, note, busy, onRun, onResume, onFile, opened = new Set(), onApprove = () => {}, onProfile = () => {} }: RunViewProps) {
  const { run, steps, docs } = data;
  const approval = approvalFor(run, steps, docs), gate = approval ? approveGate(approval, opened) : null;
  const c = controls(run);
  const counts = countSteps(steps);
  const places = !approval && run?.state === 'waiting_person' && steps.some(s => s.step === PROFILE_STEP && s.state === 'waiting_person') ? profilePlaces(data.answers ?? [], docs) : [];
  const need = needOf(run, steps, places.length > 0 ? places.filter(p => !p.confirmed).length : undefined);
  const planned = approval ? planLinks(approval, docs) : [];
  const shown = docs.filter(d => d.id !== approval?.doc?.id && !planned.includes(d));
  const OPEN = ['waiting_person', 'waiting_claude', 'failed', 'blocked'];
  const open = steps.filter(s => OPEN.includes(s.state));
  const team = steps.map(s => ({ step: s.step, what: whatOf(s, order), raw: /^NEEDS-INPUT/.test(s.detail ?? '') ? null : s.detail ?? s.skip_reason })).filter(x => x.what || x.raw);
  const line = (s: RunData['steps'][number]) => {
    const v = stepView(s), wait = waitsFor(s, steps, order), person = personLine(s);
    return (
      <li key={s.step} className={css.line} data-step={s.step} data-state={s.state}>
        <span className={css.name}>{stepLabel(s.step)}</span>
        {v.kind === 'pill'
          ? <span className={css.pill} data-pill="" data-plan="DP-1.7-16">{v.label}{noteShown(v.note, wait) ? <span className={css.muted}>{noteShown(v.note, wait)}</span> : null}</span>
          : <span data-plan="DP-1.7-16">{v.label}</span>}
        {v.kind === 'plain' && v.note ? <span className={css.reason} data-reason="">{v.note}</span> : null}
        {wait ? <span className={css.reason} data-waits-for={wait} data-plan="DP-1.7-16">{waitsLine(wait)}</span> : null}
        {person ? <span className={css.reason} data-person="" data-plan="DP-1.7-16">{person}</span> : null}
      </li>
    );
  };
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
          {failedLine(run, steps) ? <p role="alert" data-plan="DP-1.7-14">{failedLine(run, steps)}</p> : null}
          {run.error ? <p className={css.muted} data-plan="DP-1.7-14">{runReason(run.error).headline}</p> : null}
          {run.error && runReason(run.error).raw !== null ? (
            <details className={css.team} data-plan="DP-1.7-14"><summary data-plan="DP-1.7-14">{PLAIN.details}</summary><p className={css.rawReason} data-raw-reason="">{cutPaths(runReason(run.error).raw!)}</p></details>
          ) : null}
          {c.resume ? (
            <div className={css.wait} data-wait="person">
              {need ? <p data-need="" data-plan="DP-1.7-14">{need}</p> : null}
              {approval ? (
                <div className={css.approve} data-approve={approval.kind}>
                  {approval.doc ? <ul className={css.list}>{doc(approval.doc, onFile)}</ul> : null}
                  {planned.length > 0 ? <ul className={css.list} data-plan-files="">{planned.map(d => doc(d, onFile))}</ul> : null}
                  {gate?.reason ? <p className={css.muted} data-plan="DP-1.7-14">{gate.reason}</p> : null}
                  <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={busy || !gate?.enabled}
                    onClick={() => { if (approval.doc?.sha256) onApprove(approval.kind, approval.doc.sha256); }}>{WORDS.approve}</button>
                  {approval.doc && !approval.doc.sha256 ? <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={busy} onClick={onResume}>{WORDS.resume}</button> : null}
                </div>
              ) : places.length > 0 ? (
                <>
                  <ProfileConfirm rows={places} busy={busy} onSave={onProfile} />
                  {profileReady(places) ? <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={busy} onClick={onResume}>{WORDS.resume}</button>
                    : <p className={css.muted} data-plan="DP-1.7-14">{PROFILE_WORDS.waitAll}</p>}
                </>
              ) : (
                <>
                  <p className={css.muted} data-nothing-to-answer="" data-plan="DP-1.7-14">{WORDS.nothingToAnswer}</p>
                  <button type="button" className={css.primary} data-plan="DP-1.7-14" disabled={busy} onClick={onResume}>{WORDS.resume}</button>
                </>
              )}
            </div>
          ) : null}
          {c.waitingClaude ? <p className={css.muted} data-wait="claude" data-plan="DP-1.7-14">{WORDS.waitingClaude}</p> : null}
          <h2 data-plan="DP-1.7-16">{WORDS.stepsHeading}</h2>
          {steps.length === 0 ? <p data-plan="DP-1.7-16">{WORDS.noSteps}</p> : (
            <>
              {open.length ? <ul className={css.list} data-open="">{open.map(line)}</ul> : null}
              <details className={css.team} data-steps="" data-plan="DP-1.7-16">
                <summary data-plan="DP-1.7-16">{PLAIN.show + ' ' + steps.length + ' ' + PLAIN.steps}</summary>
                <p className={css.muted} data-counts="" data-plan="DP-1.7-16">{countsLine(counts)}</p>
                {groupByStation(steps.filter(s => !OPEN.includes(s.state)), order).map(g => (
                  <div key={g.station} className={css.group} data-station={g.station}>
                    <h3 className={css.groupHead} data-plan="DP-1.7-16">{(g.what ?? stepLabel(g.station)).replace(/^./, c => c.toUpperCase())}</h3>
                    <ul className={css.list}>{g.rows.map(line)}</ul>
                  </div>
                ))}
              </details>
              {team.length ? (
                <details className={css.team} data-team="" data-plan="DP-1.7-16">
                  <summary data-plan="DP-1.7-16">{PLAIN.details}</summary>
                  <ul className={css.list}>
                    {team.map(x => (
                      <li key={x.step} className={css.line}>
                        <span className={css.name}>{stepLabel(x.step)}</span>
                        {x.what ? <span className={css.reason} data-what="">{cutPaths(plainFiles(x.what))}</span> : null}
                        {x.raw ? <span className={css.reason} data-raw="">{cutPaths(x.raw)}</span> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          )}
          <details className={css.team} data-docs="" data-plan="DP-1.7-17">
          <summary data-plan="DP-1.7-17">{PLAIN.details}</summary>
          {docs.length > 0 && shown.length === 0 ? null : <h2 data-plan="DP-1.7-17">{WORDS.docsHeading}</h2>}
          {docs.length === 0 ? <p data-plan="DP-1.7-17">{WORDS.noDocs}</p> : groupDocs(shown).map(g => (
            <div key={g.step ?? '(run)'} className={css.group} data-group={g.step ?? ''}>
              <h3 className={css.groupHead} data-plan="DP-1.7-17">{g.step ? stepLabel(g.step) : WORDS.runDocs}</h3>
              <ul className={css.list}>{g.docs.map(d => doc(d, onFile))}</ul>
            </div>
          ))}
          </details>
        </>
      )}
    </section>
  );
}

/** The page (/staff/run/$ws): reads the client's newest run and keeps it fresh while it goes. */
export function Run() {
  const { ws } = useParams({ strict: false }) as { ws: string };
  const { data, error, reload } = useRun(ws);
  const name = useClientBoard(ws).data?.find(c => c.id === ws)?.name;
  useEffect(() => { document.title = name ? `${name}: ${t('DP-1.7-14', 'run')}` : t('DP-1.7-14', 'Run'); }, [name]);
  const calls = runCalls(ws, staffBeta);
  const [busy, setBusy] = useState(false), [note, setNote] = useState<string | null>(null), [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const approver = useRef<{ ws: string; fn: ReturnType<typeof makeApprover> } | null>(null);
  if (!approver.current || approver.current.ws !== ws) approver.current = { ws, fn: makeApprover(staffBeta, ws) };
  const press = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true); setNote(null);
    try { await fn(); reload(); } catch { setNote(fail); } finally { setBusy(false); }
  };
  const header = (
    <header className={staff.head}>
      <h1 data-plan="DP-1.7-14">{WORDS.heading}</h1>
      <Link to="/staff" className={staff.link} data-plan="DP-1.7-14">{WORDS.back}</Link>
      {name ? <p className={css.client} data-plan="DP-1.7-30">{name}</p> : null}
    </header>
  );
  if (error && !data) return <section className={staff.page}>{header}<p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p></section>;
  if (!data) return <section className={staff.page}>{header}<Skeleton /></section>;
  return (
    <section className={staff.page}>
      {header}
      {error ? <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p> : null}
      <RunResults data={data} link={calls.fileLink} />
      <RunView
        data={data} note={note} busy={busy}
        onRun={() => void press(() => calls.queue(Boolean(data.run)), WORDS.notQueued)}
        onResume={() => void press(() => calls.resume(data.run?.id ?? ''), WORDS.notResumed)}
        opened={opened}
        onProfile={(place, answer, link) => void press(() => saveProfileAnswer(staffBeta, ws, place, answer, link), PROFILE_WORDS.notSaved)}
        onApprove={(kind, sha) => void press(() => approver.current!.fn(kind, sha, data.run?.id ?? ''), WORDS.notApproved)}
        onFile={id => void press(async () => {
          window.open(await calls.fileLink(id), '_blank', 'noopener');
          const d = data.docs.find(x => x.id === id);
          if (d) setOpened(s => new Set(s).add(openKey(d)));
        }, WORDS.noLink)}
      />
    </section>
  );
}
