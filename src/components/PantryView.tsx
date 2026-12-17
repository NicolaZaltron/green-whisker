import { AppIcon } from './ui/AppIcon';
import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Platform
} from 'react-native';
import { TabFlatList } from './TabScrollViews';
import { useTranslation } from 'react-i18next';
import { RecipeSummary } from '../types/recipe';
import { RecipeCard, PantryMatchInfo } from './RecipeCard';
import { useResponsiveDimensions } from '../hooks/useResponsiveDimensions';
import {
  getIngredientSuggestions,
  buildIngredientVocabulary,
  POPULAR_PANTRY_ITEMS,
  IngredientVocabularyItem,
  PantryMatchResult,
  searchPantryRecipes,
} from '../services/pantryService';
import { listIngredients } from '../db/ingredientsDb';
import { getPantryProducts } from '../db/householdProductsDb';
import { onPantryInventoryChanged, onSyncApplied } from '../services/syncEvents';
import { addShoppingItems } from '../db/database';
import { useTheme } from '../context/ThemeContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import type { Palette } from '../theme/palette';
import { AppTextField } from './ui/AppTextField';
import { CircleButton } from './ui/CircleButton';
import { TextButton } from './ui/TextButton';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Toast } from './ui/Toast';
import { Pill } from './ui/Pill';
import { SegmentedControl } from './ui/SegmentedControl';
import { Card } from './ui/Card';
import { ALL_OPTION } from '../constants/filters';
import { SectionLabel } from './ui/SectionLabel';
import { Spinner } from './ui/Spinner';
import { Toggle } from './ui/Toggle';
import { QuickAddChips } from './QuickAddChips';
import { useToastMessage } from '../hooks/useToastMessage';
import { cardRadius, radius, space, text, icon } from '../theme/tokens';

interface PantryViewProps {
  onSelectRecipe: (recipe: RecipeSummary) => void;
  onToastMessage?: (msg: string) => void;
}

const SMART_PANTRY_INFO_NOTICE = 'smart_pantry_info_banner';

export const PantryView: React.FC<PantryViewProps> = ({ onSelectRecipe, onToastMessage }) => {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();
  const { width } = useResponsiveDimensions();
  const {
    dismissedNotices,
    dismissedNoticesReady,
    dismissedNoticesResetVersion,
    dismissNotice,
    pantryStapleIngredientIds,
  } = useUiPreferences();
  const [selectedIngredients, setSelectedIngredients] = useState<string[]>([]);
  const storedPantryNamesRef = useRef(new Set<string>());
  const suppressedPantryNamesRef = useRef(new Set<string>());
  const [assumeStaples, setAssumeStaples] = useState(true);
  const [allResults, setAllResults] = useState<PantryMatchResult[]>([]);
  const searchKey = JSON.stringify([selectedIngredients, assumeStaples, pantryStapleIngredientIds]);
  const [completedSearchKey, setCompletedSearchKey] = useState(searchKey);
  const isMatchingRecipes = completedSearchKey !== searchKey;
  const [inputText, setInputText] = useState('');
  // The smart pantry banner can be closed; the rest of the page moves up into the freed space
  const [bannerClosedAtResetVersion, setBannerClosedAtResetVersion] = useState<number | null>(null);
  const [dismissChoiceAtResetVersion, setDismissChoiceAtResetVersion] = useState<number | null>(null);
  const dismissChoiceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showDismissForeverChoice = dismissChoiceAtResetVersion === dismissedNoticesResetVersion;
  const showInfoBanner = dismissedNoticesReady
    && bannerClosedAtResetVersion !== dismissedNoticesResetVersion
    && !dismissedNotices.includes(SMART_PANTRY_INFO_NOTICE);

  const clearDismissChoiceTimer = useCallback(() => {
    if (dismissChoiceTimerRef.current) {
      clearTimeout(dismissChoiceTimerRef.current);
      dismissChoiceTimerRef.current = null;
    }
  }, []);

  const closeInfoBanner = useCallback(() => {
    clearDismissChoiceTimer();
    setDismissChoiceAtResetVersion(null);
    setBannerClosedAtResetVersion(dismissedNoticesResetVersion);
  }, [clearDismissChoiceTimer, dismissedNoticesResetVersion]);

  const handleInfoBannerClosePress = useCallback(() => {
    if (showDismissForeverChoice) {
      closeInfoBanner();
      return;
    }

    clearDismissChoiceTimer();
    setDismissChoiceAtResetVersion(dismissedNoticesResetVersion);
    dismissChoiceTimerRef.current = setTimeout(() => {
      dismissChoiceTimerRef.current = null;
      setDismissChoiceAtResetVersion(null);
      setBannerClosedAtResetVersion(dismissedNoticesResetVersion);
    }, 2000);
  }, [clearDismissChoiceTimer, closeInfoBanner, dismissedNoticesResetVersion, showDismissForeverChoice]);

  const dismissInfoBannerForever = useCallback(() => {
    clearDismissChoiceTimer();
    setDismissChoiceAtResetVersion(null);
    dismissNotice(SMART_PANTRY_INFO_NOTICE);
    setBannerClosedAtResetVersion(dismissedNoticesResetVersion);
  }, [clearDismissChoiceTimer, dismissNotice, dismissedNoticesResetVersion]);

  useEffect(() => () => clearDismissChoiceTimer(), [clearDismissChoiceTimer]);
  useEffect(() => {
    clearDismissChoiceTimer();
  }, [clearDismissChoiceTimer, dismissedNoticesResetVersion]);
  const [activeFilter, setActiveFilter] = useState<'all' | 'ready' | 'almost'>(ALL_OPTION);
  const { message: feedbackToast, showToast } = useToastMessage(3200);

  // Suggestion vocabulary: app ingredient names plus common ones
  const [vocabulary, setVocabulary] = useState<IngredientVocabularyItem[]>([]);
  useEffect(() => {
    let active = true;
    listIngredients().then(list => {
      const built = buildIngredientVocabulary(list.map(item => item.name));
      if (active) setVocabulary(built);
    });
    return () => { active = false; };
  }, []);

  // Saved household stock is the starting set for recipe search. Removing chips only
  // changes this temporary search selection; it never changes the shared pantry.
  const mergeStoredPantrySelection = useCallback(async () => {
    const products = await getPantryProducts();
    storedPantryNamesRef.current = new Set(products.map(product => product.name.toLocaleLowerCase()));
    setSelectedIngredients(current => {
      const seen = new Set(current.map(name => name.toLocaleLowerCase()));
      const saved = products
        .map(product => product.name.trim())
        .filter(name => {
          const key = name.toLocaleLowerCase();
          if (!key || seen.has(key) || suppressedPantryNamesRef.current.has(key)) return false;
          seen.add(key);
          return true;
        });
      return saved.length > 0 ? [...saved, ...current] : current;
    });
  }, []);

  useEffect(() => {
    const initialLoad = setTimeout(() => {
      void mergeStoredPantrySelection().catch(error => console.warn('Caricamento ingredienti dispensa non riuscito', error));
    }, 0);
    return () => clearTimeout(initialLoad);
  }, [mergeStoredPantrySelection]);

  useEffect(() => onSyncApplied(entity => {
    if (entity === 'household_product') {
      void mergeStoredPantrySelection().catch(error => console.warn('Aggiornamento svuotafrigo non riuscito', error));
    }
  }), [mergeStoredPantrySelection]);

  useEffect(() => onPantryInventoryChanged(() => {
    void mergeStoredPantrySelection().catch(error => console.warn('Aggiornamento svuotafrigo non riuscito', error));
  }), [mergeStoredPantrySelection]);

  // Suggestions for autocomplete while typing
  const suggestions = useMemo(() => {
    return getIngredientSuggestions(inputText, selectedIngredients, vocabulary);
  }, [inputText, selectedIngredients, vocabulary]);

  // Quick suggestions that are not already selected
  const quickChips = useMemo(() => {
    const selectedLower = new Set(selectedIngredients.map(s => s.toLowerCase()));
    return POPULAR_PANTRY_ITEMS.filter(item => !selectedLower.has(item.toLowerCase())).slice(0, 12);
  }, [selectedIngredients]);

  // Delay and chunk recipe matching so pantry edits render immediately.
  useEffect(() => {
    let cancelled = false;
    if (selectedIngredients.length === 0) {
      const timer = setTimeout(() => {
        if (cancelled) return;
        setAllResults([]);
        setCompletedSearchKey(searchKey);
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }

    const timer = setTimeout(() => {
      void searchPantryRecipes(selectedIngredients, assumeStaples, () => cancelled, pantryStapleIngredientIds)
        .then(results => {
          if (cancelled) return;
          setAllResults(results);
          setCompletedSearchKey(searchKey);
        })
        .catch(() => {
          if (cancelled) return;
          setAllResults([]);
          setCompletedSearchKey(searchKey);
        });
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedIngredients, assumeStaples, pantryStapleIngredientIds, searchKey]);

  // Count by category
  const readyCount = useMemo(() => {
    return allResults.filter(r => r.missingCount === 0).length;
  }, [allResults]);

  const almostCount = useMemo(() => {
    return allResults.filter(r => r.missingCount === 1).length;
  }, [allResults]);

  // Filtered list
  const filteredResults = useMemo(() => {
    if (activeFilter === 'ready') {
      return allResults.filter(r => r.missingCount === 0);
    }
    if (activeFilter === 'almost') {
      return allResults.filter(r => r.missingCount <= 1);
    }
    return allResults;
  }, [allResults, activeFilter]);

  // Number of columns based on responsive dimensions
  const numColumns = useMemo(() => {
    if (width >= 1024) return 3;
    if (width >= 600) return 2;
    return 1;
  }, [width]);

  const handleAddIngredient = (name: string, clearSearch = true) => {
    const clean = name.trim();
    if (!clean) return;
    suppressedPantryNamesRef.current.delete(clean.toLocaleLowerCase());
    const exists = selectedIngredients.some(i => i.toLowerCase() === clean.toLowerCase());
    if (!exists) {
      setSelectedIngredients(prev => [...prev, clean]);
    }
    if (clearSearch) setInputText('');
  };

  const handleAddAllSuggestions = () => {
    const suggestionsToAdd = suggestions;
    if (suggestionsToAdd.length === 0) return;

    setSelectedIngredients(current => {
      const existing = new Set(current.map(item => item.toLocaleLowerCase()));
      const additions = suggestionsToAdd.filter(item => {
        const normalized = item.toLocaleLowerCase();
        if (existing.has(normalized)) return false;
        existing.add(normalized);
        return true;
      });
      return additions.length > 0 ? [...current, ...additions] : current;
    });
  };

  const handleRemoveIngredient = (name: string) => {
    const key = name.toLocaleLowerCase();
    if (storedPantryNamesRef.current.has(key)) suppressedPantryNamesRef.current.add(key);
    setSelectedIngredients(prev => prev.filter(i => i !== name));
  };

  const handleClearAll = () => {
    for (const key of storedPantryNamesRef.current) suppressedPantryNamesRef.current.add(key);
    setSelectedIngredients([]);
    setInputText('');
  };

  const handleAddMissingToShopping = useCallback(async (missing: string[], recipeTitle: string) => {
    if (missing.length === 0) return;

    await addShoppingItems(
      missing.map(rawText => ({
        recipeTitle,
        ingredientText: rawText,
        name: rawText,
        category: 'Svuotafrigo'
      }))
    );

    const msg = t('pantry.addedToShopping', { count: missing.length });
    showToast(msg);
    if (onToastMessage) onToastMessage(msg);
  }, [onToastMessage, showToast, t]);

  // Memoized card renderer for virtualized FlatList
  const renderPantryItem = useCallback(
    ({ item }: { item: PantryMatchResult }) => {
      const pantryMatch: PantryMatchInfo = {
        percentage: item.percentage,
        missingCount: item.missingCount,
        missing: item.missing,
      };

      return (
        <View style={numColumns > 1 ? { flex: 1 / numColumns } : { width: '100%' }}>
          <RecipeCard
            recipe={item.recipe}
            onPress={() => onSelectRecipe(item.recipe)}
            pantryMatch={pantryMatch}
            onAddMissingToShopping={handleAddMissingToShopping}
          />
        </View>
      );
    },
    [numColumns, onSelectRecipe, handleAddMissingToShopping]
  );

  // Header element containing search inputs, autocomplete, chips, and filter tabs
  const listHeaderElement = (
    <View style={styles.headerContainer}>
      {/* Header Info */}
      {showInfoBanner && (
        <View style={styles.headerBox}>
          <View style={styles.bannerClose}>
            <CircleButton variant="plain" icon="close" onPress={handleInfoBannerClosePress} accessibilityLabel={t('common.close')} />
          </View>
          <View style={styles.headerTitleRow}>
            <AppIcon name="fridge-outline" iconFamily="materialCommunity" size={icon.lg} color={colors.primaryText} style={{ marginRight: space.sm }} />
            <Text style={styles.headerTitle}>{t('pantry.title')}</Text>
          </View>
          {showDismissForeverChoice ? (
            <View style={styles.bannerDismissChoice}>
              <TextButton label={t('pantry.dismissForever')} onPress={dismissInfoBannerForever} />
            </View>
          ) : (
            <Text style={styles.headerSubtitle}>{t('pantry.subtitle')}</Text>
          )}
        </View>
      )}

      {/* Input Box with Autocomplete */}
      <Card elevation={1} padding="xxl" style={styles.inputCard}>
        <View style={styles.inputRow}>
          <AppTextField
            variant="search"
            size="M"
            style={styles.textInput}
            leftIcon={<AppIcon name="add-circle-outline" size={icon.lg} color={colors.textMuted} />}
            placeholder={t('pantry.inputPlaceholder')}
            value={inputText}
            onChangeText={setInputText}
            onSubmitEditing={() => handleAddIngredient(inputText)}
            returnKeyType="done"
          />
          {inputText.length > 0 && (
            <Button label={t('pantry.addBtn')} onPress={() => handleAddIngredient(inputText)} />
          )}
        </View>

        {/* Dropdown Suggestions */}
        {suggestions.length > 0 && (
          <View style={styles.suggestionsContainer}>
            <SectionLabel text={t('pantry.suggestions')} />
            <View style={styles.suggestionsRow}>
              {suggestions.map((item, idx) => (
                <Pill
                  key={`sug-${idx}`}
                  icon="add"
                  label={item}
                  size="M"
                  onPress={() => handleAddIngredient(item, false)}
                />
              ))}
              <Pill
                icon="add"
                label={t('pantry.addAllSuggestions', { count: suggestions.length })}
                size="M"
                variant="primary"
                onPress={handleAddAllSuggestions}
              />
            </View>
          </View>
        )}

        {/* Selected Ingredients List */}
        {selectedIngredients.length > 0 && (
          <View style={styles.selectedSection}>
            <View style={styles.selectedHeader}>
              <Text style={styles.selectedCountText}>
                {t('pantry.inYourPantry', { count: selectedIngredients.length })}
              </Text>
              <TouchableOpacity onPress={handleClearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.clearAllText}>{t('pantry.clearAll')}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.selectedChipsScroll}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              <View style={styles.selectedChipsWrap}>
                {selectedIngredients.map((item, idx) => (
                  <Pill
                    key={`sel-${idx}`}
                    icon="close"
                    label={item}
                    size="S"
                    selected
                    onPress={() => handleRemoveIngredient(item)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* Quick Add Staples */}
        <QuickAddChips
          style={styles.quickSection}
          title={t('pantry.quickIngredients')}
          chips={quickChips.map(chip => ({
            key: chip,
            label: chip,
            onPress: () => handleAddIngredient(chip),
          }))}
        />

        {/* Staples Toggle */}
        <View style={styles.staplesToggleRow}>
          <Toggle
            label={t('pantry.staplesText')}
            value={assumeStaples}
            onValueChange={setAssumeStaples}
            accessibilityLabel={t('pantry.staplesText')}
          />
        </View>
      </Card>

      {/* Results Header & Tabs */}
      {selectedIngredients.length > 0 && !isMatchingRecipes && (
        <View style={styles.resultsHeader}>
          <View style={styles.resultsTitleRow}>
            <Text style={styles.resultsCount}>
              {t('pantry.recipesFound', { count: allResults.length })}
            </Text>
            {readyCount > 0 && (
              <View style={styles.readyBadge}>
                <AppIcon name="checkmark-circle" size={icon.xs} color={colors.primaryText} style={{ marginRight: 3 }} />
                <Text style={styles.readyBadgeText}>{t('pantry.readyBadge', { count: readyCount })}</Text>
              </View>
            )}
          </View>

          {/* Filter Pills */}
          <View style={styles.filtersRow}>
            <SegmentedControl
              accessibilityLabel={t('pantry.filtersLabel')}
              options={[
                { key: ALL_OPTION, label: t('pantry.filterAll', { count: allResults.length }) },
                { key: 'ready', label: t('pantry.filterReady', { count: readyCount }) },
                { key: 'almost', label: t('pantry.filterAlmost', { count: almostCount + readyCount }) },
              ]}
              value={activeFilter}
              onChange={key => setActiveFilter(key as typeof activeFilter)}
            />
          </View>
        </View>
      )}
    </View>
  );

  // Empty state element
  const listEmptyElement = isMatchingRecipes ? (
    <View style={styles.matchLoading}>
      <Spinner size="large" icon="brand" />
    </View>
  ) : selectedIngredients.length === 0 ? (
    <Card style={styles.emptyCard}>
      <EmptyState icon="basket-outline" title={t('pantry.emptyTitle')} subtitle={t('pantry.emptySub')} />
    </Card>
  ) : filteredResults.length === 0 ? (
    <Card style={styles.emptyCard}>
      <EmptyState icon="search-outline" title={t('pantry.noResultsFilterTitle')} subtitle={t('pantry.noResultsFilterSub')} />
    </Card>
  ) : null;

  return (
    <View style={styles.root}>
      {/* Feedback Toast Notification */}
      {feedbackToast && <Toast position="top" message={feedbackToast} />}

      <TabFlatList
        key={`pantry-grid-${numColumns}`}
        data={isMatchingRecipes ? [] : filteredResults}
        keyExtractor={item => item.recipe.id}
        numColumns={numColumns}
        columnWrapperStyle={numColumns > 1 ? { gap: space.xxxl } : undefined}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={6}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS !== 'web'}
        ListHeaderComponent={listHeaderElement ?? undefined}
        ListEmptyComponent={listEmptyElement ?? undefined}
        renderItem={renderPantryItem}
      />
    </View>
  );
};

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: space.huge,
  },
  headerContainer: {
    paddingBottom: space.xs,
  },
  headerBox: {
    position: 'relative',
    backgroundColor: colors.primarySoft,
    borderRadius: cardRadius,
    padding: space.xxl,
    marginBottom: space.xxl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: space.xs,
  },
  headerTitle: {
    fontSize: text.title,
    fontWeight: '700',
    color: colors.text,
  },
  // Close button in the top-right corner of the banner
  bannerClose: {
    position: 'absolute',
    top: space.sm,
    right: space.sm,
    zIndex: 1,
  },
  headerSubtitle: {
    fontSize: text.caption,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  bannerDismissChoice: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  inputCard: {
    marginBottom: space.xxxl,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  textInput: {
    flex: 1,
  },
  suggestionsContainer: {
    marginTop: space.lg,
    paddingTop: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.sm,
  },
  selectedSection: {
    marginTop: space.xl,
    paddingTop: space.xl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  selectedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.md,
  },
  selectedCountText: {
    fontSize: text.caption,
    fontWeight: '700',
    color: colors.primaryText,
  },
  clearAllText: {
    fontSize: text.label,
    fontWeight: '600',
    color: colors.danger,
  },
  selectedChipsScroll: {
    maxHeight: 144,
  },
  selectedChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  quickSection: {
    marginTop: space.xl,
    paddingTop: space.xl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  staplesToggleRow: {
    marginTop: space.xl,
    paddingTop: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  resultsHeader: {
    marginBottom: space.xl,
  },
  matchLoading: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.md,
  },
  resultsCount: {
    fontSize: text.body,
    fontWeight: '700',
    color: colors.text,
  },
  readyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: space.md,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  readyBadgeText: {
    fontSize: text.label,
    fontWeight: '700',
    color: colors.primaryText,
  },
  filtersRow: {
    flexDirection: 'row',
    gap: space.md,
  },
  emptyCard: {
    marginTop: space.md,
    padding: 0,
  },
});
