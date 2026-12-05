-- Omnikom Platform: RUN-TAKER, migration 58 (piece 58a). Additive to migrations 1 to 57: two enum values, two checks, one private helper pair, one replaced function and seven functions.
-- The laptop takes a queued audit run (job 5b of the internal client dashboard): run_take, run_beat, run_end, run_step, run_document and run_wait are MACHINE functions: service_role only (no p_claims,
-- not open to the function role), each refuses a run whose worker is not p_worker or whose state is not running (S-RUN-STATE), each is idempotent. run_resume is the staff function (migration 57's guard)
-- that puts a run waiting for a person back in the queue. 'blocked' is a state of a step and of a run (a step or an output that could not be made, with its line: not failed, not skipped).
--  run_take    the oldest queued run, set running with the worker, started_at and a heartbeat, in one statement with for update skip locked; null when none. Before it takes, a RUNNING run
--              whose heartbeat is older than 15 minutes is failed with the error 'no heartbeat'; a run waiting for a person is never failed as stale and never taken.
--  run_beat    the heartbeat of a run the worker holds.   run_end   done | blocked | failed (a blocked or failed run carries its error); RETURNS the run's state as text. Two calls change nothing
--              and return the state: after run_wait (worker released) it returns 'waiting_person'; a 'done' over a run in 'waiting_claude' returns 'waiting_claude' ('failed' still fails it).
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
alter type public.step_state add value 'waiting_claude';
alter type public.run_state add value 'waiting_claude';

alter table public.audit_run_steps add constraint audit_run_steps_blocked check (state::text <> 'blocked' or coalesce(length(btrim(detail)) > 0, false)) not valid;
alter table public.audit_run_steps validate constraint audit_run_steps_blocked;
alter table public.audit_runs add constraint audit_runs_error check (state::text not in ('failed', 'blocked') or coalesce(length(btrim(error)) > 0, false)) not valid;
alter table public.audit_runs validate constraint audit_runs_error;

-- 58b: the kind of a run (full, missing or an import of a finished engine run), a step's fresh_until, and the parts' step list; an import has no requester
alter table public.audit_runs add column kind text not null default 'full';
alter table public.audit_runs add constraint audit_runs_kind check (kind in ('full', 'missing', 'import')) not valid;
alter table public.audit_runs validate constraint audit_runs_kind;
alter table public.audit_runs alter column requested_by drop not null;
alter table public.audit_runs add constraint audit_runs_requested check (kind = 'import' or requested_by is not null) not valid;
alter table public.audit_runs validate constraint audit_runs_requested;
alter table public.audit_run_steps add column fresh_until timestamptz;   -- the time after which the data of this step is too old (null = no limit)

-- the steps of each part, as skills/programmatic-enterprise-web-performance/schemas/engine-parts.json lists them (run-local.mjs compares the two, step for step)
create table public.engine_part_steps (
  part public.engine_part not null,
  step text not null check (step ~ '^[a-z][a-z0-9-]{1,39}$'),
  primary key (part, step)
);
alter table public.engine_part_steps enable row level security;
create policy engine_part_steps_staff_read on public.engine_part_steps for select to authenticated using ((select private.is_staff()));
revoke all on public.engine_part_steps from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.engine_part_steps to authenticated;
insert into public.engine_part_steps (part, step) values
  ('demand', 'demand-bing'), ('demand', 'capture-collect'), ('demand', 'collect-demand'), ('demand', 'autocomplete-import'), ('demand', 'phrases'), ('demand', 'phrases-check'), ('demand', 'research'), ('trends', 'capture-collect'), ('trends', 'collect-trends'), ('trends', 'trends-import'), ('serp', 'capture-collect'), ('serp', 'collect-serp'), ('serp', 'research'), ('bing', 'demand-bing'), ('maps', 'city-centres'), ('maps', 'local-grid-plan'), ('maps', 'collect-maps'), ('maps', 'local-grid-import'), ('maps', 'capture-maps'), ('maps', 'local'), ('competitors', 'competitors'), ('competitors', 'rivals'), ('competitors', 'rivals-check'), ('competitors', 'approve-competitors'), ('reviews', 'collect-reviews'), ('reviews', 'reputation-import'), ('ai', 'ai-prompt'), ('ai', 'ai-lock'), ('ai', 'ai-ask'), ('ai', 'ai-count'), ('ai', 'ai-import'), ('ads', 'capture-collect'), ('ads', 'collect-ads'), ('ads', 'ads-import'), ('index', 'capture-collect'), ('index', 'collect-index'), ('index', 'index-import'), ('social', 'capture-collect'), ('social', 'collect-social'), ('social', 'social-import'), ('speed', 'psi'), ('speed', 'crux'), ('authority', 'authority'), ('authority', 'authority-classify'), ('authority', 'authority-vet'), ('site-phrases', 'autocomplete-import'), ('site-checks', 'snapshot'), ('site-checks', 'checker'), ('search-console', 'search-console'), ('listing', 'capture-maps'), ('listing', 'local'), ('anchors', 'authority-anchors'), ('directories', 'capture-directories'), ('directories', 'collect-reviews'), ('forums', 'forums');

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
  select r.workspace_id into w from public.audit_runs r where r.id = p_run and r.worker = p_worker and r.state::text in ('running', 'waiting_claude') for update;
  if not found then raise exception 'S-RUN-STATE: this run is not running under this worker'; end if;
  return w;
end $$;
revoke all on function private.run_mine(uuid, text) from public, anon, authenticated, service_role, omnikom_fn;

-- the one active test (queue_run and run_import): a run of the client that is queued, running, waiting for a person or waiting for Claude
create function private.run_active(p_workspace uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.audit_runs r where r.workspace_id = p_workspace and r.state::text in ('queued', 'running', 'waiting_person', 'waiting_claude'))
$$;
revoke all on function private.run_active(uuid) from public, anon, authenticated, service_role, omnikom_fn;

-- queue_run (migration 57) with a kind: the old signature is dropped (one queue_run only); the position comes from the shared function (T57's queue_run tests are the proof)
drop function service.queue_run(jsonb, uuid, public.audit_type);
create function service.queue_run(p_claims jsonb, p_workspace uuid, p_audit_type public.audit_type default 'one', p_kind text default 'full') returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; v_id uuid; v_pos jsonb;
begin
  me := private.staff_guard(p_claims);   -- guard:queue_run
  if p_kind is null or p_kind not in ('full', 'missing') then raise exception 'I-ANSWER kind: Use full or missing.'; end if;   -- queue_run kind rule
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if private.run_active(p_workspace) then raise exception 'I-ANSWER run: a run is already active'; end if;
  v_pos := private.run_position(p_workspace);
  begin
    insert into public.audit_runs (workspace_id, audit_type, kind, position, requested_by) values (p_workspace, p_audit_type, p_kind, v_pos, me) returning id into v_id;
  exception when unique_violation then raise exception 'I-ANSWER run: a run is already active';
  end;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'run-queue', v_id::text, jsonb_build_object('audit_type', p_audit_type, 'kind', p_kind));
  return v_id;
end $$;
revoke all on function service.queue_run(jsonb, uuid, public.audit_type, text) from public, anon, authenticated;
grant execute on function service.queue_run(jsonb, uuid, public.audit_type, text) to service_role, omnikom_fn;

create function service.run_take(p_worker text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;
  perform private.run_sweep();   -- run_take sweep
  update public.audit_runs r set state = 'running', worker = p_worker, started_at = coalesce(r.started_at, now()), heartbeat_at = now()
   where r.id = (select q.id from public.audit_runs q where q.state = 'queued' order by q.created_at, q.id limit 1 for update skip locked)
  returning jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'slug', (select w.slug from public.workspaces w where w.id = r.workspace_id), 'position', r.position, 'kind', r.kind) into v_out;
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

create function service.run_end(p_run uuid, p_worker text, p_state text, p_error text default null) returns text language plpgsql security definer set search_path = '' as $$
declare r public.audit_runs%rowtype; v_err text := nullif(btrim(p_error), '');
begin
  if p_state is null or p_state not in ('done', 'blocked', 'failed') then raise exception 'I-ANSWER state: Use done, blocked or failed.'; end if;
  select * into r from public.audit_runs x where x.id = p_run for update;
  if found and r.state::text = 'waiting_person' and r.worker is null then return 'waiting_person'; end if;   -- run_end after run_wait: the run waits for a person, nothing changes
  if not found or r.worker is distinct from p_worker then raise exception 'S-RUN-STATE: this run is not held by this worker'; end if;
  if r.state::text = 'waiting_claude' and p_state = 'done' then return 'waiting_claude'; end if;   -- run_end over waiting_claude: a step waits for Claude, the run is not done
  if r.state::text = p_state then return p_state; end if;   -- the same end again: nothing to do
  if r.state::text not in ('running', 'waiting_claude') then raise exception 'S-RUN-STATE: this run is not running'; end if;
  if p_state <> 'done' and v_err is null then raise exception 'I-ANSWER error: A blocked or failed run needs its error line.'; end if;   -- run_end error rule
  update public.audit_runs x set state = p_state::public.run_state, error = case when p_state = 'done' then null else v_err end, finished_at = now() where x.id = p_run;
  return p_state;
end $$;
revoke all on function service.run_end(uuid, text, text, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_end(uuid, text, text, text) to service_role;

create function service.run_step(p_run uuid, p_worker text, p_step text, p_station text, p_part public.engine_part, p_state public.step_state, p_skip_reason text, p_started timestamptz, p_ended timestamptz, p_detail text, p_fresh_until timestamptz default null, p_documents jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare w uuid; v_prev text; v_docs jsonb := coalesce(p_documents, '[]'::jsonb); e jsonb; v_bad boolean; v_name text; v_path text; v_body jsonb;
begin
  w := private.run_mine(p_run, p_worker);   -- guard:run_step
  if jsonb_typeof(v_docs) <> 'array' then raise exception 'I-ANSWER documents: Give the documents as a JSON array.'; end if;
  if jsonb_array_length(v_docs) > 0 and p_state::text not in ('done', 'blocked') then raise exception 'I-ANSWER documents: Only a done or blocked step carries documents.'; end if;
  if jsonb_array_length(v_docs) > 200 then raise exception 'I-ANSWER documents: Send at most 200 documents in one call.'; end if;
  select s.state::text into v_prev from public.audit_run_steps s where s.run_id = p_run and s.step = p_step;
  insert into public.audit_run_steps (run_id, workspace_id, step, station, part, state, skip_reason, started_at, finished_at, detail, fresh_until)
  values (p_run, w, p_step, p_station, p_part, p_state, p_skip_reason, p_started, p_ended, p_detail, p_fresh_until)
  on conflict (run_id, step) do update set station = excluded.station, part = excluded.part, state = excluded.state, skip_reason = excluded.skip_reason, started_at = excluded.started_at, finished_at = excluded.finished_at, detail = excluded.detail, fresh_until = excluded.fresh_until;
  if p_state::text = 'waiting_claude' then
    update public.audit_runs r set state = 'waiting_claude' where r.id = p_run;   -- run_step waiting_claude
  elsif v_prev = 'waiting_claude' then
    update public.audit_runs r set state = 'running' where r.id = p_run and r.state::text = 'waiting_claude';   -- run_step back to running
  end if;
  if p_state::text in ('done', 'blocked') then   -- run_step documents: a done or blocked call replaces the step's whole set
    delete from public.audit_documents x where x.run_id = p_run and x.step = p_step;   -- run_step replaces the set
    if (select count(*) - count(distinct (k.value ->> 'kind', coalesce(k.value ->> 'name', ''))) from jsonb_array_elements(v_docs) k where jsonb_typeof(k.value) = 'object') > 0 then raise exception 'I-ANSWER document: A document is named twice in this step.'; end if;
    for e in select k.value from jsonb_array_elements(v_docs) k loop
      v_name := e ->> 'name'; v_path := e ->> 'storage_path'; v_body := case when jsonb_typeof(e -> 'body') = 'null' then null else e -> 'body' end;
      v_bad := jsonb_typeof(e) is distinct from 'object';
      if not v_bad then v_bad := exists (select 1 from jsonb_object_keys(e) q where q not in ('kind', 'name', 'body', 'storage_path', 'sha256')); end if;   -- a scalar has no keys
      if v_bad
         or jsonb_typeof(e -> 'kind') is distinct from 'string' or (e ->> 'kind') !~ '^[a-z][a-z0-9-]{1,39}$'
         or (e ? 'name' and jsonb_typeof(e -> 'name') not in ('string', 'null')) or length(coalesce(v_name, '')) > 300 or coalesce(v_name, '') ~ '[\x01-\x1f\x7f]'
         or (e ? 'storage_path' and jsonb_typeof(e -> 'storage_path') not in ('string', 'null'))
         or (v_body is null and v_path is null)
         or (v_path is not null and (v_path = '' or (e ->> 'sha256') is null))
         or (e ? 'sha256' and jsonb_typeof(e -> 'sha256') not in ('string', 'null'))
         or ((e ->> 'sha256') is not null and (e ->> 'sha256') !~ '^[0-9a-f]{64}$') then
        raise exception 'I-ANSWER document: Each document needs a kind (a-z, 0-9, -; 2 to 40), a name of at most 300 characters, and a body or a storage_path with its sha256.';   -- run_step document rule
      end if;
      if exists (select 1 from public.audit_documents x where x.run_id = p_run and x.kind = e ->> 'kind' and x.name = coalesce(v_name, '')) then raise exception 'I-ANSWER document: This document belongs to another step of this run.'; end if;
      insert into public.audit_documents (run_id, workspace_id, step, kind, name, body, storage_path, sha256) values (p_run, w, p_step, e ->> 'kind', coalesce(v_name, ''), v_body, v_path, e ->> 'sha256');
    end loop;
  end if;
end $$;
revoke all on function service.run_step(uuid, text, text, text, public.engine_part, public.step_state, text, timestamptz, timestamptz, text, timestamptz, jsonb) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_step(uuid, text, text, text, public.engine_part, public.step_state, text, timestamptz, timestamptz, text, timestamptz, jsonb) to service_role;

create function service.run_document(p_run uuid, p_worker text, p_kind text, p_name text, p_body jsonb, p_storage_path text, p_sha256 text) returns void language plpgsql security definer set search_path = '' as $$
declare w uuid;
begin
  w := private.run_mine(p_run, p_worker);   -- guard:run_document
  if exists (select 1 from public.audit_documents d where d.run_id = p_run and d.kind = p_kind and d.name = coalesce(p_name, '') and d.step is not null) then raise exception 'I-ANSWER document: This document belongs to a step; send it with that step.'; end if;   -- run_document run-level only
  insert into public.audit_documents (run_id, workspace_id, step, kind, name, body, storage_path, sha256)
  values (p_run, w, null, p_kind, coalesce(p_name, ''), p_body, p_storage_path, p_sha256)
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

-- what the client holds of one part (58b): null when the part is off; else missing (a step with no done row, or only a blocked one), too_old (a step past its fresh_until) or held.
-- A step's row is its newest done or blocked row in any run of the client (a skipped row, such as a held step of a later run, never replaces it).
create function private.part_data(p_workspace uuid, p_part public.engine_part, p_mode public.part_mode) returns text language sql stable security definer set search_path = '' as $$
  select case when p_mode <> 'on' then null else (
    select case
      when count(*) = 0 or bool_or(l.state is distinct from 'done') then 'missing'
      when bool_or(l.fresh_until is not null and l.fresh_until < now()) then 'too_old'
      else 'held'
    end
    from public.engine_part_steps ps
    left join lateral (
      select s.state::text as state, s.fresh_until
      from public.audit_run_steps s join public.audit_runs r on r.id = s.run_id
      where s.workspace_id = p_workspace and s.step = ps.step and s.state::text in ('done', 'blocked')
      order by coalesce(s.finished_at, s.started_at) desc nulls last, r.created_at desc, s.run_id
      limit 1) l on true
    where ps.part = p_part) end
$$;
revoke all on function private.part_data(uuid, public.engine_part, public.part_mode) from public, anon, authenticated, service_role, omnikom_fn;
-- 58b-2b: on a tie of finish times the run created last counts (part_data's order: finish time, then audit_runs.created_at, then run_id).
-- The one stale-run rule (run_take and run_import call it): a run that is running or waiting for Claude and has had no beat for 15 minutes is failed with 'no heartbeat'.
-- A run waiting for a person is never swept; a dead run never blocks the next take or import.
create function private.run_sweep() returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.audit_runs r set state = 'failed', error = 'no heartbeat', finished_at = now()
   where r.state::text in ('running', 'waiting_claude') and coalesce(r.heartbeat_at, r.started_at, r.created_at) < now() - interval '15 minutes';   -- the sweep window
end $$;
revoke all on function private.run_sweep() from public, anon, authenticated, service_role, omnikom_fn;

-- the board (migration 56 again, same signature and grants): every part now carries data (private.part_data)
-- the board: every client (or one), newest first, with its site, parts, answer counts and newest run; a client with nothing is shown
create or replace function service.client_board(p_claims jsonb, p_workspace uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  return jsonb_build_object('clients', coalesce((
    select jsonb_agg(c.j order by c.created_at desc, c.id)
    from (select w.id, w.created_at, jsonb_build_object(
            'id', w.id, 'slug', w.slug, 'name', w.name, 'industry', w.industry, 'created_at', w.created_at,
            'site', (select jsonb_build_object('domain', s.domain, 'state', s.state) from public.sites s where s.workspace_id = w.id order by s.created_at desc, s.id limit 1),
            'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason, 'held_by_manager', e.by_staff is not null or e.mode = 'off_manager', 'data', private.part_data(w.id, e.part, e.mode)) order by e.part)
                               from public.engine_parts e where e.workspace_id = w.id), '[]'::jsonb),
            'answers', jsonb_build_object('count', (select count(*) from public.business_answers a where a.workspace_id = w.id),
                                          'confirmed', (select count(*) from public.business_answers a where a.workspace_id = w.id and a.confirmed_at is not null)),
            'last_run', (select jsonb_build_object('id', r.id, 'state', r.state, 'created_at', r.created_at) from public.audit_runs r where r.workspace_id = w.id order by r.created_at desc, r.id limit 1)) as j
          from public.workspaces w where p_workspace is null or w.id = p_workspace) c), '[]'::jsonb));
end $$;


-- run_import (58b): the laptop writes a finished engine run as a run of kind import, running and held by the worker (the machine functions then fill and end it).
-- Refused when the client has an active run; refused a second time for the same client and start time (S-ALREADY) unless p_again; the lock keeps two imports apart.
create function service.run_import(p_workspace uuid, p_position jsonb, p_started timestamptz, p_worker text, p_again boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;   -- run_import worker rule
  if p_started is null then raise exception 'I-ANSWER started: Give the time the imported run started.'; end if;
  if p_position is null or jsonb_typeof(p_position) is distinct from 'object' then raise exception 'I-ANSWER position: Give the position as a JSON object.'; end if;   -- run_import position rule
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;   -- run_import workspace rule
  perform pg_advisory_xact_lock(hashtext(p_workspace::text), hashtext(p_started::text));   -- run_import lock
  if not coalesce(p_again, false) and exists (select 1 from public.audit_runs r where r.workspace_id = p_workspace and r.kind = 'import' and r.started_at = p_started) then raise exception 'S-ALREADY: this run was imported'; end if;   -- run_import guard
  perform private.run_sweep();   -- run_import sweep
  if private.run_active(p_workspace) then raise exception 'I-ANSWER run: a run is already active'; end if;
  begin
    insert into public.audit_runs (workspace_id, kind, position, state, worker, started_at, heartbeat_at) values (p_workspace, 'import', p_position, 'running', p_worker, p_started, now()) returning id into v_id;
  exception when unique_violation then raise exception 'I-ANSWER run: a run is already active';
  end;
  return v_id;
end $$;
revoke all on function service.run_import(uuid, jsonb, timestamptz, text, boolean) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_import(uuid, jsonb, timestamptz, text, boolean) to service_role;

-- 58b-2a: the documents of a step, the private 'audit' bucket, service.doc_link (contract RUN-TAKER-2, sections 1-5 and 7)
-- audit_documents.step: the step that made the document (null = a run-level document: the audit PDF, the page plan, a log); a step's documents go with the step row
alter table public.audit_documents add column step text;
alter table public.audit_documents add constraint audit_documents_step_fk foreign key (run_id, step) references public.audit_run_steps (run_id, step) on delete cascade not valid;
alter table public.audit_documents validate constraint audit_documents_step_fk;
create index audit_documents_run_step on public.audit_documents (run_id, step);   -- T48 b wants an index leading with the FK's columns; waived L1 (small table, written only by the taker)
-- the bucket for the run's files: private, 50 MiB a file, NO policy for anon or authenticated (staff read through service.doc_link, signed by the function that holds the service key)
insert into storage.buckets (id, name, public, file_size_limit) values ('audit', 'audit', false, 52428800) on conflict (id) do nothing;
create function service.doc_link(p_claims jsonb, p_document uuid) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid; d record; v_prefix text;
begin
  me := private.staff_guard(p_claims);   -- guard:doc_link
  select x.id, x.workspace_id, x.run_id, x.storage_path into d from public.audit_documents x where x.id = p_document;
  if not found or d.storage_path is null then raise exception 'S-NOT-FOUND: not found'; end if;
  v_prefix := d.workspace_id::text || '/' || d.run_id::text || '/';
  if left(d.storage_path, length(v_prefix)) is distinct from v_prefix then raise exception 'S-NOT-FOUND: not found'; end if;   -- doc_link path rule
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (d.workspace_id, me, 'doc-link', d.id::text, jsonb_build_object('path', d.storage_path, 'seconds', 300));   -- doc_link record
  return d.storage_path;
end $$;
revoke all on function service.doc_link(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.doc_link(jsonb, uuid) to service_role, omnikom_fn;
