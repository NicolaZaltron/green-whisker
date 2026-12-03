// The ready meals of the seed are the bundled file: an id (or a name) that belongs to it is a seed meal.
// ready_meal has no source column, so this file is the reference (seed wins, decision 9 of docs/plan-sync-supabase.md).
import READY_MEALS_SEED from '../data/readyMeals.seed.json';

const SEED_BY_ID = new Map<string, { id: string; nameKey: string }>();
const SEED_BY_NAME = new Map<string, string>();
for (const entry of READY_MEALS_SEED as { id: string; name: string }[]) {
  const nameKey = normalizeReadyMealName(entry.name);
  SEED_BY_ID.set(entry.id, { id: entry.id, nameKey });
  SEED_BY_NAME.set(nameKey, entry.id);
}

export function isSeedReadyMealId(id: string): boolean {
  return SEED_BY_ID.has(id);
}

/** The seed meal with this name (case and spaces ignored), or null. */
export function seedReadyMealIdByName(name: string): string | null {
  return SEED_BY_NAME.get(normalizeReadyMealName(name)) ?? null;
}

// Case, outer spaces and repeated inner spaces ignored: 'Minestrone  Surgelato' is the seed's name
export function normalizeReadyMealName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
