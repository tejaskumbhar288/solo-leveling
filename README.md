# Solo Leveling RPG

A real-life RPG for one Hunter. Daily quests across five attributes earn XP, levels
and ranks; the day finalizes at 03:00 IST and what it paid is never taken back.

| Attribute | Real activity |
|---|---|
| Strength (STR) | Exercise |
| Communication (COM) | English — vocabulary, grammar, writing |
| Intelligence (INT) | NeetCode / DSA |
| Analytical (ANA) | Aptitude |
| **Discipline (DIS)** — primary | Trading discipline: rule adherence and risk control, **never P&L** |

Mobile-first PWA at 390×844, installable, works offline.

## How it is put together

- `packages/engine` — every rule, pure: no clock, no I/O. The API and the app call it;
  nothing re-implements a rule elsewhere.
- `packages/contracts` — Zod schemas. One registry generates both the router and the
  typed client, so the two cannot drift.
- `apps/api` — Hono, Kysely, Postgres. Credited values are computed here only.
- `apps/web` — React 19, TanStack Router/Query, Dexie outbox.
- `db/` — plain SQL migrations that run on any Postgres.

Two rules the whole design rests on: the ledger is append-only, so a correction adds
and never subtracts; and credited XP comes from the server at day finalization, while
the client shows previews marked `pending`.

## Running it

```sh
pnpm install
pnpm -r test                # 557 unit tests
bash db/tests/run.sh        # schema + integrity, needs a local psql superuser
pnpm --filter @slr/web e2e  # 67 browser tests at 390x844
```

Deploying is two free accounts — see [DEPLOY.md](DEPLOY.md).
