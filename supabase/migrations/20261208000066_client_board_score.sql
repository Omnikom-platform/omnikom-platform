-- STAFF-SCREENS-BOARD-LAYOUT: the board carries each client's score (migration 58 again, same signature and grants).
-- service.client_board gains pct and first_break from public.client_score (migration 60); a client with no score has both null, never 0.
-- Nothing else changes: the same rows, the same order, the same wall.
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
            'answers', jsonb_build_object('count', (select count(*) from public.business_answers a where a.workspace_id = w.id),
                                          'confirmed', (select count(*) from public.business_answers a where a.workspace_id = w.id and a.confirmed_at is not null)),
            'last_run', (select jsonb_build_object('id', r.id, 'state', r.state, 'created_at', r.created_at) from public.audit_runs r where r.workspace_id = w.id order by r.created_at desc, r.id limit 1)) as j
          from public.workspaces w
          left join public.client_score cs on cs.workspace_id = w.id
          where p_workspace is null or w.id = p_workspace) c), '[]'::jsonb));
end $$;
