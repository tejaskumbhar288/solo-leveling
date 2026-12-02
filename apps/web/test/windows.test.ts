// Board 11 · what each System window is allowed to say.
import { describe, expect, it } from 'vitest';
import type { NotificationView } from '@slr/contracts';
import { windowFor } from '../src/features/system/windows';

const note = (kind: string, payload: Record<string, unknown>, requiresAck = false): NotificationView => ({
  id: '00000000-0000-4000-8000-000000000001',
  kind: kind as NotificationView['kind'],
  payload,
  requiresAck,
  createdAt: '2026-12-02T03:00:00.000Z',
  seenAt: null,
});

describe('day finalized', () => {
  it('reads the engine multiplier as hundredths, so 115 is ×1.15', () => {
    const w = windowFor(note('day_finalized', { day: '2026-12-01', hxp: 190, base: 150, clear: 15, multBp: 115 }))!;
    expect(w.lines.find((l) => l.k.includes('multiplier'))!.v).toBe('×1.15');
    expect(w.lines.at(-1)!.v).toBe('+190 Hunter XP');
  });

  it('a day that credited nothing gets no window to dismiss', () => {
    expect(windowFor(note('day_finalized', { day: '2026-12-01', hxp: 0, base: 0, clear: 0, multBp: 100 }))).toBeNull();
  });
});

describe('the calm windows', () => {
  it('a violation says the Hunter streak continues and no XP was removed', () => {
    const w = windowFor(note('violation', { rules: ['R5'] }))!;
    expect(w.tone).toBe('calm');
    expect(w.title).toContain('R5');
    expect(w.lines).toContainEqual({ k: 'XP removed', v: 'none' });
    expect(w.lines).toContainEqual({ k: 'Hunter streak', v: 'continues' });
  });

  it('D32: an overrun is not misconduct, and its button acknowledges', () => {
    const w = windowFor(note('risk_overrun', { amountOverCents: 1250, slippageContributed: true }, true))!;
    expect(w.lines).toContainEqual({ k: 'Violation', v: 'none · not misconduct' });
    expect(w.lines).toContainEqual({ k: 'Discipline streak', v: 'unchanged' });
    expect(w.lines).toContainEqual({ k: 'Over the limit', v: '$12.50' });
    expect(w.button).toBe('ACKNOWLEDGE · CLOSE TRADING TODAY');
  });

  it('a reverted tier is not counted as a violation and changes no XP', () => {
    const w = windowFor(note('tier_reverted', { from: 2, to: 1, approvedDollarSlCents: 2000, day: '2026-11-20' }))!;
    expect(w.lines).toContainEqual({ k: 'Counted as a violation', v: 'no' });
    expect(w.lines).toContainEqual({ k: 'XP, AXP, ranks', v: 'unchanged' });
    expect(w.lines).toContainEqual({ k: 'Maximum approved Dollar SL', v: '$20' });
  });

  it('going dormant says nothing was taken away', () => {
    const w = windowFor(note('dormant', { attrs: ['STR', 'ANA'] }))!;
    expect(w.tone).toBe('calm');
    expect(w.lines).toContainEqual({ k: 'AXP removed', v: 'none' });
    expect(w.lines[0]!.v).toBe('STRENGTH, ANALYTICAL');
  });
});

describe('the reward windows name the currency', () => {
  it('an achievement pays Hunter XP, never AXP, and is never multiplied', () => {
    const w = windowFor(note('achievement', {
      code: 'RULE_KEEPER', name: 'Rule Keeper', tier: 'Rare',
      condition: '20 Clean sessions, every rule Yes', xp: 50, title: null,
    }))!;
    expect(w.title).toBe('RULE KEEPER · RARE');
    expect(w.lines).toContainEqual({ k: 'Hunter XP (not multiplied, no AXP)', v: '+50' });
  });

  it('a title that comes with an achievement is marked cosmetic', () => {
    const w = windowFor(note('achievement', { code: 'X', name: 'X', tier: 'Epic', xp: 100, title: 'Monarch' }))!;
    expect(w.lines).toContainEqual({ k: 'Title unlocked · cosmetic only', v: 'Monarch' });
  });

  it('a rank-up pays nothing by itself', () => {
    const w = windowFor(note('rank_up', { attr: 'INT', from: 'E', to: 'D' }))!;
    expect(w.title).toBe('INTELLIGENCE E → D');
    expect(w.lines[0]!.k).toContain('Rank-ups pay no XP');
  });

  it('a level-up says levels come from Hunter XP only', () => {
    const w = windowFor(note('level_up', { from: 20, to: 21 }))!;
    expect(w.title).toBe('LEVEL 20 → 21');
    expect(w.body).toContain('never from AXP');
  });

  it('a revival bonus is not multiplied', () => {
    const w = windowFor(note('revived', { attrs: ['STR'], xp: 15 }))!;
    expect(w.lines).toContainEqual({ k: 'Revival bonus (not multiplied)', v: '+15 Hunter XP' });
  });
});

it('a kind with no window of its own returns null rather than an empty one', () => {
  expect(windowFor(note('step_down_recommended', {}))).toBeNull();
  expect(windowFor(note('eligibility', {}))).toBeNull();
});
