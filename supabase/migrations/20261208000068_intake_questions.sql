-- INTAKE-QUESTIONS: the staff questions hold the intake keys, and the snapshot holds who confirmed each answer and when.
--  private.intake_packs      the one list of business types a client can have: the files of rules/industries plus local-service (a test holds it equal to the folder)
--  private.intake_ok         the shape of the 8 intake answers: kind, offer, audience, goals, competitors, brand.constraints, existing.searchConsole, launchState
--  service.set_answer        the same body as migration 61, plus one check: the 8 keys take their shape, with item ''
--  private.run_position      each answer of the frozen position gains confirmed_by, confirmed_by_name and confirmed_at (null when not confirmed); queue_run and run_resume read it
--  service.run_take          the same body as migration 67, plus the workspace name beside the slug
-- Old snapshots are not touched: a run queued before this migration keeps the answers it was frozen with.

create function private.intake_packs() returns text[] language sql immutable set search_path = '' as $$
  select array['b2b-staffing-service', 'cash-home-buyer', 'editorial-media', 'insurance-agency', 'real-estate-agent', 'local-service']
$$;
revoke all on function private.intake_packs() from public, anon, authenticated, service_role, omnikom_fn;

-- null for a key that is not one of the 8; true or false for the 8
create function private.intake_ok(p_question text, p_value jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case p_question
    when 'kind' then jsonb_typeof(p_value) = 'string' and (p_value #>> '{}') = any (private.intake_packs())
    when 'offer' then jsonb_typeof(p_value) = 'string' and length(btrim(p_value #>> '{}')) between 1 and 300
    when 'audience' then jsonb_typeof(p_value) = 'string' and length(btrim(p_value #>> '{}')) between 1 and 300
    when 'goals' then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) between 1 and 4
      and not exists (select 1 from jsonb_array_elements(p_value) g where jsonb_typeof(g) <> 'string' or (g #>> '{}') <> all (array['leads', 'calls', 'bookings', 'sales']))
      and jsonb_array_length(p_value) = (select count(distinct g #>> '{}') from jsonb_array_elements(p_value) g)
    when 'competitors' then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) <= 20
      and not exists (select 1 from jsonb_array_elements(p_value) c where jsonb_typeof(c) <> 'string' or length(btrim(c #>> '{}')) not between 1 and 253)
    when 'brand.constraints' then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) <= 20
      and not exists (select 1 from jsonb_array_elements(p_value) c where jsonb_typeof(c) <> 'string' or length(btrim(c #>> '{}')) not between 1 and 300)
    when 'existing.searchConsole' then jsonb_typeof(p_value) = 'boolean'
    when 'launchState' then jsonb_typeof(p_value) = 'string' and (p_value #>> '{}') in ('live', 'preview', 'planned')
  end
$$;
revoke all on function private.intake_ok(text, jsonb) from public, anon, authenticated, service_role, omnikom_fn;

-- set_answer (copy of migration 61; guard marker kept) with the intake shape check
create or replace function service.set_answer(p_claims jsonb, p_workspace uuid, p_question text, p_item text, p_value jsonb, p_source public.answer_source, p_evidence text default null, p_by_step text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; cur record; v_id uuid; v_clear boolean;
begin
  me := private.staff_guard(p_claims);   -- guard:set_answer
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if p_question = 'golive.day' and private.entry_date(p_value) is null then raise exception 'I-ANSWER answers: golive.day is a YYYY-MM-DD date, not after today.'; end if;
  if private.intake_ok(p_question, p_value) is not null and coalesce(p_item, '') <> '' then raise exception 'I-ANSWER intake: % takes no item.', p_question; end if;   -- intake item rule
  if private.intake_ok(p_question, p_value) is not null and not private.intake_ok(p_question, p_value) then raise exception 'I-ANSWER intake: % is not in the shape asked for.', p_question; end if;   -- intake shape rule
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

-- the frozen position (migration 58, one place for queue_run and run_resume): each answer now says who confirmed it and when
create or replace function private.run_position(p_workspace uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'answers', coalesce((select jsonb_agg(jsonb_build_object('question', a.question, 'item', a.item, 'value', a.value, 'source', a.source,
        'confirmed_by', a.confirmed_by,
        'confirmed_by_name', (select to_jsonb(s) ->> 'name' from public.staff s where s.user_id = a.confirmed_by),
        'confirmed_at', to_char(a.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by a.question, a.item) from public.business_answers a where a.workspace_id = p_workspace), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason) order by e.part) from public.engine_parts e where e.workspace_id = p_workspace), '[]'::jsonb))
$$;

create or replace function service.run_take(p_worker text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;
  perform private.run_sweep();   -- run_take sweep
  update public.audit_runs r set state = 'running', worker = p_worker, started_at = coalesce(r.started_at, now()), heartbeat_at = now()
   where r.id = (select q.id from public.audit_runs q where q.state = 'queued' order by q.created_at, q.id limit 1 for update skip locked)
  returning jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'slug', (select w.slug from public.workspaces w where w.id = r.workspace_id), 'name', (select w.name from public.workspaces w where w.id = r.workspace_id), 'position', r.position, 'kind', r.kind, 'family', r.family) into v_out;
  return v_out;
end $$;
