// Leads beside search (VE-P4, book row B24, DP-1.10-08): per week, the searches that hold one money phrase and one city word of the site's
// contract (its `search` block), from the stored Search Console rows, beside the leads of that week (leadWeeks). Only the top 25 queries a
// day are stored (tools/audit/metrics/shapes.mjs TOP_CAP), so every sum is "at least". No browser, no network.
import type { MetricRow } from './overview';
import type { LeadWeek } from './search-health';
import { dayWords } from './leads';
import { t } from '../plan';

/** The day the trap-field count went live (capture-lead records kind 'refused', code 'TRAP-FIELD'); null until that code is deployed, so
 *  every week's robots read "not counted yet". */
export const TRAP_COUNT_FROM: string | null = '2026-11-29';

export type SearchTerms = { money: string[]; cities: string[] };
const words = (v: unknown): string[] | null => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && x.trim()) ? v as string[] : null;

/** The money phrases and city words of the active contract; null when it has none (or a broken block). */
export function searchTerms(contract: unknown): SearchTerms | null {
  const s = contract !== null && typeof contract === 'object' ? (contract as { search?: unknown }).search : undefined;
  if (s === null || typeof s !== 'object') return null;
  const money = words((s as Record<string, unknown>).money), cities = words((s as Record<string, unknown>).cities);
  return money && cities ? { money, cities } : null;
}

const esc = (s: string) => s.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** One money phrase (a whole word, or its plural) and one city word (a whole word), case aside. */
export function isMoneyCity(query: string, terms: SearchTerms): boolean {
  const q = query.toLowerCase();
  return terms.money.some(m => new RegExp(`(^|[^a-z0-9])${esc(m)}(e?s)?([^a-z0-9]|$)`).test(q)) && terms.cities.some(c => new RegExp(`(^|[^a-z0-9])${esc(c)}([^a-z0-9]|$)`).test(q));
}

export type SearchWeek = { start: string; impressions: number; clicks: number } | null;
const DAY = 86_400_000;
const mondayOf = (ms: number): number => { const d = Math.floor(ms / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; };
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The last `weeks` weeks, newest first: the matching queries summed over the Search Console rows whose numbers are for a day of that week
 *  (data.window.end); null (no reading) when no row of the week has queries. */
export function searchWeeks(rows: readonly MetricRow[], terms: SearchTerms, now: Date, weeks: number): SearchWeek[] {
  const first = mondayOf(now.getTime());
  const read = rows.flatMap(r => {
    const d = r.data as { window?: { end?: unknown }; queries?: unknown } | null;
    const end = typeof d?.window?.end === 'string' ? Date.parse(`${d.window.end}T00:00:00Z`) : NaN;
    return r.source === 'search-console' && Array.isArray(d?.queries) && !Number.isNaN(end) ? [{ end, queries: d.queries as { key?: unknown; clicks?: unknown; impressions?: unknown }[] }] : [];
  });
  return Array.from({ length: weeks }, (_, i): SearchWeek => {
    const start = first - i * 7 * DAY, mine = read.filter(r => r.end >= start && r.end < start + 7 * DAY);
    if (mine.length === 0) return null;
    const hits = mine.flatMap(r => r.queries.filter(q => typeof q.key === 'string' && isMoneyCity(q.key, terms)));
    return { start: new Date(start).toISOString().slice(0, 10), impressions: hits.reduce((a, q) => a + num(q.impressions), 0), clicks: hits.reduce((a, q) => a + num(q.clicks), 0) };
  });
}

/** What a cell shows for a number that is not counted (never 0). */
export const DASH = '–';
export type WeekRow = { week: string; seen: string; clicks: string; leads: string; robots: string; failed: string };
/** DP-1.10-08: one table row per week of leadWeeks, its search week beside it (same order, newest first), and the one note under the
 *  table that says what each dash means. `robotsShown`: this reader can read the trap-field counts (staff; RLS shows owners none), so a
 *  dash there means "not counted yet"; for anyone else it means "not shown here". */
export function leadSearchTable(search: readonly SearchWeek[], leads: readonly LeadWeek[], robotsShown: boolean, now: Date = new Date()): { rows: WeekRow[]; note: string } {
  const rows = leads.map((l, i): WeekRow => {
    const s = search[i] ?? null;
    return { week: dayWords(l.start, now), seen: s ? String(s.impressions) : DASH, clicks: s ? String(s.clicks) : DASH, leads: String(l.answered), robots: l.robots ? String(l.robots.atLeast) : DASH, failed: DASH };
  });
  const note = [t('DP-1.10-08', 'A dash means not counted.')];
  if (rows.some(r => r.seen === DASH)) note.push(t('DP-1.10-08', 'Seen and clicks: Google gave no numbers for that week.'));
  if (rows.some(r => r.robots === DASH)) note.push(robotsShown ? t('DP-1.10-08', 'Robots refused: not counted yet.') : t('DP-1.10-08', 'Robots refused: not shown here.'));
  note.push(t('DP-1.10-08', 'Failed: not counted (see logs).'));
  return { rows, note: note.join(' ') };
}
