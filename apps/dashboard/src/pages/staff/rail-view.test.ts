import { describe, expect, it } from 'vitest';
import * as real from './rail-view';

// STAFF-SCREENS-BOARD-LAYOUT: the rail of the client page. Invented sample, nothing is a real client.
// The contract: rail-view.ts exports
//   railOrder(rows)  a new array, never the input; rows are { id, name }
//   railEntry(row)   { id, name, to: '/staff/client/$ws', params: { ws: id } }
// AUDIT-7AM: the rail holds no score and no "first thing missing". The page knows the tile states of the open client only, and a number that disagrees
// with the tiles is worse than none; the order is by name.
type Row = { id: string; name: string };
const row = (id: string, name: string): Row => ({ id, name });
const board: Row[] = [row('c4', 'Delta Test'), row('c2', 'Bravo Test'), row('c1', 'Alpha Test'), row('c3', 'Charlie Test')];

describe('railOrder', () => {
  it('orders by name, the same name by id', () => {
    expect(real.railOrder(board).map(r => r.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(real.railOrder([row('b', 'Same Test'), row('a', 'Same Test')]).map(r => r.id)).toEqual(['a', 'b']);
  });
  it('does not change the rows it is given', () => {
    const copy = JSON.stringify(board);
    const out = real.railOrder(board);
    expect(JSON.stringify(board)).toBe(copy);
    expect(out).not.toBe(board);
  });
  it('an empty board is an empty rail', () => { expect(real.railOrder([])).toEqual([]); });
});

describe('railEntry', () => {
  it('an entry is the name and the way to the client page, with no score and no sentence', () => {
    const e = real.railEntry({ ...row('c1', 'Alpha Test'), pct: 0, first_break: 'demand' } as Row);
    expect(e).toEqual({ id: 'c1', name: 'Alpha Test', to: '/staff/client/$ws', params: { ws: 'c1' } });
  });
});
