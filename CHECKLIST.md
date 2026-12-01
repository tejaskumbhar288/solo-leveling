# Development checklist

Source of truth: PRD v1.2 rev 153 (D1–D34, AC-01–AC-71) · Stage 4 UI canvas · Stage 5 Technical Architecture.
Legend: [x] done and tested · [~] partly done · [ ] not started.

## Phase P0 — Foundations
- [x] pnpm monorepo, strict TypeScript base config
- [x] Core Postgres migration: versioned config, days, raw inputs, append-only history, projections, RLS read-only policies
- [x] DB integrity tests (real Postgres 16): append-only ledger, duplicate-credit block, FR-46 source check, no negative XP, ranks never drop, finalized day read-only
- [x] DB allowlist tests: a second account is impossible, case-insensitive match, no RLS policy on `allowed_emails`, `bootstrap_user` idempotent, Tier 1 = $20 with max daily loss Not set, 11 rules R1–J
- [x] Supabase local config (`supabase/config.toml`: magic link, sign-ups off, Mumbai in prod), `seed.sql`, auth allowlist migration (`allowed_emails` + `auth.users` trigger + `bootstrap_user`), 15 DB integrity checks
- [x] `packages/contracts`: Zod schemas for all 11 log kinds, every trading / scaling / settings / review command and every Stage 5 read model, the problem+json code table, and the endpoint registry the API router and the typed client are both built from — 30 tests
- [ ] `apps/web` shell: Vite + React + PWA + Stage 4 design tokens + tab bar
- [ ] GitHub Actions CI (engine tests, DB tests, typecheck)

## Phase P1 — Engine core (`packages/engine`) — 66 tests passing
- [x] calendar: local day with 03:00 reset in any IANA zone, finalization at D+2 03:00, day templates, trading window (AC-35)
- [x] Hunter XP: tiers, Clear Bonus, streak multiplier (basis points), round half up, 258 ceiling (AC-32, AC-33, AC-49, AC-50)
- [x] AXP: STR, COM, INT, ANA, DIS formulas, rank adjustment, daily caps
- [x] levels, stats (isqrt), attribute rank locks, Hunter Rank + binding cap (AC-34)
- [x] quest tier evaluation for trading / Saturday / Sunday / holiday / rest templates, review moves to Saturday when Sunday is rest
- [x] streaks: Hunter, Discipline (sessions only), attribute; rest freeze; Arise; Return of the Hunter (AC-09, AC-10, AC-13, AC-37)
- [x] session classification incl. R3a auto-check, R3c inactive when unset, hesitation, journal, patient credit (AC-01–AC-08, AC-17–AC-21)
- [x] risk: slippage, daily actual loss (A3), overrun detection, R6 after overrun, D33 bypass (AC-53–AC-56, AC-68, AC-70)
- [x] scaling state machine: run, eligibility, approval + 24 h + next 03:00, probation (D27), step-down + 60-day re-entry (D28), late-incident cancel / System revert (D30), A8 (AC-21, AC-23–AC-29, AC-60, AC-63, AC-64)
- [x] achievements: 22 of 27 defined; paid once; Historically invalidated → Restored (AC-62, AC-71)
- [x] finalizeDay pipeline with ledger drafts, idempotency keys, events, invariant guards
- [x] property tests (fast-check, 300 random histories): XP/AXP/ranks never fall, ≤258/day, totals = ledger, deterministic replay, Hunter ≤ DIS
- [ ] Mastery gates evaluator (4.3 gate table per attribute) — engine currently takes `gatesPassed` as input
- [ ] Reassessment Gate quest spawn + 7-day retry, trial records
- [ ] Weekly challenges + Raid Clear settlement (7.1) incl. rank-scaled quality bars
- [ ] Remaining achievements: Emotionless Hunter, Wordsmith I–III, Sharp Mind, Balanced Hunter, Monarch's Domain
- [ ] Dormant attributes + revival bonus (6.7)
- [ ] Golden 30-day simulation fixture (Level 20, 5,376 XP, D-Rank)
- [ ] Weekly review auto items + pattern detection (5.6); System Analysis rules (section 9); monthly callouts (D26)
- [ ] Late-incident recalculation orchestrator (`recalculateFrom`) over stored history

## Phase P2–P7 (not started)
- [ ] API (Hono on Supabase Edge Functions): commands, read models, idempotency, lazy finalization, `/internal/tick`
- [ ] Log sheets, Quest Board, Status, History screens (Stage 4 boards)
- [ ] Trading: plan, check-in, trade/no-trade reports, incidents, dashboard, Weekly Hunter Review
- [ ] Scaling screens: progression, assessment, approval, cooling, probation, step-down
- [ ] Reports: weekly, monthly, System Analysis; achievements screen
- [ ] Offline outbox (Dexie) + sync
- [ ] Web Push reminders, System windows
- [ ] Export / import, nightly backup, restore drill
- [ ] Playwright E2E at 390×844, visual regression vs Stage 4, accessibility, Lighthouse

## Assumptions recorded during build
- A1–A7: see Stage 5 document, section "Summary".
- A8: a fresh major violation or Unverified session during cooling-off cancels the pending upgrade (eligibility must hold until activation; consistent with 5.7 and D30).
- A9: a no-trade report without a check-in inside the window is disciplined but earns no Patient Hunter credit.
- A10: the no-trade note counts as the journal for the J rule.
- A11: STR minutes are capped at 90 per day across all workouts, consumed in log order.
- A12: Daily quest Hunter XP is stored as one ledger entry (`daily_quests`) with base, Clear Bonus and multiplier in `meta`, so the rounded total is exact.
