import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newId } from '../../src/utils/ids.ts';

describe('newId', () => {
  it('mantiene il prefisso e non ripete id', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 50000; i++) ids.add(newId('plan-2026-12-03-pranzo'));
    assert.equal(ids.size, 50000);
    assert.ok([...ids][0].startsWith('plan-2026-12-03-pranzo-'));
  });
});
