import { getSeedVersion, setSeedVersion } from '../db/seedMeta';
import { getAllNonFoodProducts, upsertNonFoodProducts } from '../db/nonFoodDb';
import { NON_FOOD_DEPARTMENTS, type NonFoodDepartment, type NonFoodProduct } from '../types/nonFood';

// Bump when src/data/nonFood.seed.json is populated or updated externally.
export const NON_FOOD_SEED_VERSION = 1;
const NON_FOOD_SEED_KEY = 'non_food';

const DEPARTMENT_SET = new Set<string>(NON_FOOD_DEPARTMENTS);

interface RawNonFoodSeedEntry {
  id?: unknown;
  name?: unknown;
  department?: unknown;
  default_amount?: unknown;
  default_unit?: unknown;
  aliases?: unknown;
  notes?: unknown;
}

function loadNonFoodSeed(): NonFoodProduct[] {
  const raw = require('../data/nonFood.seed.json') as RawNonFoodSeedEntry[];
  if (!Array.isArray(raw)) return [];

  const items: NonFoodProduct[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || typeof entry.name !== 'string' || !entry.name.trim()) {
      continue;
    }
    const dept = typeof entry.department === 'string' && DEPARTMENT_SET.has(entry.department)
      ? (entry.department as NonFoodDepartment)
      : 'CAT_SHOPPING_VARIE';

    items.push({
      id: entry.id.trim(),
      name: entry.name.trim(),
      department: dept,
      default_amount: typeof entry.default_amount === 'number' && Number.isFinite(entry.default_amount) ? entry.default_amount : 1,
      default_unit: typeof entry.default_unit === 'string' ? entry.default_unit : '',
      aliases: Array.isArray(entry.aliases) ? entry.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0) : [],
      ...(typeof entry.notes === 'string' && entry.notes.trim() ? { notes: entry.notes.trim() } : {}),
    });
  }
  return items;
}

/**
 * Seeds non-food products from `src/data/nonFood.seed.json` separately from food seeds.
 * Guarded by `seed_meta` (`non_food`).
 */
export async function seedNonFoodV1(): Promise<number> {
  if ((await getSeedVersion(NON_FOOD_SEED_KEY)) >= NON_FOOD_SEED_VERSION) return 0;
  const items = loadNonFoodSeed();
  const count = await upsertNonFoodProducts(items);
  await setSeedVersion(NON_FOOD_SEED_KEY, NON_FOOD_SEED_VERSION);
  return count;
}

export { getAllNonFoodProducts };
