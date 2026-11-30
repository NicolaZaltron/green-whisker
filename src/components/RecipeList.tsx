import React, { useCallback } from 'react';
import { View, Keyboard, StyleSheet } from 'react-native';
import { RecipeSummary } from '../types/recipe';
import { VariantDiet } from '../services/catalogFormat';
import { RecipeCard } from './RecipeCard';
import { useUiPreferences } from '../context/UiPreferencesContext';
import { TabFlatList } from './TabScrollViews';
import { EmptyState } from './ui/EmptyState';
import { Spinner } from './ui/Spinner';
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
      data={loading ? [] : recipes}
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
        loading ? (
          <View style={styles.loading}>
            <Spinner size="large" />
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
