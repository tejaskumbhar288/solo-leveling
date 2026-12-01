# Solo Leveling RPG – Stage 5 Technical Architecture

Dec 1, 2026 · @Tejas Kumbhar · Source of truth: PRD v1.2 (rev 153) and the Stage 4 UI/UX canvas

## Summary

**Recommendation:** a TypeScript monorepo with three parts:

- an installable React PWA;
- a pure, deterministic rules engine package;
- a thin API on Supabase (Postgres, Auth, Edge Functions, pg\_cron).

This runs at about ₹0/month at single-user scale.

The engine is the product's rulebook in code. It has no clock, database or UI inside it. The server runs it as the authority. The app runs the same code only to preview a result ("After saving: …") before you submit.

Raw inputs are the source of truth. Rewards go into an append-only ledger only when a day finalizes. Everything else (streaks, ranks, eligibility, reports) is a projection that can be rebuilt from the raw inputs.

**Sources of truth**

| Source | Version | Governs |
| --- | --- | --- |
| [PRD v1.2](https://claude.ai/artifact/NUkSppxUWFWY9arHHK9LZ8) | rev 153 (D1–D34, AC-01 to AC-71) | Every rule, number and requirement |
| [Stage 4 UI/UX canvas](https://claude.ai/artifact/B4X7C6x9AUZUbqEoKb32FS) | 1796114463-7272 (18 boards) | Every screen, state and piece of wording |

No product rule is changed here. Where the PRD leaves an engineering detail open, the assumption is listed below and also recorded as an ADR in section 14.

**Engineering assumptions (conservative defaults, not product changes)**

| # | Assumption | Why |
| --- | --- | --- |
| A1 | AXP rank adjustment (4.1) uses the attribute rank at the start of the day being finalized | Rank-ups that happen during finalization take effect from the next day, which keeps replay deterministic |
| A2 | The Monthly Report is labelled with its month but frozen only when the month's last day finalizes (03:00 IST on the 2nd). On the 1st it shows as provisional | The last day is still editable on the 1st (6.1) |
| A3 | Daily actual loss = the sum of reported actual losses. A stopped-out trade with no actual loss entered counts at its planned Dollar SL. Actual loss feeds only the risk-overrun process, never XP, ranks or eligibility | Keeps "P&L never enters any check" intact |
| A4 | A late-reported incident on a finalized weekday amends that session's status record as a Violation. It changes no ledger entry | Same two-track rule as OD-8 |
| A5 | A corrective recompute (a bug fix) credits any missing XP as a correction entry. It never subtracts; any excess is recorded as a variance only | Invariant 1 and NFR-07 |
| A6 | Money is stored as integer US cents and XP as integers; no floating point is ever persisted | Determinism (NFR-06) and OD-1 |
| A7 | Only one account can sign in (an email allowlist), but every row carries `user_id` | NFR-09, NFR-10 |

## 1. System architecture and component boundaries

There is one authoritative path for every write. The app sends a command, and the API checks it with the engine and writes it to Postgres. Rewards only reach the ledger through day finalization.

&#91;embedded content: system architecture · phone, Supabase, Postgres, two external services\]

The app works offline from its own cache and replays queued commands when it reconnects. The job runner and the API call the same engine. Backups and push notifications are the only outside services.

**Component boundaries**

| Component | Owns | Never does |
| --- | --- | --- |
| `apps/web` (PWA) | Screens, navigation, local cache, outbox, System window animations | Calculate a credited value; write to the database directly |
| `packages/engine` | Every product rule from PRD sections 3–8 as pure functions over typed inputs | Read the clock, the network or storage; know about React or SQL |
| `packages/contracts` | API request and response types plus Zod validation, shared by app and API | Hold business rules |
| `apps/api` (Edge Function) | Auth check, command handling, transactions, read models, idempotency | Decide a rule itself; it always calls the engine |
| Job runner (same function, `/internal/tick`) | Finalization, tier activation, reminders, reports, analysis | Run anything that isn't idempotent |
| Postgres | Raw inputs, ledger, projections, audit and history, RLS | Hold business logic beyond integrity: constraints, append-only triggers, RLS |

**Dependency rule:** the web app and the API depend on `engine` and `contracts`. `engine` depends on nothing but a date library. That keeps business rules independent of UI components, as the brief requires.

## 2. Technology stack

**Recommendation: Option A, TypeScript end to end on Supabase.** It is the only option where one copy of the rules runs on both the phone (live previews, offline) and the server (authority). It also needs no paid tier to meet NFR-13 (under ₹500/month).

**Backend options evaluated**

| Criterion | A. Supabase + TS Edge Functions | B. FastAPI (Python) + Neon + Render | C. Cloudflare Workers + D1 (SQLite) | D. Firebase (Firestore) |
| --- | --- | --- | --- | --- |
| One rules engine for app previews and server | Yes (same TS package) | No: rules written twice (Python + TS), or no offline previews | Yes | Yes, but rules in Cloud Functions |
| Relational integrity, transactions, append-only triggers | Postgres: full | Postgres: full | SQLite: partial, no row-level security | Document store: weak for a ledger |
| Auth included | Yes (magic link) | Build or add a provider | Build or add a provider | Yes |
| Scheduled jobs | pg\_cron (free) | Render cron is paid; external cron needed | Cron Triggers (free) | Paid (Blaze plan) |
| Free-tier catch | Project pauses after 7 days with no activity | Render free web services sleep (cold starts of 30 s or more) | Lowest limits, but fine | Scheduled functions need billing |
| Fit with your skills | React + TS; SQL | Strongest Python fit | TS | TS |
| Monthly cost at 1 user | ₹0 | ₹0–600 | ₹0 | ₹0+ (billing card required) |

The 7-day pause doesn't apply in practice: daily use and the nightly backup job both count as activity. Option B is the fallback if you'd rather write the server in Python. The engine would then exist twice, and NFR-06 (determinism) would need cross-language golden tests.

**Chosen stack**

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript 5 (strict) everywhere | One type system from database row to screen |
| Monorepo | pnpm workspaces + Turborepo | `apps/web`, `apps/api`, `packages/engine`, `packages/contracts`, `packages/db` |
| Frontend | React 19, Vite, `vite-plugin-pwa` (Workbox) | Matches your React experience; PWA is required by NFR-01 |
| Routing / data | TanStack Router + TanStack Query | Typed routes for 18 screens; cache that persists to IndexedDB |
| Offline store | Dexie (IndexedDB) | Outbox of queued commands + cached read models (NFR-02) |
| Styling | CSS variables from the Stage 4 tokens + CSS Modules | Keeps the exact visual identity; no UI kit to fight |
| Charts | Hand-rolled SVG components | Only a few charts (history step line, balance chart, trends); no library weight |
| Validation | Zod schemas in `contracts` | The same checks run in the app and the API |
| Dates | `@js-temporal/polyfill` (Temporal) | Correct zone math for the 03:00 local reset; no hidden `Date` bugs |
| API | Hono on Supabase Edge Functions (Deno) | Small, typed router that runs the engine package unchanged |
| Database | Postgres 15 (Supabase) + SQL migrations via Supabase CLI | Constraints, triggers, RLS, pg\_cron |
| Query layer | Kysely (typed SQL builder) | Explicit SQL for ledger and projection writes; no ORM magic |
| Auth | Supabase Auth: email magic link, signups disabled, 1 allowed email | Matches NFR-09 |
| Push | Web Push (VAPID) via `web-push`-compatible Deno library | Free; works on Android and on iOS 16.4+ once installed to the home screen |
| Hosting (web) | Cloudflare Pages | Free, global CDN, preview deploy per branch |
| CI/CD | GitHub Actions | Tests, migrations, deploys, nightly backup |
| Testing | Vitest, fast-check, Playwright, pgTAP | See section 12 |
| Observability | Supabase logs + a `job_runs` table + Sentry free tier (errors only, no trading payloads) | Enough for one user; NFR-09 bars analytics on trading data |

## 3. Frontend architecture

The app renders read models from the server and never calculates a credited number itself. It calls `engine` only for previews, labelled as pending exactly as the Stage 4 screens show ("Base Hunter XP · pending", "7 → 8 when today finalizes").

**Folder structure (`apps/web/src`)**

- `app/`: shell, router, providers, tab bar (5 tabs: Status, Quests, Discipline, Reports, Profile)
- `features/<area>/`: one folder per product area: `status`, `quests`, `logging`, `discipline`, `scaling`, `reviews`, `achievements`, `reports`, `profile`, `system-windows`. Each holds its screens, hooks and its slice of the API client
- `ui/`: design-system components built from the Stage 4 boards (Panel, RankBadge, TierRow, Sheet, SystemWindow, Stat, StreakChip, CalendarGrid, StepChart)
- `tokens.css`: colours, type (Rajdhani, Inter, JetBrains Mono), spacing and glow copied from the canvas
- `offline/`: Dexie database, outbox, sync loop, connectivity state

**Routes mapped to the approved boards**

| Route | Stage 4 board | Read model (section 4) |
| --- | --- | --- |
| `/` | Status | `GET /status` |
| `/attributes/:code` | Attributes | `GET /attributes/:code` |
| `/quests` (template from the day) | Quest Board, Weekend Quests, Sunday Strategy | `GET /days/:date/board` |
| sheets over `/quests` | Log Sheets (4) | command responses + engine preview |
| `/discipline` | Trading Dashboard | `GET /discipline/dashboard` |
| `/discipline/session/:date/trade` | Trade Log | `GET /trading/sessions/:date` |
| `/discipline/session/:date/no-trade` | No-Trade Log | same |
| `/discipline/incident` | Weekend Incident | — (command only) |
| `/discipline/progression` | Trading Progression | `GET /scaling/progression` |
| `/discipline/scaling/:step` | Scaling Approval (review, cool, prob, down) | `GET /scaling/state` |
| `/reports/weekly-review/:week` | Weekly Review | `GET /weekly-reviews/:week` |
| `/reports/achievements` | Achievements (+ stats tab) | `GET /achievements`, `GET /reports/monthly/:month` |
| `/reports/analysis` | System Analysis | `GET /analysis` |
| `/profile` | Profile | `GET /settings` |
| global overlay | System States (windows, rest sheet) | `GET /notifications?unseen` |

**State model**

1. **Server state** (TanStack Query) is the only source for credited values: XP, AXP, levels, ranks, streaks, eligibility. It is persisted to IndexedDB, so the Quest Board opens instantly offline (NFR-03).
2. **Outbox** (Dexie): every write is a command with a client-generated UUID, stored before it is sent. A sync loop replays it in order on reconnect. The server deduplicates by that UUID.
3. **Optimistic pending layer:** after a log is saved, the screen shows the engine preview tagged `pending` until the server confirms. Credited values are never shown optimistically.
4. **Local UI state** (React state): form drafts, sheet open/closed, the scaling-approval step.

**System windows.** The server writes notification records (quest complete, day finalized, level up, rank up, achievement, Weekly Raid Clear, calm violation, risk overrun, tier reverted). The app shows them in a queue, one at a time, and dismissing one marks it seen. The risk-overrun window needs an explicit "Acknowledge · close trading today", which sends a command. `prefers-reduced-motion` turns off animations (NFR-12).

**Blocking rules in the UI.** Blocks come from the server's read model, not from screen logic. Examples: the day is finalized, a risk review is outstanding (D33), or raising the Dollar SL needs the scaling flow (AC-30). The UI only reflects them; the API enforces them again.

**Performance budget:** under 180 KB of gzipped JavaScript for the first route. Fonts are self-hosted and subset. Routes are split by tab.

## 4. Backend architecture and API design

The API is one Hono app with three layers: **routes** (parse, authenticate, validate with `contracts`), **application services** (load inputs, call `engine`, write in one transaction), and **repositories** (Kysely SQL). Every command follows the same steps:

1. Verify the JWT and resolve `user_id`. Reject if the email isn't on the allowlist.
2. Look up the `Idempotency-Key` in `command_log`. If it was already processed, return the stored response.
3. Run finalization catch-up for overdue days first (lazy finalization, section 10), so no command ever runs on stale state.
4. Load the inputs, call the engine, and get back a decision (accept, block or the classification) plus a preview.
5. In one transaction: write raw inputs, audit rows and any projection updates; store the response in `command_log`.
6. Return the read model the screen needs, so no second request is required.

Base path `/api/v1`. All bodies are JSON. Times are ISO 8601 UTC, and days are `YYYY-MM-DD` in the user's local day (03:00 reset).

**Queries (GET, read models shaped per screen)**

| Endpoint | Serves |
| --- | --- |
| `/status` | Status: level, XP bar, Hunter Rank + binding cap, five stats, finalized streaks, "today · in progress" |
| `/days/:date/board` | Quest Board: template, five quests with tier progress, pending base Hunter XP, rest-day state, Arise/Return banners |
| `/days/:date` | History day view (read-only once finalized) |
| `/history?month=` | Calendar of outcomes |
| `/attributes/:code` | Stat, AXP, rank, gate checklist, trial state, 30-day AXP trend |
| `/trading/sessions/:date` | Session: plan, check-in, trades, checklist, status (pending or final), blocks |
| `/discipline/dashboard` | Section 5.8 read model incl. risk panel and calendar |
| `/scaling/progression`, `/scaling/state` | Section 5.9; approval state machine (section 7) |
| `/weekly-reviews/:week` | Auto items 1–5, patterns, amendments |
| `/reports/weekly/:week`, `/reports/monthly/:month` | Frozen snapshots (latest version + history) |
| `/analysis` | System Analysis findings with sample, period, minimum |
| `/achievements` | Unlocks with status history (valid, Historically invalidated, Restored) |
| `/ledger?from&to&currency` | Breakdown behind any total (AC-39) |
| `/notifications?unseen` | System window queue |
| `/settings` | Profile & Settings, with versions |
| `/export` | Full JSON export, plus CSV per table (FR-30) |

**Commands (POST/PUT/DELETE, all need an `Idempotency-Key` header)**

| Endpoint | Effect | Main guards |
| --- | --- | --- |
| `POST /logs`, `PATCH /logs/:id`, `DELETE /logs/:id` | Create, edit or delete an activity log (STR, COM, INT, ANA, DIS Study) | Day not finalized (FR-10); last write wins per log by `client_updated_at` |
| `POST /days/:date/rest` | Declare the floating rest day | One per week; before the day resets and before any log (6.3) |
| `POST /trading/sessions/:date/plan` | Pre-session plan | Before the window opens; risk review not outstanding |
| `POST /trading/sessions/:date/check-in` | Window check-in timestamp | Inside the window |
| `POST /trading/sessions/:date/report` | Trades (planned Dollar SL, actual loss, exit type, optional P&L), checklist, journal | R3a auto-checked; risk review outstanding → accepted and recorded as a risk-control bypass (D33) |
| `POST /trading/sessions/:date/no-trade` | Abstention reason, hesitation answer, note | Check-in inside the window |
| `POST /trading/incidents` | Off-schedule or late incident, for any past date | No deadline (D31); starts recalculation (section 9) |
| `POST /trading/risk-overruns/:id/acknowledge` | Acknowledge; closes trading for that day | — |
| `POST /trading/risk-reviews` | Complete the required risk review | Clears the D33 block |
| `POST /scaling/assessments`, `POST /scaling/assessments/:id/review` | Start an assessment; answer the three prompts | Rank, max daily loss set, automatic checks |
| `POST /scaling/approvals`, `POST /scaling/approvals/:id/cancel` | Explicit approval / cancel during cooling-off | Eligible; a deliberate full-screen confirm token |
| `POST /scaling/step-down`, `POST /scaling/not-now` | Step down any time; dismiss the eligibility notice | — |
| `PUT /limits/max-daily-loss` | Set (first time) or lower: immediate. Raise: creates a request with review + 24 h cooling-off + confirm | FR-47 |
| `PUT /settings/*` | Targets, rules, schedule, holidays, tiers, reminders | New version effective next day (FR-02). Raising the Dollar SL returns `SCALING_REQUIRED` (AC-30) |
| `POST /weekly-reviews/:week/submit` | Submit the Sunday review | One per week; edits never pay again |
| `POST /trials/:id/attempts` | Record a Reassessment Trial result | 7-day retry cooldown |
| `POST /titles/equip`, `POST /notifications/:id/seen`, `POST /push-subscriptions` | Cosmetic and delivery | — |
| `POST /import` | Restore from export into an empty account | Account must be empty (AC-38) |
| `POST /admin/recompute` | Corrective recompute; dry run by default | Section 9; owner only |
| `POST /internal/tick` | Job runner entry point | Shared secret from pg\_cron; not reachable with a user JWT |

**Errors** use `application/problem+json` with a stable `code`: `DAY_FINALIZED`, `SCALING_REQUIRED`, `RISK_REVIEW_OUTSTANDING`, `REST_DAY_UNAVAILABLE`, `OUTSIDE_WINDOW`, `NOT_ELIGIBLE` (with the failed checks), `COOLING_OFF_ACTIVE`, `VALIDATION_FAILED`, `CONFLICT`. Codes map one-to-one to the calm wording on the Stage 4 screens.

**Versioning:** URL major version (`/v1`). Changes are additive. `contracts` is the single schema, so the app and the API can't drift apart.

## 5. Database schema

The schema has four kinds of table, and each kind has one write rule:

| Kind | Write rule | Enforced by |
| --- | --- | --- |
| Configuration (versioned) | Insert a new version with `effective_from_day`; never edit a used version | Unique (user, version) + trigger blocking updates once referenced |
| Raw inputs | Editable until the day finalizes; every change also copied to `*_revisions` | Trigger checks `days.status = 'open'` |
| Ledger and history | Append-only | Trigger raises on UPDATE/DELETE; RLS has no update policy |
| Projections | Rebuilt or upserted by the engine output only | Written only by the API's service role |

Every table has `user_id uuid not null` (NFR-10), plus `created_at timestamptz` and RLS `user_id = auth.uid()` for reads. Money is `bigint` cents. XP and AXP are `integer`. Timestamps are UTC `timestamptz`; each stored local day also stores the `tz` in effect (NFR-05).

**Configuration (versioned)**

| Table | Key columns |
| --- | --- |
| `users` | `id`, `display_name`, `created_at` |
| `settings_versions` | `version`, `effective_from_day`, `tz` (default `Asia/Kolkata`), `reset_time` (03:00), reminder times |
| `trading_schedule_versions` | `version`, `effective_from_day`, `weekdays smallint[]` (1–5), `window_start`, `window_end` |
| `market_holidays` | `day`, `note` |
| `categories` | `code` (STR, COM, INT, ANA, DIS), `name`, `is_primary` |
| `day_templates`, `quest_definitions` | template `code` (trading, saturday, sunday, holiday, rest); per category: quest `kind`, tier thresholds `jsonb` (Min/Std/Bonus), base XP per tier |
| `quest_target_versions` | user Standards per category, `effective_from_day` |
| `rule_set_versions`, `rules` | `R1`…`R8`, `J`; `severity` (major/minor), `group` (schedule, strategy, risk, behaviour, journal), `active` |
| `dollar_sl_tiers` | `tier_no` 1–5, `dollar_sl_cents`, `max_daily_loss_cents`, `required_rank`, `consistency_sessions`, `version`; check: rises tier over tier |
| `risk_profile_versions` | `approved_dollar_sl_cents`, `max_daily_loss_cents` (nullable = Not set), `effective_at`, `source_tier_change_id` |
| `limit_change_requests` | Raise of max daily loss: `requested_cents`, `review_answers`, `cooling_ends_at`, `confirmed_at`, `status` |

**Days and raw inputs**

| Table | Key columns |
| --- | --- |
| `days` (PK `user_id, day`) | `day_type`, `template_code`, `is_rest`, the config versions pinned for that day, `status` (open, finalized), `grace_ends_at`, `finalized_at`, `tz` |
| `activity_logs` | `id`, `day`, `category`, `kind`, `occurred_at`, `client_updated_at`, `deleted_at`; typed child tables below |
| typed details | `workout_logs` (type, minutes, intensity), `vocab_words`, `vocab_reviews` (Leitner box 1/3/7/21), `grammar_exercises`, `sentence_rewrites`, `problem_attempts` (name, link, difficulty, topic, independence, is\_revision), `aptitude_sessions` (attempted, correct, seconds, level, areas), `study_sessions` (DIS Study, takeaways), `writing_pieces` |
| `strength_baselines`, `strength_assessments` | four tests; Improvement Index inputs |
| `trading_sessions` (unique `user_id, day`) | `check_in_at`, `report_submitted_at`, `no_trade_reason`, `no_trade_note`, `hesitation`, `journal`, `rule_set_version` |
| `session_plans` | bias, levels, setups, `max_trades`, `planned_dollar_sl_cents`, `saved_at` |
| `trade_entries` | `session_id`, `entry_at`, `planned_dollar_sl_cents`, `actual_loss_cents` (nullable), `exit_type` (stop, target, manual), `pnl_cents` (nullable) |
| `checklist_answers` | `session_id`, `rule_id`, `answer` |
| `trading_incidents` | `day`, `occurred_at`, `reported_at`, `kind` (off\_schedule, late\_session), `rules_broken`, `note` |
| `risk_overruns` | `session_id`, `amount_over_cents`, `slippage_contributed`, `reason`, `acknowledged_at` |
| `risk_reviews` | `overrun_id`, `answers`, `completed_at` |
| `risk_control_bypasses` | `session_id`, `overrun_id`, `recorded_at` (counts as a major risk violation; no new rule ID) |
| `weekly_reviews` | `week_start`, auto snapshot, mistake tags, learnings, focus, focus grade, `submitted_at` |
| `trial_attempts` | `attribute`, `target_rank`, `result`, `attempted_at`, rubric scores |
| `*_revisions` | Copy of each edited or deleted raw row, with `changed_at` and the command ID |

**Ledger and history (append-only)**

| Table | Key columns |
| --- | --- |
| `ledger_entries` | `currency` (HXP, AXP), `attribute`, `amount int` (never negative), `day`, `source_type` (daily\_quests, clear\_bonus, weekly\_challenge, raid\_clear, achievement, trial, return, revival, correction), `source_id`, `rule_ref` (e.g. `PRD-3.3`), `engine_version`, `idempotency_key` unique |
| `tier_changes` | `from_tier`, `to_tier`, `type` (approve, step\_down, system\_revert, cancel, limit\_raise, limit\_lower), `approved_at`, `cooling_ends_at`, `effective_at`, `status`, `cause_incident_id` |
| `scaling_assessments` | `tier_no`, run snapshot, check results, review answers, `result` |
| `achievement_unlocks` | `code`, `unlocked_at`, `ledger_entry_id` |
| `achievement_status_events` | `unlock_id`, `status` (valid, historically\_invalidated, restored), `at`, `cause_id` |
| `rank_events` | `attribute` (or HUNTER), `from_rank`, `to_rank`, `at` (ranks never drop) |
| `weekly_review_amendments` | `review_id`, `amended_at`, `cause_incident_id`, snapshot before and after; original `submitted_at` untouched |
| `report_snapshots` | `kind`, `period`, `version`, `data jsonb`, `supersedes_id` |
| `recalc_runs` | `trigger` (late\_incident, corrective), `from_day`, `diff jsonb`, `started_at`, `finished_at` |
| `audit_log` | `actor` (user, system), `action`, `entity`, `entity_id`, `before`, `after`, `command_id`, `at` |
| `command_log` | `idempotency_key`, `endpoint`, `response`, `processed_at` |

**Projections (rebuildable)**

| Table | Holds |
| --- | --- |
| `progress_state` | total Hunter XP, level, Hunter Rank + binding cap |
| `attribute_state` | per attribute: AXP, stat, rank, gate progress, trial state, Dormant flag |
| `streak_timeline` | per streak type per day: value, cause; versioned by `recalc_run_id` so history is kept |
| `streak_state` | current and best per streak type |
| `day_results` | per finalized day: quest tiers, session status (original + current), Hunter XP breakdown |
| `scaling_state` | current tier, run length, eligibility, probation count, re-entry window end, pending change |
| `weekly_challenge_results` | per week: progress, result, `settled_at`, `amended_result` |
| `analysis_findings` | code, status, evidence, sample, period, minimum, `computed_for_day` |
| `notifications`, `push_subscriptions` | System windows queue; Web Push endpoints |
| `job_runs` | `job`, `key`, `status`, timings (unique `job, key`) |

**Core integrity rules (SQL excerpt)**

```sql
create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  currency text not null check (currency in ('HXP','AXP')),
  attribute text check (attribute in ('STR','COM','INT','ANA','DIS')),
  amount integer not null check (amount >= 0),
  day date not null,
  source_type text not null check (source_type in ('daily_quests','clear_bonus',
    'weekly_challenge','raid_clear','achievement','trial','return','revival','correction')),
  source_id uuid,
  rule_ref text not null,
  engine_version text not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  check ((currency = 'AXP') = (attribute is not null))
);

create function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;

create trigger ledger_append_only before update or delete on ledger_entries
  for each row execute function forbid_change();
-- the same trigger is attached to tier_changes, achievement_status_events,
-- rank_events, weekly_review_amendments, audit_log and *_revisions
```

The guard for FR-46 is also in the schema: `ledger_entries.source_type` has no value for tier, limit or assessment events, so the database itself rejects such entries.

## 6. Progression engine: XP, AXP, ranks and streaks

The engine is one deterministic function per event type. The central one is `finalizeDay`: given the same inputs, it always returns the same ledger entries, projections and notifications (NFR-06). It never reads the clock, so "now" is always an argument.

```ts
// packages/engine/src/finalize.ts
export function finalizeDay(input: {
  day: LocalDay;                 // e.g. '2026-12-01' (03:00 IST reset)
  config: PinnedConfig;          // template, targets, rule set, schedule, tiers for this day
  logs: DayLogs;                 // raw inputs, frozen at finalization
  session: SessionInput | null;  // trading session, trades, checklist, or none
  prior: ProgressSnapshot;       // streaks, ranks, AXP, run, achievements before this day
}): {
  ledger: LedgerEntryDraft[];     // amounts >= 0, with idempotency keys
  next: ProgressSnapshot;
  dayResult: DayResult;           // tiers, session status, XP breakdown
  notifications: SystemEvent[];   // windows to show (day finalized, level up, ...)
}
```

**Modules (`packages/engine/src`)**

| Module | PRD | Responsibility |
| --- | --- | --- |
| `calendar` | 3.1, 6.1, 6.3 | Local day of an instant, day type (trading, Saturday, Sunday, holiday, rest), grace end, Monday–Sunday weeks |
| `quests` | 3.1, 3.2 | Build the five quests from the template; evaluate Min/Std/Bonus from logs |
| `hunterXp` | 3.3 | Base per tier (10/25/35; DIS 15/35/45), Clear Bonus (+15/+30), multiplier, rounding, 258 ceiling |
| `axp` | 4.1 | Per-attribute formulas, rank adjustment (A1), daily caps (DIS 35, STR 90, COM 60, INT 80, ANA 70) |
| `levels` | 4.2 | XP to next level = 100 + 20(L−1); level from total Hunter XP |
| `stats` | 4.1 | Stat = 10 + floor(√AXP), integer square root |
| `ranks` | 4.3, 4.4 | Three locks per attribute (AXP, gates, trial); Hunter Rank = min(LevelRank, Median, Weakest+1, DisciplineRank) and its binding cap |
| `streaks` | 6.2–6.7 | Hunter, Discipline (counts sessions) and attribute streaks; rest freeze; Arise; Return of the Hunter; Dormant |
| `trading` | 5.1–5.5 | Session classification, statuses, incidents, overruns, adherence (section 7) |
| `scaling` | 5.7 | Run, eligibility, approval state machine, probation, re-entry, System revert (section 7) |
| `rewards` | 7.1–7.3 | Weekly challenges, Raid Clear, achievements with status (valid, invalidated, restored), one-off rewards |
| `reviews`, `analysis` | 5.6, 9 | Auto items, patterns, report snapshots, System Analysis findings with minimum samples |

**Finalization order for day D** (runs at 03:00 local on D+2, when the grace period ends):

1. Freeze the raw inputs for D (`days.status = 'finalized'`).
2. If D is an eligible trading day: classify the session (Clean, Abstention, Minor slip, Violation) or mark it Unverified if no report exists (5.4).
3. Evaluate each quest's tier from the logs (3.2).
4. Update streaks in PRD order: rest day freezes all; Hunter streak counts or breaks; Arise or Return applies; Discipline streak counts sessions only; attribute streaks (6.2).
5. Compute the day's Hunter XP from the **updated** Hunter streak (D23): `round_half_up((Σ base + ClearBonus) × StreakMult)`. Write one `daily_quests` ledger entry and one `clear_bonus` entry (the multiplied split is stored in the breakdown).
6. Compute AXP per attribute with the rank at the start of D (A1), cap it, and write one AXP entry per attribute.
7. Recompute level, stats, attribute locks and Hunter Rank. Spawn Reassessment Gate quests when locks 1 and 2 open. Record rank-ups in `rank_events`.
8. Check achievements; pay each newly unlocked one once (25/50/100).
9. Update the scaling state: run, eligibility, probation count (D27), re-entry window (D28).
10. If D is Sunday: settle the weekly challenges and Raid Clear, and freeze the weekly report snapshots (7.1, section 9).
11. Recompute System Analysis (FR-48). Queue notifications ("Day finalized", level up, rank up, achievement, Raid Clear).

**Deterministic arithmetic (OD-1, A6)**

- Multipliers are stored as integer basis points: ×1.00 = 100, ×1.05 = 105, ×1.10 = 110, ×1.15 = 115, ×1.20 = 120.
- Daily Hunter XP = `floor((base × mult + 50) / 100)`. That is round half up on integers: 165 × 105 = 17,325 → 173 (AC-49), and 152.5 → 153 (AC-50).
- AXP formulas with fractions (STR ÷ 1.5 × intensity, INT × independence, ANA × 1.2) use rational integers, scaled by 100 and rounded half up once per attribute per day before the cap. This is recorded in ADR-006.
- `isqrt` for stats; no `Math.sqrt` on stored values.

**Pending versus credited (D23).** Before finalization, the API returns `preview = engine.previewDay(...)`. It runs the same functions with `prior` and today's partial logs, and every value is marked `pending`. Previews never write to the ledger. That is why the Stage 4 screens can show "25 base Hunter XP · pending" and "7 → 8 when today finalizes" without contradicting credited totals.

**Invariant guards inside the engine** (checked after every call and failing loudly in tests and in production):

- Every ledger amount is ≥ 0, and the total Hunter XP and each AXP total never fall (invariant 1).
- Daily quest Hunter XP is ≤ 258 (invariant 5).
- Hunter Rank ≤ Discipline rank (invariant 6).
- No ledger entry has a tier, limit or assessment source (FR-46).
- Ranks in `next` are ≥ ranks in `prior` (approved interpretation 1).

## 7. Trading discipline and risk-management engine

The trading engine judges behaviour only. P&L and actual loss never reach a function that produces XP, a rank or eligibility (invariant 7, A3). It has three parts: session classification, the risk process, and the scaling state machine.

**Session classification** (`classifySession`, run at finalization and as a preview; first match wins):

1. Not an eligible trading day (weekend, holiday, declared rest with no trade) → no session. A trade reported on such a day becomes an **off-schedule incident** (R1, major), never a session (5.1).
2. No report by finalization → **Unverified** (resets the Discipline streak and run; not a violation).
3. Any major rule answered No, an auto-failed R3a (any planned Dollar SL above the approved one), a trade entered after the day's risk overrun (R6), or a recorded risk-control bypass (D33) → **Violation**.
4. Only minor rules broken (R7, R8 Hesitation, J) → **Minor slip** (Disciplined).
5. No trades, check-in inside the window, R8 = Yes → **Abstention**. Patient Hunter credit applies only for "no valid setup", "didn't meet strategy criteria" or "conditions unclear" (D6).
6. Otherwise → **Clean**.

The rule set version pinned to the day is the one used, so later rule edits never change past sessions (FR-15).

**Risk process (D24, D32, D33)**

- R3a is checked automatically on the **planned** Dollar SL. Slippage is stored as `actual_loss − planned` and never fails R3a.
- When the max daily loss is set and the day's actual loss (A3) goes above it, the engine emits `RiskOverrunDetected`. The API then writes `risk_overruns`, queues the calm "Risk overrun" window, and marks the session "trading closed for today".
- An overrun doesn't change the session status or the Discipline streak. Only behaviour does: a later trade that day (R6), a widened or removed stop (R3b), or bypassing the controls.
- Until `risk_reviews.completed_at` is set, `/plan`, `/check-in` and the report screens of the next session return `RISK_REVIEW_OUTSTANDING`, and the UI shows the block. If trades are reported anyway, the API accepts them as accurate records and writes `risk_control_bypasses`. Classification step 3 then makes the session a Violation of the risk-management group. No new rule ID is created.
- Every overrun stays visible in the risk panel, the weekly review item 5, the trading history and the System Analysis "Risk overruns" record.

**Scaling state machine (5.7, D27, D28, D30)**

&#91;embedded content: Dollar SL scaling state machine · 5 states, 2 safe exits\]

The state lives in `scaling_state` and every transition is a `tier_changes` row:

- **Run:** consecutive disciplined, verified eligible sessions at the current tier. Weekends and holidays don't count and don't break it. It resets on a Violation, an Unverified session, an off-schedule incident or a System revert.
- **Eligible** is computed, not stored as a promise. It is true while the rank is enough, the max daily loss is set, and run ≥ the tier's consistency period (30/40/60/80), or 10 inside a 60-day voluntary re-entry window (D28).
- **Approval** needs a confirm token issued by the full-screen summary, so it can't come from a passive tap (section 9 of the PRD). `cooling_ends_at = approved_at + 24 h`; `effective_at` = the first 03:00 local time after that.
- **Probation** counts eligible sessions with no major violation, including a disciplined no-trade session with its reason recorded (D27). A risk violation during probation shows a step-down recommendation; it is never automatic.
- **System revert (D30):** if a recalculation (section 9) finds that the qualifying run no longer holds, the engine emits `cancel` during cooling-off, or `system_revert` after activation, effective immediately. It is never a violation, never opens a re-entry window, and touches no XP, AXP or rank.
- **Guards:** a tier change can never create a ledger entry (FR-46, enforced in the schema). Raising the Dollar SL anywhere, including Settings, returns `SCALING_REQUIRED`. Raising the max daily loss creates a `limit_change_requests` row with its review, cooling-off and confirm (D17).

## 8. Quest and activity logging

A quest is never ticked by hand. Its tier is always computed from raw logs, so a log is the only thing you create, and quests are a view over logs (FR-05, Quest Board wording "nothing is ticked by hand").

**Day lifecycle**

| State | When | What can change |
| --- | --- | --- |
| Not created | Before the first request or job that touches the day | — |
| Open | Created lazily at 03:00 local (or on first touch). Template, targets, rule set and schedule versions are pinned to the day | Logs, session, rest declaration (before any log), incidents |
| Grace | The next local day (D+1), until 03:00 on D+2 | Logs and the session for D can still be edited ("late journal stays with that day", AC-35) |
| Finalized | 03:00 local on D+2, by the job or lazily on the next request | Read-only. Changed only by a late incident (status track) or a corrective recompute (section 9) |

**Logging flow**

1. The sheet validates the form with the `contracts` schema, then calls `engine.previewDay` with the cached snapshot. It shows "After saving: …" with pending values, as on the Log Sheets board.
2. The command is written to the outbox with a UUID, then sent. The perceived save is under 300 ms because the outbox write is local (NFR-03).
3. The API maps the timestamp to its local day with the timezone and reset time in effect (`calendar.localDayOf(instant, tz, '03:00')`). It rejects the command with `DAY_FINALIZED` if that day is closed.
4. The API writes the log and its typed detail, then returns the new board read model with the server's pending preview.

**Typed log kinds and what they feed**

| Kind | Fields | Feeds |
| --- | --- | --- |
| Workout | type, minutes, intensity (light/moderate/hard) | STR tier, STR AXP, Iron Week, Iron Body |
| Vocabulary: new word | word, meaning, example usage | COM tier, AXP, Lexicon Hunt, Wordsmith |
| Vocabulary: review | word, correct?, Leitner box (1/3/7/21 days) | Review quiz, retention, COM gates and trend |
| Grammar exercise, sentence rewrite, writing piece | score / count | COM tier and AXP |
| Problem attempt | name, link, difficulty, topic, independence, revision flag | INT tier, AXP, Dungeon Sweep, gates, analysis |
| Aptitude session | attempted, correct, seconds, level, areas | ANA tier, AXP, Mind Gate, gates, analysis |
| Discipline Study | minutes, takeaways, linked journal entry | Saturday DIS quest, DIS AXP |
| Strength assessment | four tests | Improvement Index, STR trials |
| Trading session | plan, check-in, trades, checklist, journal, or no-trade report | Section 7 |

**Offline and conflicts (NFR-02).** Logs carry `client_updated_at`. The server keeps the newer write per log entry (last write wins), stores the losing version in `*_revisions`, and returns `CONFLICT` only if the day has finalized in the meantime. The app then shows the entry as "not saved: day closed" so it can be filed as a late incident if it was trading-related.

**Extensibility (FR-03, NFR-11).** Categories, templates, quest definitions and tier thresholds are rows. Thresholds are a small declarative `jsonb` shape (e.g. `{"metric":"problems","min":1,"std":5,"bonus":{"any":[{"problems":7},{"problems":5,"revisions":2}]}}`) that `quests.evaluateTier` reads. A new category needs rows plus one metric extractor, with no schema change.

## 9. Historical recalculation and audit log

History has two tracks that never mix (D29, ADR-008):

- **Reward track:** the ledger, achievement unlocks and rank events. It is append-only and is never recalculated downward.
- **Status track:** session status, the Discipline streak timeline, scaling runs and eligibility, achievement validity, weekly reports and reviews. It is recalculated whenever the facts change, and every change is kept as a new version.

**Late incident recalculation** (`recalculateFrom(day)`, triggered by `POST /trading/incidents` for any past date, D31):

1. Record the incident (`trading_incidents.reported_at = now`) and open a `recalc_runs` row.
2. Replay the status track from the incident day to today with the engine. The raw inputs and pinned configs are unchanged, plus the new incident. A finalized weekday session it touches is re-classified as Violation on the status track only (A4).
3. Write a new `streak_timeline` version for the Discipline streak, keeping the old one, then update `streak_state`.
4. Recompute scaling: the run, eligibility and probation. If the qualifying run is broken, emit `cancel` (cooling-off) or `system_revert` (active) as a `tier_changes` row with `cause_incident_id`, plus a notification naming the incident (D30).
5. Re-check achievement conditions. Any no longer met get a `historically_invalidated` status event; the unlock and its ledger entry stay. Any met again later get `restored` at that time, with no new ledger entry (D29, D34).
6. For each affected week: write a `weekly_review_amendments` row (the original `submitted_at` stays; the amendment time is recorded), a new `report_snapshots` version, and an amended weekly challenge result. Already-paid Unbroken Blade and Raid Clear XP stay.
7. Recompute System Analysis. Close the `recalc_runs` row with a diff of everything that changed.

Ranks already reached stay (approved interpretation 1). XP and AXP totals are identical before and after, and a property test asserts it.

**Corrective recompute (bug fixes, A5).** `POST /admin/recompute` replays every finalized day with the current engine version. By default it is a dry run that returns a diff. When applied:

- any missing XP or AXP is credited as a `correction` ledger entry for that day;
- any excess is recorded in the run's diff as a variance and never subtracted;
- projections are rebuilt.

This is the "explicit, logged recompute" in PRD section 11.

**Audit log.** Every command writes an `audit_log` row: actor (user or system), action, entity, before and after, and the command ID. The ledger, tier changes, status events and amendments are also append-only on their own, so a full timeline of any number can be rebuilt. Every Hunter XP or AXP total equals the sum of its ledger entries (NFR-07, AC-39). A nightly job checks this and raises an alert if they differ.

**Rebuild from scratch.** Because raw inputs are the source of truth, `rebuildProjections(user)` can drop and rebuild every projection table from the inputs and the ledger. This is used by import (AC-38) and by the corrective recompute.

## 10. Notifications and scheduled jobs

One scheduler, one entry point. pg\_cron calls `POST /internal/tick` every 15 minutes through `pg_net`, using a shared secret. The tick works out which jobs are due for each user from that user's timezone and reset time. Every job is idempotent on `(job, key)` in `job_runs`, so a retried or duplicated tick does nothing twice.

Correctness doesn't depend on the cron. Every API request first runs **lazy catch-up**: it finalizes overdue days in date order and activates due tier changes before handling the command. If the scheduler stops for a week, the next app open still produces exactly the same results.

**Jobs**

| Job | Due (local time, default IST) | Key | Does |
| --- | --- | --- | --- |
| `finalize-day` | 03:00 on D+2 for day D | `finalize:D` | Section 6 pipeline. On Sunday it also settles weekly challenges and freezes the weekly reports |
| `open-day` | 03:00 | `open:D` | Creates day D with pinned config versions; spawns quests from the template |
| `activate-tier` | first 03:00 after `cooling_ends_at` | `tier:<change id>` | Applies an approved tier: new `risk_profile_versions` row; probation starts |
| `confirm-limit-raise` | when a max-daily-loss raise finishes its 24 h | `limit:<request id>` | Marks it ready for your explicit confirm (never auto-applies) |
| `monthly-report` | 03:00 on the 2nd (A2) | `month:YYYY-MM` | Freezes the Monthly Report snapshot; a provisional view is served on the 1st |
| `reminders` | 16:30 plan, 17:00 window open, 20:15 checklist, 21:30 log nudge (configurable; Should) | `remind:<kind>:D` | Web Push, only on trading days and never on a rest day |
| `integrity-check` | 04:00 | `integrity:D` | Ledger sums = totals; no negative or orphan rows; alerts on mismatch |
| `backup` | 02:00 (GitHub Actions, outside Supabase) | run ID | Encrypted `pg_dump` to Cloudflare R2; keeps 30 daily and 12 monthly copies |

**Two notification channels**

| Channel | Used for | How |
| --- | --- | --- |
| System windows (in app) | Day finalized, quest complete, level up, rank up, achievement, Weekly Raid Clear, calm violation, risk overrun, tier reverted or upgrade cancelled, eligibility notice (once, then never again) | `notifications` rows, shown as a queue on next open; `seen_at` on dismiss |
| Web Push | Reminders, plus a short "System message waiting" for the overrun, revert or cancel notices | VAPID keys in Supabase secrets; the service worker shows it; tapping opens the matching window |

The eligibility notice is sent once per eligibility period, as the PRD's no-nagging rule requires (FR-40, AC-27). Push needs the PWA installed on iOS (16.4+). Without it, every message still appears as an in-app window.

## 11. Authentication and user data security

Sign-in is an email magic link for one allowed address. Sign-ups are disabled, and every request is checked against that allowlist (NFR-09). The data model stays multi-user ready through `user_id` and RLS (NFR-10), so opening it to more users later is a configuration change, not a redesign.

| Area | Control |
| --- | --- |
| Sign-in | Supabase Auth magic link; signups off; allowlist check in the API; 7-day refresh session on your phone; optional TOTP second factor later |
| Session tokens | Short-lived JWT (1 hour) sent as a bearer token; refresh token kept by the Supabase client; no secrets in local storage beyond that |
| Authorization | The API derives `user_id` from the JWT only, never from the request body. RLS (`user_id = auth.uid()`) on every table for reads; the client role has no insert, update or delete policy, so all writes go through the API |
| Internal endpoints | `/internal/tick` and `/admin/*` need a separate secret (tick) or the owner flag (admin); both are rejected for normal user tokens |
| Transport | HTTPS only; HSTS; strict CSP (self + Supabase origin); no third-party scripts |
| Data at rest | Provider encryption at rest; backups encrypted with `age` before upload; the R2 bucket is private |
| Privacy | No analytics SDK. Sentry receives error stack traces only, with request bodies and trading fields scrubbed (NFR-09). No ad or tracking cookies |
| Secrets | VAPID keys, tick secret and backup key in Supabase secrets and GitHub Actions secrets; never in the repo |
| Abuse limits | Per-user rate limit on commands (e.g. 60/min); payload size limits; Zod validation on every input |
| Account data | Full export (JSON + CSV) any time; import into an empty account; a delete-account command that removes every row for the user |
| Dependencies | Renovate or Dependabot updates; `pnpm audit` in CI |

## 12. Testing strategy

Most of the confidence comes from the engine, because the engine is pure and the PRD is precise. Every consistency-matrix row, every invariant and every acceptance criterion becomes an automated test (NFR-14). The pull-request gate fails if any is missing.

| Layer | Tool | What it proves | Target |
| --- | --- | --- | --- |
| Engine unit tests | Vitest | Each formula: tiers, Clear Bonus, multiplier bands, rounding (AC-49, AC-50), AXP formulas and caps, levels, stats, ranks, gates | 100% of rule branches |
| Consistency matrix | Vitest, table-driven | One test per row of PRD section 8 (18 events × 7 effects), generated from a typed copy of the table | Every row |
| Acceptance criteria | Vitest scenario DSL (`given/when/then` over fake days) | AC-01 to AC-71, each named after its ID | Every AC |
| Invariants | fast-check property tests | Over random 120-day histories: XP and AXP never decrease; ranks never drop; daily quest XP ≤ 258; Hunter Rank ≤ Discipline rank; honest reporting is never worse than not reporting; no ledger entry from tier events; replay is identical (determinism) | 1,000 runs per invariant in CI |
| Golden simulation | Vitest snapshot | The PRD's 30-day re-simulation: Level 20, 5,376 Hunter XP, D-Rank Hunter, Hunter streak 25 | Must match exactly |
| Time boundaries | Vitest | 02:59 vs 03:00 IST; Monday journal at 01:30 Tuesday (AC-35); finalization at D+2 03:00; Friday finalizing at Sunday 03:00; week and month edges; a timezone change applies from the next day | All edges |
| Recalculation | Vitest + fast-check | Late incident: ledger unchanged, status track changed, amendments written; OD-9 cancel and revert; Historically invalidated then Restored (AC-61 to AC-65, AC-71) | Every path |
| Database | pgTAP against Supabase local | Append-only triggers raise on update/delete; RLS denies cross-user reads and all client writes; check constraints (FR-46 source types) | Every protected table |
| API contract | Vitest + Hono test client | Each endpoint: validation, idempotency replay, problem codes, guards (`SCALING_REQUIRED`, `RISK_REVIEW_OUTSTANDING`, `DAY_FINALIZED`) | Every endpoint |
| Jobs | Vitest with a fake clock | Duplicate ticks are no-ops; lazy catch-up equals scheduled finalization | — |
| Offline sync | Playwright (offline mode) | Log offline, reconnect, no duplicates; conflict on a finalized day | Main flows |
| End to end | Playwright at 390 × 844 (iPhone 14 profile) | Daily loop, trade and no-trade reports, weekend incident, scaling approval to probation, Sunday review, export and import (AC-38) | Every Stage 4 flow |
| Visual regression | Playwright screenshots vs the Stage 4 renders | Layout, wording and tokens match the approved boards | 18 boards |
| Accessibility | axe-core in Playwright | WCAG AA contrast, 44 px targets, reduced motion (NFR-12) | Zero violations |
| Performance | Lighthouse CI (mobile, 4G) | Quest Board interactive under 2 s (NFR-03) | Budget in CI |

**Test data.** A `scenario` builder creates days, logs and sessions in a few lines, using the PRD's fixtures: Tier 1 at $20, max daily loss Not set unless stated, schedule Mon–Fri 17:00–20:00 IST. Engine tests run in milliseconds, so the whole engine suite stays under 30 seconds.

## 13. Deployment and cost

The MVP runs on free tiers at about **₹0/month**. The only optional cost is a custom domain (about ₹800–1,000 a year). The NFR-13 budget of ₹500/month leaves room for one paid upgrade if it's ever needed.

**Environments**

| Environment | Web | Backend | Data | Deployed by |
| --- | --- | --- | --- | --- |
| Local | Vite dev server | `supabase start` (Docker: Postgres, Auth, Edge runtime) | Seeded scenario data | You |
| Preview | Cloudflare Pages branch URL | Staging Supabase project (free tier allows 2 projects) | Synthetic data only | GitHub Actions on every PR |
| Production | Cloudflare Pages + custom domain (optional) | Production Supabase project, `ap-south-1` (Mumbai) region for latency to Bangalore | Your data | GitHub Actions on merge to `main`, after migrations |

**Pipeline (GitHub Actions)**

1. On PR: typecheck, lint, engine and property tests, pgTAP and API tests against `supabase start`, Playwright against the preview deploy, Lighthouse budget.
2. On merge: `supabase db push` (forward-only migrations, each also tested on a copy of a backup), deploy Edge Functions, deploy Pages. If a migration fails, the deploy stops before the app changes.
3. Nightly: encrypted backup to R2, integrity check report, dependency audit.
4. Monthly: a restore drill. The latest backup goes into staging and the totals are compared (AC-38).

**Cost at single-user scale**

| Service | Plan | Limit that matters | Expected use | ₹/month |
| --- | --- | --- | --- | --- |
| Supabase | Free | 500 MB database, 500k Edge Function calls, pauses after 7 days idle | Under 50 MB/year; about 10k calls/month; used daily | 0 |
| Cloudflare Pages | Free | 500 builds/month | Tens of builds | 0 |
| Cloudflare R2 | Free | 10 GB storage | Under 1 GB of backups | 0 |
| GitHub Actions | Free (private repo: 2,000 min/month) | Minutes | About 600 min/month | 0 |
| Sentry | Developer (free) | 5k errors/month | Few | 0 |
| Domain | Optional | — | — | about 80 |

**Upgrade path if limits are reached:** Supabase Pro ($25/month) adds daily backups with point-in-time recovery and no pausing. It exceeds the ₹500 target, so it's only worth it if the app becomes multi-user. Nothing in the architecture changes with that move.

## 14. Architecture decision records

All 16 ADRs are **Accepted as of 1 Dec 2026**, pending your approval of this document. Each will also be kept as a markdown file in `docs/adr/` in the repo, so later changes get a new ADR instead of edits.

| ADR | Decision | Alternatives rejected | Consequence |
| --- | --- | --- | --- |
| 001 | Mobile-first installable PWA (React + Vite) | Native iOS/Android; React Native | One codebase, free hosting; iOS push needs the home-screen install |
| 002 | Rules live in one pure TypeScript package (`engine`), used by the server as authority and by the app for previews | Rules in SQL; rules in the API only; Python server | Deterministic and testable; no duplicated logic |
| 003 | Supabase: Postgres + Auth + Edge Functions + pg\_cron | FastAPI + Neon; Workers + D1; Firebase | ₹0/month, relational integrity, one vendor; Deno runtime for the API |
| 004 | Raw inputs are the source of truth; projections are rebuildable; the ledger is append-only | Mutable totals; full event sourcing of every UI action | Bug fixes can be replayed; every number is explainable (FR-23) |
| 005 | Rewards are credited only at day finalization; earlier values are previews | Credit-as-you-log with reversals | No credited XP is ever taken back during the grace period (D23) |
| 006 | Integer arithmetic only: basis-point multipliers, round half up once per day per value, money in cents | Floating point; decimals in the database | Exact replays; matches OD-1 |
| 007 | Day = local date with a 03:00 reset in the timezone pinned to that day; engine takes time as an input; Temporal for zone math | Server-local dates; UTC days | Correct boundaries (AC-35); timezone changes apply forward |
| 008 | Two-track history: reward track immutable, status track recalculated with versions | Recalculate everything; never recalculate | Satisfies D25 and D29–D31 without clawbacks |
| 009 | A corrective recompute credits missing value and records excess as variance, never subtracting | Subtract to the "right" number | Invariant 1 holds even across bug fixes |
| 010 | All configuration is versioned with `effective_from_day` and pinned to each day | Edit-in-place settings | Past sessions keep their rules (FR-15); changes apply from the next day (FR-02) |
| 011 | One idempotent 15-minute tick plus lazy catch-up on every request | Per-user exact cron entries; client-triggered jobs | Correct even if cron stops; no double rewards |
| 012 | Offline-first: outbox of commands with UUID idempotency keys; last write wins per log entry | Full CRDT sync; online-only | Meets NFR-02 with little machinery |
| 013 | The client reads through the API; RLS allows reads only; writes only through API commands | Client writes via PostgREST | Business rules can't be bypassed from the app |
| 014 | Scaling is an explicit state machine recorded as append-only `tier_changes` | Flags on the user row | History chart, audit and System revert come for free |
| 015 | Web Push (VAPID) plus in-app System windows; no email or SMS | Email reminders; a paid push service | Free; iOS needs the PWA installed |
| 016 | System Analysis and patterns are rule-based behind an `Insight` interface; AI features come later behind the same interface and never write to the ledger | LLM findings in the MVP | Matches the MVP scope; AI later can't award XP (PRD section 12) |

## 15. Implementation roadmap

The MVP (every Must in PRD section 10) is about **20 weeks** at roughly 10 focused hours a week. That is an estimate to adjust to your real hours. The order puts the engine and its tests before any screen, so the UI never shows a number that hasn't been proven.

&#91;embedded content: implementation roadmap · 8 phases, 7 gates, about 20 weeks\]

Each gate is a hard exit check; the next phase starts only when it passes.

| Phase | Builds | PRD coverage | Exit gate |
| --- | --- | --- | --- |
| P0 Foundations | Monorepo, CI, Supabase local and two projects, migrations for config, days and ledger, auth allowlist, RLS, append-only triggers, design tokens and the `ui/` shell with the tab bar | NFR-09, NFR-10, FR-03 | G1: pgTAP green (append-only, RLS); sign-in works on your phone; empty shell installs as a PWA |
| P1 Engine core | `calendar`, `quests`, `hunterXp`, `axp`, `levels`, `stats`, `streaks` (incl. rest, Arise, Return, Dormant), `finalizeDay`, ledger writer, lazy catch-up, tick | 3, 4.1–4.2, 6, FR-16, FR-17, FR-20, FR-23 | G2: matrix rows for non-trading events, AC-32 to AC-37, AC-39, AC-49 to AC-52, the golden 30-day simulation and the invariant properties all pass |
| P2 Daily loop | Log sheets for STR, COM (vocab SRS), INT, ANA, DIS Study; Quest Board (3 templates); Status; History; offline outbox | FR-04 to FR-10, FR-24, NFR-02 to NFR-04 | G3: a full day logged in under 60 s per entry, offline then synced; screens match the Stage 4 renders |
| P3 Discipline | Trading schedule, plan, check-in, trade and no-trade reports, classification, incidents, dashboard, Weekly Hunter Review with patterns | 5.1–5.6, 5.8, FR-11 to FR-15, FR-36, FR-37, FR-44, FR-45, FR-49 | G4: AC-01 to AC-16 and AC-53 to AC-56 pass; a week of real sessions dogfooded |
| P4 Progression | Attribute ranks (locks, gates), trials, Hunter Rank cap, achievements and titles, weekly challenges, Raid Clear, System windows | 4.3, 4.4, 7, FR-18, FR-19, FR-21, FR-22, FR-28, FR-31 | G5: AC-34, AC-40, every matrix row pass; every System window shows on real events |
| P5 Scaling + risk | Tiers, risk profile, assessment, approval, cooling-off, activation, probation, step-down, re-entry, limit raises, risk overrun, risk review block, late-incident recalculation, System revert | 5.2, 5.3, 5.7, 5.9, FR-35, FR-38 to FR-43, FR-46, FR-47 | G6: AC-17 to AC-31, AC-41 to AC-44, AC-57, AC-59 to AC-71 pass; ledger unchanged under every recalculation property test |
| P6 Reports | Weekly System and Trading reports, Monthly Report with callouts, System Analysis, reminders and Web Push, export and import, backups | 9, FR-25 to FR-27, FR-29, FR-30, FR-48 | G7: AC-38, AC-45 to AC-48 and AC-58 pass; restore drill succeeds |
| P7 Hardening | Full Playwright suite at 390 × 844, visual regression against the 18 boards, accessibility, performance budget, two weeks of daily use, fixes | NFR-01, NFR-03, NFR-12, NFR-14 | Launch: zero open defects in rules; every AC automated; two clean weeks of real use |

**What comes after the MVP** follows PRD section 12 in order: MT5 read-only verification (FR-33), then AI-assisted grading and coaching (FR-34) behind the `Insight` interface, then Shadow Army and the custom categories editor.

## Blocking decisions and traceability

**No blocking decisions remain.** Every open engineering point has a documented default: assumptions A1–A7 and ADR-001 to ADR-016. None changes a product rule. Two choices are worth a glance before P0 starts, but neither blocks:

- **Server language.** This document recommends TypeScript (Option A). If you'd rather write the server in Python (Option B), say so before P0. The engine would then need a Python twin and cross-language golden tests.
- **Weekly hours.** The 20-week estimate assumes about 10 focused hours a week. The phase order stays the same at any pace.

**Existing project structure.** No code repository exists yet. The only inputs are the PRD doc and the Stage 4 canvas (18 `.dc.html` boards plus `canvas.json`). P0 creates the repo; the boards become the visual-regression references in P7.

**Traceability: PRD section → where it is built**

| PRD | Architecture section | Engine module | Tables |
| --- | --- | --- | --- |
| 3 Quests, Hunter XP | 6, 8 | `quests`, `hunterXp` | `day_templates`, `quest_definitions`, `ledger_entries` |
| 4 Progression | 6 | `axp`, `levels`, `stats`, `ranks` | `attribute_state`, `rank_events`, `trial_attempts` |
| 5.1–5.6 Trading | 7 | `trading`, `reviews` | `trading_sessions`, `trade_entries`, `trading_incidents`, `risk_overruns`, `weekly_reviews` |
| 5.7–5.9 Scaling | 7 | `scaling` | `dollar_sl_tiers`, `risk_profile_versions`, `tier_changes`, `scaling_state` |
| 6 Streaks | 6, 10 | `streaks`, `calendar` | `streak_timeline`, `streak_state`, `days` |
| 7 Rewards | 6, 9 | `rewards` | `achievement_unlocks`, `achievement_status_events`, `weekly_challenge_results` |
| 8 Matrix + invariants | 6, 12 | all (guards) | triggers, check constraints |
| 9 Screens + reports | 3, 4, 10 | `reviews`, `analysis` | `report_snapshots`, `analysis_findings`, `notifications` |
| 11 NFRs | 2, 11, 12, 13 | — | `command_log`, `audit_log`, `job_runs` |
| D25, D29–D34 Recalculation | 9 | `recalculate` | `recalc_runs`, amendments, status events |

Next step after your approval: start Stage 6 (Roadmap), or go straight into P0 if you treat section 15 as the roadmap.
