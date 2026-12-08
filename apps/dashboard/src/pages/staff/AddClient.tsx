import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { t } from '../../plan';
import { staffBeta } from '../../api';
import type { Answer, Api } from './AddClient.model';
import css from './AddClient.module.css';
import staff from './Staff.module.css';
import { StepBusiness } from './steps/StepBusiness';
import { StepIntake } from './steps/StepIntake';
import { StepLink } from './steps/StepLink';
import { StepPlaces } from './steps/StepPlaces';
import { StepReach } from './steps/StepReach';
import { StepReview } from './steps/StepReview';

const TITLES = [t('DP-1.7-13', 'The business'), t('DP-1.7-13', 'Website'), t('DP-1.7-13', 'Google business profile'), t('DP-1.7-13', 'Where it sells'), t('DP-1.7-13', 'Places'), t('DP-1.7-13', 'About the business'), t('DP-1.7-13', 'Review')];

/** The add-client screen (DP-1.7-13): six steps, one client. Step 1 makes the client; each step after writes its answers. */
export function AddClient({ api = staffBeta as Api }: { api?: Api }) {
  useEffect(() => { document.title = t('DP-1.7-13', 'Add a client'); }, []);
  const [step, setStep] = useState(0);
  const [ws, setWs] = useState('');
  const [biz, setBiz] = useState({ name: '', industry: '' });
  const [answers, setAnswers] = useState<Answer[]>([]);
  const add = (a: Answer) => setAnswers(old => [...old, a]);
  const next = () => setStep(s => s + 1);
  const saved = (a: Answer) => { add(a); next(); };
  const places = answers.filter(a => a.question === 'position.place');
  return (
    <section className={staff.page}>
      <header className={staff.head}>
        <h1 data-plan="DP-1.7-13">Add a client</h1>
        <Link to="/staff" className={staff.link} data-plan="DP-1.7-13">Back to the clients</Link>
      </header>
      <p className={css.steps} data-plan="DP-1.7-13">{`Step ${step + 1} of ${TITLES.length}: ${TITLES[step]}`}</p>
      {step === 0 && <StepBusiness api={api} onMade={(id, name, industry, a) => { setWs(id); setBiz({ name, industry }); setAnswers(a); next(); }} />}
      {step === 1 && <StepLink api={api} ws={ws} question="position.site" step="site" has={t('DP-1.7-13', 'It has a site')} none={t('DP-1.7-13', 'It has no site')} linkLabel={t('DP-1.7-13', 'Does the business have a website?')} onSaved={saved} />}
      {step === 2 && <StepLink api={api} ws={ws} question="position.profile" step="profile" has={t('DP-1.7-13', 'It has a Google business profile')} none={t('DP-1.7-13', 'It has none')} linkLabel={t('DP-1.7-13', 'Does it have a Google business profile?')} onSaved={saved} />}
      {step === 3 && <StepReach api={api} ws={ws} onSaved={saved} />}
      {step === 4 && <StepPlaces api={api} ws={ws} places={places} onSaved={add} onNext={next} />}
      {step === 5 && <StepIntake api={api} ws={ws} onSaved={a => { setAnswers(old => [...old, ...a]); next(); }} />}
      {step === 6 && <StepReview api={api} ws={ws} name={biz.name} industry={biz.industry} answers={answers} onAnswer={a => setAnswers(old => old.map(x => (x.id === a.id ? a : x)))} />}
    </section>
  );
}
