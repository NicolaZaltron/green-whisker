import Fuse from 'fuse.js';
import { RecipeSummary } from '../types/recipe';
import { isAllOption } from '../constants/filters';

export interface AdvancedFilterOptions {
  maxMinutes?: number | null; // e.g. 20, 35, 50
  difficolta?: 'Facile' | 'Media' | 'Difficile' | ('Facile' | 'Media' | 'Difficile')[] | null;
  tag?: string | string[] | null; // e.g. 'Senza Glutine', 'Al forno', 'Senza cottura'
  sottocategoria?: string | string[] | null;
  mealSlot?: 'pranzo_cena' | 'colazione' | 'spuntino' | ('pranzo_cena' | 'colazione' | 'spuntino')[] | null;
}

function selectedValues(value: string | string[] | null | undefined): string[] {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return values.filter(key => !isAllOption(key));
}

function createFuse(recipes: RecipeSummary[]): Fuse<RecipeSummary> {
  return new Fuse(recipes, {
    keys: [
      { name: 'title', weight: 0.6 },
      { name: 'ingredients', weight: 0.3 },
      { name: 'category', weight: 0.1 }
    ],
    threshold: 0.35,
    ignoreLocation: true,
    minMatchCharLength: 2,
    shouldSort: true
  });
}

let currentDataset: RecipeSummary[] = [];
let fuseInstance: Fuse<RecipeSummary> | null = null;
let fuzzyTokensByRecipe: FuzzyRecipeTokens[] = [];

let indexDirty = false;
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;

function rebuildIfDirty(): void {
  if (rebuildTimer) {
    clearTimeout(rebuildTimer);
    rebuildTimer = null;
  }
  if (indexDirty) {
    indexDirty = false;
    fuseInstance = createFuse(currentDataset);
    fuzzyTokensByRecipe = buildFuzzyRecipeTokens(currentDataset);
  }
}

/** The dataset array was changed in place: the Fuse index is rebuilt once, shortly after, or before the next search. */
export function markSearchIndexDirty(): void {
  indexDirty = true;
  if (rebuildTimer) return;
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null;
    rebuildIfDirty();
  }, 50);
}

function getFuseInstance(): Fuse<RecipeSummary> {
  rebuildIfDirty();
  if (!fuseInstance) {
    fuseInstance = createFuse(currentDataset);
  }
  return fuseInstance;
}

export function initializeSearchIndex(recipes: RecipeSummary[]): void {
  currentDataset = recipes;
  indexDirty = false;
  fuseInstance = createFuse(recipes);
  fuzzyTokensByRecipe = buildFuzzyRecipeTokens(recipes);
}

// Typo tolerance for queries with several words: every word must be close to a word of the title (cost 0)
// or of the ingredients (cost 0.2 more). Distance is Levenshtein divided by the longer word, so one typo in
// a 8-letter word costs 0.125. Recipes are sorted by the sum of the word costs.
const MAX_WORD_COST = 0.34;

function levenshtein(a: string, b: string, maxDistance = Infinity): number {
  if (a === b) return 0;
  const limit = Number.isFinite(maxDistance)
    ? Math.floor(maxDistance)
    : Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > limit) return Infinity;

  // Keep the shorter word on the columns and only visit cells that can still
  // fall within the accepted edit distance.
  const columns = a.length <= b.length ? a : b;
  const rows = a.length <= b.length ? b : a;
  let previous = Array.from({ length: columns.length + 2 }, (_, j) => j <= limit ? j : Infinity);
  let current = Array.from({ length: columns.length + 2 }, () => Infinity);

  for (let i = 1; i <= rows.length; i++) {
    if (i <= limit) current[0] = i;
    else current[0] = Infinity;

    let rowMin = current[0];
    const firstColumn = Math.max(1, i - limit);
    const lastColumn = Math.min(columns.length, i + limit);
    current[firstColumn - 1] = firstColumn === 1 ? current[0] : Infinity;
    current[lastColumn + 1] = Infinity;

    for (let j = firstColumn; j <= lastColumn; j++) {
      const distance = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (rows[i - 1] === columns[j - 1] ? 0 : 1),
      );
      current[j] = distance;
      rowMin = Math.min(rowMin, distance);
    }
    if (rowMin > limit) return Infinity;
    [previous, current] = [current, previous];
  }
  return previous[columns.length] <= limit ? previous[columns.length] : Infinity;
}

function normalizedTokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

interface FuzzyRecipeTokens {
  title: string[];
  ingredients: string[];
}

function uniqueNormalizedTokens(text: string): string[] {
  return [...new Set(normalizedTokens(text))];
}

function buildFuzzyRecipeTokens(recipes: RecipeSummary[]): FuzzyRecipeTokens[] {
  return recipes.map(recipe => ({
    title: uniqueNormalizedTokens(recipe.title),
    ingredients: uniqueNormalizedTokens((recipe.ingredients ?? []).join(' ')),
  }));
}

function wordCost(word: string, tokens: string[], maxCost: number): number {
  let best = Infinity;
  for (const token of tokens) {
    if (token.startsWith(word)) return 0;
    const maxLength = Math.max(word.length, token.length);
    const maxDistance = Math.floor(maxCost * maxLength);
    if (Math.abs(word.length - token.length) > maxDistance) continue;

    const distance = levenshtein(word, token, maxDistance);
    if (distance !== Infinity) best = Math.min(best, distance / maxLength);
  }
  return best;
}

function fuzzyWordsSearch(words: string[]): RecipeSummary[] {
  const scored: { item: RecipeSummary; cost: number }[] = [];
  rebuildIfDirty();
  for (let index = 0; index < currentDataset.length; index++) {
    const item = currentDataset[index];
    const tokens = fuzzyTokensByRecipe[index];
    if (!tokens) continue;

    let cost = 0;
    for (const word of words) {
      const c = Math.min(
        wordCost(word, tokens.title, MAX_WORD_COST),
        wordCost(word, tokens.ingredients, MAX_WORD_COST - 0.2) + 0.2,
      );
      if (c > MAX_WORD_COST) {
        cost = Infinity;
        break;
      }
      cost += c;
    }
    if (cost !== Infinity) scored.push({ item, cost });
  }
  return scored.sort((a, b) => a.cost - b.cost).map(s => s.item);
}

// Single word: Fuse (weighted title, ingredients and category); several words: word by word
function fuzzySearch(query: string): RecipeSummary[] {
  // Short words ("al", "di") match almost everything: they are ignored when there are longer words
  const all = query.toLowerCase().split(/\s+/).filter(w => w.length >= 2);
  const longer = all.filter(w => w.length >= 3);
  const words = longer.length > 0 ? longer : all;
  // Fuse's Bitap matcher throws for patterns longer than 32 UTF-16 code units.
  // The token-based matcher has no such limit and handles long single-word searches.
  if (query.length > 32) return words.length > 0 ? fuzzyWordsSearch(words) : [];
  if (words.length <= 1) return getFuseInstance().search(query).map(r => r.item);
  return fuzzyWordsSearch(words);
}

export function searchRecipes(
  query: string,
  categoryFilter: string | string[],
  filters?: string | AdvancedFilterOptions | null
): RecipeSummary[] {
  let list = currentDataset;

  // 1. Text Search (Fuzzy or Exact)
  const trimmed = query.trim();
  if (trimmed) {
    list = fuzzySearch(trimmed);
  }

  // 2. Category Filter (Macro)
  const categories = selectedValues(categoryFilter);
  if (categories.length > 0) {
    list = list.filter(r => categories.some(category => r.category === category || r.macro_category === category));
  }

  // 3. String Tag Filter (backward compat)
  if (typeof filters === 'string' && filters) {
    if (filters === '< 30 min') {
      list = list.filter(r => r.times.total_minutes > 0 && r.times.total_minutes <= 30);
    } else if (filters === 'Senza Glutine') {
      list = list.filter(r => r.tags.some(t => t.toLowerCase().includes('senza glutine')));
    } else if (filters === 'Al forno') {
      list = list.filter(r => r.tags.some(t => t.toLowerCase().includes('al forno')));
    } else if (filters === 'Senza cottura') {
      list = list.filter(r => r.tags.some(t => t.toLowerCase().includes('senza cottura')));
    } else if (filters === 'Facile') {
      list = list.filter(r => r.difficulty === 'Facile' || r.difficulty === 'easy');
    }
  } else if (filters && typeof filters === 'object') {
    // 4. Advanced Filters
    const subcategories = selectedValues(filters.sottocategoria);
    if (subcategories.length > 0) {
      list = list.filter(r => subcategories.includes(r.subcategory ?? ''));
    }
    if (filters.maxMinutes) {
      list = list.filter(r => r.times.total_minutes > 0 && r.times.total_minutes <= filters.maxMinutes!);
    }
    const difficulties = selectedValues(filters.difficolta);
    if (difficulties.length > 0) {
      const aliases: Record<string, string> = { Facile: 'easy', Media: 'medium', Difficile: 'hard' };
      list = list.filter(r => difficulties.some(difficulty => r.difficulty === difficulty || r.difficulty === aliases[difficulty]));
    }
    const tags = selectedValues(filters.tag);
    if (tags.length > 0) {
      const lowerTags = tags.map(tag => tag.toLowerCase());
      list = list.filter(r => r.tags.some(tag => lowerTags.some(selected => tag.toLowerCase().includes(selected))));
    }
    const mealSlots = selectedValues(filters.mealSlot);
    if (mealSlots.length > 0) {
      list = list.filter(r => {
        const raw = r.recommended_slot;
        // Normalise EN aliases to their IT canonical key
        const canonical =
          raw === 'breakfast' ? 'colazione' :
          raw === 'snack' ? 'spuntino' :
          raw === 'lunch_dinner' ? 'pranzo_cena' :
          raw ?? null;
        // Recipes without a slot are treated as pranzo_cena (matches isRecipeForSlot behaviour)
        const effective = canonical ?? 'pranzo_cena';
        return mealSlots.includes(effective);
      });
    }
  }

  return list;
}
