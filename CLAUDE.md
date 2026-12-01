# Solo Leveling RPG — instructions for Claude Code

You are continuing an approved build. Do not re-plan or ask for approval of implementation details.

## Sources of truth (in priority order)
1. PRD v1.2 rev 153 — https://claude.ai/artifact/NUkSppxUWFWY9arHHK9LZ8 (D1–D34, AC-01–AC-71, consistency matrix in section 8)
2. Stage 4 UI/UX canvas — https://claude.ai/artifact/B4X7C6x9AUZUbqEoKb32FS (18 boards at 390×844; exact wording and tokens)
3. Stage 5 Technical Architecture — https://claude.ai/artifact/MA1r8Mawfm3iLWGqayqQug (stack, schema, API, ADR-001–016)
Export the PRD and the Stage 5 doc to `docs/` as Markdown and the canvas boards to `docs/ui/` at the start of the first session.

## Stack (approved)
TypeScript everywhere · pnpm monorepo · React 19 + Vite PWA · TanStack Router/Query · Dexie outbox · Hono on Supabase Edge Functions · Postgres + RLS + pg_cron · Kysely · Zod · Vitest + fast-check + Playwright + pgTAP · Cloudflare Pages.

## Non-negotiable rules
- Business rules live only in `packages/engine` (pure: no clock, no I/O). The API and web app call it; never re-implement a rule elsewhere.
- Credited values (XP, AXP, ranks, streaks, eligibility) are computed only on the server at day finalization. The client shows engine previews marked `pending`.
- The ledger and every history table are append-only (DB triggers). Never subtract XP/AXP; corrections only add (`correction`) and record variance.
- Integer arithmetic only; money in cents; round half up once.
- Day = local date with 03:00 reset in the timezone pinned to that day. Pass `now` into the engine.
- Every write command carries an `Idempotency-Key` (client UUID); `command_log` replays duplicates.
- Never expose the service-role key to the frontend. Secrets via env vars only (`.env.example` lists them).
- Every new rule gets a test named after its AC / PRD section. Keep `CHECKLIST.md` current after each slice.

## Commands
- `pnpm install`
- `pnpm --filter @slr/engine test` — engine tests
- `bash supabase/tests/run.sh` — apply migrations to a scratch local Postgres and run integrity tests (needs `psql` as a superuser)

## Next slice
Continue at the first unchecked items in `CHECKLIST.md`: Phase P0 (Supabase init, contracts, web shell, CI), then P1 leftovers (gates, trials, weekly challenges, golden simulation), then the API.
