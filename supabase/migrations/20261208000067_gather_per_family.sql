-- GATHER-PER-FAMILY: a staff person gathers the missing data of ONE family from its tile.
--  public.audit_runs.family  null, or the one family a missing run is for (one of the 14 ids of public.client_family); only a run of kind missing carries one
--  service.queue_run         dropped and made again with p_family (default null): a family on a full run or an unknown family is refused; the audit row names the family
--  service.run_take          the same body as migration 58, with 'family' beside 'kind' in what the laptop is handed (null for a whole-client run)
set lock_timeout = '5s';
alter table public.audit_runs add column family text;
alter table public.audit_runs add constraint audit_runs_family check (family is null or (kind = 'missing' and family in ('demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases'))) not valid;
alter table public.audit_runs validate constraint audit_runs_family;

drop function service.queue_run(jsonb, uuid, public.audit_type, text);
create function service.queue_run(p_claims jsonb, p_workspace uuid, p_audit_type public.audit_type default 'one', p_kind text default 'full', p_family text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; v_id uuid; v_pos jsonb;
begin
  me := private.staff_guard(p_claims);   -- guard:queue_run
  if p_kind is null or p_kind not in ('full', 'missing') then raise exception 'I-ANSWER kind: Use full or missing.'; end if;   -- queue_run kind rule
  if p_family is not null and (p_kind <> 'missing' or p_family not in ('demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases')) then raise exception 'I-ANSWER family: Give one of the 14 families, and only for a missing run.'; end if;   -- queue_run family rule
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if private.run_active(p_workspace) then raise exception 'I-ANSWER run: a run is already active'; end if;
  v_pos := private.run_position(p_workspace);
  begin
    insert into public.audit_runs (workspace_id, audit_type, kind, family, position, requested_by) values (p_workspace, p_audit_type, p_kind, p_family, v_pos, me) returning id into v_id;
  exception when unique_violation then raise exception 'I-ANSWER run: a run is already active';
  end;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'run-queue', v_id::text, jsonb_build_object('audit_type', p_audit_type, 'kind', p_kind, 'family', p_family));
  return v_id;
end $$;
revoke all on function service.queue_run(jsonb, uuid, public.audit_type, text, text) from public, anon, authenticated;
grant execute on function service.queue_run(jsonb, uuid, public.audit_type, text, text) to service_role, omnikom_fn;

create or replace function service.run_take(p_worker text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;
  perform private.run_sweep();   -- run_take sweep
  update public.audit_runs r set state = 'running', worker = p_worker, started_at = coalesce(r.started_at, now()), heartbeat_at = now()
   where r.id = (select q.id from public.audit_runs q where q.state = 'queued' order by q.created_at, q.id limit 1 for update skip locked)
  returning jsonb_build_object('id', r.id, 'workspace_id', r.workspace_id, 'slug', (select w.slug from public.workspaces w where w.id = r.workspace_id), 'position', r.position, 'kind', r.kind, 'family', r.family) into v_out;
  return v_out;
end $$;
