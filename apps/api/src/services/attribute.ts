// The Attributes board (3). Every lock of a rank-up, with its real progress.
import { AXP_THRESHOLD, RANKS, TRIAL_XP, rankUpView, statOf } from '@slr/engine';
import type { Attr, LocalDay, ProgressSnapshot } from '@slr/engine';
import type { AttributeView } from '@slr/contracts';
import type { Db } from '../lib/db';
import { aggregateHistory } from './gatestats';

const DOMAIN: Record<Attr, string> = {
  DIS: 'Trading', STR: 'Exercise', COM: 'English', INT: 'NeetCode / DSA', ANA: 'Aptitude',
};

export async function buildAttribute(
  db: Db, userId: string, attr: Attr, snapshot: ProgressSnapshot, today: LocalDay,
): Promise<AttributeView> {
  const history = await aggregateHistory(db, userId, today);
  const view = rankUpView(attr, snapshot.ranks[attr], snapshot.axp[attr], history.gates,
    history.trialAttempts, today,
    { disciplinedRun: history.disciplinedRun, improvementIndexPct: history.improvementIndexPct });

  // A 30-day AXP trend, read off the ledger so it matches what was actually credited.
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  const rows = await db
    .selectFrom('ledger_entries')
    .select(['day', 'amount'])
    .where('user_id', '=', userId).where('currency', '=', 'AXP').where('attribute', '=', attr)
    .where('day', '>=', since)
    .orderBy('day', 'asc')
    .execute();
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.amount);

  return {
    attribute: attr,
    domain: DOMAIN[attr],
    stat: statOf(snapshot.axp[attr]),
    axp: snapshot.axp[attr],
    rank: snapshot.ranks[attr],
    nextRank: view.next,
    locks: {
      axp: view.axp,
      gates: view.gates.map((g) => ({
        id: g.id,
        // "Insufficient data" is said plainly rather than shown as a failed check.
        label: g.insufficientData ? `${g.label} · not enough data yet` : g.label,
        current: g.current,
        required: g.required,
        unit: g.unit === 'flag' ? 'count' : g.unit,
        met: g.met,
      })),
      trial: view.trial.def
        ? {
          attribute: attr,
          targetRank: view.trial.def.targetRank,
          description: view.trial.def.description,
          available: view.trial.available,
          retryAfter: view.trial.retryAfter,
          attempts: view.trial.attempts.map((a) => ({ at: `${a.day}T00:00:00.000Z`, passed: a.passed })),
          passed: view.trial.passed,
          xpOnPass: TRIAL_XP,
        }
        : null,
    },
    trend: Array.from({ length: 30 }, (_, i) => {
      const day = new Date(Date.parse(`${since}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      return { day, axp: byDay.get(day) ?? 0 };
    }),
    dormant: snapshot.dormant.dormant[attr],
    streak: attr === 'DIS' ? snapshot.streaks.discipline : snapshot.streaks.attr[attr],
  };
}

export const axpThresholdFor = (rank: string): number | null =>
  rank in AXP_THRESHOLD ? AXP_THRESHOLD[rank as keyof typeof AXP_THRESHOLD] : null;
export const ALL_RANKS = RANKS;
