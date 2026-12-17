import { AppIcon } from '../../components/ui/AppIcon';
import { useState, useMemo, useEffect, useCallback, useDeferredValue } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetModal } from '../../components/SheetModal';

import { Recipe, RecipeSummary, RecipeOrigin } from '../../types/recipe';
import { RecipeList } from '../../components/RecipeList';
import { RecipeModal } from '../../components/RecipeModal';
import { PantryView } from '../../components/PantryView';
import { MagicRecipeImporterModal, ReviewRequest } from '../../components/MagicRecipeImporterModal';
import { HeaderMenu } from '../../components/HeaderMenu';
import { useCatalogVersion } from '../../hooks/useCatalog';
import { catalogRecipes, catalogVariants, refreshCatalog } from '../../services/recipeCatalog';
import { DietFilter, VariantDiet, availableVariantDiets, matchesDiet } from '../../services/catalogFormat';
import { generateVariant, saveVariant, deleteVariant } from '../../services/variantService';
import { useResponsiveDimensions } from '../../hooks/useResponsiveDimensions';
import { useDebounce } from '../../hooks/useDebounce';
import { searchRecipes, AdvancedFilterOptions } from '../../services/searchService';
import { DEFAULT_RECIPE_SORT, sortRecipes, type RecipeSort } from '../../utils/recipeSort';
import { useFavorites } from '../../context/FavoritesContext';
import { useTranslation } from 'react-i18next';
import { useShareIntentContext } from 'expo-share-intent';
import { useUiPreferences } from '../../context/UiPreferencesContext';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { SearchBar } from '../../components/ui/SearchBar';
import { CircleButton } from '../../components/ui/CircleButton';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { elevation, radius, space, text, icon } from '../../theme/tokens';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { FilterControl } from '../../components/ui/FilterControl';
import { ALL_OPTION, createFilterDefs, subcategoriesOfCategories, type FilterDef } from '../../constants/filters';
import { useHorizontalViewSwipe } from '../../hooks/useHorizontalViewSwipe';

// Options of the advanced filters (value null = no filter)
const MAX_TIME_OPTIONS = [{ value: null }, { value: 20 }, { value: 35 }, { value: 50 }] as const;
// Known error codes from the variant service, mapped to translation keys
const VARIANT_ERROR_KEYS: Record<string, string> = {
  recipe_not_found: 'variants.recipeNotFound',
  ai_high_demand: 'recipeImporter.aiHighDemand',
};
// AI service unavailable (HTTP 503 in the error message)
const isServiceUnavailable = (message?: string) => !!message && /\b503\b/.test(message);
const ORIGIN_OPTIONS: { labelKey: string; value: RecipeOrigin }[] = [
  { labelKey: 'explore.advanced.originOptions.ai', value: 'ai' },
  { labelKey: 'explore.advanced.originOptions.ai_variant', value: 'ai_variant' },
  { labelKey: 'explore.advanced.originOptions.file', value: 'file' },
  { labelKey: 'explore.advanced.originOptions.bundled', value: 'bundled' },
];

export default function ExploreScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const { width } = useResponsiveDimensions();
  const insets = useSafeAreaInsets();
  // The button sits above the navigation bar (height 64, distance from the bottom, margin)
  const fabBottom = Math.max(insets.bottom, 8) + 12 + 64 + 12;
  // The FAB sits in the centered 1200px container: 16px from the edge, like the navbar (see _layout.tsx)
  const fabRight = 16;
  const { isFavorite, toggleFavorite } = useFavorites();
  const [viewMode, setViewMode] = useState<'catalog' | 'pantry'>('catalog');
  const swipeToPantry = useCallback(() => setViewMode('pantry'), []);
  const swipeToCatalog = useCallback(() => setViewMode('catalog'), []);
  const swipeHandlers = useHorizontalViewSwipe(swipeToPantry, swipeToCatalog);
  const [searchQuery, setSearchQuery] = useState('');
  const { pinnedFilters, setPinned } = useUiPreferences();
  const [selectedCategory, setSelectedCategory] = useState<string[]>([]);
  const [selectedSubCategory, setSelectedSubCategory] = useState<string[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeSummary | null>(null);
  const [showMagicImporter, setShowMagicImporter] = useState(false);
  // Link received from Android sharing, passed to the importer
  const [sharedUrl, setSharedUrl] = useState<string | undefined>(undefined);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [reviewRequest, setReviewRequest] = useState<ReviewRequest | null>(null);
  const [variantBusy, setVariantBusy] = useState(false);
  // Variant being generated: the button in the card shows the spinner
  const [variantError, setVariantError] = useState<string | null>(null);
  const [generating, setGenerating] = useState<{ baseId: string; diet: VariantDiet } | null>(null);
  const [dietFilter, setDietFilter] = useState<DietFilter[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [originFilter, setOriginFilter] = useState<RecipeOrigin[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [seasonFilter, setSeasonFilter] = useState<string[]>([]);
  const [mealSlotFilter, setMealSlotFilter] = useState<('pranzo_cena' | 'colazione' | 'spuntino')[]>([]);
  // The catalog is shared with the other screens: its version changes on every modification
  const catalogVersion = useCatalogVersion();

  // Text or JSON file shared from other apps: opens the importer or RestoreModal directly
  const { shareIntent, resetShareIntent } = useShareIntentContext();
  const sharedText = shareIntent?.text ?? null;
  // Already processed: avoids reopening the same share
  const [handledShareText, setHandledShareText] = useState<string | null>(null);
  if (sharedText && sharedText !== handledShareText) {
    setHandledShareText(sharedText);
    const match = sharedText.match(/https?:\/\/[^\s]+/);
    if (match) {
      setSharedUrl(match[0]);
      setShowMagicImporter(true);
    }
  }
  useEffect(() => {
    // Reset to avoid handling the same share twice
    if (sharedText) resetShareIntent();
  }, [sharedText, resetShareIntent]);

  // Variants grouped by original recipe, and diets available for the card
  const variantsByBase = useMemo(() => {
    const map = new Map<string, RecipeSummary[]>();
    catalogVariants.forEach(v => {
      const list = map.get(v.variant_of!) ?? [];
      list.push(v);
      map.set(v.variant_of!, list);
    });
    return map;
  // catalogVersion: the catalog is updated in place, the dependency forces recomputation
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogVersion]);


  // Origins shown in the filter: only those present in the catalog
  const availableOrigins = useMemo(() => {
    const present = new Set(catalogRecipes.map(r => r.origin ?? 'file'));
    return ORIGIN_OPTIONS.filter(o => present.has(o.value));
  // catalogVersion: the catalog is updated in place, the dependency forces recomputation
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogVersion]);

  // Sources shown in the filter: unique non-empty sources present in the catalog
  const availableSources = useMemo(() => {
    const present = new Set<string>();
    for (const r of catalogRecipes) {
      const src = typeof r.source === 'string' ? r.source.trim() : '';
      if (src) present.add(src);
    }
    return Array.from(present).sort((a, b) => a.localeCompare(b));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogVersion]);

  // Advanced Filters State
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [recipeSort, setRecipeSort] = useState<RecipeSort>(DEFAULT_RECIPE_SORT);
  const [filters, setFilters] = useState<AdvancedFilterOptions>({
    maxMinutes: null,
    difficolta: [],
    tag: [],
  });

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.maxMinutes) count++;
    if (filters.difficolta?.length) count++;
    if (filters.tag?.length) count++;
    if (selectedCategory.length) count++;
    if (selectedSubCategory.length) count++;
    if (dietFilter.length) count++;
    if (originFilter.length) count++;
    if (sourceFilter.length) count++;
    if (seasonFilter.length) count++;
    if (mealSlotFilter.length) count++;
    if (favoritesOnly) count++;
    return count;
  }, [filters, selectedCategory, selectedSubCategory, dietFilter, originFilter, sourceFilter, seasonFilter, mealSlotFilter, favoritesOnly]);

  const handleResetFilters = () => {
    setFilters({
      maxMinutes: null,
      difficolta: [],
      tag: [],
    });
    setSelectedCategory([]);
    setSelectedSubCategory([]);
    setDietFilter([]);
    setOriginFilter([]);
    setSourceFilter([]);
    setSeasonFilter([]);
    setMealSlotFilter([]);
    setFavoritesOnly(false);
  };

  const handleSelectCategory = (categories: string[]) => {
    setSelectedCategory(categories);
    const availableSubcategories = new Set(subcategoriesOfCategories(categories).filter(key => key !== ALL_OPTION));
    setSelectedSubCategory(current => current.filter(key => availableSubcategories.has(key)));
  };

  // Single filter config: modal sections and pinned home bars come from it
  const filterDefs = useMemo(() => createFilterDefs({
    selectedCategory,
    selectedSubCategory,
    dietFilter,
    mealSlotFilter,
    favoritesFilter: favoritesOnly ? 'favorites' : ALL_OPTION,
    maxMinutesFilter: filters.maxMinutes === null ? ALL_OPTION : String(filters.maxMinutes),
    difficultyFilter: Array.isArray(filters.difficolta) ? filters.difficolta : filters.difficolta ? [filters.difficolta] : [],
    originFilter,
    originOptions: availableOrigins.map(opt => ({ key: opt.value, label: t(opt.labelKey) })),
    sourceFilter,
    sourceOptions: availableSources.map(src => ({ key: src, label: src })),
    seasonFilter,
    featuresFilter: Array.isArray(filters.tag) ? filters.tag : filters.tag ? [filters.tag] : [],
    onSelectCategory: handleSelectCategory,
    onSelectSubCategory: setSelectedSubCategory,
    onSelectDiet: keys => setDietFilter(keys as DietFilter[]),
    onSelectMealSlot: keys => setMealSlotFilter(keys as typeof mealSlotFilter),
    onSelectFavorites: key => setFavoritesOnly(key === 'favorites'),
    onSelectMaxMinutes: key => setFilters(prev => ({ ...prev, maxMinutes: MAX_TIME_OPTIONS.find(o => String(o.value ?? ALL_OPTION) === key)?.value ?? null })),
    onSelectDifficulty: keys => setFilters(prev => ({ ...prev, difficolta: keys as ('Facile' | 'Media' | 'Difficile')[] })),
    onSelectOrigin: keys => setOriginFilter(keys as RecipeOrigin[]),
    onSelectSource: setSourceFilter,
    onSelectSeason: setSeasonFilter,
    onSelectFeatures: keys => setFilters(prev => ({ ...prev, tag: keys })),
  }, t), [selectedCategory, selectedSubCategory, dietFilter, mealSlotFilter, favoritesOnly, filters.maxMinutes, filters.difficolta, originFilter, availableOrigins, sourceFilter, availableSources, seasonFilter, filters.tag, t]);
  const filterDef = (id: string) => filterDefs.find(def => def.id === id)!;

  const renderFilter = (def: FilterDef, mode: 'section' | 'bar') => {
    const shared = {
      mode,
      title: t(def.titleKey),
      icon: def.icon,
      options: def.options,
      accessibilityLabel: t(mode === 'bar' ? def.barLabelKey : def.titleKey),
      pinKey: def.pinnable ? def.id : undefined,
      pinned: !!pinnedFilters[def.id],
      onTogglePin: def.pinnable ? (id: string) => setPinned(id, !pinnedFilters[id]) : undefined,
      pinAccessibilityLabel: def.pinLabelKey && def.unpinLabelKey ? t(pinnedFilters[def.id] ? def.unpinLabelKey : def.pinLabelKey) : undefined,
    };
    return <FilterControl {...shared} multiple={def.multiple} value={def.value} onChange={def.onChange} />;
  };

  // Wait until typing pauses before running the catalog search on mobile.
  const debouncedQuery = useDebounce(searchQuery, 500);

  const activeFavoriteFilter = favoritesOnly ? isFavorite : null;

  // Defer the inputs, not only the rendered list: Fuse and the filters themselves run over the catalog.
  const recipeFilterRequest = useMemo(() => ({
    query: debouncedQuery,
    category: selectedCategory,
    subcategory: selectedSubCategory,
    filters,
    dietFilter,
    originFilter,
    sourceFilter,
    seasonFilter,
    mealSlotFilter,
    catalogVersion,
    variantsByBase,
    recipeSort,
    favoritesOnly,
    isFavorite: activeFavoriteFilter,
  }), [
    debouncedQuery,
    selectedCategory,
    selectedSubCategory,
    filters,
    dietFilter,
    originFilter,
    sourceFilter,
    seasonFilter,
    mealSlotFilter,
    catalogVersion,
    variantsByBase,
    recipeSort,
    favoritesOnly,
    activeFavoriteFilter,
  ]);
  const deferredFilterRequest = useDeferredValue(recipeFilterRequest);

  const filteredRecipes = useMemo(() => {
    const {
      query,
      category,
      subcategory,
      filters: requestedFilters,
      dietFilter: requestedDiet,
      originFilter: requestedOrigin,
      sourceFilter: requestedSource,
      seasonFilter: requestedSeason,
      mealSlotFilter: requestedMealSlot,
      variantsByBase: requestedVariants,
      recipeSort: requestedSort,
      favoritesOnly: requestedFavoritesOnly,
      isFavorite: checkFavorite,
    } = deferredFilterRequest;
    const combinedFilters: AdvancedFilterOptions = {
      ...requestedFilters,
      sottocategoria: subcategory.length > 0 ? subcategory : null,
      mealSlot: requestedMealSlot.length > 0 ? requestedMealSlot as AdvancedFilterOptions['mealSlot'] : null,
    };
    const matched = searchRecipes(query, category, combinedFilters)
      .filter(r => requestedOrigin.length === 0 || requestedOrigin.includes(r.origin ?? 'file'))
      .filter(r => requestedSource.length === 0 || requestedSource.includes(r.source))
      .filter(r => requestedSeason.length === 0 || (Array.isArray(r.seasons) && r.seasons.some(season => requestedSeason.includes(season))))
      .filter(r => matchesDiet(r, requestedVariants.get(r.id) ?? [], requestedDiet))
      .filter(r => !requestedFavoritesOnly || Boolean(checkFavorite?.(r.id)));
    // While searching the results keep the relevance order; otherwise the chosen order applies
    return query.trim() ? matched : sortRecipes(matched, requestedSort);
  }, [deferredFilterRequest]);

  // Filtering and rendering update at lower priority, so selectors remain responsive on large catalogs.
  const deferredRecipes = filteredRecipes;
  const listLoading = searchQuery !== debouncedQuery || deferredFilterRequest !== recipeFilterRequest;

  // Responsive column count calculation
  const numColumns = useMemo(() => {
    if (width >= 1024) return 3;
    if (width >= 600) return 2;
    return 1;
  }, [width]);

  // Variant diets per recipe: stable arrays, so memoized cards do not re-render
  const variantDietsById = useMemo(() => {
    const map = new Map<string, VariantDiet[]>();
    variantsByBase.forEach((list, id) => map.set(id, list.map(v => v.diet as VariantDiet)));
    return map;
  }, [variantsByBase]);

  const handleSelectRecipe = useCallback((recipe: RecipeSummary) => setSelectedRecipe(recipe), []);

  // Review of a generated variant: the form is the importer's. Confirming or discarding
  // moves on to `next`, i.e. the next variant or the original's card.
  const openVariantReview = (source: RecipeSummary, diet: VariantDiet, generated: Recipe, rest: VariantDiet[]) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      action();
    };
    const next = () => (rest.length > 0 ? runVariantQueue(source, rest) : setSelectedRecipe(source));

    setSelectedRecipe(null);
    setEditingRecipe(null);
    setReviewRequest({
      recipe: generated,
      title: diet === 'vegan' ? t('variants.reviewVegan') : t('variants.reviewVegetarian'),
      onConfirm: async (variant, choices) => {
        if (settled) return;
        await saveVariant(variant, choices);
        finish(() => {
          setReviewRequest(null);
          next();
        });
      },
      onDiscard: () => finish(() => {
        setReviewRequest(null);
        next();
      }),
      onRetry: async instructions => {
        openVariantReview(source, diet, await generateVariant(source, diet, instructions), rest);
      },
    });
    setShowMagicImporter(true);
  };

  // Generates the requested variants one at a time, each one under review
  const runVariantQueue = (source: RecipeSummary, diets: VariantDiet[]) => {
    const [diet, ...rest] = diets;
    if (!diet) {
      setSelectedRecipe(source);
      return;
    }
    setVariantBusy(true);
    setVariantError(null);
    setGenerating({ baseId: source.id, diet });
    generateVariant(source, diet)
      .then(generated => openVariantReview(source, diet, generated, rest))
      .catch((e: any) => {
        // Shown inside the recipe modal: a native Alert would stay hidden behind it
        const errorKey = isServiceUnavailable(e.message) ? 'variants.serviceUnavailable' : VARIANT_ERROR_KEYS[e.message];
        setVariantError(errorKey ? t(errorKey) : e.message || t('variants.generationError'));
        runVariantQueue(source, rest);
      })
      .finally(() => {
        setVariantBusy(false);
        setGenerating(null);
      });
  };

  // After saving the original: generates the chosen variants that do not exist yet
  const handleRecipeSaved = (newRecipe: RecipeSummary, variantDiets: VariantDiet[] = []) => {
    const missing = availableVariantDiets(newRecipe, catalogVariants).filter(d => variantDiets.includes(d));
    if (missing.length === 0) {
      setSelectedRecipe(newRecipe);
      return;
    }
    runVariantQueue(newRecipe, missing);
  };

  // Generates a variant from the card: same review, no queue
  const handleGenerateVariant = (source: RecipeSummary, diet: VariantDiet) => {
    runVariantQueue(source, [diet]);
  };

  const handleRegenerateVariant = async (variant: RecipeSummary) => {
    const source = catalogRecipes.find(r => r.id === variant.variant_of);
    if (!source || !variant.diet || variant.diet === 'omnivore') return;
    handleGenerateVariant(source, variant.diet);
  };

  const handleDeleteVariant = (variant: RecipeSummary) => {
    const source = catalogRecipes.find(r => r.id === variant.variant_of);
    Alert.alert(t('variants.deleteTitle'), t('variants.deleteBody', { title: variant.title }), [
      { text: t('variants.cancel'), style: 'cancel' },
      {
        text: t('variants.delete'),
        style: 'destructive',
        onPress: async () => {
          await deleteVariant(variant);
          setSelectedRecipe(source ?? null);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.mainWrapper}>
        <View style={styles.header}>
          {/* Mode Switcher: Catalog vs Fridge cleanout, with the settings button on its right */}
          <View style={styles.modeRow}>
            <View style={styles.modeToggle}>
              <SegmentedControl
                size="XL"
                iconSize={icon.lg}
                accessibilityLabel={t('explore.viewModes.label')}
                options={[
                  { key: 'catalog', label: t('explore.viewModes.recipes'), icon: 'book-open-variant-outline', iconActive: 'book-open-variant-outline', iconFamily: 'materialCommunity' },
                  { key: 'pantry', label: t('explore.viewModes.pantry'), icon: 'fridge-outline', iconActive: 'fridge', iconFamily: 'materialCommunity' },
                ]}
                value={viewMode}
                onChange={key => setViewMode(key as 'catalog' | 'pantry')}
              />
            </View>
            <HeaderMenu onRecipesChanged={refreshCatalog} />
          </View>
        </View>

          {viewMode === 'catalog' && (
            <View style={styles.searchRow}>
              <SearchBar
                style={styles.searchField}
                placeholder={t('explore.searchPlaceholder')}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />

              {activeFiltersCount > 0 && (
                <Button
                  variant="danger"
                  size="M"
                  icon="close"
                  label={t('explore.advanced.activeFilters', { count: activeFiltersCount })}
                  onPress={handleResetFilters}
                />
              )}

              <CircleButton
                icon="tune-variant"
                iconFamily="materialCommunity"
                variant={activeFiltersCount > 0 ? 'filled' : 'neutral'}
                onPress={() => setShowFilterSheet(true)}
                accessibilityLabel={t('explore.advanced.open')}
              />
            </View>
          )}

        <View style={styles.viewContent} {...swipeHandlers}>
        {viewMode === 'catalog' ? (
          <>
            {/* Pinned filter bars: category, subcategory, diet */}
            {filterDefs.filter(def => def.pinnable && pinnedFilters[def.id] && def.options.length > 0).map(def => (
              <View key={def.id} style={styles.subcategoriesSection}>
                {renderFilter(def, 'bar')}
              </View>
            ))}

            {/* Results Counter */}
            <View style={styles.counterRow}>
              <Text style={styles.counterText}>
                {t('explore.recipesFound', { count: filteredRecipes.length })}
              </Text>
            </View>

            {/* Recipes Grid */}
            <RecipeList
              recipes={deferredRecipes}
              loading={listLoading}
              numColumns={numColumns}
              variantDietsById={variantDietsById}
              isFavorite={isFavorite}
              onToggleFavorite={toggleFavorite}
              onSelect={handleSelectRecipe}
              emptyTitle={catalogRecipes.length === 0 ? t('explore.emptyCatalogTitle') : t('explore.noRecipesTitle')}
              emptySubtitle={catalogRecipes.length === 0 ? t('explore.emptyCatalogSub') : t('explore.noRecipesSub')}
            />
          </>
        ) : (
          <PantryView onSelectRecipe={setSelectedRecipe} />
        )}
        </View>

        {/* RecipeSummary Detail Modal */}
        <RecipeModal
          recipe={selectedRecipe}
          variants={selectedRecipe ? variantsByBase.get(selectedRecipe.id) ?? [] : []}
          visible={!!selectedRecipe}
          onClose={() => setSelectedRecipe(null)}
          onGenerateVariant={handleGenerateVariant}
          variantError={selectedRecipe ? variantError : null}
          onDismissVariantError={() => setVariantError(null)}
          generatingDiet={selectedRecipe && generating?.baseId === selectedRecipe.id ? generating.diet : null}
          onRegenerateVariant={handleRegenerateVariant}
          onDeleteVariant={handleDeleteVariant}
          onEdit={recipe => {
            setSelectedRecipe(null);
            setEditingRecipe(recipe);
            setShowMagicImporter(true);
          }}
        />

        {/* Advanced Filters Modal (Bottom Sheet) */}
        {/* Advanced filters: a sheet like the other ones (system bars, tap outside, scroll from anywhere) */}
        <SheetModal visible={showFilterSheet} onClose={() => setShowFilterSheet(false)} fullScreen>
          <View style={styles.filterBody}>
              <View style={styles.sheetHeader}>
                <View>
                  <Text style={styles.sheetTitle}>{t('explore.advanced.title')}</Text>
                  <Text style={styles.sheetSub}>{t('explore.advanced.subtitle')}</Text>
                </View>
                <CircleButton
                  variant="plain"
                  icon="close"
                  onPress={() => setShowFilterSheet(false)}
                  accessibilityLabel={t('common.close')}
                />
              </View>

              <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
                {/* Sort order of the lists */}
                <View style={styles.sheetSection}>
                  <View style={styles.sectionLabelRow}>
                    <AppIcon name="swap-vertical-outline" size={icon.sm} color={colors.primaryText} style={{ marginRight: space.sm }} />
                    <Text style={styles.sheetSectionTitle}>{t('explore.advanced.sortTitle')}</Text>
                  </View>
                  <View style={styles.sortSpacing}>
                    <SegmentedControl
                      accessibilityLabel={t('explore.advanced.sortTitle')}
                      options={[
                        { key: 'alpha', label: t('explore.advanced.sortAlpha') },
                        { key: 'created', label: t('explore.advanced.sortCreated') },
                        { key: 'updated', label: t('explore.advanced.sortUpdated') },
                        { key: 'random', label: t('explore.advanced.sortRandom') },
                      ]}
                      value={recipeSort.key}
                      onChange={key => setRecipeSort(prev => ({ ...prev, key: key as typeof prev.key }))}
                    />
                  </View>
                  {recipeSort.key !== 'random' && (
                    <SegmentedControl
                      accessibilityLabel={t('explore.advanced.sortTitle')}
                      options={[
                        { key: 'asc', label: t('explore.advanced.sortAsc') },
                        { key: 'desc', label: t('explore.advanced.sortDesc') },
                      ]}
                      value={recipeSort.direction}
                      onChange={direction => setRecipeSort(prev => ({ ...prev, direction: direction as typeof prev.direction }))}
                    />
                  )}
                </View>

                {/* Favorites only */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('favorites'), 'section')}</View>

                {/* Category and subcategory: same values as the bar above */}
                {['category', 'subcategory'].map(id => filterDef(id).options.length > 0 && (
                  <View key={id} style={styles.sheetSection}>{renderFilter(filterDef(id), 'section')}</View>
                ))}

                {/* Max Time */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('time'), 'section')}</View>

                {/* Difficulty */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('difficulty'), 'section')}</View>

                {/* Diet: includes recipes that have a compatible variant */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('diet'), 'section')}</View>

                {/* Meal Slot: colazione, pranzo/cena, spuntino */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('mealSlot'), 'section')}</View>

                {/* Origin: only if the catalog contains recipes from more than one origin */}
                {availableOrigins.length > 1 && filterDefs.some(def => def.id === 'origin') && (
                  <View style={styles.sheetSection}>{renderFilter(filterDef('origin'), 'section')}</View>
                )}

                {/* Source / Blog: only if the catalog contains recipes from more than one source */}
                {availableSources.length > 1 && filterDefs.some(def => def.id === 'source') && (
                  <View style={styles.sheetSection}>{renderFilter(filterDef('source'), 'section')}</View>
                )}

                {/* Seasonality */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('season'), 'section')}</View>

                {/* Features */}
                <View style={styles.sheetSection}>{renderFilter(filterDef('features'), 'section')}</View>
              </ScrollView>

              {/* Sheet Footer */}
              <View style={styles.sheetFooter}>
                {activeFiltersCount > 0 ? (
                  <Button
                    variant="ghost"
                    icon="refresh-outline"
                    label={t('explore.advanced.reset')}
                    onPress={handleResetFilters}
                  />
                ) : (
                  <View />
                )}

                <View style={styles.sheetApply}>
                  <Button
                    label={t('explore.advanced.showResults', { count: filteredRecipes.length })}
                    onPress={() => setShowFilterSheet(false)}
                  />
                </View>
              </View>
          </View>
        </SheetModal>

        {/* Floating Action Button: Importa AI */}
        {viewMode === 'catalog' && (
          <View style={[styles.fabImportBtn, { bottom: fabBottom, right: fabRight }]}>
            <CircleButton
              size="XL"
              variant="filled"
              icon="sparkles"
              label={t('explore.importButton')}
              onPress={() => setShowMagicImporter(true)}
              accessibilityLabel={t('explore.importAi')}
            />
          </View>
        )}

        {/* Magic RecipeSummary Importer AI Modal */}
        <MagicRecipeImporterModal
          key={reviewRequest ? `review-${reviewRequest.recipe.updated_at}` : editingRecipe?.id ?? 'new'}
          visible={showMagicImporter}
          initialUrl={sharedUrl}
          editingRecipe={editingRecipe}
          review={reviewRequest}
          onClose={() => {
            // Closing a review without confirming discards it
            if (reviewRequest) reviewRequest.onDiscard();
            setShowMagicImporter(false);
            // Closing an edit returns to the recipe, not to the home
            if (editingRecipe) setSelectedRecipe(editingRecipe);
            setEditingRecipe(null);
          }}
          onRecipeSaved={handleRecipeSaved}
        />

        {variantBusy && (
          <View style={styles.busyOverlay} pointerEvents="none">
            <Spinner size="large" icon="brand" />
            <Text style={styles.busyText}>{t('explore.variantGenerating')}</Text>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette, isDark: boolean) => StyleSheet.create({
  busyOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAltGlass,
    gap: space.xl,
  },
  busyText: { fontSize: text.body, fontWeight: '700', color: colors.primaryText },
  container: {
    flex: 1,
    backgroundColor: colors.background,
    
  },
  mainWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  viewContent: { flex: 1, minHeight: 0 },
  header: {
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.xxxl,
    marginBottom: space.sm,
  },
  fabImportBtn: {
    position: 'absolute',
    zIndex: 10,
    borderRadius: radius.full,
    ...elevation(3, colors),
  },
  modeToggle: {
    flex: 1,
  },
  // Search, category and subcategory rows are separated by the same vertical gap (space.md)
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.xxxl,
    marginBottom: space.lg,
  },
  searchField: {
    flex: 1,
  },
  sheetApply: {
    marginLeft: 'auto',
  },
  // Vertical rhythm of the pinned filter bars
  subcategoriesSection: {
    marginBottom: space.lg,
    paddingHorizontal: space.huge,
  },
  counterRow: {
    paddingHorizontal: space.huge,
    paddingVertical: space.sm,
  },
  counterText: {
    fontSize: text.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  // Filter Bottom Sheet Styles
  filterBody: { flex: 1, paddingHorizontal: space.huge, paddingTop: space.xxxl, paddingBottom: space.xxxl },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: space.xxxl,
    paddingBottom: space.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sheetTitle: {
    fontSize: text.page,
    fontWeight: '700',
    color: colors.text,
  },
  sheetSub: {
    fontSize: text.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  sheetScroll: {
    flex: 1,
  },
  sheetSection: {
    marginBottom: space.huge,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: space.lg,
  },
  sheetSectionTitle: {
    fontSize: text.body,
    fontWeight: '700',
    color: colors.text,
  },
  // Space between the two sort controls
  sortSpacing: {
    marginBottom: space.xl,
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.xxxl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: space.md,
  },
});
