-- ------------------------------------------------------------
-- 00-admin-exec-sql.sql
-- ------------------------------------------------------------
-- Lets the application apply its own patch files to this database.
--
-- WHY THIS FILE EXISTS
--   The patch runner (POST /api/migrations/run) talks to PostgREST,
--   and PostgREST cannot execute a multi-statement script. Every file
--   in supabase-setup/ is a script, so the runner splits the file into
--   statements and calls this function once per statement.
--
-- WHO MAY CALL IT
--   service_role only. The function runs as the database owner, so it
--   bypasses RLS -- which is exactly why it must never be reachable by
--   anon or authenticated. The endpoint that calls it is gated on
--   MIGRATION_SECRET.
--
-- HOW TO INSTALL
--   Run this file ONCE in the Supabase SQL editor, before any other
--   patch. It cannot install itself: the runner needs this function to
--   exist before the runner can run anything.
-- ------------------------------------------------------------

create or replace function public.exec_sql(p_sql text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  execute p_sql;
end;
$$;

revoke execute on function public.exec_sql(text) from public;
revoke execute on function public.exec_sql(text) from anon;
revoke execute on function public.exec_sql(text) from authenticated;
grant execute on function public.exec_sql(text) to service_role;

-- Make PostgREST pick up the new function without waiting for its
-- schema cache to expire on its own.
notify pgrst, 'reload schema';
