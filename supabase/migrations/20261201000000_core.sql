-- Solo Leveling RPG — core schema (Stage 5 section 5).
-- Kinds: versioned config · raw inputs (editable until day finalizes) · append-only history · projections.
-- Money = bigint cents, XP/AXP = integer, timestamps = timestamptz (UTC), local days = date + tz.

create extension if not exists pgcrypto;

-- ---------- helpers ----------
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = 'P0001'; end $$;

create or replace function require_open_day() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from days where user_id = coalesce(new.user_id, old.user_id) and day = coalesce(new.day, old.day);
  if st = 'finalized' then raise exception 'DAY_FINALIZED' using errcode = 'P0002'; end if;
  return coalesce(new, old);
end $$;

-- ---------- users & versioned configuration ----------
create table users (
  id uuid primary key,                       -- = auth.users.id
  display_name text not null default 'Hunter',
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

create table settings_versions (
  user_id uuid not null references users(id) on delete cascade,
  version int not null,
  effective_from_day date not null,
  tz text not null default 'Asia/Kolkata',
  reset_time time not null default '03:00',
  reminders jsonb not null default '{"plan":"16:30","window":"17:00","checklist":"20:15","nudge":"21:30"}',
  created_at timestamptz not null default now(),
  primary key (user_id, version)
);

create table trading_schedule_versions (
  user_id uuid not null references users(id) on delete cascade,
  version int not null,
  effective_from_day date not null,
  weekdays smallint[] not null default '{1,2,3,4,5}',
  window_start time not null default '17:00',
  window_end time not null default '20:00',
  created_at timestamptz not null default now(),
  primary key (user_id, version)
);

create table market_holidays (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  note text,
  primary key (user_id, day)
);

create table quest_target_versions (
  user_id uuid not null references users(id) on delete cascade,
  version int not null,
  effective_from_day date not null,
  targets jsonb not null,             -- Min/Std/Bonus thresholds per template × category
  created_at timestamptz not null default now(),
  primary key (user_id, version)
);

create table rule_set_versions (
  user_id uuid not null references users(id) on delete cascade,
  version int not null,
  effective_from_day date not null,
  rules jsonb not null,               -- [{id:'R1',severity:'major',group:'schedule',text:'…',active:true}, …]
  created_at timestamptz not null default now(),
  primary key (user_id, version)
);

create table dollar_sl_tiers (
  user_id uuid not null references users(id) on delete cascade,
  version int not null,
  tier_no smallint not null check (tier_no between 1 and 5),
  dollar_sl_cents bigint check (dollar_sl_cents > 0),
  max_daily_loss_cents bigint check (max_daily_loss_cents > 0),
  required_rank char(1) not null check (required_rank in ('E','D','C','B','A','S')),
  consistency_sessions int not null check (consistency_sessions >= 0),
  primary key (user_id, version, tier_no)
);

create table risk_profile_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  approved_dollar_sl_cents bigint not null check (approved_dollar_sl_cents > 0),
  max_daily_loss_cents bigint check (max_daily_loss_cents > 0),   -- null = Not set
  tier_no smallint not null,
  effective_at timestamptz not null,
  source text not null check (source in ('onboarding','tier_change','limit_lower','limit_first_set','limit_raise_confirmed')),
  source_id uuid,
  created_at timestamptz not null default now()
);

create table limit_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  requested_cents bigint not null,
  review_answers jsonb not null,
  requested_at timestamptz not null,
  cooling_ends_at timestamptz not null,
  confirmed_at timestamptz,
  status text not null default 'cooling' check (status in ('cooling','ready','confirmed','cancelled'))
);

-- ---------- days & raw inputs ----------
create table days (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  day_type text not null check (day_type in ('trading','saturday','sunday','holiday','rest')),
  is_rest boolean not null default false,
  tz text not null,
  settings_version int not null,
  schedule_version int not null,
  targets_version int not null,
  rule_set_version int not null,
  status text not null default 'open' check (status in ('open','finalized')),
  grace_ends_at timestamptz not null,
  finalized_at timestamptz,
  primary key (user_id, day)
);

create table activity_logs (
  id uuid primary key,                       -- client-generated (offline outbox)
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  category text not null check (category in ('STR','COM','INT','ANA','DIS')),
  kind text not null,                        -- workout, recovery, new_word, review, grammar, rewrite, writing, problem, aptitude, study, strength_assessment
  data jsonb not null,                       -- typed by kind; validated by @slr/contracts
  occurred_at timestamptz not null,
  client_updated_at timestamptz not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (user_id, day) references days(user_id, day)
);
create index on activity_logs (user_id, day);
create trigger activity_logs_open before insert or update or delete on activity_logs
  for each row execute function require_open_day();

create table activity_log_revisions (
  id bigserial primary key,
  log_id uuid not null,
  user_id uuid not null,
  before jsonb not null,
  command_id uuid,
  changed_at timestamptz not null default now()
);

create table vocab_words (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  word text not null,
  meaning text not null,
  usage text not null,
  added_day date not null,
  leitner_box smallint not null default 1 check (leitner_box between 1 and 4),  -- 1/3/7/21 days
  next_review_day date not null,
  unique (user_id, word)
);

create table strength_baselines (
  user_id uuid primary key references users(id) on delete cascade,
  pushups int not null, plank_seconds int not null, squats int not null, run_2km_seconds int not null,
  recorded_at timestamptz not null default now()
);

create table trading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  plan jsonb,                 -- bias, levels, setups, max_trades, planned_dollar_sl_cents
  plan_saved_at timestamptz,
  check_in_at timestamptz,
  report_submitted_at timestamptz,
  answers jsonb,              -- {R1:true,…}
  journal text,
  no_trade jsonb,             -- {reason, note, hesitation}
  risk_control_bypass boolean not null default false,
  unique (user_id, day),
  foreign key (user_id, day) references days(user_id, day)
);
create trigger trading_sessions_open before insert or update or delete on trading_sessions
  for each row execute function require_open_day();

create table trade_entries (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  session_id uuid not null references trading_sessions(id) on delete cascade,
  entry_at timestamptz not null,
  planned_dollar_sl_cents bigint not null check (planned_dollar_sl_cents > 0),
  actual_loss_cents bigint check (actual_loss_cents >= 0),
  exit_type text not null check (exit_type in ('stop','target','manual')),
  pnl_cents bigint,                         -- review only; never enters any check
  entered_after_overrun boolean not null default false
);

create table trading_incidents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  occurred_at timestamptz not null,
  reported_at timestamptz not null default now(),
  kind text not null check (kind in ('off_schedule','late_session')),
  rules_broken text[] not null default '{R1}',
  note text
);

create table risk_overruns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  session_id uuid not null references trading_sessions(id),
  day date not null,
  amount_over_cents bigint not null check (amount_over_cents > 0),
  slippage_contributed boolean not null,
  reason text,
  detected_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  review_completed_at timestamptz,
  review_answers jsonb
);

create table weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  week_start date not null,
  auto_snapshot jsonb not null,
  mistake_tags text[] not null default '{}',
  learnings text,
  focus text,
  focus_grade text check (focus_grade in ('achieved','partly','missed')),
  rule_change text,
  submitted_at timestamptz,
  unique (user_id, week_start)
);

create table trial_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  attribute text not null, target_rank char(1) not null,
  passed boolean not null, details jsonb, attempted_at timestamptz not null default now()
);

-- ---------- append-only history ----------
create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  currency text not null check (currency in ('HXP','AXP')),
  attribute text check (attribute in ('STR','COM','INT','ANA','DIS')),
  amount integer not null check (amount > 0),
  day date not null,
  source_type text not null check (source_type in ('daily_quests','weekly_challenge','raid_clear',
    'achievement','trial','return','revival','correction')),   -- FR-46: no tier/limit/assessment source exists
  source_id uuid,
  rule_ref text not null,
  engine_version text not null,
  meta jsonb,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  check ((currency = 'AXP') = (attribute is not null))
);

create table tier_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  from_tier smallint not null, to_tier smallint not null,
  type text not null check (type in ('approve','activate','cancel','step_down','system_revert','limit_raise','limit_lower','limit_first_set')),
  approved_at timestamptz, cooling_ends_at timestamptz, effective_at timestamptz,
  cause_incident_id uuid references trading_incidents(id),
  confirm_token_id uuid,
  created_at timestamptz not null default now()
);

create table scaling_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  tier_no smallint not null, run_snapshot jsonb not null, checks jsonb not null,
  review_answers jsonb, result text not null check (result in ('pass','fail')),
  created_at timestamptz not null default now()
);

create table achievement_unlocks (
  user_id uuid not null references users(id),
  code text not null,
  unlocked_day date not null,
  ledger_entry_id uuid references ledger_entries(id),
  created_at timestamptz not null default now(),
  primary key (user_id, code)                -- paid once, ever
);

create table achievement_status_events (
  id bigserial primary key,
  user_id uuid not null references users(id),
  code text not null,
  status text not null check (status in ('valid','historically_invalidated','restored')),
  at timestamptz not null default now(),
  cause_id uuid,
  foreign key (user_id, code) references achievement_unlocks(user_id, code)
);

create table rank_events (
  id bigserial primary key,
  user_id uuid not null references users(id),
  attribute text not null check (attribute in ('STR','COM','INT','ANA','DIS','HUNTER')),
  from_rank char(1) not null, to_rank char(1) not null,
  day date not null, at timestamptz not null default now(),
  check (position(to_rank in 'EDCBAS') > position(from_rank in 'EDCBAS'))   -- ranks never drop
);

create table weekly_review_amendments (
  id bigserial primary key,
  user_id uuid not null references users(id),
  review_id uuid not null references weekly_reviews(id),
  amended_at timestamptz not null default now(),
  cause_incident_id uuid references trading_incidents(id),
  before jsonb not null, after jsonb not null
);

create table report_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  kind text not null check (kind in ('weekly_system','weekly_trading','monthly')),
  period text not null, version int not null, data jsonb not null,
  supersedes_id uuid references report_snapshots(id),
  created_at timestamptz not null default now(),
  unique (user_id, kind, period, version)
);

create table recalc_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  trigger text not null check (trigger in ('late_incident','corrective')),
  from_day date not null, diff jsonb, started_at timestamptz not null default now(), finished_at timestamptz
);

create table audit_log (
  id bigserial primary key,
  user_id uuid not null,
  actor text not null check (actor in ('user','system')),
  action text not null, entity text not null, entity_id text,
  before jsonb, after jsonb, command_id uuid,
  at timestamptz not null default now()
);

create table command_log (
  user_id uuid not null,
  idempotency_key uuid not null,
  endpoint text not null,
  response jsonb not null,
  processed_at timestamptz not null default now(),
  primary key (user_id, idempotency_key)
);

do $$ declare t text; begin
  foreach t in array array['ledger_entries','tier_changes','scaling_assessments','achievement_status_events',
    'rank_events','weekly_review_amendments','report_snapshots','audit_log','activity_log_revisions','command_log'] loop
    execute format('create trigger %I_append_only before update or delete on %I for each row execute function forbid_change()', t, t);
  end loop;
end $$;

-- ---------- projections (rebuildable) ----------
create table progress_state (
  user_id uuid primary key references users(id),
  snapshot jsonb not null,          -- @slr/engine ProgressSnapshot after the last finalized day
  last_finalized_day date,
  engine_version text not null,
  updated_at timestamptz not null default now()
);

create table day_results (
  user_id uuid not null references users(id),
  day date not null,
  result jsonb not null,            -- tiers, classification (original + current), XP breakdown
  status_version int not null default 1,
  primary key (user_id, day)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  kind text not null, payload jsonb not null,
  requires_ack boolean not null default false,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  endpoint text not null unique, keys jsonb not null, created_at timestamptz not null default now()
);

create table job_runs (
  job text not null, key text not null, user_id uuid,
  status text not null check (status in ('running','done','failed')),
  started_at timestamptz not null default now(), finished_at timestamptz, error text,
  primary key (job, key)
);

-- ---------- row-level security: reads only; all writes go through the API (ADR-013) ----------
do $$ declare t text; begin
  foreach t in array array['users','settings_versions','trading_schedule_versions','market_holidays','quest_target_versions',
    'rule_set_versions','dollar_sl_tiers','risk_profile_versions','limit_change_requests','days','activity_logs','vocab_words',
    'strength_baselines','trading_sessions','trade_entries','trading_incidents','risk_overruns','weekly_reviews','trial_attempts',
    'ledger_entries','tier_changes','scaling_assessments','achievement_unlocks','achievement_status_events','rank_events',
    'weekly_review_amendments','report_snapshots','recalc_runs','progress_state','day_results','notifications'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I_read on %I for select using (%s = auth.uid())', t, t, case when t = 'users' then 'id' else 'user_id' end);
  end loop;
end $$;
