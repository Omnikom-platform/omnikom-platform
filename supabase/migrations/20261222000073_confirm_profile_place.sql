-- PROFILE-SAVE: the run screen's "is this your Google profile?" answer (question confirm.profile) names a place, one answer per place. Migration 56 allowed an item for position.place only,
-- so the database refused every one.
--  private.profile_answer_ok        the shape the screen sends: answer yes|no|none; a link (https) only beside no
--  business_answers_place           confirm.profile takes a place's item and that shape; every other question keeps the rule of migration 56
--  private.confirm_profile_own_place  the item is one of this client's own places (a trigger: a check constraint cannot look at other rows)

create function private.profile_answer_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) is distinct from 'object' then false else
    coalesce(jsonb_typeof(p -> 'answer') = 'string' and p ->> 'answer' in ('yes', 'no', 'none'), false)
    and (p - array['answer', 'link']) = '{}'::jsonb
    and (not p ? 'link' or coalesce(p ->> 'answer' = 'no' and jsonb_typeof(p -> 'link') = 'string' and p ->> 'link' ~ '^https://', false))
  end
$$;
revoke all on function private.profile_answer_ok(jsonb) from public, anon, authenticated, service_role, omnikom_fn;

create function private.confirm_profile_own_place() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.item <> '' and not exists (select 1 from public.business_answers p where p.workspace_id = new.workspace_id and p.question = 'position.place' and p.item = new.item) then
    raise exception 'I-ANSWER profile: confirm.profile takes one of this client''s places.';   -- profile own place rule
  end if;
  return new;
end $$;
revoke all on function private.confirm_profile_own_place() from public, anon, authenticated, service_role, omnikom_fn;
set lock_timeout = '5s';
create trigger business_answers_profile_place before insert or update of value, item, question, workspace_id on public.business_answers
  for each row when (new.question = 'confirm.profile') execute function private.confirm_profile_own_place();

-- the position.place branch stands last, in the words of migration 56: its mutant "beta56: place_ok dropped" removes the wall from both copies
alter table public.business_answers drop constraint business_answers_place;
alter table public.business_answers add constraint business_answers_place check (case
  when question = 'confirm.profile' then item ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and private.profile_answer_ok(value)
  when question = 'position.place' then item ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and private.place_ok(value) else item = '' end) not valid;
alter table public.business_answers validate constraint business_answers_place;   -- a held answer that breaks the rule stops the migration
