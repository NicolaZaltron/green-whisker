import { getDatabase, isWebMode, runQueuedTransaction, runWrite } from './connection';
import { WEB_STORAGE_KEYS, getWebData, setWebData } from './webStorage';
import { listIngredients } from './ingredientsDb';
import type { Ingredient } from '../types/catalog';
import type { HouseholdProduct, HouseholdProductSuggestion } from '../types/householdProduct';
import type { ShoppingItem } from '../types/recipe';
import { buildIngredientNameIndex, identifyHouseholdProduct, isHouseholdFoodCategory, mergeStockQuantity } from '../services/householdProductLogic';
import { classifyShoppingDepartment } from '../utils/shoppingClassifier';
import { emitPantryInventoryChanged } from '../services/syncEvents';

export interface HouseholdProductInput {
  name: string;
  category?: string;
  quantity?: number | null;
  unit?: string;
  thresholdAmount?: number | null;
  thresholdUnit?: string;
}

export interface TransferShoppingResult {
  movedCount: number;
  skippedCount: number;
  movedNames: string[];
}

export interface ShoppingAddition {
  name: string;
  category?: string;
}

const PRODUCT_COLUMNS = `
  id, product_key, ingredient_id, name, category, in_pantry, quantity, unit,
  threshold_amount, threshold_unit, shopping_add_count, pantry_add_count,
  last_shopping_added_at, last_pantry_added_at, created_at, updated_at
`;

function fromSqlRow(row: any): HouseholdProduct {
  return {
    ...row,
    category: classifyShoppingDepartment(row.name || '', row.category),
    ingredient_id: row.ingredient_id ?? null,
    in_pantry: !!row.in_pantry,
    quantity: row.quantity ?? null,
    unit: row.unit ?? '',
    threshold_amount: row.threshold_amount ?? null,
    threshold_unit: row.threshold_unit ?? '',
    shopping_add_count: row.shopping_add_count ?? 0,
    pantry_add_count: row.pantry_add_count ?? 0,
    last_shopping_added_at: row.last_shopping_added_at ?? null,
    last_pantry_added_at: row.last_pantry_added_at ?? null,
  };
}

function getWebProducts(): HouseholdProduct[] {
  return getWebData<HouseholdProduct[]>(WEB_STORAGE_KEYS.HOUSEHOLD_PRODUCTS, []).map(product => ({
    ...product,
    category: classifyShoppingDepartment(product.name, product.category),
    in_pantry: Boolean(product.in_pantry),
    quantity: product.quantity ?? null,
    threshold_amount: product.threshold_amount ?? null,
    shopping_add_count: product.shopping_add_count ?? 0,
    pantry_add_count: product.pantry_add_count ?? 0,
    last_shopping_added_at: product.last_shopping_added_at ?? null,
    last_pantry_added_at: product.last_pantry_added_at ?? null,
  }));
}

function setWebProducts(products: HouseholdProduct[]): void {
  setWebData(WEB_STORAGE_KEYS.HOUSEHOLD_PRODUCTS, products);
}

function productValues(product: HouseholdProduct): unknown[] {
  return [
    product.id, product.product_key, product.ingredient_id, product.name, product.category,
    product.in_pantry ? 1 : 0, product.quantity, product.unit, product.threshold_amount,
    product.threshold_unit, product.shopping_add_count, product.pantry_add_count,
    product.last_shopping_added_at, product.last_pantry_added_at, product.created_at, product.updated_at,
  ];
}

async function writeProduct(db: any, product: HouseholdProduct): Promise<void> {
  await db.runAsync(
    `INSERT INTO household_product (${PRODUCT_COLUMNS}) VALUES (${Array.from({ length: 16 }, () => '?').join(', ')})
     ON CONFLICT(id) DO UPDATE SET
       product_key = excluded.product_key, ingredient_id = excluded.ingredient_id, name = excluded.name,
       category = excluded.category, in_pantry = excluded.in_pantry, quantity = excluded.quantity,
       unit = excluded.unit, threshold_amount = excluded.threshold_amount, threshold_unit = excluded.threshold_unit,
       shopping_add_count = excluded.shopping_add_count, pantry_add_count = excluded.pantry_add_count,
       last_shopping_added_at = excluded.last_shopping_added_at, last_pantry_added_at = excluded.last_pantry_added_at,
       created_at = excluded.created_at, updated_at = excluded.updated_at`,
    productValues(product),
  );
}

function upsertWebProduct(products: HouseholdProduct[], product: HouseholdProduct): HouseholdProduct[] {
  const index = products.findIndex(p => p.id === product.id || p.product_key === product.product_key);
  if (index < 0) return [product, ...products];
  const next = products.slice();
  next[index] = product;
  return next;
}

function createProduct(
  identity: ReturnType<typeof identifyHouseholdProduct> & {},
  input: HouseholdProductInput,
  previous?: HouseholdProduct | null,
  now = Date.now(),
): HouseholdProduct {
  return {
    id: identity.id,
    product_key: identity.product_key,
    ingredient_id: identity.ingredient_id,
    name: identity.name,
    category: input.category || previous?.category || classifyShoppingDepartment(identity.name),
    in_pantry: previous?.in_pantry ?? false,
    quantity: previous?.quantity ?? null,
    unit: previous?.unit ?? '',
    threshold_amount: previous?.threshold_amount ?? null,
    threshold_unit: previous?.threshold_unit ?? '',
    shopping_add_count: previous?.shopping_add_count ?? 0,
    pantry_add_count: previous?.pantry_add_count ?? 0,
    last_shopping_added_at: previous?.last_shopping_added_at ?? null,
    last_pantry_added_at: previous?.last_pantry_added_at ?? null,
    created_at: previous?.created_at ?? now,
    updated_at: now,
  };
}

function productIndex(ingredients: Ingredient[]) {
  return buildIngredientNameIndex(ingredients);
}

export async function getHouseholdProducts(): Promise<HouseholdProduct[]> {
  if (isWebMode()) return getWebProducts();
  const rows = await getDatabase().getAllAsync(`SELECT ${PRODUCT_COLUMNS} FROM household_product ORDER BY name COLLATE NOCASE`);
  return rows.map(fromSqlRow);
}

export async function getPantryProducts(): Promise<HouseholdProduct[]> {
  return (await getHouseholdProducts()).filter(product => product.in_pantry && isHouseholdFoodCategory(product.category));
}

/** Clears current pantry stock while keeping product frequency history for future suggestions. */
export async function clearPantryProducts(): Promise<number> {
  const now = Date.now();
  if (isWebMode()) {
    const products = getWebProducts();
    let clearedCount = 0;
    setWebProducts(products.map(product => {
      if (!product.in_pantry) return product;
      clearedCount++;
      return { ...product, in_pantry: false, quantity: 0, unit: '', updated_at: now };
    }));
    if (clearedCount > 0) emitPantryInventoryChanged();
    return clearedCount;
  }

  const result = await runWrite<{ changes?: number }>(() => getDatabase().runAsync(
    "UPDATE household_product SET in_pantry = 0, quantity = 0, unit = '', updated_at = ? WHERE in_pantry = 1",
    [now],
  ));
  const clearedCount = Number(result.changes ?? 0);
  if (clearedCount > 0) emitPantryInventoryChanged();
  return clearedCount;
}

/** Resets the shared shopping and pantry addition history used by the frequent-product suggestions. */
export async function resetHouseholdProductAdditionCounters(): Promise<number> {
  const now = Date.now();
  if (isWebMode()) {
    const products = getWebProducts();
    let resetCount = 0;
    const updated = products.map(product => {
      const hasHistory = product.shopping_add_count !== 0
        || product.pantry_add_count !== 0
        || product.last_shopping_added_at !== null
        || product.last_pantry_added_at !== null;
      if (!hasHistory) return product;
      resetCount++;
      return {
        ...product,
        shopping_add_count: 0,
        pantry_add_count: 0,
        last_shopping_added_at: null,
        last_pantry_added_at: null,
        updated_at: now,
      };
    });
    if (resetCount > 0) {
      setWebProducts(updated);
      emitPantryInventoryChanged();
    }
    return resetCount;
  }

  const result = await runWrite<{ changes?: number }>(() => getDatabase().runAsync(
    `UPDATE household_product
     SET shopping_add_count = 0, pantry_add_count = 0,
         last_shopping_added_at = NULL, last_pantry_added_at = NULL, updated_at = ?
     WHERE shopping_add_count != 0 OR pantry_add_count != 0
        OR last_shopping_added_at IS NOT NULL OR last_pantry_added_at IS NOT NULL`,
    [now],
  ));
  const resetCount = Number(result.changes ?? 0);
  if (resetCount > 0) emitPantryInventoryChanged();
  return resetCount;
}

/** Removes one product from pantry stock but keeps its household purchase history. */
export async function removePantryProduct(id: string): Promise<void> {
  const now = Date.now();
  if (isWebMode()) {
    setWebProducts(getWebProducts().map(product => product.id === id
      ? { ...product, in_pantry: false, quantity: 0, unit: '', updated_at: now }
      : product));
    emitPantryInventoryChanged();
    return;
  }
  await runWrite(() => getDatabase().runAsync(
    "UPDATE household_product SET in_pantry = 0, quantity = 0, unit = '', updated_at = ? WHERE id = ? AND in_pantry = 1",
    [now, id],
  ));
  emitPantryInventoryChanged();
}

/** Removes selected products from pantry stock while retaining their frequency history. */
export async function removePantryProducts(ids: string[]): Promise<number> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return 0;
  const now = Date.now();

  if (isWebMode()) {
    const selected = new Set(uniqueIds);
    const products = getWebProducts();
    let removedCount = 0;
    setWebProducts(products.map(product => {
      if (!product.in_pantry || !selected.has(product.id)) return product;
      removedCount++;
      return { ...product, in_pantry: false, quantity: 0, unit: '', updated_at: now };
    }));
    if (removedCount > 0) emitPantryInventoryChanged();
    return removedCount;
  }

  const removedCount = await runQueuedTransaction(getDatabase(), async () => {
    const db = getDatabase();
    let total = 0;
    for (let offset = 0; offset < uniqueIds.length; offset += 500) {
      const batch = uniqueIds.slice(offset, offset + 500);
      const placeholders = batch.map(() => '?').join(', ');
      const result = await db.runAsync(
        `UPDATE household_product SET in_pantry = 0, quantity = 0, unit = '', updated_at = ?
         WHERE in_pantry = 1 AND id IN (${placeholders})`,
        [now, ...batch],
      );
      total += Number(result.changes ?? 0);
    }
    return total;
  });
  if (removedCount > 0) emitPantryInventoryChanged();
  return removedCount;
}

/** Replaces saved household product state while retaining IDs and frequency counters. */
export async function replaceHouseholdProducts(products: HouseholdProduct[]): Promise<void> {
  const normalized = products.map(product => ({
    ...product,
    ingredient_id: product.ingredient_id ?? null,
    in_pantry: Boolean(product.in_pantry),
    quantity: product.quantity ?? null,
    unit: product.unit ?? '',
    threshold_amount: product.threshold_amount ?? null,
    threshold_unit: product.threshold_unit ?? '',
    shopping_add_count: Math.max(0, Math.trunc(product.shopping_add_count ?? 0)),
    pantry_add_count: Math.max(0, Math.trunc(product.pantry_add_count ?? 0)),
    last_shopping_added_at: product.last_shopping_added_at ?? null,
    last_pantry_added_at: product.last_pantry_added_at ?? null,
    created_at: product.created_at ?? Date.now(),
    updated_at: product.updated_at ?? Date.now(),
  }));
  if (isWebMode()) {
    setWebProducts(normalized);
    emitPantryInventoryChanged();
    return;
  }
  await runQueuedTransaction(getDatabase(), async () => {
    const db = getDatabase();
    await db.runAsync('DELETE FROM household_product');
    for (const product of normalized) await writeProduct(db, product);
  });
  emitPantryInventoryChanged();
}

/** Products repeatedly stocked before, currently absent and not already anywhere on the shopping list. */
export async function getQuickAddProducts(): Promise<HouseholdProductSuggestion[]> {
  const [products, shopping, ingredients] = await Promise.all([
    getHouseholdProducts(),
    isWebMode()
      ? Promise.resolve(getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []))
      : getDatabase().getAllAsync('SELECT id, name, ingredient_text, category, checked FROM shopping_item'),
    listIngredients(),
  ]);
  const index = productIndex(ingredients);
  const ingredientById = new Map(ingredients.map(ingredient => [ingredient.id, ingredient]));
  const shoppingKeys = new Set<string>();
  for (const item of shopping) {
    const identity = identifyHouseholdProduct(item.name || item.ingredient_text, index);
    if (identity) shoppingKeys.add(identity.product_key);
  }

  return products
    .filter(product =>
      !product.in_pantry &&
      isHouseholdFoodCategory(product.category) &&
      (product.shopping_add_count >= 2 || product.pantry_add_count >= 2) &&
      !shoppingKeys.has(product.product_key),
    )
    .sort((a, b) => (b.pantry_add_count + b.shopping_add_count) - (a.pantry_add_count + a.shopping_add_count)
      || (b.last_shopping_added_at ?? 0) - (a.last_shopping_added_at ?? 0))
    .slice(0, 12)
    .map(product => {
      const ingredient = product.ingredient_id ? ingredientById.get(product.ingredient_id) : undefined;
      return {
        ...product,
        purchase_amount: ingredient?.purchase_amount ?? null,
        purchase_unit: ingredient?.purchase_unit ?? '',
      };
    });
}

/** Creates or updates the household product when the user adds stock manually. */
export async function addPantryProduct(input: HouseholdProductInput): Promise<void> {
  const category = input.category || classifyShoppingDepartment(input.name);
  if (!isHouseholdFoodCategory(category)) throw new Error('non_food_product');
  const ingredients = await listIngredients();
  const identity = identifyHouseholdProduct(input.name, productIndex(ingredients));
  if (!identity) throw new Error('invalid_product_name');
  const now = Date.now();

  if (isWebMode()) {
    const products = getWebProducts();
    const previous = products.find(p => p.id === identity.id || p.product_key === identity.product_key) ?? null;
    if (previous?.in_pantry) throw new Error('product_already_in_pantry');
    const product = createProduct(identity, input, previous, now);
    product.in_pantry = true;
    product.quantity = input.quantity ?? null;
    product.unit = product.quantity === null ? '' : (input.unit ?? '');
    product.threshold_amount = input.thresholdAmount ?? previous?.threshold_amount ?? null;
    product.threshold_unit = product.threshold_amount === null ? '' : (input.thresholdUnit ?? previous?.threshold_unit ?? '');
    product.pantry_add_count = (previous?.pantry_add_count ?? 0) + 1;
    product.last_pantry_added_at = now;
    setWebProducts(upsertWebProduct(products, product));
    emitPantryInventoryChanged();
    return;
  }

  await runWrite(async () => {
    const db = getDatabase();
    const previousRow = await db.getFirstAsync(`SELECT ${PRODUCT_COLUMNS} FROM household_product WHERE id = ?`, [identity.id]);
    const previous = previousRow ? fromSqlRow(previousRow) : null;
    if (previous?.in_pantry) throw new Error('product_already_in_pantry');
    const product = createProduct(identity, input, previous, now);
    product.in_pantry = true;
    product.quantity = input.quantity ?? null;
    product.unit = product.quantity === null ? '' : (input.unit ?? '');
    product.threshold_amount = input.thresholdAmount ?? previous?.threshold_amount ?? null;
    product.threshold_unit = product.threshold_amount === null ? '' : (input.thresholdUnit ?? previous?.threshold_unit ?? '');
    product.pantry_add_count = (previous?.pantry_add_count ?? 0) + 1;
    product.last_pantry_added_at = now;
    await writeProduct(db, product);
  });
  emitPantryInventoryChanged();
}

export async function updatePantryQuantity(id: string, quantity: number | null, unit = ''): Promise<void> {
  if (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) throw new Error('invalid_quantity');
  const now = Date.now();
  if (isWebMode()) {
    const products = getWebProducts();
    setWebProducts(products.map(product => product.id !== id ? product : {
      ...product,
      quantity,
      unit: quantity === null ? '' : unit,
      in_pantry: quantity === null || quantity > 0,
      updated_at: now,
    }));
    emitPantryInventoryChanged();
    return;
  }
  await runWrite(() => getDatabase().runAsync(
    `UPDATE household_product SET quantity = ?, unit = ?, in_pantry = ?, updated_at = ? WHERE id = ?`,
    [quantity, quantity === null ? '' : unit, quantity === null || quantity > 0 ? 1 : 0, now, id],
  ));
  emitPantryInventoryChanged();
}

export async function updatePantryThreshold(id: string, amount: number | null, unit = ''): Promise<void> {
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new Error('invalid_threshold');
  const now = Date.now();
  if (isWebMode()) {
    const products = getWebProducts();
    setWebProducts(products.map(product => product.id !== id ? product : {
      ...product,
      threshold_amount: amount,
      threshold_unit: amount === null ? '' : unit,
      updated_at: now,
    }));
    emitPantryInventoryChanged();
    return;
  }
  await runWrite(() => getDatabase().runAsync(
    'UPDATE household_product SET threshold_amount = ?, threshold_unit = ?, updated_at = ? WHERE id = ?',
    [amount, amount === null ? '' : unit, now, id],
  ));
  emitPantryInventoryChanged();
}

export async function markPantryProductFinished(id: string): Promise<void> {
  await updatePantryQuantity(id, 0, '');
}

/** Applies the stock half of a finish-and-rebuy action inside its caller's SQLite transaction. */
export async function markPantryProductFinishedInSql(db: any, id: string): Promise<void> {
  await db.runAsync(
    "UPDATE household_product SET quantity = 0, unit = '', in_pantry = 0, updated_at = ? WHERE id = ?",
    [Date.now(), id],
  );
}

/** Applies the stock half of a finish-and-rebuy action in local web storage. */
export function markPantryProductFinishedOnWeb(id: string): void {
  const now = Date.now();
  setWebProducts(getWebProducts().map(product => product.id !== id ? product : {
    ...product,
    quantity: 0,
    unit: '',
    in_pantry: false,
    updated_at: now,
  }));
}

export async function recordShoppingAdditionsInSql(
  db: any,
  additions: ShoppingAddition[],
  ingredients: Ingredient[],
): Promise<void> {
  const existing: { name: string; ingredient_text?: string; category: string }[] = await db.getAllAsync(
    'SELECT name, ingredient_text, category FROM shopping_item WHERE checked = 0',
  );
  await recordShoppingAdditions(additions, existing, ingredients, async product => {
    const row = await db.getFirstAsync(`SELECT ${PRODUCT_COLUMNS} FROM household_product WHERE id = ?`, [product.id]);
    const previous = row ? fromSqlRow(row) : null;
    const next = createProduct(product, { name: product.name, category: product.category }, previous);
    next.shopping_add_count = (previous?.shopping_add_count ?? 0) + 1;
    next.last_shopping_added_at = Date.now();
    await writeProduct(db, next);
  });
}

export async function recordShoppingAdditionsOnWeb(
  additions: ShoppingAddition[],
  currentShopping: ShoppingItem[],
  ingredients: Ingredient[],
): Promise<void> {
  const products = getWebProducts();
  await recordShoppingAdditions(additions, currentShopping.filter(item => !item.checked), ingredients, async identity => {
    const previous = products.find(product => product.id === identity.id || product.product_key === identity.product_key) ?? null;
    const next = createProduct(identity, { name: identity.name }, previous);
    next.shopping_add_count = (previous?.shopping_add_count ?? 0) + 1;
    next.last_shopping_added_at = Date.now();
    const updated = upsertWebProduct(products, next);
    products.splice(0, products.length, ...updated);
  });
  setWebProducts(products);
}

async function recordShoppingAdditions(
  additions: ShoppingAddition[],
  currentShopping: { name: string; ingredient_text?: string; category: string }[],
  ingredients: Ingredient[],
  increment: (identity: NonNullable<ReturnType<typeof identifyHouseholdProduct>> & { category: string }) => Promise<void>,
): Promise<void> {
  const index = productIndex(ingredients);
  const knownInList = new Set<string>();
  for (const item of currentShopping) {
    const identity = identifyHouseholdProduct(item.name || item.ingredient_text || '', index);
    if (identity) knownInList.add(identity.product_key);
  }
  for (const item of additions) {
    const category = item.category || classifyShoppingDepartment(item.name);
    if (!isHouseholdFoodCategory(category)) continue;
    const identity = identifyHouseholdProduct(item.name, index);
    if (!identity || knownInList.has(identity.product_key)) continue;
    knownInList.add(identity.product_key);
    await increment({ ...identity, category });
  }
}

export async function transferShoppingItemsToPantry(ids: string[]): Promise<TransferShoppingResult> {
  if (ids.length === 0) return { movedCount: 0, skippedCount: 0, movedNames: [] };
  const ingredients = await listIngredients();
  const index = productIndex(ingredients);
  const now = Date.now();
  const moveRows = async (
    rows: ShoppingItem[],
    write: (product: HouseholdProduct) => Promise<void>,
    remove: (id: string) => Promise<void>,
    currentProducts?: HouseholdProduct[],
  ) => {
    const movedNames: string[] = [];
    let skippedCount = 0;
    for (const item of rows) {
      const category = item.category || classifyShoppingDepartment(item.name || item.ingredient_text);
      if (!isHouseholdFoodCategory(category)) {
        skippedCount++;
        continue;
      }
      const identity = identifyHouseholdProduct(item.name || item.ingredient_text, index);
      if (!identity) {
        skippedCount++;
        continue;
      }
      const product = await readProductForTransfer(identity, category, currentProducts);
      if (product.in_pantry) {
        const total = mergeStockQuantity(
          { quantity: product.quantity, unit: product.unit },
          { quantity: item.amount ?? null, unit: item.unit ?? '' },
        );
        product.quantity = total.quantity;
        product.unit = total.unit;
      } else {
        product.quantity = item.amount ?? null;
        product.unit = item.amount == null ? '' : (item.unit ?? '');
      }
      product.in_pantry = true;
      product.pantry_add_count += 1;
      product.last_pantry_added_at = now;
      product.updated_at = now;
      await write(product);
      await remove(item.id);
      movedNames.push(product.name);
    }
    return { movedCount: movedNames.length, skippedCount, movedNames };
  };

  if (isWebMode()) {
    const shopping = getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []);
    const byId = new Set(ids);
    const selected = shopping.filter(item => byId.has(item.id) && item.checked);
    const products = getWebProducts();
    const pendingRemove = new Set<string>();
    const result = await moveRows(selected, async product => {
      const previous = products.find(p => p.id === product.id || p.product_key === product.product_key);
      if (previous) product.shopping_add_count = previous.shopping_add_count;
      const updated = upsertWebProduct(products, product);
      products.splice(0, products.length, ...updated);
    }, async id => { pendingRemove.add(id); }, products);
    setWebProducts(products);
    setWebData(WEB_STORAGE_KEYS.SHOPPING, shopping.filter(item => !pendingRemove.has(item.id)));
    if (result.movedCount > 0) emitPantryInventoryChanged();
    return result;
  }

  const result = await runQueuedTransaction(getDatabase(), async () => {
    const db = getDatabase();
    const rows: ShoppingItem[] = [];
    for (let offset = 0; offset < ids.length; offset += 300) {
      const batch = ids.slice(offset, offset + 300);
      const placeholders = batch.map(() => '?').join(', ');
      const found = await db.getAllAsync(
        `SELECT id, recipe_id, recipe_title, ingredient_text, name, amount, unit, checked, category, created_at
         FROM shopping_item WHERE checked = 1 AND id IN (${placeholders})`,
        batch,
      );
      rows.push(...found.map((row: any) => ({ ...row, checked: !!row.checked })));
    }
    return moveRows(rows, async product => {
      const existing = await db.getFirstAsync(`SELECT ${PRODUCT_COLUMNS} FROM household_product WHERE id = ?`, [product.id]);
      if (existing) product.shopping_add_count = fromSqlRow(existing).shopping_add_count;
      await writeProduct(db, product);
    }, async id => {
      await db.runAsync('DELETE FROM shopping_item WHERE id = ?', [id]);
    });
  });
  if (result.movedCount > 0) emitPantryInventoryChanged();
  return result;

  async function readProductForTransfer(
    identity: NonNullable<ReturnType<typeof identifyHouseholdProduct>>,
    category: string,
    currentProducts?: HouseholdProduct[],
  ): Promise<HouseholdProduct> {
    let previous: HouseholdProduct | null = null;
    if (isWebMode()) {
      previous = (currentProducts ?? getWebProducts()).find(product => product.id === identity.id || product.product_key === identity.product_key) ?? null;
    } else {
      const row = await getDatabase().getFirstAsync(`SELECT ${PRODUCT_COLUMNS} FROM household_product WHERE id = ?`, [identity.id]);
      previous = row ? fromSqlRow(row) : null;
    }
    const next = createProduct(identity, { name: identity.name, category }, previous, now);
    next.shopping_add_count = previous?.shopping_add_count ?? 0;
    next.pantry_add_count = previous?.pantry_add_count ?? 0;
    return next;
  }
}
