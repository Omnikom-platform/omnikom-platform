// The words staff read on the profile question, taken from the contract (schemas/profile-inputs.json, position.place, question.staff). The screen has no copy of its own:
// a contract without the staff object throws here, so the screen test fails and nothing falls back to other text.
import CONTRACT from '../../../../../skills/programmatic-enterprise-web-performance/schemas/profile-inputs.json';

export const STAFF_KEYS = ['question', 'noLinkReason', 'noneFoundAnswer', 'notConfirmed', 'waitingOne', 'waitingMany', 'waitingGeneral'] as const;
export type StaffWords = Record<(typeof STAFF_KEYS)[number], string>;
export interface Contract { rows?: { id: string; question?: { staff?: Record<string, unknown> } }[] }

/** the staff object of the position.place row of the parsed contract; every key must be a non-empty text, waitingMany must carry {count} */
export function staffWords(contract: Contract): StaffWords {
  const s = contract.rows?.find(r => r.id === 'position.place')?.question?.staff;
  if (!s || typeof s !== 'object') throw new Error('profile-inputs.json has no staff object at position.place');
  for (const k of STAFF_KEYS) if (typeof s[k] !== 'string' || !(s[k] as string).trim()) throw new Error('profile-inputs.json staff.' + k + ' is missing');
  if (!(s.waitingMany as string).includes('{count}')) throw new Error('profile-inputs.json staff.waitingMany has no {count}');
  return s as StaffWords;
}
export const STAFF: StaffWords = staffWords(CONTRACT);
