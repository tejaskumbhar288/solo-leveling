-- A minimal `auth` schema, for every Postgres that is not Supabase.
--
-- The RLS policies in the next migration are written against `auth.uid()`. On Supabase
-- that function is provided by the platform. On Neon, on a plain Postgres, and in the
-- test harness it does not exist, and the migration would fail to apply at all.
--
-- So: create it only where it is missing. On Supabase every statement below is skipped
-- and nothing changes. Elsewhere this provides the same contract — the current user id,
-- read from a session setting — which is all the policies ever ask of it.
--
-- Worth being plain about what RLS is still for after the move off Supabase. It was
-- defence in depth against Supabase's auto-generated REST API, which exposed every
-- table to the browser's anon key. There is no such API now: the only thing that
-- connects to the database is this API, with one role. The policies are kept because
-- deleting a safety net is not a migration task, but they are no longer load-bearing.

create schema if not exists auth;

do $$
begin
  if to_regproc('auth.uid') is null then
    execute $f$
      create function auth.uid() returns uuid language sql stable as $body$
        select nullif(current_setting('app.user_id', true), '')::uuid
      $body$
    $f$;
  end if;
end $$;

-- The allowlist trigger in the next migration attaches to auth.users where it exists.
-- Off Supabase there is no such table and no sign-up path through the database at all:
-- the API checks the allowlist on every single request, which is the check that counts.
do $$
begin
  if to_regclass('auth.users') is null then
    create table auth.users (id uuid primary key, email text);
  end if;
end $$;
