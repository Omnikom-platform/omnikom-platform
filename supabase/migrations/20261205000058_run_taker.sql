-- Omnikom Platform: RUN-TAKER, migration 58 (piece 58a). Additive to migrations 1 to 57: two enum values, two checks, one private helper pair, one replaced function and seven functions.
-- The laptop takes a queued audit run (job 5b of the internal client dashboard): run_take, run_beat, run_end, run_step, run_document and run_wait are MACHINE functions: service_role only (no p_claims,
-- not open to the function role), each refuses a run whose worker is not p_worker or whose state is not running (S-RUN-STATE), each is idempotent. run_resume is the staff function (migration 57's guard)
-- that puts a run waiting for a person back in the queue. 'blocked' is a state of a step and of a run (a step or an output that could not be made, with its line: not failed, not skipped).
--  run_take    the oldest queued run, set running with the worker, started_at and a heartbeat, in one statement with for update skip locked; null when none. Before it takes, a RUNNING run
--              whose heartbeat is older than 15 minutes is failed with the error 'no heartbeat'; a run waiting for a person is never failed as stale and never taken.
--  run_beat    the heartbeat of a run the worker holds.   run_end   done | blocked | failed (a blocked or failed run carries its error).
--  run_step    the upsert of one step row (workspace from the run).   run_document   the upsert of one document (workspace from the run).
--  run_wait    the step and the run wait for a person (the run's waiting_for is the need), the worker is released.
--  run_resume  staff: refuse unless the run waits for a person; re-freeze the position from the current answers and parts (private.run_position, the function queue_run uses too);
--              queue it again, clear waiting_for and worker, put the waiting steps back to pending; one audit_log row.
-- Both appliers run a file with psql -f and no transaction (apply.mjs, run-local.mjs), so each add value commits by itself; no statement outside a function body uses 'blocked' as an enum value
-- (the two checks compare the state as text), so a runner that wraps the file in one transaction would still apply it.
-- The two checks are added NOT VALID and then validated (migration-lint L2: the validation does not hold the write lock).
-- Tests: tenancy.test.sql T58 and the mutants "beta58: ..." in supabase/tests/run-local.mjs (--only "beta58").
set lock_timeout = '5s';

alter type public.step_state add value 'blocked';
alter type public.run_state add value 'blocked';

alter table public.audit_run_steps add constraint audit_run_steps_blocked check (state::text <> 'blocked' or coalesce(length(btrim(detail)) > 0, false)) not valid;
alter table public.audit_run_steps validate constraint audit_run_steps_blocked;
alter table public.audit_runs add constraint audit_runs_error check (state::text not in ('failed', 'blocked') or coalesce(length(btrim(error)) > 0, false)) not valid;
alter table public.audit_runs validate constraint audit_runs_error;

-- the frozen position of a client now: its answers and its part modes (the one place; queue_run and run_resume both read it)
create function private.run_position(p_workspace uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'answers', coalesce((select jsonb_agg(jsonb_build_object('question', a.question, 'item', a.item, 'value', a.value, 'source', a.source) order by a.question, a.item) from public.business_answers a where a.workspace_id = p_workspace), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason) order by e.part) from public.engine_parts e where e.workspace_id = p_workspace), '[]'::jsonb))
$$;
revoke all on function private.run_position(uuid) from public, anon, authenticated, service_role, omnikom_fn;

-- the one worker check of the machine functions: the run is running and held by this worker (locked for the caller's transaction); answers the run's workspace
create function private.run_mine(p_run uuid, p_worker text) returns uuid language plpgsql security definer set search_path = '' as $$
declare w uuid;
begin
  select r.workspace_id into w from public.audit_runs r where r.id = p_run and r.worker = p_worker and r.state = 'running' for update;
  if not found then raise exception 'S-RUN-STATE: this run is not running under this worker'; end if;
  return w;
end $$;
revoke all on function private.run_mine(uuid, text) from public, anon, authenticated, service_role, omnikom_fn;

-- queue_run (migration 57) again, the same signature and grants; only the position now comes from the shared function (T57's queue_run tests are the proof)
create or replace function service.queue_run(p_claims jsonb, p_workspace uuid, p_audit_type public.audit_type default 'one') returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; v_id uuid; v_pos jsonb;
begin
  me := private.staff_guard(p_claims);   -- guard:queue_run
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if exists (select 1 from public.audit_runs r where r.workspace_id = p_workspace and r.state in ('queued', 'running', 'waiting_person')) then raise exception 'I-ANSWER run: a run is already active'; end if;
  v_pos := private.run_position(p_workspace);
  begin
    insert into public.audit_runs (workspace_id, audit_type, position, requested_by) values (p_workspace, p_audit_type, v_pos, me) returning id into v_id;
  exception when unique_violation then raise exception 'I-ANSWER run: a run is already active';
  end;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'run-queue', v_id::text, jsonb_build_object('audit_type', p_audit_type));
  return v_id;
end $$;

create function service.run_take(p_worker text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;
  update public.audit_runs r set state = 'failed', error = 'no heartbeat', finished_at = now() where r.state = 'running' and coalesce(r.heartbeat_at, r.started_at, r.created_at) < now() - interval '15 minutes';
  update public.audit_runs r set state = 'running', worker = p_worker, started_at = coalesce(r.started_at, now()), heartbeat_at = now()
   where r.id = (select q.id from public.audit_runs q where q.state = 'queued' order by q.created_at, q.id limit 1 for update skip locked)
  returning jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'slug', (select w.slug from public.workspaces w where w.id = r.workspace_id), 'position', r.position) into v_out;
  return v_out;
end $$;
revoke all on function service.run_take(text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_take(text) to service_role;

create function service.run_beat(p_run uuid, p_worker text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.run_mine(p_run, p_worker);   -- guard:run_beat
  update public.audit_runs r set heartbeat_at = now() where r.id = p_run;
end $$;
revoke all on function service.run_beat(uuid, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_beat(uuid, text) to service_role;

create function service.run_end(p_run uuid, p_worker text, p_state text, p_error text default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.audit_runs%rowtype; v_err text := nullif(btrim(p_error), '');
begin
  if p_state is null or p_state not in ('done', 'blocked', 'failed') then raise exception 'I-ANSWER state: Use done, blocked or failed.'; end if;
  select * into r from public.audit_runs x where x.id = p_run for update;
  if not found or r.worker is distinct from p_worker then raise exception 'S-RUN-STATE: this run is not held by this worker'; end if;
  if r.state::text = p_state then return; end if;   -- the same end again: nothing to do
  if r.state::text <> 'running' then raise exception 'S-RUN-STATE: this run is not running'; end if;
  if p_state <> 'done' and v_err is null then raise exception 'I-ANSWER error: A blocked or failed run needs its error line.'; end if;   -- run_end error rule
  update public.audit_runs x set state = p_state::public.run_state, error = case when p_state = 'done' then null else v_err end, finished_at = now() where x.id = p_run;
end $$;
revoke all on function service.run_end(uuid, text, text, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_end(uuid, text, text, text) to service_role;

create function service.run_step(p_run uuid, p_worker text, p_step text, p_station text, p_part public.engine_part, p_state public.step_state, p_skip_reason text, p_started timestamptz, p_ended timestamptz, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
declare w uuid;
begin
  w := private.run_mine(p_run, p_worker);   -- guard:run_step
  insert into public.audit_run_steps (run_id, workspace_id, step, station, part, state, skip_reason, started_at, finished_at, detail)
  values (p_run, w, p_step, p_station, p_part, p_state, p_skip_reason, p_started, p_ended, p_detail)
  on conflict (run_id, step) do update set station = excluded.station, part = excluded.part, state = excluded.state, skip_reason = excluded.skip_reason, started_at = excluded.started_at, finished_at = excluded.finished_at, detail = excluded.detail;
end $$;
revoke all on function service.run_step(uuid, text, text, text, public.engine_part, public.step_state, text, timestamptz, timestamptz, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_step(uuid, text, text, text, public.engine_part, public.step_state, text, timestamptz, timestamptz, text) to service_role;

create function service.run_document(p_run uuid, p_worker text, p_kind text, p_name text, p_body jsonb, p_storage_path text, p_sha256 text) returns void language plpgsql security definer set search_path = '' as $$
declare w uuid;
begin
  w := private.run_mine(p_run, p_worker);   -- guard:run_document
  insert into public.audit_documents (run_id, workspace_id, kind, name, body, storage_path, sha256)
  values (p_run, w, p_kind, coalesce(p_name, ''), p_body, p_storage_path, p_sha256)
  on conflict (run_id, kind, name) do update set body = excluded.body, storage_path = excluded.storage_path, sha256 = excluded.sha256;
end $$;
revoke all on function service.run_document(uuid, text, text, text, jsonb, text, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_document(uuid, text, text, text, jsonb, text, text) to service_role;

create function service.run_wait(p_run uuid, p_worker text, p_step text, p_need text) returns void language plpgsql security definer set search_path = '' as $$
declare v_need text := btrim(coalesce(p_need, ''));
begin
  if length(v_need) not between 3 and 300 then raise exception 'I-ANSWER need: Give the need in 3 to 300 characters.'; end if;
  if exists (select 1 from public.audit_runs r where r.id = p_run and r.state::text = 'waiting_person' and r.waiting_for = v_need) then return; end if;   -- the same wait again: the worker is already released
  perform private.run_mine(p_run, p_worker);   -- guard:run_wait
  update public.audit_run_steps s set state = 'waiting_person' where s.run_id = p_run and s.step = p_step;
  if not found then raise exception 'I-ANSWER step: This run has no such step.'; end if;
  update public.audit_runs r set state = 'waiting_person', waiting_for = v_need, worker = null where r.id = p_run;
end $$;
revoke all on function service.run_wait(uuid, text, text, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_wait(uuid, text, text, text) to service_role;

create function service.run_resume(p_claims jsonb, p_run uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid; r public.audit_runs%rowtype;
begin
  me := private.staff_guard(p_claims);   -- guard:run_resume
  select * into r from public.audit_runs x where x.id = p_run for update;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  if r.state::text <> 'waiting_person' then raise exception 'I-ANSWER run: The run is not waiting for a person.'; end if;
  update public.audit_runs x set position = private.run_position(x.workspace_id), state = 'queued', waiting_for = null, worker = null where x.id = p_run;
  update public.audit_run_steps s set state = 'pending' where s.run_id = p_run and s.state = 'waiting_person';
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (r.workspace_id, me, 'run-resume', p_run::text, jsonb_build_object('waiting_for', r.waiting_for));
end $$;
revoke all on function service.run_resume(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.run_resume(jsonb, uuid) to service_role, omnikom_fn;
