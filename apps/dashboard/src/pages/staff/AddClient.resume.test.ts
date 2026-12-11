import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { CallFailed, problemFrom, UNREACHABLE } from '../../lib/problems';
import { FormProblem, answerFromRow, describe as describeAnswer, firstOpenStep, mergeAnswers, resumeFrom, saveLink, startClient, type Answer, type Api } from './AddClient.model';
import { readAnswers } from './add-client-answers';
import { stepError } from './steps/useStep';

// The replies below are the bodies staff-beta sent on staging for one add of a TEST client (captures/net-add-type-*.json of the job): the status and the body as sent, ids made up.
const WS = '00000000-0000-4000-8000-0000000000aa';
const ADD_OK = { status: 200, body: { id: WS } };
const SET_500 = { status: 500, body: { code: 'SERVER', message: 'Something went wrong on our side.', request_id: 'TEST-request' } };
const SLUG_400 = { status: 400, body: { code: 'I-ANSWER', message: 'That slug is taken.', problems: [{ code: 'I-ANSWER', path: 'slug', msg: 'That slug is taken.' }], request_id: 'TEST-request' } };
const failed = (r: { status: number; body: unknown }) => new CallFailed(problemFrom(r.status, r.body));

/** a staff-beta that answers like staging did: add_client 200 { id }, then set_answer as told */
function staging(setAnswer: () => Promise<Record<string, unknown> | null>) {
  const calls: string[] = [];
  const api: Api = async action => { calls.push(action); return action === 'add_client' ? ADD_OK.body : setAnswer(); };
  return { api, calls };
}
const row = (question: string, item = '', value: unknown = 'x') => ({ id: 'r-' + question + item, question, item, value, source: 'told', by_step: 'step', confirmed_at: null });
const INTAKE = ['kind', 'offer', 'audience', 'goals', 'competitors', 'brand.constraints', 'existing.searchConsole', 'launchState'];
const PLACE = row('position.place', 'fl-tampa', { kind: 'served', city: 'Tampa', state: 'FL', profile: 'unknown' });

describe('(a) step 1 on the captured replies', () => {
  it('a good add_client reply makes the client and starts the next step: its id and no answers', async () => {
    const { api, calls } = staging(async () => ({ id: 'a1' }));
    expect(await startClient(api, 'TEST resume probe', 'real-estate-agent', '', {})).toEqual({ id: WS, answers: [] });
    expect(calls).toEqual(['add_client']);
  });
  it('a type that the server refuses with 500 leaves the client made: the retry in the same screen adds nothing twice', async () => {
    let n = 0;
    const { api, calls } = staging(async () => { if (n++ === 0) throw failed(SET_500); return { id: 'a1' }; });
    const made: { id?: string } = {};
    await expect(startClient(api, 'TEST resume probe', 'real-estate-agent', 'Real Estate Advisor', made)).rejects.toBeInstanceOf(CallFailed);
    expect(made.id).toBe(WS);
    await startClient(api, 'TEST resume probe', 'real-estate-agent', 'Real Estate Advisor', made);
    expect(calls).toEqual(['add_client', 'set_answer', 'set_answer']);
  });
});

describe('(b) a failed step shows the function\'s own words', () => {
  it('the 400 slug-taken reply shows its sentence, not the unreachable banner', () => {
    expect(stepError(failed(SLUG_400))).toBe('That slug is taken.');
  });
  it('the 500 reply shows its sentence, not the unreachable banner', () => {
    expect(stepError(failed(SET_500))).toBe('Something went wrong on our side.');
  });
  it('a reply whose problems repeat its message shows the sentence once (problems.ts)', () => {
    expect(problemFrom(SLUG_400.status, SLUG_400.body).message).toBe('That slug is taken.');
  });
  it('no answer at all, a gateway page and an error nobody wrote still show the banner; the screen\'s own refusal shows itself', () => {
    expect(stepError(new CallFailed(problemFrom(0, null)))).toBe(UNREACHABLE);
    expect(stepError(new CallFailed(problemFrom(502, '<html>bad gateway</html>')))).toBe(UNREACHABLE);
    expect(stepError(new Error('add_client answered no id'))).toBe(UNREACHABLE);
    expect(stepError(new FormProblem('Say how far it sells.'))).toBe('Say how far it sells.');
  });
});

describe('(c) an existing client opens at its first unanswered step', () => {
  const answers = (...qs: string[]) => qs.map(q => answerFromRow(row(q)));
  it('nothing answered: the website step (index 1); the business step is already made', () => {
    expect(firstOpenStep([])).toBe(1);
  });
  it('each answer moves it on: site, profile, reach, a place, then the eight questions', () => {
    expect(firstOpenStep(answers('position.site'))).toBe(2);
    expect(firstOpenStep(answers('position.site', 'position.profile'))).toBe(3);
    expect(firstOpenStep(answers('position.site', 'position.profile', 'position.reach'))).toBe(4);
    expect(firstOpenStep([...answers('position.site', 'position.profile', 'position.reach'), answerFromRow(PLACE)])).toBe(5);
    expect(firstOpenStep([...answers('position.site', 'position.profile', 'position.reach', ...INTAKE.slice(1)), answerFromRow(PLACE)])).toBe(5);
    expect(firstOpenStep([...answers('position.site', 'position.profile', 'position.reach', ...INTAKE), answerFromRow(PLACE)])).toBe(6);
  });
  it('the type of business is optional: it never holds the wizard back', () => {
    expect(firstOpenStep(answers('position.type'))).toBe(1);
  });
  it('a row of business_answers becomes the answer the wizard shows as given', () => {
    expect(answerFromRow({ ...row('position.site', '', 'https://example.test'), source: 'found-on-them', by_step: 'site', confirmed_at: '2026-12-11T10:00:00Z' }))
      .toEqual({ id: 'r-position.site', question: 'position.site', item: '', value: 'https://example.test', source: 'found-on-them', step: 'site', confirmed: true });
    expect(answerFromRow(row('position.reach')).step).toBe('step');
    expect(answerFromRow({ ...row('position.reach'), by_step: null }).step).toBe('');
  });
  it('resumeFrom gives the screen the client, its step and the answers given', () => {
    const r = resumeFrom({ id: WS, name: 'TEST resume probe', industry: 'real-estate-agent' }, [row('position.site', '', 'none')]);
    expect(r).toMatchObject({ ws: WS, biz: { name: 'TEST resume probe', industry: 'real-estate-agent' }, step: 2 });
    expect(r.answers.map(a => a.question)).toEqual(['position.site']);
  });
  it('an answer saved again replaces the one given, never doubles it', () => {
    const old = [answerFromRow(row('position.site', '', 'a')), answerFromRow(PLACE)];
    const merged = mergeAnswers(old, [answerFromRow(row('position.site', '', 'b')), answerFromRow(row('kind'))]);
    expect(merged.map(a => a.question)).toEqual(['position.site', 'position.place', 'kind']);
    expect(merged[0]!.value).toBe('b');
  });
  it('the answers are read from business_answers for this client only, and a failed read throws', async () => {
    const seen: Record<string, unknown> = {};
    const db = { from: (t: string) => ({ select: (c: string) => ({ eq: (k: string, v: string) => { Object.assign(seen, { t, c, k, v }); return Promise.resolve({ data: [row('position.site')], error: null }); } }) }) };
    const got = await readAnswers(WS, db);
    expect(seen).toMatchObject({ t: 'business_answers', k: 'workspace_id', v: WS });
    expect(String(seen.c)).toContain('by_step');
    expect(got.map(a => a.question)).toEqual(['position.site']);
    const bad = { from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: null, error: new Error('x') }) }) }) };
    await expect(readAnswers(WS, bad)).rejects.toThrow('x');
  });
});

describe('(d) a Google business profile with no link', () => {
  const sent = () => { const c: Record<string, unknown>[] = []; const api: Api = async (_a, args = {}) => { c.push(args); return { id: 'a1' }; }; return { api, c }; };
  it('has a profile and no link saves, as unknown: the run finds the profile at confirm-profile', async () => {
    const { api, c } = sent();
    const a = await saveLink(api, WS, 'position.profile', 'profile', 'has', '   ');
    expect(c).toEqual([{ workspace: WS, question: 'position.profile', value: 'unknown', source: 'told', by_step: 'profile' }]);
    expect(a.value).toBe('unknown');
    expect(describeAnswer(a).text).toBe('Not known yet');
  });
  it('a link that is not a link is still refused, and the website still needs its link', async () => {
    const { api, c } = sent();
    await expect(saveLink(api, WS, 'position.profile', 'profile', 'has', 'not a link')).rejects.toBeInstanceOf(FormProblem);
    await expect(saveLink(api, WS, 'position.site', 'site', 'has', '')).rejects.toBeInstanceOf(FormProblem);
    expect(c).toHaveLength(0);
  });
});
