// The client page of the staff tool (STAFF-SCREENS-BOARD-LAYOUT): the hero and the 14 family tiles as plain functions of what service.client_data answers.
// Pure: no React, no router. The page has ONE gather button (job 9's makeGatherer, queue_run kind 'missing'); a short tile also carries its own Gather of one family (GATHER-PER-FAMILY), through the same makeGatherer.
// DP-1.7-25 (hero), DP-1.7-26 (tiles), DP-1.7-28 (the button), DP-1.7-29 (a tile's Gather) in docs/blueprint/16-DESIGN-PARTS.md carry every word below.
import { t } from '../../plan';
import { canGather, makeGatherer, type ActiveRun, type BoardPart, type QueueRun } from './parts-view';

export interface ClientScore { pct: number; firstBreak: string | null }
export interface FamilyRow { family: string; n: number; state: string; have: number | null; of: number | null; fixedBy: string[] | null; short: string | null; detail: string | null; note?: string | null; source?: string | null }
export interface Steps { done: number; skipped: number; of: number }

export const HERO_WORDS = {
  score: t('DP-1.7-25', 'Completion score'),
  noScore: t('DP-1.7-25', 'No score yet'),
  noBreak: t('DP-1.7-25', 'No break'),
  firstBreak: t('DP-1.7-25', 'First break'),
  noRun: t('DP-1.7-25', 'No audit run yet'),
  done: t('DP-1.7-25', 'done'),
  skipped: t('DP-1.7-25', 'skipped'),
};
export const TILE_WORDS = {
  heading: t('DP-1.7-26', 'Data families'),
  noCount: t('DP-1.7-26', 'No count'),
  of: t('DP-1.7-26', 'of'),
  fixedBy: t('DP-1.7-26', 'Fixed by'),
  none: t('DP-1.7-26', 'none'),
  source: t('DP-1.7-26', 'Source'),
  empty: t('DP-1.7-26', 'No data families are recorded for this client yet.'),
};
export const GATHER_ALL_LABEL = t('DP-1.7-28', 'Gather all missing data');
export const GATHER_WORDS = { loading: t('DP-1.7-28', 'The score is still loading.'), failed: t('DP-1.7-28', 'The score could not be read, so gathering is off.') };
/** the word a short tile's Gather button starts with (DP-1.7-29); the family's words follow */
export const GATHER_WORD = t('DP-1.7-29', 'Gather');
/** the id of the page button; a short tile's line links to it */
export const GATHER_ALL_ID = 'run-missing';

/** the steps of a run as the hero counts them: done and skipped apart, of every step; no step is no count */
export function stepCounts(steps: { state: string }[]): Steps | null {
  if (!steps.length) return null;
  return { done: steps.filter(s => s.state === 'done').length, skipped: steps.filter(s => s.state === 'skipped').length, of: steps.length };
}

export interface Hero { pct: string | null; bar: number | null; firstBreak: string | null; steps: string }
/** the hero: the score, its bar, the first break and the steps run. No score is no number, never 0%. */
export function heroView(client: ClientScore | null, steps: Steps | null): Hero {
  const stepsLine = steps ? `${steps.done} ${HERO_WORDS.done}, ${steps.skipped} ${HERO_WORDS.skipped} ${TILE_WORDS.of} ${steps.of}` : HERO_WORDS.noRun;
  if (!client) return { pct: null, bar: null, firstBreak: null, steps: stepsLine };
  return { pct: `${client.pct}%`, bar: client.pct, firstBreak: client.firstBreak ? `${HERO_WORDS.firstBreak}: ${client.firstBreak}` : HERO_WORDS.noBreak, steps: stepsLine };
}

export interface Tile {
  family: string; n: number; state: string; barLabel: string;
  bar: { have: number; of: number; pct: number };
  fixedBy: { text: string; wrap: 2 };
  short: null | { text: string; href: string };
  gather: null | { family: string; label: string };
  lines: string[]; open: boolean; spanRow: boolean;
}
const sentence = (s: string): string => { const l = s.toLowerCase(); return l.charAt(0).toUpperCase() + l.slice(1); };

/** the tiles in n order; a copy, the rows are not touched. A tile opened in place spans the row. */
export function tilesView(rows: FamilyRow[], open: string[] = []): Tile[] {
  return [...rows].sort((a, b) => a.n - b.n).map(r => {
    const counted = r.have !== null && r.of !== null && r.of > 0;
    const pct = counted ? Math.max(0, Math.min(100, Math.round((r.have as number) / (r.of as number) * 100))) : 0;
    const isOpen = open.includes(r.family);
    return {
      family: r.family, n: r.n, state: sentence(r.state),
      barLabel: counted ? `${r.have} ${TILE_WORDS.of} ${r.of}` : TILE_WORDS.noCount,
      bar: { have: counted ? (r.have as number) : 0, of: counted ? (r.of as number) : 0, pct },
      fixedBy: { text: `${TILE_WORDS.fixedBy}: ${r.fixedBy && r.fixedBy.length ? r.fixedBy.join(', ') : TILE_WORDS.none}`, wrap: 2 as const },
      short: r.short ? { text: r.short, href: '#' + GATHER_ALL_ID } : null,
      gather: r.short ? { family: r.family, label: GATHER_WORD + ' ' + r.family.replace(/-/g, ' ') } : null,
      lines: [r.detail, r.note, r.source ? `${TILE_WORDS.source}: ${r.source}` : null].filter((x): x is string => Boolean(x)),
      open: isOpen, spanRow: isOpen,
    };
  });
}

export const toggleTile = (open: string[], family: string): string[] => open.includes(family) ? open.filter(f => f !== family) : [...open, family];

export interface GatherAllView { id: string; label: string; disabled: boolean; reason: string | null }
/** the score's read state: while it loads or after it failed, the one gather button is off (SSBL gather fix) */
export type ScoreRead = 'ok' | 'loading' | 'error';
export function gatherAllView(parts: BoardPart[], activeRun: ActiveRun | null, read: ScoreRead = 'ok'): GatherAllView {
  if (read !== 'ok') return { id: GATHER_ALL_ID, label: GATHER_ALL_LABEL, disabled: true, reason: read === 'loading' ? GATHER_WORDS.loading : GATHER_WORDS.failed };
  const c = canGather(parts, activeRun);
  return { id: GATHER_ALL_ID, label: GATHER_ALL_LABEL, disabled: !c.ok, reason: c.reason };
}

/** one press of a short tile's Gather: queue_run with kind 'missing' and that tile's family, once, through makeGatherer (which checks canGather first) */
export function pressGatherTile(queueRun: QueueRun, family: string, parts: BoardPart[], activeRun: ActiveRun | null, flight?: { current: boolean }): Promise<{ ok: boolean; notice: string }> {
  return makeGatherer(queueRun, flight, family)(parts, activeRun);
}

/** one press: queue_run with kind 'missing' once, through job 9's makeGatherer (which checks canGather first) */
export function pressGatherAll(queueRun: QueueRun, parts: BoardPart[], activeRun: ActiveRun | null, flight?: { current: boolean }): Promise<{ ok: boolean; notice: string }> {
  return makeGatherer(queueRun, flight)(parts, activeRun);
}
