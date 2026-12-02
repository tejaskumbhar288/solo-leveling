# Deploying

One-time setup. Until it is done, `deploy.yml` and `backup.yml` are no-ops rather than
daily red crosses: each is gated on a repository **variable**, not a secret.

Nothing here is committed. `.env.example` lists every name; this says where each goes.

**Stack:** Neon (Postgres) · Cloudflare Workers (API + the scheduler) · Cloudflare
Pages (the app) · Cloudflare R2 (backups) · GitHub Actions (deploy, backup).

## 1. Neon

Create a project in **AWS Asia Pacific (Singapore)** — the closest region Neon offers
to Bangalore; there is no Mumbai, and the region cannot be changed afterwards. Copy
the **pooled** connection string.

Migrations are plain SQL applied with `psql`, the same files in the same order the
test harness uses, so there is no second source of truth:

```sh
for f in db/migrations/*.sql; do psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f "$f"; done
```

The deploy workflow does exactly this, so you only need it by hand the first time (or
not at all).

## 2. Your two secrets

```sh
openssl rand -hex 32            # JWT_SECRET — signs your session token
openssl rand -hex 32            # TICK_SECRET — guards /internal/tick
pnpm passphrase                 # suggests a passphrase
pnpm passphrase '<that one>'    # prints AUTH_PASSPHRASE_HASH
```

The passphrase itself is never stored anywhere — only its PBKDF2 hash. Lose it and
you set a new hash; there is no recovery email, because there is no email.

## 3. Cloudflare Worker (the API)

```sh
cd apps/api
pnpm exec wrangler deploy
for s in DATABASE_URL JWT_SECRET AUTH_PASSPHRASE_HASH ALLOWED_EMAIL TICK_SECRET \
         VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT; do
  pnpm exec wrangler secret put "$s"
done
```

`wrangler.toml` carries a Cron Trigger (`*/15 * * * *`) that runs the job set: day
finalization past the 03:00 reset, the monthly freeze, limit-raise confirmations and
reminders. This replaces pg_cron, which Neon's free plan cannot run — and a Cron
Trigger is better anyway, since it calls `tick()` directly and the tick secret never
travels over the network.

Note the Worker's URL (`https://slr-api.<you>.workers.dev`). `VITE_API_BASE` is that
plus `/api`.

## 4. VAPID keys for Web Push

```sh
pnpm vapid-keys
```

The public key goes in two places (the Worker secret `VAPID_PUBLIC_KEY` and the
build-time `VITE_VAPID_PUBLIC_KEY`); the private key only to `wrangler secret put`.
Without all three, reminders are quietly off — every message still appears as a System
window when you open the app.

## 5. Cloudflare Pages (the app)

Create a Pages project named `solo-leveling-rpg`. `apps/web/public/_headers` ships
with the build and sets the caching and security headers; nothing to configure.

## 6. GitHub

Repository **variables**:

| Variable | Set to | Effect |
|---|---|---|
| `DEPLOY_ENABLED` | `true` | turns on deploy.yml |
| `BACKUPS_ENABLED` | `true` | turns on the nightly backup |

Repository **secrets**:

| Secret | Used by |
|---|---|
| `DATABASE_URL` | deploy (migrations), backup (`pg_dump`) |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | deploy (Worker, Pages) |
| `VITE_API_BASE`, `VITE_VAPID_PUBLIC_KEY` | deploy (build) — neither is secret |
| `API_BASE`, `TICK_SECRET` | the manual tick workflow |
| `BACKUP_AGE_PUBLIC_KEY` | backup (encryption) |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | backup (upload) |

The deploy runs migrations, then the Worker, then the app, and finishes by polling
`/health` — which reads a table the migrations create and answers 503 if it cannot.

## 7. Backup keys

```sh
age-keygen -o backup-key.txt      # keep this OFF the runner and out of this repo
```

`BACKUP_AGE_PUBLIC_KEY` is the `age1…` line. The workflow encrypts to the public half
only, so it creates backups it cannot itself read.

## 8. The restore drill

Not optional, and not yet run — it needs a real dump and the private key:

```sh
aws s3 cp s3://<bucket>/daily/slr-<date>.pgcustom.age . \
  --endpoint-url https://<account>.r2.cloudflarestorage.com
scripts/restore-drill.sh slr-<date>.pgcustom.age backup-key.txt
```

It decrypts, restores into a scratch database, and checks the copy is usable: every
stored Hunter XP total still equals the sum of its ledger entries, no entry is
negative, and the append-only trigger came back with it. Run it once now and once a
quarter.
