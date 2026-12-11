// The profile question on the run screen: one row per place. profilePanel is a plain function of its props (a test reads its tree); ProfileConfirm holds the typed links and problems.
import { useState } from 'react';
import { t } from '../../plan';
import { PROFILE_TEXT, ProfileProblem, linkFor, type PlaceRow, type ProfileAnswer } from './profile-confirm';
import css from './Run.module.css';

export interface PanelProps {
  rows: PlaceRow[]; links: Record<string, string>; problems: Record<string, string>; busy: boolean;
  onLink: (place: string, v: string) => void; onProblem: (place: string, msg: string | null) => void; onSave: (place: string, answer: ProfileAnswer, link: string) => void;
}
const SAID: Record<ProfileAnswer, string> = { yes: t('DP-1.7-14', 'Yes'), no: t('DP-1.7-14', 'No'), none: t('DP-1.7-14', 'Has none') };

export function profilePanel({ rows, links, problems, busy, onLink, onProblem, onSave }: PanelProps) {
  const press = (id: string, answer: ProfileAnswer) => () => {
    try { const l = linkFor(answer, links[id] ?? ''); onProblem(id, null); onSave(id, answer, l ?? ''); }
    catch (e) { if (e instanceof ProfileProblem) onProblem(id, e.message); else throw e; }
  };
  return (
    <div className={css.profile} data-confirm-profile="">
      <p data-profile-question="" data-plan="DP-1.7-14">{PROFILE_TEXT}</p>
      <ul className={css.list}>
        {rows.map(r => (
          <li key={r.id} className={css.place} data-place={r.id} data-confirmed={r.confirmed ? 'yes' : 'no'}>
            <span className={css.name} data-plan="DP-1.7-14">{r.label}</span>
            <p className={css.muted} data-plan="DP-1.7-14">
              {r.found ? t('DP-1.7-14', 'Found') + ': ' + [r.found.name, r.found.address, r.found.link].filter(Boolean).join(', ') : t('DP-1.7-14', 'None found')}
            </p>
            {r.answer ? <p data-answer={r.answer} data-plan="DP-1.7-14">{(r.confirmed ? t('DP-1.7-14', 'Answered') : t('DP-1.7-14', 'Not confirmed yet')) + ': ' + SAID[r.answer]}</p> : null}
            <label className={css.linkField} data-plan="DP-1.7-14">
              <span>{t('DP-1.7-14', 'Link to the right profile (with No)')}</span>
              <input type="url" inputMode="url" value={links[r.id] ?? ''} onChange={e => onLink(r.id, e.target.value)} />
            </label>
            {problems[r.id] ? <p role="alert" data-plan="DP-1.7-14">{problems[r.id]}</p> : null}
            <div className={css.placeButtons}>
              {r.found?.link ? <button type="button" className={css.answer} aria-pressed={r.answer === 'yes'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'yes')}>{SAID.yes}</button> : null}
              <button type="button" className={css.answer} aria-pressed={r.answer === 'no'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'no')}>{SAID.no}</button>
              <button type="button" className={css.answer} aria-pressed={r.answer === 'none'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'none')}>{SAID.none}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProfileConfirm({ rows, busy, onSave }: { rows: PlaceRow[]; busy: boolean; onSave: PanelProps['onSave'] }) {
  const [links, setLinks] = useState<Record<string, string>>({}), [problems, setProblems] = useState<Record<string, string>>({});
  return profilePanel({
    rows, links, problems, busy,
    onLink: (id, v) => setLinks(s => ({ ...s, [id]: v })),
    onProblem: (id, m) => setProblems(s => { const n = { ...s }; if (m) n[id] = m; else delete n[id]; return n; }),
    onSave,
  });
}
