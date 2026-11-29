// Pure ingredient search for pickers. No React or db dependencies.
import type { Ingredient } from '../types/catalog';
import { normalizeIngredientName } from './catalogNameMatch';

// Lower score = better match. Ingredients without a match are excluded.
const NO_MATCH = Number.POSITIVE_INFINITY;

function scoreCandidate(candidate: string, query: string): number {
  if (candidate === query) return 0;           // exact
  if (candidate.startsWith(query)) return 1;   // prefix of the whole name
  if (candidate.split(' ').some(word => word.startsWith(query))) return 2; // prefix of a word
  if (candidate.includes(query)) return 3;     // substring
  return NO_MATCH;
}

export function searchIngredients(
  list: readonly Ingredient[],
  query: string,
  displayName: (i: Ingredient) => string,
  limit = 30,
): Ingredient[] {
  if (query.trim() === '') return [];
  const normalizedQuery = normalizeIngredientName(query);
  if (normalizedQuery === '') return [];

  const scored: { ingredient: Ingredient; label: string; score: number }[] = [];

  for (const ingredient of list) {
    const label = displayName(ingredient);
    const candidates = [label, ingredient.name, ...ingredient.aliases];

    let best = NO_MATCH;
    for (const candidate of candidates) {
      const normalized = normalizeIngredientName(candidate);
      if (normalized === '') continue;
      best = Math.min(best, scoreCandidate(normalized, normalizedQuery));
    }

    if (best !== NO_MATCH) scored.push({ ingredient, label, score: best });
  }

  scored.sort((a, b) =>
    a.score !== b.score ? a.score - b.score : a.label.localeCompare(b.label, 'it'),
  );

  return scored.slice(0, limit).map(entry => entry.ingredient);
}
