import { t } from '../../plan';
import { INDUSTRIES } from './industries';

// The add-client form's logic: what it sends to staff-beta, and what it refuses before sending. The argument names are those of migrations 56/57 (service.add_client, set_answer, confirm_answer).
export type Api = (action: string, args?: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

/** The arguments each call takes on master, without p_claims (migration 56 add_client, migration 57 set_answer and confirm_answer). */
export const CALL_ARGS = {
  add_client: ['name', 'industry', 'slug'],
  set_answer: ['workspace', 'question', 'item', 'value', 'source', 'evidence', 'by_step'],
  confirm_answer: ['answer'],
  client_board: ['workspace'],
} as const;

/** A refusal made on the screen: nothing was sent. */
export class FormProblem extends Error {}

export type Answer = { id: string; question: string; item: string; value: unknown; source: string; step: string; confirmed: boolean };
export type Place = { kind: 'branch' | 'served'; city: string; state: string; address: string; profile: string };

export const REACH: { value: string; label: string }[] = [
  { value: 'local', label: t('DP-1.7-13', 'A local area') },
  { value: 'one-state', label: t('DP-1.7-13', 'One state') },
  { value: 'several-states', label: t('DP-1.7-13', 'Several states') },
  { value: 'country', label: t('DP-1.7-13', 'The whole country') },
  { value: 'online', label: t('DP-1.7-13', 'Online only') },
];

const text = (v: string) => v.trim();

/** Step 1: name and industry. Both are needed; nothing is sent without them. Name 2 to 120 characters, industry 2 to 60 (migration 56). */
export async function addClient(api: Api, name: string, industry: string): Promise<string> {
  const n = text(name), i = text(industry);
  if (n.length < 2 || n.length > 120) throw new FormProblem(t('DP-1.7-13', 'Give a name of 2 to 120 characters.'));
  if (i.length < 2 || i.length > 60) throw new FormProblem(t('DP-1.7-13', 'Give an industry of 2 to 60 characters.'));
  const r = await api('add_client', { name: n, industry: i });
  const id = r?.id;
  if (typeof id !== 'string') throw new Error('add_client answered no id');
  return id;
}

/** Step 1 as a whole: the client, then its type. `made` keeps the id once the client exists, so a retry after a failed type does not add the client twice. */
export async function startClient(api: Api, name: string, industry: string, type: string, made: { id?: string }): Promise<{ id: string; answers: Answer[] }> {
  made.id ??= await addClient(api, name, industry);
  const t = await saveType(api, made.id, type);
  return { id: made.id, answers: t ? [t] : [] };
}

/** One told answer: one set_answer. */
export async function setAnswer(api: Api, workspace: string, question: string, value: unknown, step: string, item = ''): Promise<Answer> {
  const args: Record<string, unknown> = { workspace, question, value, source: 'told', by_step: step };
  if (item) args.item = item;
  const r = await api('set_answer', args);
  const id = r?.id;
  if (typeof id !== 'string') throw new Error('set_answer answered no id');
  return { id, question, item, value, source: 'told', step, confirmed: false };
}

/** Step 1, the optional type of business. */
export async function saveType(api: Api, ws: string, type: string): Promise<Answer | null> {
  return text(type) ? setAnswer(api, ws, 'position.type', text(type), 'business') : null;
}

/** Steps 2 and 3: "has none" writes the value none; "has one" needs the link, except for the Google business profile: with no link it writes unknown and the run finds the profile (it is confirmed at confirm-profile). */
export async function saveLink(api: Api, ws: string, question: 'position.site' | 'position.profile', step: string, pick: 'has' | 'none', url: string): Promise<Answer> {
  if (pick === 'none') return setAnswer(api, ws, question, 'none', step);
  if (question === 'position.profile' && !text(url)) return setAnswer(api, ws, question, 'unknown', step);
  if (!/^https?:\/\/\S+$/i.test(text(url))) throw new FormProblem(t('DP-1.7-13', 'Paste the link, starting with https://'));
  return setAnswer(api, ws, question, text(url), step);
}

/** Step 4. */
export async function saveReach(api: Api, ws: string, reach: string, custom: string): Promise<Answer> {
  const v = reach === 'custom' ? text(custom) : reach;
  if (!v) throw new FormProblem(t('DP-1.7-13', 'Say how far it sells.'));
  return setAnswer(api, ws, 'position.reach', v, 'reach');
}

/** What is wrong with a place, or null (the rules of private.place_ok, migration 56): a city, a state of two capitals, an address for a branch. */
export function placeProblem(p: Place): string | null {
  if (text(p.city).length < 1 || text(p.city).length > 80) return t('DP-1.7-13', 'A place needs a city.');
  if (!/^[A-Z]{2}$/.test(text(p.state))) return t('DP-1.7-13', 'Give the state as two capital letters.');
  if (p.kind === 'branch' && (text(p.address).length < 1 || text(p.address).length > 300)) return t('DP-1.7-13', 'A branch needs an address.');
  if (text(p.profile).length > 500) return t('DP-1.7-13', 'Keep the Google profile link to 500 characters.');   // private.place_ok (migration 56) takes 1 to 500
  return null;
}

export function placeValue(p: Place): Record<string, string> {
  const v: Record<string, string> = { kind: p.kind, city: text(p.city), state: text(p.state), profile: text(p.profile) || 'unknown' };
  if (p.kind === 'branch') v.address = text(p.address);
  return v;
}

/** A place's item: its state and city as a slug, the form business_answers_place takes (lower-case letters and digits, single hyphens; migration 56:80). */
export function placeItem(p: Place): string {
  return (text(p.state) + '-' + text(p.city)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Step 5: one place is one answer (its item is its state and city). A place with a problem is refused before any call. */
export async function savePlace(api: Api, ws: string, p: Place): Promise<Answer> {
  const bad = placeProblem(p);
  if (bad) throw new FormProblem(bad);
  return setAnswer(api, ws, 'position.place', placeValue(p), 'places', placeItem(p));
}

/** A found value is one a person did not give (source found-on-them or found-in-market). */
export const isFound = (a: Answer) => a.source.startsWith('found');

async function confirmedCount(api: Api, ws: string): Promise<number> {
  const n = ((await api('client_board', { workspace: ws }))?.clients as { answers?: { confirmed?: number } }[] | undefined)?.[0]?.answers?.confirmed;
  if (typeof n !== 'number') throw new Error('client_board answered no confirmed count');
  return n;
}

const pressed = new Map<string, Promise<Answer>>();
/** Confirming a found value: one confirm_answer (a second press while it runs gets the same result), then the board is read again; the answer is confirmed only if the count the database holds went up. */
export function confirmAnswer(api: Api, ws: string, a: Answer): Promise<Answer> {
  const open = pressed.get(a.id);
  if (open) return open;
  const run = (async () => {
    try {
      const before = await confirmedCount(api, ws);
      await api('confirm_answer', { answer: a.id });
      return { ...a, confirmed: (await confirmedCount(api, ws)) > before };
    } finally { pressed.delete(a.id); }
  })();
  pressed.set(a.id, run);
  return run;
}

const LABELS: Record<string, string> = {
  'position.type': t('DP-1.7-13', 'Type of business'), 'position.site': t('DP-1.7-13', 'Website'), 'position.profile': t('DP-1.7-13', 'Google business profile'), 'position.reach': t('DP-1.7-13', 'Where it sells'), 'position.place': t('DP-1.7-13', 'Place'),
  kind: t('DP-1.7-13', 'Kind of business'), offer: t('DP-1.7-13', 'Offer'), audience: t('DP-1.7-13', 'Audience'), goals: t('DP-1.7-13', 'Goals'), competitors: t('DP-1.7-13', 'Competitors'),
  'brand.constraints': t('DP-1.7-13', 'Brand limits'), 'existing.searchConsole': t('DP-1.7-13', 'Search Console access'), launchState: t('DP-1.7-13', 'Site state'),
};
const REACH_LABEL = Object.fromEntries(REACH.map(r => [r.value, r.label]));

/** One answer as two strings for step 6: what it is, and what was given. */
export function describe(a: Answer): { label: string; text: string } {
  const label = LABELS[a.question] ?? a.question;
  const v = a.value;
  if (a.question === 'position.place' && v && typeof v === 'object') {
    const p = v as Record<string, string>;
    return { label, text: [p.kind === 'branch' ? t('DP-1.7-13', 'Branch') : t('DP-1.7-13', 'City served'), p.city + ', ' + p.state, p.address].filter(Boolean).join(', ') };
  }
  if (v === 'unknown' && a.question === 'position.profile') return { label, text: t('DP-1.7-13', 'Not known yet') };
  if (v === 'none') return { label, text: a.question === 'position.site' ? t('DP-1.7-13', 'Has no site') : t('DP-1.7-13', 'Has none') };
  if (a.question === 'position.reach' && typeof v === 'string') return { label, text: REACH_LABEL[v] ?? v };
  if (Array.isArray(v)) return { label, text: v.length ? v.join(', ') : t('DP-1.7-13', 'None') };
  if (typeof v === 'boolean') return { label, text: v ? t('DP-1.7-13', 'Yes') : t('DP-1.7-13', 'No') };
  return { label, text: String(v) };
}

/** Step 7: every answer, in the order given, with the business first. */
export function reviewRows(name: string, industry: string, answers: Answer[]): { label: string; text: string; answer?: Answer }[] {
  return [{ label: 'Name', text: name }, { label: 'Industry', text: INDUSTRIES.find(o => o.value === industry)?.label ?? industry }, ...answers.map(a => ({ ...describe(a), answer: a }))];
}

/** A row of business_answers as the staff read returns it. */
export type AnswerRow = { id: string; question: string; item: string; value: unknown; source: string; by_step: string | null; confirmed_at: string | null };

/** A stored row as the wizard's answer: what was given, by which step, confirmed or not. */
export function answerFromRow(r: AnswerRow): Answer {
  return { id: r.id, question: r.question, item: r.item, value: r.value, source: r.source, step: r.by_step ?? '', confirmed: r.confirmed_at !== null };
}

/** The eight questions of step 6 (the questions its set_answer calls write). */
export const INTAKE_QUESTIONS = ['kind', 'offer', 'audience', 'goals', 'competitors', 'brand.constraints', 'existing.searchConsole', 'launchState'];
/** The one list of the add, in the wizard's order: the site, the profile, the reach, a place, then the eight questions (the type is optional). Migration 69 holds the same list (private.add_questions); a test keeps them equal. The server decides what is unanswered from it. */
export const ADD_QUESTIONS = ['position.site', 'position.profile', 'position.reach', 'position.place', ...INTAKE_QUESTIONS];

/** The first step (index into the seven) with nothing answered, for a client that exists: the business step is done. 6 = every step answered, the review. */
export function firstOpenStep(answers: { question: string }[]): number {
  const has = (q: string) => answers.some(a => a.question === q);
  if (!has('position.site')) return 1;
  if (!has('position.profile')) return 2;
  if (!has('position.reach')) return 3;
  if (!has('position.place')) return 4;
  if (!INTAKE_QUESTIONS.every(has)) return 5;
  return 6;
}

/** What an existing client gives the wizard: its id, name and industry, the answers it holds and the step to open at. */
export function resumeFrom(client: { id: string; name: string; industry: string }, rows: AnswerRow[]): { ws: string; biz: { name: string; industry: string }; answers: Answer[]; step: number } {
  const answers = rows.map(answerFromRow);
  return { ws: client.id, biz: { name: client.name, industry: client.industry }, answers, step: firstOpenStep(answers) };
}

/** Answers saved again replace the ones given (same question and item), in place; new ones go last. */
export function mergeAnswers(old: Answer[], more: Answer[]): Answer[] {
  const key = (a: Answer) => a.question + '\u0000' + a.item;
  const out = [...old];
  for (const a of more) { const i = out.findIndex(x => key(x) === key(a)); if (i >= 0) out[i] = a; else out.push(a); }
  return out;
}
