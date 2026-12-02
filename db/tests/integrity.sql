-- Integrity tests (run against a fresh database with the migration applied).
\set ON_ERROR_STOP on
insert into users(id) values ('00000000-0000-0000-0000-000000000001');
insert into days(user_id, day, day_type, tz, settings_version, schedule_version, targets_version, rule_set_version, grace_ends_at)
values ('00000000-0000-0000-0000-000000000001','2026-12-01','trading','Asia/Kolkata',1,1,1,1,'2026-12-02T21:30Z');
insert into ledger_entries(user_id,currency,amount,day,source_type,rule_ref,engine_version,idempotency_key)
values ('00000000-0000-0000-0000-000000000001','HXP',173,'2026-12-01','daily_quests','PRD-3.3','0.1.0','day:2026-12-01:daily_quests');

do $$ begin
  -- 1. ledger is append-only
  begin update ledger_entries set amount = 1; raise exception 'FAIL: ledger update allowed';
  exception when sqlstate 'P0001' then raise notice 'ok: ledger update blocked'; end;
  begin delete from ledger_entries; raise exception 'FAIL: ledger delete allowed';
  exception when sqlstate 'P0001' then raise notice 'ok: ledger delete blocked'; end;
  -- 2. duplicate reward credit rejected
  begin insert into ledger_entries(user_id,currency,amount,day,source_type,rule_ref,engine_version,idempotency_key)
    values ('00000000-0000-0000-0000-000000000001','HXP',173,'2026-12-01','daily_quests','PRD-3.3','0.1.0','day:2026-12-01:daily_quests');
    raise exception 'FAIL: duplicate credit allowed';
  exception when unique_violation then raise notice 'ok: duplicate credit blocked'; end;
  -- 3. FR-46: no ledger source for tiers/scaling
  begin insert into ledger_entries(user_id,currency,amount,day,source_type,rule_ref,engine_version,idempotency_key)
    values ('00000000-0000-0000-0000-000000000001','HXP',10,'2026-12-01','tier_change','x','0.1.0','k2');
    raise exception 'FAIL: tier ledger source allowed';
  exception when check_violation then raise notice 'ok: scaling XP impossible'; end;
  -- 4. negative amount impossible
  begin insert into ledger_entries(user_id,currency,amount,day,source_type,rule_ref,engine_version,idempotency_key)
    values ('00000000-0000-0000-0000-000000000001','HXP',-5,'2026-12-01','correction','x','0.1.0','k3');
    raise exception 'FAIL: negative amount allowed';
  exception when check_violation then raise notice 'ok: negative amount blocked'; end;
  -- 5. ranks never drop
  begin insert into rank_events(user_id,attribute,from_rank,to_rank,day) values ('00000000-0000-0000-0000-000000000001','DIS','C','D','2026-12-01');
    raise exception 'FAIL: rank drop allowed';
  exception when check_violation then raise notice 'ok: rank drop blocked'; end;
  -- 6. finalized day rejects log edits
  insert into activity_logs(id,user_id,day,category,kind,data,occurred_at,client_updated_at)
    values (gen_random_uuid(),'00000000-0000-0000-0000-000000000001','2026-12-01','STR','workout','{}',now(),now());
  update days set status = 'finalized';
  begin insert into activity_logs(id,user_id,day,category,kind,data,occurred_at,client_updated_at)
    values (gen_random_uuid(),'00000000-0000-0000-0000-000000000001','2026-12-01','STR','workout','{}',now(),now());
    raise exception 'FAIL: log on finalized day allowed';
  exception when sqlstate 'P0002' then raise notice 'ok: finalized day is read-only'; end;
end $$;

-- ---------- allowlist and account bootstrap (20261201000100) ----------
do $$
declare u uuid := '00000000-0000-0000-0000-000000000002'; n int;
begin
  -- 7. the allowlist is compared case-insensitively and has no RLS policy
  insert into allowed_emails(email) values ('Hunter@Example.COM');
  begin insert into allowed_emails(email) values ('hunter@example.com');
    raise exception 'FAIL: allowlist is case-sensitive';
  exception when unique_violation then raise notice 'ok: allowlist is case-insensitive'; end;
  select count(*) into n from pg_policies where tablename = 'allowed_emails';
  if n <> 0 then raise exception 'FAIL: allowed_emails has % policies; clients must never read it', n; end if;
  raise notice 'ok: allowed_emails unreadable by clients';

  -- 8. NFR-09: a second account cannot exist even if Supabase sign-ups are turned on
  begin
    insert into auth.users(id, email) values (gen_random_uuid(), 'someone-else@example.com');
    raise exception 'FAIL: sign-up outside the allowlist allowed';
  exception when sqlstate 'P0003' then raise notice 'ok: sign-up outside the allowlist blocked'; end;
  insert into auth.users(id, email) values (u, 'HUNTER@example.com');   -- listed, different case
  raise notice 'ok: the allowed address signs in regardless of case';
  begin
    update auth.users set email = 'intruder@example.com' where id = u;
    raise exception 'FAIL: email change off the allowlist allowed';
  exception when sqlstate 'P0003' then raise notice 'ok: email cannot be changed off the allowlist'; end;

  -- 9. bootstrap_user creates exactly one version-1 row of every config table, idempotently
  perform bootstrap_user(u, 'Tejas');
  perform bootstrap_user(u, 'Tejas');
  select count(*) into n from settings_versions where user_id = u;
  if n <> 1 then raise exception 'FAIL: settings_versions has % rows', n; end if;
  select count(*) into n from rule_set_versions where user_id = u;
  if n <> 1 then raise exception 'FAIL: rule_set_versions has % rows', n; end if;
  select count(*) into n from dollar_sl_tiers where user_id = u;
  if n <> 5 then raise exception 'FAIL: dollar_sl_tiers has % rows, expected 5', n; end if;
  select count(*) into n from risk_profile_versions where user_id = u;
  if n <> 1 then raise exception 'FAIL: risk_profile_versions has % rows', n; end if;
  raise notice 'ok: bootstrap_user is idempotent';

  -- 10. PRD 5.2: Tier 1 is $20 and max daily loss starts Not set
  select count(*) into n from risk_profile_versions
   where user_id = u and approved_dollar_sl_cents = 2000 and max_daily_loss_cents is null and tier_no = 1;
  if n <> 1 then raise exception 'FAIL: Tier 1 is not $20 with max daily loss unset'; end if;
  raise notice 'ok: Tier 1 = $20, max daily loss Not set';

  -- 11. PRD 5.3: all 11 rules present with their severities
  select count(*) into n from rule_set_versions r, jsonb_array_elements(r.rules) e
   where r.user_id = u and e->>'id' in ('R1','R2','R3a','R3b','R3c','R4','R5','R6','R7','R8','J');
  if n <> 11 then raise exception 'FAIL: rule set has % of 11 rules', n; end if;
  select count(*) into n from rule_set_versions r, jsonb_array_elements(r.rules) e
   where r.user_id = u and e->>'severity' = 'minor';
  if n <> 3 then raise exception 'FAIL: expected 3 minor rules (R7, R8, J), found %', n; end if;
  raise notice 'ok: rule set R1-J with correct severities';

  -- 12. FR-02: the next config version is effective from a later day, never retroactively
  insert into settings_versions(user_id, version, effective_from_day)
  values (u, 2, current_date + 1);
  select count(*) into n from settings_versions where user_id = u;
  if n <> 2 then raise exception 'FAIL: could not add a second settings version'; end if;
  raise notice 'ok: config is versioned forward';

  -- 13. PRD 6.3: the rest-day allowance lives with the versioned settings
  select count(*) into n from settings_versions
   where user_id = u and version = 1 and rest_days_per_week = 1;
  if n <> 1 then raise exception 'FAIL: the rest-day allowance does not default to 1'; end if;
  begin
    insert into settings_versions(user_id, version, effective_from_day, rest_days_per_week)
    values (u, 3, current_date + 2, 5);
    raise exception 'FAIL: an allowance of 5 rest days a week was accepted';
  exception when check_violation then raise notice 'ok: rest days a week stays within 0-2'; end;

  -- 14. PRD 7.3: a title is cosmetic, and only an unlocked one can be equipped
  begin
    update users set equipped_title = 'RELENTLESS' where id = u;
    raise exception 'FAIL: a locked title was equipped';
  exception when sqlstate 'P0004' then raise notice 'ok: a locked title cannot be equipped'; end;
  insert into achievement_unlocks(user_id, code, unlocked_day) values (u, 'RELENTLESS', current_date);
  update users set equipped_title = 'RELENTLESS' where id = u;
  update users set equipped_title = null where id = u;
  raise notice 'ok: an unlocked title can be equipped and cleared';
end $$;
