# Solo Leveling RPG — instructions for Claude Code

You are continuing an approved build. Do not re-plan or ask for approval of implementation details.

## Sources of truth (in priority order)
1. PRD v1.2 rev 153 — https://claude.ai/artifact/NUkSppxUWFWY9arHHK9LZ8 (D1–D34, AC-01–AC-71, consistency matrix in section 8)
2. Stage 4 UI/UX canvas — https://claude.ai/artifact/B4X7C6x9AUZUbqEoKb32FS (18 boards at 390×844; exact wording and tokens)
3. Stage 5 Technical Architecture — https://claude.ai/artifact/MA1r8Mawfm3iLWGqayqQug (stack, schema, API, ADR-001–016)
Export the PRD and the Stage 5 doc to `docs/` as Markdown and the canvas boards to `docs/ui/` at the start of the first session.

## Stack (approved)
TypeScript everywhere · pnpm monorepo · React 19 + Vite PWA · TanStack Router/Query · Dexie outbox · Hono as a **Vercel** function · **Neon** Postgres · Kysely · Zod · Vitest + fast-check + Playwright. Two vendors, both free.

**Moved off Supabase (Dec 2026)**, and keep it simple: this is one person's app, not a
platform. Neon has no `pg_net` and no `pg_cron` on the free plan, so the scheduler is a
Vercel cron hitting `/internal/tick` (which also accepts a bare GET with a bearer
token, because that is all a scheduler sends). Sign-in is one passphrase checked
against a PBKDF2 hash, with the API signing its own token — no auth vendor at either
end. Migrations live in `db/`, are plain SQL, and run on any Postgres;
`db/migrations/20261130000000_auth_shim.sql` supplies `auth.uid()` where the platform
has not.

**Cloudflare Workers was tried and rejected**: the free tier kills any request over
10 ms of CPU and this API measures ~30 ms (`/status`), with PBKDF2 alone at 276 ms.
Don't reach for it again without checking that number.

## Non-negotiable rules
- Business rules live only in `packages/engine` (pure: no clock, no I/O). The API and web app call it; never re-implement a rule elsewhere.
- Credited values (XP, AXP, ranks, streaks, eligibility) are computed only on the server at day finalization. The client shows engine previews marked `pending`.
- The ledger and every history table are append-only (DB triggers). Never subtract XP/AXP; corrections only add (`correction`) and record variance.
- Integer arithmetic only; money in cents; round half up once.
- Day = local date with 03:00 reset in the timezone pinned to that day. Pass `now` into the engine.
- Every write command carries an `Idempotency-Key` (client UUID); `command_log` replays duplicates.
- Never expose a server secret to the frontend. Only `VITE_API_BASE` and `VITE_VAPID_PUBLIC_KEY` reach the browser; `DATABASE_URL`, `JWT_SECRET`, `AUTH_PASSPHRASE_HASH` and `TICK_SECRET` are server environment variables. CI refuses a `VITE_`-prefixed secret (`.env.example` lists them all).
- Every new rule gets a test named after its AC / PRD section. Keep `CHECKLIST.md` current after each slice.

## Commands
- `pnpm install`
- `pnpm --filter @slr/engine test` — engine tests
- `bash db/tests/run.sh` — apply migrations to a scratch local Postgres and run integrity tests (needs `psql` as a superuser)
- `pnpm passphrase` — print the sign-in hash; `pnpm vapid-keys` — print a Web Push key pair

## Next slice
The build is complete; `CHECKLIST.md` has no unchecked items. What remains needs the
operator, not code: a Neon project, a Cloudflare account, the sign-in passphrase and
an age key pair for backups (`DEPLOY.md` walks through all of it), then the restore
drill, which is the one part of the backup path that cannot be proven without them.
