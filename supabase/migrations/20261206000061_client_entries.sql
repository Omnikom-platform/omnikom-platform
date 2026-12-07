-- Omnikom Platform: CLIENT-ENTRIES, migration 61 (job JOB-13B, hand-over B). Additive to migrations 1 to 60: one table, two staff write functions, three helpers,
-- one value check on set_answer and four more keys of service.client_data.
--  public.client_entries  one table for three kinds of fact: deploy (a register line), request (a question to the client) and measure (one read of one source by one method).
--                         A check per kind makes every column of another kind null. Select granted, policy using (false): no login reads a row; the staff tool reads through service.client_data.
--  service.add_entry      staff with MFA; every key, word, date, sha and length is checked before any write; every refusal has a fixed text and no row value in it.
--                         The same fact (fact_sha) is one row: a second call returns the first id with new = false and writes nothing.
--  service.answer_request staff with MFA; a request only.
--  service.set_answer     gains one check: golive.day is a YYYY-MM-DD date, not after today.
--  private.host_norm      the one normal form of a host (the skill's hostOf, plus the trailing dot); schemas/host-norm-cases.json holds its cases.
-- The go-live day is a business_answers row (question 'golive.day'); the site is the row 'position.site' (and sites.domain when set). The start of a read is worked out, never stored.
-- One site: a workspace is one business with one site in the beta. A site change hides the rows of the old host from client_data and deletes none.
set lock_timeout = '5s';

-- the one normal form of a host: lower case; no scheme, user, port, path, query, fragment, leading www. or trailing dot; none, empty or unparseable gives null
create function private.host_norm(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := lower(btrim(coalesce(p, '')));
begin
  if v in ('', 'none') then return null; end if;
  v := regexp_replace(v, '^[a-z][a-z0-9+.-]*://', '');
  v := regexp_replace(v, '[/?#].*$', '');
  v := regexp_replace(v, '^.*@', '');
  v := regexp_replace(v, ':[0-9]*$', '');
  v := regexp_replace(v, '\.+$', '');
  v := regexp_replace(v, '^www\.', '');
  if length(v) > 253 or v !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$' then return null; end if;
  return v;
end $$;
revoke all on function private.host_norm(text) from public, anon, authenticated, service_role, omnikom_fn;

-- a YYYY-MM-DD string that is a real day and not after today, else null
create function private.entry_date(v jsonb) returns date language plpgsql stable set search_path = '' as $$
declare d date;
begin
  if jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  begin d := (v #>> '{}')::date; exception when others then return null; end;
  if d > current_date then return null; end if;
  return d;
end $$;
revoke all on function private.entry_date(jsonb) from public, anon, authenticated, service_role, omnikom_fn;

-- the site of a workspace: the host of its position.site answer, null when there is none or it says none
create function private.entry_site(p_workspace uuid) returns text language sql stable security definer set search_path = '' as $$
  select private.host_norm(case when jsonb_typeof(a.value) = 'string' then a.value #>> '{}' end)
    from public.business_answers a where a.workspace_id = p_workspace and a.question = 'position.site' and a.item = ''
$$;
revoke all on function private.entry_site(uuid) from public, anon, authenticated, service_role, omnikom_fn;

create table public.client_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('deploy', 'request', 'measure')),
  host text check (length(host) <= 253 and host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$'),
  on_date date not null,
  at timestamptz,
  stage text check (stage in ('draft', 'sealed-draft', 'live', 'handed-over')),
  deploy_id text check (length(deploy_id) <= 100),
  project text check (length(project) <= 100),
  deployment text check (length(deployment) <= 100),
  clean_sha256 text check (clean_sha256 ~ '^[0-9a-f]{64}$'),
  signed_sha256 text check (signed_sha256 ~ '^[0-9a-f]{64}$'),
  files int check (files >= 0),
  ask text check (length(ask) <= 500),
  why text check (length(why) <= 500),
  asked_again date[],
  state text check (state in ('open', 'answered', 'dropped')),
  answer text check (length(answer) <= 1000),
  answered_on date,
  source text check (source in ('rankings', 'authority', 'gsc', 'crux', 'conversions', 'citations', 'ai', 'bing', 'index')),
  family text check (family in ('demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases')),
  method text check (length(method) <= 200),
  numbers jsonb check (jsonb_typeof(numbers) = 'object' and length(numbers::text) <= 8192),
  storage_path text check (length(storage_path) <= 500),
  evidence text check (length(evidence) <= 300),
  fact_sha text not null check (fact_sha ~ '^[0-9a-f]{64}$'),
  by_staff uuid references auth.users (id) on delete set null,
  by_step text check (length(by_step) <= 100),
  written_at timestamptz not null default now(),
  constraint client_entries_one_fact unique (workspace_id, fact_sha),
  constraint client_entries_by check (not (by_staff is not null and by_step is not null)),
  constraint client_entries_answered check ((state = 'answered') = (answered_on is not null) or state is null),
  constraint client_entries_deploy check (kind <> 'deploy' or (host is not null and stage is not null and clean_sha256 is not null and signed_sha256 is not null and files is not null
    and ask is null and why is null and asked_again is null and state is null and answer is null and answered_on is null and source is null and family is null and method is null and numbers is null and storage_path is null)),
  constraint client_entries_request check (kind <> 'request' or (ask is not null and why is not null and state is not null and host is null and at is null and stage is null and deploy_id is null and project is null and deployment is null
    and clean_sha256 is null and signed_sha256 is null and files is null and source is null and family is null and method is null and numbers is null and storage_path is null)),
  constraint client_entries_measure check (kind <> 'measure' or (host is not null and source is not null and method is not null and numbers is not null and at is null and stage is null and deploy_id is null and project is null and deployment is null
    and clean_sha256 is null and signed_sha256 is null and files is null and ask is null and why is null and asked_again is null and state is null and answer is null and answered_on is null)),
  -- the pairs of schemas/measure-methods.json (one owner: the skill's A4); T61m holds this list to that file
  constraint client_entries_method check (kind <> 'measure' or (source || '/' || method) = any (array[
    'gsc/gsc-api', 'rankings/gsc-api', 'index/gsc-url-inspection', 'bing/bing-webmaster-api', 'crux/crux-api', 'authority/commoncrawl-graph', 'conversions/analytics-export',
    'ai/gemini-api', 'citations/gemini-api', 'ai/browser-capture', 'citations/browser-capture', 'rankings/browser-serp', 'rankings/maps-viewport']))
);
alter table public.client_entries enable row level security;
create policy client_entries_no_read on public.client_entries for select to authenticated using (false);   -- T14 wants a select policy on every table; no row passes
revoke all on public.client_entries from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.client_entries to authenticated;   -- the isolation loop of T14 reads every table as a login; the policy lets none through
create index client_entries_kind on public.client_entries (workspace_id, kind, on_date desc);
create index client_entries_by_staff on public.client_entries (by_staff);

create function private.entry_write(p_workspace uuid, p_kind text, p_row jsonb, p_by_staff uuid, p_by_step text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  k text; v jsonb; allowed text[]; need text[]; ids text[]; lim int; d date; i jsonb; site text; src text; mth text; fam text; sha text; eid uuid; fresh boolean := false;
  hostpat constant text := '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$';
begin
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if p_kind is null or p_kind <> all (array['deploy', 'request', 'measure']) then raise exception 'I-ANSWER entries: The kind is deploy, request or measure.'; end if;
  if jsonb_typeof(p_row) is distinct from 'object' then raise exception 'I-ANSWER entries: Send the row as one object.'; end if;
  if p_kind = 'deploy' then
    allowed := array['host', 'on_date', 'at', 'stage', 'deploy_id', 'project', 'deployment', 'clean_sha256', 'signed_sha256', 'files', 'evidence', 'by_step'];
    need := array['host', 'on_date', 'stage', 'clean_sha256', 'signed_sha256', 'files'];
    ids := array['host', 'on_date', 'at', 'stage', 'deploy_id', 'project', 'deployment', 'clean_sha256', 'signed_sha256', 'files'];
  elsif p_kind = 'request' then
    allowed := array['on_date', 'ask', 'why', 'asked_again', 'state', 'evidence', 'by_step'];
    need := array['on_date', 'ask', 'why'];
    ids := array['on_date', 'ask'];
  else
    allowed := array['host', 'on_date', 'source', 'family', 'method', 'numbers', 'storage_path', 'evidence', 'by_step'];
    need := array['host', 'on_date', 'source', 'method', 'numbers'];
    ids := array['host', 'on_date', 'source', 'method', 'numbers'];
  end if;
  if p_kind = 'request' and p_row ? 'state' and (p_row -> 'state') is distinct from '"open"'::jsonb then raise exception 'I-ANSWER entries: state is not on its list.'; end if;
  if exists (select 1 from jsonb_object_keys(p_row) o where o <> all (allowed)) then raise exception 'I-ANSWER entries: A key is not on the list for this kind.'; end if;
  foreach k in array need loop
    if not (p_row ? k) then raise exception 'I-ANSWER entries: A key this kind needs is missing.'; end if;
  end loop;
  for k, v in select e.key, e.value from jsonb_each(p_row) e loop
    if k = 'host' then
      if jsonb_typeof(v) is distinct from 'string' or length(v #>> '{}') > 253 or (v #>> '{}') !~ hostpat then raise exception 'I-ANSWER entries: The host is a lower-case host name.'; end if;
    elsif k in ('on_date', 'answered_on') then
      if private.entry_date(v) is null then raise exception 'I-ANSWER entries: A date is YYYY-MM-DD and not after today.'; end if;
    elsif k = 'asked_again' then
      if jsonb_typeof(v) is distinct from 'array' then raise exception 'I-ANSWER entries: A date is YYYY-MM-DD and not after today.'; end if;
      for i in select a from jsonb_array_elements(v) a loop
        if private.entry_date(i) is null then raise exception 'I-ANSWER entries: A date is YYYY-MM-DD and not after today.'; end if;
      end loop;
    elsif k = 'at' then
      if jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'I-ANSWER entries: The time is an ISO time with its zone.'; end if;
      begin perform (v #>> '{}')::timestamptz; exception when others then raise exception 'I-ANSWER entries: The time is an ISO time with its zone.'; end;
    elsif k in ('clean_sha256', 'signed_sha256') then
      if jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') !~ '^[0-9a-f]{64}$' then raise exception 'I-ANSWER entries: A sha256 is 64 lower-case hex characters.'; end if;
    elsif k = 'files' then
      if jsonb_typeof(v) is distinct from 'number' or (v #>> '{}') !~ '^[0-9]{1,9}$' then raise exception 'I-ANSWER entries: files is a whole number, 0 or more.'; end if;
    elsif k = 'stage' then
      if jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') <> all (array['draft', 'sealed-draft', 'live', 'handed-over']) then raise exception 'I-ANSWER entries: stage is not on its list.'; end if;
    elsif k = 'state' then
      if jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') <> 'open' then raise exception 'I-ANSWER entries: state is not on its list.'; end if;
    elsif k = 'family' then
      if jsonb_typeof(v) is distinct from 'string' then raise exception 'I-ANSWER entries: family is not on its list.'; end if;
    elsif k = 'numbers' then
      if jsonb_typeof(v) is distinct from 'object' or length(v::text) > 8192 then raise exception 'I-ANSWER entries: numbers is one object of 8 kB at most.'; end if;
    elsif k in ('source', 'method') then
      if jsonb_typeof(v) is distinct from 'string' then raise exception 'I-ANSWER entries: % is not on its list.', k; end if;
      if k = 'method' and length(v #>> '{}') > 200 then raise exception 'I-ANSWER entries: method is longer than its limit.'; end if;
    else
      lim := case k when 'deploy_id' then 100 when 'project' then 100 when 'deployment' then 100 when 'ask' then 500 when 'why' then 500 when 'answer' then 1000
                    when 'evidence' then 300 when 'storage_path' then 500 when 'by_step' then 100 end;
      if jsonb_typeof(v) is distinct from 'string' then raise exception 'I-ANSWER entries: % is not text.', k; end if;
      if length(v #>> '{}') > lim then raise exception 'I-ANSWER entries: % is longer than its limit.', k; end if;
    end if;
  end loop;
  if p_kind = 'measure' then
    src := p_row ->> 'source'; mth := p_row ->> 'method';
    if src <> all (array['rankings', 'authority', 'gsc', 'crux', 'conversions', 'citations', 'ai', 'bing', 'index']) then raise exception 'I-ANSWER entries: source is not on its list.'; end if;
    if (src || '/' || mth) <> all (array['gsc/gsc-api', 'rankings/gsc-api', 'index/gsc-url-inspection', 'bing/bing-webmaster-api', 'crux/crux-api', 'authority/commoncrawl-graph', 'conversions/analytics-export',
      'ai/gemini-api', 'citations/gemini-api', 'ai/browser-capture', 'citations/browser-capture', 'rankings/browser-serp', 'rankings/maps-viewport']) then raise exception 'I-ANSWER entries: method is not on its list.'; end if;
    fam := case when src = 'rankings' and mth = 'browser-serp' then 'serp' when src = 'rankings' and mth = 'maps-viewport' then 'maps' when src = 'rankings' then null
                when src in ('ai', 'citations') then 'ai' when src = 'crux' then 'speed' when src in ('authority', 'bing', 'index') then src end;
    if p_row ? 'family' and (p_row ->> 'family') is distinct from fam then raise exception 'I-ANSWER entries: family is not on its list.'; end if;
  end if;
  if p_kind in ('deploy', 'measure') then
    site := private.entry_site(p_workspace);
    if site is null then raise exception 'I-ANSWER entries: Set position.site to the live url first; a client with no site has no deploys or reads.'; end if;
    if p_row ->> 'host' <> site
       or (exists (select 1 from public.sites s where s.workspace_id = p_workspace and s.domain is not null)
           and not exists (select 1 from public.sites s where s.workspace_id = p_workspace and s.domain is not null and private.host_norm(s.domain) = p_row ->> 'host')) then
      raise exception 'I-ANSWER entries: The host is not this client''s site.';
    end if;
  end if;
  sha := encode(sha256(convert_to(p_kind || E'\n' || (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p_row) e where e.key = any (ids))::text, 'UTF8')), 'hex');
  select e.id into eid from public.client_entries e where e.workspace_id = p_workspace and e.fact_sha = sha;
  if eid is null then
    insert into public.client_entries (workspace_id, kind, host, on_date, at, stage, deploy_id, project, deployment, clean_sha256, signed_sha256, files, ask, why, asked_again, state, answer, answered_on,
        source, family, method, numbers, storage_path, evidence, fact_sha, by_staff, by_step)
    values (p_workspace, p_kind, p_row ->> 'host', (p_row ->> 'on_date')::date, (p_row ->> 'at')::timestamptz, p_row ->> 'stage', p_row ->> 'deploy_id', p_row ->> 'project', p_row ->> 'deployment',
        p_row ->> 'clean_sha256', p_row ->> 'signed_sha256', (p_row ->> 'files')::int, p_row ->> 'ask', p_row ->> 'why',
        case when p_row ? 'asked_again' then array(select (a #>> '{}')::date from jsonb_array_elements(p_row -> 'asked_again') a) end,
        case when p_kind = 'request' then 'open' end, null, null, p_row ->> 'source', fam, p_row ->> 'method', p_row -> 'numbers', p_row ->> 'storage_path', p_row ->> 'evidence', sha,
        case when coalesce(p_by_step, p_row ->> 'by_step') is null then p_by_staff end, coalesce(p_by_step, p_row ->> 'by_step'))
    on conflict (workspace_id, fact_sha) do nothing returning id into eid;
    fresh := eid is not null;
    if eid is null then select e.id into eid from public.client_entries e where e.workspace_id = p_workspace and e.fact_sha = sha; end if;
  end if;
  return jsonb_build_object('id', eid, 'new', fresh);
end $$;
revoke all on function private.entry_write(uuid, text, jsonb, uuid, text) from public, anon, authenticated, service_role, omnikom_fn;

create function service.add_entry(p_claims jsonb, p_workspace uuid, p_kind text, p_row jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid; r jsonb;
begin
  me := private.staff_guard(p_claims);   -- guard:add_entry
  r := private.entry_write(p_workspace, p_kind, p_row, me, null);
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, me, 'entry-add', r ->> 'id', jsonb_build_object('kind', p_kind, 'id', r -> 'id', 'new', r -> 'new'));
  return r;
end $$;
revoke all on function service.add_entry(jsonb, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function service.add_entry(jsonb, uuid, text, jsonb) to service_role, omnikom_fn;

-- the import step writes one entry as the step 'import:<key>' (no staff id); service_role only
create function service.import_entry(p_workspace uuid, p_kind text, p_row jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := private.entry_write(p_workspace, p_kind, p_row, null, 'import:' || p_key);
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (p_workspace, null, 'entry-import', r ->> 'id', jsonb_build_object('kind', p_kind, 'id', r -> 'id', 'new', r -> 'new', 'key', p_key));
  return r;
end $$;
revoke all on function service.import_entry(uuid, text, jsonb, text) from public, anon, authenticated, omnikom_fn;
grant execute on function service.import_entry(uuid, text, jsonb, text) to service_role;

create function service.answer_request(p_claims jsonb, p_entry uuid, p_state text, p_answer text, p_on date) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid; e record;
begin
  me := private.staff_guard(p_claims);   -- guard:answer_request
  select c.id, c.workspace_id, c.kind into e from public.client_entries c where c.id = p_entry for update;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  if e.kind <> 'request' then raise exception 'I-ANSWER entries: Only a request takes an answer.'; end if;
  if p_state is null or p_state <> all (array['open', 'answered', 'dropped']) then raise exception 'I-ANSWER entries: state is not on its list.'; end if;
  if (p_state = 'answered') is distinct from (p_on is not null) or p_on > current_date then raise exception 'I-ANSWER entries: answered_on is set exactly when the state is answered.'; end if;
  if length(p_answer) > 1000 then raise exception 'I-ANSWER entries: answer is longer than its limit.'; end if;
  update public.client_entries c set state = p_state, answer = p_answer, answered_on = p_on where c.id = p_entry;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (e.workspace_id, me, 'request-answer', p_entry::text, jsonb_build_object('id', p_entry, 'state', p_state));
end $$;
revoke all on function service.answer_request(jsonb, uuid, text, text, date) from public, anon, authenticated;
grant execute on function service.answer_request(jsonb, uuid, text, text, date) to service_role, omnikom_fn;

-- one check more on set_answer (copy of migration 57; guard marker kept)
create or replace function service.set_answer(p_claims jsonb, p_workspace uuid, p_question text, p_item text, p_value jsonb, p_source public.answer_source, p_evidence text default null, p_by_step text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; cur record; v_id uuid; v_clear boolean;
begin
  me := private.staff_guard(p_claims);   -- guard:set_answer
  if not exists (select 1 from public.workspaces w where w.id = p_workspace) then raise exception 'S-NOT-FOUND: not found'; end if;
  if p_question = 'golive.day' and private.entry_date(p_value) is null then raise exception 'I-ANSWER answers: golive.day is a YYYY-MM-DD date, not after today.'; end if;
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

-- the staff tool reads one client: its rows (by n), its score, its go-live day, its deploy register, its requests and its reads
create or replace function service.client_data(p_claims jsonb, p_workspace uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid; site text; gd date;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  site := private.entry_site(p_workspace);
  gd := (select private.entry_date(a.value) from public.business_answers a where a.workspace_id = p_workspace and a.question = 'golive.day' and a.item = '');
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('family', f.family, 'n', f.n, 'state', f.state, 'score', f.score, 'have', f.have, 'of', f."of", 'missing', f.missing, 'needs', f.needs, 'fixedBy', to_jsonb(f.fixed_by),
                        'reading', f.reading, 'example', f.example, 'note', f.note, 'source', f.source, 'short', f.short, 'detail', f.detail, 'read_on', f.read_on, 'run_id', f.run_id, 'written_at', f.written_at) order by f.n)
                      from public.client_family f where f.workspace_id = p_workspace), '[]'::jsonb),
    'client', (select jsonb_build_object('pct', c.pct, 'value', c.value, 'atFloor', c.at_floor, 'of', c."of", 'na', c.na, 'firstBreak', c.first_break, 'read_on', c.read_on, 'run_id', c.run_id, 'written_at', c.written_at)
               from public.client_score c where c.workspace_id = p_workspace),
    'golive', (select jsonb_build_object('day', a.value #>> '{}', 'source', a.source::text, 'evidence', a.evidence, 'by', case when a.by_step is not null then 'step' else 'staff' end, 'confirmed', a.confirmed_at is not null)
               from public.business_answers a where a.workspace_id = p_workspace and a.question = 'golive.day' and a.item = ''),
    'deploys', coalesce((select jsonb_agg(jsonb_build_object('on', d.on_date, 'at', d.at, 'stage', d.stage, 'deploy_id', d.deploy_id, 'project', d.project, 'deployment', d.deployment, 'files', d.files,
                        'clean_sha256', d.clean_sha256, 'signed_sha256', d.signed_sha256) order by d.on_date desc, d.at desc nulls last, d.written_at desc, d.id desc)
                      from (select * from public.client_entries e where e.workspace_id = p_workspace and e.kind = 'deploy' and e.host = site
                             order by e.on_date desc, e.at desc nulls last, e.written_at desc, e.id desc limit 200) d), '[]'::jsonb),
    'deploys_total', (select count(*) from public.client_entries e where e.workspace_id = p_workspace and e.kind = 'deploy' and e.host = site),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'on', r.on_date, 'ask', r.ask, 'why', r.why, 'asked_again', to_jsonb(r.asked_again), 'state', r.state, 'answer', r.answer, 'answered_on', r.answered_on)
                        order by (r.state <> 'open'), r.on_date desc, r.written_at desc, r.id desc)
                      from (select * from public.client_entries e where e.workspace_id = p_workspace and e.kind = 'request'
                             order by (e.state <> 'open'), e.on_date desc, e.written_at desc, e.id desc limit 200) r), '[]'::jsonb),
    'requests_total', (select count(*) from public.client_entries e where e.workspace_id = p_workspace and e.kind = 'request'),
    'measures', coalesce((select jsonb_agg(jsonb_build_object('source', g.source, 'method', g.method, 'family', g.family,
                        'newest', (select jsonb_build_object('on', n.on_date, 'numbers', n.numbers) from public.client_entries n
                                    where n.workspace_id = p_workspace and n.kind = 'measure' and n.host = site and n.source = g.source and n.method = g.method
                                    order by n.on_date desc, n.written_at desc, n.id desc limit 1),
                        'start', (select jsonb_build_object('on', s.on_date, 'numbers', s.numbers) from public.client_entries s
                                   where s.workspace_id = p_workspace and s.kind = 'measure' and s.host = site and s.source = g.source and s.method = g.method and (gd is null or s.on_date <= gd)
                                   order by case when gd is null then null else s.on_date end desc nulls last, case when gd is null then s.on_date end asc, case when gd is null then s.written_at end asc, s.written_at desc, s.id desc limit 1))
                        order by g.source, g.method)
                      from (select distinct e.source, e.method, e.family from public.client_entries e where e.workspace_id = p_workspace and e.kind = 'measure' and e.host = site order by e.source, e.method limit 50) g), '[]'::jsonb));
end $$;
