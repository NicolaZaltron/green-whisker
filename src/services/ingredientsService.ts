import { getSeedVersion, setSeedVersion } from '../db/seedMeta';
import { upsertIngredientsByName } from '../db/ingredientsDb';
import { knownIngredients } from '../db/recipeIngredientsDb';
import type { IngredientInput } from '../db/ingredientsDb';
import {
  INGREDIENT_TAGS,
  type IngredientTag,
  type IngredientType,
  type Nutrient,
} from '../types/catalog';
import { normalizeIngredientName } from '../utils/catalogNameMatch';

const TAG_SET = new Set<string>(INGREDIENT_TAGS);

/** Shape of an entry in src/data/ingredients.seed.json (JSON types are widened to string). */
interface SeedJsonEntry {
  name: string;
  type: string;
  tags: string[];
  edible_alone: boolean;
  default_amount: number | null;
  default_unit: string;
  purchase_amount?: number | null;
  purchase_unit?: string;
  density_g_per_ml: number | null;
  unit_weight_g?: number | null;
  nutrients: Partial<Record<string, number>>;
}

/** Shape with the new id and aliases fields (v9). */
interface SeedJsonEntryWithId extends SeedJsonEntry {
  id: string;
  aliases: string[];
}

function loadSeedItems(): (IngredientInput & { id: string })[] {
  const SEED = require('../data/ingredients.seed.json') as SeedJsonEntryWithId[];
  return SEED.map(entry => ({
    id: entry.id,
    name: entry.name,
    type: entry.type as IngredientType,
    tags: entry.tags.filter((t): t is IngredientTag => TAG_SET.has(t)),
    edible_alone: entry.edible_alone,
    default_amount: entry.default_amount,
    default_unit: entry.default_unit,
    purchase_amount: entry.purchase_amount ?? null,
    purchase_unit: entry.purchase_unit ?? '',
    density_g_per_ml: entry.density_g_per_ml,
    unit_weight_g: entry.unit_weight_g ?? null,
    nutrients: entry.nutrients as Partial<Record<Nutrient, number>>,
    aliases: entry.aliases ?? [],
  }));
}

// v26: adds direct CREA food-table names as ingredient search aliases where they are unambiguous.
// v25: completes missing ingredient nutrients from CREA's 2019 food composition tables where a reliable match exists.
// v24: applies the expanded ingredient aliases in the bundled seed to existing installations.
// v23: adds aliases and new ingredients for full coverage of sweet and savoury recipe imports.
// v22: populates nutritional values for the 67 ingredients that had empty nutrients.
// v21: adds mozzarellina with mozzarella's nutrition values.
// v19: many ingredients updated with edible alone tag.
// v18: 36 ingredients updated, 34 of them now edible alone (vegetables such as potato, pumpkin, spinach, eggplant).
// v17: revised seed with nutrients per 100 g and per serving, 980 ingredients, provenance and reliability.
// v16: nutritional values from external review (cooked cereals, fruit, vegetables, sweets, spices), types and duplicates fixed.
// v12: adds the gastronomia tag.
// v11: removes composite items or items with an alternative and applies the nutritional values.
// v10: curated stable ids (readable), aliases and i18n translations for ingredients.
// Note: the v11 reseed deletes planned meals linked to ingredients (the ingredient_ids change).
// Version of this seed in seed_meta: bump it when the seed changes
export const INGREDIENTS_SEED_VERSION = 26;

/**
 * Upserts seed ingredients by id when the seed changes or aliases are missing. Nothing is deleted: planned
 * entries and links survive a new seed. Returns the number of ingredients inserted.
 */
export async function seedIngredientsV2(): Promise<number> {
  const seed = loadSeedItems();
  if ((await getSeedVersion('ingredients')) >= INGREDIENTS_SEED_VERSION) {
    const known = await knownIngredients();
    const presentAliases = new Set(known.flatMap(item => item.aliases ?? []));
    const ownerByAlias = new Map<string, string | null>();
    for (const item of seed) {
      for (const alias of item.aliases) {
        const key = normalizeIngredientName(alias);
        if (!key) continue;
        const previousOwner = ownerByAlias.get(key);
        if (previousOwner === undefined) ownerByAlias.set(key, item.id);
        else if (previousOwner !== item.id) ownerByAlias.set(key, null);
      }
    }
    const aliasesArePresent = [...ownerByAlias].every(([alias, id]) =>
      id === null || presentAliases.has(alias),
    );
    if (aliasesArePresent) return 0;
    console.warn('Alias del seed ingredienti mancanti: sincronizzo di nuovo il seed.');
  }
  const result = await upsertIngredientsByName(seed);
  await setSeedVersion('ingredients', INGREDIENTS_SEED_VERSION);
  return result.inserted;
}
