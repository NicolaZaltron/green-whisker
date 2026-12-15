import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Keyboard, StyleSheet } from 'react-native';
import { RecipeSummary } from '../types/recipe';
import { VariantDiet } from '../services/catalogFormat';
import { RecipeCard } from './RecipeCard';
import { useUiPreferences } from '../context/UiPreferencesContext';
import { TabFlatList } from './TabScrollViews';
import { EmptyState } from './ui/EmptyState';
import { Spinner } from './ui/Spinner';
import { LOADING_ICON_ROTATION_DURATION_MS } from './ui/RotatingLoadingIcon';
import { space } from '../theme/tokens';

interface RecipeListProps {
  recipes: RecipeSummary[];
  /** True while the deferred list lags behind the filters: shows a spinner instead of cards. */
  loading: boolean;
  numColumns: number;
  variantDietsById: Map<string, VariantDiet[]>;
  isFavorite: (id: string) => boolean;
  onToggleFavorite: (id: string) => Promise<boolean>;
  onSelect: (recipe: RecipeSummary) => void;
  emptyTitle: string;
  emptySubtitle: string;
}

const keyExtractor = (item: RecipeSummary) => item.id;

// Memoized so state unrelated to the list (modals, search field) does not touch the cards
export const RecipeList = React.memo(function RecipeList({
  recipes,
  loading,
  numColumns,
  variantDietsById,
  isFavorite,
  onToggleFavorite,
  onSelect,
  emptyTitle,
  emptySubtitle,
}: RecipeListProps) {
  const { recipeCardSize } = useUiPreferences();
  const [loadingSpinnerVisible, setLoadingSpinnerVisible] = useState(false);
  const loadingRef = useRef(loading);
  const rotationStartedAtRef = useRef<number | null>(null);
  const pendingHideRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingHide = useCallback(() => {
    if (pendingHideRef.current !== null) {
      clearTimeout(pendingHideRef.current);
      pendingHideRef.current = null;
    }
  }, []);

  const hideAtRotationBoundary = useCallback(() => {
    pendingHideRef.current = null;
    if (loadingRef.current) return;

    const startedAt = rotationStartedAtRef.current ?? Date.now();
    rotationStartedAtRef.current = startedAt;
    const elapsed = Math.max(0, Date.now() - startedAt);
    const phase = elapsed % LOADING_ICON_ROTATION_DURATION_MS;
    const completedTurns = Math.floor(elapsed / LOADING_ICON_ROTATION_DURATION_MS);
    const boundaryToleranceMs = 30;
    const targetElapsed = elapsed >= LOADING_ICON_ROTATION_DURATION_MS && phase <= boundaryToleranceMs
      ? completedTurns * LOADING_ICON_ROTATION_DURATION_MS
      : (completedTurns + 1) * LOADING_ICON_ROTATION_DURATION_MS;
    const timeToBoundary = Math.max(0, targetElapsed - elapsed);

    if (timeToBoundary === 0) {
      rotationStartedAtRef.current = null;
      setLoadingSpinnerVisible(false);
      return;
    }

    // Keep the chosen boundary fixed. If JS timers run late, hide at that
    // boundary's callback instead of recalculating and postponing forever.
    pendingHideRef.current = setTimeout(() => {
      pendingHideRef.current = null;
      if (loadingRef.current) return;
      rotationStartedAtRef.current = null;
      setLoadingSpinnerVisible(false);
    }, timeToBoundary);
  }, []);

  const handleRotationStart = useCallback(() => {
    rotationStartedAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    // Keep the animation callback in sync with committed props, not an
    // in-progress concurrent render that React may discard.
    loadingRef.current = loading;
    if (loading) {
      clearPendingHide();
      setLoadingSpinnerVisible(true);
    } else if (loadingSpinnerVisible) {
      clearPendingHide();
      hideAtRotationBoundary();
    }
  }, [clearPendingHide, hideAtRotationBoundary, loading, loadingSpinnerVisible]);

  useEffect(() => clearPendingHide, [clearPendingHide]);
  const showLoading = loading || loadingSpinnerVisible;

  const renderItem = useCallback(
    ({ item }: { item: RecipeSummary }) => (
      <View style={numColumns > 1 ? styles.gridItem : styles.fullWidthItem}>
        <RecipeCard
          recipe={item}
          variantDiets={variantDietsById.get(item.id)}
          isFavorite={isFavorite(item.id)}
          onToggleFavorite={onToggleFavorite}
          onPress={() => onSelect(item)}
          size={recipeCardSize}
        />
      </View>
    ),
    [numColumns, isFavorite, onToggleFavorite, variantDietsById, onSelect, recipeCardSize]
  );

  return (
    <TabFlatList
      key={`grid-cols-${numColumns}`}
      data={showLoading ? [] : recipes}
      keyExtractor={keyExtractor}
      numColumns={numColumns}
      columnWrapperStyle={numColumns > 1 ? styles.columnWrapper : undefined}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={Keyboard.dismiss}
      initialNumToRender={8}
      maxToRenderPerBatch={10}
      windowSize={7}
      removeClippedSubviews={true}
      renderItem={renderItem}
      ListEmptyComponent={
        showLoading ? (
          <View style={styles.loading}>
            <Spinner size="large" icon="brand" onRotationStart={handleRotationStart} />
          </View>
        ) : (
          <EmptyState icon="search-outline" title={emptyTitle} subtitle={emptySubtitle} />
        )
      }
    />
  );
});

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: space.xxxl,
    paddingBottom: 24,
  },
  columnWrapper: {
    gap: space.xxxl,
  },
  gridItem: {
    flex: 1,
  },
  fullWidthItem: {
    width: '100%',
  },
  loading: {
    alignItems: 'center',
    paddingVertical: space.huge * 3,
  },
});
