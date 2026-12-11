// The profile question on the run screen: one row per place. profilePanel is a plain function of its props (a test reads its tree); ProfileConfirm holds the typed links and problems.
import { useState } from 'react';
import { t } from '../../plan';
import { STAFF } from './staff-words';
import { ProfileProblem, linkFor, type PlaceRow, type ProfileAnswer } from './profile-confirm';
import css from './Run.module.css';

export interface PanelProps {
  rows: PlaceRow[]; links: Record<string, string>; problems: Record<string, string>; busy: boolean;
  onLink: (place: string, v: string) => void; onProblem: (place: string, msg: string | null) => void; onSave: (place: string, answer: ProfileAnswer, link: string) => void;
  /** places whose link box was opened by the No (or none-found) button; the box also shows once a link is typed or No is the saved answer */
  open?: Record<string, boolean>; onOpen?: (place: string) => void;
}
const SAID: Record<ProfileAnswer, string> = { yes: t('DP-1.7-14', 'Yes'), no: t('DP-1.7-14', 'No'), none: t('DP-1.7-14', 'Has none') };

/** "name, address": the name is the link to the found profile when it has one; an empty part leaves no comma behind */
function foundParts(f: NonNullable<PlaceRow['found']>) {
  const name = f.link ? <a href={f.link} target="_blank" rel="noreferrer" data-plan="DP-1.7-14">{f.name}</a> : f.name;
  return [name, f.address].filter(Boolean).flatMap((p, i) => (i === 0 ? [<span key={i}>{p}</span>] : [', ', <span key={i}>{p}</span>]));
}

export function profilePanel({ rows, links, problems, busy, onLink, onProblem, onSave, open = {}, onOpen }: PanelProps) {
  const boxShown = (r: PlaceRow) => !!open[r.id] || !!links[r.id] || r.answer === 'no';
  const press = (id: string, answer: ProfileAnswer) => () => {
    if (answer === 'no' && !boxShown(rows.find(r => r.id === id)!)) { onOpen?.(id); return; }
    try { const l = linkFor(answer, links[id] ?? ''); onProblem(id, null); onSave(id, answer, l ?? ''); }
    catch (e) { if (e instanceof ProfileProblem) onProblem(id, e.message); else throw e; }
  };
  return (
    <div className={css.profile} data-confirm-profile="">
      <p data-profile-question="" data-plan="DP-1.7-14">{STAFF.question}</p>
      <ul className={css.list}>
        {rows.map(r => (
          <li key={r.id} className={css.place} data-place={r.id} data-confirmed={r.confirmed ? 'yes' : 'no'}>
            <span className={css.name} data-plan="DP-1.7-14">{r.label}</span>
            <p className={css.muted} data-plan="DP-1.7-14">
              {r.found ? <>{t('DP-1.7-14', 'Found')}: {foundParts(r.found)}</> : t('DP-1.7-14', 'None found')}
            </p>
            {r.found && !r.found.link ? <p className={css.muted} data-no-link="">{STAFF.noLinkReason}</p> : null}
            {r.answer ? <p data-answer={r.answer} data-plan="DP-1.7-14">{r.confirmed ? t('DP-1.7-14', 'Answered') + ': ' + SAID[r.answer] : SAID[r.answer]}</p> : null}
            {r.answer && !r.confirmed ? <p className={css.muted} data-not-confirmed="">{STAFF.notConfirmed}</p> : null}
            {boxShown(r) ? (
              <label className={css.linkField} data-plan="DP-1.7-14">
                <span>{t('DP-1.7-14', 'Link to the right profile (with No)')}</span>
                <input type="url" inputMode="url" value={links[r.id] ?? ''} onChange={e => onLink(r.id, e.target.value)} />
              </label>
            ) : null}
            {problems[r.id] ? <p role="alert" data-plan="DP-1.7-14">{problems[r.id]}</p> : null}
            <div className={css.placeButtons}>
              {r.found?.link ? <button type="button" className={css.answer} aria-pressed={r.answer === 'yes'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'yes')}>{SAID.yes}</button> : null}
              <button type="button" className={css.answer} aria-pressed={r.answer === 'no'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'no')}>{r.found ? SAID.no : STAFF.noneFoundAnswer}</button>
              <button type="button" className={css.answer} aria-pressed={r.answer === 'none'} data-plan="DP-1.7-14" disabled={busy} onClick={press(r.id, 'none')}>{SAID.none}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProfileConfirm({ rows, busy, onSave }: { rows: PlaceRow[]; busy: boolean; onSave: PanelProps['onSave'] }) {
  const [links, setLinks] = useState<Record<string, string>>({}), [open, setOpen] = useState<Record<string, boolean>>({}), [problems, setProblems] = useState<Record<string, string>>({});
  return profilePanel({
    rows, links, problems, busy, open,
    onOpen: id => setOpen(s => ({ ...s, [id]: true })),
    onLink: (id, v) => setLinks(s => ({ ...s, [id]: v })),
    onProblem: (id, m) => setProblems(s => { const n = { ...s }; if (m) n[id] = m; else delete n[id]; return n; }),
    onSave,
  });
}
