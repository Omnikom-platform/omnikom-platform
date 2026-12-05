-- Omnikom Platform: 58c STAFF SESSIONS (ruling A), migration 59. Additive: one column on public.staff and a replaced private.is_staff().
-- A staff login counted as staff with a staff row, aal2 and an open window. Now it also needs its OWN second factor: public.staff.factor_id names the
-- factor of the login, and the JWT's session_id must name an auth.sessions row of this login whose factor_id is that factor (Supabase records the
-- factor a session used). A staff row with a null factor_id is not staff, and so is a session that is missing or of another factor: it fails closed.
-- LOCK-OUT: every staff row made before this migration has no factor_id, so no one is staff until a row gets its factor (STAFF-PAIR writes it; nothing writes it today).
-- Tests: tenancy.test.sql T58 (l) and the mutants "beta58: is_staff ignores the factor" and "beta58: a null factor counts" (--only "beta58: is_staff", "beta58: a null").
set lock_timeout = '5s';
alter table public.staff add column factor_id uuid;
create or replace function private.is_staff() returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.staff s where s.user_id = (select auth.uid()) and s.factor_id is not null and s.factor_id = (select x.factor_id from auth.sessions x where x.user_id = s.user_id and x.id::text = (select auth.jwt() ->> 'session_id'))) and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' and exists (select 1 from public.staff_access a where a.user_id = (select auth.uid()) and a.until > now()) $$;
