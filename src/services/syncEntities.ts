// What is synced and how each entity maps between this device and the server (see syncEngine.ts).
// Remote payloads use the server's column names and types (booleans, jsonb objects and arrays);
// each entity converts them to and from its local tables.
import { NUTRIENTS } from '../types/catalog';
import { mergeReadyMealIntoSeed, mergeRecipeIntoSeed, mergeUserIntoSeed, resolveMergedId } from '../db/ingredientMerge';
import { isSeedReadyMealId, seedReadyMealIdByName } from '../db/readyMealSeed';
import type { SyncedEntity } from '../db/syncSchema';
import { stripForkOnly } from '../utils/recipeCleanup';

// Returned by load() for a row that is not synced (e.g. a seed ingredient)
export const SKIP = Symbol('skip');

export interface EntityConfig {
  entity: SyncedEntity;
  table: string;
  // Remote payload of the local row (without household_id and deleted_at); null when the row is gone
  load(db: any, id: string): Promise<Record<string, any> | null | typeof SKIP>;
  // Writes the remote row locally (called inside runRemoteApply). false: cannot be applied yet, try later
  apply(db: any, remote: Record<string, any>): Promise<boolean>;
  remove(db: any, id: string): Promise<void>;
}

// Generic table with plain columns (same names on both sides)
function plainEntity(
  entity: SyncedEntity,
  table: string,
  columns: string[],
  booleanColumns: string[],
  canApply: (db: any, r: Record<string, any>) => Promise<boolean>,
): EntityConfig {
  const columnList = columns.join(', ');
  const updates = columns.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ');
  const insertSql = `INSERT INTO ${table} (${columnList}) VALUES (${columns.map(() => '?').join(', ')})
    ON CONFLICT(id) DO UPDATE SET ${updates}`;
  return {
    entity,
    table,
    async load(db, id) {
      const row = await db.getFirstAsync(`SELECT ${columnList} FROM ${table} WHERE id = ?`, [id]);
      if (!row) return null;
      const payload: Record<string, any> = {};
      for (const col of columns) {
        const v = row[col] ?? null;
        payload[col] = booleanColumns.includes(col) ? !!v : v;
      }
      return payload;
    },
    async apply(db, r) {
      if (!(await canApply(db, r))) return false;
      const values = columns.map(c => {
        const v = r[c] ?? null;
        return booleanColumns.includes(c) ? (v ? 1 : 0) : v;
      });
      await db.runAsync(insertSql, values);
      return true;
    },
    async remove(db, id) {
      await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [id]);
    },
  };
}

const always = async () => true;

const SHOPPING = plainEntity(
  'shopping_item',
  'shopping_item',
  ['id', 'recipe_id', 'recipe_title', 'ingredient_text', 'name', 'amount', 'unit', 'checked', 'category', 'created_at'],
  ['checked'],
  always,
);

const HOUSEHOLD_PRODUCT_BASE = plainEntity(
  'household_product',
  'household_product',
  [
    'id', 'product_key', 'ingredient_id', 'name', 'category', 'in_pantry', 'quantity', 'unit',
    'threshold_amount', 'threshold_unit', 'shopping_add_count', 'pantry_add_count',
    'last_shopping_added_at', 'last_pantry_added_at', 'created_at',
  ],
  ['in_pantry'],
  always,
);
const HOUSEHOLD_PRODUCT: EntityConfig = {
  ...HOUSEHOLD_PRODUCT_BASE,
  async apply(db, remote) {
    const applied = await HOUSEHOLD_PRODUCT_BASE.apply(db, remote);
    if (applied) await db.runAsync('UPDATE household_product SET updated_at = ? WHERE id = ?', [Date.now(), remote.id]);
    return applied;
  },
};

// Planner: recipe, ingredient and ready meal references are applied only when they exist on this device.
// Recipes created by the user are not synced yet (fase 5, last step): their entries are skipped elsewhere.
async function exists(db: any, table: string, id: string | null | undefined): Promise<boolean> {
  if (!id) return true;
  const row = await db.getFirstAsync(`SELECT 1 AS found FROM ${table} WHERE id = ? LIMIT 1`, [id]);
  return !!row;
}

const MEAL_PLAN_COLUMNS = [
  'id', 'date', 'slot', 'kind', 'recipe_id', 'ingredient_id', 'ready_meal_id', 'label',
  'amount', 'unit', 'count', 'servings', 'recipe_source', 'notes', 'created_at',
];
const mealPlanBase = plainEntity(
  'meal_plan',
  'meal_plan',
  MEAL_PLAN_COLUMNS,
  [],
  async (db, r) =>
    (await exists(db, 'recipe', r.recipe_id)) &&
    (await exists(db, 'ingredient', r.ingredient_id)) &&
    (await exists(db, 'ready_meal', r.ready_meal_id)),
);
const MEAL_PLAN: EntityConfig = {
  ...mealPlanBase,
  // A reference to an ingredient or a ready meal merged into a seed one is redirected to the seed (seed wins)
  async apply(db, r) {
    const ingredientId = await resolveMergedId(db, r.ingredient_id);
    const readyMealId = await resolveMergedId(db, r.ready_meal_id);
    const recipeId = await resolveMergedId(db, r.recipe_id);
    return mealPlanBase.apply(db, { ...r, recipe_id: recipeId, ingredient_id: ingredientId, ready_meal_id: readyMealId });
  },
};

// Ingredients created by the user. The seed ingredients (source 'seed') are never synced.
const INGREDIENT_COLUMNS = [
  'id', 'name', 'name_key', 'type', 'tags', 'edible_alone', 'default_amount', 'default_unit',
  'purchase_amount', 'purchase_unit', 'density_g_per_ml', 'created_at',
];
const INGREDIENT_UPDATES = INGREDIENT_COLUMNS.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ');
const INGREDIENT_INSERT = `INSERT INTO ingredient (${INGREDIENT_COLUMNS.join(', ')}, source, updated_at)
  VALUES (${INGREDIENT_COLUMNS.map(() => '?').join(', ')}, 'user', ?)
  ON CONFLICT(id) DO UPDATE SET ${INGREDIENT_UPDATES}, updated_at = excluded.updated_at`;

const NUTRIENT_COLUMNS_SQL = NUTRIENTS.join(', ');

const INGREDIENT: EntityConfig = {
  entity: 'ingredient',
  table: 'ingredient',
  async load(db, id) {
    const row = await db.getFirstAsync(
      `SELECT ${INGREDIENT_COLUMNS.join(', ')}, source FROM ingredient WHERE id = ?`,
      [id],
    );
    if (!row) return null;
    if (row.source !== 'user') return SKIP;

    const nutrientRow = await db.getFirstAsync(
      `SELECT ${NUTRIENT_COLUMNS_SQL} FROM ingredient_nutrition WHERE ingredient_id = ?`,
      [id],
    );
    const nutrients: Record<string, number> = {};
    for (const n of NUTRIENTS) {
      if (nutrientRow && nutrientRow[n] !== null && nutrientRow[n] !== undefined) nutrients[n] = nutrientRow[n];
    }
    const aliasRows: { alias_key: string }[] = await db.getAllAsync(
      "SELECT alias_key FROM ingredient_alias WHERE ingredient_id = ? AND source = 'user' ORDER BY alias_key",
      [id],
    );
    return {
      id: row.id,
      name: row.name,
      name_key: row.name_key,
      type: row.type,
      tags: JSON.parse(row.tags || '[]'),
      edible_alone: !!row.edible_alone,
      default_amount: row.default_amount ?? null,
      default_unit: row.default_unit ?? '',
      purchase_amount: row.purchase_amount ?? null,
      purchase_unit: row.purchase_unit ?? '',
      density_g_per_ml: row.density_g_per_ml ?? null,
      nutrients,
      aliases: aliasRows.map(a => a.alias_key),
      created_at: row.created_at,
    };
  },

  async apply(db, r) {
    // Seed wins: a user ingredient with the name of a seed ingredient is merged into the seed one
    const seed = await db.getFirstAsync(
      "SELECT id FROM ingredient WHERE name_key = ? AND source = 'seed' LIMIT 1",
      [r.name_key],
    );
    if (seed && seed.id !== r.id) {
      await mergeUserIntoSeed(db, r.id, seed.id, true);
      // The aliases the user gave the duplicate are kept on the seed ingredient
      for (const alias of r.aliases ?? []) {
        await db.runAsync(
          "INSERT OR IGNORE INTO ingredient_alias (alias_key, ingredient_id, source) VALUES (?, ?, 'user')",
          [alias, seed.id],
        );
      }
      return true;
    }

    const now = Date.now();
    await db.runAsync(INGREDIENT_INSERT, [
      r.id, r.name, r.name_key, r.type, JSON.stringify(r.tags ?? []), r.edible_alone ? 1 : 0,
      r.default_amount ?? null, r.default_unit ?? '', r.purchase_amount ?? null, r.purchase_unit ?? '',
      r.density_g_per_ml ?? null, r.created_at, now,
    ]);

    await db.runAsync('DELETE FROM ingredient_nutrition WHERE ingredient_id = ?', [r.id]);
    const nutrients = r.nutrients ?? {};
    await db.runAsync(
      `INSERT INTO ingredient_nutrition (ingredient_id, ${NUTRIENT_COLUMNS_SQL})
       VALUES (?, ${NUTRIENTS.map(() => '?').join(', ')})`,
      [r.id, ...NUTRIENTS.map(n => (nutrients[n] === undefined ? null : nutrients[n]))],
    );

    await db.runAsync("DELETE FROM ingredient_alias WHERE ingredient_id = ? AND source = 'user'", [r.id]);
    for (const alias of r.aliases ?? []) {
      // An alias key already owned by a seed ingredient stays with the seed
      await db.runAsync(
        "INSERT OR IGNORE INTO ingredient_alias (alias_key, ingredient_id, source) VALUES (?, ?, 'user')",
        [alias, r.id],
      );
    }
    return true;
  },

  async remove(db, id) {
    await db.runAsync('DELETE FROM ingredient WHERE id = ?', [id]);
  },
};

// Ready meals created by the user. The seed meals (see readyMealSeed.ts) are never synced.
const READY_MEAL_COLUMNS = ['id', 'name', 'category', 'tags', 'slots', 'default_count', 'nutrients', 'created_at'];
const READY_MEAL: EntityConfig = {
  entity: 'ready_meal',
  table: 'ready_meal',
  async load(db, id) {
    if (isSeedReadyMealId(id)) return SKIP;
    const row = await db.getFirstAsync(`SELECT ${READY_MEAL_COLUMNS.join(', ')} FROM ready_meal WHERE id = ?`, [id]);
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      tags: JSON.parse(row.tags || '[]'),
      slots: JSON.parse(row.slots || '[]'),
      default_count: row.default_count,
      nutrients: JSON.parse(row.nutrients || '{}'),
      created_at: row.created_at,
    };
  },

  async apply(db, r) {
    // Seed wins: a user ready meal with the name of a seed meal is merged into the seed one
    const seedId = seedReadyMealIdByName(r.name ?? '');
    if (seedId && seedId !== r.id) {
      const seedRow = await db.getFirstAsync('SELECT id FROM ready_meal WHERE id = ?', [seedId]);
      if (seedRow) {
        await mergeReadyMealIntoSeed(db, r.id, seedId, true);
        return true;
      }
    }
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO ready_meal (id, name, category, tags, slots, default_count, nutrients, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category, tags = excluded.tags,
         slots = excluded.slots, default_count = excluded.default_count, nutrients = excluded.nutrients,
         updated_at = excluded.updated_at`,
      [r.id, r.name, r.category, JSON.stringify(r.tags ?? []), JSON.stringify(r.slots ?? []),
        r.default_count ?? 1, JSON.stringify(r.nutrients ?? {}), r.created_at, now],
    );
    return true;
  },

  async remove(db, id) {
    await db.runAsync('DELETE FROM ready_meal WHERE id = ?', [id]);
  },
};

// Recipes created with the magic importer (origin = 'ai'). Bundled recipes ('bundled') are the seed and
// the files imported by hand ('file') stay on their device: neither is synced.
// Origins that are personal (synced): ai recipes and their variants
const PERSONAL_ORIGINS = ['ai', 'ai_variant'];
const titleKey = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();
// Remote shape: one JSON document per recipe (table recipe_doc). The server only needs the household, the id, the
// version, the update time and the deletion time; everything else lives in doc, so the format can evolve without
// a database migration. schema_version tells the readers which shape doc has.
const RECIPE_DOC_VERSION = 1;

const RECIPE: EntityConfig = {
  entity: 'recipe',
  table: 'recipe_doc',
  async load(db, id) {
    const row = await db.getFirstAsync(
      'SELECT id, summary_json, category, diet, origin, variant_of, created_at FROM recipe WHERE id = ?',
      [id],
    );
    if (!row) return null;
    if (!PERSONAL_ORIGINS.includes(row.origin)) return SKIP;
    const body = await db.getFirstAsync('SELECT body_json FROM recipe_body WHERE recipe_id = ?', [id]);
    const lines = await db.getAllAsync(
      'SELECT ingredient_id, amount, unit, note, position FROM recipe_ingredient WHERE recipe_id = ? ORDER BY position',
      [id],
    );
    return {
      id: row.id,
      schema_version: RECIPE_DOC_VERSION,
      doc: {
        origin: row.origin,
        category: row.category,
        diet: row.diet,
        variant_of: row.variant_of ?? null,
        created_at: row.created_at,
        summary: JSON.parse(row.summary_json),
        body: JSON.parse(body?.body_json ?? '{}'),
        ingredients: lines,
      },
    };
  },

  async apply(db, r) {
    // A document written in a shape this app does not read yet: kept for later (deferred), never misread
    if (r.schema_version !== RECIPE_DOC_VERSION) return false;
    const d = r.doc ?? {};
    if (!PERSONAL_ORIGINS.includes(d.origin)) return true;
    // Seed wins: a user recipe with the title of a bundled recipe is merged into the bundled one
    const key = titleKey(String(d.summary?.title ?? ''));
    const bundled: { id: string; summary_json: string }[] = await db.getAllAsync(
      "SELECT id, summary_json FROM recipe WHERE origin = 'bundled'",
    );
    const seed = bundled.find(b => titleKey(String(JSON.parse(b.summary_json).title ?? '')) === key);
    // A variant keeps the title of its original: it is never merged by title (it belongs to its original)
    if (seed && seed.id !== r.id && !d.variant_of) {
      await mergeRecipeIntoSeed(db, r.id, seed.id, true);
      return true;
    }

    // The recipe waits (deferred, see syncEngine.ts) until every ingredient of its lines exists here: no line is lost
    for (const line of d.ingredients ?? []) {
      const ingredientId = await resolveMergedId(db, line.ingredient_id);
      if (!(await db.getFirstAsync('SELECT 1 AS found FROM ingredient WHERE id = ?', [ingredientId]))) return false;
    }

    const cleanSummary = stripForkOnly(d.summary ?? {});
    const cleanBody = stripForkOnly(d.body ?? {});

    await db.runAsync(
      `INSERT INTO recipe (id, summary_json, category, diet, origin, variant_of, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET summary_json = excluded.summary_json, category = excluded.category,
         diet = excluded.diet, origin = excluded.origin, variant_of = excluded.variant_of, updated_at = excluded.updated_at`,
      [r.id, JSON.stringify(cleanSummary), d.category, d.diet, d.origin, d.variant_of ?? null, d.created_at, Date.now()],
    );
    await db.runAsync(
      `INSERT INTO recipe_body (recipe_id, body_json) VALUES (?, ?)
       ON CONFLICT(recipe_id) DO UPDATE SET body_json = excluded.body_json`,
      [r.id, JSON.stringify(cleanBody)],
    );
    await db.runAsync('DELETE FROM recipe_ingredient WHERE recipe_id = ?', [r.id]);
    for (const line of d.ingredients ?? []) {
      const ingredientId = await resolveMergedId(db, line.ingredient_id);
      const present = await db.getFirstAsync('SELECT 1 AS found FROM ingredient WHERE id = ?', [ingredientId]);
      // An ingredient this device does not have: the line is dropped, the recipe is kept
      if (!present) {
        console.warn(`Ricetta ${r.id}: ingrediente ${line.ingredient_id} non presente, riga saltata`);
        continue;
      }
      await db.runAsync(
        'INSERT INTO recipe_ingredient (recipe_id, ingredient_id, amount, unit, note, position) VALUES (?, ?, ?, ?, ?, ?)',
        [r.id, ingredientId, line.amount ?? null, line.unit ?? '', line.note ?? '', line.position],
      );
    }
    return true;
  },

  async remove(db, id) {
    await db.runAsync('DELETE FROM recipe WHERE id = ?', [id]);
  },
};

// Favorites are shared with the household: one row per recipe. A favorite of a recipe the device does not have is skipped
const FAVORITE: EntityConfig = {
  entity: 'favorite',
  table: 'favorite',
  async load(db, id) {
    const row = await db.getFirstAsync('SELECT recipe_id, created_at FROM favorite WHERE recipe_id = ?', [id]);
    if (!row) return null;
    return { id: row.recipe_id, created_at: row.created_at };
  },
  async apply(db, r) {
    const recipeId = await resolveMergedId(db, r.id);
    const present = await db.getFirstAsync('SELECT 1 AS found FROM recipe WHERE id = ?', [recipeId]);
    if (!present) return false;
    await db.runAsync(
      'INSERT INTO favorite (recipe_id, created_at) VALUES (?, ?) ON CONFLICT(recipe_id) DO UPDATE SET created_at = excluded.created_at',
      [recipeId, r.created_at],
    );
    return true;
  },
  async remove(db, id) {
    await db.runAsync('DELETE FROM favorite WHERE recipe_id = ?', [id]);
  },
};

// Notes are shared with the household: one note per recipe, the last write wins (the server updated_at)
const RECIPE_NOTE: EntityConfig = {
  entity: 'recipe_note',
  table: 'recipe_note',
  async load(db, id) {
    const row = await db.getFirstAsync('SELECT recipe_id, notes FROM recipe_note WHERE recipe_id = ?', [id]);
    if (!row) return null;
    return { id: row.recipe_id, notes: row.notes };
  },
  async apply(db, r) {
    const recipeId = await resolveMergedId(db, r.id);
    const present = await db.getFirstAsync('SELECT 1 AS found FROM recipe WHERE id = ?', [recipeId]);
    if (!present) return false;
    await db.runAsync(
      'INSERT INTO recipe_note (recipe_id, notes, updated_at) VALUES (?, ?, ?) ON CONFLICT(recipe_id) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at',
      [recipeId, r.notes ?? '', Date.now()],
    );
    return true;
  },
  async remove(db, id) {
    await db.runAsync('DELETE FROM recipe_note WHERE recipe_id = ?', [id]);
  },
};

// Order: ingredients and ready meals first, so a planner entry that uses them finds them in the same run
export const SYNC_ENTITY_CONFIGS: EntityConfig[] = [INGREDIENT, READY_MEAL, HOUSEHOLD_PRODUCT, RECIPE, FAVORITE, RECIPE_NOTE, SHOPPING, MEAL_PLAN];
