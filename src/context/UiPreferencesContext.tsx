import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadDismissedNotices, loadKeepScreenAwakeInRecipe, loadPantryStapleIngredientIds, loadPinAllOption, loadPinnedFilters, loadPlannerLowStockWarnings, loadRecipeCardSize, loadSegmentedBackground, loadShowFrequentProducts, loadShowShoppingDepartmentFilter, loadVisibleTabs, saveDismissedNotices, saveKeepScreenAwakeInRecipe, savePantryStapleIngredientIds, savePinAllOption, savePinnedFilters, savePlannerLowStockWarnings, saveRecipeCardSize, saveSegmentedBackground, saveShowFrequentProducts, saveShowShoppingDepartmentFilter, saveVisibleTabs } from '../services/preferencesService';
import { DEFAULT_RECIPE_CARD_SIZE, type RecipeCardSize } from '../utils/recipeCardSize';
import type { PinnedFilters } from '../utils/pinnedFilters';
import { DEFAULT_VISIBLE_TABS, type HideableTab, type VisibleTabs } from '../utils/visibleTabs';
import { DEFAULT_STAPLE_INGREDIENT_IDS } from '../constants/pantryStaples';

interface UiPreferencesValue {
  segmentedBackground: boolean;
  setSegmentedBackground: (value: boolean) => void;
  /** Keeps the "all" option of every selector fixed on the left */
  pinAllOption: boolean;
  setPinAllOption: (value: boolean) => void;
  /** Filter bars pinned on top of the home, by filter id */
  pinnedFilters: PinnedFilters;
  setPinned: (id: string, value: boolean) => void;
  /** Tabs shown in the navigation bar ("Explore" is always visible) */
  visibleTabs: VisibleTabs;
  setTabVisible: (tab: HideableTab, value: boolean) => void;
  /** Size of the recipe cards in the home */
  recipeCardSize: RecipeCardSize;
  setRecipeCardSize: (size: RecipeCardSize) => void;
  /** Prevents automatic screen sleep while viewing a recipe. */
  keepScreenAwakeInRecipe: boolean;
  setKeepScreenAwakeInRecipe: (value: boolean) => void;
  dismissedNotices: string[];
  dismissedNoticesReady: boolean;
  dismissedNoticesResetVersion: number;
  dismissNotice: (id: string) => void;
  resetDismissedNotices: () => void;
  /** Shows low-stock warnings below pantry products; enabled by default. */
  plannerLowStockWarnings: boolean;
  setPlannerLowStockWarnings: (value: boolean) => void;
  /** Shows the same department selector in shopping list and pantry. */
  showShoppingDepartmentFilter: boolean;
  setShowShoppingDepartmentFilter: (value: boolean) => void;
  /** Shows the same frequent product suggestions in shopping list and pantry. */
  showFrequentProducts: boolean;
  setShowFrequentProducts: (value: boolean) => void;
  /** Seed ingredients assumed present by Smart Pantry when its staples option is enabled. */
  pantryStapleIngredientIds: string[];
  pantryStapleIngredientIdsReady: boolean;
  setPantryStapleIngredientIds: (ingredientIds: string[]) => void;
  /** Re-reads persisted UI preferences after a backup restore. */
  reloadPreferences: () => Promise<void>;
}

// Used when no provider is mounted
const DEFAULT_VALUE: UiPreferencesValue = {
  segmentedBackground: true,
  setSegmentedBackground: () => {},
  pinAllOption: true,
  setPinAllOption: () => {},
  pinnedFilters: {},
  setPinned: () => {},
  visibleTabs: DEFAULT_VISIBLE_TABS,
  setTabVisible: () => {},
  recipeCardSize: DEFAULT_RECIPE_CARD_SIZE,
  setRecipeCardSize: () => {},
  keepScreenAwakeInRecipe: false,
  setKeepScreenAwakeInRecipe: () => {},
  dismissedNotices: [],
  dismissedNoticesReady: true,
  dismissedNoticesResetVersion: 0,
  dismissNotice: () => {},
  resetDismissedNotices: () => {},
  plannerLowStockWarnings: true,
  setPlannerLowStockWarnings: () => {},
  showShoppingDepartmentFilter: true,
  setShowShoppingDepartmentFilter: () => {},
  showFrequentProducts: true,
  setShowFrequentProducts: () => {},
  pantryStapleIngredientIds: [...DEFAULT_STAPLE_INGREDIENT_IDS],
  pantryStapleIngredientIdsReady: true,
  setPantryStapleIngredientIds: () => {},
  reloadPreferences: async () => {},
};

const UiPreferencesContext = createContext<UiPreferencesValue>(DEFAULT_VALUE);

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [segmentedBackground, setState] = useState(true);
  const [pinAllOption, setPinAllState] = useState(true);
  const [pinnedFilters, setPinnedFilters] = useState<PinnedFilters>({});
  const [visibleTabs, setVisibleTabs] = useState<VisibleTabs>(DEFAULT_VISIBLE_TABS);
  const [recipeCardSize, setRecipeCardSizeState] = useState<RecipeCardSize>(DEFAULT_RECIPE_CARD_SIZE);
  const [keepScreenAwakeInRecipe, setKeepScreenAwakeInRecipeState] = useState(false);
  const [dismissedNotices, setDismissedNotices] = useState<string[]>([]);
  const [dismissedNoticesReady, setDismissedNoticesReady] = useState(false);
  const [dismissedNoticesResetVersion, setDismissedNoticesResetVersion] = useState(0);
  const [plannerLowStockWarnings, setPlannerLowStockWarningsState] = useState(true);
  const [showShoppingDepartmentFilter, setShowShoppingDepartmentFilterState] = useState(true);
  const [showFrequentProducts, setShowFrequentProductsState] = useState(true);
  const [pantryStapleIngredientIds, setPantryStapleIngredientIdsState] = useState<string[]>([...DEFAULT_STAPLE_INGREDIENT_IDS]);
  const [pantryStapleIngredientIdsReady, setPantryStapleIngredientIdsReady] = useState(false);

  const reloadPreferences = useCallback(async () => {
    const [
      pinnedFilters,
      pinAllOption,
      visibleTabs,
      segmentedBackground,
      recipeCardSize,
      keepScreenAwake,
      dismissedNotices,
      lowStockWarnings,
      showDepartmentFilter,
      showFrequent,
      stapleIngredientIds,
    ] = await Promise.all([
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
    ]);
    setPinnedFilters(pinnedFilters);
    setPinAllState(pinAllOption);
    setVisibleTabs(visibleTabs);
    setState(segmentedBackground);
    setRecipeCardSizeState(recipeCardSize);
    setKeepScreenAwakeInRecipeState(keepScreenAwake);
    setDismissedNotices(dismissedNotices);
    setDismissedNoticesReady(true);
    setDismissedNoticesResetVersion(version => version + 1);
    setPlannerLowStockWarningsState(lowStockWarnings);
    setShowShoppingDepartmentFilterState(showDepartmentFilter);
    setShowFrequentProductsState(showFrequent);
    setPantryStapleIngredientIdsState(stapleIngredientIds);
    setPantryStapleIngredientIdsReady(true);
  }, []);

  useEffect(() => {
    const initialLoad = setTimeout(() => {
      void reloadPreferences().catch(error => console.warn('Impossibile caricare le preferenze UI', error));
    }, 0);
    return () => clearTimeout(initialLoad);
  }, [reloadPreferences]);

  const setSegmentedBackground = useCallback((next: boolean) => {
    setState(next);
    saveSegmentedBackground(next).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
  }, []);

  const setPinAllOption = useCallback((next: boolean) => {
    setPinAllState(next);
    savePinAllOption(next).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
  }, []);

  const setPinned = useCallback((id: string, next: boolean) => {
    setPinnedFilters(prev => {
      const updated = { ...prev, [id]: next };
      savePinnedFilters(updated).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
      return updated;
    });
  }, []);

  const setRecipeCardSize = useCallback((next: RecipeCardSize) => {
    setRecipeCardSizeState(next);
    saveRecipeCardSize(next).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
  }, []);

  const setKeepScreenAwakeInRecipe = useCallback((next: boolean) => {
    setKeepScreenAwakeInRecipeState(next);
    saveKeepScreenAwakeInRecipe(next).catch(e => console.warn('Impossibile salvare la preferenza schermo acceso', e));
  }, []);

  const setTabVisible = useCallback((tab: HideableTab, next: boolean) => {
    setVisibleTabs(prev => {
      const updated = { ...prev, [tab]: next };
      saveVisibleTabs(updated).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
      return updated;
    });
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setDismissedNotices(previous => {
      if (previous.includes(id)) return previous;
      const next = [...previous, id];
      saveDismissedNotices(next).catch(e => console.warn('Impossibile salvare gli avvisi nascosti', e));
      return next;
    });
  }, []);

  const resetDismissedNotices = useCallback(() => {
    setDismissedNotices([]);
    setDismissedNoticesResetVersion(version => version + 1);
    saveDismissedNotices([]).catch(e => console.warn('Impossibile ripristinare gli avvisi nascosti', e));
  }, []);

  const setPlannerLowStockWarnings = useCallback((next: boolean) => {
    setPlannerLowStockWarningsState(next);
    savePlannerLowStockWarnings(next).catch(e => console.warn('Impossibile salvare la preferenza spesa e dispensa', e));
  }, []);

  const setShowShoppingDepartmentFilter = useCallback((next: boolean) => {
    setShowShoppingDepartmentFilterState(next);
    saveShowShoppingDepartmentFilter(next).catch(e => console.warn('Impossibile salvare la preferenza per il filtro reparti', e));
  }, []);

  const setShowFrequentProducts = useCallback((next: boolean) => {
    setShowFrequentProductsState(next);
    saveShowFrequentProducts(next).catch(e => console.warn('Impossibile salvare la preferenza dei suggerimenti frequenti', e));
  }, []);

  const setPantryStapleIngredientIds = useCallback((ingredientIds: string[]) => {
    setPantryStapleIngredientIdsState(ingredientIds);
    savePantryStapleIngredientIds(ingredientIds).catch(e => console.warn('Impossibile salvare le preferenze svuotafrigo', e));
  }, []);

  const value = useMemo(
    () => ({ segmentedBackground, setSegmentedBackground, pinAllOption, setPinAllOption, pinnedFilters, setPinned, visibleTabs, setTabVisible, recipeCardSize, setRecipeCardSize, keepScreenAwakeInRecipe, setKeepScreenAwakeInRecipe, dismissedNotices, dismissedNoticesReady, dismissedNoticesResetVersion, dismissNotice, resetDismissedNotices, plannerLowStockWarnings, setPlannerLowStockWarnings, showShoppingDepartmentFilter, setShowShoppingDepartmentFilter, showFrequentProducts, setShowFrequentProducts, pantryStapleIngredientIds, pantryStapleIngredientIdsReady, setPantryStapleIngredientIds, reloadPreferences }),
    [segmentedBackground, setSegmentedBackground, pinAllOption, setPinAllOption, pinnedFilters, setPinned, visibleTabs, setTabVisible, recipeCardSize, setRecipeCardSize, keepScreenAwakeInRecipe, setKeepScreenAwakeInRecipe, dismissedNotices, dismissedNoticesReady, dismissedNoticesResetVersion, dismissNotice, resetDismissedNotices, plannerLowStockWarnings, setPlannerLowStockWarnings, showShoppingDepartmentFilter, setShowShoppingDepartmentFilter, showFrequentProducts, setShowFrequentProducts, pantryStapleIngredientIds, pantryStapleIngredientIdsReady, setPantryStapleIngredientIds, reloadPreferences],
  );
  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences(): UiPreferencesValue {
  return useContext(UiPreferencesContext);
}
