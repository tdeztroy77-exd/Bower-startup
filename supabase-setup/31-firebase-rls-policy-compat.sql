-- Bower Firebase identity: public + Storage RLS policy compatibility
-- Applied to Supabase project kgxyhvzimgybgpuvbcry on 2026-12-06 as firebase_rls_policy_compat_31.
-- Preflight policy fingerprints matched; the migration rewrote the 126 inventoried public/Storage policies.
--
-- Rewrites only policies in public/storage whose catalog-rendered USING or
-- WITH CHECK expression currently references auth.uid(). Every other policy
-- attribute is preserved: name, schema/table, permissive mode, command, roles,
-- USING expression and WITH CHECK expression.
--
-- Guarded by an inventory fingerprint captured from the live catalog on
-- 2026-12-05. If the policy set or any affected policy definition changes,
-- this migration aborts instead of rewriting an unreviewed policy.

begin;

do $migration$
declare
  v_public_count integer;
  v_storage_count integer;
  v_public_hash text;
  v_storage_hash text;
  v_roles text;
  v_using text;
  v_check text;
  r record;
  v_rewritten integer := 0;
begin
  select count(*) into v_public_count
  from pg_policies
  where schemaname = 'public'
    and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%');

  select count(*) into v_storage_count
  from pg_policies
  where schemaname = 'storage'
    and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%');

  select md5(string_agg(
    concat_ws('|',schemaname,tablename,policyname,permissive,roles,cmd,
              coalesce(qual,''),coalesce(with_check,'')),
    E'\n' order by schemaname,tablename,policyname
  )) into v_public_hash
  from pg_policies
  where schemaname = 'public'
    and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%');

  select md5(string_agg(
    concat_ws('|',schemaname,tablename,policyname,permissive,roles,cmd,
              coalesce(qual,''),coalesce(with_check,'')),
    E'\n' order by schemaname,tablename,policyname
  )) into v_storage_hash
  from pg_policies
  where schemaname = 'storage'
    and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%');

  if v_public_count <> 119
     or v_public_hash <> '668eecd37031a69a51e2ee94dd04253c' then
    raise exception 'Public RLS inventory drift: count %, fingerprint %',
      v_public_count, v_public_hash;
  end if;

  if v_storage_count <> 7
     or v_storage_hash <> '28392b5f45b9e3074146e66c9fe3c241' then
    raise exception 'Storage RLS inventory drift: count %, fingerprint %',
      v_storage_count, v_storage_hash;
  end if;

  for r in
    select *
    from pg_policies
    where schemaname in ('public','storage')
      and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%')
    order by schemaname, tablename, policyname
  loop
    select string_agg(quote_ident(role_name::text), ', ' order by ordinal)
      into v_roles
    from unnest(r.roles) with ordinality as role_item(role_name, ordinal);

    v_using := case
      when r.qual is null then ''
      else ' USING (' || regexp_replace(
        regexp_replace(
          r.qual,
          'auth[.]uid[[:space:]]*[(][[:space:]]*[)]',
          'private.current_bower_user_id()',
          'gi'
        ),
        'public[.]is_company_member[(]([a-zA-Z_][a-zA-Z0-9_.]*)[)]',
        'public.is_company_member_current(\1)',
        'gi'
      ) || ')'
    end;

    v_check := case
      when r.with_check is null then ''
      else ' WITH CHECK (' || regexp_replace(
        regexp_replace(
          r.with_check,
          'auth[.]uid[[:space:]]*[(][[:space:]]*[)]',
          'private.current_bower_user_id()',
          'gi'
        ),
        'public[.]is_company_member[(]([a-zA-Z_][a-zA-Z0-9_.]*)[)]',
        'public.is_company_member_current(\1)',
        'gi'
      ) || ')'
    end;

    execute format('DROP POLICY %I ON %I.%I',
      r.policyname, r.schemaname, r.tablename);

    execute format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s',
      r.policyname,
      r.schemaname,
      r.tablename,
      r.permissive,
      r.cmd,
      v_roles,
      v_using,
      v_check
    );

    v_rewritten := v_rewritten + 1;
  end loop;

  if v_rewritten <> 126 then
    raise exception 'Expected to rewrite 126 policies, rewrote %', v_rewritten;
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname in ('public','storage')
      and (qual ilike '%auth.uid%' or with_check ilike '%auth.uid%')
  ) then
    raise exception 'Postcondition failed: auth.uid() remains in public/Storage policies';
  end if;

  if (
    select count(*)
    from pg_policies
    where schemaname in ('public','storage')
      and (qual ilike '%private.current_bower_user_id%' or
           with_check ilike '%private.current_bower_user_id%')
  ) <> 126 then
    raise exception 'Postcondition failed: expected 126 identity-helper policy references';
  end if;
end;
$migration$;

commit;
