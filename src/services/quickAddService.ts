import { saveIngredient } from '../db/ingredientsDb';
import { saveReadyMeal } from '../db/readyMealsDb';
import { saveCatalogRecipesWithLinks } from '../db/recipeIngredientsDb';
import { buildImportWrite } from './importPlan';
import { normalizeImported } from './catalogFormat';
import { refreshCatalog } from './recipeCatalog';
import type { Ingredient, ReadyMeal } from '../types/catalog';
import type { Recipe, RecipeSummary } from '../types/recipe';

const randomSuffix = () => Math.random().toString(36).slice(2, 8);

/**
 * Product created from a name the search did not find. It is edible alone, of type 'altro': the user
 * can refine type, tags and nutrients later in the ingredients list.
 */
export async function createQuickProduct(name: string): Promise<Ingredient> {
  return saveIngredient({
    name: name.trim(),
    type: 'altro',
    tags: [],
    edible_alone: true,
    default_amount: null,
    default_unit: '',
    purchase_amount: null,
    purchase_unit: '',
    density_g_per_ml: null,
    nutrients: {},
    aliases: [],
  });
}

/** Ready meal created from a name the search did not find, intended for the slot it was added to. */
export async function createQuickReadyMeal(name: string, slot: string): Promise<ReadyMeal> {
  return saveReadyMeal({
    name: name.trim(),
    category: 'pronto',
    tags: [],
    slots: [slot],
    default_count: 1,
    nutrients: {},
  });
}

/**
 * Empty recipe created from a name the search did not find. It has no ingredients or steps yet: it is
 * marked as personal (modified) so it is kept in the export, and the user can complete it later.
 */
export async function createQuickRecipe(name: string, servings: number): Promise<RecipeSummary> {
  const now = Date.now();
  const recipe: Recipe = normalizeImported({
    id: `user-recipe-${now.toString(36)}-${randomSuffix()}`,
    title: name.trim(),
    source: '',
    url: '',
    image: '',
    category: 'CAT_SECONDI_PIATTI',
    macro_category: 'MACRO_PROTEINE_E_SECONDI',
    subcategory: 'CAT_SECONDI_PIATTI',
    difficulty: 'easy',
    servings,
    times: { total_minutes: 0, prep_time: null, cook_time: null, display_time: '' },
    ingredients: [],
    instructions: [],
    tags: [],
    protein_group: 'leggero_vegetale',
    carb_family: 'none',
    veggie_color: 'neutral',
    seasons: [],
    is_complete_plate: false,
    origin: 'file',
    modified: true,
    created_at: now,
    updated_at: now,
  }, now);

  const { links, plan } = await buildImportWrite([recipe], new Map());
  await saveCatalogRecipesWithLinks([recipe], 'overwrite', links, plan);
  await refreshCatalog([recipe.id]);
  return recipe;
}
