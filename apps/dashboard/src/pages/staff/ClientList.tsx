import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { t } from '../../plan';
import { useClientBoard } from '../../data';
import { UNREACHABLE } from '../../lib/problems';
import { Skeleton } from '../../Skeleton';
import { tradeWords } from './industries';
import css from './Staff.module.css';


export type ClientRow = { id: string; name: string; slug: string; industry: string; site: { domain: string | null; state: string } | null; answers?: { count: number }; next_question?: string | null };

/** The staff's first screen (DP-1.7-12): every client of the board, one row each, with the way to its parts and the way to add one. A plain function of its rows. */
export function ClientListView({ rows }: { rows: ClientRow[] }) {
  return (
    <section className={css.page}>
      <header className={css.head}>
        <h1 data-plan="DP-1.7-12">Clients</h1>
        <Link to="/staff/add" className={css.action} data-plan="DP-1.7-12">Add a client</Link>
      </header>
      <p className={css.count} data-plan="DP-1.7-12">{rows.length} {rows.length === 1 ? 'client' : 'clients'}</p>
      {rows.length === 0 ? <p data-plan="DP-1.7-12">No clients yet.</p> : (
        <ul className={css.list}>
          {rows.map(c => (
            <li key={c.id} className={css.row} data-client={c.id}>
              <Link to="/staff/client/$ws" params={{ ws: c.id }} className={css.name} data-plan="DP-1.7-12">{c.name}</Link>
              <span className={css.muted} data-plan="DP-1.7-12">{tradeWords(c.industry)}</span>
              <span className={css.muted} data-plan="DP-1.7-12">{c.site ? c.site.state : 'No site yet'}</span>
              <span className={css.links}>
                {c.next_question && <Link to="/staff/add/$ws" params={{ ws: c.id }} className={css.link} data-plan="DP-1.7-12" aria-label={`Finish adding ${c.name}`}>Finish adding</Link>}
                <Link to="/staff/parts/$ws" params={{ ws: c.id }} className={css.link} data-plan="DP-1.7-12" aria-label={`Parts of ${c.name}`}>Parts</Link>
                <Link to="/w/$ws/leads" params={{ ws: c.slug }} className={css.link} data-plan="DP-1.7-12" aria-label={`Open ${c.name}'s dashboard`}>Dashboard</Link>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ClientList() {
  const board = useClientBoard();
  useEffect(() => { document.title = t('DP-1.7-12', 'Clients'); }, []);
  if (board.error) return <p role="alert" data-plan="DP-1.2s-07">{UNREACHABLE}</p>;
  if (board.isLoading) return <Skeleton />;
  return <ClientListView rows={board.data ?? []} />;
}
