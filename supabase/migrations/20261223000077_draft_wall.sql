-- DRAFT-WALL, migration 77: a site whose active contract carries a draft mark is not published (S-DRAFT-PLAN). Tests: T77, "draft77: ...".
-- One rule, private.plan_is_draft, asked at two doors: service.start_publish (the press) and service.export_bundle (the build fetches what it ships; not a preview job).
-- Both are their newest text (migrations 45 and 47) copied whole, plus that one question. A preview, a take-off and a put-back are not changed.
set lock_timeout = '5s';
-- contracts/from-plan.mjs writes site.generatedFrom.draft; the key itself is the mark, whatever its value
create function private.plan_is_draft(p_workspace uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.site_contracts sc where sc.workspace_id = p_workspace and sc.active and (sc.contract -> 'site' -> 'generatedFrom') ? 'draft')
$$;
revoke all on function private.plan_is_draft(uuid) from public, anon, authenticated, service_role, omnikom_fn;

-- service.start_publish (migration 45)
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
  -- migration 77: a plan no person has signed is not published
  if private.plan_is_draft(ws) then raise exception 'S-DRAFT-PLAN: This site''s plan is not signed by a person yet. Sign the plan first.'; end if;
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

-- service.export_bundle (migration 47)
create or replace function service.export_bundle(p_job uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j public.publish_jobs; s public.sites; w public.workspaces;
begin
  select * into j from public.publish_jobs where public.publish_jobs.id = p_job;
  if not found then raise exception 'S-NOT-FOUND: no job'; end if;
  if j.snapshot is null then raise exception 'S-JOB-STATE: snapshot not frozen'; end if;
  select * into s from public.sites where public.sites.id = j.site_id;
  select * into w from public.workspaces where public.workspaces.id = j.workspace_id;
  -- migration 77: the contract may have become a draft after the press. A stable function reads one snapshot, so the rule and the contract below see the same row
  if not j.preview and private.plan_is_draft(j.workspace_id) then raise exception 'S-DRAFT-PLAN: This site''s plan is not signed by a person yet. Sign the plan first.'; end if;
  return jsonb_build_object(
    'schema', 'omnikom-export/1',
    'job', jsonb_build_object('id', j.id, 'site_id', j.site_id, 'workspace_id', j.workspace_id, 'snapshot', j.snapshot, 'created_at', j.created_at, 'preview', j.preview),
    'site', jsonb_build_object('id', s.id, 'deploy_target', s.deploy_target, 'preview_host', s.preview_host, 'domain', s.domain, 'state', s.state),
    'workspace', jsonb_build_object('id', w.id, 'slug', w.slug, 'name', w.name, 'industry', w.industry),
    'contract', (select sc.resolved from public.site_contracts sc where sc.workspace_id = j.workspace_id and sc.active),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'collection', r.collection, 'version', r.version, 'data', r.data, 'at', v.at) order by r.collection, r.id)
                      from service.published_rows(p_job) r join public.content_versions v on v.row_id = r.id and v.n = r.version), '[]'::jsonb),
    'media', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'path', m.path, 'width', m.width, 'height', m.height, 'processed', m.processed,
                      'exif_stripped', m.exif_stripped, 'rights_confirmed', m.rights_confirmed) order by m.created_at, m.id)
                      from public.media m where m.workspace_id = j.workspace_id), '[]'::jsonb),
    'removed', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'collection', g.collection, 'version', g.version, 'data', g.data, 'left_at', g.left_at) order by g.collection, g.id)
                      from service.gone_rows(p_job) g), '[]'::jsonb));
end $$;
