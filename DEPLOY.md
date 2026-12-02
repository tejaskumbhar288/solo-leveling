# Deploying

Everything below is one-time setup by the operator. Until it is done,
`.github/workflows/deploy.yml` and `backup.yml` are no-ops rather than daily red
crosses: each is gated on a repository **variable**, not a secret.

Nothing here is committed. `.env.example` lists every name; this file says where each
one goes and why.

## 1. Supabase (Mumbai region)

Create the project, then:

```sh
supabase link --project-ref <ref>
supabase db push                       # applies supabase/migrations in order
supabase functions deploy api
```

Set the server-only secrets on the function. These never reach the browser and must
never be given a `VITE_` prefix — CI refuses a commit that does:

```sh
supabase secrets set \
  SUPABASE_DB_URL='postgres://…' \
  SUPABASE_JWT_SECRET='…' \
  ALLOWED_EMAIL='you@example.com' \
  TICK_SECRET="$(openssl rand -hex 32)" \
  VAPID_PUBLIC_KEY='…' VAPID_PRIVATE_KEY='…' VAPID_SUBJECT='mailto:you@example.com'
```

`ALLOWED_EMAIL` is the only address that can sign in. It is checked server-side
against `allowed_emails`, which clients cannot read.

Then point the scheduler at the function, as database settings rather than as
anything written into a migration:

```sql
alter database postgres set app.tick_url   = 'https://<ref>.supabase.co/functions/v1/api/internal/tick';
alter database postgres set app.tick_secret = '<the TICK_SECRET above>';
```

`supabase/migrations/20261203000000_cron.sql` reads those two and schedules the tick.
It contains no secret and skips itself where `pg_cron` is unavailable.

## 2. VAPID keys for Web Push

```sh
pnpm vapid-keys
```

Prints a fresh pair. The public key goes in two places (the function secret
`VAPID_PUBLIC_KEY` and the build-time `VITE_VAPID_PUBLIC_KEY`); the private key goes
only to `supabase secrets set`. Without all three, reminders are quietly off — the
app still shows every message as a System window when it is opened.

## 3. Cloudflare Pages

Create a Pages project named `solo-leveling-rpg`. `apps/web/public/_headers` ships
with the build and sets the caching and the security headers; nothing to configure.

## 4. GitHub

Repository **variables**:

| Variable | Set to | Effect |
|---|---|---|
| `DEPLOY_ENABLED` | `true` | turns on deploy.yml |
| `BACKUPS_ENABLED` | `true` | turns on the nightly backup |

Repository **secrets**:

| Secret | Used by |
|---|---|
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` | deploy |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY` | deploy (build) |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | deploy (Pages) |
| `SUPABASE_DB_URL` | backup (`pg_dump`) |
| `BACKUP_AGE_PUBLIC_KEY` | backup (encryption) |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | backup (upload) |

The deploy runs migrations, then the function, then the app — in that order, so the
API is never newer than its tables and the phone never calls an endpoint that is not
there. It finishes by polling `/health`, which reads a table the migrations create and
answers 503 if it cannot.

## 5. Backup keys

```sh
age-keygen -o backup-key.txt      # keep this file OFF the runner and off this repo
```

`BACKUP_AGE_PUBLIC_KEY` is the `age1…` line. The workflow encrypts to the public half
only, so it creates backups it cannot itself read.

## 6. The restore drill

Not optional, and not yet run — it needs a real dump and the private key:

```sh
aws s3 cp s3://<bucket>/daily/slr-<date>.pgcustom.age . --endpoint-url https://<account>.r2.cloudflarestorage.com
scripts/restore-drill.sh slr-<date>.pgcustom.age backup-key.txt
```

It decrypts, restores into a scratch database, and then checks the copy is usable:
every stored Hunter XP total still equals the sum of its ledger entries, no entry is
negative, and the append-only trigger came back with it. Run it once now and once a
quarter.
