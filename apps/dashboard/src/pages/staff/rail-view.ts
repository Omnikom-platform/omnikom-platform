// The rail of the client page (STAFF-SCREENS-BOARD-LAYOUT): the order and the words of one client's entry. Pure: no React, no router.
// The order is the railOf rule of board-app.mjs: a client with a score first, lowest score first, then by name; a client with no score last, by name.
// DP-1.7-24 in docs/blueprint/16-DESIGN-PARTS.md carries every word below.
import { t } from '../../plan';
import { breakWords } from './client-page-view';

export interface RailRow { id: string; name: string; pct: number | null; first_break: string | null }
export interface RailEntry { id: string; name: string; score: string; detail: string | null; to: '/staff/client/$ws'; params: { ws: string } }

export const RAIL_WORDS = {
  heading: t('DP-1.7-24', 'Clients'),
  noScore: t('DP-1.7-24', 'No score yet'),
  noBreak: t('DP-1.7-24', 'No break'),
  firstBreak: t('DP-1.7-24', 'First thing missing'),
  pick: t('DP-1.7-24', 'Choose a client'),
};

const byName = (a: RailRow, b: RailRow): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** A new array: scored clients lowest first, then the clients with no score; ties by name. A score of 0 is a score. */
export function railOrder<T extends RailRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.pct === null && b.pct === null) return byName(a, b);
    if (a.pct === null) return 1;
    if (b.pct === null) return -1;
    return a.pct - b.pct || byName(a, b);
  });
}

export function railEntry(r: RailRow): RailEntry {
  const scored = r.pct !== null;
  return {
    id: r.id,
    name: r.name,
    score: scored ? `${r.pct}%` : RAIL_WORDS.noScore,
    detail: scored ? (r.first_break ? `${RAIL_WORDS.firstBreak}: ${breakWords(r.first_break)}` : RAIL_WORDS.noBreak) : null,
    to: '/staff/client/$ws',
    params: { ws: r.id },
  };
}
