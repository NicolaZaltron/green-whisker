import type { IngredientItem, Recipe } from '../types/recipe';

export interface RecipeNutritionArchive {
  nutrition?: unknown;
  original_indexes?: Record<number, unknown>;
}

type RawDetailedIngredient = IngredientItem & {
  nutrition_original_index?: unknown;
};

type RawRecipe = Partial<Recipe> & {
  nutrition?: unknown;
  ingredients_by_section?: unknown;
  detailed_ingredients?: RawDetailedIngredient[];
};

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Strips fork-only / unused fields (`nutrition`, `ingredients_by_section`, and
 * `detailed_ingredients[].nutrition_original_index`) from a recipe object.
 * Returns the original reference unchanged when nothing needs to be removed.
 */
export function stripForkOnly<T extends object>(recipe: T): T {
  const raw = recipe as RawRecipe;
  const hasNutrition = hasOwn(raw, 'nutrition');
  const hasBySection = hasOwn(raw, 'ingredients_by_section');
  const detailed = Array.isArray(raw.detailed_ingredients) ? raw.detailed_ingredients : null;
  const hasOrigIndex = detailed !== null && detailed.some((item) => item && typeof item === 'object' && hasOwn(item, 'nutrition_original_index'));

  if (!hasNutrition && !hasBySection && !hasOrigIndex) {
    return recipe;
  }

  const copy: Record<string, unknown> = { ...(recipe as Record<string, unknown>) };
  delete copy.nutrition;
  delete copy.ingredients_by_section;

  if (hasOrigIndex && detailed) {
    copy.detailed_ingredients = detailed.map((item) => {
      if (!item || typeof item !== 'object' || !hasOwn(item, 'nutrition_original_index')) {
        return item;
      }
      const { nutrition_original_index: _dropped, ...rest } = item as RawDetailedIngredient;
      return rest;
    });
  }

  return copy as T;
}

/**
 * Extracts `nutrition` and `detailed_ingredients[].nutrition_original_index`
 * for archival before stripping. Returns `null` if neither is present.
 */
export function extractArchive(recipe: object): RecipeNutritionArchive | null {
  const raw = recipe as RawRecipe;
  const archive: RecipeNutritionArchive = {};
  let hasData = false;

  if (hasOwn(raw, 'nutrition') && raw.nutrition !== undefined) {
    archive.nutrition = raw.nutrition;
    hasData = true;
  }

  if (Array.isArray(raw.detailed_ingredients)) {
    const indexes: Record<number, unknown> = {};
    let hasIndexes = false;
    raw.detailed_ingredients.forEach((item, idx) => {
      const rawItem = item as RawDetailedIngredient;
      if (rawItem && typeof rawItem === 'object' && hasOwn(rawItem, 'nutrition_original_index') && rawItem.nutrition_original_index !== undefined) {
        indexes[idx] = rawItem.nutrition_original_index;
        hasIndexes = true;
      }
    });
    if (hasIndexes) {
      archive.original_indexes = indexes;
      hasData = true;
    }
  }

  return hasData ? archive : null;
}

export interface CleanupDbLike {
  getAllAsync<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
}

/**
 * Strips `nutrition`, `ingredients_by_section`, and `nutrition_original_index`
 * from existing `recipe.summary_json` and `recipe_body.body_json` rows.
 * Only touches rows that match the LIKE guard and leaves index columns,
 * `updated_at`, and `recipe_ingredient` untouched.
 */
export async function cleanupRecipeRows(db: CleanupDbLike): Promise<{ summaries: number; bodies: number }> {
  let summaries = 0;
  let bodies = 0;

  const summaryRows = await db.getAllAsync<{ id: string; summary_json: string }>(
    `SELECT id, summary_json FROM recipe
     WHERE summary_json LIKE '%"nutrition"%'
        OR summary_json LIKE '%"ingredients_by_section"%'`,
  );

  for (const row of summaryRows) {
    const parsed = JSON.parse(row.summary_json) as Record<string, unknown>;
    const cleaned = stripForkOnly(parsed);
    if (cleaned !== parsed) {
      await db.runAsync('UPDATE recipe SET summary_json = ? WHERE id = ?', [JSON.stringify(cleaned), row.id]);
      summaries += 1;
    }
  }

  const bodyRows = await db.getAllAsync<{ recipe_id: string; body_json: string }>(
    `SELECT recipe_id, body_json FROM recipe_body
     WHERE body_json LIKE '%nutrition_original_index%'
        OR body_json LIKE '%"ingredients_by_section"%'
        OR body_json LIKE '%"nutrition"%'`,
  );

  for (const row of bodyRows) {
    const parsed = JSON.parse(row.body_json) as Record<string, unknown>;
    const cleaned = stripForkOnly(parsed);
    if (cleaned !== parsed) {
      await db.runAsync('UPDATE recipe_body SET body_json = ? WHERE recipe_id = ?', [JSON.stringify(cleaned), row.recipe_id]);
      bodies += 1;
    }
  }

  return { summaries, bodies };
}
