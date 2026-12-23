// The rail of the client page (STAFF-SCREENS-BOARD-LAYOUT): the order and the words of one client's entry. Pure: no React, no router.
// DP-1.7-24 in docs/blueprint/16-DESIGN-PARTS.md carries every word below.
// AUDIT-7AM: an entry is the name alone. The score and "first thing missing" of a client are read off its tiles, which the page holds for the open client only;
// the database's own score disagrees with them, so no number stands here. The order is by name.
import { t } from '../../plan';

export interface RailRow { id: string; name: string }
export interface RailEntry { id: string; name: string; to: '/staff/client/$ws'; params: { ws: string } }

export const RAIL_WORDS = {
  heading: t('DP-1.7-24', 'Clients'),
  pick: t('DP-1.7-24', 'Choose a client'),
};

/** A new array, by name */
export function railOrder<T extends RailRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function railEntry(r: RailRow): RailEntry {
  return { id: r.id, name: r.name, to: '/staff/client/$ws', params: { ws: r.id } };
}
