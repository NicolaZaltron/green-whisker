// Nutrition summary of the planned meals. Pure functions, without React/Expo dependencies.
import type { MealPlanEntry } from '../types/recipe';
import type { Nutrients } from './nutrientValues';
import { normalizeIngredientKey } from './ingredientAggregator';
import { toBase } from './unitConversion';

export const MACROS = ['kcal', 'proteine', 'carboidrati', 'grassi'] as const;
export type Macro = (typeof MACROS)[number];
export type Macros = Record<Macro, number>;

// ok = every value known; partial = some ingredients could not be counted; missing = nothing computable
export type NutritionStatus = 'ok' | 'partial' | 'missing';

export interface EntryNutrition {
  status: NutritionStatus;
  /** Values for the whole planned entry */
  total: Macros;
  /** Values for one serving (equal to the total for non-recipe entries) */
  perServing: Macros;
}

export interface DayNutrition {
  date: string;
  total: Macros;
  /** Entries with at least some nutrition data */
  counted: number;
  /** Entries without data or with partial data: the total is a lower bound */
  incomplete: number;
}

export interface NutritionSources {
  /** Recipe id -> servings of the recipe and its linked ingredient rows */
  recipes: Map<string, { servings: number; rows: { ingredient_id: string; amount: number | null; unit: string }[] }>;
  /** Ingredient id -> name and nutrients per 100 g */
  ingredients: Map<string, { name: string; nutrients: Nutrients }>;
  /** Ready meal id -> name and nutrients per portion */
  readyMeals: Map<string, { name: string; nutrients: Nutrients }>;
}

export const emptyMacros = (): Macros => ({ kcal: 0, proteine: 0, carboidrati: 0, grassi: 0 });

const hasEnergy = (n: Nutrients | undefined): n is Nutrients => typeof n?.kcal === 'number';

// Adds the macros of `n` scaled by `factor`; absent macros count as 0 (energy is the reference value)
function addScaled(target: Macros, n: Nutrients, factor: number) {
  for (const m of MACROS) target[m] += (n[m] ?? 0) * factor;
}

// Macros of an ingredient amount (nutrients are per 100 g); null if the unit cannot become grams
function ingredientMacros(name: string, nutrients: Nutrients, amount: number | null, unit: string): Macros | null {
  if (!hasEnergy(nutrients) || amount === null || !(amount > 0)) return null;
  const base = toBase(amount, unit, normalizeIngredientKey(name));
  if (base.family === 'none') return null;
  const out = emptyMacros();
  addScaled(out, nutrients, base.amount / 100);
  return out;
}

const missing = (): EntryNutrition => ({ status: 'missing', total: emptyMacros(), perServing: emptyMacros() });

function scaled(total: Macros, divisor: number): Macros {
  const out = emptyMacros();
  for (const m of MACROS) out[m] = divisor > 0 ? total[m] / divisor : 0;
  return out;
}

// Nutrition of one planned entry; never invents values: what is not computable is reported as missing
export function entryNutrition(entry: MealPlanEntry, sources: NutritionSources): EntryNutrition {
  if (entry.kind === 'ready') {
    const meal = entry.ready_meal_id ? sources.readyMeals.get(entry.ready_meal_id) : undefined;
    if (!meal || !hasEnergy(meal.nutrients)) return missing();
    const count = entry.count && entry.count > 0 ? entry.count : 1;
    const total = emptyMacros();
    addScaled(total, meal.nutrients, count);
    return { status: 'ok', total, perServing: scaled(total, count) };
  }
  if (entry.kind === 'ingredient') {
    const ing = entry.ingredient_id ? sources.ingredients.get(entry.ingredient_id) : undefined;
    const total = ing ? ingredientMacros(ing.name, ing.nutrients, entry.amount ?? null, entry.unit ?? '') : null;
    return total ? { status: 'ok', total, perServing: total } : missing();
  }
  if (entry.kind === 'recipe') {
    const recipe = entry.recipe_id ? sources.recipes.get(entry.recipe_id) : undefined;
    if (!recipe || recipe.rows.length === 0 || !(recipe.servings > 0)) return missing();
    const whole = emptyMacros();
    let counted = 0;
    let expectedCount = 0;
    for (const row of recipe.rows) {
      const hasAmount = row.amount !== null && row.amount !== undefined && row.amount > 0;
      if (hasAmount) expectedCount += 1;
      const ing = sources.ingredients.get(row.ingredient_id);
      const m = ing ? ingredientMacros(ing.name, ing.nutrients, row.amount, row.unit) : null;
      if (!m) continue;
      counted += 1;
      for (const k of MACROS) whole[k] += m[k];
    }
    if (counted === 0) return missing();
    const perServing = scaled(whole, recipe.servings);
    const planned = entry.servings > 0 ? entry.servings : 1;
    const total = emptyMacros();
    for (const k of MACROS) total[k] = perServing[k] * planned;
    return { status: counted >= expectedCount ? 'ok' : 'partial', total, perServing };
  }
  // Out-of-home meals have no data
  return missing();
}

// Totals per day for the given dates (days without entries get zeros).
// Calculated per single serving (perServing) of each planned entry, representing the nutrition of 1 person eating.
export function summarizeDays(dates: string[], entries: MealPlanEntry[], sources: NutritionSources): DayNutrition[] {
  return dates.map(date => {
    const day: DayNutrition = { date, total: emptyMacros(), counted: 0, incomplete: 0 };
    for (const entry of entries) {
      if (entry.date !== date) continue;
      const n = entryNutrition(entry, sources);
      if (n.status !== 'missing') {
        day.counted += 1;
        for (const k of MACROS) day.total[k] += n.perServing[k];
      }
      if (n.status !== 'ok') day.incomplete += 1;
    }
    return day;
  });
}
