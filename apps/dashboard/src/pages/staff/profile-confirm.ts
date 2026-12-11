// The profile question of the run screen (PROFILE-CONFIRM-SCREEN): per place, staff say whether the profile the collector found is the right one. Pure functions of the rows
// the run screen reads, and the one save: set_answer { question: 'confirm.profile', item: <place id>, value: { answer, link? } } then confirm_answer (the shape the taker reads).
import { t } from '../../plan';
import type { DocRow } from './run-view';

export const PROFILE_STEP = 'confirm-profile';
export const PROFILE_QUESTION = 'confirm.profile';
/** the question text of schemas/profile-inputs.json (position.place, profileText); intake test parity keeps it equal */
export const PROFILE_TEXT = t('DP-1.7-14', 'Answer "is this the right one?" with yes, no, or "has none". With no site, or none found: paste a link or pick "has none"');
/** the link rule of scripts/confirm-profile.mjs (a test keeps them equal) */
export const LINK = /^https:\/\/(www\.google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps|g\.page|business\.google\.com)([/?#]|$)/;
/** where capture-maps' profile lands as a document (lib-run-writer.mjs documents(): <step>/<path in the run folder>) */
const PROFILE_DOC = 'capture-maps/captures/local/profile.json';

export type ProfileAnswer = 'yes' | 'no' | 'none';
export const ANSWERS: readonly ProfileAnswer[] = ['yes', 'no', 'none'];
/** a row of business_answers (the staff read of migration 56) */
export interface AnswerRow { id: string; question: string; item: string; value: unknown; confirmed_at: string | null }
export interface Found { name: string; address: string | null; link: string | null }
export interface PlaceRow { id: string; label: string; found: Found | null; answer: ProfileAnswer | null; link: string | null; confirmed: boolean }

export class ProfileProblem extends Error {}
export const WORDS = {
  badLink: t('DP-1.7-14', 'Paste a Google Maps or business profile link, starting with https://'),
  waitAll: t('DP-1.7-14', 'Resume shows when every place has an answer'),
  notSaved: t('DP-1.7-14', 'The answer was not saved. Try again.'),
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** the profile the collector read: only a state "read" with a name counts (confirm-profile.mjs foundProfile) */
export function foundProfile(docs: DocRow[]): Found | null {
  const j = obj(docs.find(d => d.name === PROFILE_DOC)?.body);
  const name = str(j.name);
  if (!name || (j.state && j.state !== 'read')) return null;
  return { name, address: str(j.address), link: str(j.profileUrl) };
}

/** one row per place of the run; the found profile is offered to a branch only; an answer not yet confirmed is not confirmed */
export function profilePlaces(answers: AnswerRow[], docs: DocRow[]): PlaceRow[] {
  const found = foundProfile(docs);
  const said = new Map(answers.filter(a => a.question === PROFILE_QUESTION).map(a => [a.item, a]));
  return answers.filter(a => a.question === 'position.place').map(a => {
    const p = obj(a.value), s = said.get(a.item), v = obj(s?.value);
    const answer = ANSWERS.find(x => x === v.answer) ?? null;
    return {
      id: a.item, label: [str(p.city) + ', ' + str(p.state), str(p.address)].filter(Boolean).join(', '),
      found: p.kind === 'branch' ? found : null, answer, link: str(v.link), confirmed: Boolean(s?.confirmed_at) && answer !== null,
    };
  });
}
/** Resume is offered only when every place has a confirmed answer */
export const profileReady = (rows: PlaceRow[]): boolean => rows.every(r => r.confirmed);

/** the link a press carries: only No carries one; a link that is not a Maps or profile link is refused */
export function linkFor(answer: ProfileAnswer, link: string): string | null {
  const l = link.trim();
  if (answer !== 'no' || !l) return null;
  if (!LINK.test(l)) throw new ProfileProblem(WORDS.badLink);
  return l;
}

type Send = (action: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
/** the save: set_answer, then confirm_answer (staff-beta only); a refused link or answer makes no call */
export async function saveProfileAnswer(send: Send, workspace: string, place: string, answer: ProfileAnswer, link: string): Promise<void> {
  if (!ANSWERS.includes(answer)) throw new ProfileProblem('answer');
  const l = linkFor(answer, link);
  const out = await send('set_answer', { workspace, question: PROFILE_QUESTION, item: place, value: l ? { answer, link: l } : { answer }, source: 'told' });
  if (typeof out?.id !== 'string') throw new Error('no answer id');
  await send('confirm_answer', { answer: out.id });
}
