import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { FormProblem, type Api } from './AddClient.model';
import { KIND_OPTIONS, GOALS, LAUNCH, EMPTY_INTAKE, intakeAnswers, saveIntake, type IntakeForm } from './intake.model';

const WS = '11111111-1111-1111-1111-111111111111';
const REPO = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const GOOD: IntakeForm = { kind: 'local-service', offer: ' Doors ', audience: 'Households', goals: ['leads', 'calls'], competitors: 'a.example\n\n b.example ', noCompetitors: false, constraints: '', noConstraints: true, searchConsole: 'no', launchState: 'planned' };
function fake() {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const api: Api = async (action, args = {}) => { calls.push({ action, args }); return { id: 'a-' + calls.length }; };
  return { api, calls };
}

describe('intake questions: the kind options follow the packs', () => {
  const dir = resolve(REPO, 'skills/programmatic-enterprise-web-performance/rules/industries');
  // the general file is where a kind with no file of its own ends up: it is no kind, so neither the list nor migration 68 holds it
  const packs = readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'general.json').map(f => f.slice(0, -5)).sort();
  it('the options are the pack files plus local-service', () => {
    expect(KIND_OPTIONS.map(o => o.value).sort()).toEqual([...packs, 'local-service'].sort());
  });
  it('the pack list in migration 68 equals the pack files plus local-service (parity)', () => {
    const sql = readFileSync(resolve(REPO, 'supabase/migrations/20261208000068_intake_questions.sql'), 'utf8');
    const m = /private\.intake_packs\(\) returns text\[\][^]*?select array\[([^\]]*)\]/.exec(sql);
    expect(m, 'the pack list is in migration 68').not.toBeNull();
    const inSql = [...(m![1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1]).sort();
    expect(inSql).toEqual([...packs, 'local-service'].sort());
  });
  it('goals and launch options are the values of profile-inputs.json', () => {
    const rows = readFileSync(resolve(REPO, 'skills/programmatic-enterprise-web-performance/schemas/profile-inputs.json'), 'utf8').split('\n').filter(l => l.startsWith('{"id"')).map(l => JSON.parse(l.replace(/,$/, '')) as { id: string; values?: string[] });
    expect(GOALS.map(g => g.value)).toEqual(rows.find(r => r.id === 'goals')!.values);
    expect(LAUNCH.map(g => g.value)).toEqual(rows.find(r => r.id === 'launchState')!.values);
  });
});

describe('intake questions: what is saved', () => {
  it('a good form is 8 set_answer calls with the exact keys and shapes, item left out, by_step intake', async () => {
    const { api, calls } = fake();
    const out = await saveIntake(api, WS, GOOD);
    expect(out).toHaveLength(8);
    expect(calls.every(c => c.action === 'set_answer')).toBe(true);
    expect(Object.fromEntries(calls.map(c => [c.args.question, c.args.value]))).toEqual({
      kind: 'local-service', offer: 'Doors', audience: 'Households', goals: ['leads', 'calls'], competitors: ['a.example', 'b.example'],
      'brand.constraints': [], 'existing.searchConsole': false, launchState: 'planned',
    });
    for (const c of calls) { expect(c.args).not.toHaveProperty('item'); expect(c.args.source).toBe('told'); expect(c.args.by_step).toBe('intake'); }
  });
  it('"none" saves [] for competitors and for brand limits', () => {
    const a = intakeAnswers({ ...GOOD, competitors: '', noCompetitors: true, constraints: 'x', noConstraints: true });
    expect(a.find(x => x.question === 'competitors')!.value).toEqual([]);
    expect(a.find(x => x.question === 'brand.constraints')!.value).toEqual([]);
  });
  it('a plain name and a site are two competitor answers, the name kept as typed (HEAD 05:46, E)', () => {
    const a = intakeAnswers({ ...GOOD, competitors: ' TEST Rival Realty \n\ntestrival.example ' });
    expect(a.find(x => x.question === 'competitors')!.value).toEqual(['TEST Rival Realty', 'testrival.example']);
  });
  it('a yes is true', () => { expect(intakeAnswers({ ...GOOD, searchConsole: 'yes' }).find(x => x.question === 'existing.searchConsole')!.value).toBe(true); });
  it('a wrong form is refused before any call', async () => {
    const bad: Partial<IntakeForm>[] = [{ kind: 'plumber' }, { kind: '' }, { offer: '  ' }, { audience: '' }, { goals: [] }, { goals: ['fame'] }, { competitors: '', noCompetitors: false }, { constraints: '', noConstraints: false }, { searchConsole: '' }, { launchState: 'soon' }];
    for (const b of bad) {
      const { api, calls } = fake();
      await expect(saveIntake(api, WS, { ...GOOD, ...b }), JSON.stringify(b)).rejects.toBeInstanceOf(FormProblem);
      expect(calls).toHaveLength(0);
    }
  });
  it('the empty form is not savable', () => { expect(() => intakeAnswers(EMPTY_INTAKE)).toThrow(FormProblem); });
});
