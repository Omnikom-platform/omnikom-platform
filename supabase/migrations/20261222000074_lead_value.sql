-- LEAD-VALUE (PLATFORM, 2026-12-22): which page brought a paying client.
--  1. leads keeps the first page of the visit (path only) and one word for where the visitor came from; old leads stay empty ("unknown").
--     After a refusal on the site's cookie banner the word is "visitor-refused" and there is no page (HEAD 2026-12-22 5:58 PM).
--  2. leads keeps the outcome (won or lost) with the won amount. Written only through service.lead_outcome, staff only in the beta; the
--     timeline line says won or lost and never the amount (the client reads the timeline). No column is granted to authenticated for update.
--  3. service.lead_conversions: leads, won leads and won money per first page for one site, staff only, no detail of a single lead.
set lock_timeout = '5s';
alter type public.lead_event_kind add value if not exists 'outcome';

alter table public.leads
  add column first_page text,
  add column source text,
  add column outcome text,
  add column won_amount numeric(12,2),
  add column outcome_at timestamptz;
-- added NOT VALID and then validated (migration-lint L2: the validation does not hold the write lock)
alter table public.leads
  add constraint leads_first_page_path check (first_page is null or (length(first_page) <= 200 and first_page ~ '^/[A-Za-z0-9._~%/-]*$' and first_page !~ '%(25)*40')) not valid,
  add constraint leads_source_word check (source is null or source in ('google', 'bing', 'ai-assistant', 'map', 'ad', 'other-site', 'direct-or-unknown', 'visitor-refused')) not valid,
  add constraint leads_refused_no_page check (source is distinct from 'visitor-refused' or first_page is null) not valid,
  add constraint leads_outcome_word check (outcome is null or outcome in ('won', 'lost')) not valid,
  add constraint leads_won_amount check (won_amount is null or (outcome is not distinct from 'won' and won_amount >= 0)) not valid;
alter table public.leads validate constraint leads_first_page_path;
alter table public.leads validate constraint leads_source_word;
alter table public.leads validate constraint leads_refused_no_page;
alter table public.leads validate constraint leads_outcome_word;
alter table public.leads validate constraint leads_won_amount;

-- capture-lead calls this after the lead is stored (a failure here never loses the lead); it only fills an empty lead,
-- except that a refusal (the same form sent again after "Necessary only") takes away what the first try kept, and stays
create function service.lead_visit(p_lead uuid, p_first_page text, p_source text) returns void
language sql security definer set search_path = '' as $$
  update public.leads set first_page = case when p_source = 'visitor-refused' then null else p_first_page end, source = p_source
    where id = p_lead and (p_source = 'visitor-refused' or (first_page is null and source is null)) $$;

create function service.lead_outcome(p_claims jsonb, p_lead uuid, p_outcome text, p_amount numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid; l public.leads; role public.member_role; actor text;
begin
  me := service.use_claims(p_claims);
  select * into l from public.leads where id = p_lead for update;
  if not found then raise exception 'S-NOT-FOUND: not found'; end if;
  if not private.is_staff() then
    role := private.my_role(l.workspace_id);
    if not coalesce(role = 'owner' or (role = 'member' and l.owner_team_row = private.my_team_row(l.workspace_id)), false) then raise exception 'S-NOT-FOUND: not found'; end if;
    raise exception 'S-ROLE: only Omnikom marks a lead won or lost';
  end if;
  if p_outcome is not null and p_outcome not in ('won', 'lost') then raise exception 'I-ANSWER outcome: Choose won or lost'; end if;
  if p_amount is not null and p_outcome is distinct from 'won' then raise exception 'I-ANSWER won_amount: Only a won lead has an amount'; end if;
  if p_amount < 0 or p_amount >= 10000000000 then raise exception 'I-ANSWER won_amount: The amount must be from 0 to 9999999999'; end if;
  if p_outcome is not distinct from l.outcome and p_amount::numeric(12,2) is not distinct from l.won_amount then return; end if;
  update public.leads set outcome = p_outcome, won_amount = p_amount, outcome_at = case when p_outcome is not null then now() end where id = p_lead;
  actor := private.actor_kind(p_claims);
  insert into public.lead_events (lead_id, workspace_id, kind, by, detail) values (p_lead, l.workspace_id, 'outcome', me,
    jsonb_build_object('from', l.outcome, 'to', p_outcome, 'author', jsonb_build_object('kind', actor, 'name', case when actor = 'agent' then 'Agent' else private.person_label(l.workspace_id, me) end)));
  insert into public.audit_log (workspace_id, actor, action, target) values (l.workspace_id, me, 'lead-outcome', p_lead::text);
end $$;

create function service.lead_conversions(p_claims jsonb, p_site uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid; ws uuid; rows jsonb;
begin
  me := service.use_claims(p_claims);
  select workspace_id into ws from public.sites where id = p_site;
  if ws is null or not private.is_staff() then
    if ws is not null and private.my_role(ws) is not null then raise exception 'S-ROLE: only Omnikom exports conversions'; end if;
    raise exception 'S-NOT-FOUND: not found';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('page', g.page, 'goal', 'leads', 'conversions', g.n, 'won', g.won, 'wonAmount', g.money)
      order by g.page like '%unknown (%', g.page like 'unknown (%', g.n desc, g.page), '[]'::jsonb) into rows
    from (select case when l.source = 'visitor-refused' then 'source unknown (visitor refused)' else coalesce(l.first_page, 'unknown (chat, wizard, old)') end as page, count(*) as n, count(*) filter (where l.outcome = 'won') as won, coalesce(sum(l.won_amount), 0)::float8 as money
      from public.leads l
      where l.site_id = p_site and l.status <> 'spam' and l.duplicate_of is null
        and coalesce(l.name, '') !~* '^test([^a-z]|$)' and concat(l.name, ' ', l.answers::text) not ilike '%TEST Omnikom check%'
        and (p_from is null or l.created_at >= p_from) and (p_to is null or l.created_at < p_to + 1)
      group by 1) g;
  insert into public.audit_log (workspace_id, actor, action, target) values (ws, me, 'lead-conversions', p_site::text);
  return rows;
end $$;

revoke all on function service.lead_visit(uuid, text, text) from public, anon, authenticated;
revoke all on function service.lead_outcome(jsonb, uuid, text, numeric) from public, anon, authenticated;
revoke all on function service.lead_conversions(jsonb, uuid, date, date) from public, anon, authenticated;
grant execute on function service.lead_visit(uuid, text, text) to service_role, omnikom_fn;
grant execute on function service.lead_outcome(jsonb, uuid, text, numeric) to service_role, omnikom_fn;
grant execute on function service.lead_conversions(jsonb, uuid, date, date) to service_role, omnikom_fn;
