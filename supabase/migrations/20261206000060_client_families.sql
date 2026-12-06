-- Omnikom Platform: CLIENT-FAMILIES, migration 60 (job J2-FAMILY-TABLE). Additive to migrations 1 to 59: two tables, two functions.
-- A client's score and its 14 data families (the rows of the audit's coverage board), kept for the staff tool.
--  public.client_family  one row per (workspace, family): state, score, what is missing, display words; the newest read of a family wins (read_on, per family).
--  public.client_score   one row per workspace: the client score and the family that breaks it first.
--  service.run_families  the laptop writes (service_role only, like run_document): the worker must hold the run (private.run_mine); every key, id, word and length is checked
--                        before any write and every refusal has a fixed text (no row value is ever in an error).
--  service.client_data   staff only (the check of service.client_board, migration 58): the rows and the score of one client.
-- A removed workspace removes its rows (cascade); a removed run leaves them with run_id null.
set lock_timeout = '5s';

create table public.client_family (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  family text not null check (family in ('demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases')),
  n int not null check (n between 1 and 14),
  state text not null check (state in ('OK', 'GAP', 'NOT COLLECTED', 'NOT BUILT', 'CANNOT CHECK', 'NOT APPLICABLE', 'UNKNOWN')),
  score numeric not null check (score between 0 and 1),
  have int check (have >= 0),
  "of" int check ("of" >= 0),
  missing text check (length(missing) <= 300),
  needs text check (length(needs) <= 300),
  fixed_by text[],
  reading text check (reading = 'national'),
  example text check (length(example) <= 200),
  note text check (length(note) <= 300),
  source text check (length(source) <= 300),
  short text check (length(short) <= 1000),
  detail text check (length(detail) <= 1000),
  run_id uuid references public.audit_runs (id) on delete set null,
  read_on date,
  written_at timestamptz not null default now(),
  primary key (workspace_id, family)
);
alter table public.client_family enable row level security;
create policy client_family_no_read on public.client_family for select to authenticated using (false);   -- T14 wants a select policy on every table; no role has the grant, and this one lets no row through
revoke all on public.client_family from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.client_family to authenticated;   -- the isolation loop of T14 reads every table as a login; the policy lets no row through
create index on public.client_family (run_id);

create table public.client_score (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  pct int not null check (pct between 0 and 100),
  value numeric not null check (value between 0 and 1),
  at_floor int not null check (at_floor >= 0),
  "of" int not null check ("of" >= 0),
  na int not null check (na >= 0),
  first_break text check (first_break in ('demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases')),
  read_on date,
  run_id uuid references public.audit_runs (id) on delete set null,
  written_at timestamptz not null default now()
);
alter table public.client_score enable row level security;
create policy client_score_no_read on public.client_score for select to authenticated using (false);
revoke all on public.client_score from public, anon, authenticated, service_role, omnikom_fn;
grant select on public.client_score to authenticated;
create index on public.client_score (run_id);

-- the laptop writes the rows of one run
create function service.run_families(p_run uuid, p_worker text, p_rows jsonb, p_client jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  w uuid; x jsonb; v jsonb; k text; cap int; ro date; seen text[] := '{}'; i int;
  fam text[] := array['demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases'];
  sts text[] := array['OK', 'GAP', 'NOT COLLECTED', 'NOT BUILT', 'CANNOT CHECK', 'NOT APPLICABLE', 'UNKNOWN'];
begin
  if p_run is null then raise exception 'I-ANSWER families: Give the run these rows belong to.'; end if;
  w := private.run_mine(p_run, p_worker);   -- guard:run_families
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 14 then raise exception 'I-ANSWER families: Send an array of 14 rows at most.'; end if;
  for x in select e from jsonb_array_elements(p_rows) e loop
    if jsonb_typeof(x) is distinct from 'object' then raise exception 'I-ANSWER families: Each row is an object.'; end if;
    if exists (select 1 from jsonb_object_keys(x) o where o <> all (array['family', 'n', 'state', 'score', 'have', 'of', 'missing', 'needs', 'fixedBy', 'reading', 'example', 'note', 'source', 'short', 'detail', 'read_on'])) then   -- keys: the list only
      raise exception 'I-ANSWER families: A row has a key that is not on the list.';
    end if;
    if jsonb_typeof(x -> 'family') is distinct from 'string' or (x ->> 'family') <> all (fam) then raise exception 'I-ANSWER families: A row names a family that is not one of the 14.'; end if;   -- the 14 ids
    if (x ->> 'family') = any (seen) then raise exception 'I-ANSWER families: A family is sent twice.'; end if;
    seen := seen || (x ->> 'family');
    if jsonb_typeof(x -> 'n') is distinct from 'number' or (x ->> 'n') !~ '^[0-9]{1,2}$' or (x ->> 'n')::int not between 1 and 14 then raise exception 'I-ANSWER families: A row number is 1 to 14.'; end if;
    if jsonb_typeof(x -> 'state') is distinct from 'string' or (x ->> 'state') <> all (sts) then raise exception 'I-ANSWER families: A state is not one of the seven words.'; end if;   -- the state words
    if jsonb_typeof(x -> 'score') is distinct from 'number' or (x ->> 'score')::numeric not between 0 and 1 then raise exception 'I-ANSWER families: A score is a number from 0 to 1.'; end if;
    foreach k in array array['have', 'of'] loop
      v := x -> k;
      if v is not null and jsonb_typeof(v) <> 'null' and (jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]{1,9}$') then raise exception 'I-ANSWER families: A count is a whole number, 0 or more.'; end if;
    end loop;
    foreach k in array array['example', 'note', 'source', 'needs', 'missing', 'short', 'detail'] loop
      v := x -> k;
      cap := case when k = 'example' then 200 when k in ('short', 'detail') then 1000 else 300 end;   -- the length caps
      if v is not null and jsonb_typeof(v) <> 'null' and (jsonb_typeof(v) <> 'string' or length(v #>> '{}') > cap) then raise exception 'I-ANSWER families: A text is too long or not text.'; end if;
    end loop;
    v := x -> 'fixedBy';
    if v is not null and jsonb_typeof(v) <> 'null' and (jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 50 or exists (select 1 from jsonb_array_elements(v) a where jsonb_typeof(a) <> 'string' or length(a #>> '{}') > 300)) then raise exception 'I-ANSWER families: fixedBy is a list of texts.'; end if;
    v := x -> 'reading';
    if v is not null and jsonb_typeof(v) <> 'null' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') <> 'national') then raise exception 'I-ANSWER families: reading is empty or national.'; end if;
    ro := null;
    v := x -> 'read_on';
    if v is not null and jsonb_typeof(v) <> 'null' then
      begin
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'x'; end if;
        ro := (v #>> '{}')::date;
      exception when others then raise exception 'I-ANSWER families: read_on is a date, yyyy-mm-dd.';
      end;
    end if;
    insert into public.client_family as f (workspace_id, family, n, state, score, have, "of", missing, needs, fixed_by, reading, example, note, source, short, detail, run_id, read_on, written_at)
    values (w, x ->> 'family', (x ->> 'n')::int, x ->> 'state', (x ->> 'score')::numeric, (x ->> 'have')::int, (x ->> 'of')::int, x ->> 'missing', x ->> 'needs',
            case when jsonb_typeof(x -> 'fixedBy') = 'array' then array(select jsonb_array_elements_text(x -> 'fixedBy')) end, x ->> 'reading', x ->> 'example', x ->> 'note', x ->> 'source', x ->> 'short', x ->> 'detail', p_run, ro, now())
    on conflict (workspace_id, family) do update set n = excluded.n, state = excluded.state, score = excluded.score, have = excluded.have, "of" = excluded."of", missing = excluded.missing, needs = excluded.needs, fixed_by = excluded.fixed_by,
      reading = excluded.reading, example = excluded.example, note = excluded.note, source = excluded.source, short = excluded.short, detail = excluded.detail, run_id = excluded.run_id, read_on = excluded.read_on, written_at = excluded.written_at
    where f.run_id is distinct from excluded.run_id and (f.read_on is null or excluded.read_on >= f.read_on);   -- the newest read wins per family; the same run again changes nothing
  end loop;
  if p_client is not null and jsonb_typeof(p_client) <> 'null' then
    if jsonb_typeof(p_client) <> 'object' or exists (select 1 from jsonb_object_keys(p_client) o where o <> all (array['pct', 'value', 'atFloor', 'of', 'na', 'firstBreak', 'read_at'])) then raise exception 'I-ANSWER families: The client score has a key that is not on the list.'; end if;
    if jsonb_typeof(p_client -> 'pct') is distinct from 'number' or (p_client ->> 'pct') !~ '^[0-9]{1,3}$' or (p_client ->> 'pct')::int > 100 then raise exception 'I-ANSWER families: pct is a whole number from 0 to 100.'; end if;
    if jsonb_typeof(p_client -> 'value') is distinct from 'number' or (p_client ->> 'value')::numeric not between 0 and 1 then raise exception 'I-ANSWER families: value is a number from 0 to 1.'; end if;
    foreach k in array array['atFloor', 'of', 'na'] loop
      v := p_client -> k;
      if jsonb_typeof(v) is distinct from 'number' or (v #>> '{}') !~ '^[0-9]{1,9}$' then raise exception 'I-ANSWER families: atFloor, of and na are whole numbers, 0 or more.'; end if;
    end loop;
    v := p_client -> 'firstBreak';
    if v is not null and jsonb_typeof(v) <> 'null' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') <> all (fam)) then raise exception 'I-ANSWER families: firstBreak is empty or one of the 14.'; end if;
    ro := null;
    v := p_client -> 'read_at';
    if v is not null and jsonb_typeof(v) <> 'null' then
      begin
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'x'; end if;
        ro := (v #>> '{}')::date;
      exception when others then raise exception 'I-ANSWER families: read_at is a date, yyyy-mm-dd.';
      end;
    end if;
    insert into public.client_score as c (workspace_id, pct, value, at_floor, "of", na, first_break, read_on, run_id, written_at)
    values (w, (p_client ->> 'pct')::int, (p_client ->> 'value')::numeric, (p_client ->> 'atFloor')::int, (p_client ->> 'of')::int, (p_client ->> 'na')::int, p_client ->> 'firstBreak', ro, p_run, now())
    on conflict (workspace_id) do update set pct = excluded.pct, value = excluded.value, at_floor = excluded.at_floor, "of" = excluded."of", na = excluded.na, first_break = excluded.first_break, read_on = excluded.read_on, run_id = excluded.run_id, written_at = excluded.written_at
    where c.run_id is distinct from excluded.run_id and (c.read_on is null or excluded.read_on >= c.read_on);   -- the same rule for the client score
  end if;
end $$;
revoke all on function service.run_families(uuid, text, jsonb, jsonb) from public, anon, authenticated, omnikom_fn;
grant execute on function service.run_families(uuid, text, jsonb, jsonb) to service_role;

-- the staff tool reads one client: its rows (by n) and its score (null when none)
create function service.client_data(p_claims jsonb, p_workspace uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid;
begin
  me := service.use_claims(p_claims);
  if not coalesce(exists (select 1 from public.staff s where s.user_id = me) and (select auth.jwt() ->> 'aal') = 'aal2', false) then raise exception 'S-NOT-FOUND: not found'; end if;
  if not coalesce(private.is_staff(), false) then raise exception 'S-NOT-FOUND: not found'; end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('family', f.family, 'n', f.n, 'state', f.state, 'score', f.score, 'have', f.have, 'of', f."of", 'missing', f.missing, 'needs', f.needs, 'fixedBy', to_jsonb(f.fixed_by),
                        'reading', f.reading, 'example', f.example, 'note', f.note, 'source', f.source, 'short', f.short, 'detail', f.detail, 'read_on', f.read_on, 'run_id', f.run_id, 'written_at', f.written_at) order by f.n)
                      from public.client_family f where f.workspace_id = p_workspace), '[]'::jsonb),
    'client', (select jsonb_build_object('pct', c.pct, 'value', c.value, 'atFloor', c.at_floor, 'of', c."of", 'na', c.na, 'firstBreak', c.first_break, 'read_on', c.read_on, 'run_id', c.run_id, 'written_at', c.written_at)
               from public.client_score c where c.workspace_id = p_workspace));
end $$;
revoke all on function service.client_data(jsonb, uuid) from public, anon, authenticated;
grant execute on function service.client_data(jsonb, uuid) to service_role, omnikom_fn;
