-- Profile and settings (Stage 4 board 10, PRD 6.3, FR-02).
--
-- Two gaps the first migration left: a place for the equipped title, which is cosmetic and
-- must never look like progression, and the weekly rest-day allowance, which belongs with
-- the versioned settings so changing it takes effect from the next day and cannot rewrite
-- a week already finalized.

alter table users add column if not exists equipped_title text;

alter table settings_versions
  add column if not exists rest_days_per_week smallint not null default 1
    check (rest_days_per_week between 0 and 2);

-- A title can only be equipped once its achievement is unlocked. Enforced in the API, and
-- again here, because the whole point of the column is that it is not a reward.
create or replace function enforce_title_unlocked() returns trigger language plpgsql as $$
begin
  if new.equipped_title is null then return new; end if;
  if not exists (
    select 1 from achievement_unlocks u
    where u.user_id = new.id and u.code = new.equipped_title
  ) then
    raise exception 'title % is not unlocked' , new.equipped_title using errcode = 'P0004';
  end if;
  return new;
end $$;

drop trigger if exists users_title_unlocked on users;
create trigger users_title_unlocked before insert or update of equipped_title on users
  for each row execute function enforce_title_unlocked();
