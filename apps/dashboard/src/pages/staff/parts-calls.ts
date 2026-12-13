// The writes of the parts screen, to the staff-beta door (set_part, queue_run, replan, apply_plan; the Apply button uses replan, only a test calls apply_plan); the sender is passed in, so a test needs no network.
import type { PlanEntry, SetPartMode } from './parts-view';

export type Send = (action: string, args: Record<string, unknown>) => Promise<unknown>;

export function partsCalls(workspace: string, send: Send) {
  return {
    setPart: (part: string, mode: SetPartMode, reason?: string) => send('set_part', { workspace, part, mode, reason }),
    queueRun: (kind: 'missing', family?: string) => send('queue_run', family === undefined ? { workspace, kind } : { workspace, kind, family }),
    replan: () => send('replan', { workspace }),
    applyPlan: (parts: PlanEntry[]) => send('apply_plan', { workspace, parts }),
  };
}
