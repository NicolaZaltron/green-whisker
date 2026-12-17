import type { MealPlanEntry, Recipe, ShoppingItem } from '../types/recipe';
import type { Ingredient, ReadyMeal } from '../types/catalog';
import type { NonFoodProduct } from '../types/nonFood';
import type { PlannerPreferences } from '../services/plannerService';
import type { AISettings } from '../services/settingsService';
import type { SupabaseConfig } from '../services/supabaseClient';
import type { ThemeMode } from '../services/preferencesService';
import type { VisibleTabs } from './visibleTabs';
import type { RecipeCardSize } from './recipeCardSize';
import type { HouseholdProduct } from '../types/householdProduct';
import { parseCatalogText } from '../services/catalogFormat';
import {
  INGREDIENTS_FORMAT,
  OUT_OF_HOME_FORMAT,
  READY_MEALS_FORMAT,
  outOfHomeLabelsOf,
  parseEnvelope,
} from './transferFormat';

export const BACKUP_FORMAT = 'green-whisker/backup';
export const BACKUP_VERSION = 1;

export type BackupModule =
  | 'recipes'
  | 'products'
  | 'favorites'
  | 'shoppingList'
  | 'pantry'
  | 'planner'
  | 'settings'
  | 'aiSettings'
  | 'dbConnection'
  | 'accountSync';

export const ALL_BACKUP_MODULES: readonly BackupModule[] = [
  'recipes',
  'products',
  'favorites',
  'shoppingList',
  'pantry',
  'planner',
  'settings',
  'aiSettings',
  'dbConnection',
  'accountSync',
];

// Shareable defaults for modular export: user data without credentials, API keys, or account tokens
export const DEFAULT_MODULAR_EXPORT_MODULES: readonly BackupModule[] = [
  'recipes',
  'products',
  'favorites',
  'shoppingList',
  'pantry',
  'planner',
  'settings',
];

export interface BackupSettings {
  themeMode?: ThemeMode;
  language?: 'it' | 'en' | null;
  plannerPreferences?: PlannerPreferences;
  aiSettings?: AISettings;
  supabaseConfig?: SupabaseConfig | null;
  pinAllOption?: boolean;
  visibleTabs?: VisibleTabs;
  segmentedBackground?: boolean;
  recipeCardSize?: RecipeCardSize;
  pinnedFilters?: Record<string, boolean>;
  keepScreenAwakeInRecipe?: boolean;
  dismissedNotices?: string[];
  plannerLowStockWarnings?: boolean;
  showShoppingDepartmentFilter?: boolean;
  showFrequentProducts?: boolean;
  pantryStapleIngredientIds?: string[];
  // Legacy flags from older backups
  pinCategory?: boolean;
  pinSubcategory?: boolean;
  pinDiet?: boolean;
}

export interface AccountSyncBackup {
  syncEnabled?: boolean;
  sessionStorage?: Record<string, string>;
  email?: string | null;
  householdName?: string | null;
}

export interface BackupData {
  recipes?: Recipe[];
  ingredients?: Ingredient[];
  readyMeals?: ReadyMeal[];
  outOfHome?: string[];
  nonFoodProducts?: NonFoodProduct[];
  plannerEntries?: MealPlanEntry[];
  shoppingItems?: ShoppingItem[];
  householdProducts?: HouseholdProduct[];
  favorites?: string[];
  recipeNotes?: Record<string, string>;
  kv?: Record<string, string>;
  settings?: BackupSettings;
  accountSync?: AccountSyncBackup;
}

export type ImportFileKind =
  | 'backup'
  | 'modularBackup'
  | 'recipes'
  | 'ingredients'
  | 'readyMeals'
  | 'outOfHome'
  | 'dbConnection';

export interface ParsedImportFile {
  kind: ImportFileKind;
  availableModules: BackupModule[];
  data: BackupData;
  meta?: {
    invalidRecipes?: number;
    duplicateRecipes?: number;
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasAppSettings(data: BackupData): boolean {
  if (isPlainObject(data.kv)) return true;
  const s = data.settings;
  if (!isPlainObject(s)) return false;
  return (
    s.themeMode !== undefined
    || s.language !== undefined
    || s.plannerPreferences !== undefined
    || s.pinnedFilters !== undefined
    || s.pinAllOption !== undefined
    || s.visibleTabs !== undefined
    || s.segmentedBackground !== undefined
    || s.recipeCardSize !== undefined
    || s.keepScreenAwakeInRecipe !== undefined
    || s.dismissedNotices !== undefined
    || s.plannerLowStockWarnings !== undefined
    || s.showShoppingDepartmentFilter !== undefined
    || s.showFrequentProducts !== undefined
    || s.pantryStapleIngredientIds !== undefined
    || s.pinCategory !== undefined
    || s.pinSubcategory !== undefined
    || s.pinDiet !== undefined
  );
}

/** Returns the backup modules present in a BackupData payload, in display order. */
export function detectBackupModules(data: BackupData): BackupModule[] {
  const modules: BackupModule[] = [];
  if (Array.isArray(data.recipes)) modules.push('recipes');
  if (
    Array.isArray(data.ingredients)
    || Array.isArray(data.readyMeals)
    || Array.isArray(data.outOfHome)
    || Array.isArray(data.nonFoodProducts)
  ) {
    modules.push('products');
  }
  if (Array.isArray(data.favorites) || isPlainObject(data.recipeNotes)) {
    modules.push('favorites');
  }
  if (Array.isArray(data.shoppingItems)) modules.push('shoppingList');
  if (Array.isArray(data.householdProducts)) modules.push('pantry');
  if (Array.isArray(data.plannerEntries)) modules.push('planner');
  if (hasAppSettings(data)) modules.push('settings');
  if (isPlainObject(data.settings?.aiSettings)) modules.push('aiSettings');
  if (data.settings?.supabaseConfig?.url && data.settings?.supabaseConfig?.key) {
    modules.push('dbConnection');
  }
  if (isPlainObject(data.accountSync)) modules.push('accountSync');
  return modules;
}

/** Returns a copy of `data` keeping only the fields belonging to `modules`. */
export function filterBackupData(data: BackupData, modules: readonly BackupModule[]): BackupData {
  const selected = new Set<BackupModule>(modules);
  const out: BackupData = {};

  if (selected.has('recipes') && data.recipes !== undefined) {
    out.recipes = data.recipes;
  }
  if (selected.has('products')) {
    if (data.ingredients !== undefined) out.ingredients = data.ingredients;
    if (data.readyMeals !== undefined) out.readyMeals = data.readyMeals;
    if (data.outOfHome !== undefined) out.outOfHome = data.outOfHome;
    if (data.nonFoodProducts !== undefined) out.nonFoodProducts = data.nonFoodProducts;
  }
  if (selected.has('favorites')) {
    if (data.favorites !== undefined) out.favorites = data.favorites;
    if (data.recipeNotes !== undefined) out.recipeNotes = data.recipeNotes;
  }
  if (selected.has('shoppingList') && data.shoppingItems !== undefined) {
    out.shoppingItems = data.shoppingItems;
  }
  if (selected.has('pantry') && data.householdProducts !== undefined) {
    out.householdProducts = data.householdProducts;
  }
  if (selected.has('planner') && data.plannerEntries !== undefined) {
    out.plannerEntries = data.plannerEntries;
  }

  const settings: BackupSettings = {};
  let hasSettingsObj = false;

  if (selected.has('settings')) {
    if (data.kv !== undefined) out.kv = data.kv;
    if (data.settings) {
      const s = data.settings;
      if (s.themeMode !== undefined) { settings.themeMode = s.themeMode; hasSettingsObj = true; }
      if (s.language !== undefined) { settings.language = s.language; hasSettingsObj = true; }
      if (s.plannerPreferences !== undefined) { settings.plannerPreferences = s.plannerPreferences; hasSettingsObj = true; }
      if (s.pinnedFilters !== undefined) { settings.pinnedFilters = s.pinnedFilters; hasSettingsObj = true; }
      if (s.pinAllOption !== undefined) { settings.pinAllOption = s.pinAllOption; hasSettingsObj = true; }
      if (s.visibleTabs !== undefined) { settings.visibleTabs = s.visibleTabs; hasSettingsObj = true; }
      if (s.segmentedBackground !== undefined) { settings.segmentedBackground = s.segmentedBackground; hasSettingsObj = true; }
      if (s.recipeCardSize !== undefined) { settings.recipeCardSize = s.recipeCardSize; hasSettingsObj = true; }
      if (s.keepScreenAwakeInRecipe !== undefined) { settings.keepScreenAwakeInRecipe = s.keepScreenAwakeInRecipe; hasSettingsObj = true; }
      if (s.dismissedNotices !== undefined) { settings.dismissedNotices = s.dismissedNotices; hasSettingsObj = true; }
      if (s.plannerLowStockWarnings !== undefined) { settings.plannerLowStockWarnings = s.plannerLowStockWarnings; hasSettingsObj = true; }
      if (s.showShoppingDepartmentFilter !== undefined) { settings.showShoppingDepartmentFilter = s.showShoppingDepartmentFilter; hasSettingsObj = true; }
      if (s.showFrequentProducts !== undefined) { settings.showFrequentProducts = s.showFrequentProducts; hasSettingsObj = true; }
      if (s.pantryStapleIngredientIds !== undefined) { settings.pantryStapleIngredientIds = s.pantryStapleIngredientIds; hasSettingsObj = true; }
      if (s.pinCategory !== undefined) { settings.pinCategory = s.pinCategory; hasSettingsObj = true; }
      if (s.pinSubcategory !== undefined) { settings.pinSubcategory = s.pinSubcategory; hasSettingsObj = true; }
      if (s.pinDiet !== undefined) { settings.pinDiet = s.pinDiet; hasSettingsObj = true; }
    }
  }
  if (selected.has('aiSettings') && data.settings?.aiSettings !== undefined) {
    settings.aiSettings = data.settings.aiSettings;
    hasSettingsObj = true;
  }
  if (selected.has('dbConnection') && data.settings?.supabaseConfig !== undefined) {
    settings.supabaseConfig = data.settings.supabaseConfig;
    hasSettingsObj = true;
  }
  if (hasSettingsObj) {
    out.settings = settings;
  }

  if (selected.has('accountSync') && data.accountSync !== undefined) {
    out.accountSync = data.accountSync;
  }

  return out;
}

/**
 * Parses any supported JSON export/backup file:
 * - Full or modular backup (`green-whisker/backup`)
 * - Recipe book array
 * - Ingredients (`green-whisker/ingredients`)
 * - Ready meals (`green-whisker/ready-meals`)
 * - Out-of-home (`green-whisker/out-of-home`)
 * - Supabase DB config JSON (`url` + `key`)
 */
export function parseImportFileText(text: string): ParsedImportFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('transfer_invalid_json');
  }

  if (Array.isArray(raw)) {
    const catalog = parseCatalogText(text);
    return {
      kind: 'recipes',
      availableModules: ['recipes'],
      data: { recipes: catalog.recipes },
      meta: {
        invalidRecipes: catalog.invalid,
        duplicateRecipes: catalog.duplicates,
      },
    };
  }

  if (!isPlainObject(raw)) {
    throw new Error('transfer_invalid_format');
  }

  if (typeof raw.format === 'string') {
    if (raw.format.endsWith('/backup')) {
      if (raw.version !== BACKUP_VERSION || !isPlainObject(raw.data)) {
        throw new Error('transfer_invalid_format');
      }
      const data = raw.data as BackupData;
      const availableModules = detectBackupModules(data);
      if (availableModules.length === 0) {
        throw new Error('transfer_invalid_format');
      }
      // Full version 1 backups omit `modular`; modular exports have always set it explicitly.
      const isModular = raw.modular === true;
      return {
        kind: isModular ? 'modularBackup' : 'backup',
        availableModules,
        data,
      };
    }

    if (raw.format.endsWith('/ingredients')) {
      const items = parseEnvelope(text, INGREDIENTS_FORMAT);
      return {
        kind: 'ingredients',
        availableModules: ['products'],
        data: { ingredients: items as Ingredient[] },
      };
    }

    if (raw.format.endsWith('/ready-meals')) {
      const items = parseEnvelope(text, READY_MEALS_FORMAT);
      return {
        kind: 'readyMeals',
        availableModules: ['products'],
        data: { readyMeals: items as ReadyMeal[] },
      };
    }

    if (raw.format.endsWith('/out-of-home')) {
      const labels = outOfHomeLabelsOf(parseEnvelope(text, OUT_OF_HOME_FORMAT));
      return {
        kind: 'outOfHome',
        availableModules: ['products'],
        data: { outOfHome: labels },
      };
    }
  }

  const url = raw.EXPO_PUBLIC_SUPABASE_URL ?? raw.supabaseUrl ?? raw.url;
  const key = raw.EXPO_PUBLIC_SUPABASE_KEY ?? raw.supabaseKey ?? raw.key ?? raw.anonKey;
  if (typeof url === 'string' && url.trim() && typeof key === 'string' && key.trim()) {
    return {
      kind: 'dbConnection',
      availableModules: ['dbConnection'],
      data: {
        settings: {
          supabaseConfig: { url: url.trim(), key: key.trim() },
        },
      },
    };
  }

  throw new Error('transfer_invalid_format');
}
