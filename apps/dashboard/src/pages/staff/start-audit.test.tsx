import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@tanstack/react-router', () => ({ Link: () => null, useNavigate: () => () => {} }));
vi.mock('../../api', () => ({ staffBeta: async () => null }));
// @ts-expect-error the taker is plain JavaScript: its own reading of a queued run's frozen answers
import { intakeAnswersOf } from '../../../../../tools/omnikom-cli/commands/take.mjs';
import { AddClient } from './AddClient';
import { FormProblem, type Api } from './AddClient.model';
import { CallFailed, problemFrom } from '../../lib/problems';
import { NO_TRADE, newStart, startAudit, thereAlready, webAddress, type StartForm } from './start-audit';

const FORM: StartForm = { name: 'TEST Audit start', web: 'test-audit.example.com', trade: '', towns: '', phone: '' };
type Row = { id: string; question: string; item: string; value: unknown; confirmed_at: string | null; confirmed_by_name: string | null };

/** the door as migrations 56, 57 and 68 answer: answers upsert (a changed value loses its confirmation), queue_run freezes them into the run's position and refuses a second active run */
function door(fail: Record<string, number> = {}) {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const clients: { name: string; industry: string }[] = [], rows: Row[] = [], runs: { position: { answers: Row[] } }[] = [];
  const api: Api = async (action, args = {}) => {
    calls.push({ action, args });
    if ((fail[action] ?? 0) > 0) { fail[action]!--; throw new CallFailed(problemFrom(500, { message: 'Something went wrong on our side.' })); }
    if (action === 'add_client') { clients.push({ name: String(args.name), industry: String(args.industry) }); return { id: 'ws-' + clients.length }; }
    if (action === 'set_answer') {
      let r = rows.find(x => x.question === args.question && x.item === (args.item ?? ''));
      if (!r) rows.push(r = { id: 'a-' + (rows.length + 1), question: String(args.question), item: String(args.item ?? ''), value: args.value, confirmed_at: null, confirmed_by_name: null });
      else if (JSON.stringify(r.value) !== JSON.stringify(args.value)) Object.assign(r, { value: args.value, confirmed_at: null, confirmed_by_name: null });
      return { id: r.id };
    }
    if (action === 'confirm_answer') { Object.assign(rows.find(x => x.id === args.answer)!, { confirmed_at: '2026-12-23T07:00:00.000Z', confirmed_by_name: 'Test Staff' }); return null; }
    if (action === 'queue_run') {
      if (runs.length) throw new CallFailed(problemFrom(400, { message: 'a run is already active' }));
      runs.push({ position: { answers: structuredClone(rows) } });
      return { id: 'run-1' };
    }
    throw new Error('unknown action ' + action);
  };
  const actions = () => calls.map(c => c.action);
  return { api, calls, actions, clients, rows, runs };
}

describe('Start the audit: one press', () => {
  it('makes one client, saves and confirms the address, queues one run', async () => {
    const d = door();
    expect(await startAudit(d.api, FORM, newStart())).toBe('ws-1');
    expect(d.actions()).toEqual(['add_client', 'set_answer', 'confirm_answer', 'queue_run']);
    expect(d.clients).toEqual([{ name: 'TEST Audit start', industry: NO_TRADE }]);
    expect(d.rows.map(r => r.question)).toEqual(['position.site']);   // the unknown trade and the places are never written as answers
  });
  it("the queued run's position holds the confirmed site, and the taker hands it to the engine with the name", async () => {
    const d = door();
    await startAudit(d.api, FORM, newStart());
    const out = intakeAnswersOf(d.runs[0]!.position.answers, 'TEST Audit start');
    expect(out['existing.site']?.value).toBe('https://test-audit.example.com');
    expect(out.domain?.value).toBe('https://test-audit.example.com');
    expect(out.name?.value).toBe('TEST Audit start');
    expect(out.kind).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain(NO_TRADE);
  });
  it('pressed twice, at once and again after: one client, one run', async () => {
    const d = door(), st = newStart();
    expect(await Promise.all([startAudit(d.api, FORM, st), startAudit(d.api, FORM, st)])).toEqual(['ws-1', 'ws-1']);
    await startAudit(d.api, FORM, st);
    expect(d.clients).toHaveLength(1);
    expect(d.runs).toHaveLength(1);
    expect(d.actions().filter(a => a === 'queue_run')).toHaveLength(1);
  });
  it('a wrong address is refused in words before any call', async () => {
    const d = door();
    for (const web of ['', 'omnikom', 'my site.com', 'ftp://example.com', 'someone@example.com', 'https://']) {
      const e = await startAudit(d.api, { ...FORM, web }, newStart()).catch(x => x);
      expect(e, web).toBeInstanceOf(FormProblem);
      expect((e as Error).message).toContain('web address');
    }
    expect(d.calls).toHaveLength(0);
    expect(webAddress(' http://example.com/a?b=1 ')).toBe('http://example.com/a?b=1');
    expect(webAddress('sub.example.co.uk')).toBe('https://sub.example.co.uk');
  });
  it('a call that fails half way says what is there, and the next press goes on from there', async () => {
    const d = door({ queue_run: 1 }), st = newStart();
    await expect(startAudit(d.api, FORM, st)).rejects.toBeInstanceOf(CallFailed);
    expect(thereAlready(st)).toBe('The client is added. The web address is saved. The run has not started. Press Start the audit again: it goes on from there.');
    d.calls.length = 0;
    expect(await startAudit(d.api, FORM, st)).toBe('ws-1');
    expect(d.actions()).toEqual(['queue_run']);
    expect(d.clients).toHaveLength(1);
  });
  it('a failed confirm is sent again, the answer is not written again; a failed add says nothing is there', async () => {
    const d = door({ confirm_answer: 1 }), st = newStart();
    await expect(startAudit(d.api, FORM, st)).rejects.toBeInstanceOf(CallFailed);
    d.calls.length = 0;
    await startAudit(d.api, FORM, st);
    expect(d.actions()).toEqual(['confirm_answer', 'queue_run']);
    const none = newStart();
    await expect(startAudit(door({ add_client: 1 }).api, FORM, none)).rejects.toBeInstanceOf(CallFailed);
    expect(thereAlready(none)).toBeNull();
  });
  it('the optional fields: a typed trade, towns and a phone are saved and confirmed before the run', async () => {
    const d = door();
    await startAudit(d.api, { ...FORM, trade: 'Roofer', towns: 'Tampa, fl\n\nSt. Petersburg, FL', phone: '(813) 555-0100' }, newStart());
    expect(d.clients[0]!.industry).toBe('Roofer');
    const frozen = d.runs[0]!.position.answers;
    expect(frozen.map(r => [r.question, r.item])).toEqual([['position.site', ''], ['position.place', 'fl-tampa'], ['position.place', 'fl-st-petersburg'], ['position.type', ''], ['business.phone', '']]);
    expect(frozen.every(r => r.confirmed_at)).toBe(true);
  });
  it('a town or a phone in the wrong shape is refused before any call', async () => {
    const d = door();
    await expect(startAudit(d.api, { ...FORM, towns: 'Tampa' }, newStart())).rejects.toThrow('City, ST');
    await expect(startAudit(d.api, { ...FORM, phone: 'call us' }, newStart())).rejects.toThrow('phone number');
    expect(d.calls).toHaveLength(0);
  });
});

describe('the screen Add a client', () => {
  it('a new client gets the short form: two fields to type, Start the audit, the longer way behind a button', () => {
    const html = renderToStaticMarkup(createElement(AddClient, {}));
    for (const s of ['Name of the business', 'Web address', '(optional)', 'Start the audit', 'Add more details']) expect(html).toContain(s);
    expect(html).not.toContain('Step 1 of 7');
  });
  it('a client that exists still opens the steps', () => {
    const html = renderToStaticMarkup(createElement(AddClient, { resume: { ws: 'ws-1', biz: { name: 'TEST x', industry: 'x' }, answers: [], step: 1 } }));
    expect(html).toContain('Step 2 of 7');
    expect(html).not.toContain('Start the audit');
  });
});
