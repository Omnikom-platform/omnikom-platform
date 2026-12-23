import { describe, expect, it } from 'vitest';
import * as real from './rail-view';

// STAFF-SCREENS-BOARD-LAYOUT, hand-over A: the rail of the client page. Invented sample, nothing is a real client.
// The contract for the code (hand-over B): rail-view.ts exports
//   railOrder(rows)  a new array, never the input; rows are { id, name, pct: number | null, first_break: string | null } (the board row after the score join)
//   railEntry(row)   { id, name, score: string, detail: string | null, to: '/staff/client/$ws', params: { ws: id } }
// The order is the railOf rule of board-app.mjs: a client with a score first, lowest pct first, then by name; a client with no score last, by name.
type Row = { id: string; name: string; pct: number | null; first_break: string | null };
const row = (id: string, name: string, pct: number | null, first_break: string | null = null): Row => ({ id, name, pct, first_break });

const board: Row[] = [
  row('c4', 'Delta Test', null),
  row('c2', 'Bravo Test', 62, null),
  row('c1', 'Alpha Test', 1, 'demand'),
  row('c5', 'Echo Test', null),
  row('c3', 'Charlie Test', 38, 'trends'),
];

describe('railOrder', () => {
  it('puts the lowest score first and the clients with no score last', () => {
    expect(real.railOrder(board).map(r => r.id)).toEqual(['c1', 'c3', 'c2', 'c4', 'c5']);
  });
  it('a score of 0 is a score: it comes first, it is not "no data"', () => {
    const o = real.railOrder([row('n', 'No Score Test', null), row('z', 'Zero Test', 0, 'demand'), row('h', 'High Test', 90)]);
    expect(o.map(r => r.id)).toEqual(['z', 'h', 'n']);
  });
  it('the same score is ordered by name, the same for no score', () => {
    const o = real.railOrder([row('b', 'Bravo Test', 40), row('a', 'Alpha Test', 40), row('y', 'Yankee Test', null), row('x', 'Xray Test', null)]);
    expect(o.map(r => r.id)).toEqual(['a', 'b', 'x', 'y']);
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
  it('a scored client shows its score and its first break', () => {
    const e = real.railEntry(row('c1', 'Alpha Test', 1, 'demand'));
    expect(e.name).toBe('Alpha Test');
    expect(e.score).toBe('1%');
    expect(e.detail).toBe('First thing missing: what people search');
  });
  it('a scored client with no break says so in words', () => {
    const e = real.railEntry(row('c2', 'Bravo Test', 62, null));
    expect(e.score).toBe('62%');
    expect(e.detail).toBe('No break');
  });
  it('a client with no score shows plain words, never 0%', () => {
    const e = real.railEntry(row('c4', 'Delta Test', null));
    expect(e.score).toBe('No score yet');
    expect(e.score).not.toMatch(/%/);
    expect(e.detail).toBeNull();
  });
  it('a score of 0 shows 0%', () => { expect(real.railEntry(row('z', 'Zero Test', 0, 'demand')).score).toBe('0%'); });
  it('the entry opens the client page of that client', () => {
    const e = real.railEntry(row('c1', 'Alpha Test', 1, 'demand'));
    expect(e.to).toBe('/staff/client/$ws');
    expect(e.params).toEqual({ ws: 'c1' });
  });
});
