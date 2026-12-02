-- Auth allowlist and account bootstrap (NFR-09, NFR-10, Stage 5 section 11).
-- Defence in depth: the API also checks ALLOWED_EMAIL on every request. This layer makes it
-- impossible for a second account to exist even if Supabase sign-ups are turned on by mistake.

create table allowed_emails (
  email text primary key,
  note text,
  added_at timestamptz not null default now()
);
-- Addresses are compared case-insensitively.
create unique index allowed_emails_lower on allowed_emails (lower(email));

alter table allowed_emails enable row level security;
-- No policy: the anon and authenticated roles can never read or write the allowlist.

create or replace function enforce_email_allowlist() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if not exists (select 1 from allowed_emails) then
    return new;                                     -- empty allowlist: local dev before seeding
  end if;
  if not exists (select 1 from allowed_emails a where lower(a.email) = lower(new.email)) then
    raise exception 'EMAIL_NOT_ALLOWED' using errcode = 'P0003';
  end if;
  return new;
end $$;

-- Attach to auth.users where it exists. On Neon and on a plain Postgres the table is
-- the empty stand-in from 20261130000000_auth_shim.sql and nothing ever inserts into
-- it, so this trigger never fires. That is fine: there is no sign-up path through the
-- database at all now. The allowlist is checked by the API on EVERY request, which is
-- the check that actually counts.
do $$ begin
  if to_regclass('auth.users') is not null then
    execute 'drop trigger if exists enforce_email_allowlist on auth.users';
    execute 'create trigger enforce_email_allowlist before insert or update of email on auth.users
             for each row execute function enforce_email_allowlist()';
  end if;
end $$;

-- ---------- account bootstrap: one allowed user gets its config version 1 ----------
create or replace function bootstrap_user(p_user_id uuid, p_display_name text default 'Hunter')
returns void language plpgsql as $$
begin
  insert into users (id, display_name) values (p_user_id, p_display_name)
  on conflict (id) do nothing;

  insert into settings_versions (user_id, version, effective_from_day)
  values (p_user_id, 1, current_date) on conflict do nothing;

  insert into trading_schedule_versions (user_id, version, effective_from_day)
  values (p_user_id, 1, current_date) on conflict do nothing;

  -- Quest target thresholds (PRD 3.2). Stored so a later version can change them
  -- from the next day without rewriting history.
  insert into quest_target_versions (user_id, version, effective_from_day, targets) values (
    p_user_id, 1, current_date, jsonb_build_object(
      'STR', jsonb_build_object('minMinutes', 15, 'bonusSessions', 2, 'dailyMinuteCap', 90,
                                'sundayMinMinutes', 10, 'sundayStdMinutes', 20, 'sundayBonusLongMinutes', 45),
      'COM', jsonb_build_object('minReviewedWords', 5, 'stdNewWords', 5, 'stdGrammarExercises', 1,
                                'stdRewrites', 3, 'bonusNewWords', 8, 'saturdayMinReviewedWords', 10,
                                'saturdayBonusSentences', 5),
      'INT', jsonb_build_object('minProblems', 1, 'stdProblems', 5, 'bonusProblems', 7, 'bonusRevisions', 2,
                                'saturdayMinRevisions', 1, 'saturdayStdRevisions', 3, 'saturdayBonusRevisions', 5,
                                'sundayMinWeakTopic', 1, 'sundayStdWeakTopic', 3, 'sundayBonusWeakTopic', 5),
      'ANA', jsonb_build_object('minMinutes', 10, 'stdQuestions', 10, 'bonusQuestions', 20),
      'DIS', jsonb_build_object('studyMinMinutes', 15, 'studyStdMinutes', 30, 'studyStdTakeaways', 3)
    )
  ) on conflict do nothing;

  -- Rule set (PRD 5.3). Past sessions keep the rule set that applied at the time.
  insert into rule_set_versions (user_id, version, effective_from_day, rules) values (
    p_user_id, 1, current_date, jsonb_build_array(
      jsonb_build_object('id','R1','severity','major','group','schedule','active',true,
        'text','All trades were on a scheduled day, inside the window'),
      jsonb_build_object('id','R2','severity','major','group','strategy','active',true,
        'text','Every trade matched my strategy / playbook setups'),
      jsonb_build_object('id','R3a','severity','major','group','risk','active',true,'autoChecked',true,
        'text','Every trade''s planned Dollar SL (stop placed at entry) was within my approved Dollar SL'),
      jsonb_build_object('id','R3b','severity','major','group','risk','active',true,
        'text','Stop loss set at entry and never widened or removed'),
      jsonb_build_object('id','R3c','severity','major','group','risk','active',true,'requiresMaxDailyLoss',true,
        'text','I never opened a trade whose planned Dollar SL could take the day''s loss past my max daily loss'),
      jsonb_build_object('id','R4','severity','major','group','behaviour','active',true,
        'text','No impulsive trades (no FOMO, no chasing, no entry without my checklist)'),
      jsonb_build_object('id','R5','severity','major','group','behaviour','active',true,
        'text','No revenge trades'),
      jsonb_build_object('id','R6','severity','major','group','risk','active',true,
        'text','I stopped when required (daily loss limit reached or breached, max trades, or the plan said stop)'),
      jsonb_build_object('id','R7','severity','minor','group','behaviour','active',true,
        'text','I managed trades according to plan (no fear exits, no unplanned changes)'),
      jsonb_build_object('id','R8','severity','minor','group','behaviour','active',true,
        'text','I didn''t skip a valid playbook setup out of hesitation'),
      jsonb_build_object('id','J','severity','minor','group','journal','active',true,
        'text','Journal written')
    )
  ) on conflict do nothing;

  -- Dollar SL tiers (PRD 5.7). Only Tier 1 is configured; higher tiers are set by the user later.
  insert into dollar_sl_tiers (user_id, version, tier_no, dollar_sl_cents, max_daily_loss_cents, required_rank, consistency_sessions)
  values (p_user_id, 1, 1, 2000, null, 'E', 0),
         (p_user_id, 1, 2, null, null, 'C', 30),
         (p_user_id, 1, 3, null, null, 'B', 40),
         (p_user_id, 1, 4, null, null, 'A', 60),
         (p_user_id, 1, 5, null, null, 'S', 80)
  on conflict do nothing;

  -- Tier 1 at $20, max daily loss Not set (PRD 5.2).
  insert into risk_profile_versions (user_id, approved_dollar_sl_cents, max_daily_loss_cents, tier_no, effective_at, source)
  select p_user_id, 2000, null, 1, now(), 'onboarding'
  where not exists (select 1 from risk_profile_versions r where r.user_id = p_user_id);

  insert into progress_state (user_id, snapshot, engine_version)
  select p_user_id, '{}'::jsonb, '0.0.0'
  where not exists (select 1 from progress_state p where p.user_id = p_user_id);
end $$;
