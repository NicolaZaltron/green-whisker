import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_BACKUP_MODULES,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  detectBackupModules,
  filterBackupData,
  parseImportFileText,
  type BackupData,
} from '../../src/utils/backupFormat.ts';
import { CATALOG_NOT_LIST_ERROR, parseCatalogText } from '../../src/services/catalogFormat.ts';
import {
  INGREDIENTS_FORMAT,
  OUT_OF_HOME_FORMAT,
  READY_MEALS_FORMAT,
  makeEnvelope,
  parseEnvelope,
} from '../../src/utils/transferFormat.ts';

const sampleRecipe = {
  id: 'pasta-al-pomodoro',
  title: 'Pasta al pomodoro',
  category: 'primi',
  ingredients: ['200 g pasta', '150 g passata di pomodoro'],
  instructions: ['Cuoci la pasta', 'Condisci'],
  tags: ['veloce'],
  times: { prep_min: 5, cook_min: 10 },
  servings: 2,
};

function makeFullBackup(): BackupData {
  return {
    recipes: [sampleRecipe as any],
    ingredients: [{ id: 'ing_1', name: 'Pasta' } as any],
    readyMeals: [{ id: 'rm_1', name: 'Insalata pronta' } as any],
    outOfHome: ['Pizzeria'],
    nonFoodProducts: [{ id: 'nf_1', name: 'Sapone' } as any],
    favorites: ['pasta-al-pomodoro'],
    recipeNotes: { 'pasta-al-pomodoro': 'Ottima' },
    shoppingItems: [{ id: 'sh_1', name: 'Pasta', amount: 200, unit: 'g', checked: false, category: 'dispensa', ingredient_text: '200 g pasta', created_at: 1 } as any],
    householdProducts: [{
      id: 'hp-ingredient%3Aing_1', product_key: 'ingredient:ing_1', ingredient_id: 'ing_1', name: 'Pasta',
      category: 'CAT_SHOPPING_PASTA', in_pantry: true, quantity: 1, unit: 'kg', threshold_amount: 500,
      threshold_unit: 'g', shopping_add_count: 4, pantry_add_count: 2, last_shopping_added_at: 4,
      last_pantry_added_at: 5, created_at: 1, updated_at: 5,
    } as any],
    plannerEntries: [],
    kv: { reminders_list_v1: '[]' },
    settings: {
      themeMode: 'dark',
      language: 'it',
      keepScreenAwakeInRecipe: true,
      dismissedNotices: ['smart-pantry-info'],
      plannerLowStockWarnings: false,
      showShoppingDepartmentFilter: false,
      showFrequentProducts: false,
      pantryStapleIngredientIds: ['garlic'],
      aiSettings: { provider: 'openai', providers: { openai: { apiKey: 'secret-key' } } },
      supabaseConfig: { url: 'https://example.supabase.co', key: 'anon-key' },
    },
    accountSync: {
      syncEnabled: true,
      sessionStorage: { 'sb-example-auth-token': '{"access_token":"tok"}' },
    },
  };
}

test('detectBackupModules e filterBackupData omettono chiavi IA e account quando non selezionati', () => {
  const full = makeFullBackup();
  assert.deepEqual(detectBackupModules(full), [...ALL_BACKUP_MODULES]);

  const filtered = filterBackupData(full, ['recipes', 'products', 'favorites', 'shoppingList']);
  assert.deepEqual(detectBackupModules(filtered), ['recipes', 'products', 'favorites', 'shoppingList']);
  assert.equal(filtered.recipes?.length, 1);
  assert.equal(filtered.ingredients?.length, 1);
  assert.equal(filtered.favorites?.length, 1);
  assert.equal(filtered.shoppingItems?.length, 1);
  assert.equal(filtered.householdProducts, undefined);
  assert.equal(filtered.settings, undefined);
  assert.equal(filtered.accountSync, undefined);
  assert.equal(filtered.plannerEntries, undefined);
});

test('le preferenze UI recenti sono conservate solo nel modulo impostazioni', () => {
  const full = makeFullBackup();
  const settingsOnly = filterBackupData(full, ['settings']);
  assert.deepEqual(settingsOnly.settings, {
    themeMode: 'dark',
    language: 'it',
    keepScreenAwakeInRecipe: true,
    dismissedNotices: ['smart-pantry-info'],
    plannerLowStockWarnings: false,
    showShoppingDepartmentFilter: false,
    showFrequentProducts: false,
    pantryStapleIngredientIds: ['garlic'],
  });
  assert.deepEqual(detectBackupModules(settingsOnly), ['settings']);

  const dataOnly = filterBackupData(full, ['recipes']);
  assert.equal(dataOnly.settings, undefined);
});

test('parseImportFileText riconosce backup completo, backup modulare e tutti i JSON dedicati', () => {
  const fullJson = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    data: makeFullBackup(),
  });
  const parsedFull = parseImportFileText(fullJson);
  assert.equal(parsedFull.kind, 'backup');
  assert.equal(parsedFull.availableModules.length, ALL_BACKUP_MODULES.length);

  // A complete version 1 backup from before pantry support is still classified as full.
  const legacyFull = makeFullBackup();
  delete legacyFull.householdProducts;
  delete legacyFull.settings?.supabaseConfig;
  assert.equal(parseImportFileText(JSON.stringify({
    format: BACKUP_FORMAT, version: BACKUP_VERSION, data: legacyFull,
  })).kind, 'backup');

  const pantryOnly = filterBackupData(makeFullBackup(), ['pantry']);
  assert.equal(pantryOnly.householdProducts?.length, 1);
  assert.deepEqual(detectBackupModules(pantryOnly), ['pantry']);

  const modularData = filterBackupData(makeFullBackup(), ['recipes', 'shoppingList']);
  const modularJson = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    modular: true,
    modules: ['recipes', 'shoppingList'],
    data: modularData,
  });
  const parsedModular = parseImportFileText(modularJson);
  assert.equal(parsedModular.kind, 'modularBackup');
  assert.deepEqual(parsedModular.availableModules, ['recipes', 'shoppingList']);

  const recipesParsed = parseImportFileText(JSON.stringify([sampleRecipe]));
  assert.equal(recipesParsed.kind, 'recipes');
  assert.deepEqual(recipesParsed.availableModules, ['recipes']);
  assert.equal(recipesParsed.data.recipes?.length, 1);

  const ingParsed = parseImportFileText(JSON.stringify(makeEnvelope(INGREDIENTS_FORMAT, [{ id: 'ing_1', name: 'Pasta' }])));
  assert.equal(ingParsed.kind, 'ingredients');
  assert.deepEqual(ingParsed.availableModules, ['products']);
  assert.equal(ingParsed.data.ingredients?.length, 1);

  const rmParsed = parseImportFileText(JSON.stringify(makeEnvelope(READY_MEALS_FORMAT, [{ id: 'rm_1', name: 'Insalata' }])));
  assert.equal(rmParsed.kind, 'readyMeals');
  assert.deepEqual(rmParsed.availableModules, ['products']);
  assert.equal(rmParsed.data.readyMeals?.length, 1);

  const oohParsed = parseImportFileText(JSON.stringify(makeEnvelope(OUT_OF_HOME_FORMAT, ['Bar', 'Bar', 'Pizzeria'])));
  assert.equal(oohParsed.kind, 'outOfHome');
  assert.deepEqual(oohParsed.availableModules, ['products']);
  assert.deepEqual(oohParsed.data.outOfHome, ['Bar', 'Pizzeria']);

  const dbParsed = parseImportFileText(JSON.stringify({ url: 'https://db.supabase.co', key: 'public-anon' }));
  assert.equal(dbParsed.kind, 'dbConnection');
  assert.deepEqual(dbParsed.availableModules, ['dbConnection']);
  assert.deepEqual(dbParsed.data.settings?.supabaseConfig, { url: 'https://db.supabase.co', key: 'public-anon' });
});

test('parseImportFileText rifiuta JSON invalidi o formati sconosciuti', () => {
  assert.throws(() => parseImportFileText('{bad json'), /transfer_invalid_json/);
  assert.throws(() => parseImportFileText(JSON.stringify({ hello: 'world' })), /transfer_invalid_format/);
  assert.throws(
    () => parseImportFileText(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data: {} })),
    /transfer_invalid_format/,
  );
});

test('le sezioni dedicate accettano backup modulari che contengono i propri dati e rifiutano quelli privi della sezione', () => {
  const withRecipesAndProducts = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    modular: true,
    data: filterBackupData(makeFullBackup(), ['recipes', 'products']),
  });

  const catalog = parseCatalogText(withRecipesAndProducts);
  assert.equal(catalog.recipes.length, 1);
  assert.equal(catalog.recipes[0].id, 'pasta-al-pomodoro');

  const ingredients = parseEnvelope(withRecipesAndProducts, INGREDIENTS_FORMAT);
  assert.equal(ingredients.length, 1);

  const readyMeals = parseEnvelope(withRecipesAndProducts, READY_MEALS_FORMAT);
  assert.equal(readyMeals.length, 1);

  const outOfHome = parseEnvelope(withRecipesAndProducts, OUT_OF_HOME_FORMAT);
  assert.deepEqual(outOfHome, ['Pizzeria']);

  const onlyShopping = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    modular: true,
    data: filterBackupData(makeFullBackup(), ['shoppingList']),
  });
  assert.throws(() => parseCatalogText(onlyShopping), new RegExp(CATALOG_NOT_LIST_ERROR));
  assert.throws(() => parseEnvelope(onlyShopping, INGREDIENTS_FORMAT), /transfer_invalid_format/);
});
