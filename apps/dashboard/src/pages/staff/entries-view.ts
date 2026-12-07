// The client record of the staff client page (ONE-HOME-SCREENS): what service.client_data's go-live day, deploys, requests and measure reads draw as.
// Pure: no React, and the data types are imported as types only. DP-1.7-19 to DP-1.7-23 in docs/blueprint/16-DESIGN-PARTS.md carry every word below.
import { t } from '../../plan';
import type { ClientEntries, EntryNumbers } from '../../data';

export const WORDS = {
  heading: t('DP-1.7-19', 'Client record'),
  unreadable: t('DP-1.7-19', 'The client record could not be read.'),
  goLive: t('DP-1.7-20', 'Go-live day'),
  from: t('DP-1.7-20', 'from'),
  recordedBy: t('DP-1.7-20', 'recorded by'),
  staff: t('DP-1.7-20', 'staff'),
  step: t('DP-1.7-20', 'a step'),
  noGolive: t('DP-1.7-20', 'No go-live day is recorded.'),
  deploys: t('DP-1.7-21', 'Deploys'),
  noDeploys: t('DP-1.7-21', 'No deploys are recorded.'),
  requests: t('DP-1.7-22', 'Requests'),
  open: t('DP-1.7-22', 'Open'),
  answered: t('DP-1.7-22', 'Answered'),
  noRequests: t('DP-1.7-22', 'No requests are recorded.'),
  measures: t('DP-1.7-23', 'Reads'),
  method: t('DP-1.7-23', 'method'),
  start: t('DP-1.7-23', 'Start'),
  newest: t('DP-1.7-23', 'Newest'),
  noStart: t('DP-1.7-23', 'no start read'),
  noRead: t('DP-1.7-23', 'no read'),
  noMeasures: t('DP-1.7-23', 'No reads are recorded.'),
  of: t('DP-1.7-21', 'of'),
};

export interface EntriesModel {
  none: boolean;
  golive: { text: string };
  deploys: { rows: string[]; note: string | null; empty: string | null };
  requests: { rows: { text: string; open: boolean }[]; note: string | null; empty: string | null };
  measures: { rows: string[]; empty: string | null };
}

const newestFirst = (a: { on: string; at?: string | null }, b: { on: string; at?: string | null }) =>
  b.on.localeCompare(a.on) || (b.at ?? '').localeCompare(a.at ?? '');

/** The rows of one kind and the sentence for none: an empty kind is one plain sentence, never an empty box. */
function list<T>(rows: T[], empty: string): { rows: T[]; empty: string | null } {
  return { rows, empty: rows.length ? null : empty };
}
/** "3 of 40" when the list is cut, else nothing. */
const cut = (shown: number, total: number, label: string) => (total > shown ? `${shown} ${WORDS.of} ${total} ${label}` : null);

/** A read's numbers as "name value" pairs; no numbers is "no read", never a 0. */
function reading(on: string, n: EntryNumbers | null): string {
  const pairs = Object.keys(n ?? {}).sort().filter(k => n![k] !== null && n![k] !== undefined).map(k => `${k} ${n![k]}`);
  return `${on} ${pairs.length ? pairs.join(', ') : WORDS.noRead}`;
}

export function entriesView(d: ClientEntries): EntriesModel {
  const g = d.golive;
  const golive = { text: g ? `${WORDS.goLive} ${g.day}, ${WORDS.from} ${g.source}, ${WORDS.recordedBy} ${g.by === 'step' ? WORDS.step : WORDS.staff}` : WORDS.noGolive };
  const deploys = list(d.deploys.slice().sort(newestFirst).map(x => [x.on, x.stage, x.project].filter(Boolean).join(' ')), WORDS.noDeploys);
  const reqs = d.requests.map(r => ({ r, open: r.state === 'open' }));
  const ordered = reqs.slice().sort((a, b) => Number(!a.open) - Number(!b.open) || newestFirst(a.r, b.r));
  const requests = list(ordered.map(({ r, open }) => ({ open, text: open ? `${WORDS.open} ${r.on} ${r.ask}` : `${WORDS.answered} ${r.answered_on ?? r.on} ${r.ask}` })), WORDS.noRequests);
  const measures = list(d.measures.map(m => [
    `${m.source} (${WORDS.method} ${m.method})`,
    `${WORDS.start} ${m.start ? reading(m.start.on, m.start.numbers) : WORDS.noStart}`,
    `${WORDS.newest} ${m.newest ? reading(m.newest.on, m.newest.numbers) : WORDS.noRead}`,
  ].join(', ')), WORDS.noMeasures);
  return {
    none: !g && !d.deploys.length && !d.requests.length && !d.measures.length,
    golive,
    deploys: { rows: deploys.rows, empty: deploys.empty, note: cut(d.deploys.length, d.deploys_total, WORDS.deploys.toLowerCase()) },
    requests: { rows: requests.rows, empty: requests.empty, note: cut(d.requests.length, d.requests_total, WORDS.requests.toLowerCase()) },
    measures: { rows: measures.rows, empty: measures.empty },
  };
}
