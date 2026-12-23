-- DRAFT-WALL, migration 77: the database refuses to publish a site whose active contract carries a draft mark (S-DRAFT-PLAN). Tests: T77, "draft77: ...".
-- service.start_publish is its newest text (migration 45) copied whole, plus that one check. A preview (service.start_preview), a take-off and a put-back are not changed.
set lock_timeout = '5s';
create or replace function service.start_publish(p_claims jsonb, p_site uuid, p_rows uuid[], p_versions int[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare ws uuid; wst public.workspace_state; me uuid; req jsonb; job uuid; bad int; r record; def jsonb; role public.member_role; staff boolean; leaving uuid[];
begin
  me := service.use_claims(p_claims);
  select s.workspace_id, w.state into ws, wst from public.sites s join public.workspaces w on w.id = s.workspace_id where s.id = p_site;
  if ws is null then raise exception 'S-NOT-FOUND: unknown site'; end if;
  leaving := array(select g.id from public.content_rows g where g.workspace_id = ws and g.published_version is not null and (g.deleted_at is not null or g.off_site_at is not null) and g.id <> all(coalesce(p_rows, '{}')));
  staff := private.is_staff(); role := private.my_role(ws);
  if not staff and role is null then raise exception 'S-NOT-FOUND: not found'; end if;
  if coalesce(array_length(p_rows, 1), 0) = 0 and not (cardinality(leaving) > 0 and coalesce(staff or role = 'owner', false)) then raise exception 'S-NOT-FOUND: no rows'; end if;
  if wst not in ('trial', 'active') then raise exception 'S-WORKSPACE-STATE: a % workspace publishes nothing', wst; end if;
  -- migration 77: a plan no person has signed is not published. contracts/from-plan.mjs writes site.generatedFrom.draft; the key itself is the mark, whatever its value
  if exists (select 1 from public.site_contracts sc where sc.workspace_id = ws and sc.active and (sc.contract -> 'site' -> 'generatedFrom') ? 'draft')
    then raise exception 'S-DRAFT-PLAN: This site''s plan is not signed by a person yet. Sign the plan first.'; end if;
  select count(*) into bad from unnest(p_rows) x(id) where not exists (select 1 from public.content_rows c where c.id = x.id and c.workspace_id = ws and c.deleted_at is null);
  if bad > 0 then raise exception 'S-NOT-FOUND: % row(s) not in this site''s workspace', bad; end if;
  for r in select c.* from public.content_rows c where c.id = any(p_rows) loop
    def := private.collection_def(ws, r.collection);
    if def ->> 'kind' = 'inbox' then raise exception 'S-KIND: inbox rows are not published'; end if;
    if not staff and role = 'member' then
      if coalesce(def -> 'access' ->> 'member', 'none') = 'none' then raise exception 'S-ROLE: members cannot publish %', r.collection; end if;
      if def -> 'access' ->> 'member' = 'own' and not (
           (def ->> 'ownerField' = 'self' and r.id = private.my_team_row(ws))
        or (def ->> 'ownerField' <> 'self' and r.owner_team_row = private.my_team_row(ws))) then
        raise exception 'S-OWN-ONLY: members publish only their own items';
      end if;
    end if;
  end loop;
  -- the versions the publish function validated, one per row (dry run 2, N4): never "whatever is latest now"
  if coalesce(array_length(p_versions, 1), 0) <> array_length(p_rows, 1) then raise exception 'S-NOT-FOUND: one validated version per row'; end if;
  if exists (select 1 from unnest(p_rows, p_versions) x(id, n) where not exists (select 1 from public.content_versions v where v.row_id = x.id and v.n = x.n))
    then raise exception 'S-NOT-FOUND: a pinned version does not exist'; end if;
  select jsonb_object_agg(x.id, x.n) into req from unnest(p_rows, p_versions) x(id, n);
  req := coalesce(req, '{}');
  update public.content_rows set off_site_at = null where id = any(p_rows) and off_site_at is not null;
  insert into public.publish_jobs (workspace_id, site_id, requested_by, rows, requested) values (ws, p_site, me, p_rows || leaving, req) returning id into job;
  insert into public.publish_job_events (job_id, state) values (job, 'queued');
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (ws, me, 'publish-start', job::text, jsonb_build_object('rows', p_rows));
  return job;
end $$;
