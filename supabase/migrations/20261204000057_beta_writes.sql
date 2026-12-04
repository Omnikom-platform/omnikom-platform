-- Omnikom Platform: BETA-TABLES job, migration 57 (builder B). Additive to migrations 1 to 56: adds one private helper and five service functions; no table, no policy and no
-- existing function changes. The tables are migration 56's (engine_parts, business_answers, audit_runs, audit_run_steps, audit_documents); this file is their staff-side writes.
-- Every function: staff with MFA (aal2) inside an open window (private.is_staff(), migration 43), else 'S-NOT-FOUND: not found', and one audit_log row per write.
--  set_answer      one row per (workspace, question, item); a changed value clears the confirmation.
--  confirm_answer  a staff login confirms an answer; the source stays as it was.
--  set_part        a manager switches a part on or off with a reason of 3 to 200 characters, or hands it back to the plan ('auto').
--  apply_plan      writes AUDIT's plan() to the parts a manager has not switched (by_staff null); a manager's row is never touched.
--  queue_run       one active run a client; its position freezes the answers and the part modes as they are at that moment.
-- Tests: tenancy.test.sql T57 and the mutants "beta57: ..." in supabase/tests/run-local.mjs (--only "beta57").
set lock_timeout = '5s';

-- the one staff check of this file (the form of service.staff_open, migration 43): claims, staff row with aal2, and the open window
create function private.staff_guard(p_claims jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  return me;
end $$;
revoke all on function private.staff_guard(jsonb) from public, anon, authenticated, service_role, omnikom_fn;

create function service.set_answer(p_claims jsonb, p_workspace uuid, p_question text, p_item text, p_value jsonb, p_source public.answer_source, p_evidence text default null, p_by_step text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; cur record; v_id uuid; v_clear boolean;
begin
  me := private.staff_guard(p_claims);   -- guard:set_answer
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  select a.id, a.value into cur from public.business_answers a where a.workspace_id = p_workspace and a.question = p_question and a.item = coalesce(p_item, '') for update;
  v_clear := found and cur.value is distinct from p_value;
  if found then
    update public.business_answers a set value = p_value, source = p_source, evidence = p_evidence, by_staff = case when p_by_step is null then me end, by_step = p_by_step, at = now(),
      confirmed_by = case when v_clear then null else a.confirmed_by end, confirmed_at = case when v_clear then null else a.confirmed_at end
     where a.id = cur.id returning a.id into v_id;
  else
    insert into public.business_answers (workspace_id, question, item, value, source, evidence, by_staff, by_step)
    values (p_workspace, p_question, coalesce(p_item, ''), p_value, p_source, p_evidence, case when p_by_step is null then me end, p_by_step) returning id into v_id;
  end if;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'answer-set', v_id::text, jsonb_build_object('question', p_question, 'item', coalesce(p_item, ''), 'source', p_source, 'by_step', p_by_step, 'cleared', v_clear));
  return v_id;
end $$;
revoke all on function service.set_answer(jsonb, uuid, text, text, jsonb, public.answer_source, text, text) from public, anon, authenticated;
grant execute on function service.set_answer(jsonb, uuid, text, text, jsonb, public.answer_source, text, text) to service_role, omnikom_fn;

create function service.confirm_answer(p_claims jsonb, p_answer uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid; ws uuid;
begin
  me := private.staff_guard(p_claims);   -- guard:confirm_answer
  select a.workspace_id into ws from public.business_answers a where a.id = p_answer for update;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  update public.business_answers a set confirmed_by = me, confirmed_at = now() where a.id = p_answer;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (ws, me, 'answer-confirm', p_answer::text, '{}'::jsonb);
end $$;
revoke all on function service.confirm_answer(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.confirm_answer(jsonb, uuid) to service_role, omnikom_fn;

create function service.set_part(p_claims jsonb, p_workspace uuid, p_part public.engine_part, p_mode text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid; why text := nullif(btrim(p_reason), '');
begin
  me := private.staff_guard(p_claims);   -- guard:set_part
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if p_mode is null or p_mode not in ('on', 'off', 'auto') then raise exception 'I-ANSWER mode: Use on, off or auto.'; end if;
  if p_mode in ('on', 'off') and (why is null or length(why) not between 3 and 200) then raise exception 'I-ANSWER reason: Give a reason of 3 to 200 characters.'; end if;
  insert into public.engine_parts (workspace_id, part, mode, reason, by_staff, at)
  values (p_workspace, p_part, case p_mode when 'off' then 'off_manager'::public.part_mode else 'on'::public.part_mode end, case when p_mode = 'auto' then null else why end, case when p_mode = 'auto' then null else me end, now())
  on conflict (workspace_id, part) do update set mode = excluded.mode, reason = excluded.reason, by_staff = excluded.by_staff, at = excluded.at;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'part-set', p_part::text, jsonb_build_object('mode', p_mode, 'reason', why));
end $$;
revoke all on function service.set_part(jsonb, uuid, public.engine_part, text, text) from public, anon, authenticated;
grant execute on function service.set_part(jsonb, uuid, public.engine_part, text, text) to service_role, omnikom_fn;

create function service.apply_plan(p_claims jsonb, p_workspace uuid, p_parts jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare me uuid; n int;
begin
  me := private.staff_guard(p_claims);   -- guard:apply_plan
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' then raise exception 'I-ANSWER parts: Give the plan as a list.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_parts) as t(part text, mode text, reason text)
              where t.part is null or t.part <> all (select e::text from unnest(enum_range(null::public.engine_part)) e)
                 or t.mode is null or t.mode not in ('on', 'off')
                 or (t.mode = 'off' and (t.reason is null or t.reason !~ '^[a-z][a-z0-9-]{1,39}$'))) then
    raise exception 'I-ANSWER parts: Each entry needs a part, a mode of on or off, and for off a rule id.';
  end if;
  with x as (select t.part::public.engine_part as part, case when t.mode = 'off' then 'off_criteria'::public.part_mode else 'on'::public.part_mode end as nm, case when t.mode = 'off' then t.reason end as nr
               from jsonb_to_recordset(p_parts) as t(part text, mode text, reason text)),
       u as (update public.engine_parts e set mode = x.nm, reason = x.nr, at = now() from x
              where e.workspace_id = p_workspace and e.part = x.part and e.by_staff is null and (e.mode is distinct from x.nm or e.reason is distinct from x.nr) returning 1)
  select count(*) into n from u;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'plan-apply', p_workspace::text, jsonb_build_object('changed', n, 'entries', jsonb_array_length(p_parts)));
  return n;
end $$;
revoke all on function service.apply_plan(jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function service.apply_plan(jsonb, uuid, jsonb) to service_role, omnikom_fn;

create function service.queue_run(p_claims jsonb, p_workspace uuid, p_audit_type public.audit_type default 'one') returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; v_id uuid; v_pos jsonb;
begin
  me := private.staff_guard(p_claims);   -- guard:queue_run
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if exists (select 1 from public.audit_runs r where r.workspace_id = p_workspace and r.state in ('queued', 'running', 'waiting_person')) then raise exception 'I-ANSWER run: a run is already active'; end if;
  v_pos := jsonb_build_object(
    'answers', coalesce((select jsonb_agg(jsonb_build_object('question', a.question, 'item', a.item, 'value', a.value, 'source', a.source) order by a.question, a.item) from public.business_answers a where a.workspace_id = p_workspace), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason) order by e.part) from public.engine_parts e where e.workspace_id = p_workspace), '[]'::jsonb));
  begin
    insert into public.audit_runs (workspace_id, audit_type, position, requested_by) values (p_workspace, p_audit_type, v_pos, me) returning id into v_id;
  exception when unique_violation then raise exception 'I-ANSWER run: a run is already active';
  end;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'run-queue', v_id::text, jsonb_build_object('audit_type', p_audit_type));
  return v_id;
end $$;
revoke all on function service.queue_run(jsonb, uuid, public.audit_type) from public, anon, authenticated;
grant execute on function service.queue_run(jsonb, uuid, public.audit_type) to service_role, omnikom_fn;
