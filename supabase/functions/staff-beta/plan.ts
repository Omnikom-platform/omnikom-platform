// The staff door's plan: the rule is lib-position.mjs plan() (one re-export through tools/part-plan/plan.mjs); this file only reads the answers and the parts of a workspace and writes the result with service.apply_plan.
import { planOfAnswers, switchesOfRows, applyListOf } from '../../../tools/part-plan/plan.mjs';
import type { Ctx } from '../_shared/dashboard.ts';
// the one list of parts, imported so the deployed bundle carries it: the rule's own default reads the file from disk, and a deployed bundle holds the imported modules only
import engineParts from '../../../skills/programmatic-enterprise-web-performance/schemas/engine-parts.json' with { type: 'json' };

export { planOfAnswers };

/** a postgres.js client or a transaction of it */
type Q = Ctx['sql'];

/** plan the workspace from its answers and write it; a part a manager holds (by_staff set) is read as a switch and never written. Returns the count of parts changed. */
export async function replan(q: Q, claims: Ctx['jwtClaims'], ws: string): Promise<number> {
  const [{ r }] = await q`select service.plan_inputs(${claims}::jsonb, ${ws}::uuid) as r`;
  const { answers, parts: rows } = r as { answers: Record<string, unknown>[]; parts: Record<string, unknown>[] };
  const list = applyListOf(planOfAnswers(answers, switchesOfRows(rows), engineParts));
  const [{ n }] = await q`select service.apply_plan(${claims}::jsonb, ${ws}::uuid, ${list}::jsonb) as n`;
  return n as number;
}
