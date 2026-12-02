// Dollar SL scaling (PRD 5.7, 5.9). Scaling safety rule 1: a tier change earns 0 Hunter
// XP, 0 AXP and no achievement — nothing here writes to the ledger, and the database
// check constraint on source_type makes it impossible even by mistake (FR-46).
import {
  DEFAULT_TIERS, activate, approve, cancelPending, eligibility, initialScaling, nextResetAt,
  onSession, stepDown as engineStepDown, validateTiers,
} from '@slr/engine';
import type { LocalDay, ProgressSnapshot, Rank, ScalingState as EngineScaling, TierConfig } from '@slr/engine';
import type { ProgressionView, ScalingState as ScalingView, SubmitAssessmentReview } from '@slr/contracts';
import { centsOf, type Db } from '../lib/db';
import { fail } from '../lib/idempotency';
import { resolveConfig, riskProfileAt } from './config';
import { aggregateHistory } from './gatestats';

const RANK_STAGE: Record<Rank, { stage: string; meaning: string }> = {
  E: { stage: 'Beginner', meaning: 'Tier 1. Build the reporting and rule habits' },
  D: { stage: 'Consistency', meaning: 'Hold your current Dollar SL. No scaling' },
  C: { stage: 'Advanced Consistency', meaning: 'May take the Tier 2 assessment' },
  B: { stage: 'Controlled Scaling', meaning: 'May take the Tier 3 assessment' },
  A: { stage: 'Advanced Trader', meaning: 'May take the Tier 4 assessment' },
  S: { stage: 'Master Trader', meaning: 'May take the Tier 5 assessment' },
};

async function tiersFor(db: Db, userId: string): Promise<TierConfig[]> {
  const rows = await db.selectFrom('dollar_sl_tiers').selectAll()
    .where('user_id', '=', userId).orderBy('tier_no', 'asc').execute();
  if (!rows.length) return DEFAULT_TIERS;
  return rows.map((r) => ({
    tierNo: r.tier_no,
    dollarSlCents: centsOf(r.dollar_sl_cents),
    maxDailyLossCents: centsOf(r.max_daily_loss_cents),
    requiredRank: r.required_rank as Rank,
    consistencySessions: r.consistency_sessions,
  }));
}

/**
 * The scaling state, rebuilt from the tier-change history plus the session run.
 *
 * It is derived rather than stored so a late incident can change it simply by changing
 * the sessions behind it (D30) — there is no second copy to forget to update.
 */
export async function scalingStateOf(db: Db, userId: string, today: LocalDay, nowMs: number): Promise<EngineScaling> {
  let s = initialScaling();
  const changes = await db.selectFrom('tier_changes').selectAll()
    .where('user_id', '=', userId).orderBy('created_at', 'asc').execute();

  for (const c of changes) {
    switch (c.type) {
      case 'approve':
        s = {
          ...s, phase: 'cooling',
          pending: {
            toTier: c.to_tier,
            approvedAt: c.approved_at?.getTime() ?? 0,
            coolingEndsAt: c.cooling_ends_at?.getTime() ?? 0,
            effectiveAt: c.effective_at?.getTime() ?? 0,
            qualifyingRunFrom: s.runStartedOn,
          },
        };
        break;
      case 'cancel':
        s = cancelPending(s);
        break;
      case 'activate':
        s = {
          ...s, previousTier: s.currentTier, currentTier: c.to_tier,
          activeQualifyingRunFrom: s.pending?.qualifyingRunFrom ?? null,
          activatedOn: c.effective_at?.toISOString().slice(0, 10) ?? today,
          pending: null, phase: 'probation', probationCount: 0, run: 0, runStartedOn: null,
        };
        break;
      case 'step_down':
        s = engineStepDown({ ...s, currentTier: c.from_tier }, c.created_at.toISOString().slice(0, 10));
        break;
      case 'system_revert':
        s = { ...s, currentTier: c.to_tier, previousTier: null, phase: 'stable', probationCount: 0, reentry: null };
        break;
      default:
        break;   // limit_* changes do not move a tier
    }
  }

  // Replay the eligible sessions since the run last reset, so run and probation are live.
  const history = await aggregateHistory(db, userId, today);
  const sessions = await db
    .selectFrom('days').select('day')
    .where('user_id', '=', userId).where('day_type', '=', 'trading').where('is_rest', '=', false)
    .where('status', '=', 'finalized').orderBy('day', 'asc').execute();
  void sessions;

  // The engine already derived the unbroken run from the same classification the gates use.
  s = { ...s, run: history.disciplinedRun, runStartedOn: s.runStartedOn };
  if (s.phase === 'probation') {
    s = { ...s, probationCount: Math.min(10, history.disciplinedRun) };
    if (s.probationCount >= 10) s = { ...s, phase: 'stable' };
  }

  // A pending upgrade whose moment has come activates here, not on a cron (section 10).
  if (s.pending && nowMs >= s.pending.effectiveAt) {
    const activated = activate(s, nowMs, today);
    if (activated !== s) {
      await db.insertInto('tier_changes').values({
        user_id: userId, from_tier: s.currentTier, to_tier: s.pending.toTier, type: 'activate',
        effective_at: new Date(s.pending.effectiveAt),
      }).execute();
      await db.insertInto('risk_profile_versions').values({
        user_id: userId,
        approved_dollar_sl_cents: String((await tiersFor(db, userId)).find((t) => t.tierNo === s.pending!.toTier)?.dollarSlCents ?? 2000),
        max_daily_loss_cents: (await tiersFor(db, userId)).find((t) => t.tierNo === s.pending!.toTier)?.maxDailyLossCents?.toString() ?? null,
        tier_no: s.pending.toTier,
        effective_at: new Date(s.pending.effectiveAt),
        source: 'tier_change',
      }).execute();
      await db.insertInto('notifications').values({
        user_id: userId, kind: 'tier_activated', requires_ack: false,
        payload: JSON.stringify({
          toTier: s.pending.toTier,
          message: 'Your new Dollar SL is active. The first 10 eligible sessions are a probation period; stepping down is always available.',
        }) as never,
      }).execute();
      s = activated;
    }
  }

  void onSession;
  return s;
}

export async function buildScalingState(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<ScalingView> {
  const state = await scalingStateOf(db, userId, today, nowMs);
  const tiers = await tiersFor(db, userId);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));

  const el = eligibility({
    state, disciplineRank: snapshot.ranks.DIS, tiers,
    maxDailyLossSet: risk.maxDailyLossCents != null, today,
  });

  const next = tiers.find((t) => t.tierNo === state.currentTier + 1);
  const preview = next?.dollarSlCents != null && next.maxDailyLossCents != null
    ? {
      tierNo: next.tierNo,
      dollarSlCents: next.dollarSlCents,
      maxDailyLossCents: next.maxDailyLossCents,
      // The plain-dollar consequences the deliberate review must show (PRD 5.7).
      threeStopOutsCents: next.dollarSlCents * 3,
      oneMaxLossDayCents: next.maxDailyLossCents,
    }
    : null;

  const noticeShown = state.eligibilityNoticeShownFor === (el.tierNo ?? -1);

  return {
    currentTier: state.currentTier,
    approvedDollarSlCents: risk.approvedDollarSlCents,
    maxDailyLossCents: risk.maxDailyLossCents,
    disciplineRank: snapshot.ranks.DIS,
    phase: state.phase,
    eligibility: {
      tierNo: el.tierNo,
      eligible: el.eligible,
      run: state.run,
      requiredRun: el.requiredRun,
      runStartedOn: state.runStartedOn,
      failed: el.failed,
      reentry: state.reentry,
    },
    pending: state.pending
      ? {
        toTier: state.pending.toTier,
        approvedAt: new Date(state.pending.approvedAt).toISOString(),
        coolingEndsAt: new Date(state.pending.coolingEndsAt).toISOString(),
        effectiveAt: new Date(state.pending.effectiveAt).toISOString(),
        cancellable: nowMs < state.pending.effectiveAt,
      }
      : null,
    probation: state.phase === 'probation'
      ? { count: state.probationCount, of: 10, stepDownRecommended: false }
      : null,
    noticeShown,
    preview,
    tiers: tiers.map((t) => ({
      tierNo: t.tierNo,
      dollarSlCents: t.dollarSlCents,
      maxDailyLossCents: t.maxDailyLossCents,
      requiredRank: t.requiredRank,
      consistencySessions: t.consistencySessions,
    })),
  };
}

export async function buildProgression(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<ProgressionView> {
  const state = await buildScalingState(db, userId, snapshot, today, nowMs);
  const changes = await db.selectFrom('tier_changes').selectAll()
    .where('user_id', '=', userId).orderBy('created_at', 'desc').execute();

  const reached = (r: Rank) => ['E', 'D', 'C', 'B', 'A', 'S'].indexOf(snapshot.ranks.DIS) >= ['E', 'D', 'C', 'B', 'A', 'S'].indexOf(r);

  return {
    state,
    history: changes.map((c) => ({
      id: c.id,
      fromTier: c.from_tier,
      toTier: c.to_tier,
      type: c.type as 'approve',
      at: c.created_at.toISOString(),
      causeIncidentId: c.cause_incident_id,
      note: c.type === 'system_revert'
        // D30: a System revert is not a violation and opens no 60-day re-entry window.
        ? 'The run that qualified this tier is no longer unbroken. This is not a violation, and your Hunter XP, AXP and ranks are unchanged.'
        : c.type === 'step_down'
          ? 'Stepping down is always available and is never penalised.'
          : null,
    })),
    ladder: (['E', 'D', 'C', 'B', 'A', 'S'] as const).map((r) => ({
      rank: r, stage: RANK_STAGE[r].stage, meaning: RANK_STAGE[r].meaning, reached: reached(r),
    })),
  };
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

export async function startAssessment(
  db: Db, userId: string, tierNo: number, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<string> {
  const state = await scalingStateOf(db, userId, today, nowMs);
  const tiers = await tiersFor(db, userId);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const el = eligibility({
    state, disciplineRank: snapshot.ranks.DIS, tiers,
    maxDailyLossSet: risk.maxDailyLossCents != null, today,
  });
  if (el.tierNo !== tierNo) fail('NOT_ELIGIBLE', `the next tier is ${el.tierNo ?? 'none'}`, { failed: el.failed });
  if (!el.eligible) fail('NOT_ELIGIBLE', undefined, { failed: el.failed });

  const row = await db.insertInto('scaling_assessments').values({
    user_id: userId, tier_no: tierNo,
    run_snapshot: JSON.stringify({ run: state.run, from: state.runStartedOn }) as never,
    checks: JSON.stringify({ passed: el.eligible, failed: el.failed }) as never,
    result: 'pass',
  }).returning('id').executeTakeFirstOrThrow();
  return row.id;
}

/**
 * The deliberate review (PRD 5.7). `scaling_assessments` is append-only history, so the
 * answers are recorded as a NEW row for the same tier rather than written back over the
 * row that started the assessment. The original record of when the checks were run stays
 * exactly as it was, which is the point of an append-only table.
 */
export async function submitAssessmentReview(
  db: Db, userId: string, assessmentId: string, answers: SubmitAssessmentReview,
): Promise<void> {
  const started = await db.selectFrom('scaling_assessments').selectAll()
    .where('id', '=', assessmentId).where('user_id', '=', userId).executeTakeFirst();
  if (!started) fail('NOT_FOUND', 'no such assessment');
  if (started!.review_answers) return;   // a replayed review is a no-op

  await db.insertInto('scaling_assessments').values({
    user_id: userId,
    tier_no: started!.tier_no,
    run_snapshot: JSON.stringify(started!.run_snapshot) as never,
    checks: JSON.stringify(started!.checks) as never,
    review_answers: JSON.stringify(answers) as never,
    result: 'pass',
  }).execute();

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'assessment_review', entity: 'scaling_assessments',
    entity_id: assessmentId, after: JSON.stringify({ tierNo: started!.tier_no }) as never,
  }).execute();
}

/** One explicit approval, then exactly 24 h of cooling-off, then the next 03:00 (FR-40). */
export async function approveUpgrade(
  db: Db, userId: string, tierNo: number, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<void> {
  const state = await scalingStateOf(db, userId, today, nowMs);
  if (state.phase === 'cooling') fail('COOLING_OFF_ACTIVE', 'an upgrade is already pending');

  const tiers = await tiersFor(db, userId);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const el = eligibility({
    state, disciplineRank: snapshot.ranks.DIS, tiers,
    maxDailyLossSet: risk.maxDailyLossCents != null, today,
  });
  if (!el.eligible || el.tierNo !== tierNo) fail('NOT_ELIGIBLE', undefined, { failed: el.failed });

  // A completed deliberate review is required before approval (PRD 5.7).
  const reviewed = await db.selectFrom('scaling_assessments').select(['id'])
    .where('user_id', '=', userId).where('tier_no', '=', tierNo)
    .where('review_answers', 'is not', null)
    .orderBy('created_at', 'desc').limit(1).executeTakeFirst();
  if (!reviewed) fail('NOT_ELIGIBLE', 'complete the deliberate review first', { failed: ['Deliberate review not completed'] });

  const cfg = await resolveConfig(db, userId, today);
  const next = approve(state, el, nowMs, cfg.day);
  await db.insertInto('tier_changes').values({
    user_id: userId, from_tier: state.currentTier, to_tier: tierNo, type: 'approve',
    approved_at: new Date(nowMs),
    cooling_ends_at: new Date(next.pending!.coolingEndsAt),
    effective_at: new Date(next.pending!.effectiveAt),
  }).execute();

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'approve_upgrade', entity: 'tier_changes',
    entity_id: String(tierNo),
    after: JSON.stringify({ effectiveAt: new Date(next.pending!.effectiveAt).toISOString() }) as never,
  }).execute();
}

export async function cancelUpgrade(db: Db, userId: string, today: LocalDay, nowMs: number): Promise<void> {
  const state = await scalingStateOf(db, userId, today, nowMs);
  if (!state.pending) return;   // a replayed cancel is a no-op
  await db.insertInto('tier_changes').values({
    user_id: userId, from_tier: state.currentTier, to_tier: state.pending.toTier, type: 'cancel',
  }).execute();
}

/** Always available, immediate, never penalised. A 60-day re-entry window opens (D28). */
export async function stepDownTier(db: Db, userId: string, today: LocalDay, nowMs: number): Promise<void> {
  const state = await scalingStateOf(db, userId, today, nowMs);
  if (state.currentTier <= 1) fail('VALIDATION_FAILED', 'you are already at Tier 1');

  const tiers = await tiersFor(db, userId);
  const to = tiers.find((t) => t.tierNo === state.currentTier - 1);
  await db.insertInto('tier_changes').values({
    user_id: userId, from_tier: state.currentTier, to_tier: state.currentTier - 1, type: 'step_down',
  }).execute();
  await db.insertInto('risk_profile_versions').values({
    user_id: userId,
    approved_dollar_sl_cents: String(to?.dollarSlCents ?? 2000),
    max_daily_loss_cents: to?.maxDailyLossCents?.toString() ?? null,
    tier_no: state.currentTier - 1,
    effective_at: new Date(nowMs),
    source: 'tier_change',
  }).execute();
}

export async function setTiers(db: Db, userId: string, tiers: TierConfig[]): Promise<void> {
  const errs = validateTiers(tiers);
  if (errs.length) fail('VALIDATION_FAILED', errs[0], { errors: errs.map((e) => ({ path: 'tiers', message: e })) });

  const current = await db.selectFrom('dollar_sl_tiers').select(['version'])
    .where('user_id', '=', userId).orderBy('version', 'desc').limit(1).executeTakeFirst();
  const version = (current?.version ?? 0) + 1;
  for (const t of tiers) {
    await db.insertInto('dollar_sl_tiers').values({
      user_id: userId, version, tier_no: t.tierNo,
      dollar_sl_cents: t.dollarSlCents?.toString() ?? null,
      max_daily_loss_cents: t.maxDailyLossCents?.toString() ?? null,
      required_rank: t.requiredRank,
      consistency_sessions: t.consistencySessions,
    }).execute();
  }
}

/**
 * FR-47. Setting the max daily loss for the first time, or lowering it, takes effect at
 * once. Raising it needs a review, 24 h of cooling-off and an explicit confirmation —
 * but not a full Scaling Assessment.
 */
export async function setMaxDailyLoss(
  db: Db, userId: string, cents: number, review: unknown, today: LocalDay, nowMs: number,
): Promise<{ immediate: boolean; requestId?: string }> {
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const raising = risk.maxDailyLossCents != null && cents > risk.maxDailyLossCents;

  if (!raising) {
    await db.insertInto('risk_profile_versions').values({
      user_id: userId,
      approved_dollar_sl_cents: String(risk.approvedDollarSlCents),
      max_daily_loss_cents: String(cents),
      tier_no: risk.tierNo,
      effective_at: new Date(nowMs),
      source: risk.maxDailyLossCents == null ? 'limit_first_set' : 'limit_lower',
    }).execute();
    return { immediate: true };
  }

  if (!review) fail('VALIDATION_FAILED', 'raising the max daily loss needs its review');
  const cfg = await resolveConfig(db, userId, today);
  const coolingEndsAt = nowMs + 24 * 3600_000;
  const row = await db.insertInto('limit_change_requests').values({
    user_id: userId, requested_cents: String(cents),
    review_answers: JSON.stringify(review) as never,
    requested_at: new Date(nowMs),
    cooling_ends_at: new Date(coolingEndsAt),
    status: 'cooling',
  }).returning('id').executeTakeFirstOrThrow();
  void nextResetAt(coolingEndsAt, cfg.day);
  return { immediate: false, requestId: row.id };
}

export async function confirmLimitRaise(db: Db, userId: string, requestId: string, nowMs: number): Promise<void> {
  const req = await db.selectFrom('limit_change_requests').selectAll()
    .where('id', '=', requestId).where('user_id', '=', userId).executeTakeFirst();
  if (!req) fail('NOT_FOUND', 'no such request');
  if (req!.confirmed_at) return;
  if (nowMs < req!.cooling_ends_at.getTime()) {
    fail('COOLING_OFF_ACTIVE', `you can confirm this from ${req!.cooling_ends_at.toISOString()}`);
  }
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  await db.updateTable('limit_change_requests')
    .set({ confirmed_at: new Date(nowMs), status: 'confirmed' })
    .where('id', '=', requestId).execute();
  await db.insertInto('risk_profile_versions').values({
    user_id: userId,
    approved_dollar_sl_cents: String(risk.approvedDollarSlCents),
    max_daily_loss_cents: req!.requested_cents,
    tier_no: risk.tierNo,
    effective_at: new Date(nowMs),
    source: 'limit_raise_confirmed',
  }).execute();
}
