-- RESUME-TAKE (2026-12-13): one function claims ONE NAMED run for a worker, so "seo resume" by command holds the run before it writes.
-- Why: run_take claims the oldest queued run of all clients, one at a time (the taker). A resume started by hand with OMNIKOM_RUN_ID and a worker name wrote step rows
-- under a worker the database never gave the run, and every writer call was refused with S-RUN-STATE (run_mine, migration 58).
--  service.run_claim(p_run, p_worker)   'claimed' (a queued run, or one that waits for a person, with no worker: now running under this worker, its waiting steps pending again, one audit row),
--                                       'held' (already running under this worker: the taker's own child), or S-RUN-STATE (any other run). Machine function: service_role only.
create function service.run_claim(p_run uuid, p_worker text) returns text language plpgsql security definer set search_path = '' as $$
declare r public.audit_runs%rowtype;
begin
  if p_worker is null or p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$' then raise exception 'I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.'; end if;
  perform private.run_sweep();   -- run_claim sweep
  select * into r from public.audit_runs x where x.id = p_run for update;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  if r.state::text = 'running' and r.worker = p_worker then return 'held'; end if;   -- run_claim held
  if r.state::text not in ('queued', 'waiting_person') or r.worker is not null then raise exception 'S-RUN-STATE: this run cannot be claimed: it is %', r.state::text; end if;   -- run_claim state wall
  update public.audit_runs x set state = 'running', worker = p_worker, waiting_for = null, started_at = coalesce(x.started_at, now()), heartbeat_at = now() where x.id = p_run;
  update public.audit_run_steps s set state = 'pending' where s.run_id = p_run and s.state = 'waiting_person';   -- run_claim steps
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (r.workspace_id, null, 'run-claim', p_run::text, jsonb_build_object('worker', p_worker, 'from', r.state::text));   -- run_claim audit
  return 'claimed';
end $$;
revoke all on function service.run_claim(uuid, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_claim(uuid, text) to service_role;
