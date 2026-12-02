// Profile and settings through the API (Stage 4 board 10, FR-02, FR-03, AC-30, PRD 5.3, 6.3).
//
// The rule under test everywhere here is FR-02: a setting changed today applies from
// TOMORROW, and the version a finalized day pinned is never touched.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoardView, SettingsView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
const nowMs = Date.parse('2026-12-02T10:15:00+05:30');
const TODAY = '2026-12-02';
const TOMORROW = '2026-12-03';

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

async function hunter() {
  const id = uuid();
  await seedUser(db, ALLOWED_EMAIL, id);
  const token = await tokenFor(ALLOWED_EMAIL, id);
  const call = (method: string, path: string, body?: unknown) =>
    app().request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': uuid() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const settings = async () => SettingsView.parse(await (await call('GET', '/settings')).json());
  await call('GET', '/status');
  // bootstrap_user stamps version 1 with current_date; pin it to the test's "today" so the
  // assertions are about FR-02 and not about the machine's calendar.
  for (const t of ['settings_versions', 'trading_schedule_versions', 'quest_target_versions', 'rule_set_versions'] as const) {
    await db.updateTable(t).set({ effective_from_day: '2026-11-01' }).where('user_id', '=', id).execute();
  }
  return { id, call, settings };
}

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('GET /settings', () => {
  it('answers with the whole board: identity, schedule, targets, rules, risk and baselines', async () => {
    const h = await hunter();
    const s = await h.settings();

    expect(s.displayName).toBe('Tejas');
    expect(s.general.tz).toBe('Asia/Kolkata');
    expect(s.general.resetTime).toBe('03:00');
    expect(s.general.reminders).toEqual({ plan: '16:30', window: '17:00', checklist: '20:15', nudge: '21:30' });
    expect(s.schedule.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(s.schedule.windowStart).toBe('17:00');
    expect(s.schedule.windowEnd).toBe('20:00');
    expect(s.rules.rules.map((r) => r.id)).toEqual(
      ['R1', 'R2', 'R3a', 'R3b', 'R3c', 'R4', 'R5', 'R6', 'R7', 'R8', 'J'],
    );
    expect(s.targets.targets.STR.minMinutes).toBe(15);
    expect(s.restDaysPerWeek).toBe(1);
    expect(s.strengthBaselines).toBeNull();
    expect(s.pendingFrom).toBeNull();
  });

  it('PRD 5.2 — Tier 1 is $20 and the Dollar SL is not editable here (AC-30)', async () => {
    const h = await hunter();
    const s = await h.settings();
    expect(s.risk.tierNo).toBe(1);
    expect(s.risk.approvedDollarSlCents).toBe(2000);
    expect(s.risk.maxDailyLossCents).toBeNull();
    expect(s.risk.dollarSlEditable).toBe(false);
    expect(s.risk.tiers.map((t) => t.requiredRank)).toEqual(['E', 'C', 'B', 'A', 'S']);
  });

  it('only the newest tier version is the configuration, not every row ever written', async () => {
    const h = await hunter();
    await h.call('PUT', '/settings/tiers', {
      tiers: [
        { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
        { tierNo: 2, dollarSlCents: 3000, maxDailyLossCents: 6000, requiredRank: 'C', consistencySessions: 30 },
      ],
    });
    const s = await h.settings();
    expect(s.risk.tiers).toHaveLength(2);
    expect(s.risk.tiers[1]!.dollarSlCents).toBe(3000);
  });
});

describe('FR-02 — a change applies from the next day, never to a day already open', () => {
  it('a new schedule version starts tomorrow and is reported as pending', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/schedule', {
      weekdays: [1, 2, 3, 4], windowStart: '18:00', windowEnd: '21:00',
    });
    expect(res.status).toBe(200);

    const s = SettingsView.parse(await res.json());
    expect(s.schedule.version).toBe(2);
    expect(s.schedule.effectiveFromDay).toBe(TOMORROW);
    expect(s.pendingFrom).toBe(TOMORROW);
  });

  it("today's day row keeps the version it pinned when it opened", async () => {
    const h = await hunter();
    const before = await db.selectFrom('days').select('schedule_version')
      .where('user_id', '=', h.id).where('day', '=', TODAY).executeTakeFirst();
    await h.call('PUT', '/settings/schedule', { weekdays: [1], windowStart: '09:00', windowEnd: '10:00' });
    const after = await db.selectFrom('days').select('schedule_version')
      .where('user_id', '=', h.id).where('day', '=', TODAY).executeTakeFirst();
    expect(after!.schedule_version).toBe(before!.schedule_version);
  });

  it("today's trading window is unchanged by a change made today", async () => {
    const h = await hunter();
    await h.call('PUT', '/settings/schedule', { weekdays: [1, 2, 3, 4, 5], windowStart: '18:00', windowEnd: '21:00' });
    const board = BoardView.parse(await (await h.call('GET', `/days/${TODAY}/board`)).json());
    const dis = board.quests.find((q) => q.attribute === 'DIS');
    expect(JSON.stringify(dis)).toContain('17:00');
  });

  it('editing twice on the same day revises the pending version rather than stacking rows', async () => {
    const h = await hunter();
    await h.call('PUT', '/settings/schedule', { weekdays: [1], windowStart: '18:00', windowEnd: '21:00' });
    await h.call('PUT', '/settings/schedule', { weekdays: [2], windowStart: '19:00', windowEnd: '22:00' });
    const rows = await db.selectFrom('trading_schedule_versions').selectAll()
      .where('user_id', '=', h.id).orderBy('version', 'asc').execute();
    expect(rows).toHaveLength(2);
    expect(rows[1]!.weekdays).toEqual([2]);
    expect(rows[1]!.window_start.slice(0, 5)).toBe('19:00');
  });

  it('a new rule set starts tomorrow, so a session reported today keeps the rules it answered', async () => {
    const h = await hunter();
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/rules', {
      rules: [
        { id: 'R1', severity: 'major', group: 'schedule', text: 'Only scheduled days', active: true, autoChecked: false, requiresMaxDailyLoss: false },
        { id: 'R9', severity: 'minor', group: 'behaviour', text: 'No screen before the window', active: true, autoChecked: false, requiresMaxDailyLoss: false },
      ],
    })).json());
    expect(s.rules.version).toBe(2);
    expect(s.rules.effectiveFromDay).toBe(TOMORROW);
    expect(s.rules.rules.map((r) => r.id)).toEqual(['R1', 'R9']);

    // The day open right now still points at version 1, with all eleven rules.
    const day = await db.selectFrom('days').select('rule_set_version')
      .where('user_id', '=', h.id).where('day', '=', TODAY).executeTakeFirstOrThrow();
    expect(day.rule_set_version).toBe(1);
  });
});

describe('PUT /settings/rules', () => {
  it('refuses a set with no active rule, because a session would have nothing to answer', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/rules', {
      rules: [{ id: 'R1', severity: 'major', group: 'schedule', text: 'x', active: false, autoChecked: false, requiresMaxDailyLoss: false }],
    });
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toMatch(/at least one rule/);
  });

  it('refuses two rules with the same id', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/rules', {
      rules: [
        { id: 'R1', severity: 'major', group: 'schedule', text: 'a', active: true, autoChecked: false, requiresMaxDailyLoss: false },
        { id: 'R1', severity: 'minor', group: 'journal', text: 'b', active: true, autoChecked: false, requiresMaxDailyLoss: false },
      ],
    });
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toMatch(/share an id/);
  });
});

describe("PRD 5.3 — a report may only answer the day's own rules", () => {
  it('an id the day\'s rule set does not contain is refused, not dropped', async () => {
    const h = await hunter();
    const res = await h.call('POST', `/trading/sessions/${TODAY}/report`, {
      trades: [{
        id: uuid(), entryAt: `${TODAY}T17:30:00+05:30`, plannedDollarSlCents: 1500,
        actualLossCents: null, exitType: 'target',
      }],
      answers: { R1: true, NEWS_CHECK: true },
      journal: 'Followed the plan.',
    });
    expect(res.status).toBe(422);
    const p = await res.json();
    expect(p.detail).toMatch(/no rule NEWS_CHECK/);
    expect(p.errors[0].path).toBe('answers.NEWS_CHECK');
  });

  it('a rule added yesterday can be answered today, which is the point of an open set', async () => {
    const h = await hunter();
    // A rule set version already in force for today, with a rule the defaults do not have.
    await db.insertInto('rule_set_versions').values({
      user_id: h.id, version: 7, effective_from_day: '2026-11-15',
      rules: JSON.stringify([
        { id: 'R1', severity: 'major', group: 'schedule', text: 'Only scheduled days', active: true },
        { id: 'NEWS_CHECK', severity: 'minor', group: 'behaviour', text: 'Checked the calendar', active: true },
      ]) as never,
    }).execute();

    const res = await h.call('POST', `/trading/sessions/${TODAY}/report`, {
      trades: [{
        id: uuid(), entryAt: `${TODAY}T17:30:00+05:30`, plannedDollarSlCents: 1500,
        actualLossCents: null, exitType: 'target',
      }],
      answers: { R1: true, NEWS_CHECK: false },
      journal: 'Missed the calendar check.',
    });
    expect(res.status).toBe(200);
  });
});

describe('AC-30 — the approved Dollar SL is raised only by the scaling flow', () => {
  it('raising the Dollar SL of the tier the Hunter is on answers SCALING_REQUIRED', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/tiers', {
      tiers: [
        { tierNo: 1, dollarSlCents: 5000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
        { tierNo: 2, dollarSlCents: 6000, maxDailyLossCents: 12000, requiredRank: 'C', consistencySessions: 30 },
      ],
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SCALING_REQUIRED');
    // Nothing was written.
    const s = await h.settings();
    expect(s.risk.tiers.find((t) => t.tierNo === 1)!.dollarSlCents).toBe(2000);
  });

  it('configuring a HIGHER tier is allowed — it is a plan, not a permission', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/tiers', {
      tiers: [
        { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
        { tierNo: 2, dollarSlCents: 3000, maxDailyLossCents: 6000, requiredRank: 'C', consistencySessions: 30 },
      ],
    });
    expect(res.status).toBe(200);
    const s = SettingsView.parse(await res.json());
    expect(s.risk.approvedDollarSlCents).toBe(2000);   // unchanged
  });

  it('a tier below its predecessor is refused (PRD 5.7)', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/settings/tiers', {
      tiers: [
        { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
        { tierNo: 2, dollarSlCents: 1500, maxDailyLossCents: 6000, requiredRank: 'C', consistencySessions: 30 },
      ],
    });
    expect(res.status).toBe(422);
  });

  it('no tier change writes to the ledger (FR-46)', async () => {
    const h = await hunter();
    await h.call('PUT', '/settings/tiers', {
      tiers: [
        { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
        { tierNo: 2, dollarSlCents: 3000, maxDailyLossCents: 6000, requiredRank: 'C', consistencySessions: 30 },
      ],
    });
    const rows = await db.selectFrom('ledger_entries').select('id').where('user_id', '=', h.id).execute();
    expect(rows).toHaveLength(0);
  });
});

describe('PRD 6.3 — the weekly rest-day allowance', () => {
  it('setting it to 0 takes the rest day off the board from tomorrow', async () => {
    const h = await hunter();
    const before = BoardView.parse(await (await h.call('GET', `/days/${TODAY}/board`)).json());
    expect(before.rest.remainingThisWeek).toBe(1);

    await h.call('PUT', '/settings/rest', { restDaysPerWeek: 0 });
    // Today still pins version 1, so today's board is unchanged — that is the point of FR-02.
    const today = BoardView.parse(await (await h.call('GET', `/days/${TODAY}/board`)).json());
    expect(today.rest.remainingThisWeek).toBe(1);

    const s = await h.settings();
    expect(s.restDaysPerWeek).toBe(0);
    expect(s.pendingFrom).toBe(TOMORROW);
  });

  it('two rest days a week means two can be declared', async () => {
    const h = await hunter();
    await db.insertInto('settings_versions').values({
      user_id: h.id, version: 9, effective_from_day: '2026-11-02', rest_days_per_week: 2,
    }).execute();
    const board = BoardView.parse(await (await h.call('GET', `/days/${TODAY}/board`)).json());
    expect(board.rest.remainingThisWeek).toBe(2);
  });
});

describe('general settings and identity', () => {
  it('the display name changes at once — it pins no day result', async () => {
    const h = await hunter();
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/general', { displayName: 'Tejas K' })).json());
    expect(s.displayName).toBe('Tejas K');
  });

  it('a reminder can be switched off without losing the others', async () => {
    const h = await hunter();
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/general', {
      reminders: { nudge: null },
    })).json());
    expect(s.general.reminders.nudge).toBeNull();
    expect(s.general.reminders.plan).toBe('16:30');
    expect(s.general.effectiveFromDay).toBe(TOMORROW);
  });

  it('market holidays are stored as given and read back in order', async () => {
    const h = await hunter();
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/holidays', {
      holidays: [{ day: '2026-12-25', note: 'Christmas' }, { day: '2027-01-26', note: 'Republic Day' }],
    })).json());
    expect(s.holidays).toEqual([
      { day: '2026-12-25', note: 'Christmas' },
      { day: '2027-01-26', note: 'Republic Day' },
    ]);
  });

  it('quest targets are rows, so a threshold can change without a schema change (FR-03)', async () => {
    const h = await hunter();
    const current = (await h.settings()).targets.targets;
    const next = { ...current, STR: { ...current.STR, minMinutes: 20 } };
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/targets', { targets: next })).json());
    expect(s.targets.targets.STR.minMinutes).toBe(20);
    expect(s.targets.effectiveFromDay).toBe(TOMORROW);
  });

  it('the Strength baselines are recorded and mark onboarding complete', async () => {
    const h = await hunter();
    const s = SettingsView.parse(await (await h.call('PUT', '/settings/strength-baselines', {
      pushups: 18, plankSeconds: 55, squats: 30, run2kmSeconds: 690,
    })).json());
    expect(s.strengthBaselines).toEqual({ pushups: 18, plankSeconds: 55, squats: 30, run2kmSeconds: 690 });
    const u = await db.selectFrom('users').select('onboarded_at').where('id', '=', h.id).executeTakeFirstOrThrow();
    expect(u.onboarded_at).not.toBeNull();
  });

  it('re-recording the baselines replaces them rather than adding a second row', async () => {
    const h = await hunter();
    await h.call('PUT', '/settings/strength-baselines', { pushups: 18, plankSeconds: 55, squats: 30, run2kmSeconds: 690 });
    await h.call('PUT', '/settings/strength-baselines', { pushups: 25, plankSeconds: 70, squats: 40, run2kmSeconds: 640 });
    const rows = await db.selectFrom('strength_baselines').selectAll().where('user_id', '=', h.id).execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.pushups).toBe(25);
  });
});

describe('titles are cosmetic and never progression (PRD 7.3)', () => {
  it('a title that is not unlocked cannot be equipped', async () => {
    const h = await hunter();
    const res = await h.call('POST', '/titles/equip', { code: 'MASTER_OF_DISCIPLINE' });
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toMatch(/not unlocked/);
  });

  it('an unlocked title can be equipped, and cleared again', async () => {
    const h = await hunter();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'THE_WEAKEST_HUNTER', unlocked_day: TODAY }).execute();

    const on = SettingsView.parse(await (await h.call('POST', '/titles/equip', { code: 'THE_WEAKEST_HUNTER' })).json());
    expect(on.equippedTitle).toEqual({ code: 'THE_WEAKEST_HUNTER', name: 'Awakened' });
    expect(on.availableTitles).toEqual([{ code: 'THE_WEAKEST_HUNTER', name: 'Awakened' }]);

    const off = SettingsView.parse(await (await h.call('POST', '/titles/equip', { code: null })).json());
    expect(off.equippedTitle).toBeNull();
  });

  it('the database refuses a locked title even if the service is bypassed', async () => {
    const h = await hunter();
    await expect(
      db.updateTable('users').set({ equipped_title: 'RELENTLESS' }).where('id', '=', h.id).execute(),
    ).rejects.toThrow(/not unlocked/);
  });

  it('equipping a title writes nothing to the ledger', async () => {
    const h = await hunter();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'THE_WEAKEST_HUNTER', unlocked_day: TODAY }).execute();
    await h.call('POST', '/titles/equip', { code: 'THE_WEAKEST_HUNTER' });
    const rows = await db.selectFrom('ledger_entries').select('id').where('user_id', '=', h.id).execute();
    expect(rows).toHaveLength(0);
  });
});

describe('every settings command is idempotent', () => {
  it('the same Idempotency-Key replayed adds no second version', async () => {
    const h = await hunter();
    const key = uuid();
    const token = await tokenFor(ALLOWED_EMAIL, h.id);
    const once = () => app().request('/api/v1/settings/schedule', {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ weekdays: [1, 2], windowStart: '18:00', windowEnd: '20:30' }),
    });
    expect((await once()).status).toBe(200);
    expect((await once()).status).toBe(200);
    const rows = await db.selectFrom('trading_schedule_versions').select('version')
      .where('user_id', '=', h.id).execute();
    expect(rows).toHaveLength(2);
  });
});
