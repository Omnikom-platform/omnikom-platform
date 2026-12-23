import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { addClient, startClient, savePlace, saveLink, saveReach, confirmAnswer, reviewRows, CALL_ARGS, FormProblem, type Answer, type Api, type Place } from './AddClient.model';
import { AnswerList } from './steps/AnswerList';
import { INDUSTRIES, industryOptions } from './industries';
import { readdirSync } from 'node:fs';

const WS = '11111111-1111-1111-1111-111111111111';
type Call = { action: string; args: Record<string, unknown> };

/** a fake staffBeta: records every call, answers an id like the real function */
function fake() {
  const calls: Call[] = [];
  const api: Api = async (action, args = {}) => { calls.push({ action, args }); return action === 'confirm_answer' ? null : { id: action === 'add_client' ? WS : 'a-' + calls.length }; };
  return { api, calls };
}
/** a board that counts confirms like the database: `rereads` false = the count never rises */
function fakeBoard(inner: Api, calls: Call[], rises = true): Api {
  let confirmed = 0;
  return async (action, args = {}) => {
    if (action === 'client_board') { calls.push({ action, args }); return { clients: [{ answers: { count: 3, confirmed } }] }; }
    if (action === 'confirm_answer' && rises) confirmed += 1;
    return inner(action, args);
  };
}
const FOUND: Answer = { id: 'f1', question: 'position.site', item: '', value: 'https://example.test', source: 'found-on-them', step: 'site', confirmed: false };
const PLACE: Place = { kind: 'served', city: 'Tampa', state: 'FL', address: '', profile: '' };
const REPO = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const sql = readFileSync(resolve(REPO, 'supabase/migrations/20261204000056_beta_tables.sql'), 'utf8') + readFileSync(resolve(REPO, 'supabase/migrations/20261204000057_beta_writes.sql'), 'utf8');
/** the argument names of a service function as the migration declares them, without p_claims */
function migrationArgs(fn: string): string[] {
  const m = new RegExp('create function service\\.' + fn + '\\(([^)]*)\\)').exec(sql);
  if (!m) throw new Error('not found in migrations 56/57: service.' + fn);
  return [...(m[1] ?? '').matchAll(/\bp_(\w+)/g)].map(x => x[1] ?? '').filter(n => n !== 'claims');
}

describe('AddClient: step 1, the business', () => {
  it('name and industry make one add_client call with exactly those', async () => {
    const { api, calls } = fake();
    expect(await addClient(api, '  TEST Add form  ', IND)).toBe(WS);
    expect(calls).toEqual([{ action: 'add_client', args: { name: 'TEST Add form', industry: IND } }]);
  });
  it('an add with no industry is refused on the screen and sends nothing', async () => {
    const { api, calls } = fake();
    await expect(addClient(api, 'TEST Add form', '   ')).rejects.toBeInstanceOf(FormProblem);
    expect(calls).toHaveLength(0);
  });
});

describe('AddClient: steps 2 to 5', () => {
  it('a has-no-site pick writes set_answer position.site none', async () => {
    const { api, calls } = fake();
    await saveLink(api, WS, 'position.site', 'site', 'none', '');
    expect(calls).toEqual([{ action: 'set_answer', args: { workspace: WS, question: 'position.site', value: 'none', source: 'told', by_step: 'site' } }]);
  });
  it('a has-a-site pick without a link is refused before any call', async () => {
    const { api, calls } = fake();
    await expect(saveLink(api, WS, 'position.site', 'site', 'has', 'not a link')).rejects.toBeInstanceOf(FormProblem);
    expect(calls).toHaveLength(0);
  });
  it('a place without a city is refused on the screen before any call', async () => {
    const { api, calls } = fake();
    await expect(savePlace(api, WS, { ...PLACE, city: '  ' })).rejects.toBeInstanceOf(FormProblem);
    expect(calls).toHaveLength(0);
  });
  it('a branch needs an address, a place needs a state of two capitals', async () => {
    const { api, calls } = fake();
    await expect(savePlace(api, WS, { ...PLACE, kind: 'branch' })).rejects.toBeInstanceOf(FormProblem);
    await expect(savePlace(api, WS, { ...PLACE, state: 'fl' })).rejects.toBeInstanceOf(FormProblem);
    expect(calls).toHaveLength(0);
  });
  it('a Google profile over 500 characters is refused in words before any call (place_ok takes 1 to 500)', async () => {
    const { api, calls } = fake();
    await expect(savePlace(api, WS, { ...PLACE, profile: 'x'.repeat(501) })).rejects.toThrow(/Google profile.*500 characters/);
    expect(calls).toHaveLength(0);
    await savePlace(api, WS, { ...PLACE, profile: 'x'.repeat(500) });
    expect(calls).toHaveLength(1);
  });
  it('a good place is one set_answer position.place with the shape of place_ok', async () => {
    const { api, calls } = fake();
    await savePlace(api, WS, { ...PLACE, kind: 'branch', address: '1 Main St' });
    expect(calls).toEqual([{ action: 'set_answer', args: { workspace: WS, question: 'position.place', item: 'fl-tampa', value: { kind: 'branch', city: 'Tampa', state: 'FL', profile: 'unknown', address: '1 Main St' }, source: 'told', by_step: 'places' } }]);
  });
});

describe('AddClient: faults found in review', () => {
  const ITEM = /^[a-z0-9]+(-[a-z0-9]+)*$/;   // business_answers_place, migration 56:80
  it('a place item is a slug the database accepts, also for a city with spaces or marks', async () => {
    for (const [city, item] of [['Fort Myers', 'fl-fort-myers'], ['St. Petersburg', 'fl-st-petersburg'], ["O'Fallon", 'fl-o-fallon'], ['Winston-Salem', 'fl-winston-salem']] as const) {
      const { api, calls } = fake();
      await savePlace(api, WS, { ...PLACE, city });
      expect(calls[0]?.args.item).toBe(item);
      expect(item).toMatch(ITEM);
    }
  });
  it('a retry of step 1 after the type failed does not make a second client', async () => {
    const calls: string[] = [];
    let fail = true;
    const api: Api = async (action) => { calls.push(action); if (action === 'set_answer' && fail) { fail = false; throw new Error('down'); } return { id: action === 'add_client' ? WS : 'a-1' }; };
    const made: { id?: string } = {};
    await expect(startClient(api, 'TEST Retry', IND, 'trade', made)).rejects.toThrow('down');
    const r = await startClient(api, 'TEST Retry', IND, 'trade', made);
    expect(r.id).toBe(WS);
    expect(calls.filter(c => c === 'add_client')).toHaveLength(1);
    expect(calls.filter(c => c === 'set_answer')).toHaveLength(2);
  });
});

describe('AddClient: the calls hold the argument names of migrations 56 and 57', () => {
  it('the form lists the migration arguments exactly', () => {
    for (const fn of ['add_client', 'set_answer', 'confirm_answer'] as const) expect([...CALL_ARGS[fn]].sort(), fn).toEqual(migrationArgs(fn).sort());
  });
  it('every call the form makes uses only those names, and the required ones', async () => {
    const { api, calls } = fake();
    const a = await saveReach(api, WS, 'local', '');
    await addClient(api, 'TEST Names', IND);
    await savePlace(api, WS, PLACE);
    await confirmAnswer(fakeBoard(api, calls), WS, a);
    expect(calls.map(c => c.action)).toEqual(['set_answer', 'add_client', 'set_answer', 'client_board', 'confirm_answer', 'client_board']);
    for (const c of calls) {
      const allowed: readonly string[] = CALL_ARGS[c.action as keyof typeof CALL_ARGS];
      expect(allowed, c.action).toBeDefined();
      for (const k of Object.keys(c.args)) expect(allowed, c.action + ' sent ' + k).toContain(k);
    }
    expect(calls[4]?.args).toEqual({ answer: a.id });
  });
});

describe('AddClient: step 6 lists every answer', () => {
  const answers: Answer[] = [
    { id: '1', question: 'position.site', item: '', value: 'none', source: 'told', step: 'site', confirmed: false },
    { id: '2', question: 'position.reach', item: '', value: 'local', source: 'told', step: 'reach', confirmed: false },
    { id: '3', question: 'position.place', item: 'fl-tampa', value: { kind: 'served', city: 'Tampa', state: 'FL', profile: 'unknown' }, source: 'told', step: 'places', confirmed: false },
  ];
  it('the rows are the business and then each answer', () => {
    const rows = reviewRows('TEST Add form', INDUSTRIES[0]!.value, answers);
    expect(rows).toHaveLength(2 + answers.length);
    expect(rows.map(r => r.text)).toEqual(['TEST Add form', INDUSTRIES[0]!.label, 'Has no site', 'A local area', 'City served, Tampa, FL']);
  });
  it('the Industry row shows the label of the picked industry, never its slug', () => {
    const pick = INDUSTRIES[0]!;
    const row = reviewRows('n', pick.value, []).find(r => r.label === 'Industry');
    expect(row?.text).toBe(pick.label);
    expect(pick.label).not.toBe(pick.value);
  });
  it('an unknown industry shows the slug as typed', () => {
    expect(reviewRows('n', 'not-a-trade', []).find(r => r.label === 'Industry')?.text).toBe('not-a-trade');
  });
  it('the markup shows every row', () => {
    const rows = reviewRows('TEST Add form', IND, answers);
    const html = renderToStaticMarkup(<AnswerList rows={rows} />);
    expect(rows.length).toBeGreaterThan(answers.length);
    for (const r of rows) { expect(html).toContain(r.label); expect(html).toContain(r.text); }
  });
});

describe('AddClient: the industry pick', () => {
  const dir = resolve(REPO, 'skills/programmatic-enterprise-web-performance/rules/industries');
  const slugs = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
  it('offers exactly the industry files of the skill, by file name', () => {
    expect(slugs.length).toBeGreaterThan(0);
    expect(INDUSTRIES.map(o => o.value).sort()).toEqual(slugs);
  });
  it('a new file would be offered (options follow the paths given)', () => {
    expect(industryOptions(['../x/rules/industries/new-thing.json']).map(o => o.value)).toEqual(['new-thing']);
    expect(industryOptions(['../x/rules/industries/new-thing.json'])[0]?.label).toBe('New thing');
  });
  it('the general file is offered last, as any other trade', () => {
    expect(industryOptions(['x/general.json', 'x/zebra-shop.json', 'x/alpha-shop.json'])).toEqual([{ value: 'alpha-shop', label: 'Alpha shop' }, { value: 'zebra-shop', label: 'Zebra shop' }, { value: 'general', label: 'Any other trade' }]);
    expect(INDUSTRIES.at(-1)).toEqual({ value: 'general', label: 'Any other trade' });
  });
});

describe('AddClient: Confirm for a found answer', () => {
  it('a found answer shows Confirm and a told answer does not', () => {
    const rows = reviewRows('TEST Add form', IND, [FOUND, { ...FOUND, id: 't1', source: 'told' }]);
    const html = renderToStaticMarkup(<AnswerList rows={rows} onConfirm={() => {}} />);
    expect(html.match(/>Confirm</g)).toHaveLength(1);
  });
  it('a found answer already confirmed has no button', () => {
    const html = renderToStaticMarkup(<AnswerList rows={reviewRows('n', 'i', [{ ...FOUND, confirmed: true }])} onConfirm={() => {}} />);
    expect(html).not.toContain('>Confirm<');
  });
  it('two presses send one confirm_answer', async () => {
    const { api, calls } = fake();
    const board = fakeBoard(api, calls);
    const [x, y] = await Promise.all([confirmAnswer(board, WS, FOUND), confirmAnswer(board, WS, FOUND)]);
    expect(calls.filter(c => c.action === 'confirm_answer')).toHaveLength(1);
    expect(x.confirmed && y.confirmed).toBe(true);
  });
  it('confirmed shows only when the re-read says so', async () => {
    const { api, calls } = fake();
    const r = await confirmAnswer(fakeBoard(api, calls, false), WS, { ...FOUND, id: 'f2' });
    expect(calls.map(c => c.action)).toEqual(['client_board', 'confirm_answer', 'client_board']);
    expect(r.confirmed).toBe(false);
  });
});

import { vi } from 'vitest';
import { AddClient } from './AddClient';
import { titleOf } from './effects.test.kit';
import { INDUSTRY_SLUGS } from './engine-names.test.kit';

// An industry the engine has a rule file for (the rows used to say 'plumbing', which has none).
const IND = 'real-estate-agent';
it('the industry the add-client rows use is a real industry file', () => { expect(INDUSTRY_SLUGS).toContain(IND); });
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('../../supabase', () => ({ supabase: {} }));
vi.mock('@tanstack/react-router', () => ({ Link: () => null, useNavigate: () => () => {} }));
describe('the tab title (STAFF-WORDS)', () => {
  it('the add form is titled Add a client', () => { expect(titleOf(AddClient, { api: {} as never })).toBe('Add a client'); });
});
