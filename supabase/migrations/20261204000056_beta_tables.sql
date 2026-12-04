-- Omnikom Platform: BETA-TABLES A, migration 56. Additive: five tables, six types, five functions (four in service, private.place_ok); no existing table or function changes.
-- The internal clients dashboard (owner 2026-12-04 19:40, 19:42) needs a home for each client before it has a site: its engine parts (with the pill
-- "off by criteria" or "off by the manager"), its answers, its runs, their steps and their results. Reads: staff with MFA inside an open staff_access
-- window (private.is_staff(), migration 43), one select policy a table, no other role reads. Writes: only the service functions below (staff, MFA, open
-- window, one audit_log row each); the audit rows carry no workspace, so a removed TEST client leaves its trace. Rule 12: retention_rules rows for the
-- four growing tables (kept while the client exists, removed with it by on delete cascade, 35 MB as migration 46); engine_parts is bounded (20 rows a client)
-- and is named in T42's bounded list. The engine part names are ONE array literal on the line tagged engine-parts below: the type is built from it, add_client
-- seeds one row per enum value, and AUDIT's test parses that line. Rule ids, stations, steps and document kinds are
-- pattern checks only: AUDIT's files are the one home of those lists. The staff-side writes (answers, parts, queue) are migration 57.
-- Tests: tenancy.test.sql T56 (with T14, T42, T48) and the mutants "beta56: ..." in supabase/tests/run-local.mjs (--only "beta56").
set lock_timeout = '5s';

do $$ declare
  v_parts constant text[] := array['demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases', 'site-checks', 'search-console', 'listing', 'anchors', 'directories', 'forums'];   -- engine-parts:
begin
  execute format('create type public.engine_part as enum (%s)', (select string_agg(quote_literal(p), ', ' order by o) from unnest(v_parts) with ordinality u(p, o)));
end $$;
create type public.part_mode as enum ('on', 'off_criteria', 'off_manager');
create type public.answer_source as enum ('told', 'found-on-them', 'found-in-market', 'default');
create type public.audit_type as enum ('one');
create type public.run_state as enum ('queued', 'running', 'waiting_person', 'done', 'failed', 'cancelled');
create type public.step_state as enum ('pending', 'running', 'done', 'skipped', 'waiting_person', 'failed');

-- a place (question 'position.place'): object; kind branch|served; city; state of two capitals; a branch has an address, a served area has none; profile text
create function private.place_ok(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p is null or jsonb_typeof(p) is distinct from 'object' then return false; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k <> all (array['kind', 'city', 'state', 'address', 'profile'])) then return false; end if;
  if jsonb_typeof(p -> 'kind') is distinct from 'string' or p ->> 'kind' not in ('branch', 'served') then return false; end if;
  if jsonb_typeof(p -> 'city') is distinct from 'string' or length(btrim(p ->> 'city')) not between 1 and 80 then return false; end if;
  if jsonb_typeof(p -> 'state') is distinct from 'string' or p ->> 'state' !~ '^[A-Z]{2}$' then return false; end if;
  if p ->> 'kind' = 'branch' then
    if jsonb_typeof(p -> 'address') is distinct from 'string' or length(btrim(p ->> 'address')) not between 1 and 300 then return false; end if;
  elsif coalesce(jsonb_typeof(p -> 'address'), 'null') <> 'null' then return false;
  end if;
  if jsonb_typeof(p -> 'profile') is distinct from 'string' or length(p ->> 'profile') not between 1 and 500 then return false; end if;
  return true;
end $$;

-- Known and accepted: a staff user who holds a manager switch (by_staff set, mode on) cannot be deleted while the switch stands (the set-null breaks engine_parts_reason; audit_runs.requested_by restricts too)
create table public.engine_parts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  part public.engine_part not null,
  mode public.part_mode not null default 'on',
  reason text,
  by_staff uuid references auth.users(id) on delete set null,   -- null = set by plan()
  at timestamptz not null default now(),
  primary key (workspace_id, part),
  constraint engine_parts_reason check (
    case mode
      when 'on' then (by_staff is null and reason is null) or (by_staff is not null and coalesce(length(btrim(reason)) between 3 and 200, false))
      when 'off_criteria' then by_staff is null and coalesce(reason ~ '^[a-z][a-z0-9-]{1,39}$', false)
      else coalesce(length(btrim(reason)) between 3 and 200, false)
    end)
);
create index engine_parts_by_staff on public.engine_parts (by_staff);
alter table public.engine_parts enable row level security;
create policy engine_parts_staff_read on public.engine_parts for select to authenticated using ((select private.is_staff()));
-- Supabase gives service_role ALL on a new table by default: only the definer functions write these tables (migration 43 says why)
revoke all on public.engine_parts from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.engine_parts to authenticated;

create table public.business_answers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  question text not null check (question ~ '^[a-z][a-zA-Z0-9.-]{0,63}$'),
  item text not null default '',   -- a place's id for question 'position.place', else ''
  value jsonb not null,
  source public.answer_source not null,
  evidence text,
  by_staff uuid references auth.users(id) on delete set null,
  by_step text,
  at timestamptz not null default now(),
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz,
  unique (workspace_id, question, item),
  constraint business_answers_by check (not (by_staff is not null and by_step is not null)),
  constraint business_answers_evidence check (case when source in ('found-on-them', 'found-in-market') then coalesce(length(evidence) between 1 and 500, false) else evidence is null end),
  constraint business_answers_confirmed check (confirmed_at is not null or confirmed_by is null),
  constraint business_answers_place check (case when question = 'position.place' then item ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and private.place_ok(value) else item = '' end)
);
create index business_answers_by_staff on public.business_answers (by_staff);
create index business_answers_confirmed_by on public.business_answers (confirmed_by);
alter table public.business_answers enable row level security;
create policy business_answers_staff_read on public.business_answers for select to authenticated using ((select private.is_staff()));
-- Supabase gives service_role ALL on a new table by default: only the definer functions write these tables (migration 43 says why)
revoke all on public.business_answers from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.business_answers to authenticated;

create table public.audit_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  audit_type public.audit_type not null default 'one',
  position jsonb not null,   -- answers and part modes frozen at queue time
  state public.run_state not null default 'queued',
  waiting_for text,
  requested_by uuid not null references auth.users(id),
  worker text,
  heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  unique (id, workspace_id),   -- a step or a document names its run and that run's workspace together
  constraint audit_runs_waiting check ((state = 'waiting_person') = (waiting_for is not null and length(waiting_for) between 3 and 300))
);
create unique index audit_runs_one_active on public.audit_runs (workspace_id) where state in ('queued', 'running', 'waiting_person');
create index audit_runs_workspace_created on public.audit_runs (workspace_id, created_at desc);
create index audit_runs_requested_by on public.audit_runs (requested_by);
alter table public.audit_runs enable row level security;
create policy audit_runs_staff_read on public.audit_runs for select to authenticated using ((select private.is_staff()));
-- Supabase gives service_role ALL on a new table by default: only the definer functions write these tables (migration 43 says why)
revoke all on public.audit_runs from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.audit_runs to authenticated;

create table public.audit_run_steps (
  run_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  step text not null check (step ~ '^[a-z][a-z0-9-]{1,39}$'),
  station text not null check (station ~ '^[a-z][a-z0-9-]{1,39}$'),
  part public.engine_part,   -- null = an engine step
  state public.step_state not null default 'pending',
  skip_reason text,
  started_at timestamptz,
  finished_at timestamptz,
  detail text check (length(detail) <= 500),
  primary key (run_id, step),
  constraint audit_run_steps_run_workspace_fk foreign key (run_id, workspace_id) references public.audit_runs (id, workspace_id) on delete cascade,
  constraint audit_run_steps_skip check (state <> 'skipped' or (skip_reason is not null and (skip_reason ~ '^[a-z][a-z0-9-]{1,39}$' or length(skip_reason) between 3 and 200)))
);
create index audit_run_steps_workspace_run on public.audit_run_steps (workspace_id, run_id);   -- leads with workspace_id (T14) and serves the (run_id, workspace_id) key (T48 takes either order)
alter table public.audit_run_steps enable row level security;
create policy audit_run_steps_staff_read on public.audit_run_steps for select to authenticated using ((select private.is_staff()));
-- Supabase gives service_role ALL on a new table by default: only the definer functions write these tables (migration 43 says why)
revoke all on public.audit_run_steps from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.audit_run_steps to authenticated;

create table public.audit_documents (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z][a-z0-9-]{1,39}$'),
  name text not null default '',
  body jsonb,
  storage_path text,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (run_id, kind, name),
  constraint audit_documents_run_workspace_fk foreign key (run_id, workspace_id) references public.audit_runs (id, workspace_id) on delete cascade,
  constraint audit_documents_one check (num_nonnulls(body, storage_path) = 1),
  constraint audit_documents_size check (body is null or pg_column_size(body) <= 262144)
);
create index audit_documents_workspace_run on public.audit_documents (workspace_id, run_id);
alter table public.audit_documents enable row level security;
create policy audit_documents_staff_read on public.audit_documents for select to authenticated using ((select private.is_staff()));
-- Supabase gives service_role ALL on a new table by default: only the definer functions write these tables (migration 43 says why)
revoke all on public.audit_documents from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.audit_documents to authenticated;

-- Rule 12 (migration 46's form): the four growing tables keep their rows while the client exists; engine_parts is bounded and is in T42's bounded list
insert into public.retention_rules (table_name, keep_days, set_by, set_on, source, budget_mb) values
  ('business_answers', null, 'head of operations (the owner may revise)', '2026-12-04', 'kept while the client exists; removed with it (on delete cascade, migration 56)', 35),
  ('audit_runs', null, 'head of operations (the owner may revise)', '2026-12-04', 'kept while the client exists; removed with it (on delete cascade, migration 56)', 35),
  ('audit_run_steps', null, 'head of operations (the owner may revise)', '2026-12-04', 'removed with their run (on delete cascade, migration 56)', 35),
  ('audit_documents', null, 'head of operations (the owner may revise)', '2026-12-04', 'removed with their run (on delete cascade, migration 56); large files live in Storage', 35);

-- add a client: the workspace and one engine_parts row per part, all on (the plan switches parts off later, never this function)
create function service.add_client(p_claims jsonb, p_name text, p_industry text, p_slug text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid; v_name text; v_industry text; v_slug text; v_id uuid;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  v_name := btrim(coalesce(p_name, ''));
  v_industry := btrim(coalesce(p_industry, ''));
  if length(v_name) not between 2 and 120 then raise exception 'I-ANSWER name: Give a name of 2 to 120 characters.'; end if;
  if length(v_industry) not between 2 and 60 then raise exception 'I-ANSWER industry: Give an industry of 2 to 60 characters.'; end if;
  v_slug := coalesce(nullif(btrim(p_slug), ''), btrim(left(lower(regexp_replace(v_name, '[^A-Za-z0-9]+', '-', 'g')), 60), '-'));
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'I-ANSWER slug: Use lower-case letters, digits and single hyphens.'; end if;
  if (left(v_slug, 5) = 'test-') <> (left(v_name, 5) = 'TEST ') then raise exception 'I-ANSWER slug: A TEST client has both a name that starts TEST and a slug that starts test-.'; end if;
  if exists (select 1 from public.workspaces w where w.slug = v_slug) then raise exception 'I-ANSWER slug: That slug is taken.'; end if;
  insert into public.workspaces (slug, name, industry) values (v_slug, v_name, v_industry) returning id into v_id;
  insert into public.engine_parts (workspace_id, part) select v_id, p from unnest(enum_range(null::public.engine_part)) p;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (null, me, 'client-add', v_id::text, jsonb_build_object('slug', v_slug, 'name', v_name, 'industry', v_industry));
  return v_id;
end $$;
revoke all on function service.add_client(jsonb, text, text, text) from public, anon, authenticated;
grant execute on function service.add_client(jsonb, text, text, text) to service_role, omnikom_fn;

-- the board: every client (or one), newest first, with its site, parts, answer counts and newest run; a client with nothing is shown
create function service.client_board(p_claims jsonb, p_workspace uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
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
            'parts', coalesce((select jsonb_agg(jsonb_build_object('part', e.part, 'mode', e.mode, 'reason', e.reason, 'held_by_manager', e.by_staff is not null or e.mode = 'off_manager') order by e.part)
                               from public.engine_parts e where e.workspace_id = w.id), '[]'::jsonb),
            'answers', jsonb_build_object('count', (select count(*) from public.business_answers a where a.workspace_id = w.id),
                                          'confirmed', (select count(*) from public.business_answers a where a.workspace_id = w.id and a.confirmed_at is not null)),
            'last_run', (select jsonb_build_object('id', r.id, 'state', r.state, 'created_at', r.created_at) from public.audit_runs r where r.workspace_id = w.id order by r.created_at desc, r.id limit 1)) as j
          from public.workspaces w where p_workspace is null or w.id = p_workspace) c), '[]'::jsonb));
end $$;
revoke all on function service.client_board(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.client_board(jsonb, uuid) to service_role, omnikom_fn;

-- remove a TEST client (slug starts test- AND name starts TEST): the only delete of a client; the cascade takes its parts, answers, runs, steps and documents
create function service.remove_test_client(p_claims jsonb, p_workspace uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid; w public.workspaces%rowtype;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  select * into w from public.workspaces x where x.id = p_workspace;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  if not (left(w.slug, 5) = 'test-' and left(w.name, 5) = 'TEST ') then raise exception 'I-ANSWER client: Only a TEST client is removed here.'; end if;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (null, me, 'client-remove-test', w.id::text, jsonb_build_object('slug', w.slug, 'name', w.name));
  delete from public.workspaces x where x.id = w.id;
end $$;
revoke all on function service.remove_test_client(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.remove_test_client(jsonb, uuid) to service_role, omnikom_fn;

-- close the caller's open windows now (not earlier than one second after each opened): returns how many
create function service.staff_close(p_claims jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare me uuid; n int;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  update public.staff_access a set until = greatest(now(), a.opened_at + interval '1 second') where a.user_id = me and a.until > now();
  get diagnostics n = row_count;
  insert into public.audit_log (workspace_id, actor, action, target, detail) values (null, me, 'staff-access-close', me::text, jsonb_build_object('closed', n));
  return n;
end $$;
revoke all on function service.staff_close(jsonb) from public, anon, authenticated;
grant execute on function service.staff_close(jsonb) to service_role, omnikom_fn;
