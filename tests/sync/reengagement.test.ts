// Timing of the reopen nudge: two days later, between 11:00 and 21:59, random hooks in range.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FOOD_COUNT, HOOK_COUNT, nextReengagementDate, randomIndex } from '../../src/utils/reengagementTiming';

describe('notifica di riapertura', () => {
  it('scatta due giorni dopo, tra le 11:00 e le 21:59', () => {
    const from = new Date(2026, 11, 1, 9, 30);
    for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) {
      const d = nextReengagementDate(from, () => r);
      assert.equal(d.getDate(), 3);
      assert.ok(d.getHours() >= 11 && d.getHours() <= 21, `hour ${d.getHours()}`);
      assert.ok(d.getMinutes() >= 0 && d.getMinutes() <= 59);
    }
  });

  it('gli indici casuali restano nei limiti', () => {
    for (const r of [0, 0.5, 0.999999999]) {
      assert.ok(randomIndex(HOOK_COUNT, () => r) < HOOK_COUNT);
      assert.ok(randomIndex(FOOD_COUNT, () => r) < FOOD_COUNT);
    }
    assert.equal(randomIndex(10, () => 0), 0);
  });
});
