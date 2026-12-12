-- FINISH-LINK-COUNT: the board says, per client, the first question of the add that has no answer, so the Finish adding link needs no count.
--  private.add_questions     the one list of the add, in the wizard's order: the site, the profile, the reach, a place, then the 8 intake questions (a test holds it equal to ADD_QUESTIONS in AddClient.model.ts)
--  service.client_board      migration 66 again (same signature, same wall, same grants), plus next_question: the first question of the list with no row in business_answers, null when every one has a row
-- Nothing else changes: the same rows, the same order.

create function private.add_questions() returns text[] language sql immutable set search_path = '' as $$
  select array['position.site', 'position.profile', 'position.reach', 'position.place', 'kind', 'offer', 'audience', 'goals', 'competitors', 'brand.constraints', 'existing.searchConsole', 'launchState']
$$;
revoke all on function private.add_questions() from public, anon, authenticated, service_role, omnikom_fn;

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
            'pct', cs.pct, 'first_break', cs.first_break,
            'site', (select jsonb_build_object('domain', s.domain, 'state', s.state) from public.sites s where s.workspace_id = w.id order by s.created_at desc, s.id limit 1),
            'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason, 'held_by_manager', e.by_staff is not null or e.mode = 'off_manager', 'data', private.part_data(w.id, e.part, e.mode)) order by e.part)
                               from public.engine_parts e where e.workspace_id = w.id), '[]'::jsonb),
            'next_question', (select q from unnest(private.add_questions()) with ordinality u(q, n) where not exists (select 1 from public.business_answers a where a.workspace_id = w.id and a.question = u.q) order by n limit 1),
            'answers', jsonb_build_object('count', (select count(*) from public.business_answers a where a.workspace_id = w.id),
                                          'confirmed', (select count(*) from public.business_answers a where a.workspace_id = w.id and a.confirmed_at is not null)),
            'last_run', (select jsonb_build_object('id', r.id, 'state', r.state, 'created_at', r.created_at) from public.audit_runs r where r.workspace_id = w.id order by r.created_at desc, r.id limit 1)) as j
          from public.workspaces w
          left join public.client_score cs on cs.workspace_id = w.id
          where p_workspace is null or w.id = p_workspace) c), '[]'::jsonb));
end $$;
