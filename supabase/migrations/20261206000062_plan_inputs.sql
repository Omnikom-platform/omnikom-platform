-- Omnikom Platform: PLAN-WRITER-EDGE job, migration 62. Additive to migrations 1 to 61: adds one service function; no table, policy or existing function changes.
-- service.plan_inputs: the two reads of replan (staff-beta/plan.ts) behind the staff guard, because the door runs as omnikom_fn, which reads no table (functions/_shared/db.ts:3-4).
-- It returns only the columns replan reads: answers (question, item, value, source) and parts (part, mode, reason, by_staff). Open to omnikom_fn only.
-- Tests: tenancy.test.sql T62 and the mutants "plan_inputs ..." in supabase/tests/run-local.mjs.
set lock_timeout = '5s';

create function service.plan_inputs(p_claims jsonb, p_workspace uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid;
begin
  me := private.staff_guard(p_claims);   -- guard:plan_inputs
  return jsonb_build_object(
    'answers', coalesce((select jsonb_agg(jsonb_build_object('question', a.question, 'item', a.item, 'value', a.value, 'source', a.source)) from public.business_answers a where a.workspace_id = p_workspace), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('part', p.part, 'mode', p.mode, 'reason', p.reason, 'by_staff', p.by_staff)) from public.engine_parts p where p.workspace_id = p_workspace), '[]'::jsonb));
end $$;
revoke all on function service.plan_inputs(jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function service.plan_inputs(jsonb, uuid) to omnikom_fn;
