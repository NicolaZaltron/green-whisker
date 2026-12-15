import { useEffect, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { TabScrollView } from '../TabScrollViews';
import { AppTextField } from '../ui/AppTextField';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { InlineNotice } from '../ui/InlineNotice';
import { ListRow } from '../ui/ListRow';
import { SearchBar } from '../ui/SearchBar';
import { KeyboardResponsiveView } from '../ui/KeyboardResponsiveView';
import { SectionLabel } from '../ui/SectionLabel';
import { NutritionFacts } from './NutritionFacts';
import { useTheme } from '../../context/ThemeContext';
import { useCatalogVersion } from '../../hooks/useCatalog';
import { listIngredients } from '../../db/ingredientsDb';
import type { Ingredient } from '../../types/catalog';
import { ingredientDisplayName } from '../../utils/ingredientNames';
import { searchIngredients } from '../../utils/ingredientSearch';
import { parseGrams } from '../../utils/nutrientScale';
import type { Palette } from '../../theme/palette';
import { space, text } from '../../theme/tokens';

const DEFAULT_GRAMS = '100';
// Values without a quantity are shown per 100 g
const REFERENCE_GRAMS = 100;

// Search for an ingredient and its nutritional values, for any quantity in grams
export function IngredientSearchTab() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useTranslation();
  const catalogVersion = useCatalogVersion();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gramsText, setGramsText] = useState(DEFAULT_GRAMS);

  // Ingredients are loaded once, and again when the catalog changes
  useEffect(() => {
    let active = true;
    listIngredients()
      .then(list => {
        if (active) setIngredients(list);
      })
      .catch(e => console.warn('Caricamento ingredienti fallito', e));
    return () => {
      active = false;
    };
  // catalogVersion: ingredients change in place
  }, [catalogVersion]);

  const results = useMemo(
    () => searchIngredients(ingredients, query, i => ingredientDisplayName(i, t)),
    [ingredients, query, t],
  );
  const selected = useMemo(() => ingredients.find(i => i.id === selectedId) ?? null, [ingredients, selectedId]);
  const grams = parseGrams(gramsText);

  const select = (ingredient: Ingredient) => {
    Keyboard.dismiss();
    setSelectedId(ingredient.id);
  };

  return (
    <KeyboardResponsiveView style={styles.keyboardArea}>
      <TabScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={t('nutrition.search.placeholder')}
          accessibilityLabel={t('nutrition.search.a11y')}
          size="M"
          autoFocus
        />

        {selected ? (
          <View style={styles.details}>
            <View style={styles.selectedHeader}>
              <Text style={styles.selectedName} numberOfLines={2}>{ingredientDisplayName(selected, t)}</Text>
              <Button
                variant="secondary"
                size="M"
                label={t('nutrition.search.change')}
                onPress={() => setSelectedId(null)}
              />
            </View>
            <View style={styles.quantity}>
              <SectionLabel text={t('nutrition.search.quantity')} />
              <AppTextField
                value={gramsText}
                onChangeText={setGramsText}
                keyboardType="decimal-pad"
                accessibilityLabel={t('nutrition.search.quantityA11y')}
                size="M"
              />
            </View>
            {Object.keys(selected.nutrients).length === 0 ? (
              <InlineNotice tone="caution" text={t('nutrition.search.noData')} />
            ) : null}
            <NutritionFacts nutrients={selected.nutrients} grams={grams ?? REFERENCE_GRAMS} />
            <Text style={styles.footnote}>{t('nutrition.search.footnote')}</Text>
          </View>
        ) : query.trim() === '' ? (
          <EmptyState icon="nutrition-outline" title={t('nutrition.search.hint')} />
        ) : results.length === 0 ? (
          <EmptyState icon="nutrition-outline" title={t('nutrition.search.noResults')} />
        ) : (
          <View style={styles.list}>
            {results.map(ingredient => (
              <ListRow
                key={ingredient.id}
                title={ingredientDisplayName(ingredient, t)}
                onPress={() => select(ingredient)}
                accessibilityLabel={ingredientDisplayName(ingredient, t)}
              />
            ))}
          </View>
        )}
      </TabScrollView>
    </KeyboardResponsiveView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  keyboardArea: { flex: 1 },
  content: { paddingHorizontal: space.xxxl, gap: space.xl },
  details: { gap: space.xl },
  selectedHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  selectedName: { flex: 1, fontSize: text.heading, fontWeight: '700', color: colors.text },
  quantity: { gap: space.sm },
  footnote: { fontSize: text.caption, color: colors.textMuted },
  list: { gap: space.md },
});
