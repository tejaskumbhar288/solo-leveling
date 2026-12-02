// The Status read model (Stage 4 board 2). Every credited number comes from the stored
// snapshot, which only finalizeDay writes. Today is reported separately as in progress (D23).
import {
  ACHIEVEMENTS, AXP_THRESHOLD, RANKS, dayTypeOf, hunterRank, levelFromTotal, localDayOf, rankAt, rankIndex,
  statOf, streakMultBp, evaluateTiers, emptyLogs,
} from '@slr/engine';
import type { Attr, LocalDay, ProgressSnapshot, Rank } from '@slr/engine';
import type { StatusView } from '@slr/contracts';
import type { Db } from '../lib/db';
import { resolveConfig, riskProfileAt } from './config';
import { buildDayInputs } from './inputs';
import { analysisSummary } from './reports';

const ATTR_ORDER: Attr[] = ['DIS', 'STR', 'COM', 'INT', 'ANA'];

const axpToNextRank = (rank: Rank, axp: number): number | null => {
  const i = rankIndex(rank);
  if (i >= RANKS.length - 1) return null;
  const next = rankAt(i + 1) as Exclude<Rank, 'E'>;
  return Math.max(0, AXP_THRESHOLD[next] - axp);
};

const noteFor = (attr: Attr, axp: number, rank: Rank, dormant: boolean): string => {
  if (dormant) return 'Dormant · the first quest back pays +15';
  const to = axpToNextRank(rank, axp);
  if (to === null) return `${axp.toLocaleString('en-GB')} AXP`;
  const i = rankIndex(rank);
  const next = rankAt(i + 1);
  if (to <= 50) return `${to} AXP to ${next}-Rank`;
  const threshold = AXP_THRESHOLD[next as Exclude<Rank, 'E'>];
  return `${axp.toLocaleString('en-GB')} / ${threshold.toLocaleString('en-GB')} AXP`;
};

export async function buildStatus(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<StatusView> {
  const [user, cfg, analysis] = await Promise.all([
    db.selectFrom('users').select(['display_name', 'equipped_title']).where('id', '=', userId).executeTakeFirst(),
    resolveConfig(db, userId, today),
    analysisSummary(db, userId, snapshot, today),
  ]);

  const level = levelFromTotal(snapshot.totalHxp);
  const hr = hunterRank(level.level, snapshot.ranks);

  // What the next Hunter Rank still needs, each check named as the Status board names it.
  const nextIdx = rankIndex(hr.rank) + 1;
  const nextHunterRank = nextIdx <= RANKS.length - 1
    ? (() => {
      const target = rankAt(nextIdx);
      const ti = rankIndex(target);
      const idx = (Object.values(snapshot.ranks) as Rank[]).map(rankIndex).sort((a, b) => a - b);
      const levelNeeded = [0, 10, 25, 45, 70, 100][ti] ?? 0;
      return {
        rank: target,
        needs: [
          { label: `Level ${levelNeeded}`, met: level.level >= levelNeeded },
          { label: `median attribute ${target}`, met: idx[2]! >= ti },
          { label: `weakest attribute ${rankAt(Math.max(0, ti - 1))}`, met: idx[0]! >= ti - 1 },
          { label: `Discipline ${target}`, met: rankIndex(snapshot.ranks.DIS) >= ti },
        ],
      };
    })()
    : null;

  // Today's board, computed live from the logs: pending, never credited.
  const todayRow = await db
    .selectFrom('days').select(['day_type', 'is_rest'])
    .where('user_id', '=', userId).where('day', '=', today)
    .executeTakeFirst();
  const isRest = todayRow?.is_rest === true;
  const dayType = isRest ? 'rest' : ((todayRow?.day_type as ReturnType<typeof dayTypeOf>) ?? dayTypeOf(today, cfg.day, false));

  const inputs = await buildDayInputs(db, userId, today, cfg);
  const tiers = evaluateTiers({
    type: dayType,
    logs: inputs.logs ?? emptyLogs(),
    sundayIsRest: inputs.sundayIsRest,
    sessionOutcome: null,
    planBeforeWindow: inputs.session?.planBeforeWindow ?? false,
  });
  const questCount = tiers ? Object.keys(tiers).length : 0;
  const atMin = tiers ? Object.values(tiers).filter((t) => t >= 1).length : 0;

  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const session = await db
    .selectFrom('trading_sessions').select(['plan_saved_at', 'report_submitted_at'])
    .where('user_id', '=', userId).where('day', '=', today)
    .executeTakeFirst();

  const windowStart = zonedMs(today, cfg.day.windowStart, cfg.day.tz);
  const windowEnd = zonedMs(today, cfg.day.windowEnd, cfg.day.tz);
  const isTradingDay = dayType === 'trading';
  const secs = (ms: number) => Math.max(0, Math.round(ms / 1000));

  const unseen = await db
    .selectFrom('notifications').select(db.fn.countAll<string>().as('n'))
    .where('user_id', '=', userId).where('seen_at', 'is', null)
    .executeTakeFirst();
  void unseen;

  return {
    displayName: user?.display_name ?? 'Hunter',
    title: titleOf(user?.equipped_title),
    level: level.level,
    xpIntoLevel: level.into,
    xpForLevel: level.need,
    totalHunterXp: snapshot.totalHxp,
    hunterRank: hr.rank,
    cappedBy: hr.cap,
    nextHunterRank,
    attributes: ATTR_ORDER.map((a) => ({
      attribute: a,
      rank: snapshot.ranks[a],
      stat: statOf(snapshot.axp[a]),
      axp: snapshot.axp[a],
      axpToNextRank: axpToNextRank(snapshot.ranks[a], snapshot.axp[a]),
      dormant: snapshot.dormant.dormant[a],
      note: noteFor(a, snapshot.axp[a], snapshot.ranks[a], snapshot.dormant.dormant[a]),
    })),
    streaks: {
      hunter: snapshot.streaks.hunter,
      hunterMultiplierBp: streakMultBp(snapshot.streaks.hunter),
      discipline: snapshot.streaks.discipline,
      bestHunter: snapshot.streaks.best.hunter,
    },
    today: {
      day: today,
      dayType,
      questsAtMinOrBetter: atMin,
      questCount,
      inProgress: true,
    },
    trading: {
      isTradingDay,
      windowStart: cfg.day.windowStart,
      windowEnd: cfg.day.windowEnd,
      opensInSeconds: isTradingDay && nowMs < windowStart ? secs(windowStart - nowMs) : null,
      closesInSeconds: isTradingDay && nowMs >= windowStart && nowMs < windowEnd ? secs(windowEnd - nowMs) : null,
      planSaved: session?.plan_saved_at != null,
      reportSubmitted: session?.report_submitted_at != null,
      approvedDollarSlCents: risk.approvedDollarSlCents,
    },
    // System Analysis is served by its own endpoint; this strip is the same engine answer,
    // counted. On a new account every trend is "insufficient data", so there is no headline.
    analysis,
    serverTime: new Date(nowMs).toISOString(),
  };
}

/** The equipped title is cosmetic and never names a rank (PRD 7.3). */
const titleOf = (code: string | null | undefined): string | null =>
  (code ? ACHIEVEMENTS.find((a) => a.code === code)?.title ?? null : null);

export const todayFor = (nowMs: number, tz: string, resetTime: string): LocalDay =>
  localDayOf(nowMs, tz, resetTime);

function zonedMs(day: LocalDay, hhmm: string, tz: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), h ?? 0, m ?? 0);
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p: Record<string, number> = {};
    for (const part of new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(t))) {
      if (part.type !== 'literal') p[part.type] = Number(part.value);
    }
    t = t - (Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - guess);
  }
  return t;
}
