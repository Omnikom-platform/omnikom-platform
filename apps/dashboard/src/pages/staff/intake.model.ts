import { t } from '../../plan';
import { FormProblem, setAnswer, type Answer, type Api } from './AddClient.model';
import { GENERAL, INDUSTRIES } from './industries';

// The intake questions: the 8 answers the run's intake reads. Keys and shapes are those of migration 68 (service.set_answer) and schemas/profile-inputs.json.
const words = (v: string) => { const w = v.replace(/-/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };

/** One pack of rules/industries per file, then local-service (migration 68 holds the same list; a test keeps the two equal). The general file is no kind of business. */
export const KIND_OPTIONS: { value: string; label: string }[] = [...INDUSTRIES.filter(o => o.value !== GENERAL), { value: 'local-service', label: words('local-service') }];
export const GOALS = [
  { value: 'leads', label: t('DP-1.7-13', 'Leads') }, { value: 'calls', label: t('DP-1.7-13', 'Calls') },
  { value: 'bookings', label: t('DP-1.7-13', 'Bookings') }, { value: 'sales', label: t('DP-1.7-13', 'Sales') },
];
export const LAUNCH = [
  { value: 'live', label: t('DP-1.7-13', 'Live') }, { value: 'preview', label: t('DP-1.7-13', 'A preview copy') }, { value: 'planned', label: t('DP-1.7-13', 'Only planned') },
];

export type IntakeForm = {
  kind: string; offer: string; audience: string; goals: string[];
  competitors: string; noCompetitors: boolean; constraints: string; noConstraints: boolean;
  searchConsole: '' | 'yes' | 'no'; launchState: string;
};
export const EMPTY_INTAKE: IntakeForm = { kind: '', offer: '', audience: '', goals: [], competitors: '', noCompetitors: false, constraints: '', noConstraints: false, searchConsole: '', launchState: '' };

const line = (v: string) => v.trim();
const lines = (v: string) => v.split('\n').map(line).filter(Boolean);
const need = (ok: boolean, say: string) => { if (!ok) throw new FormProblem(say); };

/** The competitors answer of a form: one name or one site per line, kept as typed (migration 68 accepts any text of 1 to 253 characters); "none known" is the empty list. */
export function competitorList(f: Pick<IntakeForm, 'competitors' | 'noCompetitors'>): string[] {
  const comp = f.noCompetitors ? [] : lines(f.competitors);
  need(f.noCompetitors || comp.length > 0, t('DP-1.7-13', 'List the competitors, or tick that none are known.'));
  need(comp.length <= 20 && comp.every(c => c.length <= 253), t('DP-1.7-13', 'Give up to 20 competitors, one per line.'));
  return comp;
}

/** The 8 answers of a form, in the shapes the database takes; a wrong form throws and nothing is sent. "None" is the empty list. */
export function intakeAnswers(f: IntakeForm): { question: string; value: unknown }[] {
  need(KIND_OPTIONS.some(o => o.value === f.kind), t('DP-1.7-13', 'Pick the kind of business.'));
  need(line(f.offer).length >= 1 && line(f.offer).length <= 300, t('DP-1.7-13', 'Say what it sells, in one line of up to 300 characters.'));
  need(line(f.audience).length >= 1 && line(f.audience).length <= 300, t('DP-1.7-13', 'Say who it is for, in one line of up to 300 characters.'));
  need(f.goals.length > 0 && f.goals.every(g => GOALS.some(o => o.value === g)), t('DP-1.7-13', 'Pick at least one goal.'));
  const comp = competitorList(f);
  const lim = f.noConstraints ? [] : lines(f.constraints);
  need(f.noConstraints || lim.length > 0, t('DP-1.7-13', 'List the brand limits, or tick that there are none.'));
  need(lim.length <= 20 && lim.every(c => c.length <= 300), t('DP-1.7-13', 'Give up to 20 brand limits, one per line.'));
  need(f.searchConsole !== '', t('DP-1.7-13', 'Say whether we have Search Console access.'));
  need(LAUNCH.some(o => o.value === f.launchState), t('DP-1.7-13', 'Say whether the site is live, a preview copy or only planned.'));
  return [
    { question: 'kind', value: f.kind }, { question: 'offer', value: line(f.offer) }, { question: 'audience', value: line(f.audience) },
    { question: 'goals', value: GOALS.map(g => g.value).filter(g => f.goals.includes(g)) },
    { question: 'competitors', value: comp }, { question: 'brand.constraints', value: lim },
    { question: 'existing.searchConsole', value: f.searchConsole === 'yes' }, { question: 'launchState', value: f.launchState },
  ];
}

/** Step 6: the 8 answers, one set_answer each, only after the whole form is good. */
export async function saveIntake(api: Api, ws: string, f: IntakeForm): Promise<Answer[]> {
  const out: Answer[] = [];
  for (const a of intakeAnswers(f)) out.push(await setAnswer(api, ws, a.question, a.value, 'intake'));
  return out;
}
