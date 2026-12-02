-- Local development seed, applied by hand against a scratch database.
-- NEVER run against production: production gets its one user by invite, and the
-- allowlist row is inserted by hand with the real address.
--
-- The local account is dev@localhost. Sign in through Inbucket (http://localhost:54324):
-- the magic link arrives there, no real mailbox needed.

do $$
declare
  dev_id uuid := '00000000-0000-4000-8000-000000000001';
  dev_email text := coalesce(nullif(current_setting('slr.dev_email', true), ''), 'dev@localhost');
begin
  insert into allowed_emails (email, note) values (dev_email, 'local development')
  on conflict (email) do nothing;

  -- A real auth.users (rather than the shim's empty stand-in) only exists on Supabase.
  if to_regclass('auth.users') is not null then
    execute format($f$
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (%L, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              %L, now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now())
      on conflict (id) do nothing
    $f$, dev_id, dev_email);

    execute format($f$
      insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
      values (gen_random_uuid(), %L, %L, 'email',
              jsonb_build_object('sub', %L, 'email', %L, 'email_verified', true), now(), now())
      on conflict do nothing
    $f$, dev_id, dev_id, dev_id::text, dev_email);
  end if;

  perform bootstrap_user(dev_id, 'Tejas');

  -- Strength baselines are collected in onboarding; these are placeholders so the
  -- Improvement Index has something to compare against locally.
  insert into strength_baselines (user_id, pushups, plank_seconds, squats, run_2km_seconds)
  values (dev_id, 20, 45, 30, 780)
  on conflict (user_id) do nothing;

  raise notice 'Seeded local user % (%). Magic links arrive at http://localhost:54324', dev_id, dev_email;
end $$;
