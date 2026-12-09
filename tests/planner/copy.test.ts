import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEntryCopies, nextCopyDayState } from '../../src/utils/plannerCopy.ts';
import type { MealPlanEntry } from '../../src/types/recipe.ts';

describe('nextCopyDayState', () => {
  it('cicla tra prepara, pronta e non pianificato per le ricette', () => {
    assert.equal(nextCopyDayState(undefined, true), 'prepare');
    assert.equal(nextCopyDayState('prepare', true), 'ready');
    assert.equal(nextCopyDayState('ready', true), undefined);
  });

  it('alterna pianificato e non pianificato per le voci non ricetta', () => {
    assert.equal(nextCopyDayState(undefined, false), 'prepare');
    assert.equal(nextCopyDayState('prepare', false), undefined);
  });
});

describe('buildEntryCopies', () => {
  const baseRecipe: MealPlanEntry = {
    id: 'plan-1',
    date: '2026-12-07',
    slot: 'pranzo',
    kind: 'recipe',
    recipe_id: 'rec-1',
    recipe_source: 'prepare',
    servings: 2,
    notes: '',
    created_at: 1000,
  };

  it('imposta recipe_source dal target quando specificato', () => {
    const copies = buildEntryCopies(
      baseRecipe,
      [
        { date: '2026-12-08', slot: 'pranzo', recipeSource: 'ready' },
        { date: '2026-12-09', slot: 'cena', recipeSource: 'prepare' },
      ],
      2000,
    );
    assert.equal(copies.length, 2);
    assert.equal(copies[0].recipe_source, 'ready');
    assert.equal(copies[1].recipe_source, 'prepare');
  });

  it('eredita recipe_source dalla voce originale se non specificato nel target', () => {
    const readyRecipe: MealPlanEntry = { ...baseRecipe, recipe_source: 'ready' };
    const copies = buildEntryCopies(readyRecipe, [{ date: '2026-12-08', slot: 'pranzo' }], 2000);
    assert.equal(copies.length, 1);
    assert.equal(copies[0].recipe_source, 'ready');
  });
});
