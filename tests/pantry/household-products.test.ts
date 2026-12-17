import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { Ingredient } from '../../src/types/catalog';
import { memoryFallback, WEB_STORAGE_KEYS, getWebData, setWebData } from '../../src/db/webStorage';
import {
  getHouseholdProducts,
  getPantryProducts,
  getQuickAddProducts,
  addPantryProduct,
  clearPantryProducts,
  removePantryProduct,
  updatePantryThreshold,
  recordShoppingAdditionsInSql,
  recordShoppingAdditionsOnWeb,
  transferShoppingItemsToPantry,
} from '../../src/db/householdProductsDb';
import { addShoppingItemsStrictAndFinishPantryProduct } from '../../src/db/shoppingDb';
import { onPantryInventoryChanged } from '../../src/services/syncEvents.ts';
import { buildIngredientNameIndex, identifyHouseholdProduct } from '../../src/services/householdProductLogic';
import type { ShoppingItem } from '../../src/types/recipe';

describe('prodotti di famiglia in modalità web locale', () => {
  beforeEach(() => {
    memoryFallback.clear();
    (globalThis as any).__stubs = { isWebMode: () => true, listIngredients: async () => [] };
  });

  it('conta nuovi episodi di spesa senza doppi conteggi e trasferisce gli acquisti alla dispensa', async () => {
    await recordShoppingAdditionsOnWeb(
      [{ name: 'Pasta' }, { name: 'pasta' }],
      [],
      [],
    );
    assert.equal((await getHouseholdProducts())[0].shopping_add_count, 1);

    await recordShoppingAdditionsOnWeb(
      [{ name: 'Pasta' }],
      [{ name: 'pasta', ingredient_text: '500 g pasta', category: 'CAT_SHOPPING_VARIE' }],
      [],
    );
    assert.equal((await getHouseholdProducts())[0].shopping_add_count, 1);

    await recordShoppingAdditionsOnWeb([{ name: 'Pasta' }], [], []);
    const suggestions = await getQuickAddProducts();
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].name, 'Pasta');

    const checkedItem: ShoppingItem = {
      id: 'shop-pasta', recipe_id: null, recipe_title: null, ingredient_text: '500 g Pasta', name: 'Pasta',
      amount: 500, unit: 'g', checked: true, category: 'CAT_SHOPPING_VARIE', created_at: 10,
    };
    const checkedDuplicate: ShoppingItem = { ...checkedItem, id: 'shop-pasta-duplicate', amount: 250, created_at: 11 };
    setWebData(WEB_STORAGE_KEYS.SHOPPING, [checkedItem, checkedDuplicate]);
    assert.equal((await getQuickAddProducts()).length, 0, 'una voce spuntata è ancora presente nella lista e non va suggerita di nuovo');
    const result = await transferShoppingItemsToPantry([checkedItem.id, checkedDuplicate.id]);

    assert.deepEqual(result, { movedCount: 2, skippedCount: 0, movedNames: ['Pasta', 'Pasta'] });
    assert.equal(getWebData<ShoppingItem[]>(WEB_STORAGE_KEYS.SHOPPING, []).length, 0);
    const pantry = await getPantryProducts();
    assert.equal(pantry.length, 1);
    assert.equal(pantry[0].quantity, 750);
    assert.equal(pantry[0].unit, 'g');
    assert.equal(pantry[0].shopping_add_count, 2);
    assert.equal(pantry[0].pantry_add_count, 2);
    assert.equal((await getQuickAddProducts()).length, 0);

    assert.equal(await clearPantryProducts(), 1);
    const householdProduct = (await getHouseholdProducts())[0];
    assert.equal(householdProduct.in_pantry, false);
    assert.equal(householdProduct.quantity, 0);
    assert.equal(householdProduct.shopping_add_count, 2);
    assert.equal(householdProduct.pantry_add_count, 2);
    assert.equal((await getQuickAddProducts())[0].name, 'Pasta');
  });

  it('non salva prodotti non alimentari nella dispensa', async () => {
    await assert.rejects(
      addPantryProduct({ name: 'Detersivo', category: 'CAT_SHOPPING_CASA_PULIZIA' }),
      /non_food_product/,
    );
    assert.equal((await getPantryProducts()).length, 0);
  });

  it('rimuove una singola scorta preservando lo storico del prodotto', async () => {
    await addPantryProduct({ name: 'Riso', quantity: 2, unit: 'kg' });
    const product = (await getPantryProducts())[0];

    await removePantryProduct(product.id);

    assert.equal((await getPantryProducts()).length, 0);
    const retained = (await getHouseholdProducts())[0];
    assert.equal(retained.in_pantry, false);
    assert.equal(retained.quantity, 0);
    assert.equal(retained.pantry_add_count, 1);
  });

  it('notifica le viste montate quando cambia la soglia di riacquisto', async () => {
    await addPantryProduct({ name: 'Riso', quantity: 2, unit: 'kg' });
    const product = (await getPantryProducts())[0];
    let refreshEvents = 0;
    const unsubscribe = onPantryInventoryChanged(() => { refreshEvents += 1; });

    await updatePantryThreshold(product.id, 1, 'kg');
    unsubscribe();

    assert.equal(refreshEvents, 1);
    assert.equal((await getHouseholdProducts())[0].threshold_amount, 1);
  });

  it('trasferisce le voci spuntate su SQLite e lascia la spesa non alimentare invariata', async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(`
      CREATE TABLE shopping_item (
        id TEXT PRIMARY KEY, recipe_id TEXT, recipe_title TEXT, ingredient_text TEXT NOT NULL, name TEXT NOT NULL,
        amount REAL, unit TEXT, checked INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE household_product (
        id TEXT PRIMARY KEY, product_key TEXT NOT NULL UNIQUE, ingredient_id TEXT, name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'CAT_SHOPPING_VARIE', in_pantry INTEGER NOT NULL DEFAULT 0,
        quantity REAL, unit TEXT NOT NULL DEFAULT '', threshold_amount REAL, threshold_unit TEXT NOT NULL DEFAULT '',
        shopping_add_count INTEGER NOT NULL DEFAULT 0, pantry_add_count INTEGER NOT NULL DEFAULT 0,
        last_shopping_added_at INTEGER, last_pantry_added_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0
      );
    `);
    const db: any = {
      execAsync: async (sql: string) => raw.exec(sql),
      runAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).run(...params),
      getFirstAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).get(...params),
      getAllAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).all(...params),
    };
    const egg: Ingredient = {
      id: 'egg', aliases: ['uova'], name: 'Uovo', type: 'uova', tags: [], edible_alone: true,
      default_amount: 50, default_unit: 'g', purchase_amount: 6, purchase_unit: 'pezzo',
      density_g_per_ml: null, nutrients: {}, created_at: 1, updated_at: 1,
    };
    (globalThis as any).__stubs = {
      isWebMode: () => false,
      getDatabase: () => db,
      runWrite: async (fn: () => Promise<unknown>) => fn(),
      listIngredients: async () => [egg],
      runQueuedTransaction: async (_database: any, fn: () => Promise<unknown>) => {
        await db.execAsync('BEGIN');
        try {
          const result = await fn();
          await db.execAsync('COMMIT');
          return result;
        } catch (error) {
          await db.execAsync('ROLLBACK');
          throw error;
        }
      },
    };

    await recordShoppingAdditionsInSql(db, [{ name: 'uova', category: 'CAT_SHOPPING_VARIE' }], [egg]);
    await db.runAsync(
      `INSERT INTO shopping_item (id, ingredient_text, name, amount, unit, checked, category, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['shop-eggs', '1 pezzo Uova', 'uova', 1, 'pezzo', 1, 'CAT_SHOPPING_VARIE', 2],
    );
    await db.runAsync(
      `INSERT INTO shopping_item (id, ingredient_text, name, checked, category, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ['shop-soap', 'Detersivo', 'Detersivo', 1, 'CAT_SHOPPING_CASA_PULIZIA', 3],
    );

    const result = await transferShoppingItemsToPantry(['shop-eggs', 'shop-soap']);
    assert.deepEqual(result, { movedCount: 1, skippedCount: 1, movedNames: ['Uovo'] });
    const eggRow = raw.prepare('SELECT * FROM household_product WHERE ingredient_id = ?').get('egg');
    assert.equal(eggRow.quantity, 1);
    assert.equal(eggRow.in_pantry, 1);
    assert.equal(eggRow.shopping_add_count, 1);
    assert.equal(eggRow.pantry_add_count, 1);
    assert.equal(raw.prepare('SELECT id FROM shopping_item WHERE id = ?').get('shop-eggs'), undefined);
    assert.ok(raw.prepare('SELECT id FROM shopping_item WHERE id = ?').get('shop-soap'));

    assert.equal(await clearPantryProducts(), 1);
    const clearedEgg = raw.prepare('SELECT * FROM household_product WHERE ingredient_id = ?').get('egg');
    assert.equal(clearedEgg.in_pantry, 0);
    assert.equal(clearedEgg.quantity, 0);
    assert.equal(clearedEgg.shopping_add_count, 1);
    assert.equal(clearedEgg.pantry_add_count, 1);
    raw.close();
  });

  it('aggiunge alla spesa e azzera la scorta in un’unica transazione SQLite', async () => {
    const makeDb = (failOnFinish: boolean) => {
      const raw = new DatabaseSync(':memory:');
      raw.exec(`
        CREATE TABLE shopping_item (
          id TEXT PRIMARY KEY, recipe_id TEXT, recipe_title TEXT, ingredient_text TEXT NOT NULL, name TEXT NOT NULL,
          amount REAL, unit TEXT, checked INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL, created_at INTEGER NOT NULL
        );
        CREATE TABLE household_product (
          id TEXT PRIMARY KEY, product_key TEXT NOT NULL UNIQUE, ingredient_id TEXT, name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'CAT_SHOPPING_VARIE', in_pantry INTEGER NOT NULL DEFAULT 0,
          quantity REAL, unit TEXT NOT NULL DEFAULT '', threshold_amount REAL, threshold_unit TEXT NOT NULL DEFAULT '',
          shopping_add_count INTEGER NOT NULL DEFAULT 0, pantry_add_count INTEGER NOT NULL DEFAULT 0,
          last_shopping_added_at INTEGER, last_pantry_added_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0
        );
      `);
      const pasta = {
        id: 'pasta', name: 'Pasta', aliases: [], type: 'cereali', tags: [], edible_alone: true,
        default_amount: null, default_unit: '', purchase_amount: null, purchase_unit: '',
        density_g_per_ml: null, unit_weight_g: 100, nutrients: {}, created_at: 1, updated_at: 1,
      } as Ingredient;
      const identity = identifyHouseholdProduct('Pasta', buildIngredientNameIndex([pasta]))!;
      raw.prepare(`INSERT INTO household_product
        (id, product_key, name, category, in_pantry, quantity, unit, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, 500, 'g', 1, 1)`)
        .run(identity.id, identity.product_key, identity.name, 'CAT_SHOPPING_VARIE');
      if (failOnFinish) {
        raw.exec(`CREATE TRIGGER fail_finish BEFORE UPDATE OF quantity ON household_product
          WHEN NEW.quantity = 0 BEGIN SELECT RAISE(ABORT, 'finish failed'); END`);
      }
      const db: any = {
        withTransactionAsync: async (fn: () => Promise<void>) => {
          raw.exec('BEGIN');
          try {
            await fn();
            raw.exec('COMMIT');
          } catch (error) {
            raw.exec('ROLLBACK');
            throw error;
          }
        },
        runAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).run(...params),
        getFirstAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).get(...params),
        getAllAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).all(...params),
      };
      (globalThis as any).__stubs = {
        isWebMode: () => false,
        getDatabase: () => db,
        listIngredients: async () => [pasta],
        runQueuedTransaction: async (_database: any, fn: () => Promise<unknown>) => db.withTransactionAsync(fn),
      };
      return { raw, identity };
    };

    const success = makeDb(false);
    await addShoppingItemsStrictAndFinishPantryProduct([{
      ingredientText: 'Pasta', name: 'Pasta', amount: null, unit: '', category: 'CAT_SHOPPING_VARIE',
    }], success.identity.id);
    const finished = success.raw.prepare('SELECT * FROM household_product WHERE id = ?').get(success.identity.id);
    assert.equal(finished.in_pantry, 0);
    assert.equal(finished.quantity, 0);
    assert.equal(finished.shopping_add_count, 1);
    assert.equal(success.raw.prepare('SELECT COUNT(*) AS count FROM shopping_item').get().count, 1);
    success.raw.close();

    const rollback = makeDb(true);
    await assert.rejects(addShoppingItemsStrictAndFinishPantryProduct([{
      ingredientText: 'Pasta', name: 'Pasta', amount: null, unit: '', category: 'CAT_SHOPPING_VARIE',
    }], rollback.identity.id), /finish failed/);
    const unchanged = rollback.raw.prepare('SELECT * FROM household_product WHERE id = ?').get(rollback.identity.id);
    assert.equal(unchanged.in_pantry, 1);
    assert.equal(unchanged.quantity, 500);
    assert.equal(unchanged.shopping_add_count, 0);
    assert.equal(rollback.raw.prepare('SELECT COUNT(*) AS count FROM shopping_item').get().count, 0);
    rollback.raw.close();
  });
});
