import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { parseVisibleTabs, type VisibleTabs } from '../utils/visibleTabs';
import { legacyPinnedFilters, parsePinnedFilters, type PinnedFilters } from '../utils/pinnedFilters';
import { DEFAULT_RECIPE_CARD_SIZE, parseRecipeCardSize, type RecipeCardSize } from '../utils/recipeCardSize';
import { ALL_STAPLE_INGREDIENT_IDS, DEFAULT_STAPLE_INGREDIENT_IDS } from '../constants/pantryStaples';

export type ThemeMode = 'light' | 'dark' | 'system';

const THEME_MODE_KEY = 'gw_theme_mode';

// Same logic as the AI settings: SecureStore on device, localStorage on web
export async function loadThemeMode(): Promise<ThemeMode> {
  try {
    const raw = Platform.OS === 'web'
      ? window.localStorage.getItem(THEME_MODE_KEY)
      : await SecureStore.getItemAsync(THEME_MODE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : 'system';
  } catch {
    return 'system';
  }
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(THEME_MODE_KEY, mode);
    return;
  }
  await SecureStore.setItemAsync(THEME_MODE_KEY, mode);
}

const LANGUAGE_KEY = 'gw_language';

// Language chosen manually in the menu: null if never chosen (the device language is used)
export async function loadLanguage(): Promise<'it' | 'en' | null> {
  try {
    const raw = Platform.OS === 'web'
      ? window.localStorage.getItem(LANGUAGE_KEY)
      : await SecureStore.getItemAsync(LANGUAGE_KEY);
    return raw === 'it' || raw === 'en' ? raw : null;
  } catch {
    return null;
  }
}

export async function saveLanguage(lng: 'it' | 'en'): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(LANGUAGE_KEY, lng);
    return;
  }
  await SecureStore.setItemAsync(LANGUAGE_KEY, lng);
}

const SEGMENTED_BACKGROUND_KEY = 'gw_segmented_background';

// Whether segmented controls show a background on unselected options (default: yes)
export async function loadSegmentedBackground(): Promise<boolean> {
  try {
    const raw = Platform.OS === 'web'
      ? window.localStorage.getItem(SEGMENTED_BACKGROUND_KEY)
      : await SecureStore.getItemAsync(SEGMENTED_BACKGROUND_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export async function saveSegmentedBackground(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(SEGMENTED_BACKGROUND_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(SEGMENTED_BACKGROUND_KEY, String(value));
}

// Whether the "all" option of every selector is pinned to the left (default: yes)
const PIN_ALL_OPTION_KEY = 'gw_pin_all_option';

export async function loadPinAllOption(): Promise<boolean> {
  try {
    const raw = Platform.OS === 'web'
      ? window.localStorage.getItem(PIN_ALL_OPTION_KEY)
      : await SecureStore.getItemAsync(PIN_ALL_OPTION_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export async function savePinAllOption(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(PIN_ALL_OPTION_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(PIN_ALL_OPTION_KEY, String(value));
}

// Single key with the JSON map of pinned filters; the three legacy keys are read once to migrate
const PINNED_FILTERS_KEY = 'gw_pinned_filters';
const LEGACY_PIN_KEYS = { pinCategory: 'gw_pin_category', pinSubcategory: 'gw_pin_subcategory', pinDiet: 'gw_pin_diet' };

async function readRaw(key: string): Promise<string | null> {
  try {
    return Platform.OS === 'web'
      ? window.localStorage.getItem(key)
      : await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function savePinnedFilters(value: PinnedFilters): Promise<void> {
  const json = JSON.stringify(value);
  if (Platform.OS === 'web') {
    window.localStorage.setItem(PINNED_FILTERS_KEY, json);
    return;
  }
  await SecureStore.setItemAsync(PINNED_FILTERS_KEY, json);
}

// Pinned filters on top of the home (default: none). Migrates the legacy keys when the new one is missing.
export async function loadPinnedFilters(): Promise<PinnedFilters> {
  const raw = await readRaw(PINNED_FILTERS_KEY);
  if (raw !== null) return parsePinnedFilters(raw);
  const [pinCategory, pinSubcategory, pinDiet] = await Promise.all([
    readRaw(LEGACY_PIN_KEYS.pinCategory),
    readRaw(LEGACY_PIN_KEYS.pinSubcategory),
    readRaw(LEGACY_PIN_KEYS.pinDiet),
  ]);
  const migrated = legacyPinnedFilters({ pinCategory, pinSubcategory, pinDiet });
  if ([pinCategory, pinSubcategory, pinDiet].some(v => v !== null)) {
    await savePinnedFilters(migrated).catch(() => {});
  }
  return migrated;
}

// Single key with the JSON map of the tabs shown in the navigation bar (default: all visible)
const VISIBLE_TABS_KEY = 'gw_visible_tabs';

export async function loadVisibleTabs(): Promise<VisibleTabs> {
  return parseVisibleTabs(await readRaw(VISIBLE_TABS_KEY));
}

export async function saveVisibleTabs(value: VisibleTabs): Promise<void> {
  const json = JSON.stringify(value);
  if (Platform.OS === 'web') {
    window.localStorage.setItem(VISIBLE_TABS_KEY, json);
    return;
  }
  await SecureStore.setItemAsync(VISIBLE_TABS_KEY, json);
}

const RECIPE_CARD_SIZE_KEY = 'gw_recipe_card_size';

// Size of the recipe cards in the home (default: large)
export async function loadRecipeCardSize(): Promise<RecipeCardSize> {
  try {
    const raw = Platform.OS === 'web'
      ? window.localStorage.getItem(RECIPE_CARD_SIZE_KEY)
      : await SecureStore.getItemAsync(RECIPE_CARD_SIZE_KEY);
    return parseRecipeCardSize(raw);
  } catch {
    return DEFAULT_RECIPE_CARD_SIZE;
  }
}

export async function saveRecipeCardSize(size: RecipeCardSize): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(RECIPE_CARD_SIZE_KEY, size);
    return;
  }
  await SecureStore.setItemAsync(RECIPE_CARD_SIZE_KEY, size);
}

const KEEP_SCREEN_AWAKE_IN_RECIPE_KEY = 'gw_keep_screen_awake_in_recipe';

/** Whether the device stays awake while a recipe is open (disabled by default). */
export async function loadKeepScreenAwakeInRecipe(): Promise<boolean> {
  return (await readRaw(KEEP_SCREEN_AWAKE_IN_RECIPE_KEY)) === 'true';
}

export async function saveKeepScreenAwakeInRecipe(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(KEEP_SCREEN_AWAKE_IN_RECIPE_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(KEEP_SCREEN_AWAKE_IN_RECIPE_KEY, String(value));
}

const DISMISSED_NOTICES_KEY = 'gw_dismissed_notices';

const PLANNER_LOW_STOCK_WARNINGS_KEY = 'gw_planner_low_stock_warnings';

/** Low-stock warnings are enabled by default and stored locally like other app preferences. */
export async function loadPlannerLowStockWarnings(): Promise<boolean> {
  return (await readRaw(PLANNER_LOW_STOCK_WARNINGS_KEY)) !== 'false';
}

export async function savePlannerLowStockWarnings(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(PLANNER_LOW_STOCK_WARNINGS_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(PLANNER_LOW_STOCK_WARNINGS_KEY, String(value));
}

const SHOW_SHOPPING_DEPARTMENT_FILTER_KEY = 'gw_show_shopping_department_filter';

/** The department filter is visible in both shopping and pantry by default. */
export async function loadShowShoppingDepartmentFilter(): Promise<boolean> {
  return (await readRaw(SHOW_SHOPPING_DEPARTMENT_FILTER_KEY)) !== 'false';
}

export async function saveShowShoppingDepartmentFilter(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(SHOW_SHOPPING_DEPARTMENT_FILTER_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(SHOW_SHOPPING_DEPARTMENT_FILTER_KEY, String(value));
}

const SHOW_FREQUENT_PRODUCTS_KEY = 'gw_show_frequent_products';

/** Frequent product suggestions are visible in both shopping and pantry by default. */
export async function loadShowFrequentProducts(): Promise<boolean> {
  return (await readRaw(SHOW_FREQUENT_PRODUCTS_KEY)) !== 'false';
}

export async function saveShowFrequentProducts(value: boolean): Promise<void> {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(SHOW_FREQUENT_PRODUCTS_KEY, String(value));
    return;
  }
  await SecureStore.setItemAsync(SHOW_FREQUENT_PRODUCTS_KEY, String(value));
}

const PANTRY_STAPLE_INGREDIENT_IDS_KEY = 'gw_pantry_staple_ingredient_ids';
const STAPLE_INGREDIENT_ID_SET = new Set<string>(ALL_STAPLE_INGREDIENT_IDS);

/** Ingredient IDs assumed present in Smart Pantry when its staples option is enabled. */
export async function loadPantryStapleIngredientIds(): Promise<string[]> {
  const raw = await readRaw(PANTRY_STAPLE_INGREDIENT_IDS_KEY);
  if (raw === null) return [...DEFAULT_STAPLE_INGREDIENT_IDS];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_STAPLE_INGREDIENT_IDS];
    const selected = new Set(parsed.filter((value): value is string => typeof value === 'string' && STAPLE_INGREDIENT_ID_SET.has(value)));
    return ALL_STAPLE_INGREDIENT_IDS.filter(id => selected.has(id));
  } catch {
    return [...DEFAULT_STAPLE_INGREDIENT_IDS];
  }
}

export async function savePantryStapleIngredientIds(ingredientIds: readonly string[]): Promise<void> {
  const selected = new Set(ingredientIds.filter(id => STAPLE_INGREDIENT_ID_SET.has(id)));
  const normalized = ALL_STAPLE_INGREDIENT_IDS.filter(id => selected.has(id));
  const json = JSON.stringify(normalized);
  if (Platform.OS === 'web') {
    window.localStorage.setItem(PANTRY_STAPLE_INGREDIENT_IDS_KEY, json);
    return;
  }
  await SecureStore.setItemAsync(PANTRY_STAPLE_INGREDIENT_IDS_KEY, json);
}

/** Notices hidden with "don't show again" are stored locally per installation. */
export async function loadDismissedNotices(): Promise<string[]> {
  const raw = await readRaw(DISMISSED_NOTICES_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveDismissedNotices(notices: string[]): Promise<void> {
  const json = JSON.stringify([...new Set(notices)]);
  if (Platform.OS === 'web') {
    window.localStorage.setItem(DISMISSED_NOTICES_KEY, json);
    return;
  }
  await SecureStore.setItemAsync(DISMISSED_NOTICES_KEY, json);
}
