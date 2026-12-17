import { RecipeSummary } from '../types/recipe';
import { listRecipeIngredientPositionsByIds } from '../db/recipeIngredientsDb';
import { catalogRecipes, getCatalogVersion } from './recipeCatalog';
import { yieldToEventLoop } from '../utils/idle';
import { DEFAULT_STAPLE_INGREDIENT_IDS } from '../constants/pantryStaples';

export { DEFAULT_STAPLE_INGREDIENT_IDS } from '../constants/pantryStaples';

export interface PantryMatchResult {
  recipe: RecipeSummary;
  percentage: number;
  matchedCount: number;
  requiredCount: number;
  missingCount: number;
  matched: string[];
  missing: string[];
}

export const POPULAR_PANTRY_ITEMS = [
  'Pomodori',
  'Zucchine',
  'Cipolla',
  'Patate',
  'Carote',
  'Zucca',
  'Ceci',
  'Lenticchie',
  'Fagioli',
  'Piselli',
  'Tofu',
  'Pasta',
  'Riso',
  'Farina',
  'Pangrattato',
  'Aglio',
  'Limone',
  'Basilico',
  'Funghi',
  'Spinaci',
  'Melanzane',
  'Latte vegetale',
  'Cioccolato',
  'Mandorle'
];

type IngredientPositionsByRecipe = Map<string, Set<number>>;
let cachedStaplePositions: { catalogVersion: number; ingredientKey: string; positions: IngredientPositionsByRecipe } | null = null;
let pendingStaplePositions: { catalogVersion: number; ingredientKey: string; promise: Promise<IngredientPositionsByRecipe> } | null = null;

async function getStaplePositions(ingredientIds: readonly string[]): Promise<IngredientPositionsByRecipe> {
  const ids = [...new Set(ingredientIds.filter(Boolean))].sort();
  if (ids.length === 0) return new Map();
  const catalogVersion = getCatalogVersion();
  const ingredientKey = ids.join('|');
  if (cachedStaplePositions?.catalogVersion === catalogVersion && cachedStaplePositions.ingredientKey === ingredientKey) {
    return cachedStaplePositions.positions;
  }
  if (pendingStaplePositions?.catalogVersion === catalogVersion && pendingStaplePositions.ingredientKey === ingredientKey) {
    return pendingStaplePositions.promise;
  }

  const promise = listRecipeIngredientPositionsByIds(ids);
  const pending = { catalogVersion, ingredientKey, promise };
  pendingStaplePositions = pending;
  try {
    const positions = await promise;
    if (getCatalogVersion() === catalogVersion) cachedStaplePositions = { catalogVersion, ingredientKey, positions };
    return positions;
  } finally {
    if (pendingStaplePositions === pending) pendingStaplePositions = null;
  }
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// A single collator for the vocabulary: localeCompare recreates the comparison rules on every call (slow on Hermes)
const COLLATOR = new Intl.Collator('it');

export interface IngredientVocabularyItem {
  original: string;
  normalized: string;
}

/**
 * Suggestion vocabulary: the list of common ingredients plus the app's ingredient names.
 * Built once by the screen, so typing does not reread the catalog.
 */
export function buildIngredientVocabulary(ingredientNames: string[]): IngredientVocabularyItem[] {
  const set = new Set<string>();
  POPULAR_PANTRY_ITEMS.forEach(item => set.add(item));
  ingredientNames.forEach(name => {
    const clean = name.trim();
    if (clean) set.add(clean);
  });

  return Array.from(set)
    .sort(COLLATOR.compare)
    .map(item => ({ original: item, normalized: normalize(item) }));
}

/**
 * Returns ingredient autocomplete suggestions based on typed query with pre-normalized matching and early exit.
 */
export function getIngredientSuggestions(
  query: string,
  alreadySelected: string[],
  vocabulary: IngredientVocabularyItem[],
): string[] {
  const trimmed = normalize(query);
  if (!trimmed) return [];

  const selectedNorm = new Set(alreadySelected.map(normalize));
  const suggestions: string[] = [];

  for (let i = 0; i < vocabulary.length; i++) {
    const item = vocabulary[i];
    if (!selectedNorm.has(item.normalized) && item.normalized.includes(trimmed)) {
      suggestions.push(item.original);
      if (suggestions.length >= 8) {
        break;
      }
    }
  }

  return suggestions;
}

/**
 * Finds matching recipes in small batches so the UI can render ingredient
 * changes and respond to input while the catalog is being scanned.
 */
export async function searchPantryRecipes(
  userPantry: string[],
  assumeStaples: boolean = true,
  isCancelled: () => boolean = () => false,
  stapleIngredientIds: readonly string[] = DEFAULT_STAPLE_INGREDIENT_IDS,
): Promise<PantryMatchResult[]> {
  if (!userPantry || userPantry.length === 0) return [];

  const normalizedPantry = userPantry.map(normalize).filter(Boolean);
  if (normalizedPantry.length === 0) return [];
  const staplePositionsByRecipe = assumeStaples ? await getStaplePositions(stapleIngredientIds) : new Map<string, Set<number>>();
  if (isCancelled()) return [];

  const results: PantryMatchResult[] = [];
  const batchSize = 24;

  for (let start = 0; start < catalogRecipes.length; start += batchSize) {
    if (isCancelled()) return [];

    const end = Math.min(start + batchSize, catalogRecipes.length);
    for (let recipeIndex = start; recipeIndex < end; recipeIndex++) {
      const recipe = catalogRecipes[recipeIndex];
      let requiredCount = 0;
      let matchedCount = 0;
      const matched: string[] = [];
      const missing: string[] = [];

      for (const [ingredientPosition, rawIng] of (recipe.ingredients || []).entries()) {
        const normIng = normalize(rawIng);
        const isStaple = staplePositionsByRecipe.get(recipe.id)?.has(ingredientPosition) ?? false;

        if (isStaple && assumeStaples) {
          matched.push(rawIng);
          continue;
        }

        requiredCount++;
        const isPresent = normalizedPantry.some(item =>
          normIng.includes(item) || item.split(' ').some(word => word.length > 2 && normIng.includes(word))
        );

        if (isPresent) {
          matchedCount++;
          matched.push(rawIng);
        } else {
          missing.push(rawIng);
        }
      }

      if (matchedCount > 0 && requiredCount > 0) {
        results.push({
          recipe,
          percentage: Math.round((matchedCount / requiredCount) * 100),
          matchedCount,
          requiredCount,
          missingCount: missing.length,
          matched,
          missing,
        });
      }
    }

    if (end < catalogRecipes.length) await yieldToEventLoop();
  }

  if (isCancelled()) return [];

  results.sort((a, b) => {
    if (a.missingCount !== b.missingCount) return a.missingCount - b.missingCount;
    if (b.percentage !== a.percentage) return b.percentage - a.percentage;
    return b.matchedCount - a.matchedCount;
  });

  return results;
}
