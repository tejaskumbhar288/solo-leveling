-- The scheduler (Stage 5 section 10, ADR-011).
--
-- pg_cron calls POST /internal/tick every 15 minutes through pg_net, with a shared
-- secret. Correctness does not depend on it: every API request runs the same lazy
-- catch-up first, so a scheduler that stops for a week costs timeliness and nothing
-- else. Every job is idempotent on (job, key) in `job_runs`.
--
-- The URL and the secret are NOT in this file. They are read from Postgres settings
-- that the operator sets once, out of band:
--
--   alter database postgres set app.tick_url    = 'https://<project>.functions.supabase.co/api/v1/internal/tick';
--   alter database postgres set app.tick_secret = '<the same value as TICK_SECRET in the function env>';
--
-- A migration with a secret in it is a secret in git forever, so this one has none.

-- pg_cron and pg_net ship with Supabase but not with a plain local Postgres, where the
-- integrity tests run. Skipping there is correct rather than convenient: lazy catch-up
-- is what makes the system right, and a test database has no endpoint to call anyway.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  else
    raise notice 'pg_cron is not available here; the tick is not scheduled';
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function run_tick() returns void language plpgsql security definer as $$
declare
  url text := current_setting('app.tick_url', true);
  secret text := current_setting('app.tick_secret', true);
begin
  if url is null or secret is null then
    -- Unconfigured is not an error: a local or freshly restored database has no
    -- endpoint to call, and lazy catch-up covers it.
    raise notice 'tick skipped: app.tick_url or app.tick_secret is not set';
    return;
  end if;
  -- Dynamic so the function compiles on a database without pg_net.
  execute format(
    'select net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb, timeout_milliseconds := 30000)',
    url,
    jsonb_build_object('content-type', 'application/json', 'x-tick-secret', secret)::text,
    '{}'
  );
end $$;

revoke all on function run_tick() from public;

-- Unschedule first so re-running the migration does not stack duplicate entries.
do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'no pg_cron here; schedule the tick on the Supabase project instead';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'slr-tick') then
    perform cron.unschedule('slr-tick');
  end if;
  perform cron.schedule('slr-tick', '*/15 * * * *', 'select run_tick()');
end $$;
