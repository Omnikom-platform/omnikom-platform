// The results of a run, at the top of the run screen and of the client page (DP-1.7-30). The parts are plain functions of their props; useResultFiles asks for the links:
// the site pictures are private files, so each gets one signed link when it first shows, and a file is linked on the press.
import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { RunData } from './run-data';
import { cutPaths, PLAIN, type DocRow, type RunRow, type StepRow } from './run-view';
import { STEPS, WORDS, beforeLive, fromRun, lookedAt, pageName, partFiles, loadPictures, partStatus, pdfOf, photosLine, placeWords, resultsLine, rivals, sentence, siteOf, todos, whoFacts, whoLine } from './run-results';
import css from './RunResults.module.css';

export interface ResultsViewProps { data: RunData; pictures: Record<string, string>; note: string | null; onFile: (documentId: string) => void }

const missing = (text: string) => <p className={css.muted} data-plan="DP-1.7-30">{text}</p>;
const dated = (d: Parameters<typeof fromRun>[0]) => (fromRun(d) ? <p className={css.muted} data-plan="DP-1.7-30">{fromRun(d)}</p> : null);
/** the files, the run and the steps the results are of: the newest run that ended done, when a later one did not */
const shownOf = (data: RunData, run: RunRow) => ({ docs: data.held ?? data.docs ?? [], run: data.results?.run ?? run, steps: data.results?.steps ?? data.steps });
type Shown = { docs: DocRow[]; run: RunRow; steps: StepRow[] };

function PdfPart({ docs, run, steps, onFile }: Shown & { onFile: (id: string) => void }) {
  const pdf = pdfOf(docs);
  return (
    <div className={css.part} data-part="pdf">
      <h2 data-plan="DP-1.7-30">{WORDS.pdf}</h2>
      {dated(pdf)}
      {pdf ? <button type="button" className={css.file} data-plan="DP-1.7-30" onClick={() => onFile(pdf.id)}>{WORDS.getPdf}</button> : missing(partStatus(STEPS.pdf, run, steps))}
    </div>
  );
}

/** first = the client page: the first picture alone, and the notes stay on the run page */
function SitePart({ docs, run, pictures, onFile, first = false }: Shown & { pictures: Record<string, string>; onFile: (id: string) => void; first?: boolean }) {
  const site = siteOf(docs);
  const siteWait = run.state === 'failed' || run.state === 'cancelled' || run.state === 'blocked' ? WORDS.before : run.state === 'done' ? WORDS.notMade : WORDS.waitsSite;
  const shots = site.pictures.filter(p => pictures[p.id]).slice(0, first ? 1 : undefined);
  const known = placeWords(docs), named = (path: string) => pageName(path, known);
  const { lines, team } = first ? { lines: [], team: [] } : beforeLive(site.notes, known);
  const notes = team.length ? [...lines, team.length === 1 ? WORDS.teamOne : team.length + ' ' + WORDS.teamMany] : lines;
  const photos = site.built ? photosLine(site.photos) : null;
  return (
    <div className={css.part} data-part="site">
      <h2 data-plan="DP-1.7-30">{WORDS.site}</h2>
      {dated(partFiles(docs).site)}
      {!site.sent ? missing(siteWait) : (
        <>
          {site.pages ? <p data-plan="DP-1.7-30">{site.pages}</p> : null}
          {photos ? <p data-plan="DP-1.7-30">{photos}</p> : null}
          {shots.length ? (
            <ul className={first ? css.first : css.pictures}>
              {shots.map(p => (
                <li key={p.id}>
                  <img src={pictures[p.id]} alt={WORDS.picture + ' ' + named(p.page)} loading="lazy" />
                  <span className={css.muted} data-plan="DP-1.7-30">{named(p.page)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {site.zip ? <button type="button" className={css.file} data-plan="DP-1.7-30" onClick={() => onFile(site.zip!)}>{WORDS.getSite}</button> : null}
          {site.url ? (site.link
            ? <p><a className={css.open} href={site.url} target="_blank" rel="noreferrer" data-plan="DP-1.7-30">{WORDS.openSite}</a></p>
            : <p className={css.muted} data-plan="DP-1.7-30">{site.url}</p>) : null}
          {!site.built ? notes.map(n => <p key={n} className={css.muted} data-plan="DP-1.7-30">{WORDS.stopped + ' ' + n}</p>) : notes.length ? (
            <>
              <p className={css.name} data-plan="DP-1.7-30">{WORDS.beforeLive}</p>
              <ul className={css.notes}>{notes.map(n => <li data-note="" key={n} data-plan="DP-1.7-30">{sentence(n)}</li>)}</ul>
            </>
          ) : null}
          {team.length ? (
            <details className={css.team} data-plan="DP-1.7-30">
              <summary data-plan="DP-1.7-16">{PLAIN.details}</summary>
              {team.map(l => <p key={l} className={css.muted} data-plan="DP-1.7-30">{cutPaths(l)}</p>)}
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

const newerLine = (data: RunData) => { const line = resultsLine(data); return line ? <p data-newer="" data-plan="DP-1.7-30">{line}</p> : null; };

export function ResultsView({ data, pictures, note, onFile }: ResultsViewProps) {
  if (!data.run) return null;
  const shown = shownOf(data, data.run), { docs, run, steps } = shown;
  const facts = whoFacts(docs), others = rivals(docs), rows = todos(docs);
  const waiting = (step: string) => missing(partStatus(step, run, steps));
  const files = partFiles(docs);
  return (
    <section className={css.results} aria-label={WORDS.results}>
      {note ? <p role="alert" data-plan="DP-1.7-30">{note}</p> : null}
      {newerLine(data)}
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
        {rows.length ? dated(files.todo) : null}
        {rows.length === 0 ? missing(WORDS.noReport) : (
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
      <PdfPart {...shown} onFile={onFile} />
      <SitePart {...shown} pictures={pictures} onFile={onFile} />
    </section>
  );
}

/** one signed link per picture as it first shows, and a file linked on the press */
function useResultFiles(ids: string, link: (documentId: string) => Promise<string>) {
  const [pictures, setPictures] = useState<Record<string, string>>({}), [note, setNote] = useState<string | null>(null);
  const linkRef = useRef(link);
  linkRef.current = link;
  useEffect(() => { void loadPictures(ids ? ids.split(' ') : [], id => linkRef.current(id), (id, url) => setPictures(p => ({ ...p, [id]: url }))); }, [ids]);
  const onFile = (id: string) => {
    setNote(null);
    linkRef.current(id).then(url => window.open(url, '_blank', 'noopener'), () => setNote(WORDS.noLink));
  };
  return { pictures, note, onFile };
}
const pictureIds = (data: RunData) => siteOf(data.held ?? data.docs ?? []).pictures.map(p => p.id);

export function RunResults({ data, link }: { data: RunData; link: (documentId: string) => Promise<string> }) {
  const files = useResultFiles(pictureIds(data).join(' '), link);
  return <ResultsView data={data} {...files} />;
}

/** The top of the client page: the PDF, the site and who the business is, from the same results as the run screen, and the way to the whole run. */
export function ClientResults({ ws, data, link }: { ws: string; data: RunData; link: (documentId: string) => Promise<string> }) {
  const { pictures, note, onFile } = useResultFiles(pictureIds(data).slice(0, 1).join(' '), link);
  if (!data.run) return null;
  const shown = shownOf(data, data.run), who = whoLine(shown.docs);
  return (
    <section className={css.client} aria-label={WORDS.results} data-results="">
      {note ? <p role="alert" data-plan="DP-1.7-30">{note}</p> : null}
      {newerLine(data)}
      <PdfPart {...shown} onFile={onFile} />
      <SitePart {...shown} pictures={pictures} onFile={onFile} first />
      <div className={css.part} data-part="who">
        <h2 data-plan="DP-1.7-30">{WORDS.who}</h2>
        {who ? <p data-plan="DP-1.7-30">{who}</p> : missing(partStatus(STEPS.who, shown.run, shown.steps))}
      </div>
      <p><Link to="/staff/run/$ws" params={{ ws }} className={css.open} data-run-link="" data-plan="DP-1.7-30">{WORDS.whole}</Link></p>
    </section>
  );
}
