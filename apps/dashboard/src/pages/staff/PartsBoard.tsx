// The staff parts board (BETA 6b part 1): the parts of one client as the board answers them, drawn from props. A part the client's own
// answers switched off is a pill (no switch); every other part has a switch and a reason field. It reads and writes nothing itself:
// the page (part 2) passes the board and the two calls. DP-1.7-01 to DP-1.7-06; the rules and the words are in parts-view.ts.
import { useRef, useState } from 'react';
import css from './Parts.module.css';
import { WORDS, applyAll, flipPart, partView, canGather, makeGatherer, type ActiveRun, type BoardPart, type ClientBoard, type PlanEntry, type QueueRun, type SetPart } from './parts-view';

export interface PartsBoardViewProps {
  parts: BoardPart[];
  drafts: Record<string, string>;
  notices: Record<string, string>;
  note: string | null;
  onDraft: (part: string, text: string) => void;
  onFlip: (part: string) => void;
  onApply: () => void;
  activeRun?: ActiveRun | null;
  gatherNote?: string | null;
  onGather?: () => void;
}

/** The drawing: a plain function of its props, so a test can read its tree. */
export function PartsBoardView({ parts, drafts, notices, note, onDraft, onFlip, onApply, activeRun = null, gatherNote = null, onGather }: PartsBoardViewProps) {
  const gather = canGather(parts, activeRun);
  return (
    <section className={css.board}>
      <h2 data-plan="DP-1.7-01">{WORDS.heading}</h2>
      {parts.length === 0 ? <p data-plan="DP-1.7-04">{WORDS.gatherNoParts}</p> : <ul className={css.list}>
        {parts.map(p => {
          const v = partView(p);
          return (
            <li key={p.part} className={css.line} data-part={p.part} data-kind={v.kind}>
              <span className={css.name}>{p.part}</span>
              {v.kind === 'pill' ? (
                <span className={css.pill} data-pill="">
                  <span data-plan="DP-1.7-02">{v.label}</span>
                  <span className={css.pillReason} data-plan="DP-1.7-03">{v.reason}</span>
                </span>
              ) : (
                <span className={css.state}>
                  <span data-plan="DP-1.7-02">{v.label}</span>
                  {v.reason ? <span className={css.muted}>{v.reason}</span> : null}
                </span>
              )}
              {v.data ? <span className={css.muted} data-plan="DP-1.7-04">{v.data}</span> : null}
              {v.kind === 'pill' ? null : (
                <span className={css.control}>
                  <label className={css.reasonField}>
                    <span>{WORDS.reason}</span>
                    <input
                      type="text"
                      className={css.reason}
                      maxLength={200}
                      value={drafts[p.part] ?? ''}
                      data-plan="DP-1.7-05"
                      onChange={e => onDraft(p.part, e.target.value)}
                    />
                  </label>
                  <button type="button" className={css.flip} aria-pressed={p.mode === 'on'} data-held={p.held_by_manager} data-plan="DP-1.7-05" onClick={() => onFlip(p.part)}>
                    {p.mode === 'on' ? WORDS.turnOff : WORDS.turnOn}
                  </button>
                </span>
              )}
              {notices[p.part] ? <p className={css.notice} role="alert" data-plan="DP-1.7-05">{notices[p.part]}</p> : null}
            </li>
          );
        })}
      </ul>}
      <div className={css.apply}>
        <button type="button" className={css.gatherButton} disabled={!gather.ok} data-plan="DP-1.7-04" onClick={() => onGather?.()}>{WORDS.gather}</button>
        {!gather.ok && parts.length > 0 ? <p data-plan="DP-1.7-04">{gather.reason}</p> : null}
        {gatherNote ? <p role="status" data-plan="DP-1.7-04">{gatherNote}</p> : null}
        <button type="button" className={css.applyButton} data-plan="DP-1.7-06" onClick={onApply}>{WORDS.apply}</button>
        {note ? <p role="status" data-plan="DP-1.7-06">{note}</p> : null}
      </div>
    </section>
  );
}

export interface PartsBoardProps {
  board: ClientBoard;
  setPart: SetPart;
  applyPlan: (list: PlanEntry[]) => Promise<unknown>;
  queueRun: QueueRun;
  activeRun?: ActiveRun | null;
}

/** The board of the first client of the answer (the page asks client_board for one client). */
export function PartsBoard({ board, setPart, applyPlan, queueRun, activeRun = null }: PartsBoardProps) {
  const parts = board.clients[0]?.parts ?? [];
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const flip = async (part: string) => {
    const p = parts.find(x => x.part === part);
    if (!p) return;
    const r = await flipPart(p, drafts[part] ?? '', setPart);
    setNotices(n => { const next = { ...n }; if (r.ok) delete next[part]; else next[part] = r.notice; return next; });
    if (r.ok) setDrafts(d => ({ ...d, [part]: '' }));
  };
  const [gatherNote, setGatherNote] = useState<string | null>(null);
  const flight = useRef(false);   // one ref for the life of the board: a re-draw never resets it
  const apply = async () => setNote((await applyAll(parts, applyPlan)).notice);
  return (
    <PartsBoardView
      parts={parts}
      drafts={drafts}
      notices={notices}
      note={note}
      onDraft={(part, text) => setDrafts(d => ({ ...d, [part]: text }))}
      onFlip={part => { void flip(part); }}
      onApply={() => { void apply(); }}
      activeRun={activeRun}
      gatherNote={gatherNote}
      onGather={() => { void makeGatherer(queueRun, flight)(parts, activeRun).then(r => setGatherNote(r.notice)); }}
    />
  );
}
