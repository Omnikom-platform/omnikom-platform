// The three presses of the run screen, to the staff-beta door (queue_run, run_resume, doc_link); the sender is passed in, so a test needs no network.
export type Send = (action: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

/** The approve press: set_answer('approval.<kind>', '', {approved, sha256: the row's stored sha}), then confirm_answer, then run_resume, in that order. A step that fails stops
 *  the chain and throws. A later press of the same approval goes on from the step that failed: the answer row is made once, a step that went through is never sent again. */
export function makeApprover(send: Send, workspace: string) {
  let st = { key: '', answer: null as string | null, confirmed: false, resumed: false, flying: false };
  return async (kind: string, sha: string, run: string): Promise<void> => {
    const key = [run, kind, sha].join('|');
    if (st.key !== key) st = { key, answer: null, confirmed: false, resumed: false, flying: false };
    if (st.flying || st.resumed) return;
    st.flying = true;
    try {
      if (!st.answer) {
        const out = await send('set_answer', { workspace, question: 'approval.' + kind, item: '', value: { approved: true, sha256: sha }, source: 'told' });
        if (typeof out?.id !== 'string') throw new Error('no answer id');
        st.answer = out.id;
      }
      if (!st.confirmed) { await send('confirm_answer', { answer: st.answer }); st.confirmed = true; }
      await send('run_resume', { run });
      st.resumed = true;
    } finally { st.flying = false; }
  };
}

export function runCalls(workspace: string, send: Send) {
  return {
    /** a client that has a run queues kind 'missing': the taker refuses a full run over kept steps */
    queue: (again = false) => send('queue_run', again ? { workspace, kind: 'missing' } : { workspace }),
    resume: (run: string) => send('run_resume', { run }),
    /** the signed link of one file document; an answer without a url is an error */
    fileLink: async (document: string): Promise<string> => {
      const out = await send('doc_link', { document });
      if (typeof out?.url !== 'string') throw new Error('no link');
      return out.url;
    },
  };
}
