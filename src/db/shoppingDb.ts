import { getDatabase, isWebMode, runWrite, runQueuedTransaction } from './connection';
import { listIngredients } from './ingredientsDb';
import {
  markPantryProductFinishedInSql,
  markPantryProductFinishedOnWeb,
  recordShoppingAdditionsInSql,
  recordShoppingAdditionsOnWeb,
} from './householdProductsDb';
import { WEB_STORAGE_KEYS, getWebData, setWebData } from './webStorage';
import { classifyShoppingDepartment } from '../utils/shoppingClassifier';
import { roundedWeightAmount, roundedVolumeAmount } from '../utils/shoppingAmounts';
import { newId } from '../utils/ids';
import { yieldToEventLoop } from '../utils/idle';
import { normalizeIngredientKey, cleanSupermarketIngredientName, formatSupermarketIngredientText, accumulateSupermarketItem, unitGroupKey } from '../utils/ingredientAggregator';
import { startPerformanceSpan } from '../utils/performanceLogging';
import type { ShoppingItem } from '../types/recipe';
import { emitPantryInventoryChanged } from '../services/syncEvents';

// --- SHOPPING LIST ---
export async function getShoppingItems(): Promise<ShoppingItem[]> {
  if (isWebMode()) {
    const items = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    const normalized: ShoppingItem[] = [];
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      normalized.push({
        ...item,
        category: classifyShoppingDepartment(item.name || item.ingredient_text, item.category),
      });
      if ((index + 1) % 100 === 0) await yieldToEventLoop();
    }
    return normalized;
  }

  try {
    return await readShoppingItemsRaw(getDatabase());
  } catch (e) {
    console.error('getShoppingItems error', e);
    return [];
  }
}

export function isNonPurchasableItem(cleanName: string, key: string): boolean {
  if (!cleanName && !key) return true;
  const n = (cleanName || '').toLowerCase().trim();
  const k = (key || '').toLowerCase().trim();
  if (k === 'ghiaccio' || k === 'cubetti di ghiaccio' || k === 'cubetto di ghiaccio' || n === 'ghiaccio') return true;
  if (/^acqua\b/i.test(k) || /^acqua\b/i.test(n)) {
    // Exclude water bought at the supermarket
    if (/acqua\s+di\s+cocco|acqua\s+tonica|acqua\s+di\s+rose|acqua\s+di\s+fiori/i.test(n)) return false;
    return true;
  }
  return false;
}

export interface AddShoppingItemInput {
  recipeId?: string;
  recipeTitle?: string;
  ingredientText: string;
  name: string;
  amount?: number | null;
  unit?: string;
  category?: string;
}

export async function addShoppingItems(items: AddShoppingItemInput[]): Promise<void> {
  try {
    await addShoppingItemsInternal(items);
  } catch (error) {
    console.error('addShoppingItems error', error);
  }
}

/** Strict variant for flows that must not update pantry state unless the shopping write succeeds. */
export function addShoppingItemsStrict(items: AddShoppingItemInput[]): Promise<void> {
  return addShoppingItemsInternal(items);
}

/** Adds a repurchase entry and clears its stock in the same SQLite transaction when available. */
export async function addShoppingItemsStrictAndFinishPantryProduct(
  items: AddShoppingItemInput[],
  householdProductId: string,
): Promise<void> {
  await addShoppingItemsInternal(items, async db => {
    if (db) await markPantryProductFinishedInSql(db, householdProductId);
    else markPantryProductFinishedOnWeb(householdProductId);
  });
  emitPantryInventoryChanged();
}

async function addShoppingItemsInternal(
  items: AddShoppingItemInput[],
  afterWrite?: (db: any | null) => Promise<void>,
): Promise<void> {
  if (!items || items.length === 0) return;
  const span = startPerformanceSpan('shopping_db', 'add_items', { requestedCount: items.length });

  const rawNewItems: ShoppingItem[] = items
    .filter(item => {
      const clean = cleanSupermarketIngredientName(item.name || item.ingredientText);
      const key = normalizeIngredientKey(clean);
      return Boolean(clean || key);
    })
    .map(item => {
      const cleanName = cleanSupermarketIngredientName(item.name || item.ingredientText);
      const category = classifyShoppingDepartment(cleanName, item.category);

      return {
        id: newId('shop'),
        recipe_id: item.recipeId,
        recipe_title: item.recipeTitle,
        ingredient_text: item.ingredientText || cleanName,
        name: cleanName,
        amount: item.amount ?? null,
        unit: item.unit || '',
        checked: false,
        category,
        created_at: Date.now()
      };
    });

  const ingredientsForTracking = await listIngredients();

  if (isWebMode()) {
    try {
      const writeStartedAt = Date.now();
      const existing = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
      await recordShoppingAdditionsOnWeb(rawNewItems, existing, ingredientsForTracking);
      setWebData(WEB_STORAGE_KEYS.SHOPPING, [...rawNewItems, ...existing]);
      span.mark('items_inserted', { durationMs: Date.now() - writeStartedAt, insertedCount: rawNewItems.length });
      await consolidateShoppingList('add_items');
      span.mark('consolidation_complete');
      await afterWrite?.(null);
      span.finish({ ok: true, insertedCount: rawNewItems.length, storage: 'web' });
    } catch (error) {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    return;
  }

  try {
    // Inserts and consolidation in the same queued transaction (no nested queued function)
    const insertAndConsolidate = async () => {
      await recordShoppingAdditionsInSql(
        getDatabase(),
        rawNewItems.map(item => ({ name: item.name, category: item.category })),
        ingredientsForTracking,
      );
      const insertStartedAt = Date.now();
      for (const item of rawNewItems) {
        await getDatabase().runAsync(
          `INSERT INTO shopping_item (id, recipe_id, recipe_title, ingredient_text, name, amount, unit, checked, category, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.recipe_id || null,
            item.recipe_title || null,
            item.ingredient_text,
            item.name,
            item.amount ?? null,
            item.unit || '',
            0,
            item.category,
            item.created_at
          ]
        );
      }
      span.mark('items_inserted', { durationMs: Date.now() - insertStartedAt, insertedCount: rawNewItems.length });
      // Consolidates and sums immediately to avoid duplicates and kitchen units
      await consolidateShoppingListInTx(getDatabase(), 'add_items');
      span.mark('consolidation_complete');
      await afterWrite?.(getDatabase());
    };

    if (typeof (getDatabase() as any).withTransactionAsync === 'function') {
      await runQueuedTransaction(getDatabase(), insertAndConsolidate);
    } else {
      await insertAndConsolidate();
    }
    span.finish({ ok: true, insertedCount: rawNewItems.length, storage: 'sqlite' });
  } catch (e) {
    span.finish({ ok: false, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/**
 * Consolidates the whole shopping list:
 * - Merges the same foods (e.g. "Yogurt di soia", "Pasta sfoglia", "Tofu")
 * - Removes confusing tablespoons, teaspoons, pinches and milligrams
 * - Rounds up rolls, blocks and packs (1.3 rolls -> 2 rolls)
 * - Sums weights and volumes into real supermarket sizes
 */
// SQL read of the list (same SQL and classification as getShoppingItems); errors bubble up to the caller
async function readShoppingItemsRaw(db: any): Promise<ShoppingItem[]> {
  const rows = await db.getAllAsync(`
    SELECT id, recipe_id, recipe_title, ingredient_text, name, amount, unit, checked, category, created_at
    FROM shopping_item
    ORDER BY checked ASC, created_at DESC
  `);
  const items: ShoppingItem[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    items.push({
      ...row,
      checked: Boolean(row.checked),
      category: classifyShoppingDepartment(row.name || row.ingredient_text, row.category),
    });
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }
  return items;
}

// Read, compute and write in the same context: call only inside a queued transaction
// (db null = web, localStorage). Never call from inside another runQueuedTransaction.
async function consolidateShoppingListInTx(db: any | null, source = 'unspecified'): Promise<number> {
  const span = startPerformanceSpan('shopping_db', 'consolidate_list', { source, storage: db ? 'sqlite' : 'web' });
  try {
    return await consolidateShoppingListWork(db, span);
  } catch (error) {
    span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

async function consolidateShoppingListWork(
  db: any | null,
  span: ReturnType<typeof startPerformanceSpan>,
): Promise<number> {
  const readStartedAt = Date.now();
  const all = db ? await readShoppingItemsRaw(db) : await getShoppingItems();
  span.mark('list_read_complete', { durationMs: Date.now() - readStartedAt, itemCount: all.length });
  if (all.length === 0) {
    span.finish({ changed: false, itemCount: 0 });
    return 0;
  }

  const unchecked: ShoppingItem[] = [];
  const checked: ShoppingItem[] = [];
  for (let index = 0; index < all.length; index++) {
    const item = all[index];
    (item.checked ? checked : unchecked).push(item);
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }

  const groupMap = new Map<string, {
    id?: string;
    cleanName: string;
    category: string;
    recipeTitles: string[];
    weightGrams: number | null;
    volumeMl: number | null;
    discreteCount: number | null;
    discreteUnit: string | null;
    hasKitchenUnitOnly: boolean;
  }>();

  const ingredientsStartedAt = Date.now();
  const ingredients = await listIngredients();
  span.mark('ingredients_loaded', { durationMs: Date.now() - ingredientsStartedAt, ingredientCount: ingredients.length });
  const unitWeightByKey = new Map<string, number>();
  for (let index = 0; index < ingredients.length; index++) {
    const ing = ingredients[index];
    if (typeof ing.unit_weight_g === 'number' && ing.unit_weight_g > 0) {
      unitWeightByKey.set(normalizeIngredientKey(ing.name), ing.unit_weight_g);
    }
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }
  if (unitWeightByKey.size === 0) {
    const seed = require('../data/ingredients.seed.json') as { name: string; unit_weight_g?: number | null }[];
    for (let index = 0; index < seed.length; index++) {
      const ing = seed[index];
      if (typeof ing.unit_weight_g === 'number' && ing.unit_weight_g > 0) {
        unitWeightByKey.set(normalizeIngredientKey(ing.name), ing.unit_weight_g);
      }
      if ((index + 1) % 100 === 0) await yieldToEventLoop();
    }
  }

  const hasMassForBaseKey = new Set<string>();
  for (let index = 0; index < unchecked.length; index++) {
    const item = unchecked[index];
    const cleanName = cleanSupermarketIngredientName(item.name || item.ingredient_text);
    const baseKey = normalizeIngredientKey(cleanName);
    if (unitGroupKey(item.unit) === 'mass') {
      hasMassForBaseKey.add(baseKey);
    }
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }

  for (let index = 0; index < unchecked.length; index++) {
    const item = unchecked[index];
    const cleanName = cleanSupermarketIngredientName(item.name || item.ingredient_text);
    const baseKey = normalizeIngredientKey(cleanName);
    if (!cleanName && !baseKey) {
      continue;
    }
    const rawGroup = unitGroupKey(item.unit);
    const unitWeight = unitWeightByKey.get(baseKey);
    const convertToGrams =
      unitWeight !== undefined &&
      hasMassForBaseKey.has(baseKey) &&
      (rawGroup === 'none' || rawGroup === 'count:pezzo') &&
      item.amount !== null &&
      item.amount > 0;

    const effectiveAmount = convertToGrams ? item.amount! * unitWeight! : item.amount;
    const effectiveUnit = convertToGrams ? 'g' : item.unit;

    // Non-summable units (e.g. 500 g and 1 pack) stay in separate groups
    const key = `${baseKey}|${unitGroupKey(effectiveUnit)}`;
    const category = classifyShoppingDepartment(cleanName, item.category);

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        id: item.id,
        cleanName,
        category,
        recipeTitles: item.recipe_title ? [item.recipe_title] : [],
        weightGrams: null,
        volumeMl: null,
        discreteCount: null,
        discreteUnit: null,
        hasKitchenUnitOnly: false,
      });
    }

    const group = groupMap.get(key)!;
    if (item.recipe_title && !group.recipeTitles.includes(item.recipe_title)) {
      group.recipeTitles.push(item.recipe_title);
    }

    accumulateSupermarketItem(
      group as any,
      effectiveAmount,
      effectiveUnit,
      item.recipe_title,
      item.ingredient_text || item.name
    );
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }

  const consolidatedNewItems: ShoppingItem[] = [];
  let groupIndex = 0;
  for (const group of groupMap.values()) {
    // Same rounding as roundedWeightAmount / roundedVolumeAmount (25 g/ml, minimum 50 g),
    // so the row text uses the same weights as amount and unit
    const roundedGrams = group.weightGrams !== null
      ? (group.weightGrams < 50 ? 50 : Math.round(group.weightGrams / 25) * 25)
      : null;
    const roundedMl = group.volumeMl !== null ? Math.round(group.volumeMl / 25) * 25 : null;
    const text = formatSupermarketIngredientText(
      group.cleanName,
      group.discreteCount,
      group.discreteUnit,
      roundedGrams,
      roundedMl,
    );

    // Quantity rounded only once: amount and unit both derive from here
    const weight = group.weightGrams !== null ? roundedWeightAmount(group.weightGrams) : null;
    const volume = group.volumeMl !== null ? roundedVolumeAmount(group.volumeMl) : null;

    consolidatedNewItems.push({
      id: group.id || newId('shop'),
      name: group.cleanName,
      ingredient_text: text,
      amount: group.discreteCount !== null
        ? Math.max(1, Math.ceil(group.discreteCount))
        : weight
        ? weight.amount
        : volume
        ? volume.amount
        : null,
      unit: group.discreteCount !== null
        ? (group.discreteUnit || '')
        : weight
        ? weight.unit
        : volume
        ? volume.unit
        : '',
      checked: false,
      category: group.category,
      created_at: Date.now(),
      recipe_title: group.recipeTitles.length > 0 ? group.recipeTitles.join(', ') : undefined,
    });
    groupIndex++;
    if (groupIndex % 100 === 0) await yieldToEventLoop();
  }
  span.mark('groups_computed', {
    uncheckedCount: unchecked.length,
    checkedCount: checked.length,
    groupCount: groupMap.size,
    consolidatedCount: consolidatedNewItems.length,
  });

  // Compared by id (not by index) on all visible fields: if nothing changes nothing is written
  const uncheckedById = new Map<string, ShoppingItem>();
  for (let index = 0; index < unchecked.length; index++) {
    const item = unchecked[index];
    uncheckedById.set(item.id, item);
    if ((index + 1) % 100 === 0) await yieldToEventLoop();
  }
  let hasChanges = unchecked.length !== consolidatedNewItems.length;
  if (!hasChanges) {
    for (let index = 0; index < consolidatedNewItems.length; index++) {
      const item = consolidatedNewItems[index];
      const original = uncheckedById.get(item.id);
      if (
        !original ||
        item.name !== original.name ||
        (item.amount ?? null) !== (original.amount ?? null) ||
        (item.unit || '') !== (original.unit || '') ||
        item.ingredient_text !== original.ingredient_text ||
        item.category !== original.category ||
        item.checked !== Boolean(original.checked)
      ) {
        hasChanges = true;
        break;
      }
      if ((index + 1) % 100 === 0) await yieldToEventLoop();
    }
  }

  // Early return before any DELETE
  if (!hasChanges) {
    span.finish({ changed: false, itemCount: all.length, consolidatedCount: consolidatedNewItems.length });
    return consolidatedNewItems.length;
  }

  const fullConsolidated = [...consolidatedNewItems, ...checked];

  if (!db) {
    setWebData(WEB_STORAGE_KEYS.SHOPPING, fullConsolidated);
    span.finish({ changed: true, itemCount: all.length, consolidatedCount: consolidatedNewItems.length });
    return consolidatedNewItems.length;
  }

  // 1. Delete ONLY unchecked items that are subject to consolidation
  // Checked cart items remain untouched and 100% protected
  const writeStartedAt = Date.now();
  await db.runAsync('DELETE FROM shopping_item WHERE checked = 0');

  // 2. Insert new consolidated items
  for (const item of consolidatedNewItems) {
    await db.runAsync(
      `INSERT INTO shopping_item (id, recipe_id, recipe_title, ingredient_text, name, amount, unit, checked, category, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.recipe_id || null,
        item.recipe_title || null,
        item.ingredient_text,
        item.name,
        item.amount ?? null,
        item.unit || '',
        0,
        item.category,
        item.created_at
      ]
    );
  }

  span.mark('database_rewrite_complete', {
    durationMs: Date.now() - writeStartedAt,
    deletedUncheckedCount: unchecked.length,
    insertedCount: consolidatedNewItems.length,
  });
  span.finish({ changed: true, itemCount: all.length, consolidatedCount: consolidatedNewItems.length });
  return consolidatedNewItems.length;
}

export async function consolidateShoppingList(source = 'direct'): Promise<number> {
  if (isWebMode()) {
    return consolidateShoppingListInTx(null, source);
  }

  try {
    if (typeof (getDatabase() as any).withTransactionAsync === 'function') {
      // Read, compute and write in the same queued transaction: no TOCTOU
      return await runQueuedTransaction(getDatabase(), () => consolidateShoppingListInTx(getDatabase(), source));
    }
    return await consolidateShoppingListInTx(getDatabase(), source);
  } catch (e) {
    console.error('consolidateShoppingList error', e);
    return 0;
  }
}

/** Updates quantity and unit of a list item; the ingredient text follows the quantity. */
export async function updateShoppingItemQuantity(id: string, name: string, amount: number | null, unit: string): Promise<void> {
  const ingredientText = (amount === null ? name : `${amount} ${unit} ${name}`).replace(/\s+/g, ' ').trim();
  if (isWebMode()) {
    const existing = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    setWebData(WEB_STORAGE_KEYS.SHOPPING, existing.map(item => item.id === id
      ? { ...item, amount, unit, ingredient_text: ingredientText }
      : item));
    return;
  }
  try {
    await runWrite(() => getDatabase().runAsync(
      'UPDATE shopping_item SET amount = ?, unit = ?, ingredient_text = ? WHERE id = ?',
      [amount, unit, ingredientText, id]
    ));
  } catch (e) {
    console.error('updateShoppingItemQuantity error', e);
    throw e;
  }
}

export async function setShoppingItemsChecked(changes: { id: string; checked: boolean }[]): Promise<void> {
  if (changes.length === 0) return;

  if (isWebMode()) {
    const existing = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    const checkedById = new Map(changes.map(change => [change.id, change.checked]));
    const updated = existing.map(item => checkedById.has(item.id)
      ? { ...item, checked: checkedById.get(item.id)! }
      : item);
    setWebData(WEB_STORAGE_KEYS.SHOPPING, updated);
    return;
  }

  try {
    // Keep the SQL below SQLite's 999-parameter limit (three parameters per item).
    await runWrite(async () => {
      const db = getDatabase();
      const batchSize = 300;
      for (let offset = 0; offset < changes.length; offset += batchSize) {
        const batch = changes.slice(offset, offset + batchSize);
        const cases = batch.map(() => 'WHEN ? THEN ?').join(' ');
        const ids = batch.map(() => '?').join(', ');
        const values = batch.flatMap(change => [change.id, change.checked ? 1 : 0]);
        await db.runAsync(
          `UPDATE shopping_item SET checked = CASE id ${cases} ELSE checked END WHERE id IN (${ids})`,
          [...values, ...batch.map(change => change.id)],
        );
      }
    });
  } catch (e) {
    console.error('setShoppingItemsChecked error', e);
    throw e;
  }
}

export async function setShoppingItemChecked(id: string, checked: boolean): Promise<void> {
  await setShoppingItemsChecked([{ id, checked }]);
}

export async function deleteShoppingItem(id: string): Promise<void> {
  if (isWebMode()) {
    const existing = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    setWebData(WEB_STORAGE_KEYS.SHOPPING, existing.filter(i => i.id !== id));
    return;
  }

  try {
    await runWrite(() => getDatabase().runAsync('DELETE FROM shopping_item WHERE id = ?', [id]));
  } catch (e) {
    console.error('deleteShoppingItem error', e);
  }
}

export async function clearCheckedShoppingItems(): Promise<void> {
  if (isWebMode()) {
    const existing = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    setWebData(WEB_STORAGE_KEYS.SHOPPING, existing.filter(i => !i.checked));
    return;
  }

  try {
    await runWrite(() => getDatabase().runAsync('DELETE FROM shopping_item WHERE checked = 1'));
  } catch (e) {
    console.error('clearCheckedShoppingItems error', e);
  }
}

export async function clearAllShoppingItems(): Promise<void> {
  if (isWebMode()) {
    setWebData(WEB_STORAGE_KEYS.SHOPPING, []);
    return;
  }

  try {
    await runWrite(() => getDatabase().runAsync('DELETE FROM shopping_item'));
  } catch (e) {
    console.error('clearAllShoppingItems error', e);
  }
}
