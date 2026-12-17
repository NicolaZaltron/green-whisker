// Backup and restore (full or modular) of user data and settings: recipes, products,
// favorites & notes, shopping list, planner, app settings, AI keys, DB connection, and account/sync.
import {
  getAllRecipeNotes,
  getCatalogRecipes,
  getDatabase,
  getFavoriteIds,
  getFullCatalogRecipes,
  getMealPlans,
  getShoppingItems,
  getHouseholdProducts,
  replaceHouseholdProducts,
  isWebMode,
} from '../db/database';
import {
  readAllKv,
  replaceAllKv,
  replaceFavorites,
  replacePlannerEntries,
  replaceRecipeNotes,
  replaceShoppingItems,
} from '../db/backupDb';
import { listIngredients, saveIngredient } from '../db/ingredientsDb';
import type { SaveIngredientInput } from '../db/ingredientsDb';
import { getAllNonFoodProducts, upsertNonFoodProducts } from '../db/nonFoodDb';
import { listReadyMeals, upsertReadyMeals } from '../db/readyMealsDb';
import type { SeedReadyMealInput } from '../db/readyMealsDb';
import { enableSync, isSyncEnabled } from '../db/syncSchema';
import { pinnedFromBackupSettings } from '../utils/pinnedFilters';
import { normalizeVisibleTabs } from '../utils/visibleTabs';
import {
  ALL_BACKUP_MODULES,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  detectBackupModules,
  filterBackupData,
  parseImportFileText,
  type AccountSyncBackup,
  type BackupData,
  type BackupModule,
  type BackupSettings,
  type ParsedImportFile,
} from '../utils/backupFormat';
import type { ImportChoice } from '../utils/importResolution';
import { pickJsonText, readJsonTextFromUri, shareJsonFile } from './jsonFiles';
import { rescheduleAllReminders } from './notificationsService';
import { addOutOfHomeLabels, listOutOfHomeOptions } from './outOfHomeService';
import { getPlannerPreferences, savePlannerPreferences } from './plannerService';
import {
  loadDismissedNotices,
  loadKeepScreenAwakeInRecipe,
  loadPantryStapleIngredientIds,
  loadPlannerLowStockWarnings,
  loadLanguage,
  loadPinAllOption,
  loadPinnedFilters,
  loadRecipeCardSize,
  loadShowFrequentProducts,
  loadShowShoppingDepartmentFilter,
  loadSegmentedBackground,
  loadThemeMode,
  loadVisibleTabs,
  saveDismissedNotices,
  saveKeepScreenAwakeInRecipe,
  savePantryStapleIngredientIds,
  savePlannerLowStockWarnings,
  saveLanguage,
  savePinAllOption,
  savePinnedFilters,
  saveRecipeCardSize,
  saveShowFrequentProducts,
  saveShowShoppingDepartmentFilter,
  saveSegmentedBackground,
  saveThemeMode,
  saveVisibleTabs,
} from './preferencesService';
import { applyCatalogImport, findUnresolvedImportIngredients } from './recipeBookService';
import { refreshCatalog } from './recipeCatalog';
import { loadAISettings, saveAISettings } from './settingsService';
import { getSupabaseConfig, loadSupabaseConfig, saveSupabaseConfig } from './supabaseClient';
import { getSyncState, invalidateSyncStateCache } from './syncAccount';

export {
  ALL_BACKUP_MODULES,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  DEFAULT_MODULAR_EXPORT_MODULES,
  detectBackupModules,
  filterBackupData,
  parseImportFileText,
  type AccountSyncBackup,
  type BackupData,
  type BackupModule,
  type BackupSettings,
  type ImportFileKind,
  type ParsedImportFile,
} from '../utils/backupFormat';

export interface RestoreSummary {
  recipes: number;
  ingredients: number;
  invalidIngredients: number;
  readyMeals: number;
  outOfHome: number;
  nonFoodProducts: number;
  shoppingItems: number;
  pantryProducts: number;
  favorites: number;
  recipeNotes: number;
  plannerEntries: number;
  droppedPlannerEntries: number;
  restoredModules: BackupModule[];
}

export interface RestoreProgress {
  modules: BackupModule[];
  completedModules: BackupModule[];
  currentModule: BackupModule | null;
  recipeProgress?: { phase: 'checking' | 'writing'; done: number; total: number };
}

function readAuthSessionStorage(): Record<string, string> {
  const storage = (globalThis as { localStorage?: Storage }).localStorage;
  if (!storage || typeof storage.length !== 'number') return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    if (key.startsWith('sb-') && key.includes('auth-token')) {
      const value = storage.getItem(key);
      if (typeof value === 'string') out[key] = value;
    }
  }
  return out;
}

function writeAuthSessionStorage(entries: Record<string, string>): void {
  const storage = (globalThis as { localStorage?: Storage }).localStorage;
  if (!storage || typeof storage.setItem !== 'function') return;
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value === 'string') {
      storage.setItem(key, value);
    }
  }
}

async function collectAccountSync(): Promise<AccountSyncBackup> {
  const syncEnabled = isWebMode() ? false : await isSyncEnabled(getDatabase()).catch(() => false);
  const sessionStorage = readAuthSessionStorage();
  let email: string | null = null;
  let householdName: string | null = null;
  try {
    const state = await getSyncState();
    email = state.email;
    householdName = state.householdName;
  } catch {
    // Offline or unconfigured: keep session storage & local sync flag
  }
  return { syncEnabled, sessionStorage, email, householdName };
}

export async function collectBackup(modules: readonly BackupModule[] = ALL_BACKUP_MODULES): Promise<BackupData> {
  const selected = new Set<BackupModule>(modules);
  const data: BackupData = {};
  const tasks: Promise<void>[] = [];

  if (selected.has('recipes')) {
    tasks.push(getFullCatalogRecipes().then(r => { data.recipes = r; }));
  }
  if (selected.has('products')) {
    tasks.push(
      Promise.all([listIngredients(), listReadyMeals(), listOutOfHomeOptions(), getAllNonFoodProducts()]).then(
        ([ingredients, readyMeals, outOfHome, nonFoodProducts]) => {
          data.ingredients = ingredients;
          data.readyMeals = readyMeals;
          data.outOfHome = [...outOfHome];
          data.nonFoodProducts = nonFoodProducts;
        },
      ),
    );
  }
  if (selected.has('favorites')) {
    tasks.push(
      Promise.all([getFavoriteIds(), getAllRecipeNotes()]).then(([favorites, recipeNotes]) => {
        data.favorites = favorites;
        data.recipeNotes = recipeNotes;
      }),
    );
  }
  if (selected.has('shoppingList')) {
    tasks.push(getShoppingItems().then(items => { data.shoppingItems = items; }));
  }
  if (selected.has('pantry')) {
    tasks.push(getHouseholdProducts().then(products => { data.householdProducts = products; }));
  }
  if (selected.has('planner')) {
    tasks.push(getMealPlans().then(entries => { data.plannerEntries = entries; }));
  }

  const settings: BackupSettings = {};
  let hasSettings = false;

  if (selected.has('settings')) {
    hasSettings = true;
    tasks.push(readAllKv().then(kv => { data.kv = kv; }));
    tasks.push(
      Promise.all([
        loadThemeMode(),
        loadLanguage(),
        getPlannerPreferences(),
        loadPinnedFilters(),
        loadPinAllOption(),
        loadVisibleTabs(),
        loadSegmentedBackground(),
        loadRecipeCardSize(),
        loadKeepScreenAwakeInRecipe(),
        loadDismissedNotices(),
        loadPlannerLowStockWarnings(),
        loadShowShoppingDepartmentFilter(),
        loadShowFrequentProducts(),
        loadPantryStapleIngredientIds(),
      ]).then(([themeMode, language, plannerPreferences, pinnedFilters, pinAllOption, visibleTabs, segmentedBackground, recipeCardSize, keepScreenAwakeInRecipe, dismissedNotices, plannerLowStockWarnings, showShoppingDepartmentFilter, showFrequentProducts, pantryStapleIngredientIds]) => {
        settings.themeMode = themeMode;
        settings.language = language;
        settings.plannerPreferences = plannerPreferences;
        settings.pinnedFilters = pinnedFilters;
        settings.pinAllOption = pinAllOption;
        settings.visibleTabs = visibleTabs;
        settings.segmentedBackground = segmentedBackground;
        settings.recipeCardSize = recipeCardSize;
        settings.keepScreenAwakeInRecipe = keepScreenAwakeInRecipe;
        settings.dismissedNotices = dismissedNotices;
        settings.plannerLowStockWarnings = plannerLowStockWarnings;
        settings.showShoppingDepartmentFilter = showShoppingDepartmentFilter;
        settings.showFrequentProducts = showFrequentProducts;
        settings.pantryStapleIngredientIds = pantryStapleIngredientIds;
      }),
    );
  }
  if (selected.has('aiSettings')) {
    hasSettings = true;
    tasks.push(loadAISettings().then(ai => { settings.aiSettings = ai; }));
  }
  if (selected.has('dbConnection')) {
    hasSettings = true;
    tasks.push(
      loadSupabaseConfig().then(() => {
        settings.supabaseConfig = getSupabaseConfig();
      }),
    );
  }
  if (selected.has('accountSync')) {
    tasks.push(collectAccountSync().then(acc => { data.accountSync = acc; }));
  }

  await Promise.all(tasks);
  if (hasSettings) data.settings = settings;
  return data;
}

/**
 * Writes a full or modular backup to a JSON file and opens the share sheet / download.
 * Returns the number of recipes included (or 0 if recipes were not exported).
 */
export async function exportBackupFile(modules?: readonly BackupModule[]): Promise<number> {
  const chosen = modules && modules.length > 0 ? [...modules] : [...ALL_BACKUP_MODULES];
  const isModular = chosen.length < ALL_BACKUP_MODULES.length;
  const data = await collectBackup(chosen);
  const payload = isModular
    ? { format: BACKUP_FORMAT, version: BACKUP_VERSION, modular: true, modules: chosen, createdAt: new Date().toISOString(), data }
    : { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(), data };
  const datePart = new Date().toISOString().slice(0, 10);
  const fileName = isModular ? `backup-modulare-${datePart}.json` : `backup-${datePart}.json`;
  await shareJsonFile(JSON.stringify(payload), fileName);
  return data.recipes?.length ?? 0;
}

/** Reads any supported JSON backup or modular export file. Returns null if the user cancels. */
export async function pickImportFile(): Promise<ParsedImportFile | null> {
  const text = await pickJsonText();
  if (text === null) return null;
  return parseImportFileText(text);
}

/** Reads and parses a supported JSON file directly from a content:// or file:// URI. */
export async function importFileFromUri(uri: string): Promise<ParsedImportFile> {
  const text = await readJsonTextFromUri(uri);
  return parseImportFileText(text);
}

/** Reads a backup file. Returns null if the user cancels; throws if the file is not a backup of this version. */
export async function pickBackup(): Promise<BackupData | null> {
  const text = await pickJsonText();
  if (text === null) return null;
  const parsed = parseImportFileText(text);
  if (parsed.kind !== 'backup' && parsed.kind !== 'modularBackup') {
    throw new Error('transfer_invalid_format');
  }
  return parsed.data;
}

/**
 * Restores a full or modular backup. Only modules/fields present in `rawData` (and allowed by `modules`
 * when specified) are restored; omitted modules are left untouched.
 */
export async function restoreBackup(
  rawData: BackupData,
  modules?: readonly BackupModule[],
  ingredientChoices?: ReadonlyMap<string, ImportChoice>,
  recipeMode: 'overwrite' | 'keep' = 'overwrite',
  onProgress?: (progress: RestoreProgress) => void,
): Promise<RestoreSummary> {
  const data = modules ? filterBackupData(rawData, modules) : rawData;
  const restoredModules = detectBackupModules(data);
  const progressOrder: BackupModule[] = [
    'products', 'pantry', 'recipes', 'planner', 'shoppingList', 'favorites',
    'settings', 'aiSettings', 'dbConnection', 'accountSync',
  ].filter(module => restoredModules.includes(module as BackupModule)) as BackupModule[];
  const completedModules: BackupModule[] = [];
  const reportProgress = (currentModule: BackupModule | null, recipeProgress?: RestoreProgress['recipeProgress']) => {
    onProgress?.({
      modules: progressOrder,
      completedModules: [...completedModules],
      currentModule,
      ...(recipeProgress ? { recipeProgress } : {}),
    });
  };
  const completeModule = (module: BackupModule) => {
    completedModules.push(module);
    reportProgress(null);
  };

  // 1. Products first: recipes and planned entries may refer to them
  let ingredientsOk = 0;
  let invalidIngredients = 0;
  if (restoredModules.includes('products')) reportProgress('products');
  if (Array.isArray(data.ingredients)) {
    for (const item of data.ingredients) {
      try {
        await saveIngredient(item as SaveIngredientInput);
        ingredientsOk++;
      } catch {
        invalidIngredients++;
      }
    }
  }

  let readyMealsCount = 0;
  if (Array.isArray(data.readyMeals)) {
    await upsertReadyMeals(data.readyMeals as SeedReadyMealInput[]);
    readyMealsCount = data.readyMeals.length;
  }

  let outOfHomeCount = 0;
  if (Array.isArray(data.outOfHome)) {
    outOfHomeCount = await addOutOfHomeLabels(data.outOfHome);
  }

  let nonFoodCount = 0;
  if (Array.isArray(data.nonFoodProducts)) {
    nonFoodCount = await upsertNonFoodProducts(data.nonFoodProducts);
  }
  if (restoredModules.includes('products')) completeModule('products');

  let pantryProductsCount = 0;
  if (Array.isArray(data.householdProducts)) {
    reportProgress('pantry');
    await replaceHouseholdProducts(data.householdProducts);
    pantryProductsCount = data.householdProducts.length;
    completeModule('pantry');
  }

  // 2. Recipes: unknown ingredient names become new ingredients so restore never stops on them
  let recipesCount = 0;
  if (Array.isArray(data.recipes)) {
    reportProgress('recipes', {
      phase: ingredientChoices ? 'writing' : 'checking',
      done: 0,
      total: data.recipes.length,
    });
    const parsed = { recipes: data.recipes, invalid: 0, duplicates: 0 };
    const unknown = ingredientChoices ? [] : await findUnresolvedImportIngredients(parsed);
    if (ingredientChoices && unknown.some(item => !ingredientChoices.has(item.key))) {
      throw new Error('unresolved_ingredients');
    }
    const choices = ingredientChoices
      ?? new Map<string, ImportChoice>(unknown.map(item => [item.key, { kind: 'new' }]));
    const recipesResult = await applyCatalogImport(parsed, recipeMode, choices, (done, total) => {
      if (done === total || done % 10 === 0) {
        reportProgress('recipes', { phase: 'writing', done, total });
      }
    });
    recipesCount = recipesResult.imported + recipesResult.updated;
    completeModule('recipes');
  }

  // 3. Planner, shopping list, favorites, notes (filtered against current DB tables when needed)
  let plannerEntriesCount = 0;
  let droppedPlannerEntries = 0;
  if (Array.isArray(data.plannerEntries)) {
    reportProgress('planner');
    const recipeIds = new Set((await getCatalogRecipes()).map(r => r.id));
    const [ingredientIds, readyIds] = await Promise.all([
      listIngredients().then(list => new Set(list.map(i => i.id))),
      listReadyMeals().then(list => new Set(list.map(m => m.id))),
    ]);
    const validEntries = data.plannerEntries.filter(
      e =>
        (!e.recipe_id || recipeIds.has(e.recipe_id))
        && (!e.ingredient_id || ingredientIds.has(e.ingredient_id))
        && (!e.ready_meal_id || readyIds.has(e.ready_meal_id)),
    );
    await replacePlannerEntries(validEntries);
    plannerEntriesCount = validEntries.length;
    droppedPlannerEntries = data.plannerEntries.length - validEntries.length;
    completeModule('planner');
  }

  let shoppingItemsCount = 0;
  if (Array.isArray(data.shoppingItems)) {
    reportProgress('shoppingList');
    await replaceShoppingItems(data.shoppingItems);
    shoppingItemsCount = data.shoppingItems.length;
    completeModule('shoppingList');
  }

  let favoritesCount = 0;
  let recipeNotesCount = 0;
  if (Array.isArray(data.favorites) || (data.recipeNotes !== undefined && data.recipeNotes !== null)) {
    reportProgress('favorites');
    const recipeIds = new Set((await getCatalogRecipes()).map(r => r.id));
    if (Array.isArray(data.favorites)) {
      const validFavorites = data.favorites.filter(id => recipeIds.has(id));
      await replaceFavorites(validFavorites);
      favoritesCount = validFavorites.length;
    }

    if (data.recipeNotes && typeof data.recipeNotes === 'object') {
      const validNotes = Object.fromEntries(Object.entries(data.recipeNotes).filter(([id]) => recipeIds.has(id)));
      await replaceRecipeNotes(validNotes);
      recipeNotesCount = Object.keys(validNotes).length;
    }
    completeModule('favorites');
  }

  // 4. Settings, AI keys, DB connection
  const s = data.settings;
  if (restoredModules.includes('settings')) {
    reportProgress('settings');
    if (data.kv && typeof data.kv === 'object') {
      await replaceAllKv(data.kv);
    }
    if (s) {
      if (s.themeMode) await saveThemeMode(s.themeMode);
      if (s.language) await saveLanguage(s.language);
      if (s.plannerPreferences) await savePlannerPreferences(s.plannerPreferences);
      if (s.pinnedFilters !== undefined || s.pinCategory !== undefined || s.pinSubcategory !== undefined || s.pinDiet !== undefined) {
        await savePinnedFilters(pinnedFromBackupSettings(s));
      }
      if (s.pinAllOption !== undefined) await savePinAllOption(s.pinAllOption);
      if (s.visibleTabs !== undefined) await saveVisibleTabs(normalizeVisibleTabs(s.visibleTabs));
      if (s.segmentedBackground !== undefined) await saveSegmentedBackground(s.segmentedBackground);
      if (s.recipeCardSize !== undefined) await saveRecipeCardSize(s.recipeCardSize);
      if (s.keepScreenAwakeInRecipe !== undefined) await saveKeepScreenAwakeInRecipe(s.keepScreenAwakeInRecipe);
      if (s.dismissedNotices !== undefined) await saveDismissedNotices(s.dismissedNotices);
      if (s.plannerLowStockWarnings !== undefined) await savePlannerLowStockWarnings(s.plannerLowStockWarnings);
      if (s.showShoppingDepartmentFilter !== undefined) await saveShowShoppingDepartmentFilter(s.showShoppingDepartmentFilter);
      if (s.showFrequentProducts !== undefined) await saveShowFrequentProducts(s.showFrequentProducts);
      if (s.pantryStapleIngredientIds !== undefined) await savePantryStapleIngredientIds(s.pantryStapleIngredientIds);
    }
    completeModule('settings');
  }
  if (restoredModules.includes('aiSettings')) {
    reportProgress('aiSettings');
    if (s?.aiSettings) await saveAISettings(s.aiSettings);
    completeModule('aiSettings');
  }
  if (restoredModules.includes('dbConnection')) {
    reportProgress('dbConnection');
    if (s?.supabaseConfig?.url && s.supabaseConfig.key) {
      await saveSupabaseConfig(s.supabaseConfig.url, s.supabaseConfig.key);
    }
    completeModule('dbConnection');
  }

  // 5. Account & sync state
  if (data.accountSync) {
    reportProgress('accountSync');
    if (data.accountSync.sessionStorage) {
      writeAuthSessionStorage(data.accountSync.sessionStorage);
    }
    invalidateSyncStateCache();
    if (data.accountSync.syncEnabled && !isWebMode()) {
      await enableSync(getDatabase());
    }
    completeModule('accountSync');
  }

  if (restoredModules.some(m => m === 'recipes' || m === 'products' || m === 'favorites')) {
    await refreshCatalog();
  }
  if (data.kv !== undefined || s?.language !== undefined) {
    await rescheduleAllReminders().catch(e => console.warn('Reschedule dopo backup fallito:', e));
  }

  return {
    recipes: recipesCount,
    ingredients: ingredientsOk,
    invalidIngredients,
    readyMeals: readyMealsCount,
    outOfHome: outOfHomeCount,
    nonFoodProducts: nonFoodCount,
    shoppingItems: shoppingItemsCount,
    pantryProducts: pantryProductsCount,
    favorites: favoritesCount,
    recipeNotes: recipeNotesCount,
    plannerEntries: plannerEntriesCount,
    droppedPlannerEntries,
    restoredModules,
  };
}
