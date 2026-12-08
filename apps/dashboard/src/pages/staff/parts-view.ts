// The rules of the staff parts board (BETA 6b): what each of client_board's parts draws as, and what a staff click may send.
// Pure: no import of api.ts, data.ts or the router. The board is the answer of service.client_board
// (supabase/migrations/20261204000056_beta_tables.sql:191; each part's data key from migration 58).
// DP-1.7-01 to DP-1.7-06 in docs/blueprint/16-DESIGN-PARTS.md carry every word below.
import { t } from '../../plan';

export type PartMode = 'on' | 'off_criteria' | 'off_manager';
export type PartData = 'held' | 'missing' | 'too_old' | null;
export interface BoardPart { part: string; mode: PartMode; reason: string | null; held_by_manager: boolean; data: PartData }
export interface BoardClient { id: string; name: string; slug: string; parts: BoardPart[] }
export interface ClientBoard { clients: BoardClient[] }
/** The modes service.set_part takes (migration 57:57): on and off need a reason, auto hands the part back to the criteria. */
export type SetPartMode = 'on' | 'off' | 'auto';
export type SetPart = (part: string, mode: SetPartMode, reason?: string) => Promise<unknown>;
/** One entry of service.apply_plan's list (migration 57:72): off carries the rule id. */
export interface PlanEntry { part: string; mode: 'on' | 'off'; reason?: string }

/** The one word table: every state word, pill reason, switch word and answer the board shows. Two states never share a word. */
export const WORDS = {
  heading: t('DP-1.7-01', 'Parts'),
  on: t('DP-1.7-02', 'On'),
  offCriteria: t('DP-1.7-02', 'Off by criteria'),
  offManager: t('DP-1.7-02', 'Off by a manager'),
  onByManager: t('DP-1.7-02', 'On, set by a manager'),
  noReason: t('DP-1.7-03', 'No reason recorded'),
  dataHeld: t('DP-1.7-04', 'Data held'),
  dataMissing: t('DP-1.7-04', 'Data missing'),
  dataTooOld: t('DP-1.7-04', 'Data too old'),
  turnOff: t('DP-1.7-05', 'Turn off'),
  turnOn: t('DP-1.7-05', 'Turn on'),
  reason: t('DP-1.7-05', 'Reason'),
  reasonAnswer: t('DP-1.7-05', 'Give a reason of 3 to 200 characters.'),
  failed: t('DP-1.7-05', 'This could not be saved. Try again.'),
  gather: t('DP-1.7-04', 'Gather missing data'),
  gatherNoParts: t('DP-1.7-04', "This client has no parts set yet. Add the client's position to set them."),
  gatherNothing: t('DP-1.7-04', 'Nothing is missing.'),
  gatherActive: t('DP-1.7-04', 'A run is active.'),
  gathered: t('DP-1.7-04', 'Gathering was queued.'),
  apply: t('DP-1.7-06', 'Apply the plan'),
  applied: t('DP-1.7-06', 'The plan was applied.'),
} as const;

/** The plain words of each rule id an engine part can be off by (engine-parts.json offWhen). */
const RULE_WORDS: Record<string, string> = {
  'not-local': t('DP-1.7-03', 'Not a local business'),
  'site-none': t('DP-1.7-03', 'No site yet'),
  'profile-none': t('DP-1.7-03', 'No profile yet'),
};

const DATA_WORDS = { held: WORDS.dataHeld, missing: WORDS.dataMissing, too_old: WORDS.dataTooOld } as const;
const REASON_MIN = 3;
const REASON_MAX = 200;

export const pillReason = (rule: string): string => RULE_WORDS[rule] ?? rule;

/** A reason the set_part function accepts: 3 to 200 characters after trim. */
export const reasonOk = (text: string): boolean => { const n = text.trim().length; return n >= REASON_MIN && n <= REASON_MAX; };

export interface PartLine { kind: 'on' | 'pill' | 'switch'; label: string; reason: string | null; data: string | null }

/** What one part draws as. Off by criteria is a pill (no switch, never "missing"); a manager's hold is a switch. */
export function partView(p: BoardPart): PartLine {
  if (p.mode === 'off_criteria') return { kind: 'pill', label: WORDS.offCriteria, reason: p.reason ? pillReason(p.reason) : WORDS.noReason, data: null };
  if (p.mode === 'off_manager') return { kind: 'switch', label: WORDS.offManager, reason: p.reason, data: null };
  const data = p.data ? DATA_WORDS[p.data] : null;
  if (p.held_by_manager) return { kind: 'switch', label: WORDS.onByManager, reason: p.reason, data };
  return { kind: 'on', label: WORDS.on, reason: null, data };
}

export type FlipResult = { ok: true } | { ok: false; notice: string };

/** A click on a part's switch: on goes off, anything else goes on. A reason is required both ways (set_part); with none, no call is made. */
export async function flipPart(p: BoardPart, reasonText: string, setPart: SetPart): Promise<FlipResult> {
  if (!reasonOk(reasonText)) return { ok: false, notice: WORDS.reasonAnswer };
  try { await setPart(p.part, p.mode === 'on' ? 'off' : 'on', reasonText.trim()); return { ok: true }; }
  catch { return { ok: false, notice: WORDS.failed }; }
}

/** The Apply the plan button: the whole list goes to apply_plan once. */
export async function applyAll(parts: BoardPart[], applyPlan: (list: PlanEntry[]) => Promise<unknown>): Promise<{ ok: boolean; notice: string }> {
  try { await applyPlan(planList(parts)); return { ok: true, notice: WORDS.applied }; }
  catch { return { ok: false, notice: WORDS.failed }; }
}

/** The list apply_plan takes: every part, off with its rule id when the criteria switched it off, on for the rest (the function leaves a manager's hold alone). */
export function planList(parts: BoardPart[]): PlanEntry[] {
  return parts.map(p => (p.mode === 'off_criteria' && p.reason ? { part: p.part, mode: 'off', reason: p.reason } : { part: p.part, mode: 'on' }));
}

/** The states of audit_runs that count as active (migration 58:70, private.run_active): queue_run refuses while one holds. */
export const ACTIVE_RUN_STATES = ['queued', 'running', 'waiting_person', 'waiting_claude'] as const;
export interface ActiveRun { state: string }
export interface GatherCheck { ok: boolean; reason: string | null }
/** The Gather missing data button: on parts whose data word says missing or too old; a part off (by criteria or a manager) never counts; never while a run is active. Reads the data words only, no clock. */
export function canGather(parts: BoardPart[], activeRun: ActiveRun | null): GatherCheck {
  if (activeRun && (ACTIVE_RUN_STATES as readonly string[]).includes(activeRun.state)) return { ok: false, reason: WORDS.gatherActive };
  if (parts.length === 0) return { ok: false, reason: WORDS.gatherNoParts };
  if (!parts.some(p => p.mode === 'on' && (p.data === 'missing' || p.data === 'too_old'))) return { ok: false, reason: WORDS.gatherNothing };
  return { ok: true, reason: null };
}
export type QueueRun = (kind: 'missing', family?: string) => Promise<unknown>;
/** One press: queue_run with kind missing, once (a press while the first is in flight sends nothing). With a family (a short tile's own Gather) the family goes with it; the page button sends none. */
export function makeGatherer(queueRun: QueueRun, flight: { current: boolean } = { current: false }, family?: string): (parts: BoardPart[], activeRun: ActiveRun | null) => Promise<{ ok: boolean; notice: string }> {
  return async (parts, activeRun) => {
    const c = canGather(parts, activeRun);
    if (!c.ok) return { ok: false, notice: c.reason ?? WORDS.failed };
    if (flight.current) return { ok: false, notice: WORDS.gatherActive };
    flight.current = true;
    try { await (family === undefined ? queueRun('missing') : queueRun('missing', family)); return { ok: true, notice: WORDS.gathered }; }
    catch { return { ok: false, notice: WORDS.failed }; }
    finally { flight.current = false; }
  };
}

/** The engine's parts that a board does not carry, by id, in the engine's order. */
export const missingPartIds = (parts: BoardPart[], engineIds: string[]): string[] => engineIds.filter(id => !parts.some(p => p.part === id));
