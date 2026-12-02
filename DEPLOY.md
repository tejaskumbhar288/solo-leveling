# Getting it on your phone

Two accounts, both free, neither needs a card.

| | |
|---|---|
| **Neon** | the database — you already have a project |
| **Vercel** | the app and the API, one deploy |

That is the whole stack. (R2 and GitHub Actions below are for nightly backups — worth
doing eventually, not needed to start.)

---

## 1. Neon

Copy the **pooled** connection string from your project, and change `sslmode=require`
to `sslmode=verify-full`. That is `DATABASE_URL`.

`require` encrypts the connection but does not check that the server on the other end
is really Neon; `verify-full` checks the certificate too. node-postgres warns about
this, and it is a one-word fix.

Migrations go over the **direct** (unpooled) endpoint — the same host without
`-pooler` — because the pooled one runs PgBouncer in transaction mode and schema
changes belong on a session connection.

## 2. Three secrets, generated on your machine

```sh
openssl rand -hex 32            # JWT_SECRET  — signs your session token
openssl rand -hex 32            # TICK_SECRET — guards the scheduled job endpoint
pnpm passphrase                 # suggests a passphrase; write it down
pnpm passphrase '<that one>'    # prints AUTH_PASSPHRASE_HASH
```

The passphrase itself is never stored — only its hash. There is no recovery email,
because there is no email: lose it and you set a new hash.

## 3. Vercel

Import the repository. Vercel will detect **two** applications (`apps/api` as Hono,
`apps/web` as Vite) and offer the **Services** preset — take it. `vercel.json`
already declares both, routes `/api/*` to the API and everything else to the app, and
gives the app a catch-all so deep links like `/quests` resolve.

Leave **Root Directory** as `./`. Do not import either app as a standalone project:
they ship as one deployment so the frontend and backend can never be out of step.

What `vercel.json` is doing, since JSON cannot carry comments and Vercel's schema
rejects a `comment` key:

- **`rewrites` order matters.** `/api/(.*)` must come before the `/(.*)` catch-all,
  and routing into a service is final — if the API returns 404, Vercel does not fall
  through to the app.
- **No path stripping.** A service receives the *original* request path, and Hono's
  `basePath` is already `/api/v1`, so the two line up as they are.
- **The app's own catch-all** (`/(.*)` → `/index.html`) is what makes deep links like
  `/quests` resolve; without it they 404, because they are routes in the app rather
  than files on disk.
- **`crons`** runs the job set once a day at 21:45 UTC = 03:15 IST, just past the
  reset.

Then set these as Environment Variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | from Neon |
| `JWT_SECRET` | from step 2 |
| `TICK_SECRET` | from step 2 |
| `CRON_SECRET` | **the same value as `TICK_SECRET`** — Vercel's scheduler sends this |
| `AUTH_PASSPHRASE_HASH` | from step 2 |
| `ALLOWED_EMAIL` | your address |
| `VITE_API_BASE` | `https://<your-app>.vercel.app/api` |

Deploy. `vercel.json` already tells it to build the web app, serve `/api/*` from the
function, and run the job set once a day at 03:15 IST.

Then open the URL on your phone and **Add to Home Screen**. That installs it as an
app: full screen, its own icon, works offline.

## 4. The migrations

Once, from your machine:

```sh
for f in db/migrations/*.sql; do psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f "$f"; done
```

After that `.github/workflows/deploy.yml` does it on every push, if you set the
repository variable `DEPLOY_ENABLED=true` and the secret `DATABASE_URL`.

Check it worked: `curl https://<your-app>.vercel.app/api/v1/health` → `{"ok":true,"db":true}`.

---

## Optional: Web Push reminders

```sh
pnpm vapid-keys
```

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and
`VITE_VAPID_PUBLIC_KEY` in Vercel. Without them reminders are simply off — every
message still appears as a System window when you open the app. Turn push on per
device from Profile → Notifications.

Note the free Vercel plan allows one cron a day, so reminders fire on that single run
rather than at four separate times. If you want the 16:30 / 17:00 / 20:15 / 21:30
nudges on time, that needs a scheduler that can run every 15 minutes.

## Optional: nightly backups

Neon's free plan has no automated backups, so this is the only copy you would have.

```sh
age-keygen -o backup-key.txt      # keep this file OFF GitHub
```

GitHub repository **variable** `BACKUPS_ENABLED=true`, and **secrets**
`DATABASE_URL`, `BACKUP_AGE_PUBLIC_KEY` (the `age1…` line), `R2_ACCOUNT_ID`,
`R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. The workflow encrypts to the
public half only, so it creates backups it cannot itself read. Note R2 asks for a card
on file even inside its free tier.

Then prove it works, once, and once a quarter after that:

```sh
scripts/restore-drill.sh slr-<date>.pgcustom.age backup-key.txt
```

Until that has been run, the backups are a hope rather than a backup.
