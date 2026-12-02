// The E2E fixtures must satisfy the real contracts.
//
// This test exists because the first version of e2e/fixtures.ts did not. It used
// `code` and `name` on an attribute where StatusView says `attribute`, so the Status
// screen rendered cards with no label and dropped the Discipline panel entirely — and
// the accessibility suite had been scanning that half-empty screen and reporting it
// clean. A fixture that cannot be what the server sends is not a fixture; it is a
// second, wrong implementation of the API.
import { describe, expect, it } from 'vitest';
import { AchievementsView, AnalysisView, BoardView, DayHistoryView, StatusView } from '@slr/contracts';
import { achievements, analysis, board, history, status } from '../e2e/fixtures';

describe('the E2E fixtures are shapes the server could actually return', () => {
  it.each([
    ['status', StatusView, status],
    ['board', BoardView, board],
    ['achievements', AchievementsView, achievements],
    ['analysis', AnalysisView, analysis],
  ])('%s parses', (_name, schema, value) => {
    const parsed = (schema as typeof StatusView).safeParse(value);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.success).toBe(true);
  });

  it('each history day parses', () => {
    for (const day of history.days) {
      const parsed = DayHistoryView.safeParse(day);
      expect(parsed.error?.issues ?? []).toEqual([]);
    }
  });

  it('the Status fixture covers all five attributes, so no screen renders half-empty', () => {
    expect(status.attributes.map((a) => a.attribute).sort()).toEqual(['ANA', 'COM', 'DIS', 'INT', 'STR']);
    expect(board.quests.map((q) => q.attribute).sort()).toEqual(['ANA', 'COM', 'DIS', 'INT', 'STR']);
  });
});
