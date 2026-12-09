// Backup and restore of everything the user has in one JSON file: recipes, ingredients, ready meals,
// out-of-home options, planner, shopping list, favorites, notes, settings and AI keys.
import type { Recipe, MealPlanEntry, ShoppingItem } from '../types/recipe';
import type { Ingredient, ReadyMeal } from '../types/catalog';
import { getFavoriteIds, getCatalogRecipes, getFullCatalogRecipes, getMealPlans, getShoppingItems, getAllRecipeNotes } from '../db/database';
import { readAllKv, replaceAllKv, replaceFavorites, replacePlannerEntries, replaceRecipeNotes, replaceShoppingItems } from '../db/backupDb';
import { listIngredients, saveIngredient } from '../db/ingredientsDb';
import type { SaveIngredientInput } from '../db/ingredientsDb';
import { listReadyMeals, upsertReadyMeals } from '../db/readyMealsDb';
import type { SeedReadyMealInput } from '../db/readyMealsDb';
import { refreshCatalog } from './recipeCatalog';
import { applyCatalogImport, findUnresolvedImportIngredients } from './recipeBookService';
import type { ImportChoice } from '../utils/importResolution';
import { addOutOfHomeLabels, listOutOfHomeOptions } from './outOfHomeService';
import { getPlannerPreferences, savePlannerPreferences, type PlannerPreferences } from './plannerService';
import { loadAISettings, saveAISettings, type AISettings } from './settingsService';
import { normalizeVisibleTabs, type VisibleTabs } from '../utils/visibleTabs';
import { loadLanguage, loadPinAllOption, loadPinnedFilters, loadThemeMode, loadVisibleTabs, saveLanguage, savePinAllOption, savePinnedFilters, saveThemeMode, saveVisibleTabs, type ThemeMode } from './preferencesService';
import { pinnedFromBackupSettings } from '../utils/pinnedFilters';
import { pickJsonText, shareJsonFile } from './jsonFiles';
import { rescheduleAllReminders } from './notificationsService';
import { getSupabaseConfig, loadSupabaseConfig, saveSupabaseConfig, type SupabaseConfig } from './supabaseClient';

export const BACKUP_FORMAT = 'green-whisker/backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  recipes: Recipe[];
  ingredients: Ingredient[];
  readyMeals: ReadyMeal[];
  outOfHome: string[];
  plannerEntries: MealPlanEntry[];
  shoppingItems: ShoppingItem[];
  favorites: string[];
  recipeNotes: Record<string, string>;
  kv: Record<string, string>;
  settings: {
    themeMode: ThemeMode;
    language: 'it' | 'en' | null;
    plannerPreferences: PlannerPreferences;
    aiSettings: AISettings;
    supabaseConfig?: SupabaseConfig | null;
    // Older backups have the three legacy flags instead (default false)
    // Missing in older backups (default true)
    pinAllOption?: boolean;
    // Missing in older backups (default: all visible)
    visibleTabs?: VisibleTabs;
    pinnedFilters?: Record<string, boolean>;
    pinCategory?: boolean;
    pinSubcategory?: boolean;
    pinDiet?: boolean;
  };
}

export interface RestoreSummary {
  recipes: number;
  ingredients: number;
  invalidIngredients: number;
  plannerEntries: number;
  droppedPlannerEntries: number;
}

export async function collectBackup(): Promise<BackupData> {
  const [recipes, ingredients, readyMeals, outOfHome, plannerEntries, shoppingItems, favorites, recipeNotes, kv, themeMode, language, plannerPreferences, aiSettings, pinnedFilters, pinAllOption, visibleTabs] = await Promise.all([
    getFullCatalogRecipes(),
    listIngredients(),
    listReadyMeals(),
    listOutOfHomeOptions(),
    getMealPlans(),
    getShoppingItems(),
    getFavoriteIds(),
    getAllRecipeNotes(),
    readAllKv(),
    loadThemeMode(),
    loadLanguage(),
    getPlannerPreferences(),
    loadAISettings(),
    loadPinnedFilters(),
    loadPinAllOption(),
    loadVisibleTabs(),
    loadSupabaseConfig(),
  ]);
  const supabaseConfig = getSupabaseConfig();
  return {
    recipes, ingredients, readyMeals, outOfHome: [...outOfHome], plannerEntries, shoppingItems, favorites, recipeNotes, kv,
    settings: { themeMode, language, plannerPreferences, aiSettings, supabaseConfig, pinnedFilters, pinAllOption, visibleTabs },
  };
}

/** Writes the whole backup to a file. Returns the number of recipes it contains. */
export async function exportBackupFile(): Promise<number> {
  const data = await collectBackup();
  const json = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(), data });
  await shareJsonFile(json, `backup-${new Date().toISOString().slice(0, 10)}.json`);
  return data.recipes.length;
}

/** Reads a backup file. Returns null if the user cancels; throws if the file is not a backup of this version. */
export async function pickBackup(): Promise<BackupData | null> {
  const text = await pickJsonText();
  if (text === null) return null;
  let file: any;
  try {
    file = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('transfer_invalid_json');
  }
  if (!file || typeof file.format !== 'string' || !file.format.endsWith('/backup') || file.version !== BACKUP_VERSION || !file.data) {
    throw new Error('transfer_invalid_format');
  }
  return file.data as BackupData;
}

/**
 * Restores a backup. Ingredients, ready meals, out-of-home options and recipes are added or updated;
 * planner, shopping list, favorites, notes and settings are replaced by the backup's.
 * Entries that point to something the backup does not contain are dropped and counted.
 */
export async function restoreBackup(data: BackupData): Promise<RestoreSummary> {
  // 1. ingredients first: recipes and planned entries refer to them
  let ingredientsOk = 0;
  let invalidIngredients = 0;
  for (const item of data.ingredients) {
    try {
      await saveIngredient(item as SaveIngredientInput);
      ingredientsOk++;
    } catch {
      invalidIngredients++;
    }
  }

  // 2. ready meals and out-of-home options
  await upsertReadyMeals(data.readyMeals as SeedReadyMealInput[]);
  await addOutOfHomeLabels(data.outOfHome);

  // 3. recipes: an unknown ingredient name becomes a new ingredient, so the restore never stops on it
  const parsed = { recipes: data.recipes, invalid: 0, duplicates: 0 };
  const unknown = await findUnresolvedImportIngredients(parsed);
  const choices = new Map<string, ImportChoice>(unknown.map(item => [item.key, { kind: 'new' }]));
  const recipesResult = await applyCatalogImport(parsed, 'overwrite', choices);

  // 4. what the rest of the backup may point to, now that the tables are in place
  const recipeIds = new Set((await getCatalogRecipes()).map(r => r.id));
  const ingredientIds = new Set((await listIngredients()).map(i => i.id));
  const readyIds = new Set(data.readyMeals.map(m => m.id));
  const plannerEntries = data.plannerEntries.filter(e =>
    (!e.recipe_id || recipeIds.has(e.recipe_id))
    && (!e.ingredient_id || ingredientIds.has(e.ingredient_id))
    && (!e.ready_meal_id || readyIds.has(e.ready_meal_id)));

  await replacePlannerEntries(plannerEntries);
  await replaceShoppingItems(data.shoppingItems);
  await replaceFavorites(data.favorites.filter(id => recipeIds.has(id)));
  await replaceRecipeNotes(Object.fromEntries(Object.entries(data.recipeNotes).filter(([id]) => recipeIds.has(id))));
  await replaceAllKv(data.kv);

  // 5. settings and AI keys
  await saveThemeMode(data.settings.themeMode);
  if (data.settings.language) await saveLanguage(data.settings.language);
  await savePlannerPreferences(data.settings.plannerPreferences);
  await saveAISettings(data.settings.aiSettings);
  if (data.settings.supabaseConfig?.url && data.settings.supabaseConfig?.key) {
    await saveSupabaseConfig(data.settings.supabaseConfig.url, data.settings.supabaseConfig.key);
  }
  await savePinnedFilters(pinnedFromBackupSettings(data.settings));
  await savePinAllOption(data.settings.pinAllOption ?? true);
  await saveVisibleTabs(normalizeVisibleTabs(data.settings.visibleTabs));
  await refreshCatalog();
  await rescheduleAllReminders().catch(e => console.warn('Reschedule dopo backup fallito:', e));

  return {
    recipes: recipesResult.imported + recipesResult.updated,
    ingredients: ingredientsOk,
    invalidIngredients,
    plannerEntries: plannerEntries.length,
    droppedPlannerEntries: data.plannerEntries.length - plannerEntries.length,
  };
}
