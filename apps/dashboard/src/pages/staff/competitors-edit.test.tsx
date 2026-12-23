import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormProblem, type Answer, type Api } from './AddClient.model';
import { competitorsFrom, fromRunNote, saveCompetitors, CompetitorsEditorView, COMPETITOR_WORDS } from './competitors-edit';
import { text, walk } from './tree.test.kit';

vi.mock('../../supabase', () => ({ supabase: {} }));

const WS = '11111111-1111-1111-1111-111111111111';
const ans = (question: string, value: unknown): Answer => ({ id: 'a-' + question, question, item: '', value, source: 'told', step: 'intake', confirmed: false });
function fake() {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const api: Api = async (action, args = {}) => { calls.push({ action, args }); return { id: 'a-1' }; };
  return { api, calls };
}

describe('the competitors editor of the client page (HEAD 05:46, F)', () => {
  it('shows the current answers one per line; a saved empty list is None known; no answer is an empty box', () => {
    expect(competitorsFrom([ans('competitors', ['TEST Rival Realty', 'testrival.example']), ans('offer', 'x')])).toEqual({ text: 'TEST Rival Realty\ntestrival.example', none: false });
    expect(competitorsFrom([ans('competitors', [])])).toEqual({ text: '', none: true });
    expect(competitorsFrom([ans('offer', 'x')])).toEqual({ text: '', none: false });
    expect(competitorsFrom([ans('competitors', 'not a list')])).toEqual({ text: '', none: false });
  });
  it('with no answer the box holds the competitors the last run approved, and says they are not saved', () => {
    const found = ['quayloaves.example', 'pierbuns.example'];
    expect(competitorsFrom([ans('offer', 'x')], found)).toEqual({ text: 'quayloaves.example\npierbuns.example', none: false });
    expect(fromRunNote([ans('offer', 'x')], found)).toBe('From the last run, not saved yet');
    expect(fromRunNote([ans('offer', 'x')], [])).toBeNull();
  });
  it('a saved answer stays as it is; a saved None known still says what the last run approved', () => {
    const found = ['quayloaves.example', 'pierbuns.example'];
    expect(competitorsFrom([ans('competitors', ['a.example'])], found)).toEqual({ text: 'a.example', none: false });
    expect(fromRunNote([ans('competitors', ['a.example'])], found)).toBeNull();
    expect(competitorsFrom([ans('competitors', [])], found)).toEqual({ text: '', none: true });
    expect(fromRunNote([ans('competitors', [])], found)).toBe('Approved in the last run: quayloaves.example, pierbuns.example');
  });
  it('the view shows the line about the last run', () => {
    const v = CompetitorsEditorView({ text: 'a.example', none: false, fromRun: 'From the last run, not saved yet', note: null, busy: false, onText: () => {}, onNone: () => {}, onSave: () => {} });
    expect(text(v)).toContain('From the last run, not saved yet');
  });
  it('the view has the box with the current answers, the None known tick and one Save', () => {
    const v = CompetitorsEditorView({ text: 'TEST Rival Realty\ntestrival.example', none: false, note: null, busy: false, onText: () => {}, onNone: () => {}, onSave: () => {} });
    const box = walk(v).find(e => e.type === 'textarea')!;
    expect(box.props.name).toBe('competitors'); expect(box.props.value).toBe('TEST Rival Realty\ntestrival.example');
    expect(walk(v).filter(e => e.type === 'input' && e.props.name === 'noCompetitors')).toHaveLength(1);
    const saves = walk(v).filter(e => e.type === 'button' && text(e.props.children) === COMPETITOR_WORDS.save);
    expect(saves).toHaveLength(1);
    expect(text(v)).toContain(COMPETITOR_WORDS.none);
  });
  it('Save sends set_answer { question: competitors, value: [...] } once, a name and a site as two answers', async () => {
    const { api, calls } = fake();
    await saveCompetitors(api, WS, { text: ' TEST Rival Realty \n\ntestrival.example ', none: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.action).toBe('set_answer');
    expect(calls[0]!.args).toMatchObject({ workspace: WS, question: 'competitors', value: ['TEST Rival Realty', 'testrival.example'], source: 'told' });
  });
  it('None known saves the empty list; an empty box without it, or more than 20 lines, sends nothing', async () => {
    const a = fake();
    await saveCompetitors(a.api, WS, { text: 'x', none: true });
    expect(a.calls[0]!.args.value).toEqual([]);
    for (const bad of [{ text: '  ', none: false }, { text: Array.from({ length: 21 }, (_, i) => 'TEST r' + i).join('\n'), none: false }]) {
      const b = fake();
      await expect(saveCompetitors(b.api, WS, bad)).rejects.toBeInstanceOf(FormProblem);
      expect(b.calls).toHaveLength(0);
    }
  });
  it('the box is as tall as its names, a long name counting for the lines it wraps to, and never under three', () => {
    const rows = (t: string) => walk(CompetitorsEditorView({ text: t, none: false, note: null, busy: false, onText: () => {}, onNone: () => {}, onSave: () => {} })).find(e => e.type === 'textarea')!.props.rows;
    expect([rows(''), rows('a.example\nb.example'), rows(Array.from({ length: 12 }, (_, i) => 'r' + i + '.example').join('\n')), rows('a.example\nThe Very Long Named Chimney Sweeping And Fireplace Company Of The Valley\nc.example')]).toEqual([3, 3, 12, 5]);
  });
  it('the live editor draws on the page markup with its box', () => {
    const html = renderToStaticMarkup(createElement('div', null, CompetitorsEditorView({ text: 'a.example', none: false, note: null, busy: false, onText: () => {}, onNone: () => {}, onSave: () => {} })));
    expect(html).toContain('name="competitors"'); expect(html).toContain('a.example');
  });
});
