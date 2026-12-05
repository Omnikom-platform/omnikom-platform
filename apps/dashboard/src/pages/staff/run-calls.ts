// The three presses of the run screen, to the staff-beta door (queue_run, run_resume, doc_link); the sender is passed in, so a test needs no network.
export type Send = (action: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

export function runCalls(workspace: string, send: Send) {
  return {
    queue: () => send('queue_run', { workspace }),
    resume: (run: string) => send('run_resume', { run }),
    /** the signed link of one file document; an answer without a url is an error */
    fileLink: async (document: string): Promise<string> => {
      const out = await send('doc_link', { document });
      if (typeof out?.url !== 'string') throw new Error('no link');
      return out.url;
    },
  };
}
