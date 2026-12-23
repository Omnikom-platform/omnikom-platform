// "Start the audit" behind one press (DP-1.7-13): the calls the add form and the run screen already use, in order. The engine gets only CONFIRMED answers
// (take.mjs intakeAnswersOf reads confirmed_at), so every answer saved here is confirmed before the run is queued. `st` keeps what went through: a second press never
// makes a second client, and after a call that failed the next press goes on from there.
import { t } from '../../plan';
import { CallFailed } from '../../lib/problems';
import { addClient, FormProblem, placeItem, placeProblem, placeValue, setAnswer, type Api, type Place } from './AddClient.model';

/** what add_client gets when no trade is typed: it is the client's industry column only, never an answer (the engine gets an unknown trade as empty) */
export const NO_TRADE = t('DP-1.7-13', 'not known yet');

export type StartForm = { name: string; web: string; trade: string; towns: string; phone: string };
type Saved = { id: string; value: string; confirmed: boolean };
export type Started = { id?: string; saved: Map<string, Saved>; queued: boolean; flying?: Promise<string> };
export const newStart = (): Started => ({ saved: new Map(), queued: false });

/** the typed address as a web address (https:// added when no scheme is typed), or a refusal in words */
export function webAddress(raw: string): string {
  const v = raw.trim();
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : 'https://' + v;
  if (url.length > 500 || !/^https?:\/\/(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(?::\d{1,5})?(?:[/?#]\S*)?$/iu.test(url)) {
    throw new FormProblem(t('DP-1.7-13', 'Give the web address of the business, like example.com'));
  }
  return url;
}

/** one town per line as "City, ST" */
export function townsOf(raw: string): Place[] {
  return raw.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const m = /^([^,]+),\s*([A-Za-z]{2})$/.exec(line);
    const p: Place = { kind: 'served', city: m?.[1]?.trim() ?? '', state: m?.[2]?.toUpperCase() ?? '', address: '', profile: '' };
    if (!m || placeProblem(p)) throw new FormProblem(t('DP-1.7-13', 'Write each town on its own line as City, ST'));
    return p;
  });
}

/** every field checked before any call */
function checked(f: StartForm) {
  const name = f.name.trim(), trade = f.trade.trim(), phone = f.phone.trim();
  if (name.length < 2 || name.length > 120) throw new FormProblem(t('DP-1.7-13', 'Give a name of 2 to 120 characters.'));
  const web = webAddress(f.web);
  if (trade.length > 60) throw new FormProblem(t('DP-1.7-13', 'Keep the type of business to 60 characters.'));
  const towns = townsOf(f.towns);
  if (phone && (phone.length > 40 || !/^\+?[\d\s().x-]+$/i.test(phone) || phone.replace(/\D/g, '').length < 7)) throw new FormProblem(t('DP-1.7-13', 'Give a phone number of at least 7 digits.'));
  return { name, web, trade, towns, phone };
}

async function save(api: Api, st: Started, question: string, value: unknown, step: string, item = ''): Promise<void> {
  const key = question + ' ' + item, text = JSON.stringify(value);
  let had = st.saved.get(key);
  if (!had || had.value !== text) {
    had = { id: (await setAnswer(api, st.id!, question, value, step, item)).id, value: text, confirmed: false };
    st.saved.set(key, had);
  }
  if (!had.confirmed) { await api('confirm_answer', { answer: had.id }); had.confirmed = true; }
}

/** The press. Answers the client's id once its run is queued; a press while one runs gets the same answer. */
export function startAudit(api: Api, form: StartForm, st: Started): Promise<string> {
  st.flying ??= (async () => {
    const f = checked(form);
    st.id ??= await addClient(api, f.name, f.trade.length >= 2 ? f.trade : NO_TRADE);
    await save(api, st, 'position.site', f.web, 'site');
    for (const p of f.towns) await save(api, st, 'position.place', placeValue(p), 'places', placeItem(p));
    if (f.trade) await save(api, st, 'position.type', f.trade, 'business');
    if (f.phone) await save(api, st, 'business.phone', f.phone, 'business');
    if (!st.queued) {
      try { await api('queue_run', { workspace: st.id }); }
      catch (e) { if (!(e instanceof CallFailed && /already active/.test(e.problem.message))) throw e; }   // queued by a press whose reply was lost
      st.queued = true;
    }
    return st.id;
  })().finally(() => { st.flying = undefined; });
  return st.flying;
}

/** after a failed press: what is there already, in words; null when nothing was made */
export function thereAlready(st: Started): string | null {
  if (!st.id) return null;
  const site = st.saved.get('position.site ');
  return [
    t('DP-1.7-13', 'The client is added.'),
    site?.confirmed ? t('DP-1.7-13', 'The web address is saved.') : null,
    t('DP-1.7-13', 'The run has not started. Press Start the audit again: it goes on from there.'),
  ].filter(Boolean).join(' ');
}
