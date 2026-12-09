import type { MealPlanEntry, RecipeSource } from '../types/recipe';

export type EntrySlot = MealPlanEntry['slot'];
// A day and a meal where the entry is planned
export interface EntryTarget {
  date: string;
  slot: EntrySlot;
  recipeSource?: RecipeSource;
}

export interface EntrySourceUpdate {
  id: string;
  recipeSource: RecipeSource;
}

/**
 * Copies of a planned entry on the given day-meal targets, with the same content. Each copy gets its own id.
 * The original's own day-meal is skipped (a copy there would replace the original), duplicates are dropped.
 */
export function buildEntryCopies(entry: MealPlanEntry, targets: readonly EntryTarget[], now: number): MealPlanEntry[] {
  const seen = new Set<string>();
  const unique = targets.filter(target => {
    const key = `${target.date}|${target.slot}`;
    if (seen.has(key) || (target.date === entry.date && target.slot === entry.slot)) return false;
    seen.add(key);
    return true;
  });
  const isRecipe = entry.kind === 'recipe' || (!entry.kind && !!entry.recipe_id);
  return unique.map((target, index) => ({
    ...entry,
    id: `plan-${target.date}-${target.slot}-${(now + index).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    date: target.date,
    slot: target.slot,
    recipe_source: isRecipe ? (target.recipeSource ?? entry.recipe_source ?? 'prepare') : entry.recipe_source,
    created_at: now + index,
  }));
}

// What makes two entries the same dish or product: the same kind and the same linked item
export function entryIdentity(e: MealPlanEntry): string {
  const id = e.kind === 'recipe' ? e.recipe_id
    : e.kind === 'ready' ? e.ready_meal_id
    : e.kind === 'ingredient' ? e.ingredient_id
    : e.label;
  return `${e.kind}:${id ?? ''}`;
}

/**
 * Entries already planned, among the given dates, in the same meal and of the same item. Applying a copy
 * replaces them (saveMealPlanEntriesBulk): the modal shows them as selected days and removes them when deselected.
 */
export function entriesWithSameEntry(entry: MealPlanEntry, entries: readonly MealPlanEntry[], dates: readonly string[]): MealPlanEntry[] {
  const wanted = new Set(dates);
  const key = entryIdentity(entry);
  return entries.filter(e => e.slot === entry.slot && wanted.has(e.date) && entryIdentity(e) === key);
}

/**
 * Cycles a day's selection state on tap:
 * - Recipes: unplanned -> 'prepare' -> 'ready' -> unplanned
 * - Non-recipes: unplanned -> 'prepare' (planned) -> unplanned
 */
export function nextCopyDayState(current: RecipeSource | undefined, isRecipe: boolean): RecipeSource | undefined {
  if (!isRecipe) return current ? undefined : 'prepare';
  if (!current) return 'prepare';
  if (current === 'prepare') return 'ready';
  return undefined;
}
