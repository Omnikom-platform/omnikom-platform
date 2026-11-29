// Leads beside search (VE-P4, book row B24): the money+city searches per week from the stored Search Console rows, beside the leads per week.
import { describe, expect, it } from 'vitest';
import { isMoneyCity, leadSearchTable, searchTerms, searchWeeks, TRAP_COUNT_FROM } from './lead-search';
import { leadWeeks } from './search-health';
import type { MetricRow } from './overview';

const terms = { money: ['homes for sale', 'realtor', 'home worth'], cities: ['Tracy', 'San Jose'] };
const now = new Date('2026-11-26T10:00:00Z');   // a Thursday: its week starts Monday 23 Nov
const sc = (end: string, queries: { key: string; clicks: number; impressions: number }[] | null): MetricRow =>
  ({ source: 'search-console', day: end, data: queries ? { window: { start: end, end }, totals: { clicks: 0, impressions: 0 }, queries } : { blocked: { reason: 'r', unblock: 'u' } } });

describe('leads beside search (VE-P4)', () => {
  it('L1: the words come from the contract; a missing or broken search block is null', () => {
    expect(searchTerms({ search: terms })).toEqual(terms);
    expect(searchTerms({})).toBeNull();
    expect(searchTerms(null)).toBeNull();
    expect(searchTerms({ search: { money: ['homes for sale'], cities: 'Tracy' } })).toBeNull();
    expect(searchTerms({ search: { money: [], cities: ['Tracy'] } })).toBeNull();
  });
  it('L2: a query counts when it holds one money phrase and one city as whole words, case aside; a plural of a phrase counts', () => {
    expect(isMoneyCity('homes for sale tracy ca', terms)).toBe(true);
    expect(isMoneyCity('Realtors in Tracy', terms)).toBe(true);
    expect(isMoneyCity('what is my home worth san jose', terms)).toBe(true);
    expect(isMoneyCity('homes for sale', terms)).toBe(false);
    expect(isMoneyCity('tracy weather', terms)).toBe(false);
    expect(isMoneyCity('townhomes for sale tracy', terms)).toBe(false);
    expect(isMoneyCity('homes for sale tracyton', terms)).toBe(false);
    // review VE-P4 B: a phrase is a whole word or its plural, never the start of a longer word
    const sell = { money: ['sell house', 'home worth'], cities: ['Tracy'] };
    expect(isMoneyCity('sell houses tracy', sell)).toBe(true);
    expect(isMoneyCity('sell household items tracy', sell)).toBe(false);
    expect(isMoneyCity('home worthington tracy', sell)).toBe(false);
  });
  it('L3: a week sums the matching queries of the rows whose numbers are for a day in it; a week with no row that has queries is no reading; other sources are left out', () => {
    const rows = [
      sc('2026-11-24', [{ key: 'homes for sale tracy', clicks: 1, impressions: 5 }, { key: 'tracy weather', clicks: 9, impressions: 90 }]),
      sc('2026-11-23', [{ key: 'realtor san jose', clicks: 0, impressions: 2 }]),
      sc('2026-11-22', [{ key: 'homes for sale tracy', clicks: 0, impressions: 4 }]),
      sc('2026-11-15', null),
      { source: 'bing', day: '2026-11-24', data: { window: { start: '2026-11-24', end: '2026-11-24' }, queries: [{ key: 'homes for sale tracy', clicks: 5, impressions: 50 }] } },
    ];
    expect(searchWeeks(rows, terms, now, 3)).toEqual([
      { start: '2026-11-23', impressions: 7, clicks: 1 },
      { start: '2026-11-16', impressions: 4, clicks: 0 },
      null,
    ]);
  });
  it('L4: a table, one row per week: plain numbers, a dash for what is not counted (never 0), and one note that says what the dash means', () => {
    const s = searchWeeks([sc('2026-11-24', [{ key: 'homes for sale tracy', clicks: 0, impressions: 17 }])], terms, now, 2);
    const l = leadWeeks([{ created_at: '2026-11-24T09:00:00Z' }], null, now, 2, null);
    const tb = leadSearchTable(s, l, true, now);
    expect(tb.rows).toEqual([
      { week: '23 Nov', seen: '17', clicks: '0', leads: '1', robots: '–', failed: '–' },
      { week: '16 Nov', seen: '–', clicks: '–', leads: '0', robots: '–', failed: '–' },
    ]);
    expect(tb.note).toBe('A dash means not counted. Seen and clicks: Google gave no numbers for that week. Robots refused: not counted yet. Failed: not counted (see logs).');
    expect(tb.note.split('not counted (see logs)').length - 1).toBe(1);
    expect(JSON.stringify(tb)).not.toMatch(/no reading|at least/);
  });
  it('L6: two readers: staff see robots refused counted (or not counted yet); an owner, who cannot read the counts, sees not shown here', () => {
    const counted = leadWeeks([], [{ minute: '2026-11-24T10:00:00Z', n: 3 }], now, 1, '2026-11-01');
    const s = searchWeeks([sc('2026-11-24', [])], terms, now, 1);
    const staff = leadSearchTable(s, counted, true, now);
    expect(staff.rows[0]!.robots).toBe('3');
    expect(staff.note).toBe('A dash means not counted. Failed: not counted (see logs).');
    const owner = leadSearchTable(s, leadWeeks([], null, now, 1, '2026-11-01'), false, now);
    expect(owner.rows[0]!.robots).toBe('–');
    expect(owner.note).toContain('Robots refused: not shown here.');
    expect(owner.note).not.toContain('not counted yet');
  });
  it('L5: robots are counted from the day capture-lead began recording trap-field refusals (deployed 2026-11-29)', () => {
    expect(TRAP_COUNT_FROM).toBe('2026-11-29');
  });
});
