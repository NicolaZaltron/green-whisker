import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getIngredientsCacheVersion, listIngredients } from '../db/ingredientsDb';
import { listReadyMeals } from '../db/readyMealsDb';
import { getAllNonFoodProducts } from '../services/nonFoodService';
import { pluralIngredientName } from '../utils/ingredientNames';
import { classifyShoppingDepartment } from '../utils/shoppingClassifier';
import { toSelectableUnit } from '../constants/shoppingUnits';
import type { ShoppingDepartment } from '../constants/shoppingDepartments';
import { scheduleIdle, yieldToEventLoop } from '../utils/idle';
import { logPerformanceEvent, startPerformanceSpan } from '../utils/performanceLogging';

export interface CatalogSuggestion {
  name: string;
  kind: 'ingredient' | 'ready' | 'non_food';
  department: ShoppingDepartment;
  unit: string;
  defaultAmount: number;
}

const MAX_SUGGESTIONS = 10;
const SEARCH_DEBOUNCE_MS = 60;

interface SearchResult {
  query: string;
  catalog: CatalogSuggestion[] | null;
  items: CatalogSuggestion[];
}

interface UseShoppingCatalogOptions {
  input: string;
  pageLoading: boolean;
  screenMountedAtRef: { current: number | null };
}

export function useShoppingCatalog({ input, pageLoading, screenMountedAtRef }: UseShoppingCatalogOptions) {
  const { t } = useTranslation();
  const query = input.trim().toLowerCase();
  const [catalog, setCatalog] = useState<CatalogSuggestion[]>([]);
  const catalogRef = useRef<CatalogSuggestion[]>([]);
  const [result, setResult] = useState<SearchResult>({ query: '', catalog: null, items: [] });
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const catalogReadyRef = useRef(false);
  const catalogLoadingRef = useRef<Promise<void> | null>(null);
  const catalogKeyRef = useRef<{ version: number; readyKey: string; nonFoodCount: number } | null>(null);
  const preloadCancelRef = useRef<(() => void) | null>(null);
  const screenFocusedRef = useRef(false);
  const queryChangedAtRef = useRef<number | null>(null);
  const searchSequenceRef = useRef(0);

  const findSuggestions = useCallback(async (source: CatalogSuggestion[], searchQuery: string) => {
    const startsWith: CatalogSuggestion[] = [];
    const contains: CatalogSuggestion[] = [];

    for (let index = 0; index < source.length; index++) {
      const entry = source[index];
      const name = entry.name.toLowerCase();
      if (name.startsWith(searchQuery)) {
        startsWith.push(entry);
        // The catalog is sorted, so later prefix matches cannot outrank these results.
        if (startsWith.length === MAX_SUGGESTIONS) {
          return { items: startsWith, scannedCount: index + 1, stoppedAtLimit: true };
        }
        contains.length = Math.min(contains.length, MAX_SUGGESTIONS - startsWith.length);
      } else if (contains.length < MAX_SUGGESTIONS - startsWith.length && name.includes(searchQuery)) {
        contains.push(entry);
      }

      if ((index + 1) % 100 === 0) await yieldToEventLoop();
    }

    return { items: [...startsWith, ...contains], scannedCount: source.length, stoppedAtLimit: false };
  }, []);

  const loadCatalog = useCallback((triggeredAt?: number, source = 'unspecified') => {
    if (catalogLoadingRef.current) {
      logPerformanceEvent('shopping', 'catalog_load_joined_existing', {
        source,
        triggerToJoinMs: triggeredAt === undefined ? null : Date.now() - triggeredAt,
      });
      return catalogLoadingRef.current;
    }

    const span = startPerformanceSpan('shopping', 'load_suggestions_catalog', {
      source,
      triggerToLoadStartMs: triggeredAt === undefined ? null : Date.now() - triggeredAt,
    });
    setCatalogLoading(true);
    const promise = (async () => {
      const version = getIngredientsCacheVersion();
      const readyStartedAt = Date.now();
      const readyMeals = await listReadyMeals();
      span.mark('ready_meals_loaded', { durationMs: Date.now() - readyStartedAt, count: readyMeals.length });
      const readyKey = readyMeals.map(meal => meal.name).join('\n');
      const nonFoodStartedAt = Date.now();
      const nonFood = await getAllNonFoodProducts();
      span.mark('non_food_loaded', { durationMs: Date.now() - nonFoodStartedAt, count: nonFood.length });
      const loaded = catalogKeyRef.current;

      if (loaded && loaded.version === version && loaded.readyKey === readyKey && loaded.nonFoodCount === nonFood.length) {
        span.finish({
          cacheHit: true,
          ingredientCacheVersion: version,
          ingredientCount: catalogRef.current.length,
          readyMealCount: readyMeals.length,
          nonFoodCount: nonFood.length,
        });
        return;
      }

      const ingredientsStartedAt = Date.now();
      const ingredients = await listIngredients();
      span.mark('ingredients_loaded', { durationMs: Date.now() - ingredientsStartedAt, count: ingredients.length });
      const buildStartedAt = Date.now();
      const byName = new Map<string, CatalogSuggestion>();
      const chunkSize = 50;
      let ingredientYieldCount = 0;
      let ingredientYieldDurationMs = 0;

      for (let index = 0; index < ingredients.length; index++) {
        const ingredient = ingredients[index];
        const displayName = pluralIngredientName(ingredient.id, 2, undefined, t) ?? ingredient.name;
        byName.set(displayName, {
          name: displayName,
          kind: 'ingredient',
          department: classifyShoppingDepartment(displayName),
          unit: toSelectableUnit(ingredient.purchase_unit || ingredient.default_unit),
          defaultAmount: ingredient.purchase_amount ?? 1,
        });
        if ((index + 1) % chunkSize === 0) {
          const yieldStartedAt = Date.now();
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          ingredientYieldCount++;
          ingredientYieldDurationMs += Date.now() - yieldStartedAt;
        }
      }

      span.mark('ingredient_suggestions_built', {
        durationMs: Date.now() - buildStartedAt,
        ingredientCount: ingredients.length,
        yieldCount: ingredientYieldCount,
        yieldDurationMs: ingredientYieldDurationMs,
      });
      const extraOptionsStartedAt = Date.now();
      for (const meal of readyMeals) {
        if (!byName.has(meal.name)) byName.set(meal.name, {
          name: meal.name,
          kind: 'ready',
          department: classifyShoppingDepartment(meal.name),
          unit: 'confezione',
          defaultAmount: 1,
        });
      }
      for (const product of nonFood) {
        if (!byName.has(product.name)) byName.set(product.name, {
          name: product.name,
          kind: 'non_food',
          department: product.department,
          unit: toSelectableUnit(product.default_unit),
          defaultAmount: product.default_amount ?? 1,
        });
      }
      span.mark('ready_and_non_food_suggestions_added', {
        durationMs: Date.now() - extraOptionsStartedAt,
        readyMealCount: readyMeals.length,
        nonFoodCount: nonFood.length,
        combinedCount: byName.size,
      });
      const finalYieldStartedAt = Date.now();
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      span.mark('final_catalog_yield_complete', { durationMs: Date.now() - finalYieldStartedAt });
      const sortStartedAt = Date.now();
      const italianCollator = new Intl.Collator('it');
      const sortedCatalog = [...byName.values()].sort((a, b) => italianCollator.compare(a.name, b.name));
      span.mark('catalog_sorted', { durationMs: Date.now() - sortStartedAt, suggestionCount: sortedCatalog.length });
      catalogRef.current = sortedCatalog;
      setCatalog(sortedCatalog);
      catalogKeyRef.current = { version, readyKey, nonFoodCount: nonFood.length };
      span.mark('catalog_built_and_sorted', { durationMs: Date.now() - buildStartedAt, suggestionCount: sortedCatalog.length });
      span.finish({
        cacheHit: false,
        ingredientCacheVersion: version,
        ingredientCount: ingredients.length,
        readyMealCount: readyMeals.length,
        nonFoodCount: nonFood.length,
        suggestionCount: sortedCatalog.length,
      });
    })().catch(error => {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      console.warn('Caricamento suggerimenti spesa non riuscito', error);
    }).finally(() => {
      catalogLoadingRef.current = null;
      catalogReadyRef.current = true;
      setCatalogReady(true);
      setCatalogLoading(false);
    });
    catalogLoadingRef.current = promise;
    return promise;
  }, [t]);

  const cancelPreload = useCallback((focusId?: number) => {
    if (!preloadCancelRef.current) return;
    preloadCancelRef.current();
    preloadCancelRef.current = null;
    logPerformanceEvent('shopping', 'suggestion_catalog_preload_cancelled_on_blur', { focusId });
  }, []);

  const setScreenFocused = useCallback((focused: boolean, focusId?: number) => {
    screenFocusedRef.current = focused;
    if (!focused) cancelPreload(focusId);
  }, [cancelPreload]);

  const schedulePreload = useCallback(() => {
    if (!screenFocusedRef.current || catalogReadyRef.current || catalogLoadingRef.current || preloadCancelRef.current) return;
    const scheduledAt = Date.now();
    logPerformanceEvent('shopping', 'suggestion_catalog_preload_scheduled', {});
    preloadCancelRef.current = scheduleIdle(() => {
      preloadCancelRef.current = null;
      const startedAt = Date.now();
      logPerformanceEvent('shopping', 'suggestion_catalog_preload_started', { scheduledToStartMs: startedAt - scheduledAt });
      void loadCatalog(startedAt, 'shopping_screen_idle_preload');
    });
  }, [loadCatalog]);

  const handleInputFocus = useCallback(() => {
    const focusedAt = Date.now();
    logPerformanceEvent('shopping', 'suggestion_input_focused', {
      sinceScreenMountMs: screenMountedAtRef.current === null ? null : focusedAt - screenMountedAtRef.current,
    });
    void loadCatalog(focusedAt, 'search_input_focus');
  }, [loadCatalog, screenMountedAtRef]);

  const markQueryChanged = useCallback(() => {
    queryChangedAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    if (!pageLoading) schedulePreload();
  }, [pageLoading, schedulePreload]);

  useEffect(() => {
    if (!query || !catalogReady || catalogLoading) return;
    let cancelled = false;
    let scanStarted = false;
    let scanFinished = false;
    const searchId = ++searchSequenceRef.current;
    const inputChangedAt = queryChangedAtRef.current ?? Date.now();
    const span = startPerformanceSpan('shopping', 'search_suggestions', {
      searchId,
      queryLength: query.length,
      catalogCount: catalog.length,
      inputToEffectMs: Date.now() - inputChangedAt,
    });
    const debounceScheduledAt = Date.now();
    const timeout = setTimeout(() => {
      scanStarted = true;
      span.mark('debounce_finished_scan_started', {
        configuredDebounceMs: SEARCH_DEBOUNCE_MS,
        actualDebounceMs: Date.now() - debounceScheduledAt,
        inputToScanMs: Date.now() - inputChangedAt,
      });
      void findSuggestions(catalog, query)
        .then(searchResult => {
          if (!cancelled) setResult({ query, catalog, items: searchResult.items });
          scanFinished = true;
          span.finish({
            ok: true,
            cancelled,
            scannedCount: searchResult.scannedCount,
            stoppedAtLimit: searchResult.stoppedAtLimit,
            resultCount: searchResult.items.length,
          });
        })
        .catch(error => {
          console.warn('Ricerca suggerimenti spesa non riuscita', error);
          if (!cancelled) setResult({ query, catalog, items: [] });
          scanFinished = true;
          span.finish({ ok: false, cancelled, error: error instanceof Error ? error.message : String(error) });
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      if (!scanStarted) span.finish({ cancelledBeforeScan: true, inputToCancelMs: Date.now() - inputChangedAt });
      else if (!scanFinished) logPerformanceEvent('shopping', 'search_superseded_while_scanning', { searchId });
    };
  }, [query, catalog, catalogReady, catalogLoading, findSuggestions]);

  const hasCurrentResult = result.query === query && result.catalog === catalog;
  const suggestions = hasCurrentResult ? result.items : [];
  const suggestionsLoading = Boolean(query) && (!catalogReady || catalogLoading || !hasCurrentResult);

  return {
    query,
    catalogReady,
    catalogLoading,
    suggestions,
    suggestionsLoading,
    handleInputFocus,
    markQueryChanged,
    schedulePreload,
    setScreenFocused,
    cancelPreload,
  };
}
