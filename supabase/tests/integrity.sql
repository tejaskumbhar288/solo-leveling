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
