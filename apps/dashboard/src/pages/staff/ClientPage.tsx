import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../plan';
import { staffBeta } from '../../api';
import { useClientBoard, useClientData, type ClientBoardRow } from '../../data';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { EntriesSection } from './PartsBoard';
import { CompetitorsEditor } from './competitors-edit';
import { approvedRivals, WORDS as RESULT_WORDS } from './run-results';
import { ClientResults } from './RunResults';
import { runCalls } from './run-calls';
import { partsCalls } from './parts-calls';
import { canGather, WORDS } from './parts-view';
import { readRun, readSignalDocs, readStepFacts } from './run-data';
import { clientTabs } from './client-tabs';
import { gatherAllView, heroView, pressGatherAll, pressGatherTile, signalsView, toggleTile, TILE_WORDS, HERO_WORDS, SIGNAL_LINES, stepCounts } from './client-page-view';
import { cutPaths, PLAIN } from './run-view';
import { RAIL_WORDS, railEntry, railOrder, type RailRow } from './rail-view';
import css from './ClientPage.module.css';

const railRows = (rows: ClientBoardRow[]): RailRow[] => rows.map(r => ({ id: r.id, name: r.name }));

/** The rail: every client by name (DP-1.7-24). At 390 it is a select. */
export function ClientRail({ rows, current }: { rows: RailRow[]; current: string }) {
  const navigate = useNavigate();
  const entries = railOrder(rows).map(railEntry);
  return (
    <>
      <nav className={css.rail} aria-label={RAIL_WORDS.heading}>
        <h2 data-plan="DP-1.7-24">{RAIL_WORDS.heading}</h2>
        <ul className={css.railList}>
          {entries.map(e => (
            <li key={e.id}>
              <Link to={e.to} params={e.params} className={css.railLink} data-plan="DP-1.7-24" aria-current={e.id === current ? 'page' : undefined}>
                <span className={css.railTop}><span className={css.railName}>{e.name}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className={css.picker}>
        <label htmlFor="client-pick" className={css.muted} data-plan="DP-1.7-24">{RAIL_WORDS.pick}</label>
        <select id="client-pick" data-plan="DP-1.7-24" value={current} onChange={ev => { void navigate({ to: '/staff/client/$ws', params: { ws: ev.target.value } }); }}>
          {entries.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>
    </>
  );
}

export function ClientTabsBar({ ws, active }: { ws: string; active: string }) {
  return (
    <nav className={css.tabs} aria-label={t('DP-1.7-27', 'Client pages')}>
      {clientTabs(ws).map(x => <Link key={x.id} to={x.to} params={x.params} className={css.tab} data-plan="DP-1.7-27" aria-current={x.id === active ? 'page' : undefined}>{x.label}</Link>)}
    </nav>
  );
}

/** The client page (/staff/client/$ws, DP-1.7-25 to DP-1.7-28): the rail, the hero, the one gather button and the 14 tiles; the old client record sits under the tiles. */
export function ClientPage() {
  const { ws } = useParams({ strict: false }) as { ws: string };
  const qc = useQueryClient();
  const all = useClientBoard();
  const one = useClientBoard(ws);
  const data = useClientData(ws);
  // hero "steps run": the steps of the client's newest run, the same read the Run tab draws (run-data.ts readRun); the board's last_run carries no counts
  const run = useQuery({ queryKey: ['client-run', ws], retry: false, queryFn: () => readRun(ws) });
  // the signals: what each step last met, over every run of the client (a later empty run hides nothing)
  const facts = useQuery({ queryKey: ['client-signals', ws], retry: false, queryFn: () => readStepFacts(ws) });
  // and the runner's signals documents: state, count, date and reason of every axis
  const signals = useQuery({ queryKey: ['client-signal-docs', ws], retry: false, queryFn: () => readSignalDocs(ws) });
  const [open, setOpen] = useState<string[]>([]);
  const [queued, setQueued] = useState<{ family: string; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const flight = useRef(false);
  const row = one.data?.[0];
  useEffect(() => { document.title = row ? `${row.name}: ${t('DP-1.7-25', 'data')}` : t('DP-1.7-25', 'Data'); }, [row]);
  if (one.error || all.error) return <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p>;
  if (one.isLoading || all.isLoading) return <Skeleton />;
  if (!row) return <section className={css.layout}><p data-plan="DP-1.7-25">{t('DP-1.7-25', 'This client was not found.')}</p></section>;
  const steps = run.data && run.data.run ? stepCounts(run.data.steps) : null;
  const gatherRead = data.isError || run.isError ? 'error' : data.isLoading || run.isLoading ? 'loading' : 'ok';
  const g = gatherAllView(row.parts, row.last_run, gatherRead);
  const calls = partsCalls(ws, staffBeta);
  const press = () => { if (g.disabled) return; void pressGatherAll(k => calls.queueRun(k).then(r => { void qc.invalidateQueries({ queryKey: ['client-board'] }); return r; }), row.parts, row.last_run, flight).then(r => setNote(r.notice)); };
  const pressTile = (family: string) => { void pressGatherTile(k => calls.queueRun(k, family).then(r => { void qc.invalidateQueries({ queryKey: ['client-board'] }); return r; }), family, row.parts, row.last_run, flight).then(r => setQueued({ family, text: r.notice })); };
  const running = !canGather(row.parts, row.last_run).ok && canGather(row.parts, row.last_run).reason === WORDS.gatherActive;
  // the places the business named (read with the run); with none read yet nothing is claimed
  const noTown = run.data?.answers ? !run.data.answers.some(a => a.question === 'position.place') : false;
  const tiles = signalsView(data.data?.rows ?? [], Array.isArray(facts.data) ? facts.data : [], open, Array.isArray(signals.data) ? signals.data : [], noTown);
  const readFailed = data.isError || facts.isError || signals.isError;
  // the hero is read off the tiles, so it is drawn only when every read behind them finished: while one loads or after one failed, a number or "No score yet" would be untrue
  const heroRead = readFailed || run.isError ? 'error' : data.isLoading || facts.isLoading || signals.isLoading || run.isLoading ? 'loading' : 'ok';
  const hero = heroView(tiles, steps);
  return (
    <div className={css.layout}>
      <ClientRail rows={railRows(all.data ?? [])} current={ws} />
      <div className={css.main}>
        <header className={css.head}>
          <h1 data-plan="DP-1.7-25">{row.name}</h1>
          <ClientTabsBar ws={ws} active="data" />
        </header>
        {heroRead === 'error' ? <p role="alert" data-plan="DP-1.7-25">{t('DP-1.7-25', 'The score could not be read.')}</p> : heroRead === 'loading' ? <Skeleton /> : (
        <section className={css.hero} aria-label={HERO_WORDS.score}>
          <div className={css.score}>
            <span className={css.muted} data-plan="DP-1.7-25">{HERO_WORDS.score}</span>
            <p className={css.counts}><span className={css.big} data-plan="DP-1.7-25">{hero.pct ?? HERO_WORDS.noScore}</span>{hero.of ? <span data-plan="DP-1.7-25"> {hero.of}</span> : null}</p>
            {hero.notRead ? <span data-plan="DP-1.7-25">{hero.notRead}</span> : null}
            {hero.firstBreak ? <span className={css.muted} data-plan="DP-1.7-25">{hero.firstBreak}</span> : null}
            {hero.held ? <span className={css.muted} data-plan="DP-1.7-25">{hero.held}</span> : null}
            {hero.why ? <span className={css.muted} data-plan="DP-1.7-25">{hero.why}</span> : null}
          </div>
          <div className={css.heroBar}>
            {hero.bar !== null ? <div className={css.bar}><span className={css.fill} style={{ width: `${hero.bar}%` }} /></div> : null}
            <p className={css.muted} data-plan="DP-1.7-25">{hero.steps}</p>
          </div>
        </section>
        )}
        {run.isError ? <p role="alert" data-plan="DP-1.7-30">{RESULT_WORDS.unread}</p> : run.data ? <ClientResults ws={ws} data={run.data} link={runCalls(ws, staffBeta).fileLink} /> : null}
        <div className={css.gatherRow}>
          <button type="button" id={g.id} className={css.gatherButton} disabled={g.disabled} data-plan="DP-1.7-28" onClick={press}>{g.label}</button>
          {g.disabled && g.reason ? <p className={css.muted} data-plan="DP-1.7-28">{g.reason}</p> : null}
          {note ? <p role="status" data-plan="DP-1.7-28">{note}</p> : null}
        </div>
        <section className={css.group}>
          <h2 data-plan="DP-1.7-26">{TILE_WORDS.heading}</h2>
          {!readFailed && running ? <p className={css.muted} data-plan="DP-1.7-29">{SIGNAL_LINES.runActive}</p> : null}
          {readFailed ? <p role="alert" data-plan="DP-1.7-26">{t('DP-1.7-26', 'The data families could not be read.')}</p> : data.isLoading || facts.isLoading || signals.isLoading ? <Skeleton /> : (
            <ul className={css.tiles}>
              {tiles.map(x => (
                <li key={x.family} className={x.spanRow ? `${css.tile} ${css.span}` : css.tile} data-family={x.family}>
                  <button type="button" className={css.tileHead} data-plan="DP-1.7-26" aria-expanded={x.open} onClick={() => setOpen(o => toggleTile(o, x.family))}>
                    <span className={css.state} data-signal={x.signal} data-plan="DP-1.7-26">{x.word}</span>
                    <span className={css.family} data-plan="DP-1.7-26">{x.words}</span>
                  </button>
                  {x.signal === 'gathered' && x.bar.of ? <div className={css.bar}><span className={css.fill} style={{ width: `${x.bar.pct}%` }} /></div> : null}
                  <p className={css.line} data-plan="DP-1.7-26">{x.line}</p>
                  {x.more ? <p className={css.more} data-plan="DP-1.7-26">{x.more}</p> : null}
                  {x.lacks && x.short ? <a className={css.shortLink} href={x.short.href} data-plan="DP-1.7-26">{x.lacks}</a> : null}
                  {x.button ? <button type="button" className={css.tileGather} disabled={running} aria-label={x.button.name} data-plan="DP-1.7-29" onClick={() => pressTile(x.button!.family)}>{x.button.label}</button> : null}
                  {x.noButton ? <p className={css.more} data-plan="DP-1.7-29">{x.noButton}</p> : null}
                  {queued?.family === x.family ? <p role="status" className={css.line} data-plan="DP-1.7-29">{queued.text}</p> : null}
                  {x.open ? (
                    <details className={css.detail} data-plan="DP-1.7-26">
                      <summary data-plan="DP-1.7-26">{PLAIN.details}</summary>
                      {[x.raw, x.short ? cutPaths(x.short.text) : null, ...x.lines.map(cutPaths), x.fixedBy.text].filter(Boolean).map((l, i) => <p key={i} data-plan="DP-1.7-26">{l}</p>)}
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
        {run.isLoading ? <Skeleton rows={1} /> : <CompetitorsEditor ws={ws} approved={approvedRivals(run.data?.held ?? run.data?.docs ?? [])} />}
        {EntriesSection({ state: { data: data.data, error: data.isError, loading: data.isLoading } })}
      </div>
    </div>
  );
}
