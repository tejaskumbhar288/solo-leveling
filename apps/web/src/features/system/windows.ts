// Board 11 · the copy for every System window, in one table.
//
// Each case reads the payload the SERVER actually stored (the engine's SystemEvent, or
// the notification the session flow wrote) — nothing here invents a field. The boards
// are exact about two things and this table keeps both: every reward line says whether
// it is base Hunter XP or AXP, and a window about a violation or an overrun is worded
// calmly. It reports; it never scolds and it never takes XP back.
import type { NotificationView } from '@slr/contracts';

export interface WindowCopy {
  tag: string;
  title: string;
  body: string;
  lines: { k: string; v: string }[];
  /** calm = a plain bordered window; bright gets the accent glow. */
  tone: 'calm' | 'bright';
  button: string;
}

type Payload = Record<string, unknown>;
const s = (p: Payload, k: string, dflt = ''): string => (typeof p[k] === 'string' ? p[k] : dflt);
const n = (p: Payload, k: string, dflt = 0): number => (typeof p[k] === 'number' ? p[k] : dflt);
const list = (p: Payload, k: string): string[] => (Array.isArray(p[k]) ? (p[k] as unknown[]).filter((v): v is string => typeof v === 'string') : []);
const money = (cents: number) => {
  const d = (cents / 100).toFixed(2);
  return `$${d.endsWith('.00') ? d.slice(0, -3) : d}`;
};

const ATTR: Record<string, string> = {
  STR: 'STRENGTH', COM: 'COMMUNICATION', INT: 'INTELLIGENCE',
  ANA: 'ANALYTICAL', DIS: 'DISCIPLINE', HUNTER: 'HUNTER',
};
const attrs = (codes: string[]) => codes.map((c) => ATTR[c] ?? c).join(', ');

/**
 * `null` for a notification with no window of its own — it still sits in the feed.
 * A day that credited nothing also gets no window: "REWARDS CREDITED · +0 Hunter XP"
 * is not news, and a window the Hunter has to dismiss should always have been worth
 * opening.
 */
export function windowFor(note: NotificationView): WindowCopy | null {
  const p = note.payload as Payload;
  switch (note.kind) {
    case 'day_finalized': {
      const total = n(p, 'hxp');
      if (total === 0) return null;
      // multBp is hundredths of a multiple: 115 = ×1.15 (engine scoring.ts).
      const mult = n(p, 'multBp', 100) / 100;
      return {
        tag: 'DAY FINALIZED',
        title: `${s(p, 'day')} · REWARDS CREDITED`,
        body: 'The grace period ended, so the day is locked and credited once.',
        lines: [
          { k: 'Base from quests', v: String(n(p, 'base')) },
          { k: 'Clear Bonus', v: String(n(p, 'clear')) },
          { k: 'Hunter streak multiplier', v: `×${mult.toFixed(2)}` },
          { k: 'Rounded half up', v: `+${total} Hunter XP` },
        ],
        tone: 'bright',
        button: 'CONTINUE',
      };
    }
    case 'level_up':
      return {
        tag: 'LEVEL UP',
        title: `LEVEL ${n(p, 'from')} → ${n(p, 'to')}`,
        body: 'Hunter XP filled the level bar. Levels come from Hunter XP only — never from AXP.',
        lines: [{ k: 'Awarded for the level itself', v: 'no XP' }],
        tone: 'bright',
        button: 'CONTINUE',
      };
    case 'rank_up': {
      const attr = ATTR[s(p, 'attr')] ?? s(p, 'attr');
      return {
        tag: 'RANK UP',
        title: `${attr} ${s(p, 'from')} → ${s(p, 'to')}`,
        body: 'Every lock opened: the AXP threshold and the rank gates.',
        lines: [{
          k: 'Rank-ups pay no XP; a passed Reassessment Trial (C-Rank and up) pays',
          v: '100 Hunter XP',
        }],
        tone: 'bright',
        button: 'CONTINUE',
      };
    }
    case 'achievement': {
      const name = s(p, 'name', s(p, 'code'));
      const title = s(p, 'title');
      return {
        tag: 'ACHIEVEMENT',
        title: `${name.toUpperCase()}${s(p, 'tier') ? ` · ${s(p, 'tier').toUpperCase()}` : ''}`,
        body: s(p, 'condition'),
        lines: [
          { k: 'Hunter XP (not multiplied, no AXP)', v: `+${n(p, 'xp')}` },
          ...(title ? [{ k: 'Title unlocked · cosmetic only', v: title }] : []),
        ],
        tone: 'bright',
        button: 'CONTINUE',
      };
    }
    case 'raid_clear':
      return {
        tag: 'WEEKLY RAID CLEAR',
        title: 'ALL 5 CHALLENGES',
        body: 'Every weekly challenge cleared.',
        lines: [
          { k: '5 challenges × 75 Hunter XP (not multiplied)', v: '+375' },
          { k: 'Raid Clear bonus (not multiplied)', v: '+100' },
        ],
        tone: 'bright',
        button: 'CONTINUE',
      };
    case 'violation': {
      const rules = list(p, 'rules');
      return {
        tag: 'SESSION RECORDED',
        title: rules.length ? `VIOLATION · ${rules.join(', ').toUpperCase()}` : 'VIOLATION RECORDED',
        body: s(p, 'message', 'Thanks for reporting honestly. Your Hunter streak continues.'),
        lines: [
          { k: 'Discipline streak', v: 'reset to 0' },
          { k: 'Scaling run', v: 'reset to 0' },
          { k: 'Hunter streak', v: 'continues' },
          { k: 'XP removed', v: 'none' },
        ],
        tone: 'calm',
        button: 'CONTINUE',
      };
    }
    case 'risk_overrun':
      return {
        tag: 'RISK OVERRUN',
        title: 'DAILY LOSS LIMIT EXCEEDED',
        body: s(p, 'message', 'Your actual loss went past your max daily loss. This is recorded, '
          + 'not a violation. Acknowledge it, stop for today, and complete a short risk review '
          + 'before your next session.'),
        lines: [
          { k: 'Over the limit', v: money(n(p, 'amountOverCents')) },
          { k: 'Slippage contributed', v: p.slippageContributed === true ? 'Yes' : 'No' },
          { k: 'Violation', v: 'none · not misconduct' },
          { k: 'Discipline streak', v: 'unchanged' },
        ],
        tone: 'calm',
        button: 'ACKNOWLEDGE · CLOSE TRADING TODAY',
      };
    case 'dormant': {
      const codes = list(p, 'attrs');
      if (codes.length === 0) return null;
      return {
        tag: 'DORMANT',
        title: codes.length === 1 ? `${attrs(codes)} IS DORMANT` : 'ATTRIBUTES ARE DORMANT',
        body: 'Four active days with nothing logged. Nothing has been lost and no AXP was taken.',
        lines: [
          { k: 'Dormant', v: attrs(codes) },
          { k: 'The first quest back pays a revival bonus', v: '+15 Hunter XP' },
          { k: 'AXP removed', v: 'none' },
        ],
        tone: 'calm',
        button: 'CONTINUE',
      };
    }
    case 'revived': {
      const codes = list(p, 'attrs');
      return {
        tag: 'RETURN OF THE HUNTER',
        title: codes.length === 1 ? `${attrs(codes)} IS BACK` : 'BACK FROM DORMANT',
        body: 'The first quest back after a dormant stretch pays a revival bonus.',
        lines: [
          { k: 'Revived', v: attrs(codes) },
          { k: 'Revival bonus (not multiplied)', v: `+${n(p, 'xp')} Hunter XP` },
        ],
        tone: 'bright',
        button: 'CONTINUE',
      };
    }
    case 'tier_reverted':
      return {
        tag: 'TIER REVERTED',
        title: `TIER ${n(p, 'from')} → TIER ${n(p, 'to')}`,
        body: `A late-reported incident on ${s(p, 'day', 'an earlier day')} broke the run that `
          + 'qualified you for the higher tier, so the System reverted your Dollar SL.',
        lines: [
          { k: 'Maximum approved Dollar SL', v: money(n(p, 'approvedDollarSlCents')) },
          { k: 'Scaling run', v: 'reset to 0' },
          { k: 'Counted as a violation', v: 'no' },
          { k: 'XP, AXP, ranks', v: 'unchanged' },
        ],
        tone: 'calm',
        button: 'CONTINUE',
      };
    default:
      return null;
  }
}
