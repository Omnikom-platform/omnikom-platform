// The results of a run at the top of the run screen (DP-1.7-30). ResultsView is a plain function of its props; RunResults asks for the links:
// the site pictures are private files, so each gets one signed link when it first shows, and a file is linked on the press.
import { useEffect, useRef, useState } from 'react';
import type { RunData } from './run-data';
import { cutPaths } from './run-view';
import { STEPS, WORDS, fromRun, lookedAt, partFiles, loadPictures, partStatus, pdfOf, rivals, siteOf, todos, whoFacts } from './run-results';
import css from './RunResults.module.css';

export interface ResultsViewProps { data: RunData; pictures: Record<string, string>; note: string | null; onFile: (documentId: string) => void }

export function ResultsView({ data, pictures, note, onFile }: ResultsViewProps) {
  const { run, steps } = data;
  const docs = data.held ?? data.docs;
  if (!run) return null;
  const facts = whoFacts(docs), others = rivals(docs), rows = todos(docs), pdf = pdfOf(docs), site = siteOf(docs);
  const missing = (text: string) => <p className={css.muted} data-plan="DP-1.7-30">{text}</p>;
  const waiting = (step: string) => missing(partStatus(step, run, steps));
  const files = partFiles(docs);
  const dated = (d: Parameters<typeof fromRun>[0]) => (fromRun(d) ? <p className={css.muted} data-plan="DP-1.7-30">{fromRun(d)}</p> : null);
  const siteWait = run.state === 'failed' || run.state === 'cancelled' || run.state === 'blocked' ? WORDS.before : run.state === 'done' ? WORDS.notMade : WORDS.waitsSite;
  return (
    <section className={css.results} aria-label={WORDS.results}>
      {note ? <p role="alert" data-plan="DP-1.7-30">{note}</p> : null}
      <div className={css.part} data-part="who">
        <h2 data-plan="DP-1.7-30">{WORDS.who}</h2>
        {facts.length ? dated(files.who) : null}
        {facts.length === 0 ? waiting(STEPS.who) : (
          <dl className={css.facts}>
            {facts.map(f => (
              <div key={f.label} className={css.row}>
                <dt data-plan="DP-1.7-30">{f.label}</dt>
                <dd>
                  <span data-plan="DP-1.7-30">{f.value}</span>
                  {f.source ? <span className={css.muted} data-plan="DP-1.7-30">{WORDS.source + ' ' + cutPaths(f.source)}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className={css.part} data-part="competitors">
        <h2 data-plan="DP-1.7-30">{WORDS.competitors}</h2>
        {others ? dated(files.competitors) : null}
        {others === null ? waiting(STEPS.competitors) : others.length === 0 ? missing(lookedAt(docs) ?? WORDS.noRivals) : (
          <ul className={css.list}>
            {others.map((r, i) => (
              <li key={i} className={css.row}>
                <span className={css.name} data-plan="DP-1.7-30">{r.name}</span>
                {r.site ? <span data-plan="DP-1.7-30">{r.site}</span> : null}
                {r.why ? <span data-plan="DP-1.7-30">{r.why}</span> : null}
                {r.state ? <span className={css.muted} data-plan="DP-1.7-30">{r.state}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={css.part} data-part="todo">
        <h2 data-plan="DP-1.7-30">{WORDS.todo}</h2>
        {rows?.length ? dated(files.todo) : null}
        {rows === null ? waiting(STEPS.todo) : rows.length === 0 ? missing(WORDS.noRows) : (
          <ol className={css.list}>
            {rows.map((r, i) => (
              <li key={i} className={css.row}>
                <span className={css.name} data-plan="DP-1.7-30">{r.what}</span>
                {r.why ? <span data-plan="DP-1.7-30">{r.why}</span> : null}
                {r.page ? <span className={css.muted} data-plan="DP-1.7-30">{WORDS.page + ' ' + r.page}</span> : null}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className={css.part} data-part="pdf">
        <h2 data-plan="DP-1.7-30">{WORDS.pdf}</h2>
        {dated(pdf)}
        {pdf ? <button type="button" className={css.file} data-plan="DP-1.7-30" onClick={() => onFile(pdf.id)}>{WORDS.getPdf}</button> : waiting(STEPS.pdf)}
      </div>
      <div className={css.part} data-part="site">
        <h2 data-plan="DP-1.7-30">{WORDS.site}</h2>
        {dated(files.site)}
        {!site.sent ? missing(siteWait) : (
          <>
            {site.pages ? <p data-plan="DP-1.7-30">{site.pages}</p> : null}
            {site.pictures.some(p => pictures[p.id]) ? (
              <ul className={css.pictures}>
                {site.pictures.filter(p => pictures[p.id]).map(p => (
                  <li key={p.id}>
                    <img src={pictures[p.id]} alt={WORDS.picture + ' ' + p.page} loading="lazy" />
                    <span className={css.muted} data-plan="DP-1.7-30">{p.page}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {site.zip ? <button type="button" className={css.file} data-plan="DP-1.7-30" onClick={() => onFile(site.zip!)}>{WORDS.getSite}</button> : null}
            {site.url ? (site.link
              ? <p><a className={css.open} href={site.url} target="_blank" rel="noreferrer" data-plan="DP-1.7-30">{WORDS.openSite}</a></p>
              : <p className={css.muted} data-plan="DP-1.7-30">{site.url}</p>) : null}
            {site.notes.map((n, i) => <p key={i} className={css.muted} data-plan="DP-1.7-30">{site.built ? n : WORDS.stopped + ' ' + n}</p>)}
          </>
        )}
      </div>
    </section>
  );
}

export function RunResults({ data, link }: { data: RunData; link: (documentId: string) => Promise<string> }) {
  const [pictures, setPictures] = useState<Record<string, string>>({}), [note, setNote] = useState<string | null>(null);
  const linkRef = useRef(link);
  linkRef.current = link;
  const ids = siteOf(data.held ?? data.docs).pictures.map(p => p.id).join(' ');
  useEffect(() => { void loadPictures(ids ? ids.split(' ') : [], id => linkRef.current(id), (id, url) => setPictures(p => ({ ...p, [id]: url }))); }, [ids]);
  const onFile = (id: string) => {
    setNote(null);
    linkRef.current(id).then(url => window.open(url, '_blank', 'noopener'), () => setNote(WORDS.noLink));
  };
  return <ResultsView data={data} pictures={pictures} note={note} onFile={onFile} />;
}
