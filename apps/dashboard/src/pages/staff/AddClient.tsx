import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { t } from '../../plan';
import { staffBeta } from '../../api';
import { mergeAnswers, reviewRows, type Answer, type Api } from './AddClient.model';
import { AnswerList } from './steps/AnswerList';
import { StartAudit } from './StartAudit';
import css from './AddClient.module.css';
import staff from './Staff.module.css';
import { StepBusiness } from './steps/StepBusiness';
import { StepIntake } from './steps/StepIntake';
import { StepLink } from './steps/StepLink';
import { StepPlaces } from './steps/StepPlaces';
import { StepReach } from './steps/StepReach';
import { StepReview } from './steps/StepReview';

const TITLES = [t('DP-1.7-13', 'The business'), t('DP-1.7-13', 'Website'), t('DP-1.7-13', 'Google business profile'), t('DP-1.7-13', 'Where it sells'), t('DP-1.7-13', 'Places'), t('DP-1.7-13', 'About the business'), t('DP-1.7-13', 'Review')];

/** What an existing client gives the screen (resumeFrom): the wizard opens at its first unanswered step with the answers given. */
export type Resume = { ws: string; biz: { name: string; industry: string }; answers: Answer[]; step: number };

/** The add-client screen (DP-1.7-13): seven steps, one client. Step 1 makes the client; each step after writes its answers. With `resume` the client exists: it opens at the first unanswered step. */
export function AddClient({ api = staffBeta as Api, resume }: { api?: Api; resume?: Resume }) {
  useEffect(() => { document.title = t('DP-1.7-13', 'Add a client'); }, []);
  const [step, setStep] = useState(resume?.step ?? 0);
  const [ws, setWs] = useState(resume?.ws ?? '');
  const [biz, setBiz] = useState(resume?.biz ?? { name: '', industry: '' });
  const [answers, setAnswers] = useState<Answer[]>(resume?.answers ?? []);
  const add = (a: Answer) => setAnswers(old => mergeAnswers(old, [a]));
  const next = () => setStep(s => s + 1);
  const saved = (a: Answer) => { add(a); next(); };
  const places = answers.filter(a => a.question === 'position.place');
  const [more, setMore] = useState(false), short = !resume && !more;   // a new client: the short form (name, web address, one button); the seven steps behind "Add more details"
  return (
    <section className={staff.page}>
      <header className={staff.head}>
        <h1 data-plan="DP-1.7-13">{resume ? `${t('DP-1.7-13', 'Add a client')}: ${resume.biz.name}` : 'Add a client'}</h1>
        <Link to="/staff" className={staff.link} data-plan="DP-1.7-13">Back to the clients</Link>
      </header>
      {short ? <StartAudit api={api} onMore={() => setMore(true)} /> : <p className={css.steps} data-plan="DP-1.7-13">{`Step ${step + 1} of ${TITLES.length}: ${TITLES[step]}`}</p>}
      {resume && step < 6 && answers.length > 0 && (
        <div data-plan="DP-1.7-13">
          <p className={css.steps} data-plan="DP-1.7-13">{t('DP-1.7-13', 'Already given')}</p>
          <AnswerList rows={reviewRows(biz.name, biz.industry, answers)} />
        </div>
      )}
      {step === 0 && !short && <StepBusiness api={api} onMade={(id, name, industry, a) => { setWs(id); setBiz({ name, industry }); setAnswers(a); next(); }} />}
      {step === 1 && <StepLink api={api} ws={ws} question="position.site" step="site" has={t('DP-1.7-13', 'It has a site')} none={t('DP-1.7-13', 'It has no site')} linkLabel={t('DP-1.7-13', 'Does the business have a website?')} onSaved={saved} />}
      {step === 2 && <StepLink api={api} ws={ws} question="position.profile" step="profile" has={t('DP-1.7-13', 'It has a Google business profile')} none={t('DP-1.7-13', 'It has none')} linkLabel={t('DP-1.7-13', 'Does it have a Google business profile?')} urlLabel={t('DP-1.7-13', 'Link (blank if unknown)')} onSaved={saved} />}
      {step === 3 && <StepReach api={api} ws={ws} onSaved={saved} />}
      {step === 4 && <StepPlaces api={api} ws={ws} places={places} onSaved={add} onNext={next} />}
      {step === 5 && <StepIntake api={api} ws={ws} onSaved={a => { setAnswers(old => mergeAnswers(old, a)); next(); }} />}
      {step === 6 && <StepReview api={api} ws={ws} name={biz.name} industry={biz.industry} answers={answers} onAnswer={a => setAnswers(old => old.map(x => (x.id === a.id ? a : x)))} />}
    </section>
  );
}
