import { useEffect } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { t } from '../../plan';
import { staffBeta } from '../../api';
import { useClientBoard, useClientData } from '../../data';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { RunLink } from './RunLink';
import { PartsBoard } from './PartsBoard';
import { partsCalls } from './parts-calls';
import css from './Staff.module.css';

/** The head of the parts screen: the client's name, the way back, and the way to the run of that client. */
export function PartsHead({ ws, name }: { ws: string; name: string }) {
  return (
    <header className={css.head}>
      <h1 data-plan="DP-1.7-15">{name}</h1>
      <Link to="/staff" className={css.link} data-plan="DP-1.7-15">Back to the clients</Link>
      <RunLink ws={ws} className={css.link} />
    </header>
  );
}

/** The parts of one client (/staff/parts/$ws): the board answer for that client, with the switch and apply calls aimed at it (DP-1.7-15). */
export function Parts() {
  const { ws } = useParams({ strict: false }) as { ws: string };
  const qc = useQueryClient();
  const board = useClientBoard(ws);
  const entries = useClientData(ws);
  const name = board.data?.[0]?.name;
  useEffect(() => { document.title = name ? `${name}: ${t('DP-1.7-15', 'parts')}` : t('DP-1.7-15', 'Parts'); }, [name]);
  if (board.error) return <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p>;
  if (board.isLoading) return <Skeleton />;
  const calls = partsCalls(ws, staffBeta);
  const after = <T,>(p: Promise<T>) => p.then(r => { void qc.invalidateQueries({ queryKey: ['client-board'] }); return r; });
  const row = board.data?.[0];
  return (
    <section className={css.page}>
      <PartsHead ws={ws} name={row?.name ?? 'Parts'} />
      {row ? <PartsBoard board={{ clients: [row] }} setPart={(p, m, r) => after(calls.setPart(p, m, r))} applyPlan={l => after(calls.applyPlan(l))} queueRun={k => after(calls.queueRun(k))} activeRun={row.last_run} entries={{ data: entries.data, error: entries.isError, loading: entries.isLoading }} /> : <p data-plan="DP-1.7-15">This client was not found.</p>}
    </section>
  );
}
