-- PARTS-LISTS-TRUTH: engine_part_steps follows engine-parts.json again (57 rows with 64's listing step). directories and site-checks list the local step; site-phrases lists no step (only the board measures it).
-- A part with no step has no data word: private.part_data answers null for it (the staff screen shows "Measured by the board").
delete from public.engine_part_steps where part = 'site-phrases' and step = 'autocomplete-import';
insert into public.engine_part_steps (part, step) values ('directories', 'local'), ('site-checks', 'local');

-- what the client holds of one part (65): null when the part is off or no step serves it; else missing (a step with no done row, or only a blocked one), too_old (a step past its fresh_until) or held.
create or replace function private.part_data(p_workspace uuid, p_part public.engine_part, p_mode public.part_mode) returns text language sql stable security definer set search_path = '' as $$
  select case when p_mode <> 'on' then null else (
    select case
      when count(*) = 0 then null
      when bool_or(l.state is distinct from 'done') then 'missing'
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
