import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadPinAllOption, loadPinnedFilters, loadRecipeCardSize, loadSegmentedBackground, loadVisibleTabs, savePinAllOption, savePinnedFilters, saveRecipeCardSize, saveSegmentedBackground, saveVisibleTabs } from '../services/preferencesService';
import { DEFAULT_RECIPE_CARD_SIZE, type RecipeCardSize } from '../utils/recipeCardSize';
import type { PinnedFilters } from '../utils/pinnedFilters';
import { DEFAULT_VISIBLE_TABS, type HideableTab, type VisibleTabs } from '../utils/visibleTabs';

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
  /** Re-reads the pins and the visible tabs from storage (after a backup restore) */
  reloadPins: () => void;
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
  reloadPins: () => {},
};

const UiPreferencesContext = createContext<UiPreferencesValue>(DEFAULT_VALUE);

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [segmentedBackground, setState] = useState(true);
  const [pinAllOption, setPinAllState] = useState(true);
  const [pinnedFilters, setPinnedFilters] = useState<PinnedFilters>({});
  const [visibleTabs, setVisibleTabs] = useState<VisibleTabs>(DEFAULT_VISIBLE_TABS);
  const [recipeCardSize, setRecipeCardSizeState] = useState<RecipeCardSize>(DEFAULT_RECIPE_CARD_SIZE);

  const reloadPins = useCallback(() => {
    loadPinnedFilters().then(setPinnedFilters);
    loadPinAllOption().then(setPinAllState);
    loadVisibleTabs().then(setVisibleTabs);
    loadSegmentedBackground().then(setState);
    loadRecipeCardSize().then(setRecipeCardSizeState);
  }, []);

  useEffect(() => {
    loadSegmentedBackground().then(setState);
    loadRecipeCardSize().then(setRecipeCardSizeState);
    reloadPins();
  }, [reloadPins]);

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

  const setTabVisible = useCallback((tab: HideableTab, next: boolean) => {
    setVisibleTabs(prev => {
      const updated = { ...prev, [tab]: next };
      saveVisibleTabs(updated).catch(e => console.warn('Impossibile salvare la preferenza UI', e));
      return updated;
    });
  }, []);

  const value = useMemo(
    () => ({ segmentedBackground, setSegmentedBackground, pinAllOption, setPinAllOption, pinnedFilters, setPinned, visibleTabs, setTabVisible, recipeCardSize, setRecipeCardSize, reloadPins }),
    [segmentedBackground, setSegmentedBackground, pinAllOption, setPinAllOption, pinnedFilters, setPinned, visibleTabs, setTabVisible, recipeCardSize, setRecipeCardSize, reloadPins],
  );
  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences(): UiPreferencesValue {
  return useContext(UiPreferencesContext);
}
