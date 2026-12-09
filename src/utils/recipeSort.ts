// Order of the recipe lists: alphabetical by title, creation date, last change date, or seasonal random.
import type { Season } from '../types/recipe';

export type RecipeSortKey = 'alpha' | 'created' | 'updated' | 'random';
export type SortDirection = 'asc' | 'desc';

export interface RecipeSort {
  key: RecipeSortKey;
  direction: SortDirection;
}

export const DEFAULT_RECIPE_SORT: RecipeSort = { key: 'random', direction: 'asc' };

const collator = new Intl.Collator('it', { sensitivity: 'base', numeric: true });

interface Sortable {
  title: string;
  created_at?: number;
  updated_at?: number;
  seasons?: Season[];
}

export function currentSeason(date: Date = new Date()): Season {
  const m = date.getMonth();
  if (m === 11 || m === 0 || m === 1) return 'inverno';
  if (m >= 2 && m <= 4) return 'primavera';
  if (m >= 5 && m <= 7) return 'estate';
  return 'autunno';
}

function seasonTier(seasons: Season[] | undefined, current: Season): number {
  if (!seasons || seasons.length === 0) return 3;
  if (seasons.length >= 4) return 2;
  if (seasons.includes(current)) {
    return seasons.length === 1 ? 0 : 1;
  }
  return 4;
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** A new array in the requested order. Ties are broken by title, so the order is stable. */
export function sortRecipes<T extends Sortable>(list: readonly T[], sort: RecipeSort): T[] {
  if (sort.key === 'random') {
    const cur = currentSeason();
    const buckets: [T[], T[], T[], T[], T[]] = [[], [], [], [], []];
    for (const item of list) {
      buckets[seasonTier(item.seasons, cur)].push(item);
    }
    return buckets.flatMap(b => shuffleInPlace(b));
  }
  const sign = sort.direction === 'asc' ? 1 : -1;
  const byTitle = (a: T, b: T) => collator.compare(a.title, b.title);
  const byDate = (field: 'created_at' | 'updated_at') => (a: T, b: T) => {
    const diff = (a[field] ?? 0) - (b[field] ?? 0);
    return diff !== 0 ? diff : byTitle(a, b);
  };
  const compare = sort.key === 'alpha' ? byTitle : byDate(sort.key === 'created' ? 'created_at' : 'updated_at');
  return [...list].sort((a, b) => sign * compare(a, b));
}
