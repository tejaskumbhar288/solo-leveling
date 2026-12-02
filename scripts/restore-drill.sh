#!/usr/bin/env bash
# The restore drill (NFR-08).
#
# A backup nobody has restored is a hope, not a backup. This takes an encrypted dump,
# decrypts it, loads it into a scratch database, and then checks the restored copy is
# actually usable: the schema is there, the ledger adds up, and the append-only
# triggers survived the round trip.
#
#   scripts/restore-drill.sh slr-2026-12-02.pgcustom.age ~/.age/backup-key.txt
#
# The identity file is the PRIVATE age key, which exists only where the operator keeps
# it. The backup workflow does not have it and must not.
set -euo pipefail

archive=${1:-}
identity=${2:-}
scratch=${SLR_DRILL_DB:-slr_restore_drill}

if [ -z "$archive" ] || [ -z "$identity" ]; then
  echo "usage: $0 <dump.pgcustom.age> <age-identity-file>" >&2
  exit 2
fi
for tool in age pg_restore psql createdb dropdb; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 2; }
done

work=$(mktemp -d)
cleanup() { rm -rf "$work"; }
trap cleanup EXIT

echo "==> decrypting"
age --decrypt --identity "$identity" --output "$work/dump.pgcustom" "$archive"

echo "==> loading into $scratch"
dropdb --if-exists "$scratch"
createdb "$scratch"
# --no-owner because the roles on this machine are not the ones in the dump. Errors are
# printed rather than swallowed: a restore that "worked" with 400 errors has not worked.
pg_restore --no-owner --no-acl --exit-on-error --dbname "$scratch" "$work/dump.pgcustom"

echo "==> checking the restored copy"
psql -v ON_ERROR_STOP=1 -q -d "$scratch" <<'SQL'
do $$
declare
  n int;
  expected text[] := array['users','days','activity_logs','ledger_entries','day_results','progress_state'];
  t text;
begin
  foreach t in array expected loop
    if to_regclass('public.' || t) is null then
      raise exception 'restored database has no table %', t;
    end if;
  end loop;

  -- Every stored Hunter XP total still equals the sum of its ledger entries (AC-39).
  select count(*) into n
  from progress_state p
  where (p.snapshot->>'totalHxp')::bigint is distinct from coalesce(
    (select sum(amount) from ledger_entries l where l.user_id = p.user_id and l.currency = 'HXP'), 0);
  if n > 0 then
    raise exception '% Hunter(s) restored with a total that does not match the ledger', n;
  end if;

  select count(*) into n from ledger_entries where amount < 0;
  if n > 0 then raise exception '% negative ledger entries in the restored copy', n; end if;

  raise notice 'ok: schema present, ledger sums match, no negative entries';
end $$;
SQL

echo "==> checking the append-only guard came back with it"
if psql -q -d "$scratch" -c "delete from ledger_entries where true" >/dev/null 2>&1; then
  echo "FAIL: the restored database allowed a ledger delete; the trigger did not come back" >&2
  exit 1
fi
echo "ok: the ledger is still append-only"

rows=$(psql -t -A -d "$scratch" -c "select count(*) from ledger_entries")
echo
echo "restore drill passed: $rows ledger entries in $scratch"
echo "drop it with: dropdb $scratch"
